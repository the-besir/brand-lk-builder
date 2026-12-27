import {
  INVITE_DAYS,
  teamPermDefault,
  teamPermSingle,
} from '@the-besir/shared';
import { inviteExpiry, tokenShape } from './invite.service';
import { effectivePerms, fillMap, roleOf, rolePermsFill } from './team-perms';
import { inviteState } from './team.service';
import { splitTrades } from './vendor-team.service';

const ctx = (orgEnabled: boolean) => ({
  orgEnabled,
  rolePerms: rolePermsFill(null),
});

describe('팀 권한', () => {
  it('직급: 대표 계정은 대표, 프로필이 없으면 팀원', () => {
    expect(roleOf('ADMIN')).toBe('OWNER');
    expect(roleOf('OPERATOR', 'MEMBER')).toBe('OWNER');
    expect(roleOf('STAFF')).toBe('MEMBER');
    expect(roleOf('STAFF', 'LEAD')).toBe('LEAD');
    expect(roleOf('STAFF', 'WHAT')).toBe('MEMBER');
  });

  it('대표는 늘 전부 켜져 있다', () => {
    const p = effectivePerms('OWNER', { 'team.reset': false }, ctx(true));
    expect(Object.values(p).every(Boolean)).toBe(true);
  });

  it('조직이 꺼져 있으면 팀장 · 팀원 모두 단일팀 권한, 총괄은 전부', () => {
    expect(effectivePerms('LEAD', null, ctx(false))).toEqual(teamPermSingle());
    expect(
      effectivePerms('MEMBER', { 'team.reset': true }, ctx(false)),
    ).toEqual(teamPermSingle());
    expect(
      Object.values(effectivePerms('GM', null, ctx(false))).every(Boolean),
    ).toBe(true);
  });

  it('조직이 켜져 있으면 직급 기본값, 개인 예외가 있으면 그것', () => {
    expect(effectivePerms('MEMBER', null, ctx(true))['team.invite']).toBe(
      false,
    );
    expect(effectivePerms('LEAD', null, ctx(true))['team.invite']).toBe(true);
    const custom = { ...teamPermDefault('MEMBER'), 'team.invite': true };
    expect(effectivePerms('MEMBER', custom, ctx(true))['team.invite']).toBe(
      true,
    );
  });

  it('상위 권한이 꺼지면 하위도 꺼진다', () => {
    const custom = {
      ...teamPermDefault('MEMBER'),
      'exp.view': false,
      'exp.edit': true,
    };
    expect(effectivePerms('MEMBER', custom, ctx(true))['exp.edit']).toBe(false);
  });

  it('총괄의 잠긴 항목(모든 현장 보기)은 꺼도 켜진다', () => {
    const rp = rolePermsFill({ GM: { 'proj.all': false } });
    expect(rp.GM['proj.all']).toBe(true);
  });

  it('빠진 항목은 기본값으로 채운다', () => {
    const m = fillMap({ 'team.invite': true }, teamPermDefault('MEMBER'));
    expect(m['team.invite']).toBe(true);
    expect(m['proj.edit']).toBe(teamPermDefault('MEMBER')['proj.edit']);
  });
});

describe('초대장', () => {
  it(`${INVITE_DAYS}일 뒤에 닫힌다`, () => {
    const from = new Date('2026-12-01T00:00:00Z');
    const exp = inviteExpiry(from);
    expect(exp.toISOString()).toBe('2026-12-08T00:00:00.000Z');
    const i = { acceptedAt: null, expiresAt: exp };
    expect(inviteState(i, new Date('2026-12-07T23:59:59Z'))).toBe('PENDING');
    expect(inviteState(i, exp)).toBe('EXPIRED');
    expect(
      inviteState(
        { acceptedAt: new Date(), expiresAt: exp },
        new Date('2027-01-01'),
      ),
    ).toBe('ACCEPTED');
  });

  it('토큰 모양이 아니면 바로 거른다', () => {
    expect(tokenShape('demo-invite')).toBe(false);
    expect(tokenShape('a'.repeat(43))).toBe(true);
    expect(tokenShape('../../etc/passwd' + 'a'.repeat(40))).toBe(false);
  });
});

describe('명단 가져오기', () => {
  it("공정은 쉼표 · 빗금으로 나누고 '·' 는 나누지 않는다", () => {
    expect(splitTrades('목공, 전기·조명 / 타일,목공')).toEqual([
      '목공',
      '전기·조명',
      '타일',
    ]);
    expect(splitTrades(undefined)).toEqual([]);
  });
});
