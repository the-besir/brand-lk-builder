import { encryptField } from '../common/crypto';
import {
  CollectorService,
  nextStreak,
  STREAK_ALERT,
} from './collector.service';
import { InquiryService } from './inquiry.service';

/* eslint-disable @typescript-eslint/require-await, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument -- 가짜 DB */

// 한국 시각 2026-12-28 10:05 (UTC 01:05)
const AT_10 = new Date('2026-12-28T01:05:00Z');
// 한국 시각 23:30
const AT_2330 = new Date('2026-12-28T14:30:00Z');

function collector(o: {
  enabled?: boolean;
  status?: string;
  secret?: string;
  pending?: number;
}) {
  const enqueue = jest.fn(async (...a: unknown[]) => ({ id: 'j1', args: a }));
  const prisma = {
    routine: {
      findUnique: jest.fn(async () =>
        o.enabled === undefined ? null : { enabled: o.enabled },
      ),
    },
    externalAccount: {
      findUnique: jest.fn(async () =>
        o.status ? { status: o.status, secret: o.secret ?? null } : null,
      ),
      updateMany: jest.fn(async () => ({ count: 1 })),
    },
    job: {
      count: jest.fn(async () => o.pending ?? 0),
      update: jest.fn(async () => ({})),
      findFirst: jest.fn(async () => ({ id: 'j1', kind: 'ohou.inquiries' })),
    },
    setting: {
      upsert: jest.fn(async () => ({})),
      deleteMany: jest.fn(async () => ({})),
    },
  };
  const svc = new CollectorService(
    prisma as any,
    {
      enqueue,
      lease: jest.fn(async () => ({
        id: 'j1',
        kind: 'ohou.inquiries',
        params: { scope: 'hq' },
        attempts: 0,
      })),
      fail: jest.fn(async () => undefined),
    } as any,
    { notifyAdmins: jest.fn(async () => undefined) } as any,
    {} as any,
    {} as any,
  );
  return { svc, enqueue, prisma };
}

describe('오늘의집 상담 신청 맡기기 (ohouTick)', () => {
  const OLD = process.env.COLLECTOR_TOKEN;
  beforeEach(() => (process.env.COLLECTOR_TOKEN = 'x'.repeat(24)));
  afterAll(() => (process.env.COLLECTOR_TOKEN = OLD));

  it('연결됨이면 3분 칸마다 한 번 맡긴다', async () => {
    const { svc, enqueue } = collector({ status: 'connected' });
    await svc.ohouTick(AT_10);
    expect(enqueue).toHaveBeenCalledWith(
      'ohou.inquiries',
      { scope: 'hq' },
      expect.objectContaining({
        dedupeKey: `ohou.inquiries:${Math.floor(AT_10.getTime() / 180_000)}`,
      }),
    );
  });

  it('밤 · 연결 안 됨 · 루틴 꺼짐 · 안 가져간 일이 있으면 맡기지 않는다', async () => {
    for (const [o, at] of [
      [{ status: 'connected' }, AT_2330],
      [{ status: 'expired' }, AT_10],
      [{}, AT_10],
      [{ status: 'connected', enabled: false }, AT_10],
      [{ status: 'connected', pending: 1 }, AT_10],
    ] as const) {
      const { svc, enqueue } = collector(o);
      await svc.ohouTick(at);
      expect(enqueue).not.toHaveBeenCalled();
    }
  });

  it('수집기 키가 없으면 맡기지 않는다', async () => {
    delete process.env.COLLECTOR_TOKEN;
    const { svc, enqueue } = collector({ status: 'connected' });
    await svc.ohouTick(AT_10);
    expect(enqueue).not.toHaveBeenCalled();
  });
});

describe('오늘의집 아이디 · 비밀번호 연결', () => {
  const OLD = { ...process.env };
  beforeAll(() => {
    process.env.COLLECTOR_TOKEN = 'x'.repeat(24);
    process.env.DATA_ENCRYPTION_KEY = Buffer.alloc(32, 1).toString('base64');
  });
  afterAll(() => (process.env = OLD));
  const secret = () =>
    encryptField(JSON.stringify({ u: 'lk@mail.com', p: 'pw1' }));

  it('확인 중 · 만료여도 비밀번호가 있으면 계속 맡기고, 로그인 실패면 멈춘다', async () => {
    for (const status of ['checking', 'expired', 'connected']) {
      const { svc, enqueue } = collector({ status, secret: secret() });
      await svc.ohouTick(AT_10);
      expect(enqueue).toHaveBeenCalled();
    }
    const { svc, enqueue } = collector({
      status: 'login_failed',
      secret: secret(),
    });
    await svc.ohouTick(AT_10);
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('일을 가져갈 때만 아이디 · 비밀번호를 붙인다 (DB params 는 그대로)', async () => {
    const { svc, prisma } = collector({ status: 'checking', secret: secret() });
    const [job] = await svc.lease('mac', ['ohou.inquiries'], 1);
    expect(job.params).toEqual({
      scope: 'hq',
      username: 'lk@mail.com',
      password: 'pw1',
    });
    expect(JSON.stringify(prisma.job.update.mock.calls)).not.toContain('pw1');
  });

  it('로그인이 필요하다고 실패하면 로그인 실패로 바꾼다', async () => {
    const { svc, prisma } = collector({
      status: 'connected',
      secret: secret(),
    });
    await svc.fail('mac', 'j1', '아이디 또는 비밀번호가 틀렸어요', false, true);
    expect(prisma.externalAccount.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'login_failed' }),
      }),
    );
  });
});

describe('오늘의집 상담 신청 넣기 (fromOhou)', () => {
  const OLD = { ...process.env };
  beforeAll(() => {
    process.env.PHONE_HASH_SECRET = 'test-secret';
    process.env.DATA_ENCRYPTION_KEY = Buffer.alloc(32, 1).toString('base64');
  });
  afterAll(() => (process.env = OLD));

  function inquiry(o: { done?: string[]; existing?: any } = {}) {
    const leads: any[] = [];
    const logs: any[] = [];
    const events: any[] = [];
    const prisma = {
      leadEvent: {
        findFirst: jest.fn(async ({ where }: any) =>
          o.done?.includes(where.from) ? { id: 'e' } : null,
        ),
        create: jest.fn(async ({ data }: any) => (events.push(data), data)),
      },
      lead: {
        findFirst: jest.fn(async () => o.existing ?? null),
        create: jest.fn(async ({ data }: any) => {
          const l = { id: `L${leads.length + 1}`, ...data };
          leads.push(l);
          return l;
        }),
      },
      leadLog: {
        create: jest.fn(async ({ data }: any) => (logs.push(data), data)),
      },
      user: { findMany: jest.fn(async () => [{ id: 'u1' }]) },
      $transaction: jest.fn(async (L: Promise<unknown>[]) => Promise.all(L)),
    };
    const notifyUsers = jest.fn(async () => undefined);
    const svc = new InquiryService(prisma as any, { notifyUsers } as any);
    return { svc, leads, logs, events, notifyUsers };
  }

  const today = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);

  it('새 신청은 문의로, 이미 넣은 · 30일 넘은 신청은 넘기고 알림은 한 번에', async () => {
    const t = inquiry({ done: ['7'] });
    const r = await t.svc.fromOhou({
      inquiries: [
        {
          id: '9182',
          name: '김민지',
          phone: '01012345678',
          address: '서울 송파구 잠실동',
          areaPyeong: 32,
          budgetMan: 4500,
          timing: '3개월 이내',
          message: '전체 리모델링',
          requestedAt: today,
        },
        { id: '9183', name: '박서준', phone: null, requestedAt: today },
        { id: '7', name: '이미 넣음', phone: '01000000000' },
        { id: '1', name: '오래됨', requestedAt: '2020-01-01' },
        { name: '번호 없음' },
      ],
    });
    expect(r).toEqual({ added: 2 });
    expect(t.leads).toHaveLength(2);
    expect(t.leads[0]).toMatchObject({
      name: '김민지',
      source: '오늘의집',
      areaPyeong: 32,
      budget: 45_000_000,
      desiredTiming: '3개월 이내',
      externalRef: { ohou: { id: '9182' } },
    });
    expect(t.leads[0].phoneHash).toBeTruthy();
    expect(t.leads[1]).toMatchObject({ phoneEnc: null, phoneHash: null });
    expect(t.leads[1].memo).toContain('파트너센터에서 확인');
    expect(t.notifyUsers).toHaveBeenCalledTimes(1);
    expect(t.notifyUsers).toHaveBeenCalledWith(
      ['u1'],
      expect.objectContaining({ title: '오늘의집 상담 신청 2건이 들어왔어요' }),
    );
  });

  it('같은 번호로 진행 중인 문의가 있으면 그 문의 상담 기록에 붙인다', async () => {
    const t = inquiry({ existing: { id: 'L9', name: '김민지' } });
    await t.svc.fromOhou({
      inquiries: [{ id: '5', name: '김민지', phone: '010-1234-5678' }],
    });
    expect(t.leads).toHaveLength(0);
    expect(t.logs[0]).toMatchObject({ leadId: 'L9', kind: 'MESSAGE' });
    expect(t.events[0]).toMatchObject({
      leadId: 'L9',
      kind: 'ohou',
      from: '5',
    });
    expect(t.notifyUsers).toHaveBeenCalledWith(
      ['u1'],
      expect.objectContaining({ link: '/lead?open=L9' }),
    );
  });

  it('새 신청이 없으면 알리지 않는다', async () => {
    const t = inquiry();
    expect(await t.svc.fromOhou({ inquiries: [] })).toEqual({ added: 0 });
    expect(await t.svc.fromOhou({})).toEqual({ added: 0 });
    expect(t.notifyUsers).not.toHaveBeenCalled();
  });
});

describe('연속 실패 알림 (nextStreak)', () => {
  it('3번째 연속 실패에 한 번만 알리고, 다시 성공하면 회복을 한 번', () => {
    let cur: ReturnType<typeof nextStreak>['next'] = null;
    const alerts: (string | null)[] = [];
    for (let i = 0; i < STREAK_ALERT + 2; i++) {
      const r = nextStreak(cur ?? undefined, false);
      alerts.push(r.alert);
      cur = r.next;
    }
    expect(alerts.filter((a) => a === 'fail')).toHaveLength(1);
    expect(nextStreak(cur ?? undefined, true).alert).toBe('recover');
    expect(nextStreak({ n: 1 }, true)).toEqual({ next: null, alert: null });
  });
});
