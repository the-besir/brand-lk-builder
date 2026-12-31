import { MSG_KINDS, MSG_SMS_BYTES, msgBytes } from '@the-besir/shared';
import { DIRECT_KINDS } from '../messaging/messaging.service';
import { bucketKey, bucketRange, type UsageUnit } from './usage.service';

/**
 * 알림톡 · 문자 사용량 (관리자 전용 메뉴). 보낸 기록(Message)을 솔라피 건당 단가로 센다.
 * - 셈하는 것: 솔라피가 받은 것(status SENT, manual 아님). '직접 보냈어요' 기록 · 실패 · 승인 대기는 요금이 없다.
 * - 종류: 알림톡(ATA) · 단문 문자(SMS, 90바이트까지) · 장문 문자(LMS).
 * - 알림톡을 카카오톡이 없는 번호로 보내면 솔라피가 문자로 대신 보내는데, 그 건은 우리 기록에 알림톡으로 남는다.
 */
export type MsgType = 'ata' | 'sms' | 'lms';
export const MSG_TYPES: MsgType[] = ['ata', 'sms', 'lms'];

/** 건당 단가 (원, 부가세 별도) */
export interface MsgPrices {
  ata: number;
  sms: number;
  lms: number;
}
/** 솔라피 기본 단가 (2026-12-31, 부가세 별도). 계약 단가가 다르면 화면에서 바꾼다 */
export const DEFAULT_MSG_PRICES: MsgPrices = { ata: 13, sms: 18, lms: 45 };

export interface MsgRow {
  kind: string;
  channel: string;
  text: string;
  status: string;
  manual: boolean;
  createdAt: Date;
  sentAt: Date | null;
}

type Counts = Record<MsgType, number>;
const zero = (): Counts => ({ ata: 0, sms: 0, lms: 0 });

export interface MsgBucket {
  key: string;
  count: Counts;
  won: number;
}
export interface MsgKindSum {
  kind: string;
  label: string;
  count: Counts;
  won: number;
  failed: number;
}

export const msgType = (r: Pick<MsgRow, 'channel' | 'text'>): MsgType =>
  r.channel === 'alimtalk'
    ? 'ata'
    : msgBytes(r.text) > MSG_SMS_BYTES
      ? 'lms'
      : 'sms';

export const kindLabel = (kind: string) =>
  (MSG_KINDS as Record<string, { label: string }>)[kind]?.label ??
  (DIRECT_KINDS as Record<string, { label: string }>)[kind]?.label ??
  kind;

/** 기록을 기간 칸 · 안내 종류별로 모은다 */
export function summarizeMessages(
  rows: MsgRow[],
  unit: UsageUnit,
  prices: MsgPrices,
  now = new Date(),
) {
  const { keys, from } = bucketRange(now, unit);
  const buckets = new Map<string, MsgBucket>(
    keys.map((k) => [k, { key: k, count: zero(), won: 0 }]),
  );
  const total: MsgBucket = { key: 'total', count: zero(), won: 0 };
  const kinds = new Map<string, MsgKindSum>();
  let failed = 0;

  for (const r of rows) {
    if (r.manual) continue;
    const at = r.sentAt ?? r.createdAt;
    if (at < from) continue;
    const k = kinds.get(r.kind) ?? {
      kind: r.kind,
      label: kindLabel(r.kind),
      count: zero(),
      won: 0,
      failed: 0,
    };
    kinds.set(r.kind, k);
    if (r.status === 'FAILED') {
      k.failed++;
      failed++;
      continue;
    }
    if (r.status !== 'SENT') continue;
    const b = buckets.get(bucketKey(at, unit));
    if (!b) continue;
    const t = msgType(r);
    const won = prices[t];
    for (const x of [b, total, k]) {
      x.count[t]++;
      x.won += won;
    }
  }

  return {
    unit,
    from: from.toISOString(),
    buckets: [...buckets.values()],
    total,
    failed,
    kinds: [...kinds.values()]
      .filter((k) => k.won > 0 || k.failed > 0)
      .sort((a, b) => b.won - a.won || b.failed - a.failed),
    prices,
  };
}
