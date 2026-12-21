import { ADMIN_MENUS } from '@the-besir/shared';
import type { Rule } from './auth.decorators';
import { AuthGuard } from './auth.guard';
import type { AuthUser } from './auth.types';

// allowed() 는 private 이라 규칙 표만 따로 검사한다
const guard = new AuthGuard(null as never, null as never, null as never);
const allowed = (u: AuthUser, r?: Rule) =>
  (guard as unknown as { allowed: (u: AuthUser, r?: Rule) => boolean }).allowed(
    u,
    r,
  );

const base = { id: 'x', name: 'x', access: {} };
// 가드가 대표·운영자에게 주는 것처럼 모든 메뉴 WRITE
const all = Object.fromEntries(
  Object.keys(ADMIN_MENUS).map((k) => [k, 'WRITE' as const]),
);
const admin: AuthUser = {
  ...base,
  kind: 'ADMIN',
  canApprove: true,
  canSeeCost: true,
  access: all,
};
const staff: AuthUser = {
  ...base,
  kind: 'STAFF',
  canApprove: false,
  canSeeCost: false,
  access: { proj: 'WRITE', studio: 'READ', fin: 'READ' },
};
const customer: AuthUser = {
  ...base,
  kind: 'CUSTOMER',
  canApprove: false,
  canSeeCost: false,
};
const operator: AuthUser = {
  ...base,
  kind: 'OPERATOR',
  canApprove: true,
  canSeeCost: true,
  access: all,
};

describe('권한 규칙', () => {
  it('기본 규칙: 운영자·대표·직원만, 고객은 막힘', () => {
    expect(allowed(admin)).toBe(true);
    expect(allowed(staff)).toBe(true);
    expect(allowed(operator)).toBe(true);
    expect(allowed(customer)).toBe(false);
  });

  it('메뉴 권한: 직원은 단계까지만', () => {
    expect(allowed(staff, { type: 'menu', menu: 'proj', level: 'WRITE' })).toBe(
      true,
    );
    expect(
      allowed(staff, { type: 'menu', menu: 'studio', level: 'WRITE' }),
    ).toBe(false);
    expect(
      allowed(staff, { type: 'menu', menu: 'studio', level: 'READ' }),
    ).toBe(true);
    expect(allowed(staff, { type: 'menu', menu: 'vend', level: 'READ' })).toBe(
      false,
    );
    expect(
      allowed(customer, { type: 'menu', menu: 'proj', level: 'READ' }),
    ).toBe(false);
  });

  it('원가 메뉴(수금·손익)는 메뉴 권한에 더해 원가 열람 권한이 있어야 한다', () => {
    const fin: Rule = { type: 'menu', menu: 'fin', level: 'READ' };
    expect(allowed(staff, fin)).toBe(false);
    expect(allowed({ ...staff, canSeeCost: true }, fin)).toBe(true);
    expect(allowed(admin, fin)).toBe(true);
  });

  it('원가 열람 규칙', () => {
    expect(allowed(admin, { type: 'cost' })).toBe(true);
    expect(allowed(operator, { type: 'cost' })).toBe(true);
    expect(allowed(staff, { type: 'cost' })).toBe(false);
    expect(allowed({ ...staff, canSeeCost: true }, { type: 'cost' })).toBe(
      true,
    );
    expect(allowed({ ...customer, canSeeCost: true }, { type: 'cost' })).toBe(
      false,
    );
  });

  it('계정 관리는 대표·운영자만', () => {
    expect(allowed(admin, { type: 'admin' })).toBe(true);
    expect(allowed(operator, { type: 'admin' })).toBe(true);
    expect(allowed(staff, { type: 'admin' })).toBe(false);
    expect(allowed(customer, { type: 'admin' })).toBe(false);
  });

  it('승인은 승인 권한이 있어야 하고 고객은 안 된다', () => {
    expect(allowed(admin, { type: 'approver' })).toBe(true);
    expect(allowed(staff, { type: 'approver' })).toBe(false);
    expect(allowed({ ...staff, canApprove: true }, { type: 'approver' })).toBe(
      true,
    );
    expect(
      allowed({ ...customer, canApprove: true }, { type: 'approver' }),
    ).toBe(false);
  });

  it('공용 규칙은 고객도 통과', () => {
    expect(allowed(customer, { type: 'any' })).toBe(true);
    expect(allowed(staff, { type: 'any' })).toBe(true);
  });
});
