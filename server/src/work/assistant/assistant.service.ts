import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { AiChatMessage, Prisma } from '@prisma/client';
import { AiService } from '../../ai/ai.service';
import { CONSOLE_KINDS, type AuthUser } from '../../auth/auth.types';
import { FilesService } from '../../files/files.service';
import { PrismaService } from '../../prisma/prisma.service';
import { kstToday, WorkLib } from '../work-lib';
import { AssistantActions } from './assistant-actions';
import { AssistantContext } from './assistant-context';
import {
  INSTRUCTIONS,
  checkAction,
  kstDayStart,
  parseActionBlock,
  route,
  usageGuide,
} from './assistant-lib';
import type { AskDto, AssistantUploadDto } from './assistant.dto';

/** 대화에 넣는 지난 메시지 수 */
const HISTORY = 10;
const IMAGE_MAX = 5 * 1024 * 1024;
export const NOT_CONNECTED =
  'AI 연결이 아직 안 돼 있어요. 설정에서 확인해 주세요.';

/** 한 사람 하루 질문 수 (AI_ASSIST_DAILY, 기본 60) */
export const dailyLimit = () => {
  const raw = process.env.AI_ASSIST_DAILY?.trim();
  const n = raw ? Number(raw) : NaN;
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 60;
};

const READ_SCHEMA = {
  type: 'object',
  properties: {
    kind: {
      type: 'string',
      description: '영수증 · 메모 · 도면 · 사진 · 문서 · 기타 중 하나',
    },
    text: {
      type: 'string',
      description: '그림 속 글자를 빠짐없이 옮긴 것 (없으면 빈 글)',
    },
    summary: {
      type: 'string',
      description:
        '무엇이 보이는지 두세 문장. 영수증이면 상호 · 날짜 · 품목 · 금액',
    },
  },
  required: ['kind', 'text', 'summary'],
  additionalProperties: false,
};

const READ_INSTRUCTIONS =
  '인테리어 회사 직원이 올린 사진(영수증 · 손글씨 메모 · 도면 · 현장 사진)을 읽는다. 글자는 보이는 그대로 옮기고, 추측한 것은 summary 에 "추정"이라고 적는다. 한국어로 쓴다.';

function sniff(b: Buffer) {
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg' as const;
  if (b[0] === 0x89 && b[1] === 0x50) return 'image/png' as const;
  if (b.subarray(0, 4).toString() === 'RIFF') return 'image/webp' as const;
  return null;
}

/** 예외에서 사람에게 보일 한국어 문구를 꺼낸다 */
export function errorText(e: unknown, fallback: string) {
  if (e instanceof HttpException) {
    const r = e.getResponse();
    const m =
      typeof r === 'string'
        ? r
        : (r as { message?: string | string[] }).message;
    const s = Array.isArray(m) ? m[0] : m;
    if (s && /[가-힣]/.test(s)) return s;
  }
  return fallback;
}

type ActionView = { type: string; summary: string } | null;

/**
 * AI 비서: 대화 · 질문 · 제안 확인.
 * 질문마다 그 사람이 볼 수 있는 회사 자료를 골라 붙이고, 구독 Claude(AiService)로 답을 받는다.
 * 등록 · 수정은 답에 붙은 제안(action)을 사용자가 확인할 때만 기존 서비스로 반영한다.
 */
@Injectable()
export class AssistantService {
  private readonly logger = new Logger(AssistantService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly ai: AiService,
    private readonly files: FilesService,
    private readonly lib: WorkLib,
    private readonly context: AssistantContext,
    private readonly actions: AssistantActions,
  ) {}

  /** 회사 콘솔 사용자만 (고객 계정은 막는다) */
  private mustConsole(u: AuthUser) {
    if (!CONSOLE_KINDS.includes(u.kind))
      throw new ForbiddenException('AI 비서는 회사 직원만 쓸 수 있어요.');
  }

  /* ───────── 대화 ───────── */

  async chats(u: AuthUser) {
    this.mustConsole(u);
    const cs = await this.prisma.aiChat.findMany({
      where: { userId: u.id },
      orderBy: { updatedAt: 'desc' },
      take: 50,
      select: { id: true, title: true, updatedAt: true },
    });
    return cs.map((c) => ({ ...c, updatedAt: c.updatedAt.toISOString() }));
  }

  private async mine(u: AuthUser, id: string) {
    const c = await this.prisma.aiChat.findFirst({
      where: { id, userId: u.id },
    });
    if (!c) throw new NotFoundException('대화를 찾지 못했어요.');
    return c;
  }

  async chat(u: AuthUser, id: string) {
    this.mustConsole(u);
    const c = await this.mine(u, id);
    const ms = await this.prisma.aiChatMessage.findMany({
      where: { chatId: id },
      orderBy: { createdAt: 'asc' },
      take: 300,
    });
    return {
      id: c.id,
      title: c.title,
      messages: await this.views(ms),
    };
  }

  async remove(u: AuthUser, id: string) {
    this.mustConsole(u);
    await this.mine(u, id);
    await this.prisma.aiChat.delete({ where: { id } });
    return { ok: true };
  }

  upload(u: AuthUser, d: AssistantUploadDto) {
    this.mustConsole(u);
    return this.files.upload(u, d, 'assistant');
  }

  /* ───────── 하루 질문 수 ───────── */

  async checkLimit(u: AuthUser) {
    const limit = dailyLimit();
    const used = await this.prisma.aiChatMessage.count({
      where: {
        role: 'user',
        createdAt: { gte: kstDayStart() },
        chat: { userId: u.id },
      },
    });
    if (used >= limit)
      throw new HttpException(
        `오늘은 AI 비서에게 ${limit}번까지 물어볼 수 있어요. 내일 다시 물어봐 주세요.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    return { used, limit };
  }

  /* ───────── 질문 ───────── */

  async ask(u: AuthUser, d: AskDto) {
    this.mustConsole(u);
    const text = d.text.trim();
    if (!text) throw new BadRequestException('물어볼 내용을 적어 주세요.');
    const chat = d.chatId ? await this.mine(u, d.chatId) : null;
    await this.checkLimit(u);

    const fileIds = [...new Set(d.fileIds ?? [])];
    const fs = await this.lib.ownFiles(u, fileIds);
    if (fs.some((f) => !f.mime.startsWith('image/')))
      throw new BadRequestException('그림만 붙일 수 있어요.');

    const past = chat
      ? (
          await this.prisma.aiChatMessage.findMany({
            where: { chatId: chat.id },
            orderBy: { createdAt: 'desc' },
            take: HISTORY,
          })
        ).reverse()
      : [];
    // 이어 묻는 말("그럼 다음 주는?")도 앞 질문의 묶음을 쓰게 한다
    const lastAsk = [...past].reverse().find((m) => m.role === 'user');
    const topics = route(`${text}\n${lastAsk?.text ?? ''}`, fileIds.length > 0);

    const today = kstToday();
    const images = await this.readImages(u, fileIds);
    const data = await this.context.build(u, topics, today);

    const parts = [`[회사 자료]\n${JSON.stringify(data)}`];
    if (topics.has('help')) parts.push(`[사용법]\n${usageGuide()}`);
    if (images.length) parts.push(`[붙인 그림]\n${images.join('\n\n')}`);
    if (past.length) parts.push(`[지난 대화]\n${this.history(past)}`);
    parts.push(`[이번 질문]\n${text}`);

    let answer: string;
    try {
      const r = await this.ai.run({
        task: 'assistant',
        instructions: INSTRUCTIONS,
        input: parts.join('\n\n'),
        maxOutputTokens: 2000,
        refType: 'assistant',
        refId: u.id,
      });
      answer = r.text;
    } catch (e) {
      throw this.aiError(e);
    }

    const { reply, action } = await this.settle(u, answer);

    const saved = await this.prisma.$transaction(async (tx) => {
      const c =
        chat ??
        (await tx.aiChat.create({
          data: { userId: u.id, title: text.replace(/\s+/g, ' ').slice(0, 30) },
        }));
      const um = await tx.aiChatMessage.create({
        data: { chatId: c.id, role: 'user', text, fileIds },
      });
      const am = await tx.aiChatMessage.create({
        data: {
          chatId: c.id,
          role: 'assistant',
          text: reply,
          ...(action
            ? {
                action: action as unknown as Prisma.InputJsonValue,
                actionState: 'PENDING',
              }
            : {}),
        },
      });
      const cc = await tx.aiChat.update({
        where: { id: c.id },
        data: { updatedAt: new Date() },
      });
      return { chat: cc, um, am };
    });
    const [user, assistant] = await this.views([saved.um, saved.am]);
    return {
      chat: { id: saved.chat.id, title: saved.chat.title },
      user,
      assistant,
    };
  }

  /** 답 글에서 제안을 떼어 검사한다. 못 쓰는 제안은 버리고 그 까닭을 답에 붙인다 */
  async settle(u: AuthUser, answer: string) {
    const p = parseActionBlock(answer);
    // 말줄임표는 화면에 쓰지 않는다
    let reply = p.text.replace(/[ \t]*(…|\.{3,})/g, '');
    if (p.error) return { reply: this.note(reply, p.error), action: null };
    if (p.raw === undefined) return { reply, action: null };
    const c = await checkAction(p.raw);
    if ('error' in c)
      return {
        reply: this.note(reply, `제안은 반영할 수 없어 뺐어요: ${c.error}`),
        action: null,
      };
    if (!this.actions.allowed(u, c.action.type))
      return {
        reply: this.note(reply, '이 일은 권한이 없어 대신 등록할 수 없어요.'),
        action: null,
      };
    if (!reply) reply = '아래 내용으로 등록할까요? 확인을 누르면 반영돼요.';
    return { reply, action: c.action };
  }

  private note(reply: string, why: string) {
    return reply ? `${reply}\n\n(${why})` : why;
  }

  private history(ms: AiChatMessage[]) {
    const state: Record<string, string> = {
      PENDING: '확인 기다림',
      DONE: '반영됨',
      CANCELLED: '취소됨',
      FAILED: '반영 실패',
    };
    return ms
      .map((m) => {
        const who = m.role === 'user' ? '사용자' : '비서';
        const a = m.action as { summary?: string } | null;
        const act =
          a?.summary && m.actionState
            ? ` (제안: ${a.summary} · ${state[m.actionState] ?? m.actionState})`
            : '';
        const pics = m.fileIds.length ? ` (그림 ${m.fileIds.length}장)` : '';
        return `${who}: ${m.text.slice(0, 1500)}${pics}${act}`;
      })
      .join('\n');
  }

  /** 붙인 그림을 하나씩 읽어 글로 바꾼다 */
  private async readImages(u: AuthUser, ids: string[]) {
    const out: string[] = [];
    for (const [i, id] of ids.entries()) {
      const label = `그림 ${i + 1}`;
      const f = await this.files.read(id);
      const mime = f ? sniff(f.body) : null;
      if (!f || !mime || f.body.length > IMAGE_MAX) {
        out.push(`${label}: 읽지 못했어요 (jpg · png · webp, 5MB 까지).`);
        continue;
      }
      try {
        const j = (await this.ai.readImage({
          task: 'assistant',
          refType: 'assistant',
          refId: u.id,
          image: f.body,
          mime,
          instructions: READ_INSTRUCTIONS,
          prompt: '이 그림의 글자와 내용을 옮겨 주세요.',
          schema: READ_SCHEMA,
        })) as { kind?: string; text?: string; summary?: string };
        out.push(
          `${label} (${j.kind ?? '그림'}): ${j.summary ?? ''}\n글자: ${(j.text ?? '').slice(0, 3000)}`,
        );
      } catch (e) {
        if (e instanceof ServiceUnavailableException) throw this.aiError(e);
        out.push(`${label}: 읽지 못했어요.`);
      }
    }
    return out;
  }

  /** AI 호출 실패를 사용자에게 보일 문구로 바꾼다 */
  private aiError(e: unknown) {
    const raw = e instanceof Error ? e.message : String(e);
    this.logger.warn(`AI 비서 호출 실패: ${raw}`);
    if (e instanceof HttpException && e.getStatus() === 503) {
      if (/한도/.test(raw)) return e;
      if (
        !this.ai.configured() ||
        /auth|api.?key|credential|401|403|log ?in/i.test(raw)
      )
        return new ServiceUnavailableException(NOT_CONNECTED);
    }
    if (e instanceof UnprocessableEntityException)
      return new UnprocessableEntityException(
        '이 질문에는 답하기 어려워요. 조금 다르게 물어봐 주세요.',
      );
    return new ServiceUnavailableException(
      'AI 가 지금 답하지 못했어요. 잠시 뒤 다시 물어봐 주세요.',
    );
  }

  /* ───────── 제안 확인 · 취소 ───────── */

  private async proposal(u: AuthUser, id: string) {
    this.mustConsole(u);
    const m = await this.prisma.aiChatMessage.findFirst({
      where: { id, role: 'assistant', chat: { userId: u.id } },
    });
    if (!m || !m.action) throw new NotFoundException('제안을 찾지 못했어요.');
    if (m.actionState !== 'PENDING')
      throw new BadRequestException('이미 처리한 제안이에요.');
    return m;
  }

  async confirm(u: AuthUser, id: string) {
    const m = await this.proposal(u, id);
    // 두 번 눌러도 한 번만 반영되게 먼저 잡아 둔다
    const claim = await this.prisma.aiChatMessage.updateMany({
      where: { id, actionState: 'PENDING' },
      data: { actionState: 'DONE' },
    });
    if (!claim.count) throw new BadRequestException('이미 처리한 제안이에요.');
    let state = 'DONE';
    let result: Record<string, unknown>;
    try {
      result = await this.actions.run(u, m.action);
    } catch (e) {
      if (!(e instanceof HttpException))
        this.logger.warn(`AI 비서 제안 반영 실패: ${(e as Error).message}`);
      state = 'FAILED';
      result = { error: errorText(e, '반영하지 못했어요. 다시 해 주세요.') };
    }
    const n = await this.prisma.aiChatMessage.update({
      where: { id },
      data: {
        actionState: state,
        actionResult: result as Prisma.InputJsonValue,
      },
    });
    return (await this.views([n]))[0];
  }

  async cancel(u: AuthUser, id: string) {
    await this.proposal(u, id);
    const n = await this.prisma.aiChatMessage.update({
      where: { id },
      data: { actionState: 'CANCELLED' },
    });
    return (await this.views([n]))[0];
  }

  /* ───────── 보이는 모양 ───────── */

  private async views(ms: AiChatMessage[]) {
    const ids = [...new Set(ms.flatMap((m) => m.fileIds))];
    const fs = ids.length
      ? await this.prisma.fileObject.findMany({
          where: { id: { in: ids } },
          select: { id: true, key: true },
        })
      : [];
    const urls = fs.length ? await this.files.urls(fs) : {};
    return ms.map((m) => {
      const a = m.action as { type?: string; summary?: string } | null;
      const action: ActionView =
        a?.type && a.summary ? { type: a.type, summary: a.summary } : null;
      return {
        id: m.id,
        role: m.role as 'user' | 'assistant',
        text: m.text,
        files: m.fileIds.map((f) => ({ id: f, url: urls[f] ?? null })),
        action,
        actionState: m.actionState,
        actionResult: m.actionResult,
        createdAt: m.createdAt.toISOString(),
      };
    });
  }
}
