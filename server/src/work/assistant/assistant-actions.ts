import { ForbiddenException, Injectable } from '@nestjs/common';
import type { AuthUser } from '../../auth/auth.types';
import { mustAccess } from '../board/board-lib';
import { ChecklistService } from '../board/checklist.service';
import type { EventSaveDto, TodoSaveDto } from '../office/office.dto';
import { OfficeService } from '../office/office.service';
import type { MemoSaveDto } from '../site.dto';
import { SiteService } from '../site.service';
import {
  checkAction,
  type ActionType,
  type AssistantAction,
} from './assistant-lib';

/** 제안마다 그 기능 화면(컨트롤러)이 요구하는 메뉴 권한 */
const NEED: Record<ActionType, string[]> = {
  office_event_create: ['office'],
  office_todo_create: ['office'],
  site_memo_create: ['proj'],
  checklist_done: ['office', 'proj'],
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

  async run(
    u: AuthUser,
    stored: unknown,
  ): Promise<{ id: string; kind: string; href?: string }> {
    // 저장해 둔 제안도 한 번 더 같은 검사를 거친다
    const c = await checkAction(stored);
    if ('error' in c) throw new ForbiddenException(c.error);
    const a: AssistantAction = c.action;
    if (!this.allowed(u, a.type))
      throw new ForbiddenException('이 일을 할 권한이 없어요.');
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
    }
  }
}
