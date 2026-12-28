import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type { ConsultLog, ConsultTodo, LeadLog, Prisma } from '@prisma/client';
import { TRADES } from '@the-besir/shared';
import { AiService } from '../ai/ai.service';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import { FilesService } from '../files/files.service';
import { PrismaService } from '../prisma/prisma.service';
import type { ConsultLogDto, QuoteDto, TodoDto } from './consult.dto';
import { day, iso, kstToday, WorkLib } from './work-lib';

export interface Summary {
  text: string;
  trades: { trade: string; note: string }[];
  todos: { text: string; date: string | null }[];
  at: string;
  /** 누가 만든 요약인지. ai: Claude, example: AI 가 안 될 때 쓰는 규칙 요약 (예전 기록은 비어 있음) */
  by?: 'ai' | 'example';
}

const SUMMARY_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['text', 'trades', 'todos'],
  properties: {
    text: { type: 'string' },
    trades: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['trade', 'note'],
        properties: {
          trade: { type: 'string', enum: [...TRADES] },
          note: { type: 'string' },
        },
      },
    },
    todos: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['text', 'date'],
        properties: {
          text: { type: 'string' },
          date: { type: ['string', 'null'] },
        },
      },
    },
  },
} as const;

const SUMMARY_INSTRUCTIONS = `너는 인테리어 회사 영업 담당자의 상담 기록을 정리한다.
- text: 상담 핵심을 2~3문장으로. 손님이 원하는 것과 정해진 것 위주. 300자 이내.
- trades: 공정(공종)별로 나온 이야기. trade 는 주어진 목록의 이름 그대로, note 는 그 공정에 대해 손님이 원하거나 정한 것을 120자 이내로. 이야기가 없는 공정은 넣지 않는다.
- todos: 회사나 손님이 앞으로 해야 할 일, 아직 정하지 못한 것, 약속. 한 줄씩 200자 이내, 최대 10개. 날짜가 나오면 date 에 YYYY-MM-DD, 없으면 null. 해를 말하지 않은 날짜는 오늘 이후 가장 가까운 날로 본다.
- 기록에 없는 내용은 지어내지 않는다. 금액 · 이름 · 날짜는 적힌 그대로 옮긴다.
- 말투는 짧은 메모체(예: '거실 바닥은 강마루로 정함').`;

const isDate = (v: unknown): v is string =>
  typeof v === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(v) &&
  !Number.isNaN(Date.parse(v));

/** AI 답을 Summary 로 (모양이 틀린 것은 버린다) */
export function toSummary(raw: unknown): Summary {
  const r = (raw ?? {}) as Record<string, unknown>;
  const arr = (v: unknown) =>
    (Array.isArray(v) ? v : []) as Record<string, unknown>[];
  const str = (v: unknown, n: number) =>
    typeof v === 'string' ? v.trim().slice(0, n) : '';
  const known = new Set<string>(TRADES);
  const seen = new Set<string>();
  return {
    text: str(r.text, 300),
    trades: arr(r.trades)
      .map((t) => ({ trade: str(t.trade, 40), note: str(t.note, 120) }))
      .filter(
        (t) =>
          known.has(t.trade) &&
          t.note &&
          !seen.has(t.trade) &&
          !!seen.add(t.trade),
      ),
    todos: arr(r.todos)
      .map((t) => ({
        text: str(t.text, 200),
        date: isDate(t.date) ? t.date : null,
      }))
      .filter((t) => t.text)
      .slice(0, 10),
    at: new Date().toISOString(),
    by: 'ai',
  };
}

/** 2026-12-27 + 지금 시각 → 그날 그 시각 (적은 날을 고르면 기록 시각도 그날로) */
const atDay = (date: string | undefined, base = new Date()) =>
  date ? new Date(`${date.slice(0, 10)}${base.toISOString().slice(10)}`) : base;

/** '12/30' · '12월 30일' · '2026-12-30' 을 날짜로 */
function findDate(s: string): string | null {
  const y = Number(kstToday().slice(0, 4));
  const full = /(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  const short = /(\d{1,2})\s*(?:\/|월\s*)(\d{1,2})\s*일?/.exec(s);
  const [yy, mm, dd] = full
    ? [Number(full[1]), Number(full[2]), Number(full[3])]
    : short
      ? [y, Number(short[1]), Number(short[2])]
      : [0, 0, 0];
  if (!yy || mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
  const at = (n: number) =>
    `${n}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
  // 해를 안 적은 날짜가 이미 지났으면 내년으로 본다 (12월에 '1/5')
  return !full && at(yy) < kstToday() ? at(yy + 1) : at(yy);
}

/**
 * 예시 요약 (AI 는 2차). 문장을 나눠서
 * - 공정 이름(가설·철거 → 가설 · 철거 둘 다)이 나오는 문장은 공정별 메모로
 * - '하기로 · 까지 · 예정 · 보내 · 알려 · 확인' 이 나오는 문장은 할 일로 (날짜가 보이면 날짜도)
 */
export function exampleSummary(content: string): Summary {
  const lines = content
    .split(/(?<=[.!?。])\s+|\n+/)
    .map((x) => x.trim())
    .filter(Boolean);
  const trades: Summary['trades'] = [];
  for (const t of TRADES) {
    const words = t.split('·').map((w) => w.trim());
    const hit = lines.find((l) => words.some((w) => w && l.includes(w)));
    if (hit) trades.push({ trade: t, note: hit.slice(0, 120) });
  }
  const todos = lines
    .filter((l) => /하기로|까지|예정|보내|알려|확인|정하/.test(l))
    .slice(0, 10)
    .map((l) => ({ text: l.slice(0, 200), date: findDate(l) }));
  return {
    text: lines.slice(0, 2).join(' ').slice(0, 300) || content.slice(0, 300),
    trades,
    todos,
    at: new Date().toISOString(),
    by: 'example',
  };
}

/** 프로젝트 > 상담: 상담 기록 · 안 정해진 것 · 견적상담 */
@Injectable()
export class ConsultService {
  private readonly logger = new Logger(ConsultService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly files: FilesService,
    private readonly lib: WorkLib,
    private readonly ai: AiService,
  ) {}

  private async logs(projectId: string) {
    const rows = await this.prisma.consultLog.findMany({
      where: { projectId },
      orderBy: { createdAt: 'desc' },
      take: 300,
    });
    const fileIds = [
      ...new Set(rows.flatMap((r) => [...r.fileIds, ...r.openFileIds])),
    ];
    const [fs, names] = await Promise.all([
      fileIds.length
        ? this.prisma.fileObject.findMany({
            where: { id: { in: fileIds } },
            select: { id: true, key: true },
          })
        : [],
      this.lib.names([
        ...rows.map((r) => r.by),
        ...rows.flatMap((r) => r.tags),
      ]),
    ]);
    const urls = await this.files.urls(fs);
    return rows.map((r: ConsultLog) => ({
      id: r.id,
      content: r.content,
      createdAt: r.createdAt.toISOString(),
      byName: r.by ? (names[r.by] ?? null) : null,
      kind: r.kind,
      who: r.who,
      tags: r.tags
        .filter((t) => names[t])
        .map((t) => ({ id: t, name: names[t] })),
      photos: r.fileIds.map((f) => ({ fileId: f, url: urls[f] ?? null })),
      summary: (r.summary as Summary | null) ?? null,
      confirmed: r.confirmed,
      open: r.open,
      openText: r.openText,
      openFileIds: r.open ? r.openFileIds : null,
    }));
  }

  private async todos(projectId: string) {
    const rows = await this.prisma.consultTodo.findMany({
      where: { projectId },
      orderBy: [{ done: 'asc' }, { createdAt: 'asc' }],
    });
    // 사무실 달력에 올린 것 (office.prisma OfficeEvent, refType consultTodo)
    const evs = rows.length
      ? await this.prisma.officeEvent.findMany({
          where: {
            refType: 'consultTodo',
            refId: { in: rows.map((t) => t.id) },
          },
          select: { id: true, refId: true },
        })
      : [];
    const ev = new Map(evs.map((e) => [e.refId, e.id]));
    return rows.map((t: ConsultTodo) => ({
      id: t.id,
      text: t.text,
      date: t.date ? iso(t.date) : null,
      done: t.done,
      eventId: ev.get(t.id),
    }));
  }

  /** 상담 할 일을 사무실 달력 일정으로 (현장 · 날짜 · 올린 사람 담당). 이미 올렸으면 날짜만 맞춘다 */
  async todoToCalendar(u: AuthUser, projectId: string, id: string) {
    const p = await this.lib.project(projectId);
    const t = await this.prisma.consultTodo.findFirst({
      where: { id, projectId },
    });
    if (!t) throw new NotFoundException('찾지 못했어요.');
    if (!t.date) throw new BadRequestException('날짜를 먼저 정해 주세요.');
    const was = await this.prisma.officeEvent.findFirst({
      where: { refType: 'consultTodo', refId: t.id },
      select: { id: true },
    });
    const data = {
      title: `${t.text} · ${p.name}`.slice(0, 80),
      date: t.date,
      projectId,
      assigneeIds: [u.id],
      tag: '미팅',
    };
    const e = was
      ? await this.prisma.officeEvent.update({ where: { id: was.id }, data })
      : await this.prisma.officeEvent.create({
          data: { ...data, refType: 'consultTodo', refId: t.id, by: u.id },
        });
    await this.audit.log({
      actor: u,
      action: 'consult.todo.calendar',
      target: 'OfficeEvent',
      targetId: e.id,
    });
    return this.todos(projectId);
  }

  private async quote(projectId: string) {
    const p = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: { consultQuote: true },
    });
    return (
      (p?.consultQuote as unknown as QuoteDto | null) ?? {
        checked: [],
        memos: [],
      }
    );
  }

  async get(projectId: string) {
    await this.lib.project(projectId);
    const p = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: { leadId: true },
    });
    const [logs, pending, quote, upcoming, leadLogs] = await Promise.all([
      this.logs(projectId),
      this.todos(projectId),
      this.quote(projectId),
      p?.leadId
        ? this.prisma.leadLog.findMany({
            where: {
              leadId: p.leadId,
              done: false,
              scheduledAt: { gte: day(kstToday()) },
            },
            orderBy: { scheduledAt: 'asc' },
            take: 10,
          })
        : Promise.resolve([] as LeadLog[]),
      p?.leadId ? this.leadLogs(p.leadId) : Promise.resolve([]),
    ]);
    return {
      leadId: p?.leadId ?? null,
      logs,
      leadLogs,
      upcoming: upcoming.map((l) => {
        const k = new Date(
          l.scheduledAt!.getTime() + 9 * 3600_000,
        ).toISOString();
        const time = k.slice(11, 16);
        return {
          id: l.id,
          title: l.content.slice(0, 60),
          date: k.slice(0, 10),
          time: time === '00:00' ? null : time,
        };
      }),
      pending,
      quote,
    };
  }

  /**
   * 문의 · 상담(손님 상담 창 · 옆 패널)에서 적은 기록. 상담 기록은 한 줄로 보여서,
   * 현장의 상담 탭에도 같은 손님의 문의 기록이 함께 나온다
   */
  private async leadLogs(leadId: string) {
    const rows = await this.prisma.leadLog.findMany({
      where: { leadId },
      orderBy: { createdAt: 'desc' },
      take: 300,
    });
    const names = await this.lib.names(rows.map((r) => r.by));
    return rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      content: r.content,
      createdAt: r.createdAt.toISOString(),
      byName: r.by ? (names[r.by] ?? null) : null,
      scheduledAt: r.scheduledAt?.toISOString() ?? null,
      done: r.done,
    }));
  }

  /* ───────── 상담 기록 ───────── */

  private async checkTags(tags: string[] | undefined) {
    if (!tags?.length) return tags;
    const us = await this.prisma.user.findMany({
      where: { id: { in: tags }, kind: { in: ['ADMIN', 'STAFF', 'OPERATOR'] } },
      select: { id: true },
    });
    return us.map((u) => u.id);
  }

  async addLog(u: AuthUser, projectId: string, d: ConsultLogDto) {
    await this.lib.project(projectId);
    const fileIds = [...new Set(d.fileIds ?? [])];
    await this.lib.ownFiles(u, fileIds);
    if (!d.content?.trim() && !fileIds.length)
      throw new BadRequestException('상담 내용을 적어 주세요.');
    const l = await this.prisma.consultLog.create({
      data: {
        projectId,
        kind: d.kind ?? '통화',
        who: d.who?.trim() ?? '',
        content: d.content?.trim() ?? '',
        tags: (await this.checkTags(d.tags)) ?? [],
        fileIds,
        by: u.id,
        createdAt: atDay(d.date),
      },
    });
    await this.audit.log({
      actor: u,
      action: 'consult.create',
      target: 'ConsultLog',
      targetId: l.id,
    });
    return { id: l.id };
  }

  private async log(projectId: string, id: string) {
    const l = await this.prisma.consultLog.findFirst({
      where: { id, projectId },
    });
    if (!l) throw new NotFoundException('상담 기록을 찾지 못했어요.');
    return l;
  }

  async editLog(u: AuthUser, projectId: string, id: string, d: ConsultLogDto) {
    const l = await this.log(projectId, id);
    if (d.fileIds)
      await this.lib.ownFiles(
        u,
        d.fileIds.filter((f) => !l.fileIds.includes(f)),
      );
    if (d.openFileIds) {
      const mine = new Set(d.fileIds ?? l.fileIds);
      if (d.openFileIds.some((f) => !mine.has(f)))
        throw new BadRequestException(
          '이 기록의 사진만 고객에게 보일 수 있어요.',
        );
    }
    await this.prisma.consultLog.update({
      where: { id },
      data: {
        content: d.content?.trim(),
        kind: d.kind,
        who: d.who?.trim(),
        tags: await this.checkTags(d.tags),
        fileIds: d.fileIds ? [...new Set(d.fileIds)] : undefined,
        createdAt: d.date ? atDay(d.date, l.createdAt) : undefined,
        open: d.open,
        openText:
          d.openText === undefined ? undefined : d.openText?.trim() || null,
        openFileIds: d.openFileIds,
        confirmed: d.confirmed,
      },
    });
    // 요약을 확인하면 요약의 할 일을 '안 정해진 것'으로 (한 번만)
    if (d.confirmed && !l.confirmed && l.summary) {
      const s = l.summary as unknown as Summary;
      if (s.todos.length)
        await this.prisma.consultTodo.createMany({
          data: s.todos.map((t) => ({
            projectId,
            logId: id,
            text: t.text,
            date: t.date ? day(t.date) : null,
          })),
        });
    }
    await this.audit.log({
      actor: u,
      action: 'consult.update',
      target: 'ConsultLog',
      targetId: id,
      diff: { open: d.open, confirmed: d.confirmed },
    });
    return { id };
  }

  async removeLog(u: AuthUser, projectId: string, id: string) {
    await this.log(projectId, id);
    await this.prisma.consultLog.delete({ where: { id } });
    await this.audit.log({
      actor: u,
      action: 'consult.delete',
      target: 'ConsultLog',
      targetId: id,
    });
    return { ok: true };
  }

  async summarize(u: AuthUser, projectId: string, id: string) {
    const l = await this.log(projectId, id);
    const summary = await this.aiSummary(l).catch(
      (e: Error) => {
        this.logger.warn(`상담 요약 AI 실패, 규칙 요약으로: ${e.message}`);
        return exampleSummary(l.content);
      },
    );
    await this.prisma.consultLog.update({
      where: { id },
      data: {
        summary: summary as unknown as Prisma.InputJsonValue,
        confirmed: false,
      },
    });
    return { summary, ai: summary.by === 'ai' };
  }

  /** Claude 로 요약. 글이 너무 짧으면 부르지 않고 규칙 요약 */
  private async aiSummary(l: ConsultLog): Promise<Summary> {
    const content = l.content.trim();
    if (content.length < 20) return exampleSummary(content);
    const raw = await this.ai.readText({
      task: 'consult.summary',
      refType: 'ConsultLog',
      refId: l.id,
      instructions: SUMMARY_INSTRUCTIONS,
      prompt: [
        `오늘: ${kstToday()}`,
        `기록한 날: ${iso(new Date(l.createdAt.getTime() + 9 * 3600_000))}`,
        l.kind ? `방식: ${l.kind}` : '',
        l.who ? `상대: ${l.who}` : '',
        `공정 목록: ${TRADES.join(', ')}`,
        '',
        '상담 기록:',
        content.slice(0, 20000),
      ]
        .filter((x) => x !== '')
        .join('\n'),
      schema: SUMMARY_SCHEMA as unknown as Record<string, unknown>,
    });
    const s = toSummary(raw);
    if (!s.text) s.text = content.slice(0, 300);
    return s;
  }

  /* ───────── 안 정해진 것 ───────── */

  async addTodo(u: AuthUser, projectId: string, d: TodoDto) {
    await this.lib.project(projectId);
    if (!d.text?.trim()) throw new BadRequestException('한 줄을 적어 주세요.');
    await this.prisma.consultTodo.create({
      data: {
        projectId,
        text: d.text.trim(),
        date: d.date ? day(d.date) : null,
      },
    });
    return this.todos(projectId);
  }

  async editTodo(projectId: string, id: string, d: TodoDto) {
    const t = await this.prisma.consultTodo.findFirst({
      where: { id, projectId },
    });
    if (!t) throw new NotFoundException('찾지 못했어요.');
    await this.prisma.consultTodo.update({
      where: { id },
      data: {
        text: d.text?.trim(),
        date: d.date === undefined ? undefined : d.date ? day(d.date) : null,
        done: d.done,
      },
    });
    // 달력에 올린 일정의 날짜를 따라 바꾼다 (날짜를 지우면 일정도 지운다)
    if (d.date !== undefined) {
      if (d.date)
        await this.prisma.officeEvent.updateMany({
          where: { refType: 'consultTodo', refId: id },
          data: { date: day(d.date) },
        });
      else
        await this.prisma.officeEvent.deleteMany({
          where: { refType: 'consultTodo', refId: id },
        });
    }
    return this.todos(projectId);
  }

  async removeTodo(projectId: string, id: string) {
    const n = await this.prisma.consultTodo.deleteMany({
      where: { id, projectId },
    });
    // 달력에 올린 일정도 같이 지운다
    if (n.count)
      await this.prisma.officeEvent.deleteMany({
        where: { refType: 'consultTodo', refId: id },
      });
    return this.todos(projectId);
  }

  /* ───────── 견적상담 ───────── */

  async setQuote(u: AuthUser, projectId: string, d: QuoteDto) {
    await this.lib.project(projectId);
    const q = {
      checked: [...new Set(d.checked)],
      memos: d.memos.map((m) => ({
        id: m.id,
        trade: m.trade ?? null,
        text: m.text.trim(),
        at: m.at || new Date().toISOString(),
        by: m.by || u.name,
      })),
    };
    await this.prisma.project.update({
      where: { id: projectId },
      data: { consultQuote: q },
    });
    return q;
  }
}
