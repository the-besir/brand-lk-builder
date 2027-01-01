import { NaverPlaceService } from './naver-place.service';
import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationBootstrap,
  OnApplicationShutdown,
  OnModuleInit,
} from '@nestjs/common';
import type {
  FileObject,
  Prisma,
  SnsComment,
  SnsMedia,
  SnsPost,
  SnsTarget,
} from '@prisma/client';
import {
  SNS_ACCOUNTS,
  SNS_CHANNEL_ACCOUNT,
  SNS_CHANNEL_KEYS,
  snsCaptionDraft,
  snsCaptionFor,
  type CommentChannel,
  type SnsAccount,
  type SnsChannel,
  type SnsStatusKey,
} from '@the-besir/shared';
import { AiService } from '../ai/ai.service';
import { ApprovalsService } from '../approvals/approvals.service';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import { FilesService } from '../files/files.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  igComments,
  igRecent,
  isTokenError,
  ownReply,
  publishInstagram,
  publishThreads,
  replyInstagram,
  replyThreads,
  thRecent,
  thReplies,
  type MetaComment,
  type MetaCred,
  type PubMedia,
} from './meta.client';
import { MetaOauthService } from './meta-oauth.service';
import { SnsMediaService } from './sns-media';
import {
  AUTO_REPLY_DELAY,
  AUTO_REPLY_LATE,
  AUTO_REPLY_TIMING,
  REPLY_SETTINGS0,
  autoReplyAt,
  autoReplyDue,
  autoReplyEligible,
  commentTargetOf,
  replySettingsOf,
  type SnsReplySettings,
} from './sns-auto-reply';
import type {
  CreateSnsPostDto,
  SnsCaptionsDto,
  SnsMediaInputDto,
  UpdateSnsPostDto,
} from './sns.dto';

type Media = SnsMedia & { file: Pick<FileObject, 'id' | 'key' | 'mime'> };
type Full = SnsPost & {
  media: Media[];
  targets: SnsTarget[];
  project?: { id: string; name: string } | null;
};
const INC = {
  media: {
    include: { file: { select: { id: true, key: true, mime: true } } },
    orderBy: { order: 'asc' },
  },
  targets: true,
  project: { select: { id: true, name: true } },
} as const;

/** AI 캡션 답 모양 (사진을 볼 때 JSON 으로 받는다). 배열 하나를 drafts 로 감싼다 */
const CAPTION_SCHEMA = {
  type: 'object',
  properties: {
    drafts: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          caption: { type: 'string' },
          hashtags: { type: 'array', items: { type: 'string' } },
        },
        required: ['title', 'caption', 'hashtags'],
        additionalProperties: false,
      },
    },
  },
  required: ['drafts'],
  additionalProperties: false,
};

/** 회사 소개 (AI 글쓰기 지시에 넣는다) */
const BRAND =
  '엘케이빌더: 전북 완주 · 전주의 아파트 · 주택 인테리어 리모델링 회사. 말투는 믿음직하고 따뜻하게, 과장 없이.';
/** 새 댓글 모으기 주기: 1시간 (자동 답글 주기와 같게, 2026-12-30) */
const COMMENT_SYNC_MS = AUTO_REPLY_TIMING.collectMin * 60_000;
/** 자동 답글 확인 주기: 10분 (가져오고 10분이 지난 댓글에 단다) */
const AUTO_REPLY_MS = AUTO_REPLY_TIMING.checkEveryMin * 60_000;
const REPLY_KEY = 'sns.reply';
/** 한 번에 AI 답글 초안을 쓸 댓글 수 */
const DRAFT_PER_RUN = 10;

/** 고른 채널이 다 올라가야 '게시됨'. 연결이 안 돼 건너뛴 채널(skipped)도 못 올린 것으로 본다 (라이트 aggregateStatus) */
export function aggregateStatus(targets: { status: string }[]): SnsStatusKey {
  const done = targets.filter((t) => t.status === 'done').length;
  if (done && done === targets.length) return 'done';
  if (done) return 'partial';
  return 'failed';
}

/** AI 답에서 JSON 꺼내기 (```json 감싸기 · 앞뒤 말 무시) */
export function pickJson<T>(text: string): T | null {
  const m = /```(?:json)?\s*([\s\S]*?)```/.exec(text);
  const raw = (m ? m[1] : text).trim();
  const start = raw.search(/[[{]/);
  if (start < 0) return null;
  const end = Math.max(raw.lastIndexOf(']'), raw.lastIndexOf('}'));
  try {
    return JSON.parse(raw.slice(start, end + 1)) as T;
  } catch {
    return null;
  }
}

/** 인스타는 게시물 하나에 해시태그를 5개까지만 받는다 */
export const SNS_MAX_TAGS = 5;
/** 저장해 둔 게시물 해시태그 (Setting 키) */
const TAGS_KEY = 'sns.post-tags';
const cleanTags = (L: string[] = []) =>
  [
    ...new Set(
      L.map((h) => h.replace(/^#+/, '').replace(/\s+/g, '').trim()).filter(
        Boolean,
      ),
    ),
  ].slice(0, SNS_MAX_TAGS);
/** 글 안 해시태그 개수 (띄어쓰기 뒤 # 만) */
export const tagCount = (s: string) =>
  (String(s ?? '').match(/(^|\s)#[^\s#]+/g) ?? []).length;
/** 인스타(피드 · 릴스)에 붙을 해시태그가 5개를 넘으면 막는다 */
export function checkTags(
  channels: SnsChannel[],
  caption: string,
  hashtags: string[],
) {
  if (!channels.some((c) => c === 'ig' || c === 'reel')) return;
  const n = tagCount(snsCaptionFor('ig', caption, hashtags));
  if (n > SNS_MAX_TAGS)
    throw new BadRequestException(
      `해시태그가 ${n}개예요. 인스타는 ${SNS_MAX_TAGS}개까지만 받아요. 캡션 속 해시태그를 빼 주세요.`,
    );
}

/**
 * 인스타 · 스레드 (메뉴 insta). 더비서 라이트 posts · sns 서비스를 회사 하나 기준으로 옮겼다.
 * - 게시물: 사진 · 영상(새로 올리거나 현장 사진에서 고르기) + 캡션 · 해시태그 → 인스타 피드 · 릴스 · 스토리 · 스레드에
 *   바로 또는 예약으로 Meta 공식 API 로 올린다. 채널마다 결과를 남기고, 실패한 곳만 다시 올린다
 * - 사진 · 영상은 서버가 압축하고(sns-media), 인스타에는 비율 · JPEG 를 맞춘 사본을 넘긴다
 * - 댓글: 15분마다 최근 게시물 댓글을 모아 AI 답글 초안을 써 두고, 화면에서 고쳐 바로 답글을 단다
 */
@Injectable()
export class SnsService
  implements OnModuleInit, OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(SnsService.name);
  private readonly running = new Set<string>();
  private timer?: NodeJS.Timeout;
  private lastSync = 0;
  private syncing = false;
  private lastAuto = 0;
  private autoReplying = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly files: FilesService,
    private readonly approvals: ApprovalsService,
    private readonly audit: AuditService,
    private readonly meta: MetaOauthService,
    private readonly media: SnsMediaService,
    private readonly ai: AiService,
    private readonly naver: NaverPlaceService,
  ) {}

  onModuleInit() {
    // 예전에 승인함으로 올린 게시 요청: 이제 승인 없이 바로 올리므로 실행하지 않는다
    this.approvals.registerHandler('sns.post', () => {
      throw new Error(
        '인스타 · 스레드는 이제 승인 없이 인스타 · 스레드 화면에서 바로 · 예약 게시해요.',
      );
    });
  }

  onApplicationBootstrap() {
    if (process.env.JOB_WORKER === 'off' || process.env.ROUTINES === 'off')
      return;
    this.timer = setInterval(() => void this.tick(), 60_000);
  }

  onApplicationShutdown() {
    clearInterval(this.timer);
  }

  /** 1분마다: 예약 시각이 된 게시물 올리기, 1시간마다: 댓글 모으기 · AI 초안, 10분마다: 자동 답글 */
  private async tick() {
    await this.publishDue().catch((e: Error) =>
      this.logger.warn(`예약 게시 오류: ${e.message}`),
    );
    if (Date.now() - this.lastSync >= COMMENT_SYNC_MS) {
      this.lastSync = Date.now();
      await this.syncComments()
        .then(() => this.draftReplies())
        .catch((e: Error) =>
          this.logger.warn(`댓글 모으기 오류: ${e.message}`),
        );
    }
    if (Date.now() - this.lastAuto >= AUTO_REPLY_MS) {
      this.lastAuto = Date.now();
      await this.autoReply().catch((e: Error) =>
        this.logger.warn(`자동 답글 오류: ${e.message}`),
      );
    }
  }

  // ───────── 게시물 해시태그 (작성 창에서 넣고 빼면 바로 저장, 새 게시물에 그대로)

  async postTags(): Promise<string[]> {
    const s = await this.prisma.setting.findUnique({
      where: { key: TAGS_KEY },
    });
    return Array.isArray(s?.value) ? cleanTags(s.value as string[]) : [];
  }

  async savePostTags(u: AuthUser, tags: string[]) {
    const v = cleanTags(tags);
    await this.prisma.setting.upsert({
      where: { key: TAGS_KEY },
      create: { key: TAGS_KEY, value: v, updatedBy: u.id },
      update: { value: v, updatedBy: u.id },
    });
    return v;
  }

  // ───────── 답글 설정 (말투 · 자동 답글)

  async replySettings(): Promise<SnsReplySettings> {
    const s = await this.prisma.setting.findUnique({
      where: { key: REPLY_KEY },
    });
    return replySettingsOf(s?.value as Partial<SnsReplySettings> | null);
  }

  async saveReplySettings(
    u: AuthUser,
    d: {
      autoReply?: boolean;
      tone?: string;
      channel?: 'ig' | 'th' | 'nv';
      on?: boolean;
      commentTarget?: 'all' | 'pos';
    },
  ) {
    const cur = await this.replySettings();
    const v: SnsReplySettings = { ...cur };
    if (d.tone !== undefined) v.tone = d.tone.trim() || REPLY_SETTINGS0.tone;
    // 채널마다 켜기: 새로 켜면 그 뒤 달린 댓글부터 (밀린 댓글에 한꺼번에 달지 않게). 예전 전체 스위치(autoReply)는 둘 다
    const m = { ...(cur.channels ?? {}) };
    const now = new Date().toISOString();
    const set = (ch: 'ig' | 'th' | 'nv', on: boolean) => {
      if (on) m[ch] ??= now;
      else delete m[ch];
    };
    if (d.autoReply !== undefined)
      (['ig', 'th'] as const).forEach((ch) => set(ch, d.autoReply!));
    if (d.channel && d.on !== undefined) set(d.channel, d.on);
    v.channels = m;
    v.autoReply = Object.keys(m).length > 0;
    if (d.commentTarget !== undefined)
      v.commentTarget = commentTargetOf(d.commentTarget);
    const json = v as unknown as Prisma.InputJsonValue;
    await this.prisma.setting.upsert({
      where: { key: REPLY_KEY },
      create: { key: REPLY_KEY, value: json, updatedBy: u.id },
      update: { value: json, updatedBy: u.id },
    });
    await this.audit.log({
      actor: u,
      action: 'sns.reply-settings',
      target: 'Setting',
      targetId: REPLY_KEY,
      diff: d,
    });
    return v;
  }

  /**
   * 자동 답글: 켠 채널의 새 댓글에 말투 설정대로 AI 답글을 써서, 가져오고 10분이 지난 뒤 10분마다 확인할 때 바로 단다
   * (댓글이 달리고 대략 1시간 ~ 1시간 20분 뒤). 켠 뒤 달린 댓글 · 대상(질문 뺀 모든 댓글 또는 좋은 댓글만)만,
   * 가져오고 3시간 넘게 늦으면 안 달고, 앱에서 이미 답한 댓글은 그 답글로 '답글 등록' 처리한다
   */
  async autoReply() {
    const st = await this.replySettings();
    if (!st.autoReply) return { status: 'skipped', reason: '자동 답글 꺼짐' };
    if (this.autoReplying) return { status: 'skipped', reason: '이미 도는 중' };
    this.autoReplying = true;
    try {
      const now = Date.now();
      const L = await this.prisma.snsComment.findMany({
        where: {
          replyStatus: 'none',
          channel: { in: Object.keys(st.channels ?? {}) },
          createdAt: {
            gte: new Date(now - AUTO_REPLY_DELAY - AUTO_REPLY_LATE),
            lte: new Date(now - AUTO_REPLY_DELAY),
          },
        },
        orderBy: { createdAt: 'asc' },
        take: 100,
      });
      // 질문 댓글은 사람이 직접 답한다 (autoReplyDue 가 뺀다)
      const due = L.filter((c) => autoReplyDue(c, st, now)).slice(0, 20);
      let posted = 0;
      let failed = 0;
      for (const c of due) {
        try {
          if (await this.autoReplyOne(c)) posted++;
        } catch (e) {
          failed++;
          this.logger.warn(`자동 답글 ${c.id}: ${(e as Error).message}`);
          // 연달아 실패하면(AI · Meta 장애) 이번 차례는 멈추고 10분 뒤 다시
          if (failed >= 2 && !posted) break;
        }
      }
      return { status: 'ok', due: due.length, posted, failed };
    } finally {
      this.autoReplying = false;
    }
  }

  /** 댓글 하나 자동 답글. 단 경우 true */
  private async autoReplyOne(c0: SnsComment) {
    if (c0.channel === 'nv') return this.autoReplyNaver(c0);
    const acc = c0.channel as SnsAccount;
    const cred = await this.meta.cred(acc);
    if (!cred) return false;
    // 사람이 앱에서 이미 답했으면 그 답글로 '답글 등록' 처리하고 건너뛴다
    const mine = await ownReply(cred, c0.externalId);
    if (mine != null) {
      await this.prisma.snsComment.updateMany({
        where: { id: c0.id, replyStatus: 'none' },
        data: {
          replyStatus: 'posted',
          replyBody: mine || null,
          replyAt: new Date(),
          replyBy: 'app',
        },
      });
      return false;
    }
    // 초안이 없으면 말투 설정대로 AI 가 쓴다 (있으면 그 초안을 그대로)
    const c = c0.draft?.trim() ? c0 : await this.writeDraft(c0);
    const body = (c.draft ?? '').trim();
    if (!body) return false;
    // 그 사이 사람이 답했거나 넘겼으면(상태 · 수정 시각이 바뀜) 건너뛴다
    const claim = await this.prisma.snsComment.updateMany({
      where: { id: c.id, replyStatus: 'none', updatedAt: c.updatedAt },
      data: { replyBy: 'auto' },
    });
    if (!claim.count) return false;
    try {
      const rid =
        acc === 'ig'
          ? await replyInstagram(cred, c.externalId, body)
          : await replyThreads(cred, c.externalId, body);
      await this.prisma.snsComment.update({
        where: { id: c.id },
        data: {
          replyStatus: 'posted',
          replyBody: body,
          replyAt: new Date(),
          replyError: null,
          replyExternalId: rid,
          replyBy: 'auto',
        },
      });
    } catch (e) {
      const msg = (e as Error).message;
      if (isTokenError(msg))
        await this.meta.flag(acc, `자동 답글 실패 (다시 연결 필요): ${msg}`);
      await this.prisma.snsComment.update({
        where: { id: c.id },
        data: {
          replyStatus: 'failed',
          replyBody: body,
          replyError: msg.slice(0, 300),
          replyBy: 'auto',
        },
      });
      throw e;
    }
    await this.audit.log({
      actor: null,
      action: 'sns.reply.auto',
      target: 'SnsComment',
      targetId: c.id,
      diff: { body },
    });
    return true;
  }

  ready() {
    return this.meta.ready();
  }

  // ───────── 현장 사진 고르기

  /** 사진을 고를 현장 목록 (사진 있는 현장만, 최근 순) */
  async projects() {
    const ps = await this.prisma.project.findMany({
      where: { deletedAt: null, photos: { some: {} } },
      select: {
        id: true,
        name: true,
        address: true,
        areaPyeong: true,
        lead: { select: { siteName: true } },
        _count: { select: { photos: true } },
      },
      orderBy: { updatedAt: 'desc' },
      take: 100,
    });
    return ps.map((p) => ({
      id: p.id,
      name: p.name,
      place: p.lead?.siteName ?? null,
      areaPyeong: p.areaPyeong,
      photos: p._count.photos,
    }));
  }

  async photos(projectId: string) {
    const ps = await this.prisma.sitePhoto.findMany({
      where: { projectId },
      include: { file: { select: { id: true, key: true, name: true } } },
      orderBy: [{ takenAt: 'desc' }, { createdAt: 'desc' }],
      take: 500,
    });
    const urls = await this.files.urls(ps.map((p) => p.file));
    return ps.map((p) => ({
      id: p.id,
      trade: p.trade,
      caption: p.caption,
      takenAt: p.takenAt.toISOString().slice(0, 10),
      name: p.file.name,
      url: urls[p.file.id] ?? null,
    }));
  }

  // ───────── 게시물

  async list() {
    const posts = (await this.prisma.snsPost.findMany({
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: INC,
    })) as Full[];
    const urls = await this.files.urls(
      posts.flatMap((p) => p.media.map((m) => m.file)),
    );
    return {
      ready: await this.ready(),
      posts: posts.map((p) => this.view(p, urls)),
    };
  }

  private view(p: Full, urls: Record<string, string | null>) {
    return {
      id: p.id,
      project: p.project ?? null,
      memo: p.memo,
      caption: p.caption,
      hashtags: p.hashtags,
      channels: p.channels as SnsChannel[],
      status: p.status as SnsStatusKey,
      scheduledAt: p.scheduledAt?.toISOString() ?? null,
      publishedAt: p.publishedAt?.toISOString() ?? null,
      createdAt: p.createdAt.toISOString(),
      media: p.media.map((m) => ({
        id: m.id,
        fileId: m.fileId,
        photoId: m.photoId,
        kind: m.kind as 'image' | 'video',
        url: urls[m.fileId] ?? null,
      })),
      targets: SNS_CHANNEL_KEYS.flatMap((ch) =>
        p.targets
          .filter((t) => t.channel === ch)
          .map((t) => ({
            channel: ch,
            status: t.status,
            url: t.url,
            error: t.error,
            doneAt: t.doneAt?.toISOString() ?? null,
          })),
      ),
    };
  }

  private async one(id: string) {
    const p = (await this.prisma.snsPost.findUnique({
      where: { id },
      include: INC,
    })) as Full | null;
    if (!p) throw new NotFoundException('게시물을 찾지 못했어요.');
    return p;
  }

  private async view1(id: string) {
    const p = await this.one(id);
    return this.view(p, await this.files.urls(p.media.map((m) => m.file)));
  }

  /** 화면에서 받은 사진 · 영상 → SnsMedia 줄 (순서대로). 새로 올린 파일은 게시물용 폴더(sns/)의 것만 */
  private async mediaRows(L: SnsMediaInputDto[]) {
    const photoIds = L.flatMap((m) => (m.photoId ? [m.photoId] : []));
    const fileIds = L.flatMap((m) =>
      !m.photoId && m.fileId ? [m.fileId] : [],
    );
    const [photos, files] = await Promise.all([
      this.prisma.sitePhoto.findMany({
        where: { id: { in: photoIds } },
        include: { file: true },
      }),
      this.prisma.fileObject.findMany({ where: { id: { in: fileIds } } }),
    ]);
    const rows: {
      fileId: string;
      kind: 'image' | 'video';
      order: number;
      photoId: string | null;
      file: FileObject;
    }[] = [];
    for (const m of L.slice(0, 10)) {
      const photo = m.photoId
        ? photos.find((p) => p.id === m.photoId)
        : undefined;
      const file = photo?.file ?? files.find((f) => f.id === m.fileId);
      if (!file || (!photo && !file.key.startsWith('sns/')))
        throw new BadRequestException(
          '사진 · 영상 중 없는 것이 있어요. 다시 골라 주세요.',
        );
      if (rows.some((r) => r.fileId === file.id))
        throw new BadRequestException('같은 사진이 두 번 들어 있어요.');
      rows.push({
        fileId: file.id,
        kind: file.mime.startsWith('video/') ? 'video' : 'image',
        order: rows.length,
        photoId: photo?.id ?? null,
        file,
      });
    }
    return rows;
  }

  /** 채널과 사진 · 영상이 맞는지 (릴스는 영상, 스토리는 첫 번째 하나만 올라간다) */
  private checkChannels(
    channels: SnsChannel[],
    media: { kind: string }[],
    caption: string,
  ) {
    if (!channels.length)
      throw new BadRequestException('올릴 곳을 골라 주세요.');
    if (!media.length)
      throw new BadRequestException('사진이나 영상을 한 개 이상 넣어 주세요.');
    if (channels.includes('reel') && !media.some((m) => m.kind === 'video'))
      throw new BadRequestException('릴스는 영상이 있어야 해요.');
    if (channels.some((c) => c !== 'story') && !caption.trim())
      throw new BadRequestException('캡션을 적어 주세요.');
  }

  private nextStatus(draft: boolean | undefined, at: Date | null) {
    if (draft) return 'draft';
    return at && at.getTime() > Date.now() ? 'scheduled' : 'publishing';
  }

  private when(v: string | null | undefined) {
    if (!v) return null;
    const at = new Date(v);
    if (!Number.isFinite(at.getTime()))
      throw new BadRequestException('예약 시각이 올바르지 않아요.');
    return at;
  }

  async create(u: AuthUser, d: CreateSnsPostDto) {
    if (d.projectId) {
      const ok = await this.prisma.project.count({
        where: { deletedAt: null, id: d.projectId },
      });
      if (!ok) throw new BadRequestException('현장을 찾지 못했어요.');
    }
    const channels = SNS_CHANNEL_KEYS.filter((c) => d.channels.includes(c));
    const hashtags = cleanTags(d.hashtags);
    const rows = await this.mediaRows(d.media);
    this.checkChannels(channels, rows, d.caption);
    checkTags(channels, d.caption, hashtags);
    const at = this.when(d.scheduledAt);
    const status = this.nextStatus(d.draft, at);
    const p = await this.prisma.snsPost.create({
      data: {
        projectId: d.projectId ?? null,
        memo: d.memo ?? '',
        caption: d.caption,
        hashtags,
        channels,
        scheduledAt: at,
        status,
        by: u.id,
        media: {
          create: rows.map(({ file: _f, ...r }) => r),
        },
        targets: {
          create: channels.map((ch) => ({
            channel: ch,
            caption: snsCaptionFor(ch, d.caption, hashtags),
          })),
        },
      },
    });
    for (const r of rows) this.media.enqueue(r.file);
    await this.audit.log({
      actor: u,
      action: 'sns.create',
      target: 'SnsPost',
      targetId: p.id,
      diff: { channels, status, scheduledAt: at?.toISOString() ?? null },
    });
    if (status === 'publishing') this.publishSoon(p.id);
    return this.view1(p.id);
  }

  /** 임시 저장 · 예약을 고친다 (올리기 전만). 예약을 비우면 바로 올린다 */
  async update(u: AuthUser, id: string, d: UpdateSnsPostDto) {
    const p = await this.one(id);
    if (!['draft', 'scheduled'].includes(p.status))
      throw new BadRequestException('이미 올렸거나 올리는 중이에요.');
    const caption = d.caption ?? p.caption;
    const hashtags = d.hashtags ? cleanTags(d.hashtags) : p.hashtags;
    const channels = d.channels
      ? SNS_CHANNEL_KEYS.filter((c) => d.channels!.includes(c))
      : (p.channels as SnsChannel[]);
    const rows = d.media ? await this.mediaRows(d.media) : null;
    this.checkChannels(channels, rows ?? p.media, caption);
    checkTags(channels, caption, hashtags);
    const at =
      d.scheduledAt === undefined ? p.scheduledAt : this.when(d.scheduledAt);
    const status = this.nextStatus(
      d.draft ?? (d.scheduledAt === undefined && p.status === 'draft'),
      at,
    );
    await this.prisma.$transaction([
      ...(rows
        ? [
            this.prisma.snsMedia.deleteMany({ where: { postId: id } }),
            this.prisma.snsMedia.createMany({
              data: rows.map(({ file: _f, ...r }) => ({ ...r, postId: id })),
            }),
          ]
        : []),
      this.prisma.snsTarget.deleteMany({ where: { postId: id } }),
      this.prisma.snsTarget.createMany({
        data: channels.map((ch) => ({
          postId: id,
          channel: ch,
          caption: snsCaptionFor(ch, caption, hashtags),
        })),
      }),
      this.prisma.snsPost.update({
        where: { id },
        data: {
          memo: d.memo,
          caption,
          hashtags,
          channels,
          scheduledAt: at,
          status,
        },
      }),
    ]);
    for (const r of rows ?? []) this.media.enqueue(r.file);
    await this.audit.log({
      actor: u,
      action: 'sns.update',
      target: 'SnsPost',
      targetId: id,
      diff: { status },
    });
    if (status === 'publishing') this.publishSoon(id);
    return this.view1(id);
  }

  /** 예약은 취소, 그 밖(임시 저장 · 게시됨 · 실패 · 취소)은 기록을 지운다. 게시물용으로 올린 파일도 같이 지운다 */
  async remove(u: AuthUser, id: string) {
    const p = await this.one(id);
    if (p.status === 'publishing' || this.running.has(id))
      throw new BadRequestException('지금 올리는 중이에요.');
    if (p.status === 'scheduled') {
      await this.prisma.snsPost.update({
        where: { id },
        data: { status: 'canceled' },
      });
      await this.audit.log({
        actor: u,
        action: 'sns.cancel',
        target: 'SnsPost',
        targetId: id,
      });
      return { canceled: true };
    }
    await this.prisma.snsPost.delete({ where: { id } });
    // 게시물용으로 올린 파일(sns/)만, 다른 게시물이 같은 파일을 쓰지 않을 때만 (현장 사진은 그대로)
    const own = p.media.filter(
      (m) => !m.photoId && m.file.key.startsWith('sns/'),
    );
    const unused: string[] = [];
    for (const m of own)
      if (!(await this.prisma.snsMedia.count({ where: { fileId: m.fileId } })))
        unused.push(m.fileId);
    await this.files
      .remove(unused)
      .catch((e: Error) => this.logger.warn(`파일 지우기 실패: ${e.message}`));
    await this.audit.log({
      actor: u,
      action: 'sns.remove',
      target: 'SnsPost',
      targetId: id,
    });
    return { deleted: true };
  }

  /** 실패 · 일부 실패한 게시물 다시 올리기: 실패 · 건너뛴 채널만, 이미 올라간 채널은 그대로 */
  async retry(u: AuthUser, id: string) {
    const p = await this.one(id);
    if (!['failed', 'partial'].includes(p.status))
      throw new BadRequestException('실패한 게시물만 다시 올릴 수 있어요.');
    if (this.running.has(id))
      throw new BadRequestException('지금 올리는 중이에요.');
    await this.prisma.$transaction([
      this.prisma.snsTarget.updateMany({
        where: { postId: id, status: { in: ['failed', 'skipped'] } },
        data: { status: 'pending', error: null },
      }),
      this.prisma.snsPost.update({
        where: { id },
        data: { status: 'publishing' },
      }),
    ]);
    await this.audit.log({
      actor: u,
      action: 'sns.retry',
      target: 'SnsPost',
      targetId: id,
    });
    this.publishSoon(id);
    return this.view1(id);
  }

  private publishSoon(id: string) {
    void this.publish(id).catch((e: Error) =>
      this.logger.warn(`게시 오류 ${id}: ${e.message}`),
    );
  }

  /** 예약 시각이 된 게시물 올리기 (1분마다) + 올리다 멈춘 것(10분 넘게 publishing) */
  async publishDue() {
    const L = await this.prisma.snsPost.findMany({
      where: { status: 'scheduled', scheduledAt: { lte: new Date() } },
      select: { id: true },
      take: 20,
    });
    for (const p of L) {
      const n = await this.prisma.snsPost.updateMany({
        where: { id: p.id, status: 'scheduled' },
        data: { status: 'publishing' },
      });
      if (n.count)
        await this.publish(p.id).catch((e: Error) =>
          this.logger.warn(e.message),
        );
    }
    const stuck = await this.prisma.snsPost.findMany({
      where: {
        status: 'publishing',
        updatedAt: { lt: new Date(Date.now() - 10 * 60_000) },
      },
      select: { id: true },
      take: 10,
    });
    for (const p of stuck)
      if (!this.running.has(p.id))
        await this.publish(p.id).catch((e: Error) =>
          this.logger.warn(e.message),
        );
    return { due: L.length, stuck: stuck.length };
  }

  /** 채널마다 올린다. 연결 안 된 채널은 건너뛴다(skipped) */
  async publish(id: string) {
    if (this.running.has(id)) return;
    this.running.add(id);
    const temp: string[] = [];
    try {
      const p = (await this.prisma.snsPost.findUnique({
        where: { id },
        include: INC,
      })) as Full | null;
      if (!p || p.status !== 'publishing') return;
      await this.prisma.snsPost.update({
        where: { id },
        data: { updatedAt: new Date() },
      });
      // 올린 뒤 서버가 압축 중인 파일이면 끝날 때까지 (압축본을 올린다)
      await this.media.wait(p.media.map((m) => m.fileId));
      const files = await this.prisma.fileObject.findMany({
        where: { id: { in: p.media.map((m) => m.fileId) } },
      });
      const fileOf = new Map(files.map((f) => [f.id, f]));
      const src = p.media.flatMap((m) => {
        const f = fileOf.get(m.fileId);
        return f ? [{ m, f }] : [];
      });
      const urls = await this.files.urls(files);
      const base: PubMedia[] = src.map(({ f }) => ({
        url: urls[f.id] ?? '',
        video: f.mime.startsWith('video/'),
      }));
      /** 사진을 인스타 · 스레드가 받는 JPEG 로 (feed: 피드 비율로 자르기). 실패하면 원본 */
      const cache = new Map<string, PubMedia[]>();
      const prepared = async (mode: 'feed' | 'jpeg' | 'th') => {
        if (cache.has(mode)) return cache.get(mode)!;
        const out: PubMedia[] = [];
        for (const [i, { f }] of src.entries()) {
          const keep =
            base[i].video ||
            (mode === 'th' && ['image/jpeg', 'image/png'].includes(f.mime)) ||
            (mode === 'jpeg' && f.mime === 'image/jpeg');
          if (keep) {
            out.push(base[i]);
            continue;
          }
          try {
            const tid = await this.media.jpegCopy(f.key, mode === 'feed');
            temp.push(tid);
            const t = await this.prisma.fileObject.findUniqueOrThrow({
              where: { id: tid },
            });
            const u = (await this.files.urls([t]))[tid];
            out.push(u ? { url: u, video: false } : base[i]);
          } catch (e) {
            this.logger.warn(`사진 맞추기 실패 ${id}: ${(e as Error).message}`);
            out.push(base[i]);
          }
        }
        cache.set(mode, out);
        return out;
      };
      if (base.some((m) => !m.url))
        throw new Error('사진 주소를 만들지 못했어요 (저장소 설정 확인).');

      const creds: Partial<Record<SnsAccount, MetaCred | null>> = {};
      for (const t of p.targets.filter((t) => t.status === 'pending')) {
        const ch = t.channel as SnsChannel;
        const acc = SNS_CHANNEL_ACCOUNT[ch];
        if (!(acc in creds)) creds[acc] = await this.meta.cred(acc);
        const c = creds[acc];
        if (!c) {
          await this.prisma.snsTarget.update({
            where: { id: t.id },
            data: {
              status: 'skipped',
              error: `${SNS_ACCOUNTS[acc]}이 연결되지 않았어요. 연결 화면에서 연결해 주세요.`,
            },
          });
          continue;
        }
        try {
          const r =
            ch === 'th'
              ? await publishThreads(c, await prepared('th'), t.caption)
              : ch === 'ig'
                ? await publishInstagram(
                    c,
                    'feed',
                    await prepared('feed'),
                    t.caption,
                  )
                : ch === 'reel'
                  ? await publishInstagram(c, 'reel', base, t.caption)
                  : await publishInstagram(
                      c,
                      'story',
                      await prepared('jpeg'),
                      t.caption,
                    );
          await this.prisma.snsTarget.update({
            where: { id: t.id },
            data: {
              status: 'done',
              url: r.url,
              externalId: r.id,
              error: null,
              doneAt: new Date(),
            },
          });
          await this.meta.flag(acc, null);
        } catch (e) {
          const msg = (e as Error).message;
          if (isTokenError(msg))
            await this.meta.flag(acc, `게시 실패 (다시 연결 필요): ${msg}`);
          await this.prisma.snsTarget.update({
            where: { id: t.id },
            data: {
              status: 'failed',
              error: (isTokenError(msg)
                ? `${SNS_ACCOUNTS[acc]} 로그인이 만료됐어요. 연결 화면에서 다시 연결해 주세요. (${msg})`
                : msg
              ).slice(0, 300),
            },
          });
        }
      }
      const targets = await this.prisma.snsTarget.findMany({
        where: { postId: id },
      });
      const status = aggregateStatus(targets);
      await this.prisma.snsPost.update({
        where: { id },
        data: { status, publishedAt: status === 'failed' ? null : new Date() },
      });
    } catch (e) {
      const msg = (e as Error).message.slice(0, 300);
      await this.prisma.snsTarget.updateMany({
        where: { postId: id, status: 'pending' },
        data: { status: 'failed', error: msg },
      });
      const targets = await this.prisma.snsTarget.findMany({
        where: { postId: id },
      });
      await this.prisma.snsPost.update({
        where: { id },
        data: { status: aggregateStatus(targets) },
      });
      throw e;
    } finally {
      this.running.delete(id);
      // Meta 가 가져간 뒤라 잠깐 만든 JPEG 사본은 지운다
      await this.files
        .remove(temp)
        .catch((e: Error) =>
          this.logger.warn(`사본 지우기 실패: ${e.message}`),
        );
    }
  }

  // ───────── AI 캡션

  /** AI 가 볼 사진 (최대 4장, 영상 빼고). 현장 사진 · 직접 올린 사진 순서 그대로 */
  private async aiPhotos(photoIds: string[] = [], fileIds: string[] = []) {
    const sp = photoIds.length
      ? await this.prisma.sitePhoto.findMany({
          where: { id: { in: photoIds } },
          select: { id: true, fileId: true },
        })
      : [];
    const order = [
      ...photoIds.flatMap((id) => {
        const x = sp.find((p) => p.id === id);
        return x ? [x.fileId] : [];
      }),
      ...fileIds,
    ];
    const fs = order.length
      ? await this.prisma.fileObject.findMany({
          where: { id: { in: order } },
          select: { id: true, key: true, mime: true },
        })
      : [];
    const keys = order
      .flatMap((id) => {
        const f = fs.find((x) => x.id === id);
        return f?.mime.startsWith('image/') ? [f.key] : [];
      })
      .slice(0, 4);
    const out: { data: Buffer; mime: 'image/jpeg' }[] = [];
    for (const k of keys) {
      try {
        out.push({ data: await this.media.aiJpeg(k), mime: 'image/jpeg' });
      } catch (e) {
        this.logger.warn(`AI 사진 준비 실패: ${(e as Error).message}`);
      }
    }
    return out;
  }

  /**
   * AI 캡션 3안 (사람이 기다림, 10~30초) · AI 초안(one: 한 안).
   * 사진이 있으면 AI 가 사진을 직접 보고 쓴다(최대 4장, 더비서 라이트 · 안성깍두기와 같이). AI 가 안 되면 정해진 초안 하나
   */
  async captions(d: SnsCaptionsDto) {
    const proj = d.projectId
      ? await this.prisma.project.findUnique({
          where: { id: d.projectId },
          select: { areaPyeong: true, lead: { select: { siteName: true } } },
        })
      : null;
    const photos = d.photoIds?.length
      ? await this.prisma.sitePhoto.findMany({
          where: { id: { in: d.photoIds } },
          select: { trade: true, caption: true },
        })
      : [];
    const trades = [
      ...new Set(photos.flatMap((p) => (p.trade ? [p.trade] : []))),
    ];
    const place = proj?.lead?.siteName ?? null;
    const pyeong = proj?.areaPyeong ?? null;
    const thOnly = d.channels.length > 0 && d.channels.every((c) => c === 'th');
    const n = d.one ? 1 : 3;
    const fallback = () => {
      const text = snsCaptionDraft({ place, pyeong, trades });
      const [body, tags] = text.split(/\n\n(?=#)/);
      return [
        {
          title: '기본 초안',
          caption: body.trim(),
          hashtags: cleanTags((tags ?? '').split(/\s+/)),
        },
      ];
    };
    const images = await this.aiPhotos(d.photoIds, d.fileIds);
    const memo = d.memo.trim();
    const instructions = [
      `너는 인테리어 회사의 인스타그램 · 스레드 담당자다. ${BRAND}`,
      images.length
        ? '첨부한 시공 사진을 직접 보고, 보이는 공간 · 마감 · 색감 · 분위기를 바탕으로 쓴다. 사진에 없는 공정 · 자재는 지어내지 않는다.'
        : '주어진 메모와 현장 정보로 쓴다.',
      '"memo" 가 있으면 그 내용과 방향을 가장 먼저 따른다.',
      n === 1
        ? '게시물 초안을 1개 쓴다.'
        : '게시물 캡션을 서로 다른 느낌으로 3개 쓴다 (예: 1) 시공 결과 소개 2) 고객 · 생활 이야기 3) 짧고 가벼운 한두 줄).',
      '규칙: 고객 이름 · 동 · 호수 · 정확한 주소는 절대 쓰지 않는다. 가격 · 할인은 메모에 있을 때만.',
      thOnly
        ? '스레드용이라 캡션은 해시태그 포함 400자 안으로 짧게.'
        : '캡션은 3~8줄, 줄바꿈과 이모지는 적당히. 마지막 줄에 상담 · 실측 문의는 프로필 링크로 남겨 달라는 안내.',
      '해시태그는 캡션에 넣지 말고 hashtags 에 # 없이 딱 5개 (인스타는 5개까지만 받는다. 지역 · 평수 · 공종 · 아파트인테리어 등).',
      'title 은 화면에서만 보는 짧은 이름 (예: 무엇을 올리는 게시물인지, 15자 이내).',
      images.length
        ? '답은 {"drafts":[{"title":"","caption":"","hashtags":["..."]}]} 모양.'
        : '답은 JSON 배열만: [{"title":"","caption":"","hashtags":["..."]}]',
    ].join('\n');
    const input = JSON.stringify({
      memo,
      place,
      pyeong,
      trades,
      photoNotes: photos
        .flatMap((p) => (p.caption ? [p.caption] : []))
        .slice(0, 10),
      channels: d.channels,
      photos: images.length,
    });
    try {
      let L: { title?: string; caption?: string; hashtags?: string[] }[] | null;
      if (images.length) {
        const j = await this.ai.readImages({
          task: 'sns.caption',
          refType: 'SnsPost',
          images,
          instructions,
          prompt: `${input}\n\n첨부한 사진 ${images.length}장을 보고 써 주세요.`,
          schema: CAPTION_SCHEMA,
        });
        L = Array.isArray(j)
          ? (j as typeof L)
          : ((j as { drafts?: typeof L } | null)?.drafts ?? null);
      } else {
        const r = await this.ai.run({
          task: 'sns.caption',
          refType: 'SnsPost',
          instructions,
          input,
          maxOutputTokens: 2000,
        });
        L = pickJson<
          { title?: string; caption?: string; hashtags?: string[] }[]
        >(r.text);
      }
      const out = (Array.isArray(L) ? L : [])
        .filter((x) => x?.caption)
        .slice(0, n)
        .map((x, i) => ({
          title: x.title?.trim().slice(0, 20) || `안 ${i + 1}`,
          caption: x.caption!.trim().slice(0, 2000),
          hashtags: cleanTags(x.hashtags),
        }));
      return out.length ? out : fallback();
    } catch (e) {
      this.logger.warn(`AI 캡션 실패: ${(e as Error).message}`);
      return fallback();
    }
  }

  /** 네이버 리뷰 자동 답글: AI 초안을 맥미니에 맡긴다 (등록 결과는 수집기가 알려 준다) */
  private async autoReplyNaver(c0: SnsComment) {
    const c = c0.draft?.trim() ? c0 : await this.writeDraft(c0);
    const body = (c.draft ?? '').trim();
    if (!body) return false;
    const claim = await this.prisma.snsComment.updateMany({
      where: { id: c.id, replyStatus: 'none', updatedAt: c.updatedAt },
      data: {
        replyStatus: 'posting',
        replyBody: body,
        replyError: null,
        replyBy: 'auto',
      },
    });
    if (!claim.count) return false;
    await this.naver.enqueueReply(c, body);
    await this.audit.log({
      actor: null,
      action: 'sns.reply.auto',
      target: 'SnsComment',
      targetId: c.id,
      diff: { body, channel: 'nv' },
    });
    return true;
  }

  /** 네이버 플레이스가 리뷰를 가져올 준비가 됐는지: 개발사 계정 아이디 (안 됐으면 null) */
  private async nvReady() {
    const [acc, places] = await Promise.all([
      this.prisma.externalAccount.findUnique({
        where: { kind_scope: { kind: 'naver_place', scope: 'company' } },
      }),
      this.naver.places(),
    ]);
    return acc?.secret && acc.status === 'connected' && places.length
      ? (acc.username ?? '네이버')
      : null;
  }

  // ───────── 댓글

  async comments(q: { status?: string; channel?: string }) {
    const status = q.status ?? 'todo';
    const where = {
      ...(q.channel === 'ig' || q.channel === 'th' || q.channel === 'nv'
        ? { channel: q.channel }
        : {}),
      ...(status === 'todo'
        ? { replyStatus: { in: ['none', 'failed', 'posting'] } }
        : status === 'done'
          ? { replyStatus: { in: ['posted', 'skipped'] } }
          : {}),
    };
    const [items, todo] = await Promise.all([
      this.prisma.snsComment.findMany({
        where,
        orderBy: { writtenAt: 'desc' },
        take: 200,
      }),
      this.prisma.snsComment.groupBy({
        by: ['channel'],
        where: { replyStatus: { in: ['none', 'failed'] } },
        _count: true,
      }),
    ]);
    const n = (ch: string) => todo.find((t) => t.channel === ch)?._count ?? 0;
    const st = await this.replySettings();
    return {
      ready: { ...(await this.ready()), nv: await this.nvReady() },
      counts: {
        todo: n('ig') + n('th') + n('nv'),
        ig: n('ig'),
        th: n('th'),
        nv: n('nv'),
      },
      settings: {
        autoReply: st.autoReply,
        channels: st.channels ?? {},
        commentTarget: st.commentTarget ?? 'all',
        tone: st.tone,
        timing: AUTO_REPLY_TIMING,
      },
      items: items.map((c) => this.commentView(c, st)),
    };
  }

  private commentView(c: SnsComment, st?: SnsReplySettings) {
    const now = Date.now();
    return {
      id: c.id,
      channel: c.channel as CommentChannel,
      author: c.author,
      body: c.body,
      writtenAt: c.writtenAt.toISOString(),
      post: {
        id: c.postExternalId,
        caption: c.postCaption,
        thumb: c.postThumb,
        url: c.postUrl,
      },
      draft: c.draft,
      reply: {
        status: c.replyStatus,
        body: c.replyBody,
        at: c.replyAt?.toISOString() ?? null,
        error: c.replyError,
        /** 자동 답글로 단 것 */
        auto: c.replyBy === 'auto',
      },
      /** 자동 답글 예정 시각 (자동 답글 대상일 때만) */
      autoAt:
        st && c.replyStatus === 'none' && autoReplyEligible(c, st, now)
          ? new Date(autoReplyAt(c.createdAt)).toISOString()
          : null,
    };
  }

  /** 새 댓글 모으기 (연결된 인스타 · 스레드, 최근 게시물 10개씩) */
  async syncComments() {
    if (this.syncing)
      return { fresh: 0, errors: ['이미 가져오는 중이에요.'], accounts: 0 };
    this.syncing = true;
    let fresh = 0;
    let accounts = 0;
    const errors: string[] = [];
    try {
      for (const acc of ['ig', 'th'] as const) {
        const c = await this.meta.cred(acc);
        if (!c) continue;
        accounts++;
        const me = (c.username ?? '').toLowerCase();
        try {
          if (acc === 'ig') {
            for (const m of (await igRecent(c, 10)).filter(
              (x) => (x.comments_count ?? 0) > 0,
            ))
              fresh += await this.saveComments(
                'ig',
                me,
                await igComments(c, m.id),
                {
                  id: m.id,
                  caption: m.caption ?? '',
                  thumb: m.thumbnail_url ?? m.media_url ?? null,
                  url: m.permalink ?? null,
                },
              );
          } else {
            for (const p of await thRecent(c, 10))
              fresh += await this.saveComments(
                'th',
                me,
                await thReplies(c, p.id),
                {
                  id: p.id,
                  caption: p.text ?? '',
                  thumb: p.thumbnail_url ?? p.media_url ?? null,
                  url: p.permalink ?? null,
                },
              );
          }
        } catch (e) {
          const msg = (e as Error).message;
          errors.push(`${SNS_ACCOUNTS[acc]}: ${msg}`);
          if (isTokenError(msg))
            await this.meta.flag(
              acc,
              `댓글 읽기 실패 (다시 연결 필요): ${msg}`,
            );
          else if (/permission|권한|scope/i.test(msg))
            await this.meta.flag(
              acc,
              `댓글 권한이 없어요. 연결 화면에서 다시 연결해 댓글 권한을 허용해 주세요. (${msg})`,
            );
        }
      }
    } finally {
      this.syncing = false;
    }
    return { fresh, errors, accounts };
  }

  private async saveComments(
    ch: SnsAccount,
    me: string,
    L: MetaComment[],
    post: {
      id: string;
      caption: string;
      thumb: string | null;
      url: string | null;
    },
  ) {
    // 내 계정이 단 댓글(답글)은 빼고, 이미 있는 것은 건너뛴다
    const rows = L.filter(
      (x) => x.text && (!me || (x.username ?? '').toLowerCase() !== me),
    );
    if (!rows.length) return 0;
    const r = await this.prisma.snsComment.createMany({
      data: rows.map((x) => ({
        channel: ch,
        externalId: x.id,
        author: x.username ? `@${x.username}` : null,
        body: x.text!.slice(0, 2000),
        writtenAt: x.timestamp ? new Date(x.timestamp) : new Date(),
        postExternalId: post.id,
        postCaption: post.caption.slice(0, 500),
        postThumb: post.thumb,
        postUrl: post.url,
      })),
      skipDuplicates: true,
    });
    return r.count;
  }

  /** 답 안 한 최근 댓글(2주 안)에 AI 답글 초안 (한 번에 10개) */
  async draftReplies() {
    const L = await this.prisma.snsComment.findMany({
      where: {
        replyStatus: 'none',
        draft: null,
        writtenAt: { gte: new Date(Date.now() - 14 * 86_400_000) },
      },
      orderBy: { writtenAt: 'desc' },
      take: DRAFT_PER_RUN,
    });
    let n = 0;
    for (const c of L) {
      try {
        await this.writeDraft(c);
        n++;
      } catch (e) {
        this.logger.warn(`답글 초안 실패 ${c.id}: ${(e as Error).message}`);
        break; // AI 가 안 되면 이번엔 그만
      }
    }
    return n;
  }

  private async writeDraft(c: SnsComment) {
    const { tone } = await this.replySettings();
    const r = await this.ai.run({
      task: 'sns.reply-draft',
      refType: 'SnsComment',
      refId: c.id,
      instructions: [
        c.channel === 'nv'
          ? `너는 인테리어 회사 사장으로 네이버 플레이스 방문자 리뷰에 사장님 답글을 단다. ${BRAND.replace(/ 말투는.*$/, '')}`
          : `너는 인테리어 회사 계정으로 ${c.channel === 'ig' ? '인스타그램' : '스레드'} 댓글에 답글을 단다. ${BRAND.replace(/ 말투는.*$/, '')}`,
        `말투: ${tone}`,
        '답글 한 개만 쓴다. 1~3문장, 존댓말, 이모지는 0~1개.',
        c.channel === 'nv'
          ? '리뷰 작성자 이름 · 닉네임은 부르지 않는다. 견적 · 비용 문의면 금액을 말하지 말고 전화나 네이버 문의로 상담을 남겨 달라고 안내한다.'
          : '견적 · 비용 · 일정 문의면 금액을 말하지 말고 DM 이나 프로필 링크로 상담을 남겨 달라고 안내한다.',
        '칭찬이면 고마움을 짧게. 불만 · 하자 얘기면 사과하고 DM 으로 자세히 듣겠다고.',
        '모르는 사실(가격 · 기간 · 자재)을 지어내지 않는다. 답글 글만 쓰고 다른 말은 하지 않는다.',
      ].join('\n'),
      input: JSON.stringify({
        post: c.postCaption.slice(0, 300),
        author: c.author,
        comment: c.body,
      }),
      maxOutputTokens: 400,
    });
    const text = r.text
      .trim()
      .replace(/^["“]|["”]$/g, '')
      .slice(0, 1000);
    if (!text) throw new Error('AI 답이 비었어요');
    return this.prisma.snsComment.update({
      where: { id: c.id },
      data: { draft: text },
    });
  }

  private async comment(id: string) {
    const c = await this.prisma.snsComment.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('댓글을 찾지 못했어요.');
    return c;
  }

  /** AI 초안 다시 쓰기 */
  async redraft(id: string) {
    const c = await this.comment(id);
    try {
      return this.commentView(await this.writeDraft(c));
    } catch (e) {
      throw new BadRequestException(
        `AI 초안을 쓰지 못했어요: ${(e as Error).message}`,
      );
    }
  }

  /** 답글 달기 (바로) */
  async reply(u: AuthUser, id: string, body: string) {
    const c = await this.comment(id);
    if (c.replyStatus === 'posted')
      throw new BadRequestException('이미 답글을 달았어요.');
    if (c.channel === 'nv') return this.replyNaver(u, c, body);
    const acc = c.channel as SnsAccount;
    const cred = await this.meta.cred(acc);
    if (!cred)
      throw new BadRequestException(
        `${SNS_ACCOUNTS[acc]}이 연결되지 않았어요. 연결 화면에서 연결해 주세요.`,
      );
    let saved: SnsComment;
    try {
      const rid =
        acc === 'ig'
          ? await replyInstagram(cred, c.externalId, body)
          : await replyThreads(cred, c.externalId, body);
      saved = await this.prisma.snsComment.update({
        where: { id },
        data: {
          replyStatus: 'posted',
          replyBody: body,
          replyAt: new Date(),
          replyError: null,
          replyExternalId: rid,
          replyBy: u.id,
        },
      });
    } catch (e) {
      const msg = (e as Error).message;
      if (isTokenError(msg))
        await this.meta.flag(acc, `답글 실패 (다시 연결 필요): ${msg}`);
      saved = await this.prisma.snsComment.update({
        where: { id },
        data: {
          replyStatus: 'failed',
          replyBody: body,
          replyError: msg.slice(0, 300),
          replyBy: u.id,
        },
      });
    }
    await this.audit.log({
      actor: u,
      action: 'sns.reply',
      target: 'SnsComment',
      targetId: id,
      diff: { status: saved.replyStatus },
    });
    return this.commentView(saved);
  }

  /** 네이버 리뷰 답글: 맥미니가 스마트플레이스에 올린다 (올리는 중 → 답글 등록 · 등록 실패) */
  private async replyNaver(u: AuthUser, c: SnsComment, body: string) {
    if (c.replyStatus === 'posting')
      throw new BadRequestException(
        '맥미니가 올리는 중이에요. 잠시 기다려 주세요.',
      );
    if (!(await this.nvReady()))
      throw new BadRequestException(
        '네이버 플레이스가 연결되지 않았어요. 연결 화면에서 개발사 계정과 플레이스 주소를 넣어 주세요.',
      );
    const saved = await this.prisma.snsComment.update({
      where: { id: c.id },
      data: {
        replyStatus: 'posting',
        replyBody: body,
        replyError: null,
        replyBy: u.id,
      },
    });
    await this.naver.enqueueReply(saved, body);
    await this.audit.log({
      actor: u,
      action: 'sns.reply',
      target: 'SnsComment',
      targetId: c.id,
      diff: { status: 'posting', channel: 'nv' },
    });
    return this.commentView(saved);
  }

  /** 답 안 하고 넘기기 · 되돌리기 */
  async skip(u: AuthUser, id: string, on: boolean) {
    const c = await this.comment(id);
    if (c.replyStatus === 'posted')
      throw new BadRequestException('이미 답글을 달았어요.');
    const saved = await this.prisma.snsComment.update({
      where: { id },
      data: { replyStatus: on ? 'skipped' : 'none', replyBy: u.id },
    });
    return this.commentView(saved);
  }
}
