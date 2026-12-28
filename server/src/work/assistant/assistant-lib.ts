import { plainToInstance } from 'class-transformer';
import { validate, type ValidationError } from 'class-validator';
import { ADMIN_MENUS } from '@the-besir/shared';
import { EventSaveDto, TodoSaveDto } from '../office/office.dto';
import { MemoSaveDto } from '../site.dto';
import { CheckDoneArgsDto } from './assistant.dto';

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

/** KST 오늘 0시의 실제 시각 (하루 질문 수를 셀 때) */
export function kstDayStart(now = Date.now()) {
  const k = new Date(now + 9 * 3600_000);
  k.setUTCHours(0, 0, 0, 0);
  return new Date(k.getTime() - 9 * 3600_000);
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
  | 'act';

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

/** 질문 글에서 필요한 자료 묶음을 고른다. 아무것도 안 걸리면 자주 묻는 묶음(일정 · 할 일)을 넣는다 */
export function route(text: string, hasImages = false): Set<Topic> {
  const out = new Set<Topic>();
  for (const [t, re] of RULES) if (re.test(text)) out.add(t);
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
  if (!data.some((t) => out.has(t)) && !out.has('help')) {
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
] as const;
export type ActionType = (typeof ACTION_TYPES)[number];

export interface AssistantAction {
  type: ActionType;
  args: Record<string, unknown>;
  summary: string;
}

const DTO: Record<ActionType, new () => object> = {
  office_event_create: EventSaveDto,
  office_todo_create: TodoSaveDto,
  site_memo_create: MemoSaveDto,
  checklist_done: CheckDoneArgsDto,
};

/** 제안마다 꼭 있어야 하는 칸 (DTO 는 고치기에도 쓰여 다 optional 이다) */
const REQUIRED: Record<ActionType, string[]> = {
  office_event_create: ['title', 'date'],
  office_todo_create: ['title'],
  site_memo_create: ['projectId', 'content'],
  checklist_done: ['id'],
};

/** 제안으로 받지 않는 칸 (사진 붙이기 · 완료 표시 · 고정 같은 것은 화면에서) */
const BLOCKED: Record<ActionType, string[]> = {
  office_event_create: ['leaveDays'],
  office_todo_create: ['done'],
  site_memo_create: ['fileIds', 'homePinned', 'folder'],
  checklist_done: [],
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
  const errs = await validate(dto, { whitelist: true });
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
  }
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
id 는 자료에 있는 값만 쓴다. 현장이나 사람을 딱 하나로 고를 수 없으면 덩어리를 붙이지 말고 먼저 물어본다. 날짜는 자료의 today · days 를 보고 YYYY-MM-DD 로 바꾼다.
이 네 가지 말고는(지우기, 금액 · 수금 · 지출 바꾸기 등) 대신 할 수 없다고 말하고 어느 화면에서 하면 되는지 알려 준다.`;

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
- AI 비서: 오른쪽 아래 'AI 비서' 버튼. 등록 · 수정은 카드의 '확인'을 눌러야 반영돼요.`;
}
