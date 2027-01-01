import { UnauthorizedException } from '@nestjs/common';
import { sha256 } from '../common/crypto';
import { AuthService } from './auth.service';

interface Row {
  id: string;
  userId: string;
  tokenHash: string;
  device: string | null;
  family: string | null;
  replacedById: string | null;
  expiresAt: Date;
  revokedAt: Date | null;
}

const user = { id: 'u1', kind: 'ADMIN', active: true };

/** 갱신 토큰 표만 흉내 내는 가짜 DB */
function fakeDb() {
  const rows: Row[] = [];
  let n = 0;
  const match = (r: Row, w: Record<string, unknown>) =>
    Object.entries(w).every(([k, v]) => {
      const cur = r[k as keyof Row];
      if (v && typeof v === 'object' && 'gt' in v)
        return cur != null && (cur as Date) > (v as { gt: Date }).gt;
      return cur === v;
    });
  const refreshToken = {
    findUnique: ({ where }: { where: Partial<Row> }) => {
      const r = rows.find((x) => match(x, where));
      return Promise.resolve(r ? { ...r, user } : null);
    },
    create: ({ data }: { data: Partial<Row> }) => {
      const r: Row = {
        id: `t${++n}`,
        device: null,
        family: null,
        replacedById: null,
        revokedAt: null,
        userId: 'u1',
        tokenHash: '',
        expiresAt: new Date(),
        ...data,
      };
      rows.push(r);
      return Promise.resolve(r);
    },
    update: ({
      where,
      data,
    }: {
      where: { id: string };
      data: Partial<Row>;
    }) => {
      const r = rows.find((x) => x.id === where.id)!;
      Object.assign(r, data);
      return Promise.resolve(r);
    },
    updateMany: ({
      where,
      data,
    }: {
      where: Record<string, unknown>;
      data: Partial<Row>;
    }) => {
      const hit = rows.filter((x) => match(x, where));
      hit.forEach((r) => Object.assign(r, data));
      return Promise.resolve({ count: hit.length });
    },
  };
  return {
    rows,
    prisma: { refreshToken, user: { update: () => Promise.resolve() } },
  };
}

function setup() {
  const db = fakeDb();
  const audit = { log: jest.fn(() => Promise.resolve()) };
  const jwt = { signAsync: () => Promise.resolve('access') };
  const svc = new AuthService(
    db.prisma as never,
    jwt as never,
    null as never,
    audit as never,
  );
  const login = () =>
    (
      svc as unknown as {
        issue: (
          u: unknown,
          ip?: string,
          d?: string,
          a?: string,
        ) => Promise<{ refreshToken: string }>;
      }
    ).issue(user, undefined, undefined, 'auth.login');
  const row = (token: string) =>
    db.rows.find((r) => r.tokenHash === sha256(token))!;
  /** 이 토큰이 쓰인 지 ms 만큼 지난 것처럼 */
  const age = (token: string, ms: number) => {
    const r = row(token);
    r.revokedAt = new Date(Date.now() - ms);
  };
  return { svc, db, audit, login, row, age };
}

describe('AuthService.refresh (로테이션 갱신 토큰)', () => {
  it('쓰면 새 토큰으로 바뀌고 30일이 다시 시작된다. 같은 로그인 묶음이다', async () => {
    const { svc, login, row } = setup();
    const a = await login();
    const b = await svc.refresh(a.refreshToken);
    expect(b.refreshToken).not.toBe(a.refreshToken);
    expect(Object.keys(b).sort()).toEqual(['accessToken', 'refreshToken']);
    expect(row(a.refreshToken).revokedAt).not.toBeNull();
    expect(row(a.refreshToken).replacedById).toBe(row(b.refreshToken).id);
    expect(row(b.refreshToken).family).toBe(row(a.refreshToken).family);
    const days =
      (row(b.refreshToken).expiresAt.getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(29.9);
  });

  it('1분 안에 같은 토큰이 다시 오면(동시 요청) 새 토큰을 준다', async () => {
    const { svc, login } = setup();
    const a = await login();
    await svc.refresh(a.refreshToken);
    await expect(svc.refresh(a.refreshToken)).resolves.toHaveProperty(
      'refreshToken',
    );
  });

  it('응답을 못 받아 옛 토큰이 늦게 와도(다음 토큰을 안 썼으면) 로그인이 이어진다', async () => {
    const { svc, login, age, row } = setup();
    const a = await login();
    const lost = await svc.refresh(a.refreshToken);
    age(a.refreshToken, 10 * 60_000);
    const c = await svc.refresh(a.refreshToken);
    expect(c.refreshToken).toBeTruthy();
    // 못 받은 토큰은 끊긴다
    await expect(svc.refresh(lost.refreshToken)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    // 새 토큰은 계속 쓸 수 있다
    expect(row(c.refreshToken).revokedAt).toBeNull();
  });

  it('다음 토큰까지 쓰인 뒤 옛 토큰이 오면 도난으로 보고 그 로그인만 끊는다 (다른 기기는 그대로)', async () => {
    const { svc, login, age, audit } = setup();
    const other = await login();
    const a = await login();
    const b = await svc.refresh(a.refreshToken);
    const c = await svc.refresh(b.refreshToken);
    age(a.refreshToken, 10 * 60_000);
    await expect(svc.refresh(a.refreshToken)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'auth.refresh-reuse' }),
    );
    await expect(svc.refresh(c.refreshToken)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    await expect(svc.refresh(other.refreshToken)).resolves.toHaveProperty(
      'refreshToken',
    );
  });

  it('로그아웃한 토큰과 모르는 토큰은 막는다', async () => {
    const { svc, login } = setup();
    const a = await login();
    await svc.logout(a.refreshToken);
    await expect(svc.refresh(a.refreshToken)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    await expect(svc.refresh('nope')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });
});
