import { Injectable } from '@nestjs/common';
import { LEAD_STATUS } from '@the-besir/shared';
import { PrismaService } from '../prisma/prisma.service';
import { CollectorService } from './collector.service';

/**
 * 오늘의집 메뉴 (ohou): 맥미니 수집기가 파트너센터에서 가져온 상담 신청과 가져오기 상태.
 * 상담 신청은 문의 · 상담(source 오늘의집)으로 들어가고, 여기서는 가져온 기록(LeadEvent kind 'ohou')으로 모아 본다.
 */
@Injectable()
export class OhouService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly collector: CollectorService,
  ) {}

  async overview() {
    const monthStart = new Date(
      `${new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 7)}-01T00:00:00+09:00`,
    );
    const [account, last, lastOk, pending, events, month] = await Promise.all([
      this.prisma.externalAccount.findUnique({
        where: { kind_scope: { kind: 'ohou', scope: 'company' } },
      }),
      this.prisma.job.findFirst({
        where: { kind: 'ohou.inquiries', status: { in: ['DONE', 'FAILED'] } },
        orderBy: { finishedAt: 'desc' },
        select: { status: true, finishedAt: true, error: true, result: true },
      }),
      this.prisma.job.findFirst({
        where: { kind: 'ohou.inquiries', status: 'DONE' },
        orderBy: { finishedAt: 'desc' },
        select: { finishedAt: true },
      }),
      this.prisma.job.count({
        where: {
          kind: 'ohou.inquiries',
          status: { in: ['QUEUED', 'LEASED', 'RUNNING'] },
        },
      }),
      this.prisma.leadEvent.findMany({
        where: { kind: 'ohou' },
        orderBy: { at: 'desc' },
        take: 100,
        include: {
          lead: {
            select: {
              id: true,
              name: true,
              status: true,
              receivedAt: true,
              areaPyeong: true,
              budget: true,
              address: true,
              phoneEnc: true,
              externalRef: true,
              manager: { select: { name: true } },
            },
          },
        },
      }),
      this.prisma.leadEvent.count({
        where: { kind: 'ohou', at: { gte: monthStart } },
      }),
    ]);
    const found = (r: unknown) => {
      const l = (r as { inquiries?: unknown } | null)?.inquiries;
      return Array.isArray(l) ? l.length : null;
    };
    return {
      account: {
        status: account?.status ?? 'not_set',
        username: account?.username ?? null,
        message: account?.message ?? null,
        checkedAt: account?.checkedAt?.toISOString() ?? null,
        hasLogin: !!account?.secret,
      },
      collector: !!process.env.COLLECTOR_TOKEN,
      pending: pending > 0,
      last: last
        ? {
            ok: last.status === 'DONE',
            at: last.finishedAt?.toISOString() ?? null,
            error: last.status === 'FAILED' ? (last.error ?? null) : null,
            found: last.status === 'DONE' ? found(last.result) : null,
          }
        : null,
      lastOkAt: lastOk?.finishedAt?.toISOString() ?? null,
      month,
      items: events.map((e) => {
        const ref = (e.lead.externalRef as { ohou?: { id?: string } } | null)
          ?.ohou?.id;
        return {
          ref: e.from,
          fetchedAt: e.at.toISOString(),
          // 같은 번호로 이미 있던 문의에 상담 기록으로 붙인 것
          merged: ref !== e.from,
          lead: {
            id: e.lead.id,
            name: e.lead.name,
            status: e.lead.status,
            statusLabel: LEAD_STATUS[e.lead.status] ?? e.lead.status,
            receivedAt: e.lead.receivedAt.toISOString().slice(0, 10),
            areaPyeong: e.lead.areaPyeong,
            budget: e.lead.budget,
            address: e.lead.address,
            hasPhone: !!e.lead.phoneEnc,
            manager: e.lead.manager?.name ?? null,
          },
        };
      }),
    };
  }

  /** 지금 한 번 가져오기 (시간대와 관계없이). 이미 맡긴 일이 있으면 그대로 */
  async fetchNow() {
    const job = await this.collector.ohouNow();
    return { queued: !!job };
  }
}
