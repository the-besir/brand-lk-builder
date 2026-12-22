import { BadRequestException, Injectable } from '@nestjs/common';
import {
  LEAD_STATUS,
  SALES_PYEONG_BANDS,
  SALES_STALE_DAYS,
} from '@the-besir/shared';
import type { AuthUser } from '../auth/auth.types';
import { isFullAccess } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';

const DAY = 86_400_000;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const kstDate = (d = new Date()) =>
  new Date(d.getTime() + 9 * 3_600_000).toISOString().slice(0, 10);
const dateOnly = (d: Date) => d.toISOString().slice(0, 10);
const day = (v: string) => new Date(`${v}T00:00:00Z`);
const gap = (a: string, b: string) =>
  Math.round((day(b).getTime() - day(a).getTime()) / DAY);
function addMonths(m: string, n: number) {
  const d = day(`${m}-01`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 7);
}

/** 상담 단계 순서. 보류(ON_HOLD)는 단계가 아니다 */
const STAGE = { NEW: 0, APPOINTMENT: 1, SURVEY: 2, QUOTED: 3, CONTRACTED: 4 };
type StageKey = keyof typeof STAGE;
const rank = (s: string | null | undefined) =>
  s && s in STAGE ? STAGE[s as StageKey] : -1;
const STAGE_KEYS = Object.keys(STAGE) as StageKey[];

/** 계산에 쓰는 문의 한 건. 날짜는 모두 KST 'YYYY-MM-DD' */
export interface SalesLead {
  id: string;
  name: string;
  siteName: string | null;
  source: string;
  status: string;
  received: string;
  areaPyeong: number | null;
  managerId: string | null;
  /** 상태 변경 이력 (to, 날짜) */
  events: { to: string | null; at: string }[];
  /** 상담 기록 남긴 날 */
  logs: string[];
  /** 견적: 문서 날짜 · 상태 · 마지막 수정일 · 손님이 마지막으로 본 날 */
  estimates: {
    date: string;
    status: string;
    updated: string;
    viewed: string | null;
  }[];
  /** 이 문의에서 나온 현장: 계약일(없으면 만든 날) · 계약 금액 */
  projects: { contracted: string; amount: number }[];
}

export interface SalesManagerRow {
  managerId: string | null;
  name: string;
  leads: number;
  consulted: number;
  quoted: number;
  contracted: number;
  hold: number;
  amount: number;
  /** 지금 진행 중(계약 · 보류 아님)인 전체 문의 · 그중 연락 끊긴 것 (기간과 상관없이) */
  open: number;
  stale: number;
}

export interface SalesStale {
  id: string;
  name: string;
  siteName: string | null;
  source: string;
  status: string;
  managerId: string | null;
  manager: string;
  received: string;
  last: string;
  lastWhat: string;
  days: number;
  limit: number;
  viewed: string | null;
}

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round(((s[m - 1] + s[m]) / 2) * 10) / 10;
};
const minOf = (xs: (string | null | undefined)[]) =>
  xs.filter((x): x is string => !!x).sort()[0] ?? null;

/** 문의 한 건이 어디까지 갔는지 · 각 단계에 처음 닿은 날 */
export function leadPath(l: SalesLead) {
  const top = Math.max(rank(l.status), ...l.events.map((e) => rank(e.to)));
  const contracted = l.projects.length > 0 || top >= STAGE.CONTRACTED;
  const firstContact = minOf([
    ...l.logs,
    ...l.events.filter((e) => e.to && e.to !== 'NEW').map((e) => e.at),
  ]);
  const quotedOn = minOf([
    ...l.events.filter((e) => e.to === 'QUOTED').map((e) => e.at),
    ...l.estimates.filter((e) => e.status !== 'DRAFT').map((e) => e.date),
  ]);
  const contractedOn = contracted
    ? minOf([
        ...l.projects.map((p) => p.contracted),
        ...l.events.filter((e) => e.to === 'CONTRACTED').map((e) => e.at),
      ])
    : null;
  return {
    top: contracted ? STAGE.CONTRACTED : Math.max(top, 0),
    contracted,
    consulted: contracted || top >= STAGE.APPOINTMENT || !!firstContact,
    quoted: contracted || top >= STAGE.QUOTED || !!quotedOn,
    amount: l.projects.reduce((a, p) => a + p.amount, 0),
    firstContact,
    quotedOn,
    contractedOn,
  };
}

/** 마지막으로 손댄 날(상담 기록 · 상태 변경 · 견적 수정 중 가장 늦은 것)과 그게 무엇이었는지 */
export function lastTouch(l: SalesLead) {
  const c: [string, string][] = [[l.received, '문의 접수']];
  for (const d of l.logs) c.push([d, '상담 기록']);
  for (const e of l.events)
    c.push([e.at, `상태 → ${LEAD_STATUS[e.to as StageKey] ?? e.to}`]);
  for (const e of l.estimates) c.push([e.updated, '견적']);
  c.sort((a, b) => (a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : 0));
  return { last: c[0][0], what: c[0][1] };
}

/** 진행 중인데 정해진 날수 넘게 기록이 없는 문의. 오래된 순 */
export function staleLeads(
  leads: SalesLead[],
  today: string,
  names: Map<string, string>,
): SalesStale[] {
  const out: SalesStale[] = [];
  for (const l of leads) {
    if (!(l.status in SALES_STALE_DAYS) || l.projects.length) continue;
    const limit = SALES_STALE_DAYS[l.status as keyof typeof SALES_STALE_DAYS];
    const t = lastTouch(l);
    const days = gap(t.last, today);
    if (days < limit) continue;
    out.push({
      id: l.id,
      name: l.name,
      siteName: l.siteName,
      source: l.source,
      status: l.status,
      managerId: l.managerId,
      manager: l.managerId
        ? (names.get(l.managerId) ?? '알 수 없음')
        : '담당 없음',
      received: l.received,
      last: t.last,
      lastWhat: t.what,
      days,
      limit,
      viewed:
        l.estimates
          .map((e) => e.viewed)
          .filter((x): x is string => !!x)
          .sort()
          .at(-1) ?? null,
    });
  }
  return out.sort(
    (a, b) => b.days - a.days || (a.received < b.received ? -1 : 1),
  );
}

/**
 * 영업 현황 계산 (순수 함수).
 * - cohort: 기간 안에 들어온 문의. 단계는 마케팅 대시보드와 같이 지금 상태와 이력 중 가장 멀리 간 곳
 * - open: 기간과 상관없이 지금 진행 중인 문의 (담당자별 진행 · 연락 끊김 수, 끊긴 목록)
 */
export function buildSales(
  cohort: SalesLead[],
  open: SalesLead[],
  today: string,
  names: Map<string, string>,
) {
  const stale = staleLeads(open, today, names);
  const rows = new Map<string, SalesManagerRow>();
  const row = (id: string | null) => {
    const k = id ?? '';
    let r = rows.get(k);
    if (!r) {
      r = {
        managerId: id,
        name: id ? (names.get(id) ?? '알 수 없음') : '담당 없음',
        leads: 0,
        consulted: 0,
        quoted: 0,
        contracted: 0,
        hold: 0,
        amount: 0,
        open: 0,
        stale: 0,
      };
      rows.set(k, r);
    }
    return r;
  };
  const total = row('total');
  total.name = '합계';
  total.managerId = null;

  const speed = {
    contact: [] as number[],
    quote: [] as number[],
    close: [] as number[],
    all: [] as number[],
  };
  const lost: Record<string, number> = {};
  const bands = SALES_PYEONG_BANDS.map((b) => ({
    key: b.key,
    label: b.label,
    leads: 0,
    quoted: 0,
    contracted: 0,
    amount: 0,
  }));
  const noArea = {
    key: 'none',
    label: '평수 모름',
    leads: 0,
    quoted: 0,
    contracted: 0,
    amount: 0,
  };

  for (const l of cohort) {
    const p = leadPath(l);
    for (const r of [row(l.managerId), total]) {
      r.leads++;
      if (p.consulted) r.consulted++;
      if (p.quoted) r.quoted++;
      if (p.contracted) {
        r.contracted++;
        r.amount += p.amount;
      }
      if (l.status === 'ON_HOLD' && !p.contracted) r.hold++;
    }
    if (p.firstContact)
      speed.contact.push(Math.max(0, gap(l.received, p.firstContact)));
    if (p.quotedOn) speed.quote.push(Math.max(0, gap(l.received, p.quotedOn)));
    if (p.quotedOn && p.contractedOn)
      speed.close.push(Math.max(0, gap(p.quotedOn, p.contractedOn)));
    if (p.contractedOn)
      speed.all.push(Math.max(0, gap(l.received, p.contractedOn)));
    if (l.status === 'ON_HOLD' && !p.contracted) {
      const at = STAGE_KEYS[p.top];
      lost[at] = (lost[at] ?? 0) + 1;
    }
    const b =
      l.areaPyeong == null
        ? noArea
        : bands[SALES_PYEONG_BANDS.findIndex((x) => l.areaPyeong! <= x.max)];
    b.leads++;
    if (p.quoted) b.quoted++;
    if (p.contracted) {
      b.contracted++;
      b.amount += p.amount;
    }
  }
  for (const l of open) {
    if (l.projects.length || !(l.status in SALES_STALE_DAYS)) continue;
    row(l.managerId).open++;
    total.open++;
  }
  for (const s of stale) {
    row(s.managerId).stale++;
    total.stale++;
  }
  rows.delete('total');
  const managers = [...rows.values()].sort(
    (a, b) =>
      b.contracted - a.contracted || b.leads - a.leads || b.open - a.open,
  );
  return {
    total,
    managers,
    speed: {
      contact: median(speed.contact),
      quote: median(speed.quote),
      close: median(speed.close),
      all: median(speed.all),
      counts: {
        contact: speed.contact.length,
        quote: speed.quote.length,
        close: speed.close.length,
        all: speed.all.length,
      },
    },
    lost: STAGE_KEYS.filter((k) => k !== 'CONTRACTED' && lost[k]).map((k) => ({
      stage: k,
      label: LEAD_STATUS[k],
      count: lost[k],
    })),
    bands: [...bands, noArea].filter((b) => b.leads),
    stale,
  };
}

type LeadRow = {
  id: string;
  name: string;
  siteName: string | null;
  source: string;
  status: string;
  receivedAt: Date;
  areaPyeong: number | null;
  managerId: string | null;
  events: { to: string | null; at: Date }[];
  logs: { createdAt: Date }[];
  estimates: {
    date: Date;
    status: string;
    updatedAt: Date;
    linkViewedAt: Date | null;
  }[];
  projects: {
    contractDate: Date | null;
    createdAt: Date;
    contractAmount: number;
  }[];
};

const SELECT = {
  id: true,
  name: true,
  siteName: true,
  source: true,
  status: true,
  receivedAt: true,
  areaPyeong: true,
  managerId: true,
  events: { where: { kind: 'status' }, select: { to: true, at: true } },
  logs: { select: { createdAt: true } },
  estimates: {
    select: { date: true, status: true, updatedAt: true, linkViewedAt: true },
  },
  projects: {
    select: { contractDate: true, createdAt: true, contractAmount: true },
  },
} as const;

export const toSalesLead = (l: LeadRow): SalesLead => ({
  id: l.id,
  name: l.name,
  siteName: l.siteName,
  source: l.source,
  status: l.status,
  received: dateOnly(l.receivedAt),
  areaPyeong: l.areaPyeong,
  managerId: l.managerId,
  events: l.events.map((e) => ({ to: e.to, at: kstDate(e.at) })),
  logs: l.logs.map((g) => kstDate(g.createdAt)),
  estimates: l.estimates.map((e) => ({
    date: dateOnly(e.date),
    status: e.status,
    updated: kstDate(e.updatedAt),
    viewed: e.linkViewedAt ? kstDate(e.linkViewedAt) : null,
  })),
  projects: l.projects.map((p) => ({
    contracted: p.contractDate
      ? dateOnly(p.contractDate)
      : kstDate(p.createdAt),
    amount: p.contractAmount,
  })),
});

/**
 * 영업 현황 (메뉴 lead): 담당자별 성과 · 단계별 걸린 날 · 어디서 놓쳤나 · 평수대별 계약률 · 연락 끊긴 문의.
 * 채널별 전환 · 광고비는 마케팅 대시보드에 있다. 계약 금액은 대표 · 수금 권한이 있는 사람에게만 보인다.
 */
@Injectable()
export class SalesService {
  constructor(private readonly prisma: PrismaService) {}

  /** 진행 중이고 계약 전인 문의 전부 (연락 끊김 판단용) */
  async openLeads() {
    const rows = await this.prisma.lead.findMany({
      where: { status: { in: Object.keys(SALES_STALE_DAYS) as never[] } },
      select: SELECT,
    });
    return rows.map(toSalesLead);
  }

  async names() {
    const us = await this.prisma.user.findMany({
      select: { id: true, name: true },
    });
    return new Map(us.map((u) => [u.id, u.name]));
  }

  async overview(u: AuthUser, fromQ?: string, toQ?: string) {
    const today = kstDate();
    const to = toQ ?? today.slice(0, 7);
    const from = fromQ ?? addMonths(to, -5);
    if (!MONTH.test(from) || !MONTH.test(to) || from > to)
      throw new BadRequestException(
        '기간은 YYYY-MM 으로, 시작이 끝보다 앞서게 주세요.',
      );
    if (addMonths(from, 24) <= to)
      throw new BadRequestException('기간은 24개월까지 볼 수 있어요.');
    const [cohort, open, names] = await Promise.all([
      this.prisma.lead.findMany({
        where: {
          receivedAt: {
            gte: day(`${from}-01`),
            lt: day(`${addMonths(to, 1)}-01`),
          },
        },
        select: SELECT,
      }),
      this.openLeads(),
      this.names(),
    ]);
    const r = buildSales(cohort.map(toSalesLead), open, today, names);
    const money = isFullAccess(u.kind) || (u.access.fin ?? 'NONE') !== 'NONE';
    if (!money) {
      r.total.amount = 0;
      for (const m of r.managers) m.amount = 0;
      for (const b of r.bands) b.amount = 0;
    }
    return { from, to, today, money, ...r };
  }
}
