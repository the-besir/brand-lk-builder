import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { ConsultAsk } from '@prisma/client';
import { ASK_STATUS_KEYS, type AskStatus } from '@the-besir/shared';
import { AiService } from '../ai/ai.service';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import { FilesService } from '../files/files.service';
import { PrismaService } from '../prisma/prisma.service';
import type { AskAddDto, AskPatchDto } from './consult.dto';
import { day, iso, WorkLib } from './work-lib';

/** 캡처 한 장 최대 크기 (AI 가 읽는 그림) */
const IMAGE_MAX = 5 * 1024 * 1024;
/** 한 번에 읽는 캡처 수 */
export const ASK_READ_MAX = 10;

function sniff(b: Buffer) {
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg' as const;
  if (b[0] === 0x89 && b[1] === 0x50) return 'image/png' as const;
  if (b.subarray(0, 4).toString() === 'RIFF') return 'image/webp' as const;
  return null;
}

const nullable = (description: string) => ({
  type: ['string', 'null'],
  description,
});

/** 캡처 한 장에서 뽑는 것: 대화 줄과 손님 질문 · 요청 */
export const ASK_READ_SCHEMA = {
  type: 'object',
  properties: {
    lines: {
      type: 'array',
      description: '말풍선을 위에서 아래 순서로',
      items: {
        type: 'object',
        properties: {
          who: {
            type: 'string',
            description: '말한 사람 이름 (안 보이면 빈 글)',
          },
          company: {
            type: 'boolean',
            description: '회사 쪽(보통 오른쪽 말풍선)이 한 말이면 true',
          },
          text: { type: 'string', description: '말풍선 글 그대로' },
          date: nullable('보이는 날짜 YYYY-MM-DD (없으면 null)'),
        },
        required: ['who', 'company', 'text', 'date'],
        additionalProperties: false,
      },
    },
    asks: {
      type: 'array',
      description: '손님이 회사에 물어보거나 해 달라고 한 것, 하나씩',
      items: {
        type: 'object',
        properties: {
          who: { type: 'string', description: '물어본 사람 (모르면 빈 글)' },
          question: {
            type: 'string',
            description:
              '손님에게 그대로 보여도 되는 짧은 한 줄 (예: "욕실 타일 색 바꿀 수 있는지")',
          },
          quote: { type: 'string', description: '손님이 한 말 원문' },
          askedOn: nullable('물어본 날짜 YYYY-MM-DD (모르면 null)'),
          answered: {
            type: 'boolean',
            description: '대화 안에서 회사가 이미 답하거나 처리했으면 true',
          },
          reply: nullable('회사가 답한 내용 한 줄 요약 (없으면 null)'),
        },
        required: ['who', 'question', 'quote', 'askedOn', 'answered', 'reply'],
        additionalProperties: false,
      },
    },
  },
  required: ['lines', 'asks'],
  additionalProperties: false,
};

const READ_INSTRUCTIONS = [
  '인테리어 회사 직원이 손님과 주고받은 카카오톡 · 문자 대화 캡처를 읽는다.',
  '말풍선 글은 보이는 그대로 옮긴다. 오른쪽(보통 노란색) 말풍선은 회사 쪽, 왼쪽은 손님 쪽이다.',
  '손님이 물어본 것 · 해 달라고 한 것 · 확인해 달라고 한 것을 asks 에 하나씩 넣는다. 인사 · 감사 같은 말은 넣지 않는다.',
  'question 은 손님 페이지에도 보이므로 존댓말 없이 짧은 명사형 한 줄로, 비속어 · 개인 정보(전화번호 · 계좌)는 빼고 쓴다.',
  '날짜가 안 보이면 지어내지 말고 null 로 둔다. 한국어로 쓴다.',
].join(' ');

type Read = {
  lines: { who: string; company: boolean; text: string; date: string | null }[];
  asks: {
    who: string;
    question: string;
    quote: string;
    askedOn: string | null;
    answered: boolean;
    reply: string | null;
  }[];
};

const ymdOk = (v: string | null | undefined) =>
  v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
const norm = (v: string) => v.replace(/\s+/g, '').toLowerCase();

/**
 * 요청 체크: 카톡 · 문자 캡처를 AI 로 읽어 손님 질문 · 요청을 뽑고, 처리 상태를 관리한다.
 * 공개(open)한 것은 고객 페이지 '요청 처리 현황'에 상태와 처리 내용이 보인다.
 */
@Injectable()
export class ConsultAskService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly files: FilesService,
    private readonly ai: AiService,
    private readonly lib: WorkLib,
  ) {}

  async list(projectId: string) {
    await this.lib.project(projectId);
    const rows = await this.prisma.consultAsk.findMany({
      where: { projectId },
      orderBy: { createdAt: 'desc' },
      take: 500,
    });
    const ids = [...new Set(rows.flatMap((r) => r.fileIds))];
    const [fs, names] = await Promise.all([
      ids.length
        ? this.prisma.fileObject.findMany({
            where: { id: { in: ids } },
            select: { id: true, key: true },
          })
        : [],
      this.lib.names(rows.flatMap((r) => [r.by, r.managerId])),
    ]);
    const urls = await this.files.urls(fs);
    return rows.map((r) => this.view(r, names, urls));
  }

  private view(
    r: ConsultAsk,
    names: Record<string, string>,
    urls: Record<string, string | null>,
  ) {
    return {
      id: r.id,
      who: r.who,
      question: r.question,
      quote: r.quote,
      askedOn: r.askedOn ? iso(r.askedOn) : null,
      status: r.status as AskStatus,
      reply: r.reply,
      memo: r.memo,
      managerId: r.managerId,
      managerName: r.managerId ? (names[r.managerId] ?? null) : null,
      open: r.open,
      photos: r.fileIds.map((id) => ({ fileId: id, url: urls[id] ?? null })),
      byName: r.by ? (names[r.by] ?? null) : null,
      doneAt: r.doneAt?.toISOString() ?? null,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    };
  }

  /**
   * 캡처를 읽어 체크리스트 후보를 돌려준다(아직 저장하지 않는다). 직원이 고르고 고친 뒤 add 로 저장한다.
   * 이미 있는 요청과 같은 글이면 dup 표시
   */
  async read(u: AuthUser, projectId: string, fileIds: string[]) {
    await this.lib.project(projectId);
    const ids = [...new Set(fileIds)].slice(0, ASK_READ_MAX);
    if (!ids.length) throw new BadRequestException('캡처 사진을 올려 주세요.');
    await this.lib.ownFiles(u, ids);
    const lines: (Read['lines'][number] & { shot: number })[] = [];
    const asks: (Read['asks'][number] & { shot: number })[] = [];
    const failed: number[] = [];
    for (const [i, id] of ids.entries()) {
      const f = await this.files.read(id);
      const mime = f ? sniff(f.body) : null;
      if (!f || !mime || f.body.length > IMAGE_MAX) {
        failed.push(i + 1);
        continue;
      }
      try {
        const j = (await this.ai.readImage({
          task: 'consult.ask',
          refType: 'Project',
          refId: projectId,
          image: f.body,
          mime,
          instructions: READ_INSTRUCTIONS,
          prompt: '이 대화 캡처를 옮기고 손님의 질문 · 요청을 뽑아 주세요.',
          schema: ASK_READ_SCHEMA,
        })) as Partial<Read>;
        for (const l of j.lines ?? []) lines.push({ ...l, shot: i + 1 });
        for (const a of j.asks ?? []) asks.push({ ...a, shot: i + 1 });
      } catch (e) {
        if (e instanceof ServiceUnavailableException)
          throw new ServiceUnavailableException(
            'AI 가 캡처를 읽지 못했어요. 잠시 뒤 다시 해 주세요.',
          );
        failed.push(i + 1);
      }
    }
    const have = new Set(
      (
        await this.prisma.consultAsk.findMany({
          where: { projectId },
          select: { question: true },
        })
      ).map((r) => norm(r.question)),
    );
    // 캡처가 겹쳐 같은 질문이 두 번 나오면 하나로
    const seen = new Set<string>();
    const items = asks
      .filter((a) => a.question?.trim())
      .filter((a) => {
        const k = norm(a.question);
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      })
      .map((a) => ({
        who: a.who?.trim().slice(0, 40) ?? '',
        question: a.question.trim().slice(0, 300),
        quote: a.quote?.trim().slice(0, 1000) || null,
        askedOn: ymdOk(a.askedOn),
        status: a.answered ? 'DONE' : 'NEW',
        reply: a.reply?.trim().slice(0, 1000) || null,
        shot: a.shot,
        dup: have.has(norm(a.question)),
      }));
    return { lines, items, failed };
  }

  /** 고른 후보를 체크리스트로 저장 */
  async add(u: AuthUser, projectId: string, d: AskAddDto) {
    await this.lib.project(projectId);
    const fileIds = [...new Set(d.fileIds ?? [])];
    await this.lib.ownFiles(u, fileIds);
    const items = d.items.filter((x) => x.question.trim());
    if (!items.length)
      throw new BadRequestException('저장할 요청을 골라 주세요.');
    const now = new Date();
    await this.prisma.consultAsk.createMany({
      data: items.map((x, i) => ({
        projectId,
        who: x.who?.trim() ?? '',
        question: x.question.trim(),
        quote: x.quote?.trim() || null,
        askedOn: x.askedOn ? day(x.askedOn) : null,
        status: x.status ?? 'NEW',
        reply: x.reply?.trim() || null,
        open: x.open ?? true,
        fileIds,
        by: u.id,
        doneAt: x.status === 'DONE' ? now : null,
        // 목록에서 캡처 순서대로 보이게
        createdAt: new Date(now.getTime() - i),
      })),
    });
    await this.audit.log({
      actor: u,
      action: 'consult.ask.add',
      target: 'Project',
      targetId: projectId,
      diff: { count: items.length },
    });
    return this.list(projectId);
  }

  async update(u: AuthUser, projectId: string, id: string, d: AskPatchDto) {
    const r = await this.prisma.consultAsk.findFirst({
      where: { id, projectId },
    });
    if (!r) throw new NotFoundException('요청을 찾지 못했어요.');
    if (d.question !== undefined && !d.question.trim())
      throw new BadRequestException('요청 내용을 적어 주세요.');
    if (d.status && !ASK_STATUS_KEYS.includes(d.status))
      throw new BadRequestException('상태가 올바르지 않아요.');
    if (d.managerId) {
      const ok = await this.prisma.user.count({ where: { id: d.managerId } });
      if (!ok) throw new BadRequestException('담당자를 찾지 못했어요.');
    }
    await this.prisma.consultAsk.update({
      where: { id },
      data: {
        who: d.who?.trim(),
        question: d.question?.trim(),
        askedOn:
          d.askedOn === undefined
            ? undefined
            : d.askedOn
              ? day(d.askedOn)
              : null,
        status: d.status,
        reply: d.reply === undefined ? undefined : d.reply?.trim() || null,
        memo: d.memo === undefined ? undefined : d.memo?.trim() || null,
        managerId: d.managerId === undefined ? undefined : d.managerId || null,
        open: d.open,
        doneAt:
          d.status === undefined || d.status === r.status
            ? undefined
            : d.status === 'DONE'
              ? new Date()
              : null,
      },
    });
    await this.audit.log({
      actor: u,
      action: 'consult.ask.update',
      target: 'ConsultAsk',
      targetId: id,
      diff: { ...d },
    });
    return this.list(projectId);
  }

  async remove(u: AuthUser, projectId: string, id: string) {
    const r = await this.prisma.consultAsk.deleteMany({
      where: { id, projectId },
    });
    if (!r.count) throw new NotFoundException('요청을 찾지 못했어요.');
    await this.audit.log({
      actor: u,
      action: 'consult.ask.remove',
      target: 'ConsultAsk',
      targetId: id,
    });
    return this.list(projectId);
  }
}
