/** 고객 페이지 덧붙임 (Setting 'projx.share.<현장>'): 연락처 · 주요 일정 · 견적서 고정본 · 구획 제목 · 색 */

/** 페이지 색. 값은 색 토큰 이름 */
export const SHARE_THEMES = {
  green: { label: '녹색', acc: 'var(--brand-600)' },
  ink: { label: '먹색', acc: 'var(--cool-900)' },
  orange: { label: '벽돌색', acc: 'var(--orange-700)' },
  red: { label: '자주색', acc: 'var(--red-800)' },
} as const;
export type ShareThemeKey = keyof typeof SHARE_THEMES;
export const SHARE_THEME_KEYS = Object.keys(SHARE_THEMES) as ShareThemeKey[];

/** 주요 일정에서 바로 고르는 이름 */
export const SHARE_DATE_PRESETS = {
  주거: ['가전 반입 · 설치', '입주 청소', '입주 (이사)', '사전 점검', '유리막 · 줄눈'],
  상업: ['집기 반입', '간판 시공', '오픈일', '영업 허가'],
} as const;

/** 드라이브 칸을 손님에게 보이는 정도 */
export const DRIVE_SHOW = { off: '비공개', photo: '사진만', file: '파일만', all: '모두 공개' } as const;
export type DriveShow = keyof typeof DRIVE_SHOW;
export const DRIVE_SHOW_KEYS = Object.keys(DRIVE_SHOW) as DriveShow[];

/** '마감재' 구획 안에서 따로 켜고 끄는 것 */
export const FINISH_PARTS = { mat: '마감재', APPLIANCE: '가전', FURNITURE: '가구' } as const;
export type FinishPart = keyof typeof FINISH_PARTS;
export const FINISH_PART_KEYS = Object.keys(FINISH_PARTS) as FinishPart[];

/** 하나씩 골라 보일 수 있는 묶음 */
export const SHARE_PICKS = {
  sched: '공정',
  news: '현장 소식',
  talk: '상담 요약',
  photos: '현장 사진',
  finish: '마감재',
  design: '시안',
  changes: '추가 공사비',
} as const;
export type SharePickKey = keyof typeof SHARE_PICKS;
export const SHARE_PICK_KEYS = Object.keys(SHARE_PICKS) as SharePickKey[];

export interface ShareDate {
  id: string;
  label: string;
  date: string;
  time: string | null;
  memo: string | null;
}
export interface ShareContact {
  id: string;
  name: string;
  role: string;
  phone: string;
  /** 카카오톡 오픈채팅 · 채널 주소 */
  kakao?: string | null;
}
export interface ShareQuote {
  id: string;
  estimateId: string;
  no: string;
  version: number;
  title: string;
  date: string;
  pinnedAt: string;
  showNote: boolean;
  memo: string | null;
  items: { space: string; trade: string; name: string; spec: string; unit: string; qty: number; price: number }[];
  totals: { sale: number; discount: number; cut: number; supply: number; vat: number; total: number };
}
export interface ShareComment {
  id: string;
  at: string;
  from: 'customer' | 'staff';
  name: string;
  /** 어디에 남긴 글인지: 일지면 일지 id, 아니면 null */
  logId: string | null;
  text: string;
  seen: boolean;
}
