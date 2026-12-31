/**
 * 회사 콘솔(admin) 메뉴. 기존 ERP 메뉴 그룹·순서와 키를 따른다(명세 "기능 명세 > admin").
 * 대표 메뉴안(2026-12-21): 영업+상담 · 시공 · 마케팅 · 재무 묶음. 견적 스튜디오는 상담 스튜디오(3D)와 합쳐 studio 하나.
 * 손님 상담(채팅 OCR · 일정 · 상담 기록 · 고객 페이지 · 공간별 견적서 · 3D 렌더 · 출력)은 메뉴가 아니라 문의 · 상담에서 여는 별도 창이다.
 * AI 렌더(ai)·맞춤가구 3D 설계(furn)는 2차라 목록에서 뺐다. 네이버 플레이스 광고(naver)는 2026-12-28 뺐다. 수플렉스·오톤도는 참고 사이트일 뿐이라 연동하지 않는다.
 *
 * costOnly: 원가·이익을 다루는 메뉴. 메뉴 권한과 별도로 canSeeCost 가 있어야 열린다(기존 '대표 전용').
 * operatorOnly: 더비서 관리자(OPERATOR) 계정만 보는 메뉴. 대표 · 직원에게는 권한을 줄 수도 없다.
 */
export interface AdminMenu {
  label: string;
  title: string;
  sub: string;
  costOnly?: boolean;
  operatorOnly?: boolean;
}

export const ADMIN_MENUS = {
  dash: { label: '홈', title: '홈', sub: '진행 현장 · 이번 달 수금 · 미수금 · 이번 주 일정 · 영업 파이프라인' },
  lead: { label: '문의 · 상담', title: '문의 · 상담 관리', sub: '상태별 칸반 · 담당자 배정 · 손님 상담 창(채팅 · 일정 · 상담 기록 · 견적서) · 계약 전환' },
  chan: { label: '문의 폼', title: '문의 폼', sub: '채널별 상담 문의 폼 링크 · 홈페이지 삽입 코드 · 채널별 유입' },
  studio: { label: '견적 · 상담 스튜디오', title: '견적 · 상담 스튜디오 (3D)', sub: '평면도 → 3D 시안 → 공간별 견적 · 견적서 (시안은 손님 견적 링크에 보여 줄 수 있어요)' },
  office: { label: '사무실', title: '사무실', sub: '팀 캘린더 · 할 일 · 연차 · 회사 메모' },
  chat: { label: '채팅방', title: '채팅방', sub: '현장 채팅방 · 일반 채팅방' },
  team: { label: '팀 관리', title: '팀 관리', sub: '팀원 · 협력팀 · 거래처' },
  proj: { label: '프로젝트', title: '프로젝트', sub: '공정률 · 수금률 · 마감재 · 지출 · A/S · 고객 페이지' },
  sched: { label: '현장 일정', title: '현장 일정', sub: '진행 현장 전체 간트 · 공정 편집 · 업체별 2주 공정 공유' },
  exp: { label: '지출 관리', title: '지출 관리', sub: '현장별 지출 · 발주요청부터 결제완료까지' },
  mat: { label: '마감재 라이브러리', title: '마감재 라이브러리', sub: '바닥 · 벽 · 주방 · 욕실 · 조명 · 도어 품목과 단가' },
  mkt: { label: '마케팅 대시보드', title: '마케팅 대시보드', sub: '채널별 노출 · 문의 · 계약 전환과 광고비 대비 효과' },
  insta: { label: '인스타 · 스레드', title: '인스타그램 · 스레드', sub: '시공 사진으로 게시물 자동 작성 · 예약 게시 · 댓글 응대' },
  ohou: { label: '오늘의집', title: '오늘의집', sub: '시공 파트너센터 상담 신청 가져오기 · 가져온 신청 보기' },
  fin: { label: '수금 · 손익', title: '수금 · 손익', sub: '계약액 · 수금 · 미수 · 현장별 이익률 · 수금 일정', costOnly: true },
  pay: { label: '급여 관리', title: '급여 관리', sub: '직원 · 현장 인력 급여 · 일당 · 지급 내역', costOnly: true },
  as: { label: 'A/S', title: 'A/S 관리', sub: '접수 · 방문 예정 · 처리 완료' },
  vend: { label: '협력업체', title: '협력업체', sub: '공종 · 담당 · 연락처 · 평가 · 진행 현장' },
  conn: { label: '마케팅 설정', title: '마케팅 설정', sub: '계정 연결 · 답글 말투 · 자동 답글 · 해시태그' },
  aiuse: { label: 'AI 사용량', title: 'AI 사용량', sub: '이미지 AI · 구독 Claude 사용량과 비용 (일 · 월 · 년), API 로 바꾸면 예상 비용', operatorOnly: true },
  msguse: { label: '알림톡 사용량', title: '알림톡 사용량', sub: '알림톡 · 문자 보낸 건수와 비용 (일 · 월 · 년), 안내 종류별 비용', operatorOnly: true },
  settings: { label: '설정', title: '설정', sub: '계정 · 권한 · 회사 정보 · 견적 문구 · 알림 템플릿' },
} as const satisfies Record<string, AdminMenu>;

export type AdminMenuKey = keyof typeof ADMIN_MENUS;

/** 원가·이익 메뉴인지 */
export const isCostMenu = (k: AdminMenuKey) =>
  (ADMIN_MENUS[k] as AdminMenu).costOnly === true;

/** 더비서 관리자(OPERATOR)만 보는 메뉴인지 */
export const isOperatorMenu = (k: string) =>
  (ADMIN_MENUS as Record<string, AdminMenu>)[k]?.operatorOnly === true;

/** 사이드바 묶음. 대표 메뉴안 순서. 마감재는 견적 · 시공이 같이 쓰는 기준 정보라 시공 끝에, 문의 폼 · 연결은 '운영'에 둔다. 루틴 · 승인함 메뉴는 2026-12-30 뺐다(루틴은 서버에서 그대로 돌고, 손님 안내는 바로 보내며, 직원 요청은 사무실 > 직원 승인에서 처리) */
export const ADMIN_MENU_GROUPS: { label: string; keys: AdminMenuKey[] }[] = [
  { label: '', keys: ['dash', 'sched', 'office', 'chat', 'proj', 'exp', 'team'] },
  { label: '영업 · 상담', keys: ['lead', 'studio', 'mat'] },
  { label: '마케팅', keys: ['mkt', 'insta', 'ohou', 'conn'] },
  { label: '재무', keys: ['fin', 'pay', 'as', 'settings'] },
  { label: '운영', keys: ['chan', 'aiuse', 'msguse'] },
];

/** 사용자 종류. server prisma UserKind 와 같다 */
export const USER_KINDS = {
  /** 더비서 관리자. 전 메뉴 + 관리자 전용 메뉴(AI 사용량 등) */
  OPERATOR: '관리자',
  ADMIN: '대표',
  STAFF: '직원',
  CUSTOMER: '고객',
} as const;

export type UserKindKey = keyof typeof USER_KINDS;
