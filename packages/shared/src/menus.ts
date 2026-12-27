/**
 * 회사 콘솔(admin) 메뉴. 기존 ERP 메뉴 그룹·순서와 키를 따른다(명세 "기능 명세 > admin").
 * 대표 메뉴안(2026-12-21): 영업+상담 · 시공 · 마케팅 · 재무 묶음. 견적 스튜디오는 상담 스튜디오(3D)와 합쳐 studio 하나.
 * 손님 상담(채팅 OCR · 일정 · 상담 기록 · 고객 페이지 · 공간별 견적서 · 3D 렌더 · 출력)은 메뉴가 아니라 문의 · 상담에서 여는 별도 창이다.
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
  dash: { label: '홈', title: '홈', sub: '진행 현장 · 이번 달 수금 · 미수금 · 이번 주 일정 · 영업 파이프라인' },
  lead: { label: '문의 · 상담', title: '문의 · 상담 관리', sub: '상태별 칸반 · 담당자 배정 · 손님 상담 창(채팅 · 일정 · 상담 기록 · 견적서) · 계약 전환' },
  chan: { label: '채널 연동', title: '채널 연동', sub: '홈페이지 · 리틀리 · 인스타 · 톡톡 · 카카오 문의 수신과 채널별 유입' },
  studio: { label: '견적 · 상담 스튜디오', title: '견적 · 상담 스튜디오 (3D)', sub: '도면 → 컨셉 → 물량 · 공간별 견적, 3D 시안 · 견적서 · 고객 제안서' },
  office: { label: '사무실', title: '사무실', sub: '팀 캘린더 · 할 일 · 연차 · 회사 메모' },
  chat: { label: '채팅방', title: '채팅방', sub: '현장 채팅방 · 일반 채팅방' },
  team: { label: '팀 관리', title: '팀 관리', sub: '팀원 · 협력팀 · 거래처' },
  proj: { label: '프로젝트', title: '프로젝트', sub: '공정률 · 수금률 · 마감재 · 지출 · A/S · 고객 페이지' },
  sched: { label: '현장 일정', title: '현장 일정', sub: '진행 현장 전체 간트 · 공정 편집 · 업체별 2주 공정 공유' },
  exp: { label: '지출 관리', title: '지출 관리', sub: '현장별 지출 · 발주요청부터 결제완료까지' },
  mat: { label: '마감재 라이브러리', title: '마감재 라이브러리', sub: '바닥 · 벽 · 주방 · 욕실 · 조명 · 도어 품목과 단가' },
  mkt: { label: '마케팅 대시보드', title: '마케팅 대시보드', sub: '채널별 노출 · 문의 · 계약 전환과 광고비 대비 효과' },
  insta: { label: '인스타 · 스레드', title: '인스타그램 · 스레드', sub: '시공 사진으로 게시물 자동 작성 · 예약 게시 · 댓글 · DM 응대' },
  naver: { label: '네이버 플레이스 광고', title: '네이버 플레이스 · 광고', sub: '플레이스 순위 · 리뷰 · 광고 성과와 예산' },
  ohou: { label: '오늘의집', title: '오늘의집', sub: '시공 사례 · 상담 신청 · 리뷰 관리' },
  fin: { label: '수금 · 손익', title: '수금 · 손익', sub: '계약액 · 수금 · 미수 · 현장별 이익률 · 수금 일정', costOnly: true },
  pay: { label: '급여 관리', title: '급여 관리', sub: '직원 · 현장 인력 급여 · 일당 · 지급 내역', costOnly: true },
  as: { label: 'A/S', title: 'A/S 관리', sub: '접수 · 방문 예정 · 처리 완료' },
  vend: { label: '협력업체', title: '협력업체', sub: '공종 · 담당 · 연락처 · 평가 · 진행 현장' },
  conn: { label: '연결', title: '연결', sub: '수플렉스 · 오톤도 · 오늘의집 · 인스타 계정 상태와 동기화' },
  approvals: { label: '승인함', title: '승인함', sub: '견적 링크 발송 · 인스타 · 스레드 게시 전 확인' },
  routines: { label: '루틴', title: '루틴', sub: '자동 수집 · 안내 발송 · 브리핑 실행 현황' },
  settings: { label: '설정', title: '설정', sub: '계정 · 권한 · 회사 정보 · 견적 문구 · 알림 템플릿' },
} as const satisfies Record<string, AdminMenu>;

export type AdminMenuKey = keyof typeof ADMIN_MENUS;

/** 원가·이익 메뉴인지 */
export const isCostMenu = (k: AdminMenuKey) =>
  (ADMIN_MENUS[k] as AdminMenu).costOnly === true;

/** 사이드바 묶음. 대표 메뉴안 순서. 마감재는 견적 · 시공이 같이 쓰는 기준 정보라 시공 끝에, 연결 · 승인함 · 루틴은 '운영'에 둔다 */
export const ADMIN_MENU_GROUPS: { label: string; keys: AdminMenuKey[] }[] = [
  { label: '', keys: ['dash', 'sched', 'office', 'chat', 'proj', 'exp', 'team'] },
  { label: '영업 · 상담', keys: ['lead', 'chan', 'studio', 'mat'] },
  { label: '마케팅', keys: ['mkt', 'insta', 'naver', 'ohou'] },
  { label: '재무', keys: ['fin', 'pay', 'as', 'settings'] },
  { label: '운영', keys: ['conn', 'approvals', 'routines'] },
];

/** 사용자 종류. server prisma UserKind 와 같다 */
export const USER_KINDS = {
  OPERATOR: '운영자',
  ADMIN: '대표',
  STAFF: '직원',
  CUSTOMER: '고객',
} as const;

export type UserKindKey = keyof typeof USER_KINDS;
