import { cache } from 'react';
import { read } from '@/api';
import type { ShareComment, ShareContact, ShareDate, ShareQuote, ShareThemeKey } from '@the-besir/shared';

/** 고객 페이지 데이터 (server /api/v1/share/:token 응답 모양) */

export interface ShareTask {
  id: string;
  trade: string;
  name: string;
  startDate: string;
  endDate: string;
  done: boolean;
}
export interface SharePhoto {
  id: string;
  trade: string | null;
  caption: string | null;
  takenAt: string | null;
  url: string | null;
}
export interface ShareFinish {
  id: string;
  space: string;
  category: string;
  brand: string | null;
  name: string;
  spec: string | null;
  qty: number | null;
  unit: string | null;
  note: string | null;
  status: 'CANDIDATE' | 'CONFIRMED' | 'ORDERED';
  confirmedAt: string | null;
  photoUrl: string | null;
}
export interface ShareAsk {
  id: string;
  question: string;
  status: 'NEW' | 'CHECKING' | 'DOING' | 'DONE' | 'HOLD';
  reply: string | null;
  askedOn: string | null;
  doneAt: string | null;
  updatedAt: string;
}
export interface ShareMilestone {
  id: string;
  label: string;
  amount: number;
  paid: number;
  dueDate: string | null;
  state: 'PAID' | 'PARTIAL' | 'OVERDUE' | 'DUE';
}
export interface ShareAs {
  id: string;
  no: string;
  title: string;
  trade: string | null;
  status: 'RECEIVED' | 'SCHEDULED' | 'DONE' | 'CANCELED';
  visitAt: string | null;
  doneAt: string | null;
  resolution: string | null;
  createdAt: string;
  warranty: { end: string | null; inWarranty: boolean | null };
  photos: { id: string; kind: string; url: string | null }[];
}
export interface ContractSnapshot {
  projectName: string;
  address: string;
  areaPyeong: number | null;
  startDate: string | null;
  endDate: string | null;
  contractDate: string | null;
  amount: number;
  amountKo: string;
  supply: number;
  vat: number;
  estimate: string | null;
  customer: string;
  milestones: { label: string; ratio: number | null; amount: number; dueDate: string | null; memo: string | null }[];
  company: { name: string; ceo: string; bizNo: string; address: string; phone: string };
  account: string;
  terms: { title: string; body: string }[];
}
export interface ShareContract {
  status: 'REQUESTED' | 'SIGNED';
  snapshot: ContractSnapshot;
  hash: string;
  signerName: string | null;
  signImage: string | null;
  signedAt: string | null;
  needsPhone: boolean;
}

export interface ShareChange {
  id: string;
  seq: number;
  title: string;
  reason: string;
  items: { name: string; spec: string; qty: number; unit: string; price: number }[];
  supply: number;
  vat: number;
  total: number;
  status: 'REQUESTED' | 'APPROVED';
  hash: string | null;
  requestedAt: string | null;
  approvedVia: 'CUSTOMER' | 'STAFF' | null;
  approvedAt: string | null;
  signerName: string | null;
  signImage: string | null;
}

export interface ShareCompletion {
  status: 'REQUESTED' | 'SIGNED' | 'RECORDED';
  snapshot: {
    projectName: string;
    completedOn: string;
    startDate: string | null;
    contractAmount: number;
    changes: number;
    paid: number;
    outstanding: number;
    unpaid: { label: string; amount: number; dueDate: string | null }[];
    punch: string[];
    warranty: { years: number; trades: string[]; until: string }[];
    warrantyNote: string;
    company: { name: string; phone: string };
    account: string;
  };
  hash: string;
  signerName: string | null;
  signImage: string | null;
  signedAt: string | null;
  needsPhone: boolean;
}

/** 담당자가 고객 페이지에 공개한 문서 (도면 · 허가 등) */
export interface ShareDoc {
  id: string;
  kind: string;
  title: string;
  note: string | null;
  date: string | null;
  mime: string;
  size: number;
  url: string | null;
}

/** 담당자가 올린 주간 공사 보고 */
export interface ShareWeek {
  id: string;
  from: string;
  to: string;
  progress: number | null;
  text: string;
  photos: { id: string; caption: string | null; trade: string | null; url: string | null }[];
}

/** 손볼 곳 (펀치리스트). 업체 이름은 오지 않는다 */
export interface SharePunch {
  canAdd: boolean;
  items: {
    id: string;
    no: number;
    location: string;
    content: string;
    status: 'OPEN' | 'DONE';
    source: string;
    dueDate: string | null;
    doneAt: string | null;
    doneNote: string | null;
    photos: { id: string; kind: string; url: string | null }[];
  }[];
  summary: { total: number; open: number; done: number; late: number };
}

/** 품질 점검표 (끝낸 · 보이기로 한 것만, 내부 메모 · 사람 이름 없음) */
export interface ShareInspection {
  id: string;
  trade: string;
  title: string;
  doneAt: string | null;
  items: { key: string; label: string; result: 'ok' | 'fix' | 'na' | null; note: string | null; punchNo: number | null }[];
  photos: { id: string; itemKey: string | null; url: string | null }[];
}

/** 만족도 조사 */
export interface ShareSurvey {
  status: 'OPEN' | 'DONE';
  trades: string[];
  score: number | null;
  low: boolean;
  review: boolean;
  reviewed: boolean;
}

/** 담당자가 더한 구획 · 색 · 제목. 꺼 둔 구획은 null */
export interface ShareExtra {
  theme: ShareThemeKey;
  titles: Record<string, { title?: string; desc?: string }>;
  badge: boolean;
  sched: { view: 'list' | 'cal'; from: string | null; to: string | null };
  finishParts?: string[];
  asLock: boolean;
  optOut: boolean;
  news: { logs: { id: string; date: string; trades: string[]; content: string; photos: { id: string; url: string | null }[] }[]; comments: Omit<ShareComment, 'seen'>[] } | null;
  talk: { id: string; date: string; kind: string; text: string; photos: { id: string; url: string | null }[] }[] | null;
  dates: ShareDate[] | null;
  contacts: ShareContact[] | null;
  quotes: Omit<ShareQuote, 'estimateId'>[] | null;
  designs: { id: string; title: string; note: string | null; date: string; mime: string; url: string | null }[] | null;
}

export interface ShareData {
  /** 회사에서 미리 보는 중 */
  peek?: boolean;
  extra?: ShareExtra;
 items?:{name:string;kind:string;model:string|null;size:string|null;checked:boolean}[]|null;
  survey?: ShareSurvey | null;
  punch?: SharePunch | null;
  inspections?: ShareInspection[] | null;
  docs?: ShareDoc[];
  weeks?: ShareWeek[];
  completion: ShareCompletion | null;
  contract: ShareContract | null;
  changes: { needsPhone: boolean; orders: ShareChange[] } | null;
  project: {
    name: string;
    address: string;
    areaPyeong: number | null;
    status: 'CONTRACTED' | 'STARTED' | 'IN_PROGRESS' | 'COMPLETED' | 'AFTER_SERVICE';
    startDate: string | null;
    endDate: string | null;
    managerName: string | null;
    customerName: string | null;
  };
  /** 머리말에 쓰는 회사 이름 */
  company?: { name: string };
  /** 요청 처리 현황: 카톡 · 문자로 물어보신 것과 처리 상태 (공개한 것만) */
  asks?: ShareAsk[] | null;
  sections: string[];
  tasks: ShareTask[] | null;
  photos: SharePhoto[] | null;
  /** 글을 보이기로 한 현장일지 */
  siteLogs?: { id: string; date: string; content: string }[];
  finishes: ShareFinish[] | null;
  pay: { account?: string; contract: number; paid: number; outstanding: number; milestones: ShareMilestone[] } | null;
  as: ShareAs[] | null;
}

/** 토큰으로 불러오기. 없거나 꺼졌으면 null */
/**
 * count=false: 링크 미리 보기 로봇(카톡 등)이 연 것이라 손님 열람으로 세지 않는다.
 * cache: 한 번 그리는 동안 몇 번 불러도 서버에는 한 번만 간다
 */
export const loadShare = cache(async (token: string, count = true): Promise<ShareData | null> => {
  const d = await read<ShareData>(`share/${encodeURIComponent(token)}${count ? '' : '?count=0'}`);
  if (!d) return null;
  // 공정 날짜에는 시각이 붙어 온다. 날짜끼리 비교하려고 날짜만 남긴다
  d.tasks = d.tasks?.map((t) => ({ ...t, startDate: t.startDate.slice(0, 10), endDate: t.endDate.slice(0, 10) })) ?? null;
  return d;
});

/** 링크 미리 보기 카드에 쓰는 몇 글자 (열람으로 세지 않는다) */
export interface ShareCard {
  name: string;
  customerName: string | null;
  company: { name: string };
}
export const loadCard = cache(async (token: string) => read<ShareCard>(`share/${encodeURIComponent(token)}/card`).catch(() => null));

export const STATUS_LABEL: Record<ShareData['project']['status'], string> = {
  CONTRACTED: '계약',
  STARTED: '착공',
  IN_PROGRESS: '공사 중',
  COMPLETED: '준공',
  AFTER_SERVICE: 'A/S',
};
export const MILESTONE_LABEL: Record<ShareMilestone['state'], string> = {
  PAID: '완납',
  PARTIAL: '일부 입금',
  OVERDUE: '기한 지남',
  DUE: '예정',
};
export const FINISH_LABEL: Record<ShareFinish['status'], string> = {
  CANDIDATE: '고르는 중',
  CONFIRMED: '확정',
  ORDERED: '확정 · 주문',
};

export const AS_LABEL: Record<ShareAs['status'], string> = {
  RECEIVED: '접수됨',
  SCHEDULED: '방문 예정',
  DONE: '처리 완료',
  CANCELED: '취소',
};
