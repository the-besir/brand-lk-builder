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

/**
 * 질문 댓글인지: 자동 답글에서 빼고 사람이 직접 답한다 (2026-12-27 결정).
 * 물음표, 묻는 말끝(~나요 · ~까요 · ~가요 · ~습니까 · ~냐 …), 의문사(언제 · 어디 · 얼마 · 몇 · 어떻게 …)로 끝나는 말이면 질문으로 본다.
 * 헷갈리면 질문 쪽으로 (자동으로 안 달 뿐, 수신함에는 그대로 남는다)
 */
export function isQuestion(text: string) {
  if (/[?？]/.test(text)) return true;
  const t = text
    .replace(/\s+/g, '')
    .replace(/[.,~!…ㅎㅋㅠㅜ^;:)\]}>♡♥❤️🙏😊😍🥰👍]+$/gu, '');
  if (
    /(나요|까요|가요|인가|ㄹ까|을까|를까|습니까|ㅂ니까|읍니까|나여|까여|가여|냐|냥|죠|쥬|지요|래요|대요|되나|하나|있나|없나|맞나)$/.test(
      t,
    )
  )
    return true;
  return (
    /(언제|어디|얼마|몇|어떻게|어떤|어떡|무슨|뭐|뭔|뭘|왜|누구|가능|되는지|하는지|있는지)/.test(
      t,
    ) && /(요|여|야|지|까|데|임|음|나|냐|함)$/.test(t)
  );
}
