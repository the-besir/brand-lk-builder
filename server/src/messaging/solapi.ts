import { createHmac, randomBytes } from 'node:crypto';

/**
 * 솔라피 (문자 · 카카오 알림톡). 키는 서버 환경변수에만 둔다.
 * SOLAPI_API_KEY · SOLAPI_API_SECRET · 발신번호(솔라피에 등록한 번호, SOLAPI_FROM 또는 SOLAPI_SENDER).
 * SOLAPI_PFID(카카오 채널 ID)가 있으면 그 채널 템플릿만 쓴다. SOLAPI_URL 은 시험용으로 바꿀 때만.
 */
/** 발신번호. 서버 환경변수 이름은 SOLAPI_FROM, 예전 이름 SOLAPI_SENDER 도 읽는다 */
const from = () =>
  (process.env.SOLAPI_FROM || process.env.SOLAPI_SENDER || '').trim();

const BASE = () =>
  (process.env.SOLAPI_URL || 'https://api.solapi.com').replace(/\/$/, '');

export const solapiReady = () =>
  !!(process.env.SOLAPI_API_KEY && process.env.SOLAPI_API_SECRET && from());

/** 솔라피에 등록해 카카오 검수를 통과한 알림톡 템플릿 */
export interface AlimtalkTemplate {
  templateId: string;
  pfId: string;
  name: string;
  content: string;
  /** 본문 · 버튼 주소에 쓰인 변수 이름 (보낼 때 이것만 넘긴다) */
  vars: string[];
  /** 버튼 수 (0이면 링크 버튼 없이 글만 간다) */
  buttons?: number;
}

interface SendResult {
  messageId?: string;
  groupId?: string;
  statusCode?: string;
  statusMessage?: string;
  errorCode?: string;
  errorMessage?: string;
}

function auth() {
  const date = new Date().toISOString();
  const salt = randomBytes(16).toString('hex');
  const signature = createHmac('sha256', process.env.SOLAPI_API_SECRET!)
    .update(date + salt)
    .digest('hex');
  return `HMAC-SHA256 apiKey=${process.env.SOLAPI_API_KEY}, date=${date}, salt=${salt}, signature=${signature}`;
}

const sender = () => from().replace(/[^0-9]/g, '');

async function post(message: Record<string, unknown>) {
  const res = await fetch(`${BASE()}/messages/v4/send`, {
    method: 'POST',
    headers: { authorization: auth(), 'content-type': 'application/json' },
    body: JSON.stringify({ message: { from: sender(), ...message } }),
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

/** 문자 한 통. 90바이트를 넘으면 솔라피가 LMS 로 보낸다 */
export function sendSms(to: string, text: string, subject?: string) {
  return post({ to, text, ...(subject ? { subject } : {}) });
}

/**
 * 알림톡 한 통. 변수는 템플릿의 #{이름} 그대로 키로 쓴다(버튼 주소의 변수도 같은 값으로 채워진다).
 * 알림톡이 안 가면(카카오톡 미사용 등) 솔라피가 같은 내용을 문자로 대신 보낸다.
 */
export function sendAlimtalk(
  to: string,
  t: Pick<AlimtalkTemplate, 'templateId' | 'pfId' | 'vars'>,
  variables: Record<string, string>,
) {
  return post({
    to,
    type: 'ATA',
    kakaoOptions: {
      pfId: t.pfId,
      templateId: t.templateId,
      variables: Object.fromEntries(
        t.vars.map((k) => [`#{${k}}`, variables[k] ?? '']),
      ),
      disableSms: false,
    },
  });
}

interface RawTemplate {
  templateId?: string;
  name?: string;
  channelId?: string;
  pfId?: string;
  status?: string;
  content?: string;
  buttons?: {
    linkMo?: string;
    linkPc?: string;
    linkAnd?: string;
    linkIos?: string;
  }[];
}

/** 승인된 알림톡 템플릿 전부 (솔라피 /kakao/v2/templates, 여러 쪽이면 이어서) */
export async function approvedTemplates(): Promise<AlimtalkTemplate[]> {
  const out: AlimtalkTemplate[] = [];
  let startKey: string | undefined;
  for (let page = 0; page < 10; page++) {
    const q = new URLSearchParams({ limit: '100' });
    if (startKey) q.set('startKey', startKey);
    const res = await fetch(`${BASE()}/kakao/v2/templates?${q}`, {
      headers: { authorization: auth() },
      signal: AbortSignal.timeout(15_000),
    });
    const j = (await res.json().catch(() => ({}))) as {
      templateList?: RawTemplate[];
      nextKey?: string | null;
      errorCode?: string;
      errorMessage?: string;
    };
    if (!res.ok)
      throw new Error(
        `알림톡 템플릿을 읽지 못했어요 (${res.status} ${j.errorCode ?? ''} ${j.errorMessage ?? ''})`.trim(),
      );
    for (const t of j.templateList ?? []) {
      const pfId = t.channelId ?? t.pfId;
      const only = process.env.SOLAPI_PFID?.trim();
      if (only && pfId !== only) continue;
      if (
        t.status === 'APPROVED' &&
        t.templateId &&
        t.name &&
        pfId &&
        t.content
      )
        out.push({
          templateId: t.templateId,
          pfId,
          name: t.name.trim(),
          content: t.content,
          buttons: t.buttons?.length ?? 0,
          vars: templateVars(
            [
              t.content,
              ...(t.buttons ?? []).flatMap((b) => [
                b.linkMo,
                b.linkPc,
                b.linkAnd,
                b.linkIos,
              ]),
            ]
              .filter(Boolean)
              .join('\n'),
          ),
        });
    }
    if (!j.nextKey || !j.templateList?.length) break;
    startKey = j.nextKey;
  }
  return out;
}

/** 템플릿 본문의 #{변수} 이름들 */
export const templateVars = (content: string) => [
  ...new Set([...content.matchAll(/#\{([^}]+)\}/g)].map((m) => m[1])),
];

/**
 * 템플릿 본문을 채운다. 빠진 값 · 빈 값이 있으면 그 이름들을 돌려준다(카카오는 빈 변수를 받지 않는다).
 * 변수 값에 줄바꿈이 들어가도 된다.
 */
export function fillTemplate(
  t: Pick<AlimtalkTemplate, 'content' | 'vars'>,
  vars: Record<string, string | null | undefined>,
): { text: string; missing: string[] } {
  const missing = t.vars.filter((k) => !vars[k]?.trim());
  const content = t.content;
  const text = content.replace(
    /#\{([^}]+)\}/g,
    (_, k: string) => vars[k]?.trim() ?? '',
  );
  return { text, missing };
}
