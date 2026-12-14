import {
  createParamDecorator,
  ExecutionContext,
  SetMetadata,
} from '@nestjs/common';
import type { Access } from '@prisma/client';
import type { AdminMenuKey } from '@the-besir/shared';
import type { AuthUser } from './auth.types';

/**
 * 접근 규칙 (기본: 운영자·대표·직원만, 고객은 막힘)
 * - @Public()     로그인 없이
 * - @Menu(k, l)   직원은 그 메뉴 권한이 l 이상이어야 함 (대표·운영자는 통과).
 *                 원가 메뉴(ADMIN_MENUS costOnly)는 canSeeCost 도 있어야 함
 * - @AdminOnly()  대표·운영자만 (계정·권한 관리처럼 권한을 바꾸는 일)
 * - @Approver()   승인 권한(canApprove)이 있거나 대표·운영자
 * - @CostViewer() 원가·이익 열람 권한(canSeeCost)이 있거나 대표·운영자
 * - @AnyUser()    로그인한 사용자 모두 (고객 포함)
 */
export const RULE_KEY = 'auth:rule';
export type Rule =
  | { type: 'public' }
  | { type: 'menu'; menu: AdminMenuKey; level: Access }
  | { type: 'admin' }
  | { type: 'approver' }
  | { type: 'cost' }
  | { type: 'any' };

export const Public = () => SetMetadata(RULE_KEY, { type: 'public' });
export const Menu = (menu: AdminMenuKey, level: Access = 'READ') =>
  SetMetadata(RULE_KEY, { type: 'menu', menu, level });
export const AdminOnly = () => SetMetadata(RULE_KEY, { type: 'admin' });
export const Approver = () => SetMetadata(RULE_KEY, { type: 'approver' });
export const CostViewer = () => SetMetadata(RULE_KEY, { type: 'cost' });
export const AnyUser = () => SetMetadata(RULE_KEY, { type: 'any' });

export const CurrentUser = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): AuthUser =>
    ctx.switchToHttp().getRequest<{ user: AuthUser }>().user,
);
