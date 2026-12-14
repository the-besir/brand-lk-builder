import type { Access, UserKind } from '@prisma/client';

/** 요청마다 가드가 붙여 주는 로그인 사용자 */
export interface AuthUser {
  id: string;
  kind: UserKind;
  name: string;
  /** 승인함 승인·반려. 대표·운영자는 항상 true */
  canApprove: boolean;
  /** 원가·이익·업체 계좌 열람. 대표·운영자는 항상 true. false 면 API 응답에서 원가 필드를 뺀다 */
  canSeeCost: boolean;
  /** 메뉴별 권한. 대표·운영자는 전부 WRITE */
  access: Record<string, Access>;
}

export interface JwtPayload {
  sub: string;
  kind: UserKind;
}

/** 회사 콘솔(admin)에 들어오는 사용자 종류 */
export const CONSOLE_KINDS: readonly UserKind[] = [
  'OPERATOR',
  'ADMIN',
  'STAFF',
];

/** 모든 메뉴·승인·원가 열람을 가진 사용자 */
export const isFullAccess = (kind: UserKind) =>
  kind === 'OPERATOR' || kind === 'ADMIN';
