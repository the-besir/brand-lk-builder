import type { AuthUser } from '../../auth/auth.types';
import { AssistantActions, stripCost } from './assistant-actions';
import { AssistantEstimates } from './assistant-estimate';
import {
  applyEdit,
  checkAction,
  matchNames,
  pathTarget,
  route,
  searchWords,
  type EstLine,
} from './assistant-lib';

const user = (canSeeCost: boolean) =>
  ({
    id: 'u1',
    kind: 'STAFF',
    name: '김실장',
    canApprove: false,
    canSeeCost,
    access: { studio: 'WRITE' },
  }) as AuthUser;

const line = (id: string, over: Partial<EstLine> = {}): EstLine => ({
  id,
  space: '욕실',
  trade: '타일',
  name: '바닥타일',
  spec: '300각',
  unit: '㎡',
  qty: 5,
  price: 30000,
  materialId: null,
  ...over,
});

const est = (over: Record<string, unknown> = {}) => ({
  id: 'e1',
  no: 'LK-2612-001',
  version: 2,
  leadId: 'l1',
  status: 'DRAFT',
  title: '골든팰리스 34평 견적',
  date: new Date('2026-12-20T00:00:00Z'),
  discountPct: 0,
  lead: { name: '김손님', siteName: '골든팰리스' },
  items: [
    { ...line('i1'), cost: 20000, sort: 0, estimateId: 'e1' },
    {
      ...line('i2', {
        space: '공통',
        trade: '가설·철거',
        name: '철거',
        unit: '식',
        qty: 1,
        price: 1_500_000,
        spec: null,
      }),
      cost: 1_000_000,
      sort: 1,
      estimateId: 'e1',
    },
  ],
  ...over,
});

describe('pathTarget (화면 주소 → 견적 단서)', () => {
  it('주소마다', () => {
    expect(pathTarget('/studio/est/e1?from=lead')).toEqual({
      kind: 'estimate',
      id: 'e1',
    });
    expect(pathTarget('/studio/est/new?lead=l1&from=lead')).toEqual({
      kind: 'lead',
      id: 'l1',
    });
    expect(pathTarget('/proj/p1?tab=deal')).toEqual({
      kind: 'project',
      id: 'p1',
    });
    expect(pathTarget('/proj/today')).toBeNull();
    expect(pathTarget('/lead?open=l2')).toEqual({ kind: 'lead', id: 'l2' });
    expect(pathTarget('/consult/l3?tab=est&est=e9')).toEqual({
      kind: 'estimate',
      id: 'e9',
    });
    expect(pathTarget('/consult/l3')).toEqual({ kind: 'lead', id: 'l3' });
    expect(pathTarget('/studio/design/d1')).toEqual({
      kind: 'design',
      id: 'd1',
    });
    expect(pathTarget('/office')).toBeNull();
    expect(pathTarget(undefined)).toBeNull();
  });
});

describe('이름 · 낱말 찾기', () => {
  const cands = [
    { id: 'a', names: ['골든팰리스 34평 김OO', null] },
    { id: 'b', names: ['래미안 25평 박OO', '래미안 박'] },
    { id: 'c', names: ['골든팰리스 45평 이OO'] },
  ];

  it('이름 낱말이 나온 후보', () => {
    expect(
      matchNames('래미안 견적에 도배 추가', cands).map((c) => c.id),
    ).toEqual(['b']);
  });

  it('같은 단지가 둘이면 둘 다 돌려줘 되묻게 한다', () => {
    expect(
      matchNames('골든팰리스 견적 보여줘', cands).map((c) => c.id),
    ).toEqual(['a', 'c']);
  });

  it('전체 이름이 나오면 그것을 고른다', () => {
    expect(
      matchNames('골든팰리스 45평 이OO 견적', cands).map((c) => c.id),
    ).toEqual(['c']);
  });

  it('없으면 빈 목록', () => {
    expect(matchNames('견적 알려줘', cands)).toEqual([]);
  });

  it('단가표에서 찾을 낱말은 조사 · 시키는 말 · 수량을 뺀다', () => {
    expect(searchWords('욕실 벽타일 600각 20㎡ 추가해줘')).toEqual([
      '욕실',
      '벽타일',
    ]);
    expect(searchWords('이 견적에 주방 상부장 교체 넣어줘')).toEqual([
      '주방',
      '상부장',
    ]);
  });

  it('견적 고치기 말이면 est 묶음', () => {
    expect(
      route('골든팰리스 견적에 욕실 벽타일 600각 20㎡ 추가해줘').has('est'),
    ).toBe(true);
    expect(route('도배 단가 1만2천원으로 바꿔줘').has('est')).toBe(true);
    expect(route('철거 빼줘').has('est')).toBe(true);
    expect(route('내일 미팅 추가해줘').has('est')).toBe(false);
    // 견적 머리 칸(할인 · 상태)도 고치는 말과 오면 견적
    expect(route('할인 5%로 바꿔줘').has('est')).toBe(true);
    // 견적 편집 화면에서는 견적 낱말이 없어도
    expect(
      route('상태를 발송으로 바꿔줘', false, '/studio/est/abc').has('est'),
    ).toBe(true);
    expect(route('내일 미팅 추가해줘', false, '/proj/abc').has('est')).toBe(
      false,
    );
  });
});

describe('applyEdit (줄 전체 만들기)', () => {
  const cur = [
    line('i1'),
    line('i2', { space: '공통', name: '철거', trade: '가설·철거' }),
  ];

  it('추가: 같은 공간 뒤에 넣고 원가 권한이 없으면 cost 를 버린다', () => {
    const r = applyEdit(
      cur,
      {
        type: 'estimate_items_add',
        args: {
          estimateId: 'e1',
          items: [
            {
              space: '욕실',
              trade: '타일',
              name: '벽타일',
              spec: '600각',
              unit: '㎡',
              qty: 20,
              price: 35000,
              cost: 1,
              priceItemId: 'pi1',
            },
          ],
        },
      },
      false,
    );
    expect(r.items.map((x) => x.id ?? x.name)).toEqual(['i1', '벽타일', 'i2']);
    expect(r.items[1]).toEqual({
      space: '욕실',
      trade: '타일',
      name: '벽타일',
      spec: '600각',
      unit: '㎡',
      qty: 20,
      price: 35000,
      priceItemId: 'pi1',
    });
    expect(r.lines).toEqual([
      '욕실 · 타일 · 벽타일 600각 20㎡ × 35,000원 추가',
    ]);
    // 있던 줄은 id 만 붙여 원가를 서비스가 지킨다
    expect(r.items[0]).not.toHaveProperty('cost');
  });

  it('추가: 원가 권한이 있으면 cost 를 넘긴다', () => {
    const r = applyEdit(
      cur,
      {
        type: 'estimate_items_add',
        args: {
          estimateId: 'e1',
          items: [
            {
              space: '주방',
              trade: '주방가구',
              name: '상부장 교체',
              unit: '식',
              qty: 1,
              price: 0,
              cost: 500000,
            },
          ],
        },
      },
      true,
    );
    expect(r.items.at(-1)).toMatchObject({ name: '상부장 교체', cost: 500000 });
    expect(r.lines[0]).toContain('단가 확인 필요');
  });

  it('고치기: 바뀐 칸만 적고 없는 줄이면 거절', () => {
    const r = applyEdit(
      cur,
      {
        type: 'estimate_items_update',
        args: {
          estimateId: 'e1',
          changes: [{ itemId: 'i1', price: 12000, qty: 5 }],
        },
      },
      false,
    );
    expect(r.items[0]).toMatchObject({ id: 'i1', price: 12000, qty: 5 });
    expect(r.lines).toEqual([
      '욕실 · 타일 · 바닥타일 300각: 단가 30,000원 → 12,000원',
    ]);
    expect(() =>
      applyEdit(
        cur,
        {
          type: 'estimate_items_update',
          args: { estimateId: 'e1', changes: [{ itemId: 'x', qty: 1 }] },
        },
        false,
      ),
    ).toThrow('견적에 없는 항목');
    expect(() =>
      applyEdit(
        cur,
        {
          type: 'estimate_items_update',
          args: { estimateId: 'e1', changes: [{ itemId: 'i1', qty: 5 }] },
        },
        false,
      ),
    ).toThrow('바뀌는 내용이 없어요');
  });

  it('빼기', () => {
    const r = applyEdit(
      cur,
      {
        type: 'estimate_items_remove',
        args: { estimateId: 'e1', itemIds: ['i2'] },
      },
      false,
    );
    expect(r.items.map((x) => x.id)).toEqual(['i1']);
    expect(r.lines[0]).toBe(
      '공통 · 가설·철거 · 철거 300각 빼기 (5㎡ × 30,000원)',
    );
  });
});

describe('견적 제안 검사 · 준비', () => {
  it('공종은 정한 목록만', async () => {
    const r = await checkAction({
      type: 'estimate_items_add',
      args: {
        estimateId: 'e1',
        items: [
          {
            space: '욕실',
            trade: '아무공종',
            name: '벽타일',
            unit: '㎡',
            qty: 1,
            price: 1,
          },
        ],
      },
    });
    expect(r).toEqual({ error: '공종을 다시 골라 주세요.' });
  });

  const actions = (e: ReturnType<typeof est> | null) => {
    const prisma = {
      estimate: {
        findUnique: jest.fn().mockResolvedValue(e),
        findFirst: jest.fn().mockResolvedValue(null),
      },
    };
    const estimates = {
      save: jest.fn(),
      create: jest.fn(),
      setStatus: jest.fn(),
    };
    return {
      a: new AssistantActions(
        {} as never,
        {} as never,
        {} as never,
        estimates as never,
        prisma as never,
      ),
      estimates,
      prisma,
    };
  };

  it('작성중 견적 추가: 저장할 줄 전체와 공급가 전 · 후', async () => {
    const { a } = actions(est());
    const c = await checkAction({
      type: 'estimate_items_add',
      args: {
        estimateId: 'e1',
        items: [
          {
            space: '욕실',
            trade: '타일',
            name: '벽타일',
            spec: '600각',
            unit: '㎡',
            qty: 20,
            price: 35000,
            cost: 25000,
          },
        ],
      },
    });
    if (!('action' in c)) throw new Error(c.error);
    const p = await a.prepare(user(false), c.action);
    if ('error' in p) throw new Error(p.error);
    expect(p.save!.items).toHaveLength(3);
    expect(p.action.detail).toMatchObject({
      title: 'LK-2612-001 v2 · 골든팰리스 34평 견적',
      before: 1_650_000,
      after: 2_350_000,
    });
    // 원가를 못 보는 사람의 제안에는 원가가 남지 않는다
    expect(JSON.stringify(p.action)).not.toContain('25000');
    expect(JSON.stringify(p.save)).not.toContain('25000');
  });

  it('계약된 견적은 고치기 그대로 두고 새 버전에 반영한다고 적는다', async () => {
    const { a, prisma } = actions(est({ status: 'CONTRACTED' }));
    prisma.estimate.findFirst.mockResolvedValue({ version: 3 });
    const c = await checkAction({
      type: 'estimate_items_remove',
      args: { estimateId: 'e1', itemIds: ['i2'] },
    });
    if (!('action' in c)) throw new Error(c.error);
    const p = await a.prepare(user(true), c.action);
    if ('error' in p) throw new Error(p.error);
    expect(p.action.type).toBe('estimate_items_remove');
    expect(p.viaNewVersion).toBe(true);
    expect(p.action.detail!.lines[0]).toBe(
      '계약된 LK-2612-001 v2 는 그대로 두고, 복사한 새 버전 v4 에 반영해요.',
    );
  });

  it('한 카드에 빼기 · 추가 · 할인율 · 비고 · 상태를 같이', async () => {
    const { a } = actions(est());
    const c = await checkAction({
      type: 'estimate_edit',
      args: {
        estimateId: 'e1',
        remove: ['i1'],
        add: [
          {
            space: '거실',
            trade: '도배',
            name: '실크벽지',
            unit: '평',
            qty: 10,
            price: 30000,
          },
        ],
        discountPct: 10,
        memo: '부가세 별도',
        status: 'SENT',
      },
    });
    if (!('action' in c)) throw new Error(c.error);
    const p = await a.prepare(user(true), c.action);
    if ('error' in p) throw new Error(p.error);
    expect(p.save!.discountPct).toBe(10);
    expect(p.save!.memo).toBe('부가세 별도');
    expect(p.status).toBe('SENT');
    expect(p.save!.items.map((x) => x.name)).toEqual(['철거', '실크벽지']);
    const ls = p.action.detail!.lines.join('\n');
    expect(ls).toContain('빼기');
    expect(ls).toContain('추가');
    expect(ls).toContain('할인율 0% → 10%');
    expect(ls).toContain('비고 → 부가세 별도');
    expect(ls).toContain('상태 작성중 → 발송');
  });

  it('계약 상태로는 못 바꾸고, 바뀌는 게 없으면 거절', async () => {
    const r = await checkAction({
      type: 'estimate_edit',
      args: { estimateId: 'e1', status: 'CONTRACTED' },
    });
    expect('error' in r).toBe(true);
    const { a } = actions(est());
    const p = await a.prepare(user(true), {
      type: 'estimate_edit',
      args: { estimateId: 'e1', discountPct: 0 },
      summary: 's',
    });
    expect(p).toEqual({ error: '바뀌는 내용이 없어요.' });
  });

  it('확인하면 계약 견적을 복사한 새 버전에 줄 id 를 맞춰 반영', async () => {
    const src = est({ status: 'CONTRACTED' });
    const copy = {
      ...est({ id: 'e2', version: 3 }),
      items: src.items.map((x, i) => ({
        ...x,
        id: `n${i + 1}`,
        estimateId: 'e2',
      })),
    };
    const { a, prisma, estimates } = actions(src);
    prisma.estimate.findUnique.mockImplementation(
      ({ where }: { where: { id: string } }) =>
        Promise.resolve(where.id === 'e2' ? copy : src),
    );
    prisma.estimate.findFirst.mockResolvedValue({ version: 2 });
    estimates.create.mockResolvedValue({
      id: 'e2',
      no: 'LK-2612-001',
      version: 3,
    });
    estimates.save.mockResolvedValue({ totals: { supply: 1 } });
    const r = await a.run(user(true), {
      type: 'estimate_edit',
      args: { estimateId: 'e1', remove: ['i1'], status: 'SENT' },
      summary: '바닥타일 빼고 발송',
    });
    expect(estimates.create).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ copyFrom: 'e1' }),
    );
    expect(estimates.save).toHaveBeenCalledWith(
      expect.anything(),
      'e2',
      expect.objectContaining({
        items: [expect.objectContaining({ id: 'n2' })],
      }),
    );
    expect(estimates.setStatus).toHaveBeenCalledWith(
      expect.anything(),
      'e2',
      'SENT',
    );
    expect(r).toMatchObject({
      estimateId: 'e2',
      no: 'LK-2612-001',
      version: 3,
    });
  });

  it('없는 견적이면 거절', async () => {
    const { a } = actions(null);
    const p = await a.prepare(user(true), {
      type: 'estimate_new_version',
      args: { estimateId: 'x' },
      summary: 's',
    });
    expect(p).toEqual({ error: '견적을 찾지 못했어요.' });
  });

  it('확인하면 계약 사이에 바뀌었는지 다시 보고 EstimatesService.save 로 저장', async () => {
    const { a, estimates } = actions(est());
    estimates.save.mockResolvedValue({ totals: { supply: 1_500_000 } });
    const r = await a.run(user(false), {
      type: 'estimate_items_remove',
      args: { estimateId: 'e1', itemIds: ['i1'] },
      summary: '바닥타일 빼기',
    });
    expect(estimates.save).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'u1' }),
      'e1',
      expect.objectContaining({
        title: '골든팰리스 34평 견적',
        date: '2026-12-20',
        items: [expect.objectContaining({ id: 'i2' })],
      }),
    );
    expect(r).toMatchObject({
      href: '/studio/est/e1',
      before: 1_650_000,
      after: 1_500_000,
    });
  });

  it('견적 권한(studio 쓰기)이 없으면 막는다', () => {
    const { a } = actions(est());
    expect(
      a.allowed(
        { ...user(true), access: { studio: 'READ' } },
        'estimate_items_add',
      ),
    ).toBe(false);
    expect(a.allowed(user(false), 'estimate_items_add')).toBe(true);
  });

  it('stripCost', () => {
    expect(
      stripCost({
        estimateId: 'e',
        changes: [{ itemId: 'i', cost: 1, price: 2 }],
      }),
    ).toEqual({
      estimateId: 'e',
      changes: [{ itemId: 'i', price: 2 }],
    });
  });
});

describe('AssistantEstimates', () => {
  const make = (p: {
    estimate?: jest.Mock;
    project?: unknown;
    projects?: unknown[];
    leads?: unknown[];
  }) => {
    const prisma = {
      estimate: {
        findFirst: p.estimate ?? jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
      },
      project: {
        findFirst: jest.fn().mockResolvedValue(p.project ?? null),
        findMany: jest.fn().mockResolvedValue(p.projects ?? []),
      },
      lead: { findMany: jest.fn().mockResolvedValue(p.leads ?? []) },
      design: { findUnique: jest.fn() },
      priceItem: { findMany: jest.fn().mockResolvedValue([]) },
      material: { findMany: jest.fn().mockResolvedValue([]) },
    };
    return { svc: new AssistantEstimates(prisma as never), prisma };
  };

  it('현장 화면이면 그 현장의 계약 견적', async () => {
    const estimate = jest
      .fn()
      .mockResolvedValueOnce(est({ status: 'CONTRACTED' }))
      .mockResolvedValueOnce(null);
    const { svc, prisma } = make({
      estimate,
      project: { estimateId: 'e1', leadId: 'l1' },
    });
    const r = await svc.target('/proj/p1?tab=deal', '철거 빼줘');
    expect(r.from).toBe('path');
    expect(r.target?.id).toBe('e1');
    expect(prisma.estimate.findFirst).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ where: { id: 'e1' } }),
    );
  });

  it('계약 견적 뒤에 작성중 버전이 있으면 그것을 고친다', async () => {
    const estimate = jest
      .fn()
      .mockResolvedValueOnce(est({ status: 'CONTRACTED', version: 1 }))
      .mockResolvedValueOnce(est({ id: 'e3', version: 3 }));
    const { svc } = make({
      estimate,
      project: { estimateId: 'e1', leadId: 'l1' },
    });
    const r = await svc.target('/proj/p1', '');
    expect(r.target?.id).toBe('e3');
    expect(r.contracted).toBe('LK-2612-001 v1');
  });

  it('화면에 단서가 없으면 질문에 나온 현장 이름으로', async () => {
    const estimate = jest.fn().mockResolvedValue(est());
    const { svc } = make({
      estimate,
      project: { estimateId: null, leadId: 'l1' },
      projects: [
        {
          id: 'p1',
          name: '골든팰리스 34평 김손님',
          alias: null,
          customerName: '김손님',
          leadId: 'l1',
        },
      ],
    });
    const r = await svc.target('/office', '골든팰리스 견적에 벽타일 추가해줘');
    expect(r.from).toBe('name');
    expect(r.target?.id).toBe('e1');
  });

  it('원가 권한이 없으면 줄 · 합계에 원가가 없다', () => {
    const { svc } = make({});
    const v = svc.view(user(false), est() as never, 'path');
    expect(JSON.stringify(v)).not.toContain('cost');
    expect(v.totals).not.toHaveProperty('profit');
    const w = svc.view(user(true), est() as never, 'path');
    expect(w.items[0]).toHaveProperty('cost', 20000);
    expect(w.totals).toHaveProperty('profit', 1_650_000 - 1_100_000);
  });
});
