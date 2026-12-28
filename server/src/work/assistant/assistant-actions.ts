import {
  BadRequestException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { estimateTotals } from '@the-besir/shared';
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
  type ActionType,
  type AssistantAction,
} from './assistant-lib';

/** 계약된 견적을 고치라고 하면 이 문구와 함께 새 버전 만들기로 바꾼다 */
export const CONTRACTED_NOTE =
  '계약된 견적은 고칠 수 없어서 새 버전을 먼저 만들어요. 새 버전이 생기면 같은 부탁을 한 번 더 해 주세요.';

type Prepared =
  | { action: AssistantAction; save?: SaveEstimateDto; note?: string }
  | { error: string };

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
   * 저장할 내용(SaveEstimateDto)과 카드에 보일 바뀜(판매가 합계 전 · 후)을 만든다.
   * 계약된 견적을 고치라고 하면 새 버전 만들기로 바꾼다
   */
  async prepare(u: AuthUser, a: AssistantAction): Promise<Prepared> {
    if (!ESTIMATE_ACTIONS.includes(a.type)) return { action: a };
    const estimateId = String(a.args.estimateId);
    const e = await this.prisma.estimate.findUnique({
      where: { id: estimateId },
      include: { items: { orderBy: { sort: 'asc' } } },
    });
    if (!e) return { error: '견적을 찾지 못했어요.' };
    const head = `${e.no} v${e.version}`;
    const supply = (rows: { qty: number; price: number }[]) =>
      estimateTotals(rows, e.discountPct).supply;
    const before = supply(e.items);
    const copy = (title?: string): AssistantAction => ({
      type: 'estimate_new_version',
      args: { estimateId: e.id, ...(title ? { title } : {}) },
      summary: `${head} 를 복사해 새 버전 만들기`,
      detail: {
        title: `${head} · ${e.title}`,
        lines: [
          `${head} 의 줄 ${e.items.length}개를 그대로 복사해 작성중 새 버전을 만들어요.`,
        ],
        before,
      },
    });
    if (a.type === 'estimate_new_version')
      return {
        action: {
          ...copy(typeof a.args.title === 'string' ? a.args.title : undefined),
          summary: a.summary,
        },
      };
    if (e.status === 'CONTRACTED')
      return { action: copy(), note: CONTRACTED_NOTE };
    let r: ReturnType<typeof applyEdit>;
    try {
      r = applyEdit(e.items, a, u.canSeeCost);
    } catch (err) {
      return { error: (err as Error).message };
    }
    const save = plainToInstance(SaveEstimateDto, {
      title: e.title,
      date: iso(e.date),
      discountPct: e.discountPct,
      items: r.items,
    });
    const errs = await validate(save, { whitelist: true });
    if (errs.length)
      return {
        error: '견적 내용이 맞지 않아 고칠 수 없어요. 다시 물어봐 주세요.',
      };
    // 원가를 못 보는 사람의 제안에는 원가를 남기지 않는다
    const args = u.canSeeCost ? a.args : stripCost(a.args);
    return {
      action: {
        ...a,
        args,
        detail: {
          title: `${head} · ${e.title}`,
          lines: r.lines,
          before,
          after: supply(r.items),
        },
      },
      save,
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

  /** 견적: 확인할 때의 견적으로 다시 맞춰 EstimatesService 로 저장 · 새 버전 */
  private async runEstimate(u: AuthUser, a: AssistantAction) {
    const p = await this.prepare(u, a);
    if ('error' in p) throw new BadRequestException(p.error);
    if (p.note)
      throw new BadRequestException(
        '그 사이 견적이 계약돼서 고칠 수 없어요. 새 버전을 만들어 주세요.',
      );
    if (p.action.type === 'estimate_new_version') {
      const src = await this.prisma.estimate.findUnique({
        where: { id: String(a.args.estimateId) },
        select: { id: true, leadId: true },
      });
      if (!src) throw new BadRequestException('견적을 찾지 못했어요.');
      const n = await this.estimates.create(u, {
        leadId: src.leadId,
        copyFrom: src.id,
        title: typeof a.args.title === 'string' ? a.args.title : undefined,
      });
      return {
        id: n.id,
        kind: 'estimate',
        href: `/studio/est/${n.id}`,
        estimateId: n.id,
        no: n.no,
        version: n.version,
      };
    }
    const id = String(a.args.estimateId);
    const saved = await this.estimates.save(u, id, p.save!);
    return {
      id,
      kind: 'estimate',
      href: `/studio/est/${id}`,
      estimateId: id,
      before: p.action.detail?.before,
      after: saved.totals.supply,
    };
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
  };
}
