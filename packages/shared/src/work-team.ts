/**
 * 팀 관리 (팀원 · 협력팀 · 거래처) 공용 상수.
 * 직급은 interior.ts 의 ORG_ROLES(OWNER · GM · LEAD · MEMBER) 를 쓴다.
 */

/** 직무 꼬리표 색 8가지 (tb-tokens 의 색 이름. 화면은 --<이름>-100 바탕 · --<이름>-800 글자) */
export const JOB_COLORS = ['cobalt', 'teal', 'orange', 'pink', 'sky', 'yellow', 'vermilion', 'cool'] as const;
export type JobColor = (typeof JOB_COLORS)[number];

export interface JobRole {
  id: string;
  label: string;
  colorKey: JobColor;
  /** 기본 직무는 지울 수 없다 */
  system?: boolean;
}
export const JOB_ROLES_DEFAULT: JobRole[] = [
  { id: 'design', label: '디자인', colorKey: 'cobalt', system: true },
  { id: 'site', label: '현장', colorKey: 'teal', system: true },
  { id: 'marketing', label: '마케팅', colorKey: 'pink', system: true },
  { id: 'exec', label: '임원', colorKey: 'cool' },
];
export const JOB_ROLE_LIMIT = 12;

/** 초대장이 살아 있는 날 수 */
export const INVITE_DAYS = 7;
export const INVITE_METHODS = { ALIMTALK: '알림톡으로 보내기', LINK: '링크만 발급' } as const;
export type InviteMethod = keyof typeof INVITE_METHODS;

/** 업체 종류 */
export const VENDOR_KINDS = { PARTNER: '협력팀', SUPPLIER: '거래처' } as const;
export type VendorKind = keyof typeof VENDOR_KINDS;

/** 지급 형태 5가지 */
export const PAY_TYPES = {
  FREELANCE: { label: '프리랜서', sub: '3.3% 원천징수', desc: '3.3%를 떼고 드려요. 부가세는 없어요.', rate: 3.3 },
  DAILY: { label: '일용직', sub: '고용보험 0.9%', desc: '받는 분 부담 0.9%를 떼고 드려요.', rate: 0.9 },
  BIZ: { label: '사업자', sub: '세금계산서', desc: '부가세 포함으로 자동 계산해요.', rate: 0 },
  CASH: { label: '현금거래', sub: '부가세 없음', desc: '부가세 없이 공급가만 적어요.', rate: 0 },
  STAFF: { label: '직원', sub: '급여', desc: '인건비 자동 계산이 없어요. 손익에서는 직원 급여로 따로 셈해요.', rate: 0 },
} as const;
export type PayType = keyof typeof PAY_TYPES;
export const PAY_TYPE_KEYS = Object.keys(PAY_TYPES) as PayType[];

/** 주로 쓰는 결제수단 */
export const PAY_METHODS = ['현금', '카드', '계좌이체', '기타'] as const;
/** 단가 단위 */
export const PRICE_UNITS = ['일', 'm²', '개', '식', '평'] as const;

/** 일정 모아보기 화면의 전화 버튼이 거는 곳 */
export const LINK_PHONE_MODES = { MANAGER: '현장 담당자 번호', COMPANY: '회사 대표 번호만' } as const;
export type LinkPhoneMode = keyof typeof LINK_PHONE_MODES;

/* ───────── 권한 항목 ───────── */

export interface TeamPerm {
  key: string;
  group: string;
  label: string;
  desc: string;
  /** off: 끌 때 주의 · on: 켤 때 주의 */
  warn?: 'off' | 'on';
  /** 이 권한이 꺼지면 함께 막힌다 */
  parent?: string;
  /** 총괄매니저는 끌 수 없다 */
  lockGM?: boolean;
}

export const TEAM_PERMS: TeamPerm[] = [
  { key: 'exp.view', group: '지출 관리', label: '지출 관리 보기', desc: '지출 관리 메뉴와 프로젝트의 지출 탭을 열어요. 끄면 두 곳 모두 사라져요.' },
  { key: 'exp.edit', group: '지출 관리', label: '지출 관리 추가 · 수정', desc: '회사 지출을 넣고 고치고, 입금 완료 표시를 해요. 현장 지출 입력은 이 권한과 상관없이 모두 할 수 있어요.', warn: 'off', parent: 'exp.view' },

  { key: 'team.invite', group: '팀 관리', label: '팀원 초대', desc: '새 직원에게 초대장을 보내요.' },
  { key: 'team.assign', group: '팀 관리', label: '직급 · 소속팀 배정', desc: '팀원의 직급 · 소속팀 · 직무를 바꿔요.' },
  { key: 'team.reset', group: '팀 관리', label: '비밀번호 리셋 · 퇴사 처리', desc: '가장 강한 권한이에요.', warn: 'on' },
  { key: 'team.teams', group: '팀 관리', label: '팀 만들기 · 고치기', desc: '팀을 만들고 이름 · 색을 바꾸고 지워요.' },

  { key: 'set.company', group: '설정', label: '회사 정보 · 캘린더 색 수정', desc: '회사 정보와 일정 색을 바꿔요.', warn: 'on' },
  { key: 'set.catalog', group: '설정', label: '계정과목 · 자재 · 가전 관리', desc: '지출 분류와 자재 · 가전 목록을 고쳐요.' },
  { key: 'set.label', group: '설정', label: '공정 표시 이름 수정', desc: '공정표에 보이는 공정 이름을 바꿔요.' },
  { key: 'set.keyword', group: '설정', label: '공정 자동 인식 낱말 수정', desc: '일정 이름에서 공정을 알아보는 낱말을 바꿔요.' },
  { key: 'set.advice', group: '설정', label: '공정 도움말 수정', desc: '공정마다 보이는 도움말을 바꿔요.' },
  { key: 'set.guide', group: '설정', label: '공정별 견적 단가 · 안내 수정', desc: '견적을 쓸 때 꺼내 쓰는 공정별 단가와 설명을 바꿔요.' },
  { key: 'set.template', group: '설정', label: '견적 항목 틀 수정', desc: '견적서에 불러 쓰는 항목 틀을 바꿔요.' },

  { key: 'proj.all', group: '프로젝트 · 현장 보기', label: '모든 현장 보기', desc: '끄면 자기 팀 현장과 팀이 정해지지 않은 현장만 봐요.', lockGM: true },

  { key: 'proj.edit', group: '프로젝트 · 일정과 기록', label: '프로젝트 내용 수정', desc: '현장 일정 · 마감재 · 발주 · 현장일지 · 사진 · 메모 · 체크리스트를 적어요. 끄면 보기만 해요.', warn: 'off' },
  { key: 'proj.delete', group: '프로젝트 · 일정과 기록', label: '현장 삭제', desc: '현장을 휴지통으로 보내요.', warn: 'off' },

  { key: 'lead.view', group: '프로젝트 · 견적과 계약', label: '견적 문의 보기', desc: '들어온 견적 문의를 봐요.' },
  { key: 'lead.manage', group: '프로젝트 · 견적과 계약', label: '견적 문의 양식 설정 · 승인 · 삭제', desc: '문의 양식을 고치고 문의를 승인하거나 지워요.', parent: 'lead.view' },
  { key: 'lead.alert', group: '프로젝트 · 견적과 계약', label: '새 견적 문의 알림', desc: '새 문의가 오면 알림을 받아요.', parent: 'lead.view' },
  { key: 'est.view', group: '프로젝트 · 견적과 계약', label: '견적서 보기', desc: '끄면 견적서 탭이 사라져요.' },
  { key: 'est.edit', group: '프로젝트 · 견적과 계약', label: '견적 작성 · 수정', desc: '끄면 열어 보기만 해요.', parent: 'est.view' },
  { key: 'est.studio', group: '프로젝트 · 견적과 계약', label: '견적 스튜디오 사용', desc: '견적 · 상담 스튜디오를 써요.' },
  { key: 'con.amount', group: '프로젝트 · 견적과 계약', label: '계약 금액 보기', desc: '끄면 현장 정보와 목록에서 금액이 가려져요. 수금 보기를 켜면 수금 화면에서는 금액이 보여요.' },
  { key: 'con.billing', group: '프로젝트 · 견적과 계약', label: '수금 · 입금 일정 보기', desc: '보기만 해요. 고치는 것은 대표 · 총괄매니저만 해요.' },

  { key: 'settle.tab', group: '프로젝트 · 정산', label: '정산 탭 보기', desc: '견적 대비 실제 지출과 인건비 정산을 봐요.' },
  { key: 'settle.pnl', group: '프로젝트 · 정산', label: '프로젝트 손익 보기', desc: '현장별 수익 · 마진을 봐요. 지출을 비공개로 정하는 것도 이 권한이에요.', warn: 'on' },

  { key: 'client.alimtalk', group: '프로젝트 · 고객', label: '알림톡 발송', desc: '실제 요금이 나가요.', warn: 'on' },

  { key: 'leave.others', group: '사무실 · 연차', label: '다른 직원 연차 보기', desc: '끄면 본인 연차와 전 직원 휴무만 봐요.' },
  { key: 'approve.box', group: '사무실 · 연차', label: '직원 요청 승인 · 반려', desc: '직원이 올린 연차 · 구매 · 증빙 요청을 사무실 > 직원 승인에서 처리해요.', warn: 'on' },

  { key: 'leave.approve', group: '사무실 · 연차', label: '연차 바로 등록 · 승인', desc: '끄면 그 사람이 올린 연차는 승인을 기다려요.' },
];
export const TEAM_PERM_KEYS = TEAM_PERMS.map((p) => p.key);
export type TeamPermMap = Record<string, boolean>;

/** 팀장 기본값에서 꺼지는 것 */
const LEAD_OFF = [
  'settle.pnl', 'settle.tab', 'con.billing', 'team.reset', 'team.teams', 'proj.all', 'approve.box',
  'lead.view', 'lead.manage', 'lead.alert',
  'set.company', 'set.catalog', 'set.label', 'set.keyword', 'set.advice', 'set.guide', 'set.template',
];
/** 팀원은 팀장에서 더 꺼지는 것 */
const MEMBER_OFF = [...LEAD_OFF, 'team.invite', 'team.assign'];
/** 조직 · 권한 관리를 끈 단일팀에서 일반 직원이 못 하는 것 (대표 · 총괄 전용) */
const SINGLE_OFF = ['approve.box', 'settle.pnl', 'settle.tab', 'con.billing', 'team.invite', 'team.assign', 'team.reset', 'team.teams', 'set.company'];

const all = (off: string[]): TeamPermMap => Object.fromEntries(TEAM_PERM_KEYS.map((k) => [k, !off.includes(k)]));

/** 직급별 기본 권한 */
export function teamPermDefault(role: string): TeamPermMap {
  if (role === 'OWNER' || role === 'GM') return all([]);
  return all(role === 'LEAD' ? LEAD_OFF : MEMBER_OFF);
}
/** 단일팀(조직 · 권한 관리 꺼짐)일 때 일반 직원 권한 */
export const teamPermSingle = (): TeamPermMap => all(SINGLE_OFF);

/** 상위 권한이 꺼지면 하위도 꺼진 것으로 본다 */
export function teamPermResolve(m: TeamPermMap): TeamPermMap {
  const out: TeamPermMap = {};
  for (const p of TEAM_PERMS) out[p.key] = !!m[p.key] && (!p.parent || !!m[p.parent]);
  return out;
}
