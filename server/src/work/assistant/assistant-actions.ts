import {
  BadRequestException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import type { Prisma } from '@prisma/client';
import { ESTIMATE_STATUS, estimateTotals } from '@the-besir/shared';
import type { AuthUser } from '../../auth/auth.types';
import { SaveEstimateDto } from '../../interior/estimate.dto';
import { EstimatesService } from '../../interior/estimates.service';
import { PrismaService } from '../../prisma/prisma.service';
import { mustAccess } from '../board/board-lib';
import { ChecklistService } from '../board/checklist.service';
import type { EventSaveDto, TodoSaveDto } from '../office/office.dto';
import { OfficeService } from '../office/office.service';
import type { MemoSaveDto } from '../site.dto';
import { SiteService } from '../site.service';
import { iso } from '../work-lib';
import {
  ESTIMATE_ACTIONS,
  applyEdit,
  checkAction,
  remapItemIds,
  type ActionType,
  type AssistantAction,
} from './assistant-lib';

type EstFull = Prisma.EstimateGetPayload<{
  include: { items: { orderBy: { sort: 'asc' } } };
}>;

type Prepared =
  | {
      action: AssistantAction;
      save?: SaveEstimateDto;
      /** 바꿀 상태 (작성중 · 발송) */
      status?: 'DRAFT' | 'SENT';
      /** 계약 견적이라 새 버전을 만들어 반영한다 */
      viaNewVersion?: boolean;
    }
  | { error: string };

const EDIT_TYPES: readonly ActionType[] = [
  'estimate_items_add',
  'estimate_items_update',
  'estimate_items_remove',
  'estimate_edit',
];

/** 제안마다 그 기능 화면(컨트롤러)이 요구하는 메뉴 권한 */
const NEED: Record<ActionType, string[]> = {
  office_event_create: ['office'],
  office_todo_create: ['office'],
  site_memo_create: ['proj'],
  checklist_done: ['office', 'proj'],
  // 견적 API(EstimatesController)와 같은 메뉴
  estimate_items_add: ['studio'],
  estimate_items_update: ['studio'],
  estimate_items_remove: ['studio'],
  estimate_new_version: ['studio'],
  estimate_edit: ['studio'],
};

/**
 * AI 비서 제안을 반영한다. 화면이 부르는 서비스를 그대로 불러
 * 권한 · 검사 · 감사 기록이 화면에서 할 때와 같게 남는다.
 */
@Injectable()
export class AssistantActions {
  constructor(
    private readonly office: OfficeService,
    private readonly site: SiteService,
    private readonly checklist: ChecklistService,
    private readonly estimates: EstimatesService,
    private readonly prisma: PrismaService,
  ) {}

  /** 이 사람이 이 제안을 반영할 수 있는지 (제안을 만들 때 · 확인할 때 둘 다 본다) */
  allowed(u: AuthUser, type: ActionType) {
    try {
      mustAccess(u, NEED[type], 'WRITE');
      return true;
    } catch {
      return false;
    }
  }

  /**
   * 제안을 이 사람 · 지금 자료에 맞춘다. 견적 제안은 지금 견적 줄 전체에 바뀜을 적용해
   * 저장할 내용(SaveEstimateDto)과 카드에 보일 바뀜(공급가 전 · 후)을 만든다.
   * 계약된 견적이면 확인할 때 새 버전을 만들어 거기에 반영한다고 카드에 적는다
   */
  async prepare(u: AuthUser, a: AssistantAction): Promise<Prepared> {
    if (!ESTIMATE_ACTIONS.includes(a.type)) return { action: a };
    const e = await this.load(String(a.args.estimateId));
    if (!e) return { error: '견적을 찾지 못했어요.' };
    const head = `${e.no} v${e.version}`;
    if (a.type === 'estimate_new_version')
      return {
        action: {
          ...a,
          args: {
            estimateId: e.id,
            ...(typeof a.args.title === 'string'
              ? { title: a.args.title }
              : {}),
          },
          detail: {
            title: `${head} · ${e.title}`,
            lines: [
              `${head} 의 줄 ${e.items.length}개를 그대로 복사해 작성중 새 버전을 만들어요.`,
            ],
            before: estimateTotals(e.items, e.discountPct).supply,
          },
        },
      };
    const viaNewVersion = e.status === 'CONTRACTED';
    let b: ReturnType<AssistantActions['build']>;
    try {
      b = this.build(u, e, a, viaNewVersion ? 'DRAFT' : e.status);
    } catch (err) {
      return { error: (err as Error).message };
    }
    const errs = await validate(b.save, { whitelist: true });
    if (errs.length)
      return {
        error: '견적 내용이 맞지 않아 고칠 수 없어요. 다시 물어봐 주세요.',
      };
    const lines = [...b.lines];
    if (viaNewVersion) {
      const last = await this.prisma.estimate.findFirst({
        where: { leadId: e.leadId },
        orderBy: { version: 'desc' },
        select: { version: true },
      });
      lines.unshift(
        `계약된 ${head} 는 그대로 두고, 복사한 새 버전 v${(last?.version ?? e.version) + 1} 에 반영해요.`,
      );
    }
    // 원가를 못 보는 사람의 제안에는 원가를 남기지 않는다
    const args = u.canSeeCost ? a.args : stripCost(a.args);
    return {
      action: {
        ...a,
        args,
        detail: {
          title: `${head} · ${e.title}`,
          lines,
          before: b.before,
          after: b.after,
        },
      },
      save: b.save,
      status: b.status,
      viaNewVersion,
    };
  }

  private load(id: string) {
    return this.prisma.estimate.findUnique({
      where: { id },
      include: { items: { orderBy: { sort: 'asc' } } },
    });
  }

  /** 견적 하나에 바뀜(줄 · 할인율 · 비고 · 제목 · 상태)을 적용한 저장 내용. 못 하면 Error */
  private build(
    u: AuthUser,
    e: EstFull,
    a: { type: ActionType; args: Record<string, unknown> },
    curStatus: string,
  ) {
    const g = a.args;
    const r = applyEdit(e.items, a, u.canSeeCost);
    const lines = [...r.lines];
    let discountPct = e.discountPct;
    if (typeof g.discountPct === 'number' && g.discountPct !== e.discountPct) {
      discountPct = g.discountPct;
      lines.push(`할인율 ${e.discountPct}% → ${discountPct}%`);
    }
    let title = e.title;
    if (
      typeof g.title === 'string' &&
      g.title.trim() &&
      g.title.trim() !== e.title
    ) {
      title = g.title.trim();
      lines.push(`제목 → ${title}`);
    }
    let memo = e.memo;
    if (g.memo !== undefined) {
      const m = typeof g.memo === 'string' ? g.memo.trim() || null : null;
      if (m !== (e.memo ?? null)) {
        memo = m;
        lines.push(
          m
            ? `비고 → ${m.length > 60 ? `${m.slice(0, 60)}(이하 생략)` : m}`
            : '비고 지우기',
        );
      }
    }
    let status: 'DRAFT' | 'SENT' | undefined;
    if (
      (g.status === 'DRAFT' || g.status === 'SENT') &&
      g.status !== curStatus
    ) {
      status = g.status;
      lines.push(
        `상태 ${ESTIMATE_STATUS[curStatus as keyof typeof ESTIMATE_STATUS] ?? curStatus} → ${ESTIMATE_STATUS[status]}`,
      );
    }
    if (!lines.length) throw new Error('바뀌는 내용이 없어요.');
    const supply = (rows: { qty: number; price: number }[], d: number) =>
      estimateTotals(rows, d).supply;
    const save = plainToInstance(SaveEstimateDto, {
      title,
      date: iso(e.date),
      discountPct,
      memo,
      items: r.items,
    });
    return {
      save,
      status,
      lines,
      before: supply(e.items, e.discountPct),
      after: supply(r.items, discountPct),
    };
  }

  async run(
    u: AuthUser,
    stored: unknown,
  ): Promise<
    { id: string; kind: string; href?: string } & Record<string, unknown>
  > {
    // 저장해 둔 제안도 한 번 더 같은 검사를 거친다
    const c = await checkAction(stored);
    if ('error' in c) throw new ForbiddenException(c.error);
    const a: AssistantAction = c.action;
    if (!this.allowed(u, a.type))
      throw new ForbiddenException('이 일을 할 권한이 없어요.');
    if (ESTIMATE_ACTIONS.includes(a.type)) return this.runEstimate(u, a);
    switch (a.type) {
      case 'office_event_create': {
        const d = a.args as EventSaveDto;
        // 담당을 안 정했으면 부탁한 사람
        if (!d.allStaff && !d.assigneeIds?.length) d.assigneeIds = [u.id];
        const r = await this.office.addEvent(u, d);
        // 직원의 연차 일정은 승인함으로 간다
        if ('pending' in r)
          return { id: '', kind: 'approval', href: '/office' };
        return { id: r.id, kind: 'event', href: '/office' };
      }
      case 'office_todo_create': {
        const d = a.args as TodoSaveDto;
        if (!d.assigneeIds?.length) d.assigneeIds = [u.id];
        const r = await this.office.addTodo(u, d);
        return {
          id: r.id,
          kind: r.kind,
          href: d.projectId ? `/proj/${d.projectId}` : '/office',
        };
      }
      case 'site_memo_create': {
        const d = a.args as MemoSaveDto;
        const r = await this.site.addMemo(u, d);
        return { id: r.id, kind: 'memo', href: `/proj/${d.projectId}` };
      }
      case 'checklist_done': {
        const id = String(a.args.id);
        const r = await this.checklist.officePatch(u, id, { done: true });
        return { id: r.id, kind: 'check', href: `/proj/${r.projectId}` };
      }
      default:
        throw new BadRequestException('아직 제가 대신 할 수 없는 일이에요.');
    }
  }

  /**
   * 견적: 확인할 때의 견적으로 다시 맞춰 EstimatesService 로 저장 · 상태 · 새 버전.
   * 계약 견적이면(그 사이 계약된 경우 포함) 복사한 새 버전에 같은 바뀜을 반영한다
   */
  private async runEstimate(u: AuthUser, a: AssistantAction) {
    const p = await this.prepare(u, a);
    if ('error' in p) throw new BadRequestException(p.error);
    if (p.action.type === 'estimate_new_version') {
      const n = await this.copy(u, String(a.args.estimateId), a.args.title);
      return {
        id: n.id,
        kind: 'estimate',
        href: `/studio/est/${n.id}`,
        estimateId: n.id,
        no: n.no,
        version: n.version,
      };
    }
    if (!EDIT_TYPES.includes(a.type))
      throw new BadRequestException('아직 제가 대신 할 수 없는 일이에요.');
    let id = String(a.args.estimateId);
    let save = p.save!;
    let status = p.status;
    let made: { no: string; version: number } | null = null;
    if (p.viaNewVersion) {
      const n = await this.copy(u, id);
      const ne = await this.load(n.id);
      const src = await this.load(id);
      if (!ne || !src) throw new BadRequestException('견적을 찾지 못했어요.');
      const map = new Map(src.items.map((x, i) => [x.id, ne.items[i]?.id]));
      try {
        const b = this.build(u, ne, remapItemIds(a, map), ne.status);
        save = b.save;
        status = b.status;
      } catch (err) {
        throw new BadRequestException(
          `새 버전 ${n.no} v${n.version} 은 만들었지만 고치지 못했어요: ${(err as Error).message}`,
        );
      }
      id = n.id;
      made = { no: n.no, version: n.version };
    }
    const saved = await this.estimates.save(u, id, save);
    if (status) await this.estimates.setStatus(u, id, status);
    return {
      id,
      kind: 'estimate',
      href: `/studio/est/${id}`,
      estimateId: id,
      before: p.action.detail?.before,
      after: saved.totals.supply,
      ...(made ?? {}),
    };
  }

  private async copy(u: AuthUser, fromId: string, title?: unknown) {
    const src = await this.prisma.estimate.findUnique({
      where: { id: fromId },
      select: { id: true, leadId: true },
    });
    if (!src) throw new BadRequestException('견적을 찾지 못했어요.');
    return this.estimates.create(u, {
      leadId: src.leadId,
      copyFrom: src.id,
      title: typeof title === 'string' ? title : undefined,
    });
  }
}

/** 견적 제안 args 에서 원가 칸을 뺀다 */
export function stripCost(args: Record<string, unknown>) {
  const drop = (xs: unknown) =>
    Array.isArray(xs)
      ? xs.map((x: Record<string, unknown>) => {
          const rest = { ...x };
          delete rest.cost;
          return rest;
        })
      : xs;
  return {
    ...args,
    ...(args.items ? { items: drop(args.items) } : {}),
    ...(args.changes ? { changes: drop(args.changes) } : {}),
    ...(args.add ? { add: drop(args.add) } : {}),
    ...(args.update ? { update: drop(args.update) } : {}),
  };
}
