import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PAYMENT_METHODS, SALES_EVIDENCE_KEYS } from '@the-besir/shared';
import { AuditService } from '../../audit/audit.service';
import type { AuthUser } from '../../auth/auth.types';
import { PrismaService } from '../../prisma/prisma.service';
import { day, kstToday, WorkLib } from '../work-lib';
import { DealStore } from './deal-store';
import type { MoneyAmountDto, MoneyPlanDto } from './deal.dto';

export interface MoneyState {
  /** 직접 정한 부가세. 키가 없으면 합계에서 계산, null 이면 부가세 없는 계약 */
  vat?: number | null;
  memos: { id: string; text: string; at: string; by: string }[];
  plan: Record<
    string,
    { method?: string; evidence?: string; issued?: boolean }
  >;
  /** 동그라미로 적은 입금 (회차 id → 입금 id). 이것만 동그라미로 되돌릴 수 있다 */
  checks: Record<string, string>;
  /** 고객 페이지에서 내린 변경 공사 */
  hiddenChanges: string[];
}
const EMPTY: MoneyState = {
  memos: [],
  plan: {},
  checks: {},
  hiddenChanges: [],
};

/** 합계 · 공급가 · 부가세. 부가세를 따로 안 정했으면 합계 ÷ 1.1 로 나눈다 */
export function splitAmount(total: number, vat?: number | null) {
  if (vat === null) return { total, supply: total, vat: null, custom: true };
  const auto = total - Math.round(total / 1.1);
  const v = vat ?? auto;
  return {
    total,
    supply: total - v,
    vat: v,
    custom: vat !== undefined && vat !== auto,
  };
}

const LABEL: Record<string, string> = {
  'deal.money.amount': '계약 금액',
  'deal.money.toggle': '받음 표시',
  'deal.money.untoggle': '받음 되돌림',
  'deal.money.sort': '회차 순서',
  'deal.money.plan': '받는 방식 · 증빙',
  'deal.money.memo': '메모',
  'deal.money.changes': '변경 공사 공개',
  'deal.quote.state': '견적 상태',
};

/**
 * 프로젝트 > 거래 > 계약 금액 · 수금 (메뉴 proj). 회차 · 입금 자체는 기존 billing API 를 쓰고,
 * 여기서는 계약 금액(공급가 · 부가세) · 회차별 받는 방식 · 동그라미 입금 · 메모 · 이력을 다룬다.
 * 모든 쓰기는 바뀐 Money 를 통째로 돌려준다.
 */
@Injectable()
export class DealMoneyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly store: DealStore,
    private readonly lib: WorkLib,
  ) {}

  private async state(projectId: string): Promise<MoneyState> {
    const s = await this.store.field<Partial<MoneyState>>(
      projectId,
      'money',
      {},
    );
    return { ...EMPTY, ...s };
  }

  private save(projectId: string, s: MoneyState) {
    return this.store.setField(projectId, 'money', s);
  }

  /** 다른 묶음(고객 페이지)이 읽는 '내린 변경 공사' */
  async hiddenChanges(projectId: string) {
    return (await this.state(projectId)).hiddenChanges;
  }

  async get(projectId: string) {
    await this.lib.project(projectId);
    const [p, s, logs] = await Promise.all([
      this.prisma.project.findUnique({
        where: { id: projectId },
        select: { contractAmount: true },
      }),
      this.state(projectId),
      this.prisma.auditLog.findMany({
        where: {
          targetId: projectId,
          action: { in: Object.keys(LABEL) },
        },
        orderBy: { createdAt: 'desc' },
        take: 50,
        select: {
          id: true,
          action: true,
          userId: true,
          createdAt: true,
          diff: true,
        },
      }),
    ]);
    const names = await this.lib.names(logs.map((l) => l.userId));
    return {
      ...splitAmount(p?.contractAmount ?? 0, s.vat),
      memos: s.memos,
      plan: s.plan,
      checks: s.checks,
      hiddenChanges: s.hiddenChanges,
      history: logs.map((l) => ({
        id: l.id,
        action: l.action,
        by: l.userId ? (names[l.userId] ?? null) : null,
        at: l.createdAt.toISOString(),
        label: LABEL[l.action] ?? null,
        diff: l.diff,
      })),
    };
  }

  private log(u: AuthUser, projectId: string, action: string, diff: object) {
    return this.audit.log({
      actor: u,
      action,
      target: 'Project',
      targetId: projectId,
      diff: diff,
    });
  }

  /** 계약 금액 · 부가세. 회차 금액은 그대로 두고, 수금 탭의 '다시 나누기' 안내(gap)로 맞춘다 */
  async amount(u: AuthUser, projectId: string, d: MoneyAmountDto) {
    await this.lib.project(projectId);
    if (d.vat !== null && d.vat > d.total)
      throw new BadRequestException('부가세가 합계보다 클 수 없어요.');
    const p = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: { contractAmount: true },
    });
    const s = await this.state(projectId);
    const auto = d.total - Math.round(d.total / 1.1);
    s.vat = d.vat === null ? null : d.vat === auto ? undefined : d.vat;
    await this.prisma.project.update({
      where: { id: projectId },
      data: { contractAmount: d.total },
    });
    await this.save(projectId, s);
    await this.log(u, projectId, 'deal.money.amount', {
      from: p?.contractAmount ?? 0,
      to: d.total,
      vat: d.vat,
    });
    return this.get(projectId);
  }

  /** 동그라미: 남은 금액을 오늘 받은 것으로 적는다. 동그라미로 적은 입금이 있으면 그것을 지워 되돌린다 */
  async toggle(u: AuthUser, projectId: string, mid: string, left?: number) {
    await this.lib.project(projectId);
    const m = await this.prisma.paymentMilestone.findFirst({
      where: { id: mid, projectId },
      include: { payments: { select: { id: true, amount: true } } },
    });
    if (!m) throw new NotFoundException('이 현장의 수금 회차가 아니에요.');
    const s = await this.state(projectId);
    const was = s.checks[mid];
    if (was && m.payments.some((x) => x.id === was)) {
      await this.prisma.payment.delete({ where: { id: was } });
      delete s.checks[mid];
      await this.save(projectId, s);
      await this.log(u, projectId, 'deal.money.untoggle', {
        milestoneId: mid,
        label: m.label,
      });
      return this.get(projectId);
    }
    const paid = m.payments.reduce((a, x) => a + x.amount, 0);
    const amount = Math.max(0, m.amount - paid);
    if (left !== undefined && left !== amount)
      throw new BadRequestException(
        '그사이 입금 기록이 바뀌었어요. 새로고침한 뒤 다시 눌러 주세요.',
      );
    if (amount <= 0)
      throw new BadRequestException('이 회차는 이미 다 받았어요.');
    const pl = s.plan[mid] ?? {};
    const today = kstToday();
    const x = await this.prisma.payment.create({
      data: {
        projectId,
        milestoneId: mid,
        amount,
        paidAt: day(today),
        method: (PAYMENT_METHODS as readonly string[]).includes(pl.method ?? '')
          ? pl.method!
          : '계좌이체',
        evidence: pl.evidence || null,
        evidenceOn: pl.evidence ? day(today) : null,
        memo: '받음 표시로 적음',
        by: u.id,
      },
    });
    s.checks[mid] = x.id;
    await this.save(projectId, s);
    await this.log(u, projectId, 'deal.money.toggle', {
      milestoneId: mid,
      label: m.label,
      amount,
      paymentId: x.id,
    });
    return this.get(projectId);
  }

  async sort(u: AuthUser, projectId: string, ids: string[]) {
    await this.lib.project(projectId);
    const ms = await this.prisma.paymentMilestone.findMany({
      where: { projectId },
      select: { id: true },
    });
    const mine = new Set(ms.map((m) => m.id));
    if (ids.some((i) => !mine.has(i)) || new Set(ids).size !== ids.length)
      throw new BadRequestException(
        '회차 목록이 맞지 않아요. 새로고침해 주세요.',
      );
    await this.prisma.$transaction(
      ids.map((id, i) =>
        this.prisma.paymentMilestone.update({
          where: { id },
          data: { sort: i },
        }),
      ),
    );
    await this.log(u, projectId, 'deal.money.sort', { ids });
    return this.get(projectId);
  }

  async plan(u: AuthUser, projectId: string, mid: string, d: MoneyPlanDto) {
    await this.lib.project(projectId);
    const m = await this.prisma.paymentMilestone.findFirst({
      where: { id: mid, projectId },
      select: { id: true },
    });
    if (!m) throw new NotFoundException('이 현장의 수금 회차가 아니에요.');
    if (d.method && !(PAYMENT_METHODS as readonly string[]).includes(d.method))
      throw new BadRequestException('받는 방식이 맞지 않아요.');
    if (
      d.evidence &&
      !(SALES_EVIDENCE_KEYS as readonly string[]).includes(d.evidence)
    )
      throw new BadRequestException('증빙 종류가 맞지 않아요.');
    const s = await this.state(projectId);
    const now = { ...(s.plan[mid] ?? {}) };
    if (d.method !== undefined) now.method = d.method || undefined;
    if (d.evidence !== undefined) now.evidence = d.evidence || undefined;
    if (d.issued !== undefined) now.issued = d.issued;
    s.plan[mid] = now;
    await this.save(projectId, s);
    await this.log(u, projectId, 'deal.money.plan', { milestoneId: mid, ...d });
    return this.get(projectId);
  }

  /** 메모 쓰기 · 고치기 (id 가 있으면 고친다) */
  async memo(u: AuthUser, projectId: string, text: string, id?: string) {
    await this.lib.project(projectId);
    const s = await this.state(projectId);
    if (id) {
      const m = s.memos.find((x) => x.id === id);
      if (!m) throw new NotFoundException('메모를 찾지 못했어요.');
      m.text = text.trim();
    } else {
      if (s.memos.length >= 200)
        throw new BadRequestException(
          '메모가 너무 많아요. 지난 메모를 지워 주세요.',
        );
      s.memos.unshift({
        id: randomUUID(),
        text: text.trim(),
        at: new Date().toISOString(),
        by: u.name,
      });
    }
    await this.save(projectId, s);
    await this.log(u, projectId, 'deal.money.memo', { id: id ?? 'new' });
    return this.get(projectId);
  }

  async removeMemo(u: AuthUser, projectId: string, id: string) {
    await this.lib.project(projectId);
    const s = await this.state(projectId);
    s.memos = s.memos.filter((m) => m.id !== id);
    await this.save(projectId, s);
    await this.log(u, projectId, 'deal.money.memo', { id, removed: true });
    return this.get(projectId);
  }

  /** 변경 공사를 고객 페이지에서 내리기 · 올리기 */
  async hideChange(
    u: AuthUser,
    projectId: string,
    cid: string,
    hidden: boolean,
  ) {
    await this.lib.project(projectId);
    const c = await this.prisma.changeOrder.findFirst({
      where: { id: cid, projectId },
      select: { id: true },
    });
    if (!c) throw new NotFoundException('변경 공사를 찾지 못했어요.');
    await this.setHidden(projectId, [cid], hidden);
    await this.log(u, projectId, 'deal.money.changes', { cid, hidden });
    return this.get(projectId);
  }

  async setHidden(projectId: string, ids: string[], hidden: boolean) {
    const s = await this.state(projectId);
    const set = new Set(s.hiddenChanges);
    for (const id of ids)
      if (hidden) set.add(id);
      else set.delete(id);
    s.hiddenChanges = [...set];
    await this.save(projectId, s);
  }
}
