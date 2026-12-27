import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  DEDUCTIBLE,
  purchaseEvidenceOf,
  salesEvidenceOf,
  vatQuarter,
  vatSplit,
} from '@the-besir/shared';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';

const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const day = (v: string) => new Date(`${v.slice(0, 10)}T00:00:00Z`);
const kstToday = () =>
  new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
/** 현금영수증 의무 발행 기준 (VAT 포함 10만 원 이상 현금 · 계좌이체) */
const CASH_RECEIPT_MIN = 100_000;

/**
 * 세금계산서 · 부가세 정리 (수금 · 손익 '부가세' 탭, 메뉴 fin · 원가 권한).
 * 매출 = 입금(입금일 기준), 매입 = 발주 완료 이후 지출(지출일 기준). 금액은 VAT 포함이라 공급가 · 세액으로 나눈다.
 * 증빙이 빠진 매출 · 확인 안 된 매입을 골라 보이고, 신고 참고용 예상 세액을 낸다(실제 신고는 세무사 확인).
 */
@Injectable()
export class VatService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async quarter(year: number, q: number) {
    if (
      !Number.isInteger(year) ||
      year < 2000 ||
      year > 2100 ||
      ![1, 2, 3, 4].includes(q)
    )
      throw new BadRequestException('연도와 분기(1~4)를 골라 주세요.');
    const r = vatQuarter(year, q);
    const [pays, exps] = await Promise.all([
      this.prisma.payment.findMany({
        where: { paidAt: { gte: day(r.from), lte: day(r.to) } },
        orderBy: [{ paidAt: 'asc' }, { createdAt: 'asc' }],
        select: {
          id: true,
          amount: true,
          paidAt: true,
          method: true,
          memo: true,
          evidence: true,
          evidenceNo: true,
          evidenceOn: true,
          milestone: { select: { label: true } },
          project: {
            select: { id: true, name: true, lead: { select: { name: true } } },
          },
        },
      }),
      this.prisma.expense.findMany({
        where: {
          status: { not: 'REQUESTED' },
          date: { gte: day(r.from), lte: day(r.to) },
        },
        orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
        select: {
          id: true,
          date: true,
          trade: true,
          item: true,
          amount: true,
          status: true,
          method: true,
          evidence: true,
          project: { select: { id: true, name: true } },
          vendor: { select: { name: true } },
          files: { select: { kind: true } },
        },
      }),
    ]);

    const sales = pays.map((p) => {
      const ev = salesEvidenceOf(p.evidence, p.method);
      return {
        id: p.id,
        date: iso(p.paidAt)!,
        project: p.project,
        customer: p.project.lead?.name ?? null,
        label: p.milestone?.label ?? null,
        method: p.method,
        amount: p.amount,
        ...vatSplit(p.amount),
        evidence: ev,
        evidenceSet: !!p.evidence,
        evidenceNo: p.evidenceNo,
        evidenceOn: iso(p.evidenceOn),
        // 증빙이 없거나 '발행 안 함'인데 10만 원 이상 현금성 입금이면 놓친 것
        missing:
          !ev ||
          (ev === 'NONE' &&
            p.method !== '카드' &&
            p.amount >= CASH_RECEIPT_MIN),
      };
    });
    const purchases = exps.map((e) => {
      const ev = purchaseEvidenceOf(
        e.evidence,
        e.method,
        e.files.map((f) => f.kind),
      );
      return {
        id: e.id,
        date: iso(e.date)!,
        // 사무실 지출은 현장이 없다 (화면은 이름만 쓴다)
        project: e.project ?? { id: '', name: '사무실' },
        vendor: e.vendor?.name ?? null,
        trade: e.trade,
        item: e.item,
        status: e.status,
        method: e.method,
        amount: e.amount,
        ...vatSplit(e.amount),
        evidence: ev,
        evidenceSet: !!e.evidence,
        hasTaxFile: e.files.some((f) => f.kind === '세금계산서'),
        deductible: !!ev && DEDUCTIBLE.includes(ev),
        missing: !ev,
      };
    });

    const by = <
      T extends {
        evidence: string | null;
        amount: number;
        supply: number;
        vat: number;
      },
    >(
      rows: T[],
    ) => {
      const m: Record<
        string,
        { count: number; amount: number; supply: number; vat: number }
      > = {};
      for (const x of rows) {
        const k = x.evidence ?? 'MISSING';
        const g = (m[k] ??= { count: 0, amount: 0, supply: 0, vat: 0 });
        g.count++;
        g.amount += x.amount;
        g.supply += x.supply;
        g.vat += x.vat;
      }
      return m;
    };
    const salesVat = sales.reduce((a, x) => a + x.vat, 0);
    const inputVat = purchases
      .filter((x) => x.deductible)
      .reduce((a, x) => a + x.vat, 0);
    // 인건비(출역)는 부가세가 없어 따로 알려만 준다
    const labor = await this.prisma.payDay.findMany({
      where: { date: { gte: day(r.from), lte: day(r.to) } },
      select: { units: true, rate: true },
    });
    return {
      year,
      q,
      ...r,
      today: kstToday(),
      sales,
      purchases,
      salesBy: by(sales),
      purchaseBy: by(purchases),
      totals: {
        sales: sales.reduce((a, x) => a + x.amount, 0),
        salesSupply: sales.reduce((a, x) => a + x.supply, 0),
        salesVat,
        purchases: purchases.reduce((a, x) => a + x.amount, 0),
        deductible: purchases
          .filter((x) => x.deductible)
          .reduce((a, x) => a + x.amount, 0),
        inputVat,
        /** 공제 못 받는 매입의 세액 (증빙을 챙기면 줄일 수 있는 돈) */
        lostVat: purchases
          .filter((x) => !x.deductible)
          .reduce((a, x) => a + x.vat, 0),
        payable: salesVat - inputVat,
        salesMissing: sales.filter((x) => x.missing).length,
        purchaseMissing: purchases.filter((x) => x.missing).length,
        labor: labor.reduce((a, x) => a + Math.round(x.units * x.rate), 0),
      },
    };
  }

  async setSales(
    u: AuthUser,
    id: string,
    d: { evidence: string | null; evidenceNo?: string; evidenceOn?: string },
  ) {
    const p = await this.prisma.payment.findUnique({ where: { id } });
    if (!p) throw new NotFoundException('입금 기록을 찾지 못했어요.');
    await this.prisma.payment.update({
      where: { id },
      data: {
        evidence: d.evidence,
        evidenceNo:
          d.evidenceNo === undefined ? undefined : d.evidenceNo.trim() || null,
        evidenceOn:
          d.evidenceOn === undefined
            ? d.evidence && !p.evidenceOn
              ? day(kstToday())
              : undefined
            : d.evidenceOn
              ? day(d.evidenceOn)
              : null,
      },
    });
    await this.audit.log({
      actor: u,
      action: 'vat.sales',
      target: 'Payment',
      targetId: id,
      diff: { from: p.evidence, to: d.evidence, no: d.evidenceNo },
    });
    return { ok: true };
  }

  async setPurchase(u: AuthUser, id: string, evidence: string | null) {
    const e = await this.prisma.expense.findUnique({
      where: { id },
      select: { evidence: true },
    });
    if (!e) throw new NotFoundException('지출을 찾지 못했어요.');
    await this.prisma.expense.update({ where: { id }, data: { evidence } });
    await this.audit.log({
      actor: u,
      action: 'vat.purchase',
      target: 'Expense',
      targetId: id,
      diff: { from: e.evidence, to: evidence },
    });
    return { ok: true };
  }
}
