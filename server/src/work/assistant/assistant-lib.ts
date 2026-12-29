import { plainToInstance } from 'class-transformer';
import { validate, type ValidationError } from 'class-validator';
import { ADMIN_MENUS, TRADES } from '@the-besir/shared';
import { EventSaveDto, TodoSaveDto } from '../office/office.dto';
import { MemoSaveDto } from '../site.dto';
import {
  CheckDoneArgsDto,
  EstimateItemsAddDto,
  EstimateItemsRemoveDto,
  EstimateItemsUpdateDto,
  EstimateEditDto,
  EstimateNewVersionDto,
} from './assistant.dto';

/* ───────── 날짜 (한국 시간) ───────── */

const WD = ['일', '월', '화', '수', '목', '금', '토'];
const DAY = 86_400_000;

export const addDays = (iso: string, n: number) =>
  new Date(Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) + n * DAY)
    .toISOString()
    .slice(0, 10);

/** '2026-12-28' → '12월 28일(월)' */
export function kday(iso: string | null | undefined) {
  if (!iso) return '';
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일(${WD[d.getUTCDay()]})`;
}

/** 이번 주(월~일)와 다음 주 */
export function weeks(today: string) {
  const wd = new Date(`${today}T00:00:00Z`).getUTCDay();
  const mon = addDays(today, wd === 0 ? -6 : 1 - wd);
  return {
    thisFrom: mon,
    thisTo: addDays(mon, 6),
    nextFrom: addDays(mon, 7),
    nextTo: addDays(mon, 13),
  };
}

/* ───────── 질문 → 넣을 자료 고르기 ───────── */

export type Topic =
  | 'sched'
  | 'office'
  | 'check'
  | 'finish'
  | 'pay'
  | 'lead'
  | 'project'
  | 'help'
  | 'act'
  | 'est';

const RULES: [Topic, RegExp][] = [
  [
    'sched',
    /일정|공정|스케줄|이번\s?주|다음\s?주|내일|오늘|모레|언제|착공|철거|목공|타일|도배|도장|설비|전기|욕실|바닥|가구|창호|준공/,
  ],
  [
    'office',
    /일정|미팅|회의|약속|연차|반차|휴가|출장|사무실|달력|캘린더|할\s?일|이번\s?주|다음\s?주|내일|오늘/,
  ],
  ['check', /체크|할\s?일|해야|투두|todo|안\s?끝난|남은|미완료|마감\s?기한/i],
  ['finish', /마감재|자재|확정|미확정|고를|선택/],
  [
    'pay',
    /수금|입금|잔금|중도금|계약금|미수|받을\s?돈|결제|지출|지급|줄\s?돈|비용|금액|돈/,
  ],
  ['lead', /문의|상담|리드|신규|손님|고객\s?연락|견적\s?요청/],
  ['project', /현장|프로젝트|공사|진행|담당/],
  [
    'help',
    /어떻게|사용법|방법|어디서|어디에|어디\s?있|쓰는\s?법|하는\s?법|기능|메뉴|화면|버튼|켜|설정/,
  ],
  [
    'act',
    /등록|추가|만들|넣어|잡아|적어|남겨|메모|기록|완료|끝냈|체크해|처리해|해\s?줘|부탁/,
  ],
];

/** 견적 이야기: 견적 낱말이 있거나, 고치는 말과 공종 · 단위 낱말이 같이 있을 때 */
const EST_WORD = /견적|단가|항목|수량|평당|공급가|차수|버전/;
const EST_EDIT = /빼|넣어|넣어\s?줘|바꿔|바꾸|교체|추가|올려|내려|늘려|줄여/;
const EST_THING =
  /㎡|m2|㎥|\d\s?(개|식|평|장|원|각|m)|타일|도배|장판|마루|싱크|상부장|하부장|붙박이|철거|조명|도장|필름|욕실|주방|목공|설비|전기|중문|창호|몰딩|걸레받이/;

/** 견적 머리 칸: 고치는 말과 같이 오면 견적 이야기 (할인 5%로 · 상태를 발송으로) */
const EST_HEAD = /할인|비고|공사명|상태|발송|작성\s?중/;

/**
 * 질문 글에서 필요한 자료 묶음을 고른다. 아무것도 안 걸리면 자주 묻는 묶음(일정 · 할 일)을 넣는다.
 * path: 지금 보는 화면 주소. 견적 편집 화면에서 고쳐 달라고 하면 견적 낱말이 없어도 견적 이야기로 본다.
 */
export function route(
  text: string,
  hasImages = false,
  path?: string,
): Set<Topic> {
  const out = new Set<Topic>();
  for (const [t, re] of RULES) if (re.test(text)) out.add(t);
  const edit = EST_EDIT.test(text);
  const onEstimate = pathTarget(path)?.kind === 'estimate';
  if (
    EST_WORD.test(text) ||
    (edit && (EST_THING.test(text) || EST_HEAD.test(text))) ||
    (onEstimate && (edit || EST_HEAD.test(text)))
  )
    out.add('est');
  // 그림(영수증 · 메모)을 붙였으면 등록 제안이 잦다
  if (hasImages) out.add('act');
  const data: Topic[] = [
    'sched',
    'office',
    'check',
    'finish',
    'pay',
    'lead',
    'project',
  ];
  if (!data.some((t) => out.has(t)) && !out.has('help') && !out.has('est')) {
    out.add('sched');
    out.add('office');
    out.add('check');
  }
  // 등록 · 완료 제안에는 현장 id 와 체크리스트 id 가 필요하다
  if (out.has('act')) {
    out.add('project');
    if (/완료|끝냈|체크/.test(text)) out.add('check');
  }
  return out;
}

/* ───────── 등록 · 수정 제안 ───────── */

export const ACTION_TYPES = [
  'office_event_create',
  'office_todo_create',
  'site_memo_create',
  'checklist_done',
  'estimate_items_add',
  'estimate_items_update',
  'estimate_items_remove',
  'estimate_new_version',
  'estimate_edit',
] as const;
export type ActionType = (typeof ACTION_TYPES)[number];

export const ESTIMATE_ACTIONS: readonly ActionType[] = [
  'estimate_items_add',
  'estimate_items_update',
  'estimate_items_remove',
  'estimate_new_version',
  'estimate_edit',
];

/** 카드에 보일 견적 바뀜 (판매가만, 원가는 넣지 않는다) */
export interface ActionDetail {
  title: string;
  lines: string[];
  before?: number;
  after?: number;
  note?: string;
}

export interface AssistantAction {
  type: ActionType;
  args: Record<string, unknown>;
  summary: string;
  detail?: ActionDetail;
}

const DTO: Record<ActionType, new () => object> = {
  office_event_create: EventSaveDto,
  office_todo_create: TodoSaveDto,
  site_memo_create: MemoSaveDto,
  checklist_done: CheckDoneArgsDto,
  estimate_items_add: EstimateItemsAddDto,
  estimate_items_update: EstimateItemsUpdateDto,
  estimate_items_remove: EstimateItemsRemoveDto,
  estimate_new_version: EstimateNewVersionDto,
  estimate_edit: EstimateEditDto,
};

/** 제안마다 꼭 있어야 하는 칸 (DTO 는 고치기에도 쓰여 다 optional 이다) */
const REQUIRED: Record<ActionType, string[]> = {
  office_event_create: ['title', 'date'],
  office_todo_create: ['title'],
  site_memo_create: ['projectId', 'content'],
  checklist_done: ['id'],
  estimate_items_add: ['estimateId', 'items'],
  estimate_items_update: ['estimateId', 'changes'],
  estimate_items_remove: ['estimateId', 'itemIds'],
  estimate_new_version: ['estimateId'],
  estimate_edit: ['estimateId'],
};

/** 제안으로 받지 않는 칸 (사진 붙이기 · 완료 표시 · 고정 같은 것은 화면에서) */
const BLOCKED: Record<ActionType, string[]> = {
  office_event_create: ['leaveDays'],
  office_todo_create: ['done'],
  site_memo_create: ['fileIds', 'homePinned', 'folder'],
  checklist_done: [],
  estimate_items_add: [],
  estimate_items_update: [],
  estimate_items_remove: [],
  estimate_new_version: [],
  estimate_edit: [],
};

const BLOCK_RE = /```\s*action\s*\n?([\s\S]*?)```/gi;

/**
 * 답 글에서 ```action {...}``` 덩어리를 떼어 낸다.
 * 덩어리는 모두 글에서 지우고, 첫 덩어리만 읽는다. 못 읽으면 error 에 까닭을 남긴다
 */
export function parseActionBlock(answer: string): {
  text: string;
  raw?: unknown;
  error?: string;
} {
  const blocks = [...answer.matchAll(BLOCK_RE)];
  const text = answer
    .replace(BLOCK_RE, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (!blocks.length) return { text };
  try {
    return { text, raw: JSON.parse(blocks[0][1].trim()) as unknown };
  } catch {
    return { text, error: '제안 내용을 읽지 못했어요.' };
  }
}

const firstMessage = (es: ValidationError[]): string | undefined => {
  for (const e of es) {
    const m = e.constraints ? Object.values(e.constraints)[0] : undefined;
    if (m) return m;
    const c = e.children?.length ? firstMessage(e.children) : undefined;
    if (c) return c;
  }
  return undefined;
};

/**
 * 제안을 그 기능의 DTO 로 검사한다 (화면에서 보낼 때와 같은 검사, 모르는 칸은 버린다).
 * 통과하면 정리된 args 와 함께 돌려준다
 */
export async function checkAction(
  raw: unknown,
): Promise<{ action: AssistantAction } | { error: string }> {
  if (!raw || typeof raw !== 'object')
    return { error: '제안 내용을 읽지 못했어요.' };
  const r = raw as { type?: unknown; args?: unknown; summary?: unknown };
  const type = r.type as ActionType;
  if (!ACTION_TYPES.includes(type))
    return { error: '아직 제가 대신 할 수 없는 일이에요.' };
  if (!r.args || typeof r.args !== 'object' || Array.isArray(r.args))
    return { error: '제안 내용이 비어 있어요.' };
  const args: Record<string, unknown> = { ...r.args };
  for (const k of BLOCKED[type]) delete args[k];
  for (const k of REQUIRED[type]) {
    const v = args[k];
    if (v === undefined || v === null || (typeof v === 'string' && !v.trim()))
      return { error: '필요한 내용이 빠져 있어요.' };
  }
  const dto = plainToInstance(DTO[type], args);
  const errs = await validate(dto, {
    whitelist: true,
    forbidUnknownValues: false,
  });
  if (errs.length)
    return { error: firstMessage(errs) ?? '제안 내용이 맞지 않아요.' };
  const clean = JSON.parse(JSON.stringify(dto)) as Record<string, unknown>;
  const summary =
    typeof r.summary === 'string' && r.summary.trim()
      ? r.summary.trim().slice(0, 200)
      : defaultSummary(type, clean);
  return { action: { type, args: clean, summary } };
}

function defaultSummary(type: ActionType, a: Record<string, unknown>) {
  const s = (k: string) => (typeof a[k] === 'string' ? a[k] : '');
  switch (type) {
    case 'office_event_create':
      return `사무실 일정 등록: ${kday(s('date'))} ${s('title')}`.trim();
    case 'office_todo_create':
      return `할 일 등록: ${s('title')}`;
    case 'site_memo_create':
      return `현장 메모 남기기: ${s('content').slice(0, 40)}`;
    case 'checklist_done':
      return '체크리스트 항목 완료';
    case 'estimate_items_add':
      return '견적에 항목 추가';
    case 'estimate_items_update':
      return '견적 항목 고치기';
    case 'estimate_items_remove':
      return '견적에서 항목 빼기';
    case 'estimate_new_version':
      return '견적 새 버전 만들기';
    case 'estimate_edit':
      return '견적 고치기';
  }
}

/* ───────── 견적 ───────── */

export const won = (n: number) => `${Math.round(n).toLocaleString('ko-KR')}원`;
const qtyText = (q: number) => String(Math.round(q * 100) / 100);

/** 콘솔 주소 → 견적을 고를 단서 */
export type PathTarget =
  | { kind: 'estimate'; id: string }
  | { kind: 'project'; id: string }
  | { kind: 'lead'; id: string }
  | { kind: 'design'; id: string };

/**
 * 지금 보는 화면 주소로 견적 대상을 짐작한다.
 * /studio/est/:id (견적 편집) · /studio/est/new?lead= · /proj/:id (현장) · /lead?open= (문의 · 상담) · /consult/:leadId (손님 상담 창) · /studio/design/:id (3D 시안)
 */
export function pathTarget(path: string | null | undefined): PathTarget | null {
  if (!path) return null;
  let u: URL;
  try {
    u = new URL(path, 'http://console.local');
  } catch {
    return null;
  }
  const seg = u.pathname.split('/').filter(Boolean).map(decodeURIComponent);
  const q = (k: string) => u.searchParams.get(k)?.trim() || null;
  if (seg[0] === 'studio' && seg[1] === 'est' && seg[2]) {
    if (seg[2] !== 'new') return { kind: 'estimate', id: seg[2] };
    const lead = q('lead');
    return lead ? { kind: 'lead', id: lead } : null;
  }
  if (seg[0] === 'studio' && seg[1] === 'design' && seg[2])
    return { kind: 'design', id: seg[2] };
  if (seg[0] === 'proj' && seg[1] && seg[1] !== 'today')
    return { kind: 'project', id: seg[1] };
  if (seg[0] === 'consult' && seg[1]) {
    const est = q('est');
    return est ? { kind: 'estimate', id: est } : { kind: 'lead', id: seg[1] };
  }
  if (seg[0] === 'lead' && q('open')) return { kind: 'lead', id: q('open')! };
  return null;
}

/** 이름에서 찾기에 쓸 낱말 (짧거나 흔한 말은 뺀다) */
const NAME_STOP = new Set([
  '아파트',
  '인테리어',
  '리모델링',
  '견적',
  '현장',
  '주택',
  '빌라',
  '오피스텔',
  '상가',
  '사무실',
]);
export function nameTokens(name: string) {
  return name
    .split(/[\s·,()[\]/_-]+/)
    .map((w) => w.replace(/\d+(평|호|동|층)$/, '').trim())
    .filter((w) => w.length >= 2 && !NAME_STOP.has(w) && !/^\d+$/.test(w));
}

/**
 * 질문 글에 이름(현장 이름 · 별칭 · 손님 이름 · 단지명)이 나온 후보를 고른다.
 * 가장 긴 낱말이 맞은 것을 고르고, 같은 길이로 여럿이면 모두 돌려준다(되묻게)
 */
export function matchNames<T extends { names: (string | null | undefined)[] }>(
  text: string,
  cands: T[],
): T[] {
  let best = 0;
  let hits: T[] = [];
  for (const c of cands) {
    let score = 0;
    for (const n of c.names) {
      if (!n) continue;
      if (n.length >= 2 && text.includes(n))
        score = Math.max(score, n.length + 10);
      for (const w of nameTokens(n))
        if (w.length >= 3 && text.includes(w))
          score = Math.max(score, w.length);
    }
    if (!score) continue;
    if (score > best) {
      best = score;
      hits = [c];
    } else if (score === best) hits.push(c);
  }
  return hits;
}

const WORD_STOP =
  /^(견적|견적서|항목|단가|수량|추가|빼|빼줘|넣어|넣어줘|바꿔|바꿔줘|교체|해줘|해|좀|이|그|저|것|거|이거|그거|에|를|을|만원|원|으로|로|줘|주세요|이번|다음|버전|새로|하나|두개|전부|모두|다)$/;

/** 단가표 · 마감재 라이브러리에서 찾을 낱말 (조사 · 시키는 말 · 수량은 뺀다) */
export function searchWords(text: string) {
  const out: string[] = [];
  for (const raw of text.split(/[\s,.·!?()"'~]+/)) {
    const w = raw
      .replace(
        /(으로|에서|에는|에도|까지|부터|해\s?줘|해주세요|넣어줘|빼줘|바꿔줘|로|에|을|를|은|는|이|가|도|만|의|랑|과|와)$/,
        '',
      )
      .trim();
    if (w.length < 2 || WORD_STOP.test(w)) continue;
    if (/^[\d.,]+\s?(㎡|m2|m|개|식|평|장|원|만원|천원|각|mm|cm)?$/.test(w))
      continue;
    if (!out.includes(w)) out.push(w);
    if (out.length >= 6) break;
  }
  return out;
}

/** 견적 줄 (편집에 필요한 칸만) */
export interface EstLine {
  id: string;
  space: string;
  trade: string;
  name: string;
  spec: string | null;
  unit: string;
  qty: number;
  price: number;
  materialId: string | null;
}

/** EstimatesService.save 에 넘길 줄. 있던 줄은 id 를 붙여 원가가 그대로 남는다 */
export interface SaveLine {
  id?: string;
  space: string;
  trade: string;
  name: string;
  spec: string | null;
  unit: string;
  qty: number;
  price: number;
  cost?: number;
  materialId?: string | null;
  priceItemId?: string;
}

const label = (l: {
  space: string;
  trade: string;
  name: string;
  spec?: string | null;
}) => `${l.space} · ${l.trade} · ${l.name}${l.spec ? ` ${l.spec}` : ''}`;

type NewLine = SaveLine & { cost?: number };
type Change = {
  itemId: string;
  qty?: number;
  price?: number;
  cost?: number;
  name?: string;
  spec?: string | null;
  unit?: string;
  space?: string;
};

/** 줄 바뀜 묶음. 예전 한 종류 제안(추가 · 고치기 · 빼기)도 이 모양으로 맞춘다 */
export function editParts(a: {
  type: ActionType;
  args: Record<string, unknown>;
}): { add: NewLine[]; update: Change[]; remove: string[] } {
  const g = a.args;
  const arr = <T>(v: unknown) => (Array.isArray(v) ? (v as T[]) : []);
  if (a.type === 'estimate_items_add')
    return { add: arr(g.items), update: [], remove: [] };
  if (a.type === 'estimate_items_update')
    return { add: [], update: arr(g.changes), remove: [] };
  if (a.type === 'estimate_items_remove')
    return { add: [], update: [], remove: arr(g.itemIds) };
  return { add: arr(g.add), update: arr(g.update), remove: arr(g.remove) };
}

/** 계약 견적을 복사한 새 버전에 맞춰 줄 id 를 바꾼다 (복사는 같은 순서로 줄을 만든다) */
export function remapItemIds(
  a: { type: ActionType; args: Record<string, unknown> },
  map: Map<string, string>,
): { type: ActionType; args: Record<string, unknown> } {
  const to = (id: string) => {
    const n = map.get(id);
    if (!n)
      throw new Error('새 버전의 줄을 맞추지 못했어요. 다시 물어봐 주세요.');
    return n;
  };
  const p = editParts(a);
  return {
    type: 'estimate_edit',
    args: {
      ...a.args,
      add: p.add,
      update: p.update.map((c) => ({ ...c, itemId: to(c.itemId) })),
      remove: p.remove.map(to),
    },
  };
}

/**
 * 지금 견적 줄 전체에 제안을 적용해 저장할 줄 전체를 만든다. 빼기 → 고치기 → 추가 순서.
 * 원가(cost)는 canSeeCost 일 때만 넘기고, 아니면 버린다(서비스가 있던 원가 · 라이브러리 원가로 채운다).
 * 못 하는 제안이면 Error(한국어 문구)
 */
export function applyEdit(
  cur: EstLine[],
  a: { type: ActionType; args: Record<string, unknown> },
  canSeeCost: boolean,
): { items: SaveLine[]; lines: string[] } {
  const keep = (l: EstLine): SaveLine => ({
    id: l.id,
    space: l.space,
    trade: l.trade,
    name: l.name,
    spec: l.spec,
    unit: l.unit,
    qty: l.qty,
    price: l.price,
    materialId: l.materialId,
  });
  const { add, update, remove } = editParts(a);
  const byId = new Map(cur.map((l) => [l.id, l]));
  const lines: string[] = [];
  const gone = new Set(remove);
  for (const id of gone) {
    const was = byId.get(id);
    if (!was) throw new Error('견적에 없는 항목이 있어요. 다시 물어봐 주세요.');
    lines.push(
      `${label(was)} 빼기 (${qtyText(was.qty)}${was.unit} × ${won(was.price)})`,
    );
  }
  const items = cur.filter((l) => !gone.has(l.id)).map(keep);
  let changed = 0;
  for (const c of update) {
    const was = byId.get(c.itemId);
    if (!was) throw new Error('견적에 없는 항목이 있어요. 다시 물어봐 주세요.');
    if (gone.has(c.itemId))
      throw new Error('빼는 줄을 같이 고칠 수는 없어요. 다시 물어봐 주세요.');
    const row = items.find((x) => x.id === c.itemId)!;
    const diff: string[] = [];
    if (c.space !== undefined && c.space.trim() !== was.space) {
      row.space = c.space.trim();
      diff.push(`공간 ${was.space} → ${row.space}`);
    }
    if (c.name !== undefined && c.name.trim() !== was.name) {
      row.name = c.name.trim();
      diff.push(`이름 → ${row.name}`);
    }
    if (c.spec !== undefined && (c.spec?.trim() || null) !== was.spec) {
      row.spec = c.spec?.trim() || null;
      diff.push(`규격 → ${row.spec ?? '없음'}`);
    }
    if (c.unit !== undefined && c.unit.trim() !== was.unit) {
      row.unit = c.unit.trim();
      diff.push(`단위 ${was.unit} → ${row.unit}`);
    }
    if (c.qty !== undefined && c.qty !== was.qty) {
      row.qty = c.qty;
      diff.push(`수량 ${qtyText(was.qty)} → ${qtyText(c.qty)}`);
    }
    if (c.price !== undefined && c.price !== was.price) {
      row.price = c.price;
      diff.push(`단가 ${won(was.price)} → ${won(c.price)}`);
    }
    if (canSeeCost && c.cost !== undefined) {
      row.cost = c.cost;
      diff.push(`원가 → ${won(c.cost)}`);
    }
    if (diff.length) {
      changed++;
      lines.push(`${label(was)}: ${diff.join(', ')}`);
    }
  }
  if (a.type === 'estimate_items_update' && !changed)
    throw new Error('바뀌는 내용이 없어요.');
  for (const n of add) {
    const row: SaveLine = {
      space: n.space.trim(),
      trade: n.trade,
      name: n.name.trim(),
      spec: n.spec?.trim() || null,
      unit: n.unit.trim(),
      qty: n.qty,
      price: n.price,
      ...(n.priceItemId ? { priceItemId: n.priceItemId } : {}),
      ...(n.materialId ? { materialId: n.materialId } : {}),
      ...(canSeeCost && n.cost !== undefined ? { cost: n.cost } : {}),
    };
    // 같은 공간 줄 바로 뒤에 넣는다 (없으면 맨 뒤)
    let at = -1;
    items.forEach((x, i) => {
      if (x.space === row.space) at = i;
    });
    items.splice(at === -1 ? items.length : at + 1, 0, row);
    lines.push(
      `${label(row)} ${qtyText(row.qty)}${row.unit} × ${won(row.price)} 추가${row.price === 0 ? ' (단가 확인 필요)' : ''}`,
    );
  }
  if (items.length > 500) throw new Error('견적 줄은 500개까지예요.');
  return { items, lines };
}

/* ───────── 지시 · 사용법 ───────── */

export const ACTION_GUIDE = `등록 · 수정을 부탁받으면, 답 글 끝에 아래 모양의 덩어리를 딱 하나만 붙인다. 덩어리를 붙여도 아직 반영된 것이 아니다. 사용자가 카드의 '확인'을 눌러야 반영된다.
\`\`\`action
{"type": "아래 종류 중 하나", "args": {"칸": "값"}, "summary": "사람이 읽을 한 줄"}
\`\`\`
type 과 args:
- office_event_create (사무실 달력 일정): title(80자까지), date(YYYY-MM-DD), endDate?(YYYY-MM-DD), time?("HH:MM", 없으면 종일), assigneeIds?(직원 id 목록), allStaff?(true 면 전 직원), tag?("미팅" · "출장" · "연차" · "반차" · "반반차"), memo?, projectId?(현장 id), place?, isPrivate?
  담당을 말하지 않으면 assigneeIds 를 비워 둔다(질문한 사람으로 잡힌다).
- office_todo_create (할 일): title(120자까지), detail?, dueDate?(YYYY-MM-DD), dueTime?("HH:MM"), assigneeIds?, important?, projectId?(현장 id 를 주면 그 현장 체크리스트 항목이 된다)
- site_memo_create (현장 메모): projectId(현장 id, 필수), content(필수), title?, tag?("공사내용" · "현장환경" · "자재발주" · "피드백" · "진행상황" · "기타")
- checklist_done (체크리스트 항목 완료): id(자료의 체크리스트 항목 id)
- estimate_edit (견적 고치기, 한 카드에 여러 바뀜을 같이 담는다): estimateId, add?: [{space, trade, name, spec?, unit, qty, price, priceItemId?, materialId?}], update?: [{itemId, qty?, price?, name?, spec?, unit?, space?}], remove?: [줄 id], discountPct?(0~100, 할인율 %), memo?(견적서 아래 비고, 손님에게 보인다. 지우려면 null), title?(견적 제목), status?("DRAFT" 작성중 · "SENT" 발송)
- estimate_new_version (견적 새 버전): estimateId(복사해 올 견적), title?
id 는 자료에 있는 값만 쓴다. 현장이나 사람을 딱 하나로 고를 수 없으면 덩어리를 붙이지 말고 먼저 물어본다. 날짜는 자료의 today · days 를 보고 YYYY-MM-DD 로 바꾼다.
이것들 말고는(지우기, 수금 · 지출 바꾸기, 견적을 계약으로 바꾸기 등) 대신 할 수 없다고 말하고 어느 화면에서 하면 되는지 알려 준다.

견적 고치기:
- 대상은 자료의 estimate 다(foundBy 가 찾은 까닭). estimate 가 없고 estimateChoices · recentEstimates 만 있으면 어느 견적인지 먼저 묻는다. 고치기 전에 어느 견적(번호 · 버전 · 제목)인지 답에 밝힌다.
- 줄 id(itemId · itemIds)는 estimate.items 의 id 만 쓴다. "철거 빼줘"처럼 여러 줄이 걸리면 걸리는 줄을 모두 넣고 답에 줄 이름을 적는다. 어느 줄인지 애매하면 묻는다.
- 새 줄의 trade 는 다음 중 하나: ${TRADES.join(' · ')}. space 는 되도록 estimate.spaces 에 있는 이름을 쓴다. unit 은 ㎡ · m · 개 · 식 · 평 · 장 · 세트처럼 짧게.
- 단가: 사용자가 말한 값을 쓰고, 없으면 priceItems(회사 단가표) · materials(마감재 라이브러리)에서 맞는 것을 골라 그 price 와 priceItemId 또는 materialId 를 넣는다. 어디에도 없으면 단가를 지어내지 말고 먼저 묻거나, price 0 으로 넣고 "단가 확인이 필요해요"라고 말한다.
- "1만2천원"은 12000 처럼 원 단위 정수로 바꾼다. 수량은 숫자만.
- 원가(cost)는 자료에 원가가 있을 때만 말하고, 자료에 없으면 원가 · 이익을 말하지 않는다.
- "철거 빼고 도배 넣고 할인 5%로"처럼 여러 가지를 부탁받으면 estimate_edit 하나에 모두 담는다. 바꾸지 않는 칸은 넣지 않는다.
- estimate.status 가 계약이어도 estimate_edit 를 그대로 제안한다. 확인을 누르면 계약 견적은 그대로 두고 새 버전을 만들어 거기에 반영된다고 답에 말한다. 줄 id 는 계약 견적의 것을 그대로 쓴다.
- 바뀌는 것 없이 복사만 원하면 estimate_new_version 을 쓴다.
- 상태는 작성중 · 발송만 바꿀 수 있다. 발송으로 바꿔도 손님에게 저절로 보내지지는 않는다(링크는 견적 화면에서 보낸다).`;

export const INSTRUCTIONS = `너는 인테리어 회사 엘케이빌더의 회사 콘솔 안에 있는 'AI 비서'다. 직원이 회사 자료를 묻거나, 콘솔 사용법을 묻거나, 일정 · 할 일 · 메모 등록을 부탁한다.

말투와 형식:
- 한국어 해요체로, 짧고 구체적으로 답한다. 인사말 · 맺음말은 빼고 바로 답한다.
- 말줄임표("…", "...")를 쓰지 않는다.
- 날짜는 "12월 28일(월)"처럼 쓴다. 자료의 날짜도 이미 그 모양이다.
- 여러 건은 줄마다 "- " 로 시작하는 목록으로 쓴다. 강조는 **굵게**만 쓰고, 표 · 제목(#) · 링크 문법은 쓰지 않는다.

지킬 것:
- 아래 [회사 자료]에 있는 것만 사실로 말한다. 자료에 없으면 "지금 받은 자료에는 없어요"라고 하고 어느 화면에서 보면 되는지 알려 준다. 지어내지 않는다.
- 자료의 hidden 목록에 있는 묶음은 이 사람에게 권한이 없는 것이다. 그 내용을 물으면 권한이 없어 볼 수 없다고 말한다.
- 금액이 자료에 없으면 금액을 말하지 않는다.
- 등록 · 수정은 사용자가 확인을 눌러야만 반영된다. 덩어리를 붙인 답에서는 "확인을 누르면 등록돼요"처럼 말하고, 이미 등록했다고 말하지 않는다. [지난 대화]의 (반영됨) 표시가 있는 것만 반영된 것이다.
- 사용법 질문은 [사용법]을 바탕으로 메뉴 이름과 누를 곳을 순서대로 알려 준다.
- 붙인 그림은 [붙인 그림]에 읽은 내용이 있다. 영수증 · 메모 · 도면 내용을 정리하거나 등록 제안에 쓴다.

${ACTION_GUIDE}`;

/** 콘솔 사용법 요약: 메뉴 설명 + 자주 묻는 것 */
export function usageGuide() {
  const menus = Object.values(ADMIN_MENUS)
    .map((m) => `- ${m.label}: ${m.sub}`)
    .join('\n');
  return `메뉴 (왼쪽 사이드바, 좁은 화면은 아래 탭과 '더보기'):
${menus}

자주 묻는 것:
- 고객 페이지: 프로젝트 > 현장 열기 > '고객 페이지' 탭에서 보여 줄 묶음(공정 · 현장 사진 · 마감재 · 결제 일정 · A/S)을 고르고, '미리 보기'로 손님 화면을 먼저 확인한 뒤 '링크 열기'를 눌러요. 링크를 복사해 손님께 보내면 로그인 없이 봐요. '새 링크'를 만들면 전 링크는 바로 막혀요. 사진마다 '고객 페이지에서 숨김'을 켤 수 있어요.
- 출퇴근 QR: 현장 > '편의기능' 탭 > '출퇴근 QR' 에서 QR 을 만들어 현장에 붙여요. 작업자가 휴대폰으로 찍어 이름을 남기면 출근부에 들어가요.
- 지출 등록: 아래 탭 '지출'(또는 사이드바 '지출 관리') > '지출 추가'. 현장 지출은 현장을, 사무실 지출은 현장 없이 적어요. 영수증 · 세금계산서 사진을 붙일 수 있고, 발주 요청 → 발주 완료 → 입고 → 결제 완료 순서로 상태를 바꿔요. 현장 '발주' 탭에서 '견적으로 발주 만들기'도 돼요.
- 체크리스트: 현장 > '일정' 탭 > '체크리스트'에서 항목을 더하고 체크해요. 마감을 날짜로 정하거나 공정에 연동할 수 있고, 체크리스트 창고에서 공종별 묶음을 한 번에 담을 수 있어요. 사무실 > 할 일 화면에도 같이 보여요.
- 사무실 일정 · 할 일: 사무실 메뉴 달력에서 날짜를 눌러 일정을, '할 일'에서 할 일을 더해요. 할 일에 현장을 고르면 그 현장 체크리스트 항목이 돼요. 연차 · 반차는 일정 태그로 적으면 연차에서 빠져요.
- 현장 메모: 현장 > '현장' 탭 > '메모'에서 태그(공사내용 · 현장환경 · 자재발주 · 피드백 · 진행상황 · 기타)와 함께 남겨요.
- 현장일지: 현장 > '현장' 탭 > '현장일지'에서 날짜 · 날씨 · 인원 · 내용 · 사진을 남겨요.
- 마감재: 현장 > '마감재' 탭에서 공간마다 라이브러리에서 고르거나 직접 적어 후보로 두고, 손님이 고객 페이지에서 확정하거나 담당자가 확정해요. 확정한 것은 발주로 넘길 수 있어요.
- 수금: 현장 > '견적·계약' 탭 > '계약 금액'에서 회차별 수금 일정과 입금 기록을 봐요. 전체 현황은 '수금 · 손익' 메뉴(원가 권한 필요).
- 현장 일정판: '현장 일정' 메뉴에서 진행 현장 공정을 한눈에 보고 끌어서 날짜를 옮겨요.
- 견적 고치기: 견적 · 상담 스튜디오나 손님 상담 창의 견적서에서 버전을 열고 줄을 더하거나 고친 뒤 저장해요. 계약된 견적은 고칠 수 없어 '새 버전'으로 복사해서 고쳐요. 단가표 · 마감재 라이브러리에서 넣은 줄은 원가가 저절로 채워져요.
- AI 비서: 오른쪽 아래 'AI 비서' 버튼. 등록 · 수정(일정 · 할 일 · 메모 · 체크리스트 완료 · 견적 줄 추가 · 고치기 · 빼기 · 할인율 · 비고 · 상태 · 새 버전)은 카드의 '확인'을 눌러야 반영돼요. 견적은 보고 있는 화면의 견적이나 질문에 나온 현장 · 손님 이름으로 찾아요. 계약된 견적을 고치라고 하면 확인 한 번에 새 버전을 만들어 거기에 반영해요.`;
}
