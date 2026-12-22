import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PayDay, PayWorker, Prisma } from '@prisma/client';
import { dailyWageTax, freelancerTax } from '@the-besir/shared';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import { decryptField, encryptField, normalizePhone } from '../common/crypto';
import { PrismaService } from '../prisma/prisma.service';
import { BudgetService } from './budget.service';
import type {
  CreateWorkerDto,
  SetDayDto,
  UpdateStubDto,
  UpdateWorkerDto,
} from './pay.dto';

const day = (v: string) => new Date(`${v.slice(0, 10)}T00:00:00Z`);
const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const kstToday = () =>
  new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
function monthRange(month: string) {
  if (!MONTH.test(month))
    throw new BadRequestException('달은 YYYY-MM 으로 주세요.');
  const from = day(`${month}-01`);
  const to = new Date(from);
  to.setUTCMonth(to.getUTCMonth() + 1);
  return { from, to };
}
const dayAmount = (d: Pick<PayDay, 'units' | 'rate'>) =>
  Math.round(d.units * d.rate);

/**
 * 급여 관리 (메뉴 pay, 원가 메뉴라 원가 열람 권한이 있어야 들어온다).
 * - 사람: 직원(월급) · 현장 인력(일당). 연락처 · 계좌 암호화
 * - 출역표: 사람 × 날짜 한 칸(1 · 0.5), 현장에 붙이면 그 현장 손익의 인건비
 * - 월 정산: 기본(월급 또는 일당 × 출역) + 수당 − 공제 = 실지급. 공제 제안값은 일용근로소득세 또는 3.3%
 *   4대보험 · 간이세액은 회사마다 달라 직접 넣는다(제안값은 세무사 확인용)
 */
@Injectable()
export class PayService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly budget: BudgetService,
  ) {}

  /* ── 사람 ── */

  private workerView(w: PayWorker) {
    const { phoneEnc, bankAccountEnc, ...rest } = w;
    return {
      ...rest,
      phone: decryptField(phoneEnc),
      bankAccount: decryptField(bankAccountEnc),
    };
  }

  async workers(all: boolean) {
    const rows = await this.prisma.payWorker.findMany({
      where: all ? {} : { active: true },
      orderBy: [{ active: 'desc' }, { kind: 'asc' }, { name: 'asc' }],
    });
    return rows.map((w) => this.workerView(w));
  }

  async createWorker(u: AuthUser, d: CreateWorkerDto) {
    const w = await this.prisma.payWorker.create({
      data: {
        name: d.name.trim(),
        kind: d.kind,
        trade: d.trade?.trim() || null,
        phoneEnc: d.phone ? encryptField(normalizePhone(d.phone)) : null,
        bankAccountEnc: d.bankAccount?.trim()
          ? encryptField(d.bankAccount.trim())
          : null,
        monthly: d.monthly ?? null,
        daily: d.daily ?? null,
        taxMode: d.taxMode ?? (d.kind === 'DAILY' ? 'DAILY_TAX' : 'NONE'),
        memo: d.memo?.trim() || null,
      },
    });
    await this.audit.log({
      actor: u,
      action: 'pay.worker.create',
      target: 'PayWorker',
      targetId: w.id,
      diff: { name: w.name, kind: w.kind },
    });
    return this.workerView(w);
  }

  async updateWorker(u: AuthUser, id: string, d: UpdateWorkerDto) {
    const before = await this.prisma.payWorker.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('사람을 찾지 못했어요.');
    const data: Prisma.PayWorkerUpdateInput = {
      name: d.name?.trim(),
      kind: d.kind,
      trade: d.trade === undefined ? undefined : d.trade?.trim() || null,
      monthly: d.monthly,
      daily: d.daily,
      taxMode: d.taxMode,
      memo: d.memo === undefined ? undefined : d.memo?.trim() || null,
      active: d.active,
    };
    if (d.phone !== undefined)
      data.phoneEnc = d.phone ? encryptField(normalizePhone(d.phone)) : null;
    if (d.bankAccount !== undefined)
      data.bankAccountEnc = d.bankAccount?.trim()
        ? encryptField(d.bankAccount.trim())
        : null;
    const w = await this.prisma.payWorker.update({ where: { id }, data });
    const { phone, bankAccount, ...rest } = d;
    await this.audit.log({
      actor: u,
      action: 'pay.worker.update',
      target: 'PayWorker',
      targetId: id,
      diff: {
        ...rest,
        ...(phone !== undefined ? { phone: '(변경)' } : {}),
        ...(bankAccount !== undefined ? { bankAccount: '(변경)' } : {}),
      },
    });
    return this.workerView(w);
  }

  /* ── 출역 ── */

  async days(month: string) {
    const { from, to } = monthRange(month);
    const rows = await this.prisma.payDay.findMany({
      where: { date: { gte: from, lt: to } },
      include: { project: { select: { id: true, name: true } } },
      orderBy: [{ date: 'asc' }],
    });
    return rows.map((d) => ({
      ...d,
      date: iso(d.date),
      amount: dayAmount(d),
    }));
  }

  /** 한 칸 정하기: 없으면 만들고, 있으면 바꾸고, units 0 이면 지운다. 지급 완료된 달은 못 바꾼다 */
  async setDay(u: AuthUser, d: SetDayDto) {
    const w = await this.prisma.payWorker.findUnique({
      where: { id: d.workerId },
    });
    if (!w) throw new NotFoundException('사람을 찾지 못했어요.');
    const date = day(d.date);
    const month = d.date.slice(0, 7);
    const paid = await this.prisma.payStub.findFirst({
      where: { workerId: w.id, month, status: 'PAID' },
      select: { id: true },
    });
    if (paid)
      throw new BadRequestException(
        `${w.name} 님 ${month} 급여는 지급 완료라 출역을 바꿀 수 없어요. 정산을 '정산 중'으로 되돌린 뒤 고쳐 주세요.`,
      );
    if (d.projectId) {
      const p = await this.prisma.project.findUnique({
        where: { id: d.projectId },
        select: { id: true },
      });
      if (!p) throw new NotFoundException('현장을 찾지 못했어요.');
    }
    const key = { workerId_date: { workerId: w.id, date } };
    const before = await this.prisma.payDay.findUnique({
      where: key,
      select: { projectId: true },
    });
    if (!d.units) {
      await this.prisma.payDay.deleteMany({ where: { workerId: w.id, date } });
    } else {
      const rate = d.rate ?? w.daily ?? 0;
      await this.prisma.payDay.upsert({
        where: key,
        create: {
          workerId: w.id,
          date,
          projectId: d.projectId || null,
          units: d.units,
          rate,
          memo: d.memo?.trim() || null,
          by: u.id,
        },
        update: {
          projectId:
            d.projectId === undefined ? undefined : d.projectId || null,
          units: d.units,
          rate: d.rate,
          memo: d.memo === undefined ? undefined : d.memo.trim() || null,
        },
      });
    }
    const after = await this.prisma.payDay.findUnique({
      where: key,
      select: { projectId: true },
    });
    for (const pid of new Set([before?.projectId, after?.projectId]))
      if (pid) await this.budget.check(pid);
    return this.days(month);
  }

  /* ── 월 정산 ── */

  /** 사람마다 이 달 기본급 · 출역 · 공제 제안값 */
  private async compute(month: string, workerIds?: string[]) {
    const { from, to } = monthRange(month);
    const [workers, days] = await Promise.all([
      this.prisma.payWorker.findMany({
        where: workerIds ? { id: { in: workerIds } } : { active: true },
      }),
      this.prisma.payDay.findMany({
        where: {
          date: { gte: from, lt: to },
          ...(workerIds ? { workerId: { in: workerIds } } : {}),
        },
      }),
    ]);
    return workers.map((w) => {
      const mine = days.filter((x) => x.workerId === w.id);
      const units = mine.reduce((a, x) => a + x.units, 0);
      const base =
        w.kind === 'MONTHLY'
          ? (w.monthly ?? 0)
          : mine.reduce((a, x) => a + dayAmount(x), 0);
      const tax =
        w.taxMode === 'DAILY_TAX'
          ? mine.reduce((a, x) => a + dailyWageTax(dayAmount(x)), 0)
          : w.taxMode === 'FREELANCER'
            ? freelancerTax(base)
            : 0;
      const note =
        w.taxMode === 'DAILY_TAX'
          ? '일용근로소득세 · 지방세'
          : w.taxMode === 'FREELANCER'
            ? '사업소득 3.3%'
            : null;
      return { worker: w, base, days: units, tax, note };
    });
  }

  async stubs(month: string) {
    monthRange(month);
    const [stubs, calc] = await Promise.all([
      this.prisma.payStub.findMany({
        where: { month },
        include: { worker: true },
        orderBy: { createdAt: 'asc' },
      }),
      this.compute(month),
    ]);
    const done = new Set(stubs.map((s) => s.workerId));
    return {
      month,
      stubs: stubs.map(({ worker, ...s }) => ({
        ...s,
        paidAt: iso(s.paidAt),
        worker: this.workerView(worker),
      })),
      /** 아직 정산을 안 만든 사람 (기본급이 있는 사람만) */
      pending: calc
        .filter((c) => !done.has(c.worker.id) && c.base > 0)
        .map((c) => ({
          worker: this.workerView(c.worker),
          base: c.base,
          days: c.days,
          tax: c.tax,
        })),
    };
  }

  /** 이 달 정산 만들기: 기본급이 있는 사람마다 '정산 중' 한 장 (이미 있으면 건너뜀) */
  async generate(u: AuthUser, month: string) {
    const calc = await this.compute(month);
    const have = new Set(
      (
        await this.prisma.payStub.findMany({
          where: { month },
          select: { workerId: true },
        })
      ).map((s) => s.workerId),
    );
    const data = calc
      .filter((c) => c.base > 0 && !have.has(c.worker.id))
      .map((c) => ({
        workerId: c.worker.id,
        month,
        base: c.base,
        days: c.days,
        deduction: c.tax,
        deductionNote: c.note,
        net: c.base - c.tax,
        by: u.id,
      }));
    if (data.length) await this.prisma.payStub.createMany({ data });
    await this.audit.log({
      actor: u,
      action: 'pay.generate',
      target: 'PayStub',
      targetId: month,
      diff: { month, added: data.length },
    });
    return this.stubs(month);
  }

  async updateStub(u: AuthUser, id: string, d: UpdateStubDto) {
    const s = await this.prisma.payStub.findUnique({ where: { id } });
    if (!s) throw new NotFoundException('정산을 찾지 못했어요.');
    const toDraft = d.status === 'DRAFT' && s.status === 'PAID';
    if (s.status === 'PAID' && !toDraft)
      throw new BadRequestException(
        "지급 완료된 정산이에요. 고치려면 '정산 중'으로 되돌려 주세요.",
      );
    let base = s.base;
    let days = s.days;
    let deduction = d.deduction ?? s.deduction;
    let deductionNote =
      d.deductionNote === undefined ? s.deductionNote : d.deductionNote;
    if (d.recalc) {
      const [c] = await this.compute(s.month, [s.workerId]);
      if (c) {
        base = c.base;
        days = c.days;
        if (d.deduction === undefined) {
          deduction = c.tax;
          deductionNote = c.note;
        }
      }
    }
    const extra = d.extra ?? s.extra;
    const net = base + extra - deduction;
    if (net < 0)
      throw new BadRequestException(
        '실지급이 0원보다 적어요. 공제를 확인해 주세요.',
      );
    const data: Prisma.PayStubUpdateInput = {
      base,
      days,
      extra,
      deduction,
      deductionNote,
      net,
      memo: d.memo === undefined ? undefined : d.memo?.trim() || null,
    };
    if (d.status === 'PAID' && s.status !== 'PAID') {
      data.status = 'PAID';
      data.paidAt = day(d.paidAt ?? kstToday());
      data.method = d.method ?? '계좌이체';
    } else if (toDraft) {
      data.status = 'DRAFT';
      data.paidAt = null;
      data.method = null;
    }
    await this.prisma.payStub.update({ where: { id }, data });
    await this.audit.log({
      actor: u,
      action: 'pay.stub.update',
      target: 'PayStub',
      targetId: id,
      diff: { ...d, net, from: s.status },
    });
    return this.stubs(s.month);
  }

  async removeStub(u: AuthUser, id: string) {
    const s = await this.prisma.payStub.findUnique({ where: { id } });
    if (!s) throw new NotFoundException('정산을 찾지 못했어요.');
    if (s.status === 'PAID')
      throw new BadRequestException('지급 완료된 정산은 지울 수 없어요.');
    await this.prisma.payStub.delete({ where: { id } });
    await this.audit.log({
      actor: u,
      action: 'pay.stub.delete',
      target: 'PayStub',
      targetId: id,
      diff: { month: s.month, workerId: s.workerId, net: s.net },
    });
    return this.stubs(s.month);
  }
}
