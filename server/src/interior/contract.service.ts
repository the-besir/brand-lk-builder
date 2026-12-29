import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { ContractSign, Prisma } from '@prisma/client';
import { companyAccountLine, wonInKorean } from '@the-besir/shared';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import { ThrottleService } from '../auth/throttle.service';
import { decryptField, sha256 } from '../common/crypto';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { BillingService } from './billing.service';
import { CompanyService } from './company.service';

const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/** 계약서 내용. 서명 요청 때 이대로 굳힌다 (고객 연락처는 넣지 않는다) */
export interface ContractSnapshot {
  projectName: string;
  address: string;
  areaPyeong: number | null;
  startDate: string | null;
  endDate: string | null;
  contractDate: string | null;
  amount: number;
  amountKo: string;
  supply: number;
  vat: number;
  estimate: string | null;
  customer: string;
  milestones: {
    label: string;
    ratio: number | null;
    amount: number;
    dueDate: string | null;
    memo: string | null;
  }[];
  company: {
    name: string;
    ceo: string;
    bizNo: string;
    address: string;
    phone: string;
  };
  account: string;
  terms: { title: string; body: string }[];
}

/** 한 줄 '제목: 내용' → 조 */
export function parseTerms(text: string) {
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const k = l.indexOf(':');
      // 제목은 20자 안, 숫자 없이 (본문의 '10:30' 같은 시각에서 자르지 않게)
      return k > 0 && k <= 20 && !/\d/.test(l.slice(0, k))
        ? { title: l.slice(0, k).trim(), body: l.slice(k + 1).trim() }
        : { title: '', body: l };
    });
}

/** 현장별 계약 조항 (DealProject.contract) */
export interface ProjectTerms {
  /** null 이면 회사 기본 조항 */
  terms: { title: string; body: string }[] | null;
  attach: string[];
}

/** 계약서에 들어갈 조항: 이 현장 조항이 있으면 그것, 없으면 회사 조항. 붙임 문서는 '붙임' 조로 맨 뒤에 */
export function applyProjectTerms(
  company: { title: string; body: string }[],
  own: ProjectTerms | null | undefined,
) {
  const base = (own?.terms ?? company).filter((t) => t.title !== '붙임');
  const attach = own?.attach ?? [];
  return attach.length
    ? [...base, { title: '붙임', body: attach.join(', ') }]
    : base;
}

/** 키 순서까지 고정해 지문을 만든다 */
const stable = (v: unknown): string =>
  Array.isArray(v)
    ? `[${v.map(stable).join(',')}]`
    : v && typeof v === 'object'
      ? `{${Object.keys(v)
          .sort()
          .map(
            (k) =>
              `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`,
          )
          .join(',')}}`
      : JSON.stringify(v);
export const stableHash = (v: unknown) => sha256(stable(v));
export const contractHash = (s: ContractSnapshot) => stableHash(s);

/** 계약서에서 무엇이 바뀌었는지 묶음 이름으로 (굳힌 계약서 → 지금 현장 내용) */
const DIFF_GROUPS: [string, (keyof ContractSnapshot)[]][] = [
  ['금액', ['amount', 'supply', 'vat']],
  ['수금 일정', ['milestones']],
  ['공사 기간', ['startDate', 'endDate']],
  ['계약일', ['contractDate']],
  ['현장 정보', ['projectName', 'address', 'areaPyeong']],
  ['손님 이름', ['customer']],
  ['견적', ['estimate']],
  ['계약 조항', ['terms']],
  ['회사 정보 · 계좌', ['company', 'account']],
];
export function contractDiff(
  from: Partial<ContractSnapshot>,
  to: ContractSnapshot,
): string[] {
  return DIFF_GROUPS.filter(([, keys]) =>
    keys.some((k) => stableHash(from[k] ?? null) !== stableHash(to[k] ?? null)),
  ).map(([name]) => name);
}

/**
 * 공사 계약서 · 온라인 서명. 콘솔(메뉴 proj)에서 서명을 요청하면 그때 계약서를 굳히고,
 * 손님은 고객 페이지에서 동의 · 이름 · 휴대폰 뒤 4자리 · 손 서명으로 서명한다(시간 · IP · 브라우저 기록).
 */
@Injectable()
export class ContractService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly billing: BillingService,
    private readonly company: CompanyService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly throttle: ThrottleService,
  ) {}

  /** 이 현장만의 조항 · 붙임 문서 (없으면 null) */
  async projectTerms(projectId: string): Promise<ProjectTerms | null> {
    const d = await this.prisma.dealProject.findUnique({
      where: { projectId },
      select: { contract: true },
    });
    return (d?.contract as ProjectTerms | null | undefined) ?? null;
  }

  async snapshot(projectId: string): Promise<ContractSnapshot> {
    const p = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: {
        name: true,
        address: true,
        areaPyeong: true,
        startDate: true,
        endDate: true,
        contractDate: true,
        contractAmount: true,
        estimateId: true,
        lead: { select: { name: true } },
      },
    });
    if (!p) throw new NotFoundException('현장을 찾지 못했어요.');
    const [b, co, own, est] = await Promise.all([
      this.billing.detail(projectId),
      this.company.get(),
      this.projectTerms(projectId),
      p.estimateId
        ? this.prisma.estimate.findUnique({
            where: { id: p.estimateId },
            select: { no: true, version: true },
          })
        : null,
    ]);
    const supply = Math.round(p.contractAmount / 1.1);
    return {
      projectName: p.name,
      address: p.address,
      areaPyeong: p.areaPyeong,
      startDate: iso(p.startDate),
      endDate: iso(p.endDate),
      contractDate: iso(p.contractDate),
      amount: p.contractAmount,
      amountKo: p.contractAmount ? wonInKorean(p.contractAmount) : '',
      supply,
      vat: p.contractAmount - supply,
      estimate: est ? `${est.no} (v${est.version})` : null,
      customer: p.lead?.name ?? '',
      milestones: b.milestones.map((m) => ({
        label: m.label,
        ratio: m.ratio,
        amount: m.amount,
        dueDate: iso(m.dueDate),
        memo: m.memo ?? null,
      })),
      company: {
        name: co.name,
        ceo: co.ceo,
        bizNo: co.bizNo,
        address: co.address,
        phone: co.phone,
      },
      account: companyAccountLine(co),
      terms: applyProjectTerms(parseTerms(co.contractTerms), own),
    };
  }

  private missing(s: ContractSnapshot) {
    return [
      !s.customer && '고객',
      !s.amount && '계약 금액',
      !s.startDate && '착공일',
      !s.endDate && '준공일',
      !s.milestones.length && '수금 일정',
      !s.terms.length && '계약 조항',
    ].filter((x): x is string => !!x);
  }

  /** 지금 살아 있는 서명 건 (서명 대기 또는 서명됨) */
  private current(projectId: string) {
    return this.prisma.contractSign.findFirst({
      where: { projectId, status: { in: ['REQUESTED', 'SIGNED'] } },
      orderBy: { requestedAt: 'desc' },
    });
  }

  private view(c: ContractSign | null) {
    if (!c) return null;
    return {
      id: c.id,
      status: c.status,
      snapshot: c.snapshot as unknown as ContractSnapshot,
      hash: c.hash,
      requestedAt: c.requestedAt.toISOString(),
      signerName: c.signerName,
      signImage: c.signImage,
      signedAt: c.signedAt?.toISOString() ?? null,
      signIp: c.signIp,
      signUa: c.signUa,
    };
  }

  /** 콘솔: 지금 내용 + 서명 건 + 지난 기록 */
  async get(projectId: string) {
    const [live, own] = await Promise.all([
      this.snapshot(projectId),
      this.projectTerms(projectId),
    ]);
    const [cur, history, share] = await Promise.all([
      this.current(projectId),
      this.prisma.contractSign.findMany({
        where: { projectId, status: { in: ['CANCELED', 'SUPERSEDED'] } },
        orderBy: { requestedAt: 'desc' },
        take: 10,
        select: {
          id: true,
          status: true,
          requestedAt: true,
          signedAt: true,
          signerName: true,
          closedAt: true,
        },
      }),
      this.prisma.project.findUnique({
        where: { id: projectId },
        select: { shareOn: true },
      }),
    ]);
    const changed = cur ? cur.hash !== contractHash(live) : false;
    const diff =
      changed && cur
        ? contractDiff(
            cur.snapshot as unknown as Partial<ContractSnapshot>,
            live,
          )
        : [];
    return {
      live,
      missing: this.missing(live),
      current: this.view(cur),
      /** 서명 요청(또는 서명) 뒤로 현장 내용이 바뀌었는지와 바뀐 묶음 */
      changed,
      diff,
      shareOn: !!share?.shareOn,
      history,
      /** 이 현장 조항을 따로 정했는지 · 붙임 문서 */
      terms: { own: !!own?.terms, attach: own?.attach ?? [] },
    };
  }

  async request(u: AuthUser, projectId: string, replace: boolean) {
    const live = await this.snapshot(projectId);
    const miss = this.missing(live);
    if (miss.length)
      throw new BadRequestException(
        `계약서에 빈 칸이 있어요: ${miss.join(' · ')}`,
      );
    const p = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: { shareOn: true },
    });
    if (!p?.shareOn)
      throw new BadRequestException(
        '손님은 고객 페이지에서 서명해요. 고객 페이지 링크를 먼저 열어 주세요.',
      );
    const cur = await this.current(projectId);
    if (cur?.status === 'SIGNED' && !replace)
      throw new BadRequestException(
        '이미 서명된 계약서가 있어요. 바꾼 계약서로 다시 받으려면 "새 계약서로 다시 받기"를 눌러 주세요.',
      );
    const now = new Date();
    await this.prisma.$transaction([
      ...(cur
        ? [
            this.prisma.contractSign.update({
              where: { id: cur.id },
              data: {
                status: cur.status === 'SIGNED' ? 'SUPERSEDED' : 'CANCELED',
                closedAt: now,
              },
            }),
          ]
        : []),
      this.prisma.contractSign.create({
        data: {
          projectId,
          snapshot: live as unknown as Prisma.InputJsonValue,
          hash: contractHash(live),
          requestedBy: u.id,
        },
      }),
    ]);
    await this.audit.log({
      actor: u,
      action: 'contract.request',
      target: 'Project',
      targetId: projectId,
      diff: { replaced: cur?.status ?? null },
    });
    return this.get(projectId);
  }

  async cancel(u: AuthUser, projectId: string) {
    const cur = await this.current(projectId);
    if (cur?.status !== 'REQUESTED')
      throw new BadRequestException('서명 대기 중인 계약서가 없어요.');
    await this.prisma.contractSign.updateMany({
      where: { id: cur.id, status: 'REQUESTED' },
      data: { status: 'CANCELED', closedAt: new Date() },
    });
    await this.audit.log({
      actor: u,
      action: 'contract.cancel',
      target: 'Project',
      targetId: projectId,
    });
    return this.get(projectId);
  }

  /** 고객 페이지에 줄 것: 서명 대기 · 서명됨만. 서명 IP · 브라우저는 빼고 */
  async forShare(projectId: string) {
    const c = await this.current(projectId);
    if (!c) return null;
    const lead = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: { lead: { select: { phoneEnc: true } } },
    });
    return {
      status: c.status as 'REQUESTED' | 'SIGNED',
      snapshot: c.snapshot as unknown as ContractSnapshot,
      hash: c.hash,
      signerName: c.signerName,
      signImage: c.signImage,
      signedAt: c.signedAt?.toISOString() ?? null,
      needsPhone: !!lead?.lead?.phoneEnc,
    };
  }

  /** 손님 서명 */
  async sign(
    projectId: string,
    d: { name: string; phone4?: string; agree: boolean; signature: string },
    meta: { ip: string | null; ua: string | null },
  ) {
    const key = `contract:${projectId}`;
    await this.throttle.assertOpen(key);
    const c = await this.current(projectId);
    if (!c || c.status !== 'REQUESTED')
      throw new BadRequestException(
        c?.status === 'SIGNED'
          ? '이미 서명했어요.'
          : '서명할 계약서가 없어요. 담당자에게 문의해 주세요.',
      );
    if (!d.agree) throw new BadRequestException('계약 내용에 동의해 주세요.');
    if (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(d.signature))
      throw new BadRequestException('서명을 다시 해 주세요.');
    if (d.signature.length < 1500)
      throw new BadRequestException('서명이 너무 짧아요. 다시 해 주세요.');
    const lead = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: {
        name: true,
        managerId: true,
        lead: { select: { phoneEnc: true } },
      },
    });
    const phone = decryptField(lead?.lead?.phoneEnc);
    if (phone && phone.slice(-4) !== (d.phone4 ?? '').trim()) {
      await this.throttle.fail(key);
      throw new BadRequestException(
        '휴대폰 번호 뒤 4자리가 맞지 않아요. 계약할 때 알려 주신 번호로 확인해 주세요.',
      );
    }
    if (contractHash(c.snapshot as unknown as ContractSnapshot) !== c.hash)
      throw new BadRequestException(
        '계약서 내용을 확인하지 못했어요. 담당자에게 문의해 주세요.',
      );
    const r = await this.prisma.contractSign.updateMany({
      where: { id: c.id, status: 'REQUESTED' },
      data: {
        status: 'SIGNED',
        signerName: d.name.trim(),
        signImage: d.signature,
        signedAt: new Date(),
        signIp: meta.ip?.slice(0, 64) ?? null,
        signUa: meta.ua?.slice(0, 300) ?? null,
      },
    });
    if (!r.count) throw new BadRequestException('이미 서명했어요.');
    await this.throttle.reset(key);
    await this.audit.log({
      actor: null,
      action: 'contract.sign',
      target: 'Project',
      targetId: projectId,
      diff: { by: 'customer', name: d.name.trim(), hash: c.hash },
    });
    const n = {
      kind: 'contract.signed',
      title: `${d.name.trim()}님이 계약서에 서명했어요`,
      body: lead?.name ?? '',
      link: `/proj/${projectId}`,
    };
    await this.notifications.notifyAdmins(n).catch(() => undefined);
    if (lead?.managerId)
      await this.notifications
        .notifyUsers([lead.managerId], n)
        .catch(() => undefined);
    return { ok: true };
  }
}
