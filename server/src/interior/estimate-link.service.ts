import { Injectable, NotFoundException } from '@nestjs/common';
import { companyAccountLine } from '@the-besir/shared';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import {
  decryptField,
  encryptField,
  randomToken,
  sha256,
} from '../common/crypto';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { CompanyService } from './company.service';
import { DesignService } from './design.service';

const iso = (d: Date) => d.toISOString().slice(0, 10);

/**
 * 손님 견적 링크 (portal /e/:token, 로그인 없음). 견적 버전마다 링크 하나.
 * 손님에게는 줄의 공종 · 품명 · 규격 · 단위 · 수량 · 단가와 할인 · 비고 · 회사 정보만 준다(원가 · 내부 필드 없음).
 * 손님이 처음 열면 견적을 만든 사람에게 알린다.
 */
@Injectable()
export class EstimateLinkService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly company: CompanyService,
    private readonly designs: DesignService,
  ) {}

  url(token: string | null) {
    const base = process.env.PORTAL_URL?.replace(/\/$/, '');
    return base && token ? `${base}/e/${token}` : null;
  }

  /** 켜져 있으면 손님 주소. 문자 초안에 쓴다 */
  async liveUrl(estimateId: string) {
    const e = await this.prisma.estimate.findUnique({
      where: { id: estimateId },
      select: { linkOn: true, linkTokenEnc: true },
    });
    return e?.linkOn ? this.url(decryptField(e.linkTokenEnc)) : null;
  }

  async status(id: string) {
    const e = await this.prisma.estimate.findUnique({
      where: { id },
      select: {
        linkOn: true,
        linkTokenEnc: true,
        linkViews: true,
        linkViewedAt: true,
      },
    });
    if (!e) throw new NotFoundException('견적을 찾지 못했어요.');
    const token = decryptField(e.linkTokenEnc);
    return {
      on: e.linkOn,
      url: this.url(token),
      portal: !!process.env.PORTAL_URL,
      views: e.linkViews,
      viewedAt: e.linkViewedAt?.toISOString() ?? null,
    };
  }

  /** 켜기 · 끄기 · 새 링크. 처음 켤 때 링크가 없으면 만든다 */
  async update(
    u: AuthUser,
    id: string,
    d: { on?: boolean; regenerate?: boolean },
  ) {
    const e = await this.prisma.estimate.findUnique({
      where: { id },
      select: { no: true, linkTokenHash: true },
    });
    if (!e) throw new NotFoundException('견적을 찾지 못했어요.');
    const token =
      d.regenerate || (d.on && !e.linkTokenHash) ? randomToken() : null;
    await this.prisma.estimate.update({
      where: { id },
      data: {
        linkOn: d.on,
        ...(token
          ? {
              linkTokenHash: sha256(token),
              linkTokenEnc: encryptField(token),
              linkViews: 0,
              linkViewedAt: null,
            }
          : {}),
      },
    });
    await this.audit.log({
      actor: u,
      action: 'estimate.link',
      target: 'Estimate',
      targetId: id,
      diff: { no: e.no, on: d.on, regenerate: !!token },
    });
    return this.status(id);
  }

  /** 손님 화면. count=false 면 열람 횟수 · 첫 열람 알림을 남기지 않는다 */
  async view(token: string, count = true) {
    const e = await this.prisma.estimate.findUnique({
      where: { linkTokenHash: sha256(token) },
      select: {
        id: true,
        no: true,
        version: true,
        title: true,
        date: true,
        discountPct: true,
        memo: true,
        by: true,
        linkOn: true,
        linkViews: true,
        leadId: true,
        lead: { select: { name: true, address: true, areaPyeong: true } },
        items: {
          orderBy: { sort: 'asc' },
          select: {
            id: true,
            space: true,
            trade: true,
            name: true,
            spec: true,
            unit: true,
            qty: true,
            price: true,
          },
        },
      },
    });
    if (!e || !e.linkOn)
      throw new NotFoundException(
        '링크를 찾지 못했어요. 담당자에게 새 링크를 받아 주세요.',
      );
    if (count)
      await this.prisma.estimate.update({
        where: { id: e.id },
        data: { linkViews: { increment: 1 }, linkViewedAt: new Date() },
      });
    if (count && e.linkViews === 0 && e.by)
      await this.notifications
        .notifyUsers([e.by], {
          kind: 'estimate.viewed',
          title: `${e.lead.name}님이 견적서를 열어 봤어요`,
          body: `${e.no} ${e.title}`,
          link: `/lead?open=${e.leadId}`,
        })
        .catch(() => undefined);
    const co = await this.company.get();
    const author = e.by
      ? await this.prisma.user.findUnique({
          where: { id: e.by },
          select: { name: true },
        })
      : null;
    return {
      no: e.no,
      version: e.version,
      title: e.title,
      date: iso(e.date),
      validUntil: iso(new Date(e.date.getTime() + co.validDays * 86_400_000)),
      discountPct: e.discountPct,
      memo: e.memo,
      customer: e.lead.name,
      address: e.lead.address,
      areaPyeong: e.lead.areaPyeong,
      byName: author?.name ?? null,
      items: e.items,
      designs: await this.designs.forLink(e.leadId),
      company: {
        name: co.name,
        sub: co.sub,
        ceo: co.ceo,
        bizNo: co.bizNo,
        address: co.address,
        phone: co.phone,
        email: co.email,
        account: companyAccountLine(co),
        validDays: co.validDays,
        notes: co.estimateNotes,
      },
    };
  }
}
