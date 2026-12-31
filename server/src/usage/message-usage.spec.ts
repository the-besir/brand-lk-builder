import { msgType, summarizeMessages, type MsgRow } from './message-usage';

const P = { ata: 13, sms: 18, lms: 45 };
const now = new Date('2026-12-31T03:00:00Z');
const row = (o: Partial<MsgRow>): MsgRow => ({
  kind: 'as.received',
  channel: 'alimtalk',
  text: '안내',
  status: 'SENT',
  manual: false,
  createdAt: new Date('2026-12-30T03:00:00Z'),
  sentAt: new Date('2026-12-30T03:00:00Z'),
  ...o,
});

describe('알림톡 사용량', () => {
  it('종류: 알림톡 · 90바이트 넘으면 장문', () => {
    expect(msgType({ channel: 'alimtalk', text: '가'.repeat(100) })).toBe(
      'ata',
    );
    expect(msgType({ channel: 'sms', text: '가'.repeat(45) })).toBe('sms');
    expect(msgType({ channel: 'sms', text: '가'.repeat(46) })).toBe('lms');
  });

  it('보낸 것만 단가로 세고 실패 · 직접 보냄 · 승인 대기는 요금 없음', () => {
    const s = summarizeMessages(
      [
        row({}),
        row({ kind: 'team.invite' }),
        row({ kind: 'pay.notice', channel: 'sms', text: '가'.repeat(60) }),
        row({ kind: 'pay.notice', channel: 'sms', text: '짧은 문자' }),
        row({ status: 'FAILED' }),
        row({ manual: true }),
        row({ status: 'PENDING' }),
      ],
      'month',
      P,
      now,
    );
    expect(s.total.count).toEqual({ ata: 2, sms: 1, lms: 1 });
    expect(s.total.won).toBe(13 * 2 + 18 + 45);
    expect(s.failed).toBe(1);
    const as = s.kinds.find((k) => k.kind === 'as.received')!;
    expect(as).toMatchObject({ label: 'A/S 접수 안내', won: 13, failed: 1 });
    expect(s.kinds.find((k) => k.kind === 'team.invite')!.label).toBe(
      '팀원 초대',
    );
    expect(s.kinds[0].kind).toBe('pay.notice');
    expect(s.buckets.at(-1)!.won).toBe(s.total.won);
  });

  it('기간 밖은 빼고, 칸은 한국 시각 기준', () => {
    const s = summarizeMessages(
      [
        row({ sentAt: new Date('2025-11-30T15:00:00Z') }),
        row({ sentAt: new Date('2026-11-30T15:00:00Z') }),
      ],
      'month',
      P,
      now,
    );
    expect(s.total.count.ata).toBe(1);
    expect(s.buckets.at(-1)!.key).toBe('2026-12');
    expect(s.buckets.at(-1)!.count.ata).toBe(1);
  });
});
