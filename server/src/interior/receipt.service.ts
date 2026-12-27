import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { RECEIPT_STATES, type ReceiptStateKey } from '@the-besir/shared';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { ExpensesService } from './expenses.service';
import type { ReceiveDto, ResolveReceiptDto } from './expense.dto';
import type { OrderLine } from './order.service';

const kstToday = () =>
  new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
const md = (d: Date) => `${d.getUTCMonth() + 1}.${d.getUTCDate()}`;
const qtyText = (n: number) => String(+n.toFixed(2));

export interface ReceiptLine {
  ref: string;
  name: string;
  spec: string | null;
  unit: string;
  /** 발주 수량 */
  ordered: number;
  /** 정상으로 받은 수량 */
  qty: number;
  state: ReceiptStateKey;
  note: string | null;
}
export interface Receipt {
  at: string;
  by: string;
  byName: string;
  note: string | null;
  lines: ReceiptLine[];
  resolved?: {
    at: string;
    by: string;
    byName: string;
    note: string | null;
    reorderId: string | null;
  };
}

/** 입고 줄 정리: 모자라면 '정상'이어도 부족, 문제라면서 다 받았다고 하면 거절 */
export function settleLine(
  l: { ordered: number; qty: number; state: ReceiptStateKey },
  name: string,
): ReceiptStateKey {
  if (l.qty > l.ordered * 10 + 1000)
    throw new BadRequestException(`${name} 받은 수량이 너무 커요.`);
  if (l.state === 'OK') return l.qty + 1e-9 < l.ordered ? 'SHORT' : 'OK';
  if (l.qty + 1e-9 >= l.ordered)
    throw new BadRequestException(
      `${name}: ${RECEIPT_STATES[l.state]}이면 정상으로 받은 수량을 발주 수량보다 적게 적어 주세요.`,
    );
  return l.state;
}

/** 문제 줄 요약: "부족 2 · 파손 1" (모자란 수량 기준) */
export function issueSummary(lines: ReceiptLine[]) {
  return lines
    .filter((l) => l.state !== 'OK')
    .map(
      (l) =>
        `${l.name} ${RECEIPT_STATES[l.state]} ${qtyText(l.ordered - l.qty)}${l.unit}`,
    )
    .join(' · ');
}

/**
 * 자재 입고 확인 (메뉴 exp). 발주 완료된 지출을 현장에서 줄마다 '정상으로 받은 수량 · 문제'로 확인하고 사진을 남긴다.
 * - 발주 완료 → 입고로 바뀐다(결제 완료 건은 상태 그대로)
 * - 부족 · 파손 · 다른 물건이 있으면 '입고 문제'로 남고, 발주 · 지출 메뉴 사람 · 현장 담당 · 요청한 사람에게 알림
 * - 문제 처리: 모자란 수량으로 재요청(금액 0원, 업체 교체 · 추가 납품) 만들거나 메모만 남기고 닫는다
 */
@Injectable()
export class ReceiptService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly expenses: ExpensesService,
  ) {}

  async receive(u: AuthUser, id: string, d: ReceiveDto) {
    const e = await this.prisma.expense.findUnique({
      where: { id },
      include: {
        project: { select: { id: true, name: true, managerId: true } },
      },
    });
    if (!e) throw new NotFoundException('발주를 찾지 못했어요.');
    if (e.status === 'REQUESTED')
      throw new BadRequestException('발주 완료로 바꾼 뒤에 입고를 확인해요.');
    const ordered: OrderLine[] = Array.isArray(e.lines)
      ? (e.lines as unknown as OrderLine[])
      : [
          {
            ref: 'item',
            name: e.item,
            spec: null,
            unit: '식',
            qty: 1,
            cost: 0,
          },
        ];
    const given = new Map(d.lines.map((l) => [l.ref, l]));
    if (given.size !== d.lines.length)
      throw new BadRequestException('같은 줄이 두 번 들어 있어요.');
    if (given.size !== ordered.length || ordered.some((o) => !given.has(o.ref)))
      throw new BadRequestException(
        '발주 줄과 맞지 않아요. 화면을 새로 불러 주세요.',
      );
    const lines: ReceiptLine[] = ordered.map((o) => {
      const g = given.get(o.ref)!;
      return {
        ref: o.ref,
        name: o.name,
        spec: o.spec,
        unit: o.unit,
        ordered: o.qty,
        qty: g.qty,
        state: settleLine(
          { ordered: o.qty, qty: g.qty, state: g.state },
          o.name,
        ),
        note: g.note?.trim() || null,
      };
    });
    await this.expenses.checkFiles(u, d.files ?? []);
    const issue = lines.some((l) => l.state !== 'OK');
    const me = await this.prisma.user.findUnique({
      where: { id: u.id },
      select: { name: true },
    });
    const receipt: Receipt = {
      at: new Date().toISOString(),
      by: u.id,
      byName: me?.name ?? '',
      note: d.note?.trim() || null,
      lines,
    };
    await this.prisma.expense.update({
      where: { id },
      data: {
        receipt: receipt as unknown as Prisma.InputJsonValue,
        receiptIssue: issue,
        ...(e.status === 'ORDERED' ? { status: 'RECEIVED' } : {}),
        files: d.files?.length
          ? {
              create: d.files.map((f) => ({
                fileId: f.fileId,
                kind: f.kind ?? '입고 사진',
              })),
            }
          : undefined,
      },
    });
    if (issue && e.project) {
      const to = await this.people(e.project.managerId, e.requestedBy, u.id);
      await this.notifications.notifyUsers(to, {
        kind: 'expense.receipt',
        title: `입고 문제 · ${e.project.name}`,
        body: `${e.item}: ${issueSummary(lines)}`.slice(0, 300),
        link: `/proj/${e.project.id}?tab=exp`,
      });
    }
    await this.audit.log({
      actor: u,
      action: 'expense.receive',
      target: 'Expense',
      targetId: id,
      diff: {
        issue,
        lines: lines.map((l) => ({ ref: l.ref, qty: l.qty, state: l.state })),
        photos: d.files?.length ?? 0,
        from: e.status,
      },
    });
    return { issue };
  }

  /** 아직 처리 안 한 입고 문제 (모든 현장) */
  async issues() {
    const rows = await this.prisma.expense.findMany({
      where: { receiptIssue: true },
      orderBy: { updatedAt: 'desc' },
      take: 200,
      select: {
        id: true,
        item: true,
        trade: true,
        receipt: true,
        project: { select: { id: true, name: true } },
        vendor: { select: { id: true, name: true } },
      },
    });
    return rows.map((r) => {
      const rc = r.receipt as unknown as Receipt;
      return { ...r, summary: issueSummary(rc.lines), receipt: rc };
    });
  }

  async resolve(u: AuthUser, id: string, d: ResolveReceiptDto) {
    const e = await this.prisma.expense.findUnique({ where: { id } });
    if (!e) throw new NotFoundException('발주를 찾지 못했어요.');
    const rc = e.receipt as unknown as Receipt | null;
    if (!rc || !e.receiptIssue)
      throw new BadRequestException('처리할 입고 문제가 없어요.');
    const bad = rc.lines.filter((l) => l.state !== 'OK');
    let reorderId: string | null = null;
    const ops: Prisma.PrismaPromise<unknown>[] = [];
    if (d.reorder) {
      const lines: OrderLine[] = bad.map((l) => {
        const src = (e.lines as unknown as OrderLine[] | null)?.find(
          (o) => o.ref === l.ref,
        );
        return {
          ref: `${l.ref}#r${Date.now().toString(36)}`,
          name: l.name,
          spec: l.spec,
          unit: l.unit,
          qty: Math.round((l.ordered - l.qty) * 1000) / 1000,
          cost: src?.cost ?? 0,
        };
      });
      const item = `재요청 · ${e.item}`;
      const re = await this.prisma.expense.create({
        data: {
          projectId: e.projectId,
          date: new Date(`${kstToday()}T00:00:00Z`),
          trade: e.trade,
          vendorId: e.vendorId,
          item: item.length > 100 ? `${item.slice(0, 99)}…` : item,
          amount: 0,
          status: 'REQUESTED',
          memo: [
            `${md(e.date)} 발주 입고 문제: ${issueSummary(rc.lines)}`,
            d.note?.trim(),
          ]
            .filter(Boolean)
            .join('\n')
            .slice(0, 1000),
          lines: e.lines
            ? (lines as unknown as Prisma.InputJsonValue)
            : undefined,
          requestedBy: u.id,
        },
        select: { id: true },
      });
      reorderId = re.id;
    }
    const me = await this.prisma.user.findUnique({
      where: { id: u.id },
      select: { name: true },
    });
    const next: Receipt = {
      ...rc,
      resolved: {
        at: new Date().toISOString(),
        by: u.id,
        byName: me?.name ?? '',
        note: d.note?.trim() || null,
        reorderId,
      },
    };
    ops.push(
      this.prisma.expense.update({
        where: { id },
        data: {
          receiptIssue: false,
          receipt: next as unknown as Prisma.InputJsonValue,
        },
      }),
    );
    await this.prisma.$transaction(ops);
    await this.audit.log({
      actor: u,
      action: 'expense.receipt.resolve',
      target: 'Expense',
      targetId: id,
      diff: { reorderId, note: d.note ?? null },
    });
    return { reorderId };
  }

  /** 알림 받을 사람: 발주 · 지출 메뉴를 쓰는 사람 + 현장 담당 + 요청한 사람 (확인한 본인 빼고) */
  private async people(...extra: (string | null)[]) {
    const self = extra[extra.length - 1];
    const rows = await this.prisma.user.findMany({
      where: {
        active: true,
        OR: [
          { kind: 'ADMIN' },
          { permissions: { some: { menu: 'exp', access: { not: 'NONE' } } } },
          { id: { in: extra.filter((x): x is string => !!x) } },
        ],
      },
      select: { id: true },
    });
    return rows.map((r) => r.id).filter((x) => x !== self);
  }
}
