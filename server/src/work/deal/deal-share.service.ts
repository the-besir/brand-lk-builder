import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { DealShareComment } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import {
  SHARE_PICKS,
  type ShareContact,
  type ShareDate,
  type ShareQuote,
  type SharePickKey,
} from '@the-besir/shared';
import { AuditService } from '../../audit/audit.service';
import type { AuthUser } from '../../auth/auth.types';
import { sha256 } from '../../common/crypto';
import { FilesService } from '../../files/files.service';
import { NotificationsService } from '../../notifications/notifications.service';
import { PrismaService } from '../../prisma/prisma.service';
import { HomeService } from '../home/home.service';
import type { HomeClientItemDto } from '../home/home.dto';
import { iso, WorkLib } from '../work-lib';
import { DealMoneyService } from './deal-money.service';
import { quoteTotal } from './deal-quote.service';
import {
  designDocs,
  designShow,
  readShareState,
  showAllows,
  type ShareState,
} from './deal-share.view';
import { DealStore, DEAL_KEY } from './deal-store';
import type { ShareCommentDto, ShareExtraDto } from './deal.dto';

const HOUR = 3_600_000;
/** 손님 글 · 가전 가구: 현장 하나에 한 시간 동안 받는 수 */
const PER_HOUR = 20;
/** 현장 하나에 쌓이는 손님 글 · 가전 가구 최대 */
const MAX_PER_PROJECT = 300;
const won = (n: number) => `${n.toLocaleString('ko-KR')}원`;

/**
 * 고객 페이지 꾸미기 (콘솔 share-studio, 메뉴 proj)와 손님 쪽 쓰기(의견 · 가전 가구 · 안내 문자 그만 받기).
 * 손님에게 문자 · 알림톡은 보내지 않는다. 손님이 쓴 것은 현장 담당에게 콘솔 알림으로만 알린다.
 */
@Injectable()
export class DealShareService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly files: FilesService,
    private readonly notifications: NotificationsService,
    private readonly store: DealStore,
    private readonly money: DealMoneyService,
    private readonly home: HomeService,
    private readonly lib: WorkLib,
  ) {}

  /* ───────── 콘솔: 덧붙임 ───────── */

  private state(projectId: string) {
    return readShareState(this.prisma, projectId);
  }

  private async saveState(
    u: AuthUser | null,
    projectId: string,
    s: ShareState,
  ) {
    await this.store.put(u, DEAL_KEY.share(projectId), s);
  }

  private async lead(projectId: string) {
    const p = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: { leadId: true },
    });
    return p?.leadId ?? null;
  }

  async extra(projectId: string) {
    await this.lib.project(projectId);
    const [{ state, base }, comments, leadId, changes, hiddenChanges] =
      await Promise.all([
        this.state(projectId),
        this.comments(projectId),
        this.lead(projectId),
        this.prisma.changeOrder.count({
          where: { projectId, status: { in: ['REQUESTED', 'APPROVED'] } },
        }),
        this.money.hiddenChanges(projectId),
      ]);
    const estimates = leadId
      ? await this.prisma.estimate.findMany({
          where: { leadId },
          orderBy: { version: 'desc' },
          select: {
            id: true,
            no: true,
            version: true,
            title: true,
            date: true,
          },
        })
      : [];
    const { hide, ...rest } = state;
    return {
      ...rest,
      base,
      comments,
      estimates: estimates.map((e) => ({ ...e, date: iso(e.date) })),
      changes,
      hideChanges: hiddenChanges,
      hidden: hide,
    };
  }

  async setExtra(u: AuthUser, projectId: string, d: ShareExtraDto) {
    await this.lib.project(projectId);
    const { state } = await this.state(projectId);
    const titles = d.titles
      ? Object.fromEntries(
          Object.entries(d.titles)
            .slice(0, 30)
            .map(([k, v]) => [
              k.slice(0, 20),
              {
                ...(v?.title ? { title: String(v.title).slice(0, 40) } : {}),
                ...(v?.desc ? { desc: String(v.desc).slice(0, 200) } : {}),
              },
            ]),
        )
      : undefined;
    const next: ShareState = {
      ...state,
      ...(titles ? { titles } : {}),
      ...(d.badge !== undefined ? { badge: d.badge } : {}),
      ...(d.theme !== undefined
        ? { theme: d.theme as ShareState['theme'] }
        : {}),
      ...(d.newsBody !== undefined ? { newsBody: d.newsBody } : {}),
      ...(d.finishNote !== undefined ? { finishNote: d.finishNote } : {}),
      ...(d.finishParts ? { finishParts: [...new Set(d.finishParts)] } : {}),
      ...(d.asLock !== undefined ? { asLock: d.asLock } : {}),
      ...(d.surveyOff !== undefined ? { surveyOff: d.surveyOff } : {}),
      ...(d.sched
        ? {
            sched: {
              view: d.sched.view,
              from: d.sched.from?.slice(0, 10) ?? null,
              to: d.sched.to?.slice(0, 10) ?? null,
            },
          }
        : {}),
      ...(d.contacts
        ? {
            contacts: d.contacts.map((c): ShareContact => ({
              id: c.id || randomUUID(),
              name: c.name.trim(),
              role: c.role.trim(),
              phone: c.phone.trim(),
              kakao: c.kakao?.trim() || null,
            })),
          }
        : {}),
      ...(d.dates
        ? {
            dates: d.dates
              .map((x): ShareDate => ({
                id: x.id || randomUUID(),
                label: x.label.trim(),
                date: x.date.slice(0, 10),
                time: x.time?.trim() || null,
                memo: x.memo?.trim() || null,
              }))
              .sort((a, b) => a.date.localeCompare(b.date)),
          }
        : {}),
      ...(d.designOrder ? { designOrder: d.designOrder } : {}),
    };
    if (next.sched.from && next.sched.to && next.sched.from > next.sched.to)
      throw new BadRequestException('보일 기간의 시작이 끝보다 늦어요.');
    await this.saveState(u, projectId, next);
    if (d.saveBase)
      await this.store.put(u, DEAL_KEY.shareBase, {
        theme: next.theme ?? 'green',
        titles: next.titles,
      });
    await this.audit.log({
      actor: u,
      action: 'project.share.extra',
      target: 'Project',
      targetId: projectId,
      diff: { keys: Object.keys(d) },
    });
    return this.extra(projectId);
  }

  /* ───────── 콘솔: 견적서 고정본 ───────── */

  async pinQuote(u: AuthUser, projectId: string, estimateId: string) {
    await this.lib.project(projectId);
    const leadId = await this.lead(projectId);
    const e = leadId
      ? await this.prisma.estimate.findFirst({
          where: { id: estimateId, leadId },
          include: { items: { orderBy: { sort: 'asc' } } },
        })
      : null;
    if (!e) throw new NotFoundException('이 현장의 견적이 아니에요.');
    const { state } = await this.state(projectId);
    const was = state.quotes.find((q) => q.estimateId === estimateId);
    const t = quoteTotal(e);
    const q: ShareQuote = {
      id: was?.id ?? randomUUID(),
      estimateId,
      no: e.no,
      version: e.version,
      title: e.title,
      date: iso(e.date),
      pinnedAt: new Date().toISOString(),
      showNote: was?.showNote ?? false,
      memo: e.memo,
      // 원가는 넣지 않는다
      items: e.items.map((i) => ({
        space: i.space,
        trade: i.trade,
        name: i.name,
        spec: i.spec ?? '',
        unit: i.unit,
        qty: i.qty,
        price: i.price,
      })),
      totals: {
        sale: t.sale,
        discount: t.discount,
        cut: t.cut,
        supply: t.supply,
        vat: t.vat,
        total: t.total,
      },
    };
    state.quotes = [
      ...state.quotes.filter((x) => x.estimateId !== estimateId),
      q,
    ].sort((a, b) => b.version - a.version);
    await this.saveState(u, projectId, state);
    await this.audit.log({
      actor: u,
      action: 'project.share.quote_pin',
      target: 'Project',
      targetId: projectId,
      diff: { estimateId, no: e.no, total: t.total },
    });
    return this.extra(projectId);
  }

  async quoteNote(u: AuthUser, projectId: string, qid: string, on: boolean) {
    const { state } = await this.state(projectId);
    const q = state.quotes.find((x) => x.id === qid);
    if (!q) throw new NotFoundException('올린 견적서를 찾지 못했어요.');
    q.showNote = on;
    await this.saveState(u, projectId, state);
    return this.extra(projectId);
  }

  async unpinQuote(u: AuthUser, projectId: string, qid: string) {
    const { state } = await this.state(projectId);
    state.quotes = state.quotes.filter((x) => x.id !== qid);
    await this.saveState(u, projectId, state);
    await this.audit.log({
      actor: u,
      action: 'project.share.quote_unpin',
      target: 'Project',
      targetId: projectId,
      diff: { id: qid },
    });
    return this.extra(projectId);
  }

  /* ───────── 콘솔: 하나씩 골라 보이기 ───────── */

  async picks(projectId: string, kind: SharePickKey) {
    await this.lib.project(projectId);
    const { state } = await this.state(projectId);
    const off = (k: keyof ShareState['hide']) => new Set(state.hide[k] ?? []);
    const base = { kind, label: SHARE_PICKS[kind] };
    if (kind === 'sched') {
      const ts = await this.prisma.scheduleTask.findMany({
        where: { projectId },
        orderBy: [{ startDate: 'asc' }, { sort: 'asc' }],
      });
      const h = off('sched');
      return {
        ...base,
        rows: ts.map((t) => ({
          id: t.id,
          label: t.name,
          sub: `${iso(t.startDate)} ~ ${iso(t.endDate)}`,
          on: !h.has(t.id),
        })),
      };
    }
    if (kind === 'news') {
      const ls = await this.prisma.siteLog.findMany({
        where: { projectId },
        orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
        take: 300,
      });
      return {
        ...base,
        rows: ls.map((l) => ({
          id: l.id,
          label: `${iso(l.date)} 현장일지`,
          sub: [l.trades.join(' · '), l.content.slice(0, 40)]
            .filter(Boolean)
            .join(' · '),
          on: l.open,
        })),
      };
    }
    if (kind === 'talk') {
      const cs = await this.prisma.consultLog.findMany({
        where: { projectId },
        orderBy: { createdAt: 'desc' },
        take: 300,
      });
      return {
        ...base,
        rows: cs.map((c) => ({
          id: c.id,
          label: `${iso(c.createdAt)} ${c.kind}`,
          sub: (c.openText ?? '').slice(0, 60),
          on: c.open && !!c.openText,
          ...(c.openText
            ? {}
            : { block: '상담 탭에서 공개할 글을 먼저 적어 주세요' }),
        })),
      };
    }
    if (kind === 'photos') {
      const ps = await this.prisma.sitePhoto.findMany({
        where: { projectId },
        orderBy: [{ takenAt: 'desc' }, { createdAt: 'desc' }],
        take: 500,
        include: { file: { select: { id: true, key: true } } },
      });
      const urls = await this.files.urls(ps.map((p) => p.file));
      return {
        ...base,
        rows: ps.map((p) => ({
          id: p.id,
          label: p.caption || p.trade || '현장 사진',
          sub: iso(p.takenAt),
          on: !p.hidden,
          url: urls[p.file.id] ?? null,
        })),
      };
    }
    if (kind === 'finish') {
      const fs = await this.prisma.finishSelection.findMany({
        where: { projectId },
        orderBy: [{ sort: 'asc' }, { createdAt: 'asc' }],
      });
      const h = off('finish');
      return {
        ...base,
        rows: fs.map((f) => ({
          id: f.id,
          label: f.name,
          sub: [f.space, f.spec].filter(Boolean).join(' · '),
          on: !h.has(f.id),
        })),
      };
    }
    if (kind === 'design') {
      const [show, docs] = await Promise.all([
        designShow(this.prisma, projectId),
        designDocs(this.prisma, projectId),
      ]);
      const urls = await this.files.urls(docs.map((d) => d.file));
      const h = off('design');
      const rank = (id: string) => {
        const i = state.designOrder.indexOf(id);
        return i < 0 ? 9999 : i;
      };
      return {
        ...base,
        rows: docs
          .map((d) => {
            const id = d.root ?? d.id;
            const block =
              show === 'off'
                ? '드라이브 시안 칸이 비공개예요'
                : !showAllows(show, d.file.mime)
                  ? '드라이브 시안 칸 설정으로 이 종류는 안 보여요'
                  : undefined;
            return {
              id,
              label: d.title,
              sub: iso(d.createdAt),
              on: !block && !h.has(id),
              url: urls[d.file.id] ?? null,
              ...(block ? { block } : {}),
            };
          })
          .sort((a, b) => rank(a.id) - rank(b.id)),
      };
    }
    // changes
    const [os, hidden] = await Promise.all([
      this.prisma.changeOrder.findMany({
        where: { projectId, status: { in: ['REQUESTED', 'APPROVED'] } },
        orderBy: { seq: 'asc' },
      }),
      this.money.hiddenChanges(projectId),
    ]);
    const h = new Set(hidden);
    return {
      ...base,
      rows: os.map((o) => ({
        id: o.id,
        label: `변경 ${o.seq} · ${o.title}`,
        sub: won(o.total),
        on: !h.has(o.id),
      })),
    };
  }

  async setPicks(
    u: AuthUser,
    projectId: string,
    kind: SharePickKey,
    ids: string[],
    on: boolean,
  ) {
    await this.lib.project(projectId);
    if (kind === 'news')
      await this.prisma.siteLog.updateMany({
        where: { projectId, id: { in: ids } },
        data: { open: on },
      });
    else if (kind === 'talk')
      await this.prisma.consultLog.updateMany({
        where: {
          projectId,
          id: { in: ids },
          ...(on ? { openText: { not: null } } : {}),
        },
        data: { open: on },
      });
    else if (kind === 'photos')
      await this.prisma.sitePhoto.updateMany({
        where: { projectId, id: { in: ids } },
        data: { hidden: !on },
      });
    else if (kind === 'changes')
      await this.money.setHidden(projectId, ids, !on);
    else {
      const { state } = await this.state(projectId);
      const k = kind;
      const set = new Set(state.hide[k] ?? []);
      for (const id of ids)
        if (on) set.delete(id);
        else set.add(id);
      state.hide[k] = [...set];
      await this.saveState(u, projectId, state);
      // 시안은 드라이브의 '고객 페이지에 보임' 표시도 맞춘다
      if (kind === 'design')
        await this.prisma.driveDoc.updateMany({
          where: {
            projectId,
            OR: [{ id: { in: ids } }, { root: { in: ids } }],
          },
          data: { shared: on },
        });
    }
    await this.audit.log({
      actor: u,
      action: 'project.share.picks',
      target: 'Project',
      targetId: projectId,
      diff: { kind, ids, on },
    });
    return { rows: (await this.picks(projectId, kind)).rows };
  }

  /* ───────── 의견 ───────── */

  private view(c: DealShareComment) {
    return {
      id: c.id,
      at: c.createdAt.toISOString(),
      from: c.from as 'customer' | 'staff',
      name: c.name,
      logId: c.logId,
      text: c.text,
      seen: c.seen,
    };
  }

  async comments(projectId: string) {
    const cs = await this.prisma.dealShareComment.findMany({
      where: { projectId },
      orderBy: { createdAt: 'asc' },
      take: 1000,
    });
    return cs.map((c) => this.view(c));
  }

  private async mustLog(projectId: string, logId: string | null | undefined) {
    if (!logId) return null;
    const l = await this.prisma.siteLog.findFirst({
      where: { id: logId, projectId },
      select: { id: true, open: true },
    });
    if (!l) throw new NotFoundException('현장일지를 찾지 못했어요.');
    return l;
  }

  async staffComment(u: AuthUser, projectId: string, d: ShareCommentDto) {
    await this.lib.project(projectId);
    await this.mustLog(projectId, d.logId);
    const c = await this.prisma.dealShareComment.create({
      data: {
        projectId,
        logId: d.logId ?? null,
        from: 'staff',
        name: u.name,
        text: d.text.trim(),
        seen: true,
        by: u.id,
      },
    });
    await this.audit.log({
      actor: u,
      action: 'project.share.comment',
      target: 'DealShareComment',
      targetId: c.id,
      diff: { projectId },
    });
    return this.comments(projectId);
  }

  async removeComment(u: AuthUser, projectId: string, id: string) {
    const c = await this.prisma.dealShareComment.findFirst({
      where: { id, projectId },
    });
    if (!c) throw new NotFoundException('의견을 찾지 못했어요.');
    await this.prisma.dealShareComment.delete({ where: { id } });
    await this.audit.log({
      actor: u,
      action: 'project.share.comment_delete',
      target: 'DealShareComment',
      targetId: id,
      diff: { projectId, from: c.from, text: c.text.slice(0, 200) },
    });
    return this.comments(projectId);
  }

  async seen(u: AuthUser, projectId: string) {
    await this.lib.project(projectId);
    await this.prisma.dealShareComment.updateMany({
      where: { projectId, from: 'customer', seen: false },
      data: { seen: true },
    });
    return this.comments(projectId);
  }

  /* ───────── 손님 (로그인 없음) ───────── */

  /** ShareService.byToken 과 같은 규칙: 모양 확인 → 해시로 찾기 → 꺼져 있으면 없음 */
  private async byToken(token: string) {
    if (!/^[A-Za-z0-9_-]{40,60}$/.test(token))
      throw new NotFoundException('링크를 찾지 못했어요.');
    const p = await this.prisma.project.findUnique({
      where: { shareTokenHash: sha256(token) },
      select: {
        id: true,
        name: true,
        shareOn: true,
        shareSections: true,
        managerId: true,
        managerIds: true,
        customerName: true,
        lead: { select: { name: true } },
      },
    });
    if (!p || !p.shareOn)
      throw new NotFoundException(
        '링크를 찾지 못했어요. 담당자에게 새 링크를 받아 주세요.',
      );
    return p;
  }

  private managers(p: { managerId: string | null; managerIds: string[] }) {
    return [
      ...new Set([...(p.managerId ? [p.managerId] : []), ...p.managerIds]),
    ];
  }

  private busy() {
    return new HttpException(
      '글이 많이 들어와 잠시 받지 못하고 있어요. 잠시 뒤 다시 해 주세요.',
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }

  async customerComment(token: string, d: ShareCommentDto) {
    const p = await this.byToken(token);
    if (!p.shareSections.includes('news'))
      throw new NotFoundException('현장 소식을 찾지 못했어요.');
    const l = await this.mustLog(p.id, d.logId);
    if (l && !l.open) throw new NotFoundException('현장일지를 찾지 못했어요.');
    const [hour, all] = await Promise.all([
      this.prisma.dealShareComment.count({
        where: {
          projectId: p.id,
          from: 'customer',
          createdAt: { gte: new Date(Date.now() - HOUR) },
        },
      }),
      this.prisma.dealShareComment.count({
        where: { projectId: p.id, from: 'customer' },
      }),
    ]);
    if (hour >= PER_HOUR || all >= MAX_PER_PROJECT) throw this.busy();
    const name = p.customerName || p.lead?.name || '고객';
    const c = await this.prisma.dealShareComment.create({
      data: {
        projectId: p.id,
        logId: l?.id ?? null,
        from: 'customer',
        name: name.slice(0, 30),
        text: d.text.trim(),
      },
    });
    await this.audit.log({
      actor: null,
      action: 'project.share.customer_comment',
      target: 'DealShareComment',
      targetId: c.id,
      diff: { projectId: p.id },
    });
    await this.notifications.notifyUsers(this.managers(p), {
      kind: 'share.comment',
      title: `${p.name}: 손님이 의견을 남겼어요`,
      body: c.text.slice(0, 200),
      link: `/proj?open=${p.id}`,
    });
    return { ok: true };
  }

  async customerItem(token: string, d: HomeClientItemDto) {
    const p = await this.byToken(token);
    const { state } = await this.state(p.id);
    if (
      !p.shareSections.includes('finish') ||
      !state.finishParts.includes(d.kind)
    )
      throw new NotFoundException('가전 · 가구 등록을 찾지 못했어요.');
    const [hour, all] = await Promise.all([
      this.prisma.homeClientItem.count({
        where: {
          projectId: p.id,
          createdAt: { gte: new Date(Date.now() - HOUR) },
        },
      }),
      this.prisma.homeClientItem.count({ where: { projectId: p.id } }),
    ]);
    if (hour >= PER_HOUR || all >= MAX_PER_PROJECT) throw this.busy();
    const r = await this.home.addClientItem(p.id, d);
    await this.audit.log({
      actor: null,
      action: 'project.share.customer_item',
      target: 'HomeClientItem',
      targetId: r.id,
      diff: { projectId: p.id, kind: d.kind, name: d.name },
    });
    await this.notifications.notifyUsers(this.managers(p), {
      kind: 'customer.item',
      title: `${p.name}: 손님이 ${d.kind === 'APPLIANCE' ? '가전' : '가구'}을 적었어요`,
      body: [d.name, d.model, d.size].filter(Boolean).join(' · ').slice(0, 200),
      link: `/proj?open=${p.id}`,
    });
    return { ok: true };
  }

  /** 안내 문자 받기 · 그만 받기. 기록만 한다 (보내는 쪽이 optOut 을 보고 건너뛰어야 한다) */
  async notice(token: string, on: boolean) {
    const p = await this.byToken(token);
    const { state } = await this.state(p.id);
    state.optOut = on ? null : new Date().toISOString();
    await this.saveState(null, p.id, state);
    await this.audit.log({
      actor: null,
      action: on ? 'project.share.notice_on' : 'project.share.notice_off',
      target: 'Project',
      targetId: p.id,
    });
    return { ok: true, optOut: !!state.optOut };
  }
}
