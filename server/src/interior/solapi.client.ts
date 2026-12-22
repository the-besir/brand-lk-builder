import { createHmac, randomBytes } from 'node:crypto';

/**
 * 솔라피 문자(SMS · LMS) 보내기. 키는 서버 환경변수에만 둔다.
 * SOLAPI_API_KEY · SOLAPI_API_SECRET · SOLAPI_SENDER(솔라피에 등록한 발신번호).
 * SOLAPI_URL 은 시험용으로 바꿀 때만. 90바이트를 넘으면 솔라피가 LMS 로 보낸다.
 */
const BASE = () =>
  (process.env.SOLAPI_URL || 'https://api.solapi.com').replace(/\/$/, '');

export const solapiReady = () =>
  !!(
    process.env.SOLAPI_API_KEY &&
    process.env.SOLAPI_API_SECRET &&
    process.env.SOLAPI_SENDER
  );

interface SendResult {
  messageId?: string;
  groupId?: string;
  statusCode?: string;
  statusMessage?: string;
  errorCode?: string;
  errorMessage?: string;
}

/** 한 통 보낸다. 솔라피가 받지 않으면 이유를 담아 던진다 */
export async function sendSms(to: string, text: string, subject?: string) {
  const key = process.env.SOLAPI_API_KEY!;
  const secret = process.env.SOLAPI_API_SECRET!;
  const date = new Date().toISOString();
  const salt = randomBytes(16).toString('hex');
  const signature = createHmac('sha256', secret)
    .update(date + salt)
    .digest('hex');
  const from = process.env.SOLAPI_SENDER!.replace(/[^0-9]/g, '');
  const res = await fetch(`${BASE()}/messages/v4/send`, {
    method: 'POST',
    headers: {
      authorization: `HMAC-SHA256 apiKey=${key}, date=${date}, salt=${salt}, signature=${signature}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      message: { to, from, text, ...(subject ? { subject } : {}) },
    }),
    signal: AbortSignal.timeout(20_000),
  });
  const j = (await res.json().catch((): SendResult => ({}))) as SendResult;
  if (!res.ok)
    throw new Error(
      `솔라피가 받지 않았어요 (${res.status} ${j.errorCode ?? ''} ${j.errorMessage ?? ''})`.trim(),
    );
  // statusCode 2000 = 접수. 3xxx · 4xxx 는 접수 실패
  if (j.statusCode && !j.statusCode.startsWith('2'))
    throw new Error(
      `솔라피 접수 실패 (${j.statusCode} ${j.statusMessage ?? ''})`.trim(),
    );
  return { id: j.messageId ?? j.groupId ?? null };
}
