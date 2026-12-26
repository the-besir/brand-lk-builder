/** 인스타 · 스레드 댓글 자동 답글 규칙 (DB 없이, 테스트하기 쉽게) */

/** 댓글이 달린 뒤 50 ~ 60분 사이 (댓글마다 다르게, 같은 댓글은 늘 같은 시각) */
export const AUTO_REPLY_MIN = 50 * 60_000;
export const AUTO_REPLY_SPAN = 10 * 60_000;
/** 이보다 오래 지난 댓글은 자동으로 달지 않는다 (서버가 멈췄다 켜져도 몰아서 달지 않게) */
export const AUTO_REPLY_LATE = 3 * 3600_000;

/** 기본 말투 (설정에서 바꾼다) */
export const DEFAULT_TONE = '믿음직하고 따뜻하게, 과장 없이';

/** 자동 답글 설정 (Setting 'sns.reply'). 기본은 꺼짐 */
export interface SnsReplySettings {
  autoReply: boolean;
  /** 자동 답글을 켠 시각 (ISO). 이보다 먼저 달린 댓글은 자동으로 달지 않는다 */
  autoReplySince: string | null;
  tone: string;
}
export const REPLY_SETTINGS0: SnsReplySettings = {
  autoReply: false,
  autoReplySince: null,
  tone: DEFAULT_TONE,
};

/** 댓글 id 로 정한 자동 답글 시각 (ms) */
export function autoReplyAt(id: string, writtenAt: Date) {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  const off = Math.round((h / 0xffffffff) * AUTO_REPLY_SPAN);
  return writtenAt.getTime() + AUTO_REPLY_MIN + off;
}

/** 자동 답글 대상인지 (시각은 따지지 않음): 켜져 있고, 켠 뒤 달린 댓글이고, 아직 너무 늦지 않았다 */
export function autoReplyEligible(
  id: string,
  writtenAt: Date,
  s: Pick<SnsReplySettings, 'autoReply' | 'autoReplySince'>,
  now: number,
) {
  if (!s.autoReply || !s.autoReplySince) return false;
  if (writtenAt.getTime() < Date.parse(s.autoReplySince)) return false;
  return now - autoReplyAt(id, writtenAt) <= AUTO_REPLY_LATE;
}

/** 지금 자동으로 달 차례인지 */
export function autoReplyDue(
  id: string,
  writtenAt: Date,
  s: Pick<SnsReplySettings, 'autoReply' | 'autoReplySince'>,
  now: number,
) {
  return (
    autoReplyEligible(id, writtenAt, s, now) &&
    autoReplyAt(id, writtenAt) <= now
  );
}
