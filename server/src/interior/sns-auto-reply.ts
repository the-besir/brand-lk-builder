/** 인스타 · 스레드 댓글 자동 답글 규칙 (DB 없이, 테스트하기 쉽게) */

/**
 * 자동 답글 시각 (2026-12-30, 더비서 라이트 · 안성깍두기와 같게): 댓글을 1시간마다 가져오고,
 * 가져온 뒤 10분이 지나면 10분마다 확인할 때 단다 → 댓글이 달리고 대략 1시간 ~ 1시간 20분 뒤.
 * 화면(인스타 · 스레드 › 댓글)도 이 값을 그대로 보여 준다
 */
export const AUTO_REPLY_TIMING = {
  /** 가져오기 간격 (분) */
  collectMin: 60,
  /** 가져온 뒤 이만큼 지나야 자동 답글 (분) */
  replyAfterMin: 10,
  /** 자동 답글 확인 간격 (분) */
  checkEveryMin: 10,
  /** 가져오고 이보다 오래 지나면 자동으로 달지 않는다 (시간) */
  commentLateHours: 3,
} as const;
export const AUTO_REPLY_DELAY = AUTO_REPLY_TIMING.replyAfterMin * 60_000;
/** 이보다 오래 지난 댓글은 자동으로 달지 않는다 (서버가 멈췄다 켜져도 몰아서 달지 않게) */
export const AUTO_REPLY_LATE = AUTO_REPLY_TIMING.commentLateHours * 3600_000;
const CHECK_MS = AUTO_REPLY_TIMING.checkEveryMin * 60_000;

/** 기본 말투 (설정에서 바꾼다) */
export const DEFAULT_TONE = '믿음직하고 따뜻하게, 과장 없이';

/** 댓글 대상: 질문 뺀 모든 댓글 · 좋은 댓글만 */
export type CommentTarget = 'all' | 'pos';
export const commentTargetOf = (v: unknown): CommentTarget =>
  v === 'pos' ? 'pos' : 'all';

/** 자동 답글 설정 (Setting 'sns.reply'). 기본은 꺼짐 */
export interface SnsReplySettings {
  /** 인스타 · 스레드 중 하나라도 켜졌는지 (예전 전체 스위치, channels 에서 채운다) */
  autoReply: boolean;
  /** 예전 전체 스위치를 켠 시각 (channels 가 없을 때 옮기는 데만 쓴다) */
  autoReplySince: string | null;
  /** 채널마다 켠 시각 (ISO). 없는 채널은 꺼짐 (2026-12-30 채널마다) */
  channels?: Partial<Record<'ig' | 'th' | 'nv', string>>;
  /** 댓글 대상 */
  commentTarget?: CommentTarget;
  tone: string;
}
export const REPLY_SETTINGS0: SnsReplySettings = {
  autoReply: false,
  autoReplySince: null,
  tone: DEFAULT_TONE,
};

/** 저장된 값 → 빠진 칸 채우기 (예전 전체 스위치가 켜져 있었으면 인스타 · 스레드 둘 다 그 시각부터) */
export function replySettingsOf(
  v: Partial<SnsReplySettings> | null | undefined,
): SnsReplySettings {
  const o = { ...REPLY_SETTINGS0, ...(v ?? {}) };
  const since = o.autoReplySince ?? new Date(0).toISOString();
  const channels = o.channels ?? (o.autoReply ? { ig: since, th: since } : {});
  return {
    ...o,
    channels,
    autoReply: Object.keys(channels).length > 0,
    commentTarget: commentTargetOf(o.commentTarget),
  };
}

/** 가져온 시각 → 자동 답글 예정 시각 (ms): 가져오고 10분 뒤 이후 첫 10분 칸 */
export function autoReplyAt(collectedAt: Date) {
  const t = collectedAt.getTime() + AUTO_REPLY_DELAY;
  return Math.ceil(t / CHECK_MS) * CHECK_MS;
}

/** 좋은 댓글인지 (표현 사전): 칭찬 · 감사 말이 있고 불만 말이 더 많지 않은 것 */
const POS_WORDS = [
  '예쁘',
  '이쁘',
  '멋지',
  '멋있',
  '깔끔',
  '최고',
  '추천',
  '만족',
  '감사',
  '고맙',
  '좋아',
  '좋았',
  '좋네',
  '좋다',
  '굿',
  '대박',
  '감동',
  '훌륭',
  '세련',
  '고급',
  '마음에 들',
  '맘에 들',
  '부럽',
  '👍',
  '❤',
  '😍',
  '🥰',
];
const NEG_WORDS = [
  '별로',
  '실망',
  '최악',
  '불친절',
  '하자',
  '누수',
  '부실',
  '엉망',
  '아쉽',
  '아쉬웠',
  '불편',
  '비싸',
  '늦게',
  '연락이 안',
  '연락 안',
];
export function isPositive(text: string) {
  const t = text.replace(/\s+/g, ' ');
  const pos = POS_WORDS.filter((w) => t.includes(w)).length;
  const neg = NEG_WORDS.filter((w) => t.includes(w)).length;
  return pos > 0 && neg < pos;
}

/** 자동 답글 대상인지 (시각은 따지지 않음): 그 채널을 켰고, 켠 뒤 달렸고, 질문이 아니고, 대상에 들고, 가져오고 너무 늦지 않았다 */
export function autoReplyEligible(
  c: { channel: string; body: string; writtenAt: Date; createdAt: Date },
  s: Pick<SnsReplySettings, 'channels' | 'commentTarget'>,
  now: number,
) {
  const since = s.channels?.[c.channel as 'ig' | 'th' | 'nv'];
  if (!since) return false;
  if (c.channel === 'nv') {
    // 네이버 리뷰는 작성 날짜만 있다: 켠 날(한국 날짜) 이후 작성 + 켠 뒤 가져온 것
    const day = Date.parse(
      `${new Date(Date.parse(since) + 9 * 3_600_000).toISOString().slice(0, 10)}T00:00:00+09:00`,
    );
    if (
      c.writtenAt.getTime() < day ||
      c.createdAt.getTime() < Date.parse(since)
    )
      return false;
  } else if (c.writtenAt.getTime() < Date.parse(since)) return false;
  if (isQuestion(c.body)) return false;
  if (commentTargetOf(s.commentTarget) === 'pos' && !isPositive(c.body))
    return false;
  return now - c.createdAt.getTime() - AUTO_REPLY_DELAY <= AUTO_REPLY_LATE;
}

/** 지금 자동으로 달 차례인지: 대상이고 가져오고 10분이 지났다 */
export function autoReplyDue(
  c: { channel: string; body: string; writtenAt: Date; createdAt: Date },
  s: Pick<SnsReplySettings, 'channels' | 'commentTarget'>,
  now: number,
) {
  return (
    autoReplyEligible(c, s, now) &&
    now - c.createdAt.getTime() >= AUTO_REPLY_DELAY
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
