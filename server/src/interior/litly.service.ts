import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { createHash, createSign } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import { InquiryService, type ExternalInquiry } from './inquiry.service';

const HOUR = 3_600_000;
/** 시트를 읽는 간격. 오늘의집과 같게 3분 */
const EVERY_MS = 3 * 60_000;
const SCOPE = 'https://www.googleapis.com/auth/spreadsheets.readonly';
const ENV_KEY = 'GOOGLE_SERVICE_ACCOUNT_JSON';

/** 칸 이름 (문의 · 상담에 넣는 자리) */
export const LITLY_FIELDS = [
  'time',
  'phone',
  'name',
  'address',
  'area',
  'budget',
  'timing',
  'message',
] as const;
export type LitlyField = (typeof LITLY_FIELDS)[number];
/** 연결 화면 '칸 맞추기'에서 고친 것. 값은 시트 머리줄의 칸 이름, '' 는 '없음' (자동으로 찾지 않는다) */
export type LitlyMap = Partial<Record<LitlyField, string>>;

/** 연결 화면에 저장해 두는 리틀리 시트 (ExternalAccount(litly).oauth). 비밀 값은 없다 */
export interface LitlySheet {
  sheetId: string;
  /** 주소의 #gid= (시트 탭). 없으면 첫 탭 */
  gid: number | null;
  /** 붙여 넣은 주소 그대로 (화면에 다시 보여 준다) */
  url: string;
  /** 문서 · 탭 이름 (읽어 본 뒤) */
  title?: string;
  tab?: string;
  /** 마지막으로 읽은 줄 수 (머리줄 빼고) */
  rows?: number;
  /** 마지막으로 읽은 머리줄 (칸 맞추기에서 고를 거리) */
  head?: string[];
  /** 칸 맞추기에서 직접 고친 것 */
  map?: LitlyMap;
}

interface ServiceAccount {
  client_email: string;
  private_key: string;
}

/** 구글 시트 주소에서 문서 번호와 탭 번호를 꺼낸다 */
export function parseSheetUrl(
  raw: string,
): { sheetId: string; gid: number | null } | null {
  const t = raw.trim();
  const m = /\/spreadsheets\/d\/([a-zA-Z0-9_-]{20,})/.exec(t);
  const id = m?.[1] ?? (/^[a-zA-Z0-9_-]{30,}$/.test(t) ? t : null);
  if (!id) return null;
  const g = /[#&?]gid=(\d+)/.exec(t);
  return { sheetId: id, gid: g ? Number(g[1]) : null };
}

/**
 * 머리줄 이름으로 칸을 찾는 규칙. 앞 규칙이 먼저다(내용은 '내용'이 들어간 칸을 '문의'만 있는 칸보다 먼저).
 * 리틀리 문의 목록은 '번호, 이름, 분류, 이메일, 휴대폰번호, 날짜/시간, 문의제목, 상태' 라서
 * 그냥 '번호' · 'No' 칸은 연락처가 아니고, '제목'이 든 칸은 내용이 아니다(메모 줄로 남긴다)
 */
const RULES: Record<LitlyField, RegExp[]> = {
  time: [
    /(일시|날짜|제출|접수|신청일|등록일|작성일|timestamp|date)/i,
    /(시간|time)/i,
  ],
  phone: [/(연락처|휴대|핸드폰|전화|phone|mobile|tel)/i, /(폰|.+번호)/i],
  name: [/(이름|성함|성명|고객명|신청자|작성자|보낸\s*사람|^name$)/i],
  address: [/(주소|현장|지역|아파트|단지|위치|address)/i],
  area: [/(평수|평형|면적|size)/i],
  budget: [/(예산|금액|비용|budget)/i],
  timing: [/(시기|일정|희망일|공사일|입주|착공|언제)/i],
  message: [/(내용|메시지|상세|message)/i, /(문의|요청|메모|기타|comment)/i],
};
/** 이 칸 이름은 그 자리로 보지 않는다 */
const NOT: Partial<Record<LitlyField, RegExp>> = {
  phone:
    /^\s*(번호|no\.?|#|순번|일련\s*번호)\s*$|(주문|문의|신청|접수)\s*번호/i,
  message: /(제목|title|subject|분류|상태)/i,
  time: /(희망|공사|입주|착공)/,
  name: /(아파트|단지|업체|상품)/,
};

/** 머리줄에서 칸을 자동으로 찾고, 칸 맞추기에서 고친 것(map)이 있으면 그걸 쓴다 */
export function mapHeader(head: string[], map?: LitlyMap) {
  const at: Partial<Record<LitlyField, number>> = {};
  const taken = new Set<number>();
  for (const f of LITLY_FIELDS) {
    const want = map?.[f];
    if (want === undefined) continue;
    const i = want ? head.findIndex((h) => h.trim() === want) : -1;
    if (i >= 0 && !taken.has(i)) {
      at[f] = i;
      taken.add(i);
    } else if (want === '') at[f] = -1;
  }
  for (const f of LITLY_FIELDS) {
    if (at[f] !== undefined) continue;
    for (const re of RULES[f]) {
      const i = head.findIndex(
        (h, idx) =>
          !taken.has(idx) && re.test(h.trim()) && !NOT[f]?.test(h.trim()),
      );
      if (i >= 0) {
        at[f] = i;
        taken.add(i);
        break;
      }
    }
  }
  for (const f of LITLY_FIELDS) if (at[f] === -1) delete at[f];
  return at;
}

/** '2026-12-30 14:22' · '2026. 12. 30 오후 2:22:11' · '26.12.30 11:26' · '2026년 12월 30일' → '2026-12-30' */
export function sheetDay(v: string | undefined): string | null {
  const m =
    /(?:^|\D)(\d{4}|\d{2})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})/.exec(
      v ?? '',
    );
  if (!m) return null;
  const y = m[1].length === 2 ? `20${m[1]}` : m[1];
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || !y.startsWith('20')) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
/** '32평' · '32' · '84㎡' → 평 */
export function sheetArea(v: string | undefined): number | null {
  const m = /(\d+(?:\.\d+)?)/.exec(v ?? '');
  if (!m) return null;
  let n = Number(m[1]);
  if (/㎡|m2|제곱/.test(v!)) n = n / 3.3058;
  return n >= 1 && n <= 2000 ? Math.round(n) : null;
}
/** '5000만원' · '1억 2천' · '3,000' · '50000000' → 만원 */
export function sheetBudget(v: string | undefined): number | null {
  const t = (v ?? '').replace(/,/g, '').replace(/\s/g, '');
  if (!t) return null;
  const eok = /(\d+(?:\.\d+)?)억/.exec(t);
  const cheon = /(\d+(?:\.\d+)?)천/.exec(t);
  const man = /(\d+(?:\.\d+)?)만/.exec(t);
  let n = 0;
  if (eok) n += Number(eok[1]) * 10_000;
  if (cheon) n += Number(cheon[1]) * 1_000;
  if (man && !cheon) n += Number(man[1]);
  if (!eok && !cheon && !man) {
    const d = /(\d+(?:\.\d+)?)/.exec(t);
    if (!d) return null;
    const x = Number(d[1]);
    n = x >= 1_000_000 ? x / 10_000 : x;
  }
  n = Math.round(n);
  return n >= 1 && n <= 1_000_000 ? n : null;
}

/**
 * 칸이 따로 없는 문의(리틀리 문의 블록은 휴대폰번호 · 보낸 사람 · 제목 · 내용뿐)에서
 * 글 속의 '32평' · '예산 5000만원' · '1억 2천' 을 찾아 평수 · 예산을 채운다. 못 찾으면 null (글은 메모에 그대로 남는다)
 */
export function fromText(text: string | null) {
  const t = text ?? '';
  const area = /(\d{1,3}(?:\.\d)?)\s*평/.exec(t);
  const money =
    /(\d[\d,.]*\s*억(?:\s*\d[\d,.]*\s*천)?(?:\s*만)?|\d[\d,.]*\s*천\s*만?|\d[\d,.]*\s*만)\s*원?/.exec(
      t,
    );
  return {
    areaPyeong: area ? sheetArea(`${area[1]}평`) : null,
    budgetMan: money ? sheetBudget(money[1]) : null,
  };
}

/** 같은 줄이면 늘 같은 번호. 칸 맞추기를 바꿔도 달라지지 않게 칸 맞춤과 상관없이, 바뀔 수 있는 칸(상태 · 처리 · 답변)과 이름 없는 칸(직원이 옆에 적은 것)은 빼고 */
const VOLATILE = /(상태|처리|답변|확인|읽음|status)/i;
export function rowRef(head: string[], row: string[]) {
  const cells = row
    .map((c, i) => [(head[i] ?? '').trim(), (c ?? '').trim()] as const)
    .filter(([h, v]) => h && v && !VOLATILE.test(h))
    .map(([, v]) => v);
  return createHash('sha256')
    .update(cells.join('\u241f'))
    .digest('hex')
    .slice(0, 24);
}
/** 2026-12-30 처음 만든 번호 (제출 시각 · 연락처 · 이름 · 내용). 이미 넣은 줄을 다시 넣지 않게 함께 본다 */
export function legacyRef(head: string[], row: string[]) {
  const at = mapHeader(head);
  const cell = (f: LitlyField) => {
    const i = at[f];
    return (i == null ? '' : (row[i] ?? '').trim()) || null;
  };
  const key = [
    cell('time'),
    cell('phone'),
    cell('name'),
    cell('message'),
  ].filter(Boolean);
  const basis = key.length >= 2 ? key : row.map((c) => (c ?? '').trim());
  return createHash('sha256')
    .update(basis.join('\u241f'))
    .digest('hex')
    .slice(0, 24);
}

/** 시트 한 줄 → 바깥 문의 */
export function rowToInquiry(
  head: string[],
  row: string[],
  map?: LitlyMap,
): ExternalInquiry | null {
  if (!row.some((c) => (c ?? '').trim())) return null;
  const at = mapHeader(head, map);
  const cell = (f: LitlyField) => {
    const i = at[f];
    const v = i == null ? '' : (row[i] ?? '').trim();
    return v || null;
  };
  const used = new Set(Object.values(at));
  const extra = head
    .map((h, i) => [h.trim(), (row[i] ?? '').trim()] as const)
    .filter(([h, v], i) => v && !used.has(i) && h)
    .map(([h, v]) => `${h.slice(0, 40)}: ${v.slice(0, 300)}`);
  const time = cell('time');
  const message = cell('message')?.slice(0, 2000) ?? null;
  const guess = fromText(message);
  return {
    ref: rowRef(head, row),
    day: sheetDay(time ?? undefined),
    name: cell('name')?.slice(0, 30) ?? null,
    phone: cell('phone')?.slice(0, 20) ?? null,
    address: cell('address')?.slice(0, 200) ?? null,
    areaPyeong: sheetArea(cell('area') ?? undefined) ?? guess.areaPyeong,
    budgetMan: sheetBudget(cell('budget') ?? undefined) ?? guess.budgetMan,
    timing: cell('timing')?.slice(0, 60) ?? null,
    lines: [`리틀리 문의${time ? ` (${time.slice(0, 40)})` : ''}`, ...extra],
    message,
    noPhone: '연락처를 시트에서 읽지 못했어요. 리틀리에서 확인해 주세요',
  };
}

class SheetError extends Error {
  constructor(
    readonly status: 'not_set' | 'no_access' | 'login_failed',
    message: string,
  ) {
    super(message);
  }
}

/**
 * 리틀리 문의 (연결 화면 리틀리).
 * 리틀리는 웹훅이 없고, 프로 플랜의 구글 시트 연동으로 문의를 시트에 적어 준다. 서버가 그 시트를 3분마다 읽어
 * 새 줄을 문의 · 상담(source 리틀리)으로 넣는다(InquiryService.fromLitly, 같은 줄은 한 번만, 30일 넘은 줄은 넣지 않음).
 * 시트는 구글 서비스 계정(서버 환경변수 GOOGLE_SERVICE_ACCOUNT_JSON)으로 읽는다. 시트를 그 계정 이메일에 보기 권한으로 공유해야 한다.
 * 구글 시트에는 비밀번호가 없어서 비밀번호 칸은 두지 않는다. 막히면 '권한 필요'로 보여 주고 공유할 이메일을 안내한다.
 */
@Injectable()
export class LitlyService {
  private readonly logger = new Logger(LitlyService.name);
  private token: { value: string; until: number } | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly inquiry: InquiryService,
  ) {}

  /** 서비스 계정 (환경변수: JSON 그대로 또는 base64) */
  private account(): ServiceAccount | null {
    const raw = process.env[ENV_KEY]?.trim();
    if (!raw) return null;
    try {
      const text = raw.startsWith('{')
        ? raw
        : Buffer.from(raw, 'base64').toString('utf8');
      const j = JSON.parse(text) as Partial<ServiceAccount>;
      if (!j.client_email || !j.private_key) return null;
      return {
        client_email: j.client_email,
        private_key: j.private_key.replace(/\\n/g, '\n'),
      };
    } catch {
      return null;
    }
  }

  /** 시트를 공유해 달라고 안내할 이메일. 비밀 값이 아니다 */
  serviceEmail() {
    return this.account()?.client_email ?? null;
  }

  private async accessToken(): Promise<string> {
    if (this.token && this.token.until > Date.now() + 60_000)
      return this.token.value;
    const sa = this.account();
    if (!sa)
      throw new SheetError(
        'not_set',
        `서버 환경변수 ${ENV_KEY} 가 없거나 형식이 맞지 않아요`,
      );
    const now = Math.floor(Date.now() / 1000);
    const b64 = (o: object) =>
      Buffer.from(JSON.stringify(o)).toString('base64url');
    const body = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({
      iss: sa.client_email,
      scope: SCOPE,
      aud: 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600,
    })}`;
    let sig: string;
    try {
      sig = createSign('RSA-SHA256')
        .update(body)
        .sign(sa.private_key, 'base64url');
    } catch {
      throw new SheetError(
        'not_set',
        `${ENV_KEY} 의 private_key 를 읽지 못했어요`,
      );
    }
    const r = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: `${body}.${sig}`,
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const j = (await r.json().catch(() => ({}))) as {
      access_token?: string;
      expires_in?: number;
      error_description?: string;
    };
    if (!r.ok || !j.access_token)
      throw new SheetError(
        'not_set',
        `구글 서비스 계정으로 로그인하지 못했어요 (${j.error_description ?? r.status})`,
      );
    this.token = {
      value: j.access_token,
      until: Date.now() + (j.expires_in ?? 3600) * 1000,
    };
    return j.access_token;
  }

  private async get<T>(path: string): Promise<T> {
    const token = await this.accessToken();
    const r = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${path}`,
      {
        headers: { authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(20_000),
      },
    );
    if (r.status === 403 || r.status === 404) {
      const email = this.serviceEmail();
      throw new SheetError(
        'no_access',
        r.status === 404
          ? `시트를 찾지 못했어요. 주소가 맞는지, ${email} 에 공유했는지 확인해 주세요`
          : `시트를 읽을 권한이 없어요. 시트 공유에서 ${email} 를 뷰어로 추가해 주세요`,
      );
    }
    if (!r.ok) throw new Error(`구글 시트 응답 ${r.status}`);
    return (await r.json()) as T;
  }

  /** 시트를 읽어 머리줄 · 줄을 돌려준다 */
  private async read(cfg: LitlySheet) {
    const meta = await this.get<{
      properties?: { title?: string };
      sheets?: { properties?: { sheetId?: number; title?: string } }[];
    }>(
      `${cfg.sheetId}?fields=properties.title,sheets.properties(sheetId,title)`,
    );
    const tabs = (meta.sheets ?? []).map((s) => s.properties ?? {});
    const tab =
      (cfg.gid != null ? tabs.find((t) => t.sheetId === cfg.gid) : null) ??
      tabs[0];
    if (!tab?.title) throw new SheetError('no_access', '시트에 탭이 없어요');
    const range = encodeURIComponent(`'${tab.title.replace(/'/g, "''")}'`);
    const v = await this.get<{ values?: string[][] }>(
      `${cfg.sheetId}/values/${range}`,
    );
    const values = v.values ?? [];
    const headAt = values.findIndex(
      (r) => r.filter((c) => (c ?? '').trim()).length >= 2,
    );
    const head = headAt >= 0 ? values[headAt].map((c) => String(c ?? '')) : [];
    const rows =
      headAt >= 0
        ? values.slice(headAt + 1).map((r) => r.map((c) => String(c ?? '')))
        : [];
    return {
      title: meta.properties?.title ?? null,
      tab: tab.title,
      head,
      rows,
    };
  }

  private async row() {
    return this.prisma.externalAccount.findUnique({
      where: { kind_scope: { kind: 'litly', scope: 'company' } },
    });
  }
  private cfgOf(r: { oauth: Prisma.JsonValue } | null): LitlySheet | null {
    const o = r?.oauth as Partial<LitlySheet> | null;
    return o && typeof o.sheetId === 'string' ? (o as LitlySheet) : null;
  }

  /** 읽고 새 줄을 문의로 넣은 뒤 상태를 남긴다. added 는 새로 만든 문의, merged 는 기존 문의에 붙인 것 */
  private async run(cfg: LitlySheet) {
    try {
      const s = await this.read(cfg);
      const head = s.head.map((h) => h.trim().slice(0, 60)).slice(0, 60);
      // 칸 맞추기에서 고를 수 있게 머리줄은 칸을 못 찾아도 남긴다
      cfg = {
        ...cfg,
        title: s.title ?? undefined,
        tab: s.tab,
        rows: s.rows.length,
        head,
      };
      await this.prisma.externalAccount.update({
        where: { kind_scope: { kind: 'litly', scope: 'company' } },
        data: { oauth: cfg as unknown as Prisma.InputJsonValue },
      });
      const at = mapHeader(s.head, cfg.map);
      if (at.phone == null && at.name == null)
        throw new SheetError(
          'login_failed',
          `머리줄에서 이름 · 연락처 칸을 찾지 못했어요. '칸 맞추기'에서 골라 주세요 (첫 줄: ${s.head.slice(0, 6).join(', ') || '비어 있음'})`,
        );
      const oldest = new Date(Date.now() + 9 * HOUR - 30 * 24 * HOUR)
        .toISOString()
        .slice(0, 10);
      const items = s.rows
        .map((r) => {
          const x = rowToInquiry(s.head, r, cfg.map);
          return x && { x, old: legacyRef(s.head, r) };
        })
        .filter(
          (v): v is { x: ExternalInquiry; old: string } =>
            !!v && (!v.x.day || v.x.day >= oldest),
        );
      const seen = new Set(
        (
          await this.prisma.leadEvent.findMany({
            where: {
              kind: 'litly',
              from: { in: items.flatMap((v) => [v.x.ref, v.old]) },
            },
            select: { from: true },
          })
        ).map((e) => e.from),
      );
      const fresh = items
        .filter((v) => !seen.has(v.x.ref) && !seen.has(v.old))
        .map((v) => v.x);
      const { added, merged } = fresh.length
        ? await this.inquiry.fromLitly(fresh)
        : { added: 0, merged: 0 };
      const made = added - merged;
      const note = [
        made && `새 문의 ${made}건을 넣었어요`,
        merged && `기존 문의에 ${merged}건을 붙였어요`,
      ]
        .filter(Boolean)
        .join(' · ');
      await this.prisma.externalAccount.update({
        where: { kind_scope: { kind: 'litly', scope: 'company' } },
        data: {
          status: 'connected',
          message: note || null,
          username: (s.title ?? '').slice(0, 60) || null,
          checkedAt: new Date(),
        },
      });
      return { added: made, merged };
    } catch (e) {
      const err = e as Error;
      const status = e instanceof SheetError ? e.status : undefined;
      await this.prisma.externalAccount.update({
        where: { kind_scope: { kind: 'litly', scope: 'company' } },
        data: {
          ...(status && { status }),
          message: err.message.slice(0, 300),
          checkedAt: new Date(),
        },
      });
      if (!status) this.logger.warn(`리틀리 시트 읽기 오류: ${err.message}`);
      return { added: 0, merged: 0, error: err.message };
    }
  }

  /** 연결 화면에서 시트 주소를 넣으면: 저장하고 바로 한 번 읽어 본다 */
  async connect(u: AuthUser, url: string) {
    const p = parseSheetUrl(url);
    if (!p)
      throw new BadRequestException(
        '구글 시트 주소를 넣어 주세요. (https://docs.google.com/spreadsheets/d/… 형태)',
      );
    // 같은 시트를 다시 넣으면 칸 맞추기는 그대로 둔다
    const was = this.cfgOf(await this.row());
    const cfg: LitlySheet = {
      ...p,
      url: url.trim().slice(0, 500),
      ...(was?.sheetId === p.sheetId && was.map && { map: was.map }),
    };
    const data = {
      oauth: cfg as unknown as Prisma.InputJsonValue,
      status: 'checking',
      message: null,
      username: null,
      checkedAt: new Date(),
    };
    await this.prisma.externalAccount.upsert({
      where: { kind_scope: { kind: 'litly', scope: 'company' } },
      create: { kind: 'litly', scope: 'company', ...data },
      update: data,
    });
    await this.audit.log({
      actor: u,
      action: 'conn.litly.sheet',
      target: 'ExternalAccount',
      targetId: 'litly',
      diff: { sheetId: cfg.sheetId, gid: cfg.gid },
    });
    return this.run(cfg);
  }

  /** 시트 연결을 끊는다. 이미 들어온 문의는 그대로 */
  async disconnect(u: AuthUser) {
    await this.prisma.externalAccount.updateMany({
      where: { kind: 'litly', scope: 'company' },
      data: {
        oauth: Prisma.DbNull,
        status: 'not_set',
        message: null,
        username: null,
        checkedAt: null,
      },
    });
    await this.audit.log({
      actor: u,
      action: 'conn.litly.disconnect',
      target: 'ExternalAccount',
      targetId: 'litly',
    });
  }

  /** 지금 가져오기 */
  async now() {
    const cfg = this.cfgOf(await this.row());
    if (!cfg)
      throw new BadRequestException('먼저 리틀리 시트 주소를 넣어 주세요.');
    return this.run(cfg);
  }

  /**
   * 루틴 시계(1분마다)가 부른다. 3분마다, 시간대 없이 (문의 폼처럼 밤에도 받는다).
   * 서버가 여럿이어도 한 곳만 읽도록 checkedAt 을 조건부로 먼저 바꾼 곳이 읽는다
   */
  async tick(now = new Date()) {
    if (!this.account()) return null;
    const r = await this.row();
    const cfg = this.cfgOf(r);
    if (!r || !cfg) return null;
    const before = new Date(now.getTime() - EVERY_MS + 5_000);
    const won = await this.prisma.externalAccount.updateMany({
      where: {
        id: r.id,
        OR: [{ checkedAt: null }, { checkedAt: { lt: before } }],
      },
      data: { checkedAt: now },
    });
    if (!won.count) return null;
    return this.run(cfg);
  }

  /**
   * 칸 맞추기: 자리마다 시트 칸 이름(없음은 '')을 고른다. 고르지 않은 자리(키 없음)는 자동으로 찾는다.
   * 이미 넣은 문의는 그대로 두고, 저장한 뒤 바로 한 번 읽어 새 줄부터 이 맞춤으로 넣는다
   */
  async setMap(u: AuthUser, raw: Record<string, unknown>) {
    const cfg = this.cfgOf(await this.row());
    if (!cfg)
      throw new BadRequestException('먼저 리틀리 시트 주소를 넣어 주세요.');
    const head = cfg.head ?? [];
    const map: LitlyMap = {};
    for (const f of LITLY_FIELDS) {
      const v = raw[f];
      if (v === undefined || v === null) continue;
      if (typeof v !== 'string' || (v && !head.includes(v)))
        throw new BadRequestException(
          '시트에 없는 칸이에요. 새로 읽은 뒤 다시 골라 주세요.',
        );
      map[f] = v;
    }
    const picked = Object.values(map).filter(Boolean);
    if (new Set(picked).size !== picked.length)
      throw new BadRequestException('한 칸을 두 자리에 고를 수 없어요.');
    const next = { ...cfg, map };
    await this.prisma.externalAccount.update({
      where: { kind_scope: { kind: 'litly', scope: 'company' } },
      data: { oauth: next },
    });
    await this.audit.log({
      actor: u,
      action: 'conn.litly.map',
      target: 'ExternalAccount',
      targetId: 'litly',
      diff: map,
    });
    return this.run(next);
  }

  /** 연결 화면에 보일 것 */
  async status() {
    const r = await this.row();
    const cfg = this.cfgOf(r);
    const head = cfg?.head ?? [];
    const name = (at: Partial<Record<LitlyField, number>>, f: LitlyField) =>
      at[f] != null ? (head[at[f]] ?? null) : null;
    const auto = mapHeader(head);
    const now = mapHeader(head, cfg?.map);
    return {
      head,
      /** 자리마다 자동으로 찾은 칸 · 지금 쓰는 칸 · 직접 고쳤는지 */
      fields: LITLY_FIELDS.map((f) => ({
        key: f,
        auto: name(auto, f),
        now: name(now, f),
        fixed: cfg?.map?.[f] !== undefined,
      })),
      keyReady: !!this.account(),
      envKey: ENV_KEY,
      serviceEmail: this.serviceEmail(),
      url: cfg?.url ?? null,
      title: cfg?.title ?? null,
      tab: cfg?.tab ?? null,
      rows: cfg?.rows ?? null,
    };
  }
}
