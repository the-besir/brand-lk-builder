import {
  BadRequestException,
  Injectable,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import type { Approval, Prisma, SnsPost } from '@prisma/client';
import {
  SNS_MAX_TEXT,
  SNS_PLATFORMS,
  type SnsPlatform,
  type SnsStatusKey,
} from '@the-besir/shared';
import { ApprovalsService } from '../approvals/approvals.service';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import { FilesService } from '../files/files.service';
import { PrismaService } from '../prisma/prisma.service';
import { isTokenError, postInstagram, postThreads } from './meta.client';
import { MetaOauthService } from './meta-oauth.service';
import type {
  CreateSnsPostDto,
  MarkPostedDto,
  RequestSnsPostDto,
  UpdateSnsPostDto,
} from './sns.dto';

type Links = Partial<Record<SnsPlatform, string | null>>;
const EDITABLE: SnsStatusKey[] = ['DRAFT', 'FAILED', 'REJECTED'];

/**
 * 인스타 · 스레드 (메뉴 insta). 현장 사진을 골라 글을 쓰고,
 * - 연결 화면에서 인스타 · 스레드를 로그인(OAuth)으로 연결했으면(또는 예전 서버 환경변수 토큰이 있으면):
 *   승인함(sns.post)에 올려 승인되면(예약 시각이 되면) Meta 공식 API 로 게시
 * - 없으면: 사진을 열어 받고 글을 복사해 직접 올린 뒤 '올렸어요'로 표시
 * 여러 곳에 올릴 때 한 곳만 성공했으면 그 링크를 남기고, 다시 실행하면 남은 곳만 올린다.
 */
@Injectable()
export class SnsService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly files: FilesService,
    private readonly approvals: ApprovalsService,
    private readonly audit: AuditService,
    private readonly meta: MetaOauthService,
  ) {}

  onModuleInit() {
    this.approvals.registerHandler('sns.post', (a) => this.publish(a));
  }

  ready() {
    return this.meta.ready();
  }

  /** 사진을 고를 현장 목록 (사진 있는 현장만, 최근 순) */
  async projects() {
    const ps = await this.prisma.project.findMany({
      where: { photos: { some: {} } },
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

  async list() {
    const posts = await this.prisma.snsPost.findMany({
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: { project: { select: { id: true, name: true } } },
    });
    const approvals = await this.prisma.approval.findMany({
      where: { id: { in: posts.flatMap((p) => p.approvalId ?? []) } },
    });
    const byId = new Map(approvals.map((a) => [a.id, a]));
    const photoIds = [...new Set(posts.flatMap((p) => p.photoIds))];
    const photos = await this.prisma.sitePhoto.findMany({
      where: { id: { in: photoIds } },
      include: { file: { select: { id: true, key: true } } },
    });
    const urls = await this.files.urls(photos.map((p) => p.file));
    const urlOf = new Map(photos.map((p) => [p.id, urls[p.file.id] ?? null]));
    return {
      ready: await this.ready(),
      posts: posts.map((p) =>
        this.view(p, p.approvalId ? byId.get(p.approvalId) : undefined, urlOf),
      ),
    };
  }

  private state(p: SnsPost, a?: Approval): SnsStatusKey {
    if (p.status === 'POSTED') return 'POSTED';
    if (!a || p.status === 'DRAFT') return 'DRAFT';
    switch (a.status) {
      case 'PENDING':
        return 'PENDING';
      case 'APPROVED':
        return a.executeAt && a.executeAt > new Date()
          ? 'SCHEDULED'
          : 'PENDING';
      case 'REJECTED':
      case 'EXPIRED':
        return 'REJECTED';
      case 'FAILED':
        return 'FAILED';
      default:
        return 'PENDING';
    }
  }

  private view(
    p: SnsPost & { project?: { id: string; name: string } | null },
    a: Approval | undefined,
    urlOf: Map<string, string | null>,
  ) {
    return {
      id: p.id,
      project: p.project ?? null,
      platforms: p.platforms,
      caption: p.caption,
      photos: p.photoIds.map((id) => ({ id, url: urlOf.get(id) ?? null })),
      status: this.state(p, a),
      manual: p.manual,
      links: (p.links ?? {}) as Links,
      postedAt: p.postedAt?.toISOString() ?? null,
      executeAt: a?.executeAt?.toISOString() ?? null,
      approvalId: p.approvalId,
      error: a?.status === 'FAILED' ? a.error : null,
      reason: a?.status === 'REJECTED' ? a.reason : null,
      createdAt: p.createdAt.toISOString(),
    };
  }

  private async one(id: string) {
    const p = await this.prisma.snsPost.findUnique({ where: { id } });
    if (!p) throw new NotFoundException('게시물을 찾지 못했어요.');
    const a = p.approvalId
      ? await this.prisma.approval.findUnique({ where: { id: p.approvalId } })
      : null;
    return { p, a: a ?? undefined, state: this.state(p, a ?? undefined) };
  }

  private async checkPhotos(ids: string[], projectId?: string | null) {
    if (new Set(ids).size !== ids.length)
      throw new BadRequestException('같은 사진이 두 번 들어 있어요.');
    const n = await this.prisma.sitePhoto.count({
      where: { id: { in: ids }, ...(projectId ? { projectId } : {}) },
    });
    if (n !== ids.length)
      throw new BadRequestException('고른 사진 중 없는 사진이 있어요.');
  }

  private checkText(platforms: string[], caption: string) {
    for (const k of platforms as SnsPlatform[])
      if (caption.length > SNS_MAX_TEXT[k])
        throw new BadRequestException(
          `${SNS_PLATFORMS[k]} 글은 ${SNS_MAX_TEXT[k].toLocaleString()}자까지예요 (지금 ${caption.length}자).`,
        );
  }

  async create(u: AuthUser, d: CreateSnsPostDto) {
    if (d.projectId) {
      const ok = await this.prisma.project.count({
        where: { id: d.projectId },
      });
      if (!ok) throw new BadRequestException('현장을 찾지 못했어요.');
    }
    await this.checkPhotos(d.photoIds, d.projectId);
    const platforms = [...new Set(d.platforms)];
    this.checkText(platforms, d.caption);
    const p = await this.prisma.snsPost.create({
      data: {
        projectId: d.projectId ?? null,
        platforms,
        caption: d.caption,
        photoIds: d.photoIds,
        by: u.id,
      },
    });
    await this.audit.log({
      actor: u,
      action: 'sns.create',
      target: 'SnsPost',
      targetId: p.id,
    });
    return { id: p.id };
  }

  async update(u: AuthUser, id: string, d: UpdateSnsPostDto) {
    const { p, state } = await this.one(id);
    if (!EDITABLE.includes(state))
      throw new BadRequestException(
        '승인 대기 · 예약 · 올린 게시물은 고칠 수 없어요.',
      );
    if (d.photoIds) await this.checkPhotos(d.photoIds, p.projectId);
    const platforms = d.platforms ? [...new Set(d.platforms)] : p.platforms;
    this.checkText(platforms, d.caption ?? p.caption);
    await this.prisma.snsPost.update({
      where: { id },
      data: {
        platforms,
        caption: d.caption,
        photoIds: d.photoIds,
        status: 'DRAFT',
        approvalId: null,
      },
    });
    await this.audit.log({
      actor: u,
      action: 'sns.update',
      target: 'SnsPost',
      targetId: id,
    });
    return { ok: true };
  }

  async remove(u: AuthUser, id: string) {
    const { state } = await this.one(id);
    if (state === 'PENDING' || state === 'SCHEDULED')
      throw new BadRequestException(
        '승인 대기 · 예약 중이에요. 먼저 요청을 거둬 주세요.',
      );
    await this.prisma.snsPost.delete({ where: { id } });
    await this.audit.log({
      actor: u,
      action: 'sns.remove',
      target: 'SnsPost',
      targetId: id,
    });
    return { ok: true };
  }

  /** 승인함에 올린다 (Meta 토큰이 있는 곳만) */
  async request(u: AuthUser, id: string, d: RequestSnsPostDto) {
    const { p, state } = await this.one(id);
    if (!EDITABLE.includes(state))
      throw new BadRequestException('이미 요청했거나 올린 게시물이에요.');
    const ready = await this.ready();
    const missing = (p.platforms as SnsPlatform[]).filter((k) => !ready[k]);
    if (missing.length)
      throw new BadRequestException(
        `${missing.map((k) => SNS_PLATFORMS[k]).join(' · ')} 계정이 아직 연결되지 않았어요. 연결 화면에서 연결하거나, 직접 올리고 '올렸어요'로 표시해 주세요.`,
      );
    const executeAt = d.executeAt ? new Date(d.executeAt) : undefined;
    if (executeAt && executeAt.getTime() < Date.now() - 60_000)
      throw new BadRequestException('예약 시각이 지났어요.');
    const first = p.caption.split('\n')[0].slice(0, 40);
    const a = await this.approvals.request({
      kind: 'sns.post',
      title: `${p.platforms.map((k) => SNS_PLATFORMS[k as SnsPlatform]).join(' · ')} 게시: ${first}`,
      payload: { postId: p.id, photos: p.photoIds.length, caption: p.caption },
      refType: 'SnsPost',
      refId: p.id,
      requestedBy: u.id,
      executeAt,
    });
    await this.prisma.snsPost.update({
      where: { id },
      data: { status: 'REQUESTED', approvalId: a.id },
    });
    return { ok: true };
  }

  /** 승인 대기 · 예약을 거둔다 */
  async withdraw(u: AuthUser, id: string) {
    const { p, a, state } = await this.one(id);
    if (!a || (state !== 'PENDING' && state !== 'SCHEDULED'))
      throw new BadRequestException('거둘 요청이 없어요.');
    const res = await this.prisma.approval.updateMany({
      where: { id: a.id, status: { in: ['PENDING', 'APPROVED'] } },
      data: {
        status: 'REJECTED',
        reason: '요청한 사람이 거둠',
        decidedBy: u.id,
        decidedAt: new Date(),
      },
    });
    if (!res.count) throw new BadRequestException('이미 실행됐어요.');
    await this.prisma.snsPost.update({
      where: { id: p.id },
      data: { status: 'DRAFT', approvalId: null },
    });
    await this.audit.log({
      actor: u,
      action: 'sns.withdraw',
      target: 'SnsPost',
      targetId: id,
    });
    return { ok: true };
  }

  /** 직접 올리고 표시 */
  async markPosted(u: AuthUser, id: string, d: MarkPostedDto) {
    const { p, state } = await this.one(id);
    if (state === 'POSTED')
      throw new BadRequestException('이미 올린 게시물이에요.');
    if (state === 'PENDING' || state === 'SCHEDULED')
      throw new BadRequestException(
        '승인 대기 · 예약 중이에요. 먼저 요청을 거둬 주세요.',
      );
    await this.prisma.snsPost.update({
      where: { id },
      data: {
        status: 'POSTED',
        manual: true,
        postedAt: new Date(),
        links: { ...((p.links ?? {}) as Links), ...d },
      },
    });
    await this.audit.log({
      actor: u,
      action: 'sns.posted',
      target: 'SnsPost',
      targetId: id,
    });
    return { ok: true };
  }

  /** 승인함 실행기: Meta 에 올린다 */
  private async publish(a: Approval) {
    // 승인함에서 payload 를 고칠 수 있으니, 고칠 수 없는 refId 로 찾고 그 게시물의 요청이 맞는지 본다
    const postId = a.refType === 'SnsPost' ? a.refId : null;
    const p = postId
      ? await this.prisma.snsPost.findUnique({ where: { id: postId } })
      : null;
    if (!p) throw new Error('게시물이 지워졌어요.');
    if (p.approvalId !== a.id)
      throw new Error(
        '이 게시물의 요청이 아니에요 (다시 요청됐거나 거둬졌어요).',
      );
    if (p.status === 'POSTED') return { skipped: true };
    const photos = await this.prisma.sitePhoto.findMany({
      where: { id: { in: p.photoIds } },
      include: { file: { select: { id: true, key: true } } },
    });
    const urls = await this.files.urls(photos.map((x) => x.file));
    const byId = new Map(photos.map((x) => [x.id, urls[x.file.id]]));
    const images = p.photoIds.map((id) => byId.get(id));
    if (!images.length || images.some((x) => !x))
      throw new Error(
        '사진 주소를 만들지 못했어요 (사진이 지워졌거나 저장소 설정 확인).',
      );
    const links: Links = { ...((p.links ?? {}) as Links) };
    for (const k of p.platforms as SnsPlatform[]) {
      if (k in links) continue; // 지난 실행에서 이미 올라감
      const ch = k === 'instagram' ? 'ig' : 'th';
      const cred = await this.meta.cred(ch);
      if (!cred)
        throw new Error(
          `${SNS_PLATFORMS[k]} 계정이 연결되지 않았어요. 연결 화면에서 연결해 주세요.`,
        );
      let r: { permalink: string | null };
      try {
        r =
          k === 'instagram'
            ? await postInstagram(cred, images as string[], p.caption)
            : await postThreads(cred, images as string[], p.caption);
      } catch (e) {
        const msg = (e as Error).message;
        if (isTokenError(msg)) {
          await this.meta.flag(ch, `게시 실패 (다시 연결 필요): ${msg}`);
          throw new Error(
            `${SNS_PLATFORMS[k]} 로그인이 만료됐어요. 연결 화면에서 다시 연결해 주세요. (${msg})`,
          );
        }
        throw e;
      }
      await this.meta.flag(ch, null);
      links[k] = r.permalink;
      await this.prisma.snsPost.update({
        where: { id: p.id },
        data: { links: links },
      });
    }
    await this.prisma.snsPost.update({
      where: { id: p.id },
      data: { status: 'POSTED', postedAt: new Date() },
    });
    return links as Prisma.InputJsonValue;
  }
}
