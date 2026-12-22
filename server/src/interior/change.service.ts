import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { ChangeOrder, Prisma } from '@prisma/client';
import { changeTotals, type ChangeLine } from '@the-besir/shared';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import { ThrottleService } from '../auth/throttle.service';
import { decryptField, sha256 } from '../common/crypto';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { dueFor, isRule, midDateOf } from './billing.service';
import type { SaveChangeDto } from './change.dto';

type Tx = Prisma.TransactionClient;

/** 손님이 동의하는 내용 (원가는 빼고). 이 내용으로 지문을 만든다 */
export function changeContent(o: {
  seq: number;
  title: string;
  reason: string | null;
  items: unknown;
  supply: number;
  vat: number;
  total: number;
}) {
  return {
    seq: o.seq,
    title: o.title,
    reason: o.reason ?? '',
    items: (o.items as ChangeLine[]).map((l) => ({
      name: l.name,
      spec: l.spec ?? '',
      qty: l.qty,
      unit: l.unit,
      price: l.price,
    })),
    supply: o.supply,
    vat: o.vat,
    total: o.total,
  };
}
export const changeHash = (o: Parameters<typeof changeContent>[0]) =>
  sha256(JSON.stringify(changeContent(o)));

/** 반영 기록 한 줄 */
export interface AppliedLine {
  milestoneId: string;
  label: string;
  from: number | null; // null 이면 새로 만든 회차
  to: number;
}

/**
 * 변경 · 추가 공사. 현장 화면(메뉴 proj)에서 항목을 적고, 손님 동의를 받으면 계약 금액 · 수금 회차에 반영한다.
 * - 손님 동의: 고객 페이지에서 동의 · 이름 · 휴대폰 뒤 4자리 · 손 서명 (요청 때 내용을 굳히고 지문을 남긴다)
 * - 담당자 기록: 통화 · 문자 · 종이로 받은 동의를 적어 두고 반영
 * - 반영: 계약 금액 += 합계. 추가면 따로 회차(또는 마지막 미수 회차에 더함), 감액이면 뒤 회차부터 남은 금액에서 뺀다
 * - 원가는 원가 열람 권한이 있는 사람에게만 보이고, 고객 페이지에는 어떤 경우에도 나가지 않는다
 */
@Injectable()
export class ChangeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly throttle: ThrottleService,
  ) {}

  /* ── 콘솔 ── */

  async list(u: AuthUser, projectId: string) {
    const p = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: {
        contractAmount: true,
        shareOn: true,
        changeOrders: { orderBy: { seq: 'desc' } },
      },
    });
    if (!p) throw new NotFoundException('현장을 찾지 못했어요.');
    const ids = p.changeOrders.flatMap((o) =>
      [o.by, o.approvedBy, o.requestedBy].filter((x): x is string => !!x),
    );
    const users = ids.length
      ? await this.prisma.user.findMany({
          where: { id: { in: [...new Set(ids)] } },
          select: { id: true, name: true },
        })
      : [];
    const nm = (id: string | null) =>
      (id && users.find((x) => x.id === id)?.name) || null;
    const approved = p.changeOrders.filter((o) => o.status === 'APPROVED');
    const added = approved.reduce((a, o) => a + o.total, 0);
    return {
      contractAmount: p.contractAmount,
      /** 변경 전 처음 계약 금액 */
      baseAmount: p.contractAmount - added,
      added,
      pending: p.changeOrders
        .filter((o) => o.status === 'REQUESTED')
        .reduce((a, o) => a + o.total, 0),
      shareOn: p.shareOn,
      canSeeCost: u.canSeeCost,
      orders: p.changeOrders.map((o) => this.view(o, u.canSeeCost, nm)),
    };
  }

  private view(
    o: ChangeOrder,
    canSeeCost: boolean,
    nm: (id: string | null) => string | null,
  ) {
    const items = o.items as unknown as ChangeLine[];
    return {
      id: o.id,
      seq: o.seq,
      title: o.title,
      reason: o.reason,
      items: canSeeCost
        ? items
        : items.map(({ cost: _c, ...l }) => {
            void _c;
            return l;
          }),
      supply: o.supply,
      vat: o.vat,
      total: o.total,
      cost: canSeeCost ? o.cost : null,
      payMode: o.payMode,
      dueRule: o.dueRule,
      status: o.status,
      hash: o.hash,
      byName: nm(o.by),
      createdAt: o.createdAt.toISOString(),
      requestedAt: o.requestedAt?.toISOString() ?? null,
      approvedVia: o.approvedVia,
      approvedAt: o.approvedAt?.toISOString() ?? null,
      approvedByName: nm(o.approvedBy),
      approveNote: o.approveNote,
      signerName: o.signerName,
      signImage: o.signImage,
      signIp: o.signIp,
      signUa: o.signUa,
      prevAmount: o.prevAmount,
      nextAmount: o.nextAmount,
      applied: (o.applied as unknown as AppliedLine[] | null) ?? null,
    };
  }

  /** 원가 열람 권한이 없으면 원가는 받지 않고, 같은 자리 · 같은 이름 줄의 원가를 지킨다 */
  private lines(u: AuthUser, d: SaveChangeDto, prev?: ChangeLine[]) {
    return d.items.map((l, i): ChangeLine => {
      const keep =
        prev && prev[i]?.name === l.name.trim() ? (prev[i].cost ?? 0) : 0;
      return {
        name: l.name.trim(),
        spec: l.spec?.trim() || '',
        qty: l.qty,
        unit: l.unit.trim(),
        price: l.price,
        cost: u.canSeeCost ? (l.cost ?? 0) : keep,
      };
    });
  }

  async create(u: AuthUser, projectId: string, d: SaveChangeDto) {
    const p = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: { id: true },
    });
    if (!p) throw new NotFoundException('현장을 찾지 못했어요.');
    const items = this.lines(u, d);
    const t = changeTotals(items);
    const last = await this.prisma.changeOrder.findFirst({
      where: { projectId },
      orderBy: { seq: 'desc' },
      select: { seq: true },
    });
    const o = await this.prisma.changeOrder.create({
      data: {
        projectId,
        seq: (last?.seq ?? 0) + 1,
        title: d.title.trim(),
        reason: d.reason?.trim() || null,
        items: items as unknown as Prisma.InputJsonValue,
        ...t,
        payMode: d.payMode ?? 'SEPARATE',
        dueRule: d.dueRule === undefined ? 'END_PLUS_3' : d.dueRule,
        by: u.id,
      },
    });
    await this.audit.log({
      actor: u,
      action: 'change.create',
      target: 'ChangeOrder',
      targetId: o.id,
      diff: { projectId, seq: o.seq, total: o.total },
    });
    return this.list(u, projectId);
  }

  private async get(projectId: string, id: string) {
    const o = await this.prisma.changeOrder.findFirst({
      where: { id, projectId },
    });
    if (!o) throw new NotFoundException('변경 공사를 찾지 못했어요.');
    return o;
  }

  async update(u: AuthUser, projectId: string, id: string, d: SaveChangeDto) {
    const o = await this.get(projectId, id);
    if (o.status !== 'DRAFT')
      throw new BadRequestException(
        o.status === 'REQUESTED'
          ? '동의를 요청한 내용은 고칠 수 없어요. 요청을 거두고 고쳐 주세요.'
          : '이미 끝난 변경 공사는 고칠 수 없어요.',
      );
    const items = this.lines(u, d, o.items as unknown as ChangeLine[]);
    const t = changeTotals(items);
    await this.prisma.changeOrder.update({
      where: { id },
      data: {
        title: d.title.trim(),
        reason: d.reason?.trim() || null,
        items: items as unknown as Prisma.InputJsonValue,
        ...t,
        payMode: d.payMode ?? o.payMode,
        dueRule: d.dueRule === undefined ? o.dueRule : d.dueRule,
      },
    });
    await this.audit.log({
      actor: u,
      action: 'change.update',
      target: 'ChangeOrder',
      targetId: id,
      diff: { total: { from: o.total, to: t.total } },
    });
    return this.list(u, projectId);
  }

  /** 작성 중인 것은 지우고, 동의 대기 중인 것은 취소로 남긴다. 반영된 것은 못 지운다 */
  async remove(u: AuthUser, projectId: string, id: string) {
    const o = await this.get(projectId, id);
    if (o.status === 'APPROVED')
      throw new BadRequestException(
        '이미 반영된 변경 공사는 지울 수 없어요. 되돌리려면 감액 변경 공사를 새로 만들어 주세요.',
      );
    if (o.status === 'DRAFT')
      await this.prisma.changeOrder.delete({ where: { id } });
    else
      await this.prisma.changeOrder.update({
        where: { id },
        data: { status: 'CANCELED' },
      });
    await this.audit.log({
      actor: u,
      action: 'change.remove',
      target: 'ChangeOrder',
      targetId: id,
      diff: { projectId, from: o.status },
    });
    return this.list(u, projectId);
  }

  /** 손님 동의 요청: 내용을 굳히고 고객 페이지에 보인다 */
  async request(u: AuthUser, projectId: string, id: string) {
    const o = await this.get(projectId, id);
    if (o.status !== 'DRAFT')
      throw new BadRequestException('작성 중인 변경 공사만 요청할 수 있어요.');
    if (!o.total) throw new BadRequestException('금액이 0원이에요.');
    const p = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: { shareOn: true },
    });
    if (!p?.shareOn)
      throw new BadRequestException(
        '손님은 고객 페이지에서 동의해요. 고객 페이지 링크를 먼저 열어 주세요.',
      );
    await this.prisma.changeOrder.updateMany({
      where: { id, status: 'DRAFT' },
      data: {
        status: 'REQUESTED',
        hash: changeHash(o),
        requestedAt: new Date(),
        requestedBy: u.id,
      },
    });
    await this.audit.log({
      actor: u,
      action: 'change.request',
      target: 'ChangeOrder',
      targetId: id,
      diff: { projectId, total: o.total },
    });
    return this.list(u, projectId);
  }

  /** 요청 거두기: 다시 작성 중으로 (고칠 수 있게) */
  async withdraw(u: AuthUser, projectId: string, id: string) {
    const r = await this.prisma.changeOrder.updateMany({
      where: { id, projectId, status: 'REQUESTED' },
      data: { status: 'DRAFT', hash: null, requestedAt: null },
    });
    if (!r.count)
      throw new BadRequestException('동의 대기 중인 변경 공사가 아니에요.');
    await this.audit.log({
      actor: u,
      action: 'change.withdraw',
      target: 'ChangeOrder',
      targetId: id,
    });
    return this.list(u, projectId);
  }

  /** 담당자가 받은 동의를 기록하고 반영 */
  async approve(u: AuthUser, projectId: string, id: string, note: string) {
    const o = await this.get(projectId, id);
    if (o.status !== 'DRAFT' && o.status !== 'REQUESTED')
      throw new BadRequestException('이미 끝난 변경 공사예요.');
    if (!o.total) throw new BadRequestException('금액이 0원이에요.');
    await this.applyNow(o, {
      approvedVia: 'STAFF',
      approvedBy: u.id,
      approveNote: note.trim(),
      hash: o.hash ?? changeHash(o),
    });
    await this.audit.log({
      actor: u,
      action: 'change.approve',
      target: 'ChangeOrder',
      targetId: id,
      diff: { projectId, total: o.total, note: note.trim() },
    });
    return this.list(u, projectId);
  }

  /**
   * 합의된 변경 공사를 계약 금액 · 수금 회차에 반영한다 (한 번에, 상태가 그대로일 때만).
   * 추가: SEPARATE 면 '추가 공사 n' 회차를 새로 만들고, LAST 면 마지막 미수 회차에 더한다(없으면 새로).
   * 감액: 뒤 회차부터 남은(입금 안 된) 금액에서 뺀다. 다 못 빼면 수금 탭에 차이로 보인다.
   */
  private async applyNow(
    o: ChangeOrder,
    data: Prisma.ChangeOrderUpdateManyMutationInput,
  ) {
    await this.prisma.$transaction(async (tx: Tx) => {
      const p = await tx.project.findUniqueOrThrow({
        where: { id: o.projectId },
        select: {
          id: true,
          contractAmount: true,
          contractDate: true,
          startDate: true,
          endDate: true,
        },
      });
      const applied = await this.applyBilling(tx, o, p);
      const next = p.contractAmount + o.total;
      const r = await tx.changeOrder.updateMany({
        where: { id: o.id, status: { in: ['DRAFT', 'REQUESTED'] } },
        data: {
          ...data,
          status: 'APPROVED',
          approvedAt: new Date(),
          prevAmount: p.contractAmount,
          nextAmount: next,
          applied: applied as unknown as Prisma.InputJsonValue,
        },
      });
      if (!r.count) throw new BadRequestException('이미 끝난 변경 공사예요.');
      await tx.project.update({
        where: { id: p.id },
        data: { contractAmount: next },
      });
    });
  }

  private async applyBilling(
    tx: Tx,
    o: ChangeOrder,
    p: {
      id: string;
      contractDate: Date | null;
      startDate: Date | null;
      endDate: Date | null;
    },
  ): Promise<AppliedLine[]> {
    const ms = await tx.paymentMilestone.findMany({
      where: { projectId: p.id },
      orderBy: { sort: 'desc' },
      include: { payments: { select: { amount: true } } },
    });
    const left = (m: (typeof ms)[number]) =>
      m.amount - m.payments.reduce((a, x) => a + x.amount, 0);
    const out: AppliedLine[] = [];
    const bump = async (m: (typeof ms)[number], to: number) => {
      // 금액을 직접 정한 회차가 된다 (비율과 끊는다)
      await tx.paymentMilestone.update({
        where: { id: m.id },
        data: { amount: to, ratio: null },
      });
      out.push({ milestoneId: m.id, label: m.label, from: m.amount, to });
    };

    if (o.total > 0) {
      const last = o.payMode === 'LAST' ? ms.find((m) => left(m) > 0) : null;
      if (last) {
        await bump(last, last.amount + o.total);
        return out;
      }
      const rule = isRule(o.dueRule) ? o.dueRule : null;
      const dueDate = rule
        ? dueFor(rule, { ...p, midDate: await midDateOf(tx, p.id) })
        : null;
      const label = `추가 공사 ${o.seq}`;
      const m = await tx.paymentMilestone.create({
        data: {
          projectId: p.id,
          sort: (ms[0]?.sort ?? -1) + 1,
          label,
          ratio: null,
          amount: o.total,
          dueRule: rule,
          dueDate,
          memo: o.title.slice(0, 200),
        },
      });
      out.push({ milestoneId: m.id, label, from: null, to: o.total });
      return out;
    }

    // 감액: 뒤 회차부터 남은 금액에서 뺀다
    let need = -o.total;
    for (const m of ms) {
      if (need <= 0) break;
      const cut = Math.min(need, Math.max(0, left(m)));
      if (cut <= 0) continue;
      await bump(m, m.amount - cut);
      need -= cut;
    }
    return out;
  }

  /* ── 고객 페이지 ── */

  /** 손님에게 보일 것: 동의 대기 · 합의된 것. 원가 · 내부 기록 · IP 는 빼고 */
  async forShare(projectId: string) {
    const [rows, lead] = await Promise.all([
      this.prisma.changeOrder.findMany({
        where: { projectId, status: { in: ['REQUESTED', 'APPROVED'] } },
        orderBy: { seq: 'asc' },
      }),
      this.prisma.project.findUnique({
        where: { id: projectId },
        select: { lead: { select: { phoneEnc: true } } },
      }),
    ]);
    if (!rows.length) return null;
    return {
      needsPhone: !!lead?.lead?.phoneEnc,
      orders: rows.map((o) => ({
        id: o.id,
        ...changeContent(o),
        status: o.status as 'REQUESTED' | 'APPROVED',
        hash: o.hash,
        requestedAt: o.requestedAt?.toISOString() ?? null,
        approvedVia: o.approvedVia,
        approvedAt: o.approvedAt?.toISOString() ?? null,
        signerName: o.signerName,
        signImage: o.signImage,
      })),
    };
  }

  /** 손님 동의 서명 → 반영 */
  async sign(
    projectId: string,
    id: string,
    d: { name: string; phone4?: string; agree: boolean; signature: string },
    meta: { ip: string | null; ua: string | null },
  ) {
    const key = `change:${projectId}`;
    await this.throttle.assertOpen(key);
    const o = await this.prisma.changeOrder.findFirst({
      where: { id, projectId },
    });
    if (!o || o.status !== 'REQUESTED')
      throw new BadRequestException(
        o?.status === 'APPROVED'
          ? '이미 동의했어요.'
          : '동의할 변경 공사가 없어요. 담당자에게 문의해 주세요.',
      );
    if (!d.agree) throw new BadRequestException('변경 내용에 동의해 주세요.');
    if (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(d.signature))
      throw new BadRequestException('서명을 다시 해 주세요.');
    if (d.signature.length < 1500)
      throw new BadRequestException('서명이 너무 짧아요. 다시 해 주세요.');
    const p = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: {
        name: true,
        managerId: true,
        lead: { select: { phoneEnc: true } },
      },
    });
    const phone = decryptField(p?.lead?.phoneEnc);
    if (phone && phone.slice(-4) !== (d.phone4 ?? '').trim()) {
      await this.throttle.fail(key);
      throw new BadRequestException(
        '휴대폰 번호 뒤 4자리가 맞지 않아요. 계약할 때 알려 주신 번호로 확인해 주세요.',
      );
    }
    if (changeHash(o) !== o.hash)
      throw new BadRequestException(
        '변경 내용을 확인하지 못했어요. 담당자에게 문의해 주세요.',
      );
    await this.applyNow(o, {
      approvedVia: 'CUSTOMER',
      signerName: d.name.trim(),
      signImage: d.signature,
      signIp: meta.ip?.slice(0, 64) ?? null,
      signUa: meta.ua?.slice(0, 300) ?? null,
    });
    await this.throttle.reset(key);
    await this.audit.log({
      actor: null,
      action: 'change.sign',
      target: 'ChangeOrder',
      targetId: id,
      diff: {
        by: 'customer',
        name: d.name.trim(),
        total: o.total,
        hash: o.hash,
      },
    });
    const won = `${o.total > 0 ? '+' : ''}${o.total.toLocaleString('ko-KR')}원`;
    const n = {
      kind: 'change.signed',
      title: `${d.name.trim()}님이 변경 공사 ${o.seq}에 동의했어요 (${won})`,
      body: `${p?.name ?? ''} · ${o.title}`,
      link: `/proj/${projectId}?tab=billing`,
    };
    await this.notifications.notifyAdmins(n).catch(() => undefined);
    if (p?.managerId)
      await this.notifications
        .notifyUsers([p.managerId], n)
        .catch(() => undefined);
    return { ok: true };
  }
}
