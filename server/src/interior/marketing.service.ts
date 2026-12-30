import { BadRequestException, Injectable } from '@nestjs/common';
import { LEAD_SOURCES, RETIRED_LEAD_SOURCES } from '@the-besir/shared';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import type { SetSpendDto } from './marketing.dto';

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const kstMonth = () =>
  new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 7);
const day = (v: string) => new Date(`${v}T00:00:00Z`);
function addMonths(m: string, n: number) {
  const d = day(`${m}-01`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 7);
}
/** 상담 단계 순서. 보류(ON_HOLD)는 단계가 아니다 */
const STAGE = { NEW: 0, APPOINTMENT: 1, SURVEY: 2, QUOTED: 3, CONTRACTED: 4 };
const rank = (s: string | null | undefined) =>
  s && s in STAGE ? STAGE[s as keyof typeof STAGE] : -1;

export interface MarketingRow {
  channel: string;
  leads: number;
  consulted: number; // 상담 예약 이상
  quoted: number; // 견적 발송 이상
  contracted: number;
  contractAmount: number;
  spend: number;
}

/**
 * 마케팅 대시보드 (메뉴 mkt).
 * - 기간 안에 들어온 문의를 채널(Lead.source)별로 묶어, 그 문의들이 어디까지 갔는지 본다(코호트).
 *   단계는 지금 상태와 상태 변경 이력 중 가장 멀리 간 곳. 보류된 문의도 그 전에 견적까지 갔으면 견적으로 센다.
 *   계약은 현장으로 넘어갔거나 '계약' 상태까지 간 문의, 계약액은 그 문의에서 나온 현장들의 계약 금액 합.
 * - 지금 쓰지 않는 채널(RETIRED_LEAD_SOURCES)로 적힌 문의는 '기타'로 묶고, 그 채널 광고비는 합계에서 뺀다.
 * - 광고비는 달 · 채널마다 직접 넣는다. 문의당 = 광고비 ÷ 문의, 계약당 = 광고비 ÷ 계약, 배수 = 계약액 ÷ 광고비.
 */
@Injectable()
export class MarketingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async overview(fromQ?: string, toQ?: string) {
    const to = toQ ?? kstMonth();
    const from = fromQ ?? addMonths(to, -5);
    if (!MONTH.test(from) || !MONTH.test(to) || from > to)
      throw new BadRequestException(
        '기간은 YYYY-MM 으로, 시작이 끝보다 앞서게 주세요.',
      );
    const months: string[] = [];
    for (let m = from; m <= to; m = addMonths(m, 1)) months.push(m);
    if (months.length > 24)
      throw new BadRequestException('기간은 24개월까지 볼 수 있어요.');

    const [leads, spends] = await Promise.all([
      this.prisma.lead.findMany({
        where: {
          receivedAt: {
            gte: day(`${from}-01`),
            lt: day(`${addMonths(to, 1)}-01`),
          },
        },
        select: {
          source: true,
          status: true,
          receivedAt: true,
          events: { where: { kind: 'status' }, select: { to: true } },
          projects: { select: { contractAmount: true } },
        },
      }),
      this.prisma.adSpend.findMany({
        where: { month: { gte: from, lte: to } },
        orderBy: [{ month: 'asc' }, { channel: 'asc' }],
      }),
    ]);

    const empty = (channel: string): MarketingRow => ({
      channel,
      leads: 0,
      consulted: 0,
      quoted: 0,
      contracted: 0,
      contractAmount: 0,
      spend: 0,
    });
    const byCh = new Map<string, MarketingRow>(
      LEAD_SOURCES.map((c) => [c, empty(c)]),
    );
    const byMonth = new Map(
      months.map((m) => [
        m,
        {
          month: m,
          leads: 0,
          contracted: 0,
          contractAmount: 0,
          spend: 0,
          byChannel: new Map<string, number>(),
        },
      ]),
    );
    const rowOf = (c: string) => {
      const k = byCh.has(c) ? c : '기타';
      return byCh.get(k)!;
    };

    for (const l of leads) {
      const top = Math.max(rank(l.status), ...l.events.map((e) => rank(e.to)));
      const contracted = l.projects.length > 0 || top >= STAGE.CONTRACTED;
      const amount = l.projects.reduce((a, p) => a + p.contractAmount, 0);
      const r = rowOf(l.source);
      r.leads++;
      if (contracted || top >= STAGE.APPOINTMENT) r.consulted++;
      if (contracted || top >= STAGE.QUOTED) r.quoted++;
      if (contracted) {
        r.contracted++;
        r.contractAmount += amount;
      }
      const m = byMonth.get(l.receivedAt.toISOString().slice(0, 7));
      if (m) {
        m.leads++;
        m.byChannel.set(r.channel, (m.byChannel.get(r.channel) ?? 0) + 1);
        if (contracted) {
          m.contracted++;
          m.contractAmount += amount;
        }
      }
    }
    for (const s of spends) {
      // 지금 안 쓰는 채널의 예전 광고비는 합계 · 문의당 비용에 넣지 않는다 (광고비 칸에서 0 으로 지우라고 안내)
      if ((RETIRED_LEAD_SOURCES as readonly string[]).includes(s.channel))
        continue;
      rowOf(s.channel).spend += s.amount;
      const m = byMonth.get(s.month);
      if (m) m.spend += s.amount;
    }

    const channels = [...byCh.values()]
      .filter((r) => r.leads || r.spend)
      .sort((a, b) => b.leads - a.leads || b.spend - a.spend);
    const total = channels.reduce(
      (a, r) => ({
        ...a,
        leads: a.leads + r.leads,
        consulted: a.consulted + r.consulted,
        quoted: a.quoted + r.quoted,
        contracted: a.contracted + r.contracted,
        contractAmount: a.contractAmount + r.contractAmount,
        spend: a.spend + r.spend,
      }),
      empty('합계'),
    );
    return {
      from,
      to,
      channels,
      total,
      months: [...byMonth.values()].map((m) => ({
        ...m,
        byChannel: Object.fromEntries(m.byChannel),
      })),
      spends: spends.map((s) => ({
        id: s.id,
        month: s.month,
        channel: s.channel,
        amount: s.amount,
        memo: s.memo,
      })),
    };
  }

  async setSpend(u: AuthUser, d: SetSpendDto) {
    if (
      d.amount > 0 &&
      (RETIRED_LEAD_SOURCES as readonly string[]).includes(d.channel)
    )
      throw new BadRequestException(
        `${d.channel}은 지금 쓰지 않는 채널이라 광고비를 지우기만 할 수 있어요.`,
      );
    const key = { month_channel: { month: d.month, channel: d.channel } };
    if (d.amount === 0) {
      await this.prisma.adSpend.deleteMany({
        where: { month: d.month, channel: d.channel },
      });
    } else {
      await this.prisma.adSpend.upsert({
        where: key,
        create: {
          month: d.month,
          channel: d.channel,
          amount: d.amount,
          memo: d.memo?.trim() || null,
          by: u.id,
        },
        update: { amount: d.amount, memo: d.memo?.trim() || null, by: u.id },
      });
    }
    await this.audit.log({
      actor: u,
      action: 'mkt.spend.set',
      target: 'AdSpend',
      targetId: `${d.month}:${d.channel}`,
      diff: { amount: d.amount },
    });
    return { ok: true };
  }
}
