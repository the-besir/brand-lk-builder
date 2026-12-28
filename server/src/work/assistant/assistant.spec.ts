import { HttpException, ServiceUnavailableException } from '@nestjs/common';
import type { AuthUser } from '../../auth/auth.types';
import {
  checkAction,
  kday,
  kstDayStart,
  parseActionBlock,
  route,
  weeks,
} from './assistant-lib';
import {
  AssistantService,
  NOT_CONNECTED,
  dailyLimit,
} from './assistant.service';

const staff = (access: Record<string, 'NONE' | 'READ' | 'WRITE'> = {}) =>
  ({
    id: 'u1',
    kind: 'STAFF',
    name: '김직원',
    canApprove: false,
    canSeeCost: false,
    access,
  }) as AuthUser;

describe('날짜', () => {
  it('12월 28일(월) 모양', () => {
    expect(kday('2026-12-28')).toBe('12월 28일(월)');
    expect(kday(null)).toBe('');
  });

  it('이번 주는 월요일부터, 일요일이면 그 주 월요일', () => {
    expect(weeks('2026-12-28').thisFrom).toBe('2026-12-28');
    expect(weeks('2027-01-03')).toEqual({
      thisFrom: '2026-12-28',
      thisTo: '2027-01-03',
      nextFrom: '2027-01-04',
      nextTo: '2027-01-10',
    });
  });

  it('하루 시작은 한국 0시', () => {
    // 한국 12월 28일 08:00 = UTC 12월 27일 23:00
    const at = Date.parse('2026-12-27T23:00:00Z');
    expect(kstDayStart(at).toISOString()).toBe('2026-12-27T15:00:00.000Z');
  });
});

describe('route (질문 → 자료 묶음)', () => {
  it('제안 칩 질문마다 맞는 묶음', () => {
    expect([...route('이번 주 일정 알려줘')]).toEqual(
      expect.arrayContaining(['sched', 'office']),
    );
    expect(route('미확정 마감재 있는 현장은?').has('finish')).toBe(true);
    expect(route('안 끝난 체크리스트 알려줘').has('check')).toBe(true);
    expect(route('고객 페이지 어떻게 쓰는 거야?').has('help')).toBe(true);
  });

  it('돈 · 문의 질문', () => {
    expect(route('이번 달 미수금 얼마야').has('pay')).toBe(true);
    expect(route('신규 문의 들어온 거 있어?').has('lead')).toBe(true);
  });

  it('아무것도 안 걸리면 일정 · 할 일 기본 묶음', () => {
    const t = route('안녕');
    expect(t.has('sched') && t.has('office') && t.has('check')).toBe(true);
  });

  it('사용법만 물으면 자료 묶음을 더하지 않는다', () => {
    const t = route('메뉴 설명해줘');
    expect(t.has('help')).toBe(true);
    expect(t.has('sched')).toBe(false);
  });

  it('등록 부탁이나 그림이 있으면 현장 목록을 같이 넣는다', () => {
    const t = route('내일 3시 미팅 등록해줘');
    expect(t.has('act') && t.has('project')).toBe(true);
    expect(route('이거 봐', true).has('act')).toBe(true);
    expect(route('타일 체크 완료 처리해줘').has('check')).toBe(true);
  });
});

describe('parseActionBlock', () => {
  it('덩어리를 떼고 글만 남긴다', () => {
    const p = parseActionBlock(
      '등록할게요.\n```action\n{"type":"office_todo_create","args":{"title":"견적 보내기"},"summary":"할 일"}\n```',
    );
    expect(p.text).toBe('등록할게요.');
    expect(p.raw).toEqual({
      type: 'office_todo_create',
      args: { title: '견적 보내기' },
      summary: '할 일',
    });
  });

  it('덩어리가 없으면 raw 없음', () => {
    expect(parseActionBlock('그냥 답이에요.')).toEqual({
      text: '그냥 답이에요.',
    });
  });

  it('JSON 이 깨졌으면 error', () => {
    const p = parseActionBlock('글\n```action\n{type: 망가짐}\n```');
    expect(p.text).toBe('글');
    expect(p.error).toBeDefined();
  });

  it('여러 개면 모두 지우고 첫 것만 읽는다', () => {
    const p = parseActionBlock(
      'a\n```action\n{"type":"checklist_done","args":{"id":"c1"}}\n```\nb\n```action\n{"type":"checklist_done","args":{"id":"c2"}}\n```',
    );
    expect(p.text).toBe('a\n\nb');
    expect((p.raw as { args: { id: string } }).args.id).toBe('c1');
  });
});

describe('checkAction', () => {
  it('일정: DTO 검사를 통과하고 모르는 칸은 버린다', async () => {
    const r = await checkAction({
      type: 'office_event_create',
      args: { title: '자재 미팅', date: '2026-12-29', time: '15:00', hack: 1 },
      summary: '12월 29일(화) 15:00 자재 미팅',
    });
    expect('action' in r).toBe(true);
    if ('action' in r) {
      expect(r.action.args).toEqual({
        title: '자재 미팅',
        date: '2026-12-29',
        time: '15:00',
      });
      expect(r.action.summary).toBe('12월 29일(화) 15:00 자재 미팅');
    }
  });

  it('모르는 종류는 거절', async () => {
    const r = await checkAction({ type: 'project_delete', args: { id: 'p' } });
    expect(r).toEqual({ error: '아직 제가 대신 할 수 없는 일이에요.' });
  });

  it('필수 칸이 빠지면 거절', async () => {
    expect(
      'error' in
        (await checkAction({
          type: 'office_event_create',
          args: { title: '미팅' },
        })),
    ).toBe(true);
    expect(
      'error' in
        (await checkAction({
          type: 'site_memo_create',
          args: { content: '메모' },
        })),
    ).toBe(true);
    expect(
      'error' in (await checkAction({ type: 'checklist_done', args: {} })),
    ).toBe(true);
  });

  it('형식이 틀리면 DTO 의 한국어 문구로 거절', async () => {
    const r = await checkAction({
      type: 'office_event_create',
      args: { title: '미팅', date: '2026-12-29', time: '3시' },
    });
    expect(r).toEqual({ error: '시간은 14:30 처럼 적어 주세요.' });
  });

  it('막아 둔 칸(사진 · 완료)은 빼고 받는다', async () => {
    const r = await checkAction({
      type: 'site_memo_create',
      args: { projectId: 'p1', content: '배관 위치 확인', fileIds: ['f1'] },
    });
    expect('action' in r && r.action.args).toEqual({
      projectId: 'p1',
      content: '배관 위치 확인',
    });
  });

  it('요약이 없으면 만들어 준다', async () => {
    const r = await checkAction({
      type: 'office_todo_create',
      args: { title: '견적 보내기' },
    });
    expect('action' in r && r.action.summary).toBe('할 일 등록: 견적 보내기');
  });
});

describe('AssistantService', () => {
  const make = (over: {
    used?: number;
    allowed?: boolean;
    run?: jest.Mock;
    configured?: boolean;
  }) => {
    const prisma = {
      aiChatMessage: { count: jest.fn().mockResolvedValue(over.used ?? 0) },
      aiChat: { findFirst: jest.fn() },
    };
    const ai = {
      run: over.run ?? jest.fn(),
      readImage: jest.fn(),
      configured: jest.fn().mockReturnValue(over.configured ?? true),
    };
    const lib = { ownFiles: jest.fn().mockResolvedValue([]) };
    const context = { build: jest.fn().mockResolvedValue({ today: 'x' }) };
    const actions = {
      allowed: jest.fn().mockReturnValue(over.allowed ?? true),
    };
    const svc = new AssistantService(
      prisma as never,
      ai as never,
      {} as never,
      lib as never,
      context as never,
      actions as never,
    );
    return { svc, prisma, ai };
  };

  afterEach(() => delete process.env.AI_ASSIST_DAILY);

  it('하루 한도 기본 60, 환경 변수로 바꾼다', () => {
    expect(dailyLimit()).toBe(60);
    process.env.AI_ASSIST_DAILY = '5';
    expect(dailyLimit()).toBe(5);
    process.env.AI_ASSIST_DAILY = '엉망';
    expect(dailyLimit()).toBe(60);
  });

  it('한도를 다 쓰면 429 와 한국어 문구', async () => {
    process.env.AI_ASSIST_DAILY = '3';
    const { svc } = make({ used: 3 });
    await expect(svc.checkLimit(staff())).rejects.toMatchObject({
      status: 429,
    });
    await expect(svc.checkLimit(staff())).rejects.toThrow('3번까지');
    const ok = make({ used: 2 });
    await expect(ok.svc.checkLimit(staff())).resolves.toEqual({
      used: 2,
      limit: 3,
    });
  });

  it('한도에 걸리면 AI 를 부르지 않는다', async () => {
    process.env.AI_ASSIST_DAILY = '0';
    const { svc, ai } = make({});
    await expect(
      svc.ask(staff(), { text: '이번 주 일정' }),
    ).rejects.toBeInstanceOf(HttpException);
    expect(ai.run).not.toHaveBeenCalled();
  });

  it('고객 계정은 막는다', async () => {
    const { svc } = make({});
    await expect(
      svc.chats({ ...staff(), kind: 'CUSTOMER' }),
    ).rejects.toMatchObject({ status: 403 });
  });

  it('AI 연결 정보가 없으면 503 연결 안내', async () => {
    const run = jest
      .fn()
      .mockRejectedValue(
        new ServiceUnavailableException(
          'Claude 호출 실패: Could not resolve authentication method',
        ),
      );
    const { svc } = make({ run, configured: false });
    await expect(
      svc.ask(staff(), { text: '이번 주 일정' }),
    ).rejects.toMatchObject({
      status: 503,
      message: NOT_CONNECTED,
    });
  });

  it('구독 한도 문구는 그대로 넘긴다', async () => {
    const msg = '구독 Claude 사용 한도에 걸렸어요. 잠시 뒤 다시 해 주세요.';
    const run = jest
      .fn()
      .mockRejectedValue(new ServiceUnavailableException(msg));
    const { svc } = make({ run });
    await expect(svc.ask(staff(), { text: '안녕' })).rejects.toMatchObject({
      status: 503,
      message: msg,
    });
  });

  it('권한 없는 제안은 빼고 까닭을 붙인다', async () => {
    const { svc } = make({ allowed: false });
    const r = await svc.settle(
      staff(),
      '등록할게요.\n```action\n{"type":"office_todo_create","args":{"title":"견적"}}\n```',
    );
    expect(r.action).toBeNull();
    expect(r.reply).toContain('권한이 없어');
  });

  it('쓸 수 있는 제안은 PENDING 으로 둘 action 을 돌려준다', async () => {
    const { svc } = make({});
    const r = await svc.settle(
      staff(),
      '```action\n{"type":"checklist_done","args":{"id":"c1"},"summary":"타일 줄눈 확인 완료"}\n```',
    );
    expect(r.action).toEqual({
      type: 'checklist_done',
      args: { id: 'c1' },
      summary: '타일 줄눈 확인 완료',
    });
    expect(r.reply).toContain('확인을 누르면');
  });
});
