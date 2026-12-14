/**
 * 회사 콘솔(admin) 메뉴. 기존 ERP 메뉴 그룹·순서와 키를 따른다(명세 "기능 명세 > admin").
 * AI 렌더(ai)·맞춤가구 3D 설계(furn)는 2차라 목록에서 뺐다. 수플렉스·오톤도 연동(sync)은 '연결'(conn)로 합쳤다.
 *
 * costOnly: 원가·이익을 다루는 메뉴. 메뉴 권한과 별도로 canSeeCost 가 있어야 열린다(기존 '대표 전용').
 */
export interface AdminMenu {
  label: string;
  title: string;
  sub: string;
  costOnly?: boolean;
}

export const ADMIN_MENUS = {
  dash: { label: '대시보드', title: '대시보드', sub: '진행 현장 · 이번 달 수금 · 미수금 · 이번 주 일정 · 영업 파이프라인' },
  lead: { label: '문의 · 상담', title: '문의 · 상담 관리', sub: '상태별 칸반 · 담당자 배정 · 견적 · 계약 전환' },
  chan: { label: '채널 연동', title: '채널 연동', sub: '홈페이지 · 리틀리 · 인스타 · 톡톡 · 카카오 문의 수신과 채널별 유입' },
  studio: { label: '상담 스튜디오', title: '상담 스튜디오 (3D)', sub: '도면 → 컨셉 → 물량 · 견적, 3D 시안과 고객 제안서' },
  est: { label: '견적 스튜디오', title: '견적 스튜디오', sub: '도면 물량 기반 자동 견적 · 항목 편집 · 버전 · 견적서' },
  proj: { label: '현장 관리', title: '현장 관리', sub: '공정률 · 수금률 · 마감재 · 지출 · A/S · 고객 페이지' },
  sched: { label: '공정 일정표', title: '공정 일정표', sub: '진행 현장 전체 간트 · 공정 편집 · 업체별 2주 공정 공유' },
  exp: { label: '발주 · 지출', title: '발주 · 지출', sub: '현장별 지출 · 발주요청부터 결제완료까지' },
  mat: { label: '마감재 라이브러리', title: '마감재 라이브러리', sub: '바닥 · 벽 · 주방 · 욕실 · 조명 · 도어 품목과 단가' },
  fin: { label: '수금 · 손익', title: '수금 · 손익', sub: '계약액 · 수금 · 미수 · 현장별 이익률 · 수금 일정', costOnly: true },
  as: { label: 'A/S', title: 'A/S 관리', sub: '접수 · 일정확정 · 처리완료' },
  vend: { label: '협력업체', title: '협력업체', sub: '공종 · 담당 · 연락처 · 평가 · 진행 현장' },
  conn: { label: '연결', title: '연결', sub: '수플렉스 · 오톤도 · 오늘의집 · 알림톡 계정 상태와 동기화' },
  approvals: { label: '승인함', title: '승인함', sub: '알림톡 · 문자 · 견적 링크 발송 전 확인' },
  routines: { label: '루틴', title: '루틴', sub: '자동 수집 · 안내 발송 · 브리핑 실행 현황' },
  settings: { label: '설정', title: '설정', sub: '계정 · 권한 · 회사 정보 · 견적 문구 · 알림 템플릿' },
} as const satisfies Record<string, AdminMenu>;

export type AdminMenuKey = keyof typeof ADMIN_MENUS;

/** 원가·이익 메뉴인지 */
export const isCostMenu = (k: AdminMenuKey) =>
  (ADMIN_MENUS[k] as AdminMenu).costOnly === true;

/** 사이드바 묶음. 기존 ERP 그룹에 승인함·루틴을 '기본'에 더했다. */
export const ADMIN_MENU_GROUPS: { label: string; keys: AdminMenuKey[] }[] = [
  { label: '', keys: ['dash'] },
  { label: '영업 · 상담', keys: ['lead', 'chan', 'studio', 'est'] },
  { label: '시공', keys: ['proj', 'sched', 'exp'] },
  { label: '설계', keys: ['mat'] },
  { label: '재무 · 사후', keys: ['fin', 'as'] },
  { label: '기본', keys: ['vend', 'conn', 'approvals', 'routines', 'settings'] },
];

/** 사용자 종류. server prisma UserKind 와 같다 */
export const USER_KINDS = {
  OPERATOR: '운영자',
  ADMIN: '대표',
  STAFF: '직원',
  CUSTOMER: '고객',
} as const;

export type UserKindKey = keyof typeof USER_KINDS;
