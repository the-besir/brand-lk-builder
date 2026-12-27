import { BadRequestException, Injectable } from '@nestjs/common';
import {
  INQUIRY_FIELDS,
  INQUIRY_FORM_DEFAULT,
  type InquiryFormConfig,
  type InquiryNeed,
} from '@the-besir/shared';
import { AuditService } from '../../audit/audit.service';
import type { AuthUser } from '../../auth/auth.types';
import { ContractService } from '../../interior/contract.service';
import { PrismaService } from '../../prisma/prisma.service';
import { kstToday, WorkLib } from '../work-lib';
import { DealStore, DEAL_KEY } from './deal-store';
import type { ContractTermsDto, InquiryFormDto } from './deal.dto';

export interface ProjectTerms {
  /** null 이면 회사 기본 조항 */
  terms: { title: string; body: string }[] | null;
  attach: string[];
}
const NO_TERMS: ProjectTerms = { terms: null, attach: [] };

/**
 * 계약서에 들어갈 조항: 이 현장 조항이 있으면 그것, 없으면 회사 조항. 붙임 문서는 '붙임' 조로 맨 뒤에.
 * ContractService.snapshot 도 이 함수를 쓰면 인쇄 · 서명 계약서에 현장 조항이 들어간다(리드 확인)
 */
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

const NEEDS: InquiryNeed[] = ['off', 'on', 'must'];
const ymKst = (d: Date) =>
  new Date(d.getTime() + 9 * 3_600_000).toISOString().slice(0, 7);

/** 현장 계약 조항 (메뉴 proj) · 공개 문의 폼 설정 · 문의 통계 (메뉴 chan) */
@Injectable()
export class DealMiscService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly contracts: ContractService,
    private readonly store: DealStore,
    private readonly lib: WorkLib,
  ) {}

  /* ───────── 계약 조항 ───────── */

  async contract(projectId: string) {
    const own = await this.store.field<ProjectTerms | null>(
      projectId,
      'contract',
      null,
    );
    const s = await this.contracts.get(projectId);
    return {
      ...s,
      live: { ...s.live, terms: applyProjectTerms(s.live.terms, own) },
      terms: { own: !!own?.terms, attach: own?.attach ?? [] },
    };
  }

  async setTerms(u: AuthUser, projectId: string, d: ContractTermsDto) {
    await this.lib.project(projectId);
    const cur = await this.prisma.contractSign.findFirst({
      where: { projectId, status: { in: ['REQUESTED', 'SIGNED'] } },
      select: { id: true },
    });
    if (cur)
      throw new BadRequestException(
        '서명을 요청했거나 서명된 계약서예요. 요청을 취소한 뒤 고쳐 주세요.',
      );
    const was = await this.store.field<ProjectTerms>(
      projectId,
      'contract',
      NO_TERMS,
    );
    const next: ProjectTerms = d.reset
      ? { terms: null, attach: was.attach }
      : {
          terms: d.terms
            ? d.terms
                .map((t) => ({ title: t.title.trim(), body: t.body.trim() }))
                .filter((t) => t.body && t.title !== '붙임')
            : was.terms,
          attach: d.attach
            ? [...new Set(d.attach.map((a) => a.trim()).filter(Boolean))]
            : was.attach,
        };
    await this.store.setField(projectId, 'contract', next);
    await this.audit.log({
      actor: u,
      action: 'deal.contract.terms',
      target: 'Project',
      targetId: projectId,
      diff: {
        reset: !!d.reset,
        terms: next.terms?.length ?? null,
        attach: next.attach,
      },
    });
    return this.contract(projectId);
  }

  /* ───────── 문의 폼 ───────── */

  async form(): Promise<InquiryFormConfig> {
    const s = await this.store.setting<Partial<InquiryFormConfig>>(
      DEAL_KEY.inquiryForm,
      {},
    );
    return {
      ...INQUIRY_FORM_DEFAULT,
      ...s,
      fields: { ...INQUIRY_FORM_DEFAULT.fields, ...(s.fields ?? {}) },
    };
  }

  async setForm(u: AuthUser, d: InquiryFormDto) {
    const keys = INQUIRY_FIELDS.map(([k]) => k) as string[];
    const fields = { ...INQUIRY_FORM_DEFAULT.fields };
    for (const [k, v] of Object.entries(d.fields ?? {})) {
      if (!keys.includes(k)) continue;
      if (!NEEDS.includes(v as InquiryNeed))
        throw new BadRequestException('문의 폼 칸 설정이 맞지 않아요.');
      (fields as Record<string, InquiryNeed>)[k] = v as InquiryNeed;
    }
    const v: InquiryFormConfig = {
      open: d.open,
      title: d.title.trim(),
      sub: d.sub.trim(),
      done: d.done.trim(),
      fields,
    };
    await this.store.put(u, DEAL_KEY.inquiryForm, v);
    await this.audit.log({
      actor: u,
      action: 'inquiry.form',
      target: 'Setting',
      targetId: DEAL_KEY.inquiryForm,
      diff: { open: v.open },
    });
    return v;
  }

  /** 최근 6달: 달마다 받은 문의 폼 수, 들어온 곳별 수 · 계약한 사람 수 */
  async stats() {
    const now = kstToday().slice(0, 7);
    const months: string[] = [];
    const [y, m] = now.split('-').map(Number);
    for (let i = 5; i >= 0; i--) {
      const d = new Date(Date.UTC(y, m - 1 - i, 1));
      months.push(d.toISOString().slice(0, 7));
    }
    const from = new Date(`${months[0]}-01T00:00:00+09:00`);
    const evs = await this.prisma.leadEvent.findMany({
      where: { kind: 'web', at: { gte: from } },
      select: {
        at: true,
        to: true,
        leadId: true,
        lead: {
          select: { status: true, projects: { select: { id: true }, take: 1 } },
        },
      },
      take: 20_000,
    });
    const per = new Map(months.map((x) => [x, 0]));
    const ch = new Map<string, { n: number; won: Set<string> }>();
    for (const e of evs) {
      const k = ymKst(e.at);
      if (per.has(k)) per.set(k, per.get(k)! + 1);
      const name = e.to ?? '';
      const c = ch.get(name) ?? { n: 0, won: new Set<string>() };
      c.n++;
      if (e.lead.status === 'CONTRACTED' || e.lead.projects.length)
        c.won.add(e.leadId);
      ch.set(name, c);
    }
    return {
      months: months.map((x) => ({ month: x, n: per.get(x) ?? 0 })),
      channels: [...ch.entries()]
        .map(([name, c]) => ({ name, n: c.n, won: c.won.size }))
        .sort((a, b) => b.n - a.n),
    };
  }
}
