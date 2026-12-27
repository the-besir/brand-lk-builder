import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { HomeNotice } from '@prisma/client';
import { AuditService } from '../../audit/audit.service';
import type { AuthUser } from '../../auth/auth.types';
import { PrismaService } from '../../prisma/prisma.service';
import { day, iso, isBoss, kstToday } from '../work-lib';
import type { HomeFeedbackDto, HomeNoticeDto } from './home.dto';
import { pickNotice } from './home.logic';
import { staffOnly } from './home.service';

const shape = (n: HomeNotice) => ({
  id: n.id,
  title: n.title,
  body: n.body,
  startsOn: n.startsOn ? iso(n.startsOn) : null,
  endsOn: n.endsOn ? iso(n.endsOn) : null,
  active: n.active,
  at: n.createdAt.toISOString(),
});

/** 공지(모든 화면 맨 위 띠)와 피드백 */
@Injectable()
export class HomeNoticeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /* ───────── 공지 ───────── */

  /** 지금 나에게 보일 공지 하나 */
  async current(u: AuthUser) {
    staffOnly(u);
    const today = kstToday();
    const [rows, gone] = await Promise.all([
      this.prisma.homeNotice.findMany({
        where: { active: true },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
      this.prisma.homeNoticeDismiss.findMany({
        where: { userId: u.id },
        select: { noticeId: true },
      }),
    ]);
    const n = pickNotice(
      rows.map((r) => ({ ...shape(r), createdAt: r.createdAt, row: r })),
      new Set(gone.map((g) => g.noticeId)),
      today,
    );
    return { notice: n ? shape(n.row) : null };
  }

  /** 다시 보지 않기. 다음에 보일 공지를 돌려준다 */
  async dismiss(u: AuthUser, id: string) {
    staffOnly(u);
    const n = await this.prisma.homeNotice.findUnique({ where: { id } });
    if (!n) throw new NotFoundException('공지를 찾지 못했어요.');
    await this.prisma.homeNoticeDismiss.upsert({
      where: { noticeId_userId: { noticeId: id, userId: u.id } },
      create: { noticeId: id, userId: u.id },
      update: {},
    });
    return this.current(u);
  }

  async list() {
    const rows = await this.prisma.homeNotice.findMany({
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return rows.map(shape);
  }

  private data(d: HomeNoticeDto) {
    const startsOn = d.startsOn ? d.startsOn.slice(0, 10) : null;
    const endsOn = d.endsOn ? d.endsOn.slice(0, 10) : null;
    if (startsOn && endsOn && endsOn < startsOn)
      throw new BadRequestException('끝나는 날이 시작하는 날보다 빨라요.');
    const title = d.title.trim();
    if (!title) throw new BadRequestException('공지 제목을 적어 주세요.');
    return {
      title,
      body: d.body?.trim() ?? '',
      startsOn: startsOn ? day(startsOn) : null,
      endsOn: endsOn ? day(endsOn) : null,
      active: d.active ?? true,
    };
  }

  async create(u: AuthUser, d: HomeNoticeDto) {
    const n = await this.prisma.homeNotice.create({
      data: { ...this.data(d), by: u.id },
    });
    await this.audit.log({
      actor: u,
      action: 'notice.create',
      target: 'HomeNotice',
      targetId: n.id,
    });
    return this.list();
  }

  /** 고치면 내용이 바뀌었으니 닫았던 사람에게도 다시 보인다 */
  async update(u: AuthUser, id: string, d: HomeNoticeDto) {
    const n = await this.prisma.homeNotice.findUnique({ where: { id } });
    if (!n) throw new NotFoundException('공지를 찾지 못했어요.');
    const data = this.data(d);
    const changed = data.title !== n.title || data.body !== n.body;
    await this.prisma.$transaction([
      this.prisma.homeNotice.update({ where: { id }, data }),
      ...(changed
        ? [
            this.prisma.homeNoticeDismiss.deleteMany({
              where: { noticeId: id },
            }),
          ]
        : []),
    ]);
    await this.audit.log({
      actor: u,
      action: 'notice.update',
      target: 'HomeNotice',
      targetId: id,
    });
    return this.list();
  }

  async remove(u: AuthUser, id: string) {
    const n = await this.prisma.homeNotice.findUnique({ where: { id } });
    if (!n) throw new NotFoundException('공지를 찾지 못했어요.');
    await this.prisma.$transaction([
      this.prisma.homeNoticeDismiss.deleteMany({ where: { noticeId: id } }),
      this.prisma.homeNotice.delete({ where: { id } }),
    ]);
    await this.audit.log({
      actor: u,
      action: 'notice.delete',
      target: 'HomeNotice',
      targetId: id,
      diff: { title: n.title },
    });
    return this.list();
  }

  /* ───────── 피드백 ───────── */

  /** 내 글 · 공개 글. 대표 · 운영자는 비공개 글도 본다 */
  async feedback(u: AuthUser) {
    const rows = await this.prisma.homeFeedback.findMany({
      where: isBoss(u) ? {} : { OR: [{ by: u.id }, { shared: true }] },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    const ids = rows.map((r) => r.id);
    const [counts, mine] = await Promise.all([
      this.prisma.homeFeedbackLike.groupBy({
        by: ['feedbackId'],
        where: { feedbackId: { in: ids } },
        _count: { _all: true },
      }),
      this.prisma.homeFeedbackLike.findMany({
        where: { feedbackId: { in: ids }, userId: u.id },
        select: { feedbackId: true },
      }),
    ]);
    const count = new Map(counts.map((c) => [c.feedbackId, c._count._all]));
    const liked = new Set(mine.map((m) => m.feedbackId));
    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      content: r.content,
      mine: r.by === u.id,
      shared: r.shared,
      at: r.createdAt.toISOString(),
      liked: liked.has(r.id),
      count: count.get(r.id) ?? 0,
    }));
  }

  async addFeedback(u: AuthUser, d: HomeFeedbackDto) {
    const title = d.title.trim();
    const content = d.content.trim();
    if (!title || !content)
      throw new BadRequestException('제목과 내용을 적어 주세요.');
    const r = await this.prisma.homeFeedback.create({
      data: { title, content, shared: d.shared ?? false, by: u.id },
    });
    await this.audit.log({
      actor: u,
      action: 'feedback.create',
      target: 'HomeFeedback',
      targetId: r.id,
    });
    return { id: r.id };
  }

  /** 공감 켜고 끄기 (공개 글만) */
  async like(u: AuthUser, id: string, on: boolean) {
    const r = await this.prisma.homeFeedback.findUnique({ where: { id } });
    if (!r || (!r.shared && r.by !== u.id && !isBoss(u)))
      throw new NotFoundException('피드백을 찾지 못했어요.');
    if (!r.shared)
      throw new BadRequestException('공개한 피드백에만 공감할 수 있어요.');
    if (on)
      await this.prisma.homeFeedbackLike.upsert({
        where: { feedbackId_userId: { feedbackId: id, userId: u.id } },
        create: { feedbackId: id, userId: u.id },
        update: {},
      });
    else
      await this.prisma.homeFeedbackLike.deleteMany({
        where: { feedbackId: id, userId: u.id },
      });
    const count = await this.prisma.homeFeedbackLike.count({
      where: { feedbackId: id },
    });
    return { liked: on, count };
  }
}
