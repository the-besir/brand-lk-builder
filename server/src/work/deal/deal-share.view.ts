import {
  FINISH_PART_KEYS,
  type DriveShow,
  type ShareContact,
  type ShareDate,
  type ShareQuote,
  type ShareThemeKey,
} from '@the-besir/shared';
import type { FilesService } from '../../files/files.service';
import type { PrismaService } from '../../prisma/prisma.service';

/**
 * 고객 페이지 덧붙임 (Setting 'projx.share.<현장>'). 콘솔 share-studio 가 고치고,
 * 손님 화면(share/:token)은 dealShareView 로 이 값을 붙여 받는다.
 */
export interface ShareState {
  titles: Record<string, { title?: string; desc?: string }>;
  badge: boolean;
  /** null 이면 회사 기본 색 */
  theme: ShareThemeKey | null;
  newsBody: boolean;
  finishNote: boolean;
  finishParts: string[];
  asLock: boolean;
  surveyOff: boolean;
  /** 손님이 안내 문자를 그만 받기로 한 때 (ISO). 받는 중이면 null */
  optOut: string | null;
  sched: { view: 'list' | 'cal'; from: string | null; to: string | null };
  contacts: ShareContact[];
  dates: ShareDate[];
  quotes: ShareQuote[];
  designOrder: string[];
  /** 하나씩 골라 내린 것 (공정 · 마감재 · 시안) */
  hide: { sched?: string[]; finish?: string[]; design?: string[] };
}
export interface ShareBase {
  theme: ShareThemeKey;
  titles: Record<string, { title?: string; desc?: string }>;
}

export const SHARE_STATE_DEFAULT: ShareState = {
  titles: {},
  badge: true,
  theme: null,
  newsBody: true,
  finishNote: true,
  finishParts: [...FINISH_PART_KEYS],
  asLock: false,
  surveyOff: false,
  optOut: null,
  sched: { view: 'list', from: null, to: null },
  contacts: [],
  dates: [],
  quotes: [],
  designOrder: [],
  hide: {},
};
export const SHARE_BASE_DEFAULT: ShareBase = { theme: 'green', titles: {} };

type Db = Pick<
  PrismaService,
  | 'setting'
  | 'siteLog'
  | 'sitePhoto'
  | 'consultLog'
  | 'consultAsk'
  | 'driveDoc'
  | 'dealShareComment'
  | 'dealProject'
  | 'homeClientItem'
  | 'fileObject'
  | 'boardTaskExtra'
>;

async function setting<T>(db: Db, key: string, fallback: T): Promise<T> {
  const s = await db.setting.findUnique({ where: { key } });
  return (s?.value as T | undefined) ?? fallback;
}

export async function readShareState(db: Db, projectId: string) {
  const [s, base] = await Promise.all([
    setting<Partial<ShareState>>(db, `projx.share.${projectId}`, {}),
    setting<Partial<ShareBase>>(db, 'projx.share.base', {}),
  ]);
  return {
    state: { ...SHARE_STATE_DEFAULT, ...s, hide: { ...(s.hide ?? {}) } },
    base: { ...SHARE_BASE_DEFAULT, ...base },
  };
}

/** 드라이브 시안 칸 보이기 설정 (DriveService 와 같은 키) */
export async function designShow(
  db: Db,
  projectId: string,
): Promise<DriveShow> {
  type F = { name: string; show: DriveShow; lock: boolean };
  const fs =
    (await setting<F[] | null>(db, `drive.folders.${projectId}`, null)) ??
    (await setting<F[] | null>(db, 'drive.base', null));
  // 처음 칸 설정: 시안은 고객에게 보인다
  if (!fs) return 'all';
  const f = fs.find((x) => x.name === '시안');
  return !f || f.lock ? 'off' : f.show;
}

export const showAllows = (show: DriveShow, mime: string) =>
  show === 'all' ||
  (show === 'photo' && mime.startsWith('image/')) ||
  (show === 'file' && !mime.startsWith('image/'));

/** 시안 칸의 최신 버전들 (버전 묶음마다 하나) */
export async function designDocs(db: Db, projectId: string) {
  const rows = await db.driveDoc.findMany({
    where: { projectId, folder: '시안', deletedAt: null },
    include: { file: { select: { id: true, key: true, mime: true } } },
    orderBy: [{ createdAt: 'desc' }],
  });
  const latest = new Map<string, (typeof rows)[number]>();
  for (const r of rows) {
    const k = r.root ?? r.id;
    const was = latest.get(k);
    if (!was || r.no > was.no) latest.set(k, r);
  }
  return [...latest.values()];
}

type Base = Record<string, unknown> & {
  sections: string[];
  tasks: { id: string; startDate: unknown; endDate: unknown }[] | null;
  finishes: unknown[] | null;
  changes: { orders: { id: string }[] } | null;
  survey?: unknown;
};

/**
 * share/:token 응답에 고객 페이지 덧붙임(extra) · 가전 가구(items) · 공개 현장일지(siteLogs)를 붙이고,
 * 하나씩 내린 공정 · 마감재 · 변경 공사를 뺀다. ShareService.view 가 마지막에 부른다
 */
export async function dealShareView<T extends Base>(
  db: Db,
  files: Pick<FilesService, 'urls'>,
  projectId: string,
  out: T,
) {
  const has = (k: string) => out.sections.includes(k);
  const { state: x, base } = await readShareState(db, projectId);
  const hidden = (k: keyof ShareState['hide']) => new Set(x.hide[k] ?? []);

  // 공정: 고객 페이지에서 내린 것 · 일정판에서 '고객에게 숨김'으로 둔 것 빼기
  const hs = hidden('sched');
  if (out.tasks?.length) {
    const board = await db.boardTaskExtra.findMany({
      where: { projectId, hideFromClient: true },
      select: { taskId: true },
    });
    for (const b of board) hs.add(b.taskId);
  }
  // 고객에게 보이는 기간(고르지 않으면 일정 있는 구간 전체): 그 기간에 걸친 공정만
  const from = x.sched.from;
  const to = x.sched.to;
  const ymdOf = (v: unknown) =>
    v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10);
  const tasks =
    out.tasks?.filter(
      (t) =>
        !hs.has(t.id) &&
        (!from || ymdOf(t.endDate) >= from) &&
        (!to || ymdOf(t.startDate) <= to),
    ) ?? null;
  // 마감재: '마감재' 칸을 끄면 null, 내린 것 · 비고 숨김
  const hf = hidden('finish');
  const finishes =
    out.finishes && x.finishParts.includes('mat')
      ? (out.finishes as { id: string; note: string | null }[])
          .filter((f) => !hf.has(f.id))
          .map((f) => (x.finishNote ? f : { ...f, note: null }))
      : null;
  // 변경 공사: 계약 금액 탭에서 내린 것 빼기
  const deal = await db.dealProject.findUnique({ where: { projectId } });
  const hc = new Set(
    (deal?.money as { hiddenChanges?: string[] } | null)?.hiddenChanges ?? [],
  );
  let changes = out.changes;
  if (changes) {
    const orders = changes.orders.filter((o) => !hc.has(o.id));
    changes = orders.length ? { ...changes, orders } : null;
  }

  // 공개한 현장일지 (open)
  const logs = await db.siteLog.findMany({
    where: { projectId, open: true },
    orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
    take: 200,
    select: {
      id: true,
      date: true,
      trades: true,
      content: true,
      photos: {
        where: { hidden: false },
        select: { id: true, file: { select: { id: true, key: true } } },
      },
    },
  });
  const day = (d: Date) => d.toISOString().slice(0, 10);

  let news: unknown = null;
  if (has('news')) {
    const [comments, urls] = await Promise.all([
      db.dealShareComment.findMany({
        where: { projectId },
        orderBy: { createdAt: 'asc' },
        take: 500,
      }),
      files.urls(logs.flatMap((l) => l.photos.map((p) => p.file))),
    ]);
    news = {
      logs: logs.map((l) => ({
        id: l.id,
        date: day(l.date),
        trades: l.trades,
        content: x.newsBody ? l.content : '',
        photos: l.photos.map((p) => ({
          id: p.id,
          url: urls[p.file.id] ?? null,
        })),
      })),
      comments: comments.map((c) => ({
        id: c.id,
        at: c.createdAt.toISOString(),
        from: c.from as 'customer' | 'staff',
        name: c.name,
        logId: c.logId,
        text: c.text,
      })),
    };
  }

  let talk: unknown = null;
  if (has('talk')) {
    const rows = await db.consultLog.findMany({
      where: { projectId, open: true, openText: { not: null } },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    const ids = rows.flatMap((r) => r.openFileIds);
    const fs = ids.length
      ? await db.fileObject.findMany({
          where: { id: { in: ids } },
          select: { id: true, key: true },
        })
      : [];
    const urls = await files.urls(fs);
    talk = rows.map((r) => ({
      id: r.id,
      date: day(r.createdAt),
      kind: r.kind,
      text: r.openText ?? '',
      photos: r.openFileIds.map((id) => ({ id, url: urls[id] ?? null })),
    }));
  }

  let designs: unknown = null;
  if (has('design')) {
    const show = await designShow(db, projectId);
    const hd = hidden('design');
    const docs =
      show === 'off'
        ? []
        : (await designDocs(db, projectId)).filter(
            (d) => showAllows(show, d.file.mime) && !hd.has(d.root ?? d.id),
          );
    const rank = (d: { id: string; root: string | null }) => {
      const i = x.designOrder.indexOf(d.root ?? d.id);
      return i < 0 ? 9999 : i;
    };
    docs.sort((a, b) => rank(a) - rank(b));
    const urls = await files.urls(docs.map((d) => d.file));
    designs = docs.map((d) => ({
      id: d.id,
      title: d.title,
      note: d.sub,
      date: day(d.createdAt),
      mime: d.file.mime,
      url: urls[d.file.id] ?? null,
    }));
  }

  // 손님이 적은 가전 · 가구: 마감재 칸이 켜져 있고 가전 · 가구 중 하나라도 켰을 때
  const kinds = x.finishParts.filter((k) => k !== 'mat');
  const items =
    has('finish') && kinds.length
      ? (
          await db.homeClientItem.findMany({
            where: { projectId, kind: { in: kinds } },
            orderBy: { createdAt: 'asc' },
          })
        ).map((r) => ({
          name: r.name,
          kind: r.kind,
          model: r.model,
          size: r.size,
          checked: r.checked,
        }))
      : null;

  // 요청 처리 현황: 요청 체크에서 공개한 손님 질문 · 요청과 상태 (원문 · 내부 메모 · 담당자는 빼고)
  const asks = has('ask')
    ? (
        await db.consultAsk.findMany({
          where: { projectId, open: true },
          orderBy: { createdAt: 'desc' },
          take: 200,
          select: {
            id: true,
            question: true,
            status: true,
            reply: true,
            askedOn: true,
            doneAt: true,
            updatedAt: true,
          },
        })
      ).map((r) => ({
        id: r.id,
        question: r.question,
        status: r.status,
        reply: r.reply,
        askedOn: r.askedOn ? day(r.askedOn) : null,
        doneAt: r.doneAt?.toISOString() ?? null,
        updatedAt: r.updatedAt.toISOString(),
      }))
    : null;

  return {
    ...out,
    tasks,
    finishes,
    changes,
    asks,
    survey: x.surveyOff ? null : out.survey,
    extra: {
      theme: x.theme ?? base.theme,
      titles: { ...base.titles, ...x.titles },
      badge: x.badge,
      sched: x.sched,
      finishParts: x.finishParts,
      asLock: x.asLock,
      optOut: !!x.optOut,
      news,
      talk,
      dates: has('dates') ? x.dates : null,
      contacts: has('contact') ? x.contacts : null,
      quotes: has('quote')
        ? x.quotes.map(({ estimateId: _e, ...q }) => ({
            ...q,
            memo: q.showNote ? q.memo : null,
          }))
        : null,
      designs,
    },
    items,
    siteLogs: has('photos')
      ? logs.map((l) => ({ id: l.id, date: day(l.date), content: l.content }))
      : [],
  };
}
