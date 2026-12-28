import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { createHash } from 'crypto';
import {
  DESIGN_MAX_SHOTS,
  DESIGN_PATTERNS,
  DESIGN_RENDER_STYLES,
  DESIGN_ROOM_KINDS,
  cleanDesign,
  type DesignRenderStyle,
} from '@the-besir/shared';
import { AiService } from '../ai/ai.service';
import { cliOn } from '../ai/claude-cli';

/** 구독 토큰(우선) 또는 API 키 */
const claudeReady = () =>
  cliOn() ||
  !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import { FilesService } from '../files/files.service';
import { JobsService } from '../jobs/jobs.service';
import { PrismaService } from '../prisma/prisma.service';
import { PLAN_INSTRUCTIONS, PLAN_SCHEMA, planToDesign } from './design-plan';

const KST = 9 * 3_600_000;
/** 이보다 오래 '하는 중'이면 서버가 다시 켜지며 끊긴 것으로 본다 */
const STALE_MS = 6 * 60_000;
const IMG_MAX = 5 * 1024 * 1024;
/** 네이버 부동산 평면도 그림 주소만 받는다 (서버가 남의 주소를 대신 열지 않게) */
const PLAN_HOST = /^https:\/\/[a-z0-9-]+\.pstatic\.net\//i;
const LAND_KIND = 'naver.land-plan';
const DAY_MS = 86_400_000;
/** 네이버 부동산 결과 기억: 단지 번호 → 평형 · 평면도는 30일, 검색어 → 단지 목록은 7일 */
const LAND_KEEP = { c: 30 * DAY_MS, q: 7 * DAY_MS } as const;
/** 같은 평면도 그림을 Claude 가 읽은 결과는 90일 기억한다 (같은 평형을 다시 고르면 바로 시안) */
const PLAN_KEEP = 90 * DAY_MS;

/** 검색어를 기억 열쇠로: 띄어쓰기 · 대소문자 무시 */
export const landKey = (d: {
  query?: string | null;
  complexNo?: string | null;
}) =>
  d.complexNo
    ? `land.cache.c.${d.complexNo}`
    : `land.cache.q.${(d.query ?? '').replace(/\s+/g, '').toLowerCase().slice(0, 60)}`;
const planKey = (url: string) =>
  `plan.read.${createHash('sha256').update(url).digest('hex').slice(0, 40)}`;

type LandView = {
  status: string;
  error: string | null;
  complexes: unknown[];
  complex: unknown;
  pyeongs: (LandPyeong & { remembered?: boolean })[];
  /** 기억해 둔 결과를 바로 준 것 */
  remembered?: boolean;
};

type Mime = 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif';
function sniff(b: Buffer): Mime | null {
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
  if (b[0] === 0x89 && b[1] === 0x50) return 'image/png';
  if (b.subarray(0, 4).toString() === 'RIFF') return 'image/webp';
  if (b.subarray(0, 3).toString() === 'GIF') return 'image/gif';
  return null;
}
const dayStart = () => {
  const d = new Date(Date.now() + KST);
  d.setUTCHours(0, 0, 0, 0);
  return new Date(d.getTime() - KST);
};
const limit = (name: string, dflt: number) => {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n >= 0 ? n : dflt;
};

export interface LandPyeong {
  name: string;
  supplyM2: number | null;
  exclusiveM2: number | null;
  exclusivePyeong: number | null;
  planUrl: string | null;
}

/**
 * 3D 스튜디오 AI 일
 * - render: 3D 캡처 한 장 → 그림 모델(Gemini 또는 OpenAI, 서버 환경변수 키)이 실사처럼 다시 그린다 → 캡처 칸에 'AI' 로
 * - plan: 평면도 그림(네이버 부동산 평형 또는 올린 사진) → Claude 가 방 배치 JSON 으로 읽음 → 새 시안
 * - land: 네이버 부동산 단지 검색 · 평형별 평면도는 맥미니 수집기(naver.land-plan)에 맡긴다
 * 오래 걸려서 DesignTask 를 남기고 서버 안에서 이어서 처리한다. 화면은 tasks 를 몇 초마다 본다.
 */
@Injectable()
export class DesignAiService {
  private readonly logger = new Logger(DesignAiService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly ai: AiService,
    private readonly files: FilesService,
    private readonly jobs: JobsService,
    private readonly audit: AuditService,
  ) {}

  // ───────────────────────── 상태

  /** 화면용: 그림 모델 · Claude 키가 있는지, 오늘 남은 횟수 */
  async status() {
    const [renders, seen] = await Promise.all([
      this.todayCount('render'),
      this.prisma.setting.findUnique({ where: { key: 'agent.lastSeen' } }),
    ]);
    const last = typeof seen?.value === 'string' ? Date.parse(seen.value) : 0;
    return {
      render: {
        provider: this.provider()?.kind ?? null,
        left: Math.max(0, limit('RENDER_DAILY', 30) - renders),
      },
      plan: { ready: claudeReady() },
      collectorOnline: Date.now() - last < 15 * 60_000,
      styles: Object.entries(DESIGN_RENDER_STYLES).map(([k, v]) => ({
        key: k,
        label: v.label,
      })),
    };
  }

  private todayCount(kind: string) {
    return this.prisma.designTask.count({
      where: { kind, createdAt: { gte: dayStart() } },
    });
  }

  async tasks(q: { leadId?: string; designId?: string }) {
    if (!q.leadId && !q.designId)
      throw new BadRequestException('leadId 나 designId 가 필요해요.');
    const ts = await this.prisma.designTask.findMany({
      where: q.designId ? { designId: q.designId } : { leadId: q.leadId },
      orderBy: { createdAt: 'desc' },
      take: 20,
    });
    return ts.map((t) => {
      const stale =
        t.status === 'running' && Date.now() - t.createdAt.getTime() > STALE_MS;
      return {
        id: t.id,
        kind: t.kind,
        status: stale ? 'failed' : t.status,
        error: stale ? '시간이 너무 걸려 멈췄어요. 다시 해 주세요.' : t.error,
        designId: t.designId,
        shotId: t.shotId,
        input: t.input,
        createdAt: t.createdAt.toISOString(),
        finishedAt: t.finishedAt?.toISOString() ?? null,
      };
    });
  }

  private async finish(
    id: string,
    patch: {
      status: 'done' | 'failed';
      error?: string;
      designId?: string;
      shotId?: string;
    },
  ) {
    await this.prisma.designTask
      .update({
        where: { id },
        data: {
          ...patch,
          error: patch.error?.slice(0, 300),
          finishedAt: new Date(),
        },
      })
      .catch((e: Error) =>
        this.logger.warn(`작업 기록 실패 ${id}: ${e.message}`),
      );
  }

  // ───────────────────────── AI 렌더링

  private provider():
    { kind: 'gemini'; key: string } | { kind: 'openai'; key: string } | null {
    const want = process.env.RENDER_PROVIDER;
    const g = process.env.GEMINI_API_KEY;
    const o = process.env.OPENAI_API_KEY;
    if (want === 'openai' && o) return { kind: 'openai', key: o };
    if (want === 'gemini' && g) return { kind: 'gemini', key: g };
    if (g) return { kind: 'gemini', key: g };
    if (o) return { kind: 'openai', key: o };
    return null;
  }

  async render(
    u: AuthUser,
    designId: string,
    d: { shotId: string; style: DesignRenderStyle; note?: string },
  ) {
    const p = this.provider();
    if (!p)
      throw new ServiceUnavailableException(
        'AI 렌더링 키가 없어요. 서버 환경변수 GEMINI_API_KEY 또는 OPENAI_API_KEY 를 넣어 주세요.',
      );
    const design = await this.prisma.design.findUnique({
      where: { id: designId },
      include: {
        _count: { select: { shots: { where: { kind: { not: 'pano' } } } } },
      },
    });
    if (!design) throw new NotFoundException('3D 시안을 찾지 못했어요.');
    if (design._count.shots >= DESIGN_MAX_SHOTS)
      throw new BadRequestException(
        `캡처는 ${DESIGN_MAX_SHOTS}장까지예요. 안 쓰는 캡처를 지운 뒤 렌더링해 주세요.`,
      );
    const shot = await this.prisma.designShot.findFirst({
      where: { id: d.shotId, designId },
    });
    if (!shot) throw new NotFoundException('캡처를 찾지 못했어요.');
    if (shot.kind === 'render')
      throw new BadRequestException(
        '3D 캡처를 골라 주세요(AI 이미지를 다시 그리지는 않아요).',
      );
    if ((await this.todayCount('render')) >= limit('RENDER_DAILY', 30))
      throw new BadRequestException(
        '오늘 AI 렌더링 횟수를 다 썼어요. 내일 다시 해 주세요.',
      );
    const running = await this.prisma.designTask.count({
      where: {
        designId,
        kind: 'render',
        status: 'running',
        createdAt: { gte: new Date(Date.now() - STALE_MS) },
      },
    });
    if (running >= 2)
      throw new BadRequestException(
        '이 시안은 렌더링이 이미 2장 진행 중이에요. 끝난 뒤 해 주세요.',
      );
    const t = await this.prisma.designTask.create({
      data: {
        leadId: design.leadId,
        designId,
        kind: 'render',
        input: {
          shotId: d.shotId,
          style: d.style,
          note: d.note ?? null,
          provider: p.kind,
        },
        createdBy: u.id,
      },
    });
    await this.audit.log({
      actor: u,
      action: 'design.render',
      target: 'Design',
      targetId: designId,
      diff: { style: d.style, provider: p.kind },
    });
    void this.runRender(t.id, u.id, designId, shot.fileId, shot.caption, d, p);
    return { taskId: t.id };
  }

  private async runRender(
    taskId: string,
    userId: string,
    designId: string,
    fileId: string,
    caption: string | null,
    d: { style: DesignRenderStyle; note?: string },
    p: { kind: 'gemini' | 'openai'; key: string },
  ) {
    try {
      const src = await this.files.read(fileId);
      if (!src) throw new Error('캡처 사진을 읽지 못했어요.');
      const design = await this.prisma.design.findUniqueOrThrow({
        where: { id: designId },
      });
      const prompt = await this.renderPrompt(design.data, d.style, d.note);
      const out =
        p.kind === 'gemini'
          ? await this.gemini(
              p.key,
              src.body,
              sniff(src.body) ?? 'image/jpeg',
              prompt,
            )
          : await this.openai(p.key, src.body, prompt);
      const mime = sniff(out) ?? 'image/png';
      const f = await this.files.saveBuffer(
        userId,
        out,
        mime,
        `ai-render.${mime.split('/')[1]}`,
        'design',
      );
      const n = await this.prisma.designShot.count({
        where: { designId, kind: { not: 'pano' } },
      });
      if (n >= DESIGN_MAX_SHOTS) {
        await this.files.remove([f.id]);
        throw new Error(
          `캡처가 ${DESIGN_MAX_SHOTS}장이 꽉 차서 저장하지 못했어요.`,
        );
      }
      const label = DESIGN_RENDER_STYLES[d.style].label;
      const shot = await this.prisma.designShot.create({
        data: {
          designId,
          fileId: f.id,
          sort: n,
          kind: 'render',
          caption: `AI · ${label}${caption ? ` · ${caption}` : ''}`.slice(
            0,
            60,
          ),
        },
      });
      await this.finish(taskId, { status: 'done', shotId: shot.id });
    } catch (e) {
      this.logger.warn(`AI 렌더링 실패 ${taskId}: ${(e as Error).message}`);
      await this.finish(taskId, {
        status: 'failed',
        error: (e as Error).message,
      });
    }
  }

  /** 시안의 마감을 그림 모델이 알아듣게 (방마다 바닥 · 벽 무늬 · 색, 고른 제품 이름) */
  private async renderPrompt(
    raw: unknown,
    style: DesignRenderStyle,
    note?: string,
  ) {
    const data = cleanDesign(raw);
    const ids = [
      ...new Set(
        data.rooms.flatMap((r) =>
          [r.floor, r.wall].flatMap((f) =>
            f.materialId ? [f.materialId] : [],
          ),
        ),
      ),
    ];
    const mats = ids.length
      ? await this.prisma.material.findMany({
          where: { id: { in: ids } },
          select: { id: true, name: true, brand: true, category: true },
        })
      : [];
    const mname = (id: string | null) => {
      const m = mats.find((x) => x.id === id);
      return m ? ` "${[m.brand, m.name].filter(Boolean).join(' ')}"` : '';
    };
    const rooms = data.rooms
      .filter((r) => r.kind !== 'balcony')
      .slice(0, 12)
      .map(
        (r) =>
          `${r.name}(${DESIGN_ROOM_KINDS[r.kind].label}): floor ${DESIGN_PATTERNS[r.floor.pattern].label} ${r.floor.color}${mname(r.floor.materialId)}, walls ${DESIGN_PATTERNS[r.wall.pattern].label} ${r.wall.color}${mname(r.wall.materialId)}`,
      )
      .join('; ');
    return [
      'Turn this simple 3D interior model screenshot of a Korean apartment into a photorealistic interior design rendering.',
      'Keep exactly the same camera angle, room layout, wall positions, doors, windows and furniture placement. Do not add or remove walls or rooms.',
      'Replace the flat untextured look with realistic materials, real furniture and natural lighting with soft shadows.',
      `Style: ${DESIGN_RENDER_STYLES[style].prompt}.`,
      rooms ? `Finishes to keep (room: floor, walls): ${rooms}.` : '',
      note?.trim() ? `Designer note: ${note.trim().slice(0, 300)}` : '',
      'No text, no labels, no watermark, no people.',
    ]
      .filter(Boolean)
      .join('\n');
  }

  private async gemini(
    key: string,
    image: Buffer,
    mime: string,
    prompt: string,
  ) {
    const base = (
      process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com'
    ).replace(/\/+$/, '');
    const model = process.env.RENDER_MODEL || 'gemini-2.5-flash-image';
    const r = await fetch(
      `${base}/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [
                {
                  inline_data: {
                    mime_type: mime,
                    data: image.toString('base64'),
                  },
                },
                { text: prompt },
              ],
            },
          ],
          generationConfig: { responseModalities: ['IMAGE'] },
        }),
        signal: AbortSignal.timeout(180_000),
      },
    );
    const j = (await r.json().catch(() => ({}))) as {
      error?: { message?: string };
      candidates?: {
        content?: {
          parts?: {
            inlineData?: { data?: string };
            inline_data?: { data?: string };
          }[];
        };
      }[];
    };
    if (!r.ok)
      throw new Error(
        `Gemini 응답 ${r.status}: ${j.error?.message ?? ''}`.trim(),
      );
    for (const part of j.candidates?.[0]?.content?.parts ?? []) {
      const data = part.inlineData?.data ?? part.inline_data?.data;
      if (data) return Buffer.from(data, 'base64');
    }
    throw new Error(
      'Gemini 가 그림을 돌려주지 않았어요(안전 필터일 수 있어요).',
    );
  }

  private async openai(key: string, image: Buffer, prompt: string) {
    const base = (
      process.env.OPENAI_BASE_URL || 'https://api.openai.com'
    ).replace(/\/+$/, '');
    const fd = new FormData();
    fd.append('model', process.env.RENDER_MODEL || 'gpt-image-1');
    fd.append('prompt', prompt);
    fd.append('size', '1536x1024');
    fd.append('quality', process.env.RENDER_QUALITY || 'medium');
    fd.append(
      'image',
      new Blob([new Uint8Array(image)], { type: sniff(image) ?? 'image/jpeg' }),
      'capture.jpg',
    );
    const r = await fetch(`${base}/v1/images/edits`, {
      method: 'POST',
      headers: { authorization: `Bearer ${key}` },
      body: fd,
      signal: AbortSignal.timeout(180_000),
    });
    const j = (await r.json().catch(() => ({}))) as {
      error?: { message?: string };
      data?: { b64_json?: string }[];
    };
    if (!r.ok)
      throw new Error(
        `OpenAI 응답 ${r.status}: ${j.error?.message ?? ''}`.trim(),
      );
    const b = j.data?.[0]?.b64_json;
    if (!b) throw new Error('OpenAI 가 그림을 돌려주지 않았어요.');
    return Buffer.from(b, 'base64');
  }

  // ───────────────────────── 네이버 부동산 (맥미니 수집기)

  async landSearch(
    u: AuthUser,
    d: { query?: string; complexNo?: string; fresh?: boolean },
  ) {
    const query = d.query?.trim();
    const complexNo = d.complexNo?.trim();
    if (!query && !complexNo)
      throw new BadRequestException('단지 이름이나 주소를 넣어 주세요.');
    if (complexNo && !/^\d{1,12}$/.test(complexNo))
      throw new BadRequestException('단지 번호가 이상해요.');
    const params = complexNo ? { complexNo } : { query: query!.slice(0, 60) };
    const hit = d.fresh ? null : await this.landCached(params);
    if (hit)
      return {
        jobId: null,
        result: await this.markPlans({ ...hit, remembered: true }),
      };
    // 같은 검색은 10분 동안 한 번만 (실패한 것은 다시 맡긴다)
    let key = `land:${complexNo ?? query}:${Math.floor(Date.now() / 600_000)}`;
    const prev = await this.prisma.job.findUnique({
      where: { dedupeKey: key },
    });
    // 새로 찾기 · 실패한 것은 다시 맡긴다
    if (
      d.fresh ||
      (prev && (prev.status === 'FAILED' || prev.status === 'CANCELED'))
    )
      key += `:${Date.now()}`;
    const job = await this.jobs.enqueue(LAND_KIND, params, {
      dedupeKey: key,
      maxAttempts: 2,
      priority: 2,
    });
    await this.audit.log({
      actor: u,
      action: 'design.land',
      target: 'Job',
      targetId: job.id,
      diff: params,
    });
    return { jobId: job.id };
  }

  async landJob(id: string): Promise<LandView> {
    const j = await this.prisma.job.findUnique({ where: { id } });
    if (!j || j.kind !== LAND_KIND)
      throw new NotFoundException('검색 작업을 찾지 못했어요.');
    const r = (j.result ?? null) as {
      complexes?: unknown[];
      complex?: unknown;
      pyeongs?: LandPyeong[];
    } | null;
    const v: LandView = {
      status: j.status,
      error: j.error,
      complexes: Array.isArray(r?.complexes) ? r.complexes.slice(0, 30) : [],
      complex: r?.complex ?? null,
      pyeongs: Array.isArray(r?.pyeongs) ? r.pyeongs.slice(0, 40) : [],
    };
    if (j.status === 'DONE')
      await this.landRemember(
        j.params as { query?: string; complexNo?: string },
        v,
      ).catch((e: Error) =>
        this.logger.warn(`부동산 결과 기억 실패: ${e.message}`),
      );
    return this.markPlans(v);
  }

  /** 평형마다 Claude 가 읽어 둔 평면도인지 (그러면 시안이 바로 생긴다) */
  private async markPlans(v: LandView): Promise<LandView> {
    const urls = v.pyeongs.flatMap((p) => (p.planUrl ? [p.planUrl] : []));
    if (!urls.length) return v;
    const rows = await this.prisma.setting.findMany({
      where: { key: { in: urls.map(planKey) } },
      select: { key: true, value: true },
    });
    const fresh = new Set(
      rows
        .filter((r) => {
          const at = (r.value as { at?: number } | null)?.at;
          return !!at && Date.now() - at <= PLAN_KEEP;
        })
        .map((r) => r.key),
    );
    return {
      ...v,
      pyeongs: v.pyeongs.map((p) => ({
        ...p,
        remembered: !!p.planUrl && fresh.has(planKey(p.planUrl)),
      })),
    };
  }

  /** 기억해 둔 부동산 결과 (기간이 지났으면 없음) */
  private async landCached(params: {
    query?: string;
    complexNo?: string;
  }): Promise<LandView | null> {
    const row = await this.prisma.setting.findUnique({
      where: { key: landKey(params) },
    });
    const v = row?.value as { at?: number; view?: LandView } | undefined;
    const keep = params.complexNo ? LAND_KEEP.c : LAND_KEEP.q;
    if (!v?.view || !v.at || Date.now() - v.at > keep) return null;
    return v.view;
  }

  /** 찾은 것이 있을 때만 기억한다. 단지가 하나라 평형까지 받았으면 단지 번호로도 */
  private async landRemember(
    params: { query?: string; complexNo?: string },
    v: LandView,
  ) {
    if (!v.complexes.length && !v.pyeongs.length) return;
    v = {
      ...v,
      remembered: undefined,
      pyeongs: v.pyeongs.map((p) => ({ ...p, remembered: undefined })),
    };
    const put = (key: string, view: LandView) =>
      this.prisma.setting.upsert({
        where: { key },
        create: { key, value: { at: Date.now(), view } as never },
        update: { value: { at: Date.now(), view } as never },
      });
    await put(landKey(params), v);
    const no = (v.complex as { no?: string } | null)?.no;
    if (!params.complexNo && no && /^\d{1,12}$/.test(no) && v.pyeongs.length)
      await put(landKey({ complexNo: no }), { ...v, complexes: [] });
  }

  // ───────────────────────── 평면도 → 시안

  async fromPlan(
    u: AuthUser,
    d: {
      leadId: string;
      planUrl?: string;
      fileId?: string;
      label?: string;
      exclusiveM2?: number;
      complex?: string;
      address?: string;
      fresh?: boolean;
    },
  ) {
    if (!claudeReady())
      throw new ServiceUnavailableException(
        '평면도를 읽을 Claude 가 서버에 연결되지 않았어요 (CLAUDE_CODE_OAUTH_TOKEN).',
      );
    if (!(await this.prisma.lead.count({ where: { id: d.leadId } })))
      throw new NotFoundException('문의를 찾지 못했어요.');
    if (!d.planUrl && !d.fileId)
      throw new BadRequestException('평면도 그림을 골라 주세요.');
    if (d.planUrl && !PLAN_HOST.test(d.planUrl))
      throw new BadRequestException('네이버 부동산 평면도 주소만 받아요.');
    if (d.fileId) {
      const f = await this.prisma.fileObject.findUnique({
        where: { id: d.fileId },
      });
      if (!f || f.uploadedBy !== u.id)
        throw new BadRequestException('올린 평면도 파일을 찾지 못했어요.');
    }
    const input = {
      planUrl: d.planUrl ?? null,
      fileId: d.fileId ?? null,
      label: d.label?.slice(0, 30) ?? null,
      exclusiveM2: d.exclusiveM2 ?? null,
      complex: d.complex?.slice(0, 60) ?? null,
      address: d.address?.slice(0, 120) ?? null,
    };
    const t = await this.prisma.designTask.create({
      data: { leadId: d.leadId, kind: 'plan', input, createdBy: u.id },
    });
    await this.audit.log({
      actor: u,
      action: 'design.plan',
      target: 'Lead',
      targetId: d.leadId,
      diff: input,
    });
    void this.runPlan(t.id, u, d.leadId, input, !!d.fresh);
    return { taskId: t.id };
  }

  private async runPlan(
    taskId: string,
    u: AuthUser,
    leadId: string,
    input: {
      planUrl: string | null;
      fileId: string | null;
      label: string | null;
      exclusiveM2: number | null;
      complex: string | null;
      address: string | null;
    },
    fresh = false,
  ) {
    try {
      const remembered =
        input.planUrl && !fresh ? await this.planCached(input.planUrl) : null;
      let json: unknown = remembered;
      if (!remembered) json = await this.readPlan(leadId, input);
      const { data, note, scaled } = planToDesign(json, input.exclusiveM2);
      // 시안을 만들 수 있었던 읽기만 기억한다 (못 읽은 결과로 계속 실패하지 않게)
      if (input.planUrl && !remembered)
        await this.planRemember(input.planUrl, json).catch((e: Error) =>
          this.logger.warn(`평면도 읽은 결과 기억 실패: ${e.message}`),
        );
      const n = await this.prisma.design.count({ where: { leadId } });
      const name = `${n + 1}안 ${input.label ?? '평면도'}`.slice(0, 40);
      const design = await this.prisma.design.create({
        data: {
          leadId,
          name,
          data: data as unknown as Prisma.InputJsonValue,
          createdBy: u.id,
          source: { ...input, note, scaled, remembered: !!remembered },
        },
      });
      await this.finish(taskId, { status: 'done', designId: design.id });
    } catch (e) {
      this.logger.warn(`평면도 읽기 실패 ${taskId}: ${(e as Error).message}`);
      await this.finish(taskId, {
        status: 'failed',
        error: (e as Error).message,
      });
    }
  }

  private async planCached(url: string): Promise<unknown> {
    const row = await this.prisma.setting.findUnique({
      where: { key: planKey(url) },
    });
    const v = row?.value as { at?: number; json?: unknown } | undefined;
    if (!v?.json || !v.at || Date.now() - v.at > PLAN_KEEP) return null;
    return v.json;
  }

  private async planRemember(url: string, json: unknown) {
    const key = planKey(url);
    const value = { at: Date.now(), json } as never;
    await this.prisma.setting.upsert({
      where: { key },
      create: { key, value },
      update: { value },
    });
  }

  /** 평면도 그림을 받아 Claude 가 방 배치 JSON 으로 읽는다 */
  private async readPlan(
    leadId: string,
    input: {
      planUrl: string | null;
      fileId: string | null;
      exclusiveM2: number | null;
    },
  ): Promise<unknown> {
    let img: Buffer;
    if (input.planUrl) {
      const r = await fetch(input.planUrl, {
        signal: AbortSignal.timeout(30_000),
        redirect: 'error',
      });
      if (!r.ok) throw new Error(`평면도 그림을 받지 못했어요 (${r.status})`);
      img = Buffer.from(await r.arrayBuffer());
    } else {
      const f = await this.files.read(input.fileId!);
      if (!f) throw new Error('올린 평면도 파일을 읽지 못했어요.');
      img = f.body;
    }
    if (img.length > IMG_MAX)
      throw new Error('평면도 그림이 너무 커요(5MB 까지).');
    const mime = sniff(img);
    if (!mime) throw new Error('그림 파일(jpg · png · webp)이 아니에요.');
    return this.ai.readImage({
      task: 'design.plan',
      refType: 'Lead',
      refId: leadId,
      image: img,
      mime,
      instructions: PLAN_INSTRUCTIONS,
      prompt: input.exclusiveM2
        ? `이 평면도의 전용면적은 ${input.exclusiveM2}㎡ 예요. 방 배치를 JSON 으로 옮겨 주세요.`
        : '이 평면도의 방 배치를 JSON 으로 옮겨 주세요.',
      schema: PLAN_SCHEMA,
    });
  }
}
