/** 홈 · 알림 · 공지에서 서버와 화면이 같이 쓰는 값 */

/** 알림을 켜고 끄는 묶음. 여기에 없는 종류(결제 · 계정 · 계약 · 승인)는 늘 온다 */
export const ALERT_GROUPS = [
  { key: 'brief', head: '아침에 한 통', label: '아침 브리핑', desc: '오늘 내 현장 일정과 챙길 일을 평일 아침에 모아서' },
  { key: 'office', head: '일이 생길 때', label: '사무실 일정 미리 알림', desc: '사무실 일정에 걸어 둔 시각에' },
  { key: 'site', head: '일이 생길 때', label: '현장 일정 미리 알림', desc: '현장 일정에 걸어 둔 시각과 하루 전 저녁에' },
  { key: 'assignment', head: '일이 생길 때', label: '나에게 맡겨진 것', desc: '일정 · 체크리스트 담당, 현장 배정' },
  { key: 'due', head: '일이 생길 때', label: '마감 알림', desc: '내 체크리스트와 할 일 마감을 아침 브리핑에 함께' },
  { key: 'schedule', head: '일이 생길 때', label: '일정 등록 · 변경', desc: '내 현장 일정이 생기거나 바뀔 때' },
  { key: 'decision', head: '일이 생길 때', label: '상담에서 정해진 것', desc: '내 현장 마감재가 확정될 때' },
  { key: 'consult', head: '일이 생길 때', label: '상담 기록과 문의', desc: '상담 담당 지정, 새 문의, 연락이 끊긴 문의' },
  { key: 'expense', head: '일이 생길 때', label: '지출 등록', desc: '팀원이 지출을 올리거나 원가를 넘길 때' },
  { key: 'customer', head: '일이 생길 때', label: '고객이 남긴 것', desc: '가전 · 가구, 의견, 손볼 곳, A/S 접수, 설문' },
  { key: 'report', head: '일이 생길 때', label: '주간 · 월간 보고', desc: '공사 보고 초안과 월마감' },
] as const;
export type AlertGroupKey = (typeof ALERT_GROUPS)[number]['key'];

/** 묶음마다 들어가는 알림 종류 */
export const ALERT_KINDS: Record<AlertGroupKey, string[]> = {
  brief: ['routine.brief.morning', 'brief.personal'],
  office: ['office.reminder'],
  site: ['schedule.reminder', 'routine.schedule.tomorrow'],
  assignment: ['schedule.assignment', 'checklist.assigned', 'project.assigned'],
  due: [],
  schedule: ['schedule.added', 'schedule.changed', 'schedule.removed', 'schedule.digest'],
  decision: ['finish.confirmed'],
  consult: ['projx.consult', 'lead.web', 'routine.lead.stale'],
  expense: ['expense.receipt', 'expense.created', 'budget.alert'],
  customer: ['survey.low', 'survey.answer', 'customer.item', 'customer.comment', 'as.customer', 'punch.customer', 'routine.customer.notice', 'routine.as.unscheduled', 'estimate.viewed', 'routine.care.due'],
  report: ['routine.week.report', 'routine.month.report'],
};

/** 알림 종류를 우리말로. 뒤가 다른 종류는 앞 글자(점 앞)로 찾는다 */
const KIND_LABEL: Record<string, string> = {
  'routine.brief.morning': '브리핑',
  'brief.personal': '브리핑',
  'office.reminder': '사무실 일정',
  'routine.schedule.tomorrow': '일정',
  'checklist.assigned': '체크리스트',
  'project.assigned': '현장 배정',
  'finish.confirmed': '마감재',
  'projx.consult': '상담',
  'routine.lead.stale': '문의',
  'budget.alert': '원가 경고',
  'customer.item': '고객 가전 · 가구',
  'customer.comment': '고객 의견',
  'site.qr': 'QR 출근',
  'staff.leave': '연차',
  'as.customer': 'A/S',
  'routine.as.unscheduled': 'A/S',
  'routine.care.due': '사후 관리',
  'care.notice': '사후 관리',
  'punch.customer': '손볼 곳',
  'routine.customer.notice': '고객 안내',
  'estimate.viewed': '견적',
  'routine.week.report': '보고',
  'routine.month.report': '보고',
  'routine.payment.due': '수금',
  'routine.vendor.pay': '업체 지급',
  'routine.vat.check': '부가세',
  'team.join': '팀',
  'vendor.schedule': '협력업체',
};
const KIND_HEAD: Record<string, string> = {
  approval: '승인',
  schedule: '일정',
  expense: '지출',
  chat: '채팅방',
  survey: '설문',
  lead: '문의',
  contract: '계약',
  change: '계약',
  completion: '준공',
  collector: '연결',
  message: '메시지',
  sns: '게시물',
};
export const alertKindLabel = (kind: string) => KIND_LABEL[kind] ?? KIND_HEAD[kind.split('.')[0] ?? ''] ?? '알림';

/** 사람마다 다른 알림 세부 값 */
export interface AlertDetail {
  /** 아침 브리핑 시각 */
  briefTime: string;
  /** 짧게: 본문 첫 줄만. 적지 않은 묶음은 길게 */
  short: AlertGroupKey[];
  /** 일정 등록 · 변경: 바로 / 아침에 모아서 */
  scheduleWhen: 'NOW' | 'MORNING';
  /** 휴대폰으로 받기 안내를 어떻게 했는지 */
  phone: 'ASK' | 'ON' | 'LATER';
}
export const ALERT_DETAIL_DEFAULT: AlertDetail = { briefTime: '08:00', short: [], scheduleWhen: 'NOW', phone: 'ASK' };

/** 공지 한 건 (모든 화면 맨 위 띠) */
export interface Notice {
  id: string;
  title: string;
  body: string;
  startsOn: string | null;
  endsOn: string | null;
  active: boolean;
  at: string;
}

/** 이름을 비운 프로젝트 칸: 고른 상태 이름이 그대로 칸 이름이 된다 */
export const AUTO_GROUP = 'auto:';
export const autoGroupKey = (states: string[]) => AUTO_GROUP + states.join(',');
