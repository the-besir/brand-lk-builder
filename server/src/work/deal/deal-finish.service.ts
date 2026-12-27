import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import {
  FEE_SPACE,
  MATERIAL_TRADE,
  type FinishGroup,
  type StandardGroup,
} from '@the-besir/shared';
import { AuditService } from '../../audit/audit.service';
import type { AuthUser } from '../../auth/auth.types';
import { FilesService } from '../../files/files.service';
import { FinishesService } from '../../interior/finishes.service';
import { PrismaService } from '../../prisma/prisma.service';
import { WorkLib } from '../work-lib';
import { DealOrderService } from './deal-order.service';
import { DealStore, DEAL_KEY } from './deal-store';
import type {
  FinishCopyDto,
  FinishExtraDto,
  FinishGroupActionDto,
  FinishPickDto,
  FromEstimateDto,
  StandardGroupDto,
} from './deal.dto';

/** 견적 공정 → 마감재 분류 (MATERIAL_TRADE 를 거꾸로) */
const CATEGORY_OF: Record<string, string> = Object.fromEntries(
  Object.entries(MATERIAL_TRADE).map(([c, t]) => [t, c]),
);
export const categoryOfTrade = (trade: string) => CATEGORY_OF[trade] ?? '기타';

/** 저장한 그룹 + 마감재 줄에만 있는 공간(마감재 그룹으로) */
export function mergeGroups(saved: FinishGroup[], spaces: string[]) {
  const out = saved.filter(
    (g, i) => saved.findIndex((x) => x.name === g.name) === i,
  );
  for (const s of spaces)
    if (!out.some((g) => g.name === s)) out.push({ name: s, kind: 'MAT' });
  return out;
}

/**
 * 프로젝트 > 거래 > 마감재 (메뉴 proj). 줄 자체(FinishSelection)는 기존 projects/:id/finishes API 가 다루고,
 * 여기서는 그룹 · 표준 그룹 · 견적에서 가져오기 · 복제 · 라이브러리에서 담기 · 묶음 작업 · 덧붙는 값을 다룬다.
 */
@Injectable()
export class DealFinishService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly files: FilesService,
    private readonly finishes: FinishesService,
    private readonly orders: DealOrderService,
    private readonly store: DealStore,
    private readonly lib: WorkLib,
  ) {}

  /* ───────── 목록 (덧붙는 값 포함) ───────── */

  /**
   * 마감재 목록 + 브랜드 · 모델 · 치수 · 직접 붙인 사진 · 발주 자리.
   * 기존 GET projects/:id/finishes 도 이 모양을 주도록 바꾸면 화면이 같은 값을 본다(리드 확인)
   */
  async list(u: AuthUser, projectId: string) {
    const [rows, xs, idx] = await Promise.all([
      this.finishes.list(u, projectId),
      this.prisma.dealFinishExtra.findMany({ where: { projectId } }),
      this.orders.finishIndex(projectId),
    ]);
    const ex = new Map(xs.map((x) => [x.finishId, x]));
    const photoIds = xs.flatMap((x) => (x.photoId ? [x.photoId] : []));
    const photos = photoIds.length
      ? await this.prisma.fileObject.findMany({
          where: { id: { in: photoIds } },
          select: { id: true, key: true },
        })
      : [];
    const urls = await this.files.urls(photos);
    return rows.map((r) => {
      const x = ex.get(r.id);
      const own = x?.photoId ? (urls[x.photoId] ?? null) : null;
      const o = idx.get(r.id);
      return {
        ...r,
        brand: x?.brand || r.material?.brand || null,
        model: x?.model || null,
        w: x?.w ?? null,
        d: x?.d ?? null,
        h: x?.h ?? null,
        ownPhoto: !!own,
        photoUrl: own ?? r.photoUrl,
        order: o
          ? o
          : r.expense
            ? {
                expenseId: r.expense.id,
                status: r.expense.status,
                state: r.expense.status === 'REQUESTED' ? 'WAIT' : 'DONE',
              }
            : null,
      };
    });
  }

  /* ───────── 그룹 ───────── */

  async groups(projectId: string) {
    await this.lib.project(projectId);
    const [saved, rows, unordered] = await Promise.all([
      this.store.field<FinishGroup[]>(projectId, 'finishGroups', []),
      this.prisma.finishSelection.findMany({
        where: { projectId },
        orderBy: [{ sort: 'asc' }, { createdAt: 'asc' }],
        select: { space: true },
      }),
      this.orders.unorderedFinishes(projectId),
    ]);
    return {
      groups: mergeGroups(
        saved,
        rows.map((r) => r.space),
      ),
      unordered: unordered.length,
    };
  }

  async setGroups(u: AuthUser, projectId: string, groups: FinishGroup[]) {
    await this.lib.project(projectId);
    const clean = mergeGroups(
      groups.map((g) => ({ name: g.name.trim(), kind: g.kind })),
      [],
    );
    await this.store.setField(projectId, 'finishGroups', clean);
    await this.audit.log({
      actor: u,
      action: 'deal.finish.groups',
      target: 'Project',
      targetId: projectId,
      diff: { groups: clean.map((g) => g.name) },
    });
    return this.groups(projectId);
  }

  private async addGroups(projectId: string, add: FinishGroup[]) {
    const saved = await this.store.field<FinishGroup[]>(
      projectId,
      'finishGroups',
      [],
    );
    const next = mergeGroups([...saved, ...add], []);
    if (next.length !== saved.length)
      await this.store.setField(projectId, 'finishGroups', next);
  }

  private async nextSort(projectId: string) {
    const last = await this.prisma.finishSelection.findFirst({
      where: { projectId },
      orderBy: { sort: 'desc' },
      select: { sort: true },
    });
    return (last?.sort ?? -1) + 1;
  }

  /* ───────── 견적에서 가져오기 ───────── */

  async fromEstimate(u: AuthUser, projectId: string, d: FromEstimateDto) {
    const p = await this.prisma.project.findFirst({
      where: { id: projectId, deletedAt: null },
      select: { leadId: true },
    });
    if (!p) throw new NotFoundException('현장을 찾지 못했어요.');
    const e = p.leadId
      ? await this.prisma.estimate.findFirst({
          where: { id: d.estimateId, leadId: p.leadId },
          include: {
            items: {
              orderBy: { sort: 'asc' },
              include: { material: { select: { category: true } } },
            },
          },
        })
      : null;
    if (!e) throw new NotFoundException('이 현장의 견적이 아니에요.');
    const want = new Set(d.itemIds);
    const items = e.items.filter(
      (i) => want.has(i.id) && i.space !== FEE_SPACE,
    );
    const have = await this.prisma.finishSelection.findMany({
      where: { projectId },
      select: { space: true, name: true },
    });
    const key = (s: string, n: string) => `${s}|${n}`;
    const seen = new Set(have.map((h) => key(h.space, h.name)));
    let sort = await this.nextSort(projectId);
    const data: Prisma.FinishSelectionCreateManyInput[] = [];
    let skipped = 0;
    for (const i of items) {
      const space = (d.by === 'space' ? i.space : i.trade).slice(0, 40);
      if (seen.has(key(space, i.name))) {
        skipped++;
        continue;
      }
      seen.add(key(space, i.name));
      data.push({
        projectId,
        sort: sort++,
        space,
        category: i.material?.category ?? categoryOfTrade(i.trade),
        materialId: i.materialId,
        name: i.name,
        spec: i.spec,
        qty: i.qty,
        unit: i.unit,
        by: u.id,
      });
    }
    if (data.length) await this.prisma.finishSelection.createMany({ data });
    await this.addGroups(
      projectId,
      [...new Set(data.map((x) => x.space))].map((name) => ({
        name,
        kind: 'MAT' as const,
      })),
    );
    await this.audit.log({
      actor: u,
      action: 'deal.finish.from_estimate',
      target: 'Project',
      targetId: projectId,
      diff: { estimateId: e.id, added: data.length, skipped },
    });
    return { added: data.length, skipped };
  }

  /* ───────── 표준 그룹 (회사 공통) ───────── */

  standard() {
    return this.store.setting<StandardGroup[]>(DEAL_KEY.standard, []);
  }

  async setStandard(u: AuthUser, groups: StandardGroupDto[]) {
    const clean: StandardGroup[] = groups.map((g) => ({
      id: g.id,
      name: g.name.trim(),
      kind: g.kind,
      items: g.items.map((i) => ({
        name: i.name.trim(),
        materialId: i.materialId ?? null,
        category: i.category,
        ...(i.trade ? { trade: i.trade } : {}),
        ...(i.brand ? { brand: i.brand } : {}),
        ...(i.spec ? { spec: i.spec } : {}),
        ...(i.unit ? { unit: i.unit } : {}),
        qty: i.qty ?? null,
      })),
    }));
    await this.store.put(u, DEAL_KEY.standard, clean);
    await this.audit.log({
      actor: u,
      action: 'deal.standard',
      target: 'Setting',
      targetId: DEAL_KEY.standard,
      diff: { groups: clean.length },
    });
    return clean;
  }

  /** 표준 그룹을 이 현장에 넣는다 (같은 그룹 · 같은 이름 품목은 건너뛴다) */
  async applyStandard(u: AuthUser, projectId: string, ids: string[]) {
    await this.lib.project(projectId);
    const std = (await this.standard()).filter((g) => ids.includes(g.id));
    if (!std.length) throw new NotFoundException('표준 그룹을 찾지 못했어요.');
    const have = await this.prisma.finishSelection.findMany({
      where: { projectId },
      select: { space: true, name: true },
    });
    const seen = new Set(have.map((h) => `${h.space}|${h.name}`));
    let sort = await this.nextSort(projectId);
    const data: Prisma.FinishSelectionCreateManyInput[] = [];
    const extras: { i: number; brand: string }[] = [];
    for (const g of std)
      for (const it of g.items) {
        const k = `${g.name}|${it.name}`;
        if (seen.has(k)) continue;
        seen.add(k);
        if (it.brand) extras.push({ i: data.length, brand: it.brand });
        data.push({
          projectId,
          sort: sort++,
          space: g.name,
          category: it.category || '기타',
          materialId: it.materialId ?? null,
          name: it.name,
          spec: it.spec ?? null,
          unit: it.unit ?? null,
          qty: it.qty ?? null,
          by: u.id,
        });
      }
    const made = data.length
      ? await this.prisma.finishSelection.createManyAndReturn({
          data,
          select: { id: true },
        })
      : [];
    if (extras.length)
      await this.prisma.dealFinishExtra.createMany({
        data: extras.map((x) => ({
          finishId: made[x.i].id,
          projectId,
          brand: x.brand,
        })),
        skipDuplicates: true,
      });
    await this.addGroups(
      projectId,
      std.map((g) => ({ name: g.name, kind: g.kind })),
    );
    await this.audit.log({
      actor: u,
      action: 'deal.finish.standard',
      target: 'Project',
      targetId: projectId,
      diff: { groups: std.map((g) => g.name), added: data.length },
    });
    return { groups: std.length, added: data.length };
  }

  /** 이 현장의 그룹들을 표준 그룹으로 저장 (같은 이름이 있으면 바꾼다) */
  async saveStandard(u: AuthUser, projectId: string) {
    const [{ groups }, rows, xs, std] = await Promise.all([
      this.groups(projectId),
      this.prisma.finishSelection.findMany({
        where: { projectId },
        orderBy: [{ sort: 'asc' }, { createdAt: 'asc' }],
        include: { material: { select: { brand: true } } },
      }),
      this.prisma.dealFinishExtra.findMany({ where: { projectId } }),
      this.standard(),
    ]);
    const ex = new Map(xs.map((x) => [x.finishId, x]));
    const mine: StandardGroup[] = groups.map((g) => ({
      id: std.find((s) => s.name === g.name)?.id ?? randomUUID(),
      name: g.name,
      kind: g.kind,
      items: rows
        .filter((r) => r.space === g.name)
        .map((r) => ({
          name: r.name,
          materialId: r.materialId,
          category: r.category,
          brand: ex.get(r.id)?.brand || r.material?.brand || undefined,
          spec: r.spec ?? undefined,
          unit: r.unit ?? undefined,
          qty: r.qty,
        })),
    }));
    const next = [
      ...std.filter((s) => !mine.some((m) => m.name === s.name)),
      ...mine,
    ].slice(0, 100);
    await this.store.put(u, DEAL_KEY.standard, next);
    await this.audit.log({
      actor: u,
      action: 'deal.standard.save',
      target: 'Project',
      targetId: projectId,
      diff: { groups: mine.map((m) => m.name) },
    });
    return next;
  }

  /* ───────── 복제 · 담기 ───────── */

  private async rows(projectId: string, ids: string[]) {
    const rs = await this.prisma.finishSelection.findMany({
      where: { projectId, id: { in: ids } },
      orderBy: [{ sort: 'asc' }, { createdAt: 'asc' }],
    });
    if (rs.length !== new Set(ids).size)
      throw new NotFoundException(
        '마감재 줄을 찾지 못했어요. 새로고침해 주세요.',
      );
    return rs;
  }

  /** 줄 순서를 다시 매긴다 (ids 순서대로, 나머지는 뒤에) */
  private async renumber(projectId: string, ids: string[]) {
    const all = await this.prisma.finishSelection.findMany({
      where: { projectId },
      orderBy: [{ sort: 'asc' }, { createdAt: 'asc' }],
      select: { id: true },
    });
    const pick = new Set(ids);
    const order = [
      ...ids.filter((i) => all.some((a) => a.id === i)),
      ...all.filter((a) => !pick.has(a.id)).map((a) => a.id),
    ];
    await this.prisma.$transaction(
      order.map((id, i) =>
        this.prisma.finishSelection.update({
          where: { id },
          data: { sort: i },
        }),
      ),
    );
  }

  /** 다른 그룹(또는 같은 그룹 바로 아래)으로 복제. 상태는 미정, 발주와는 이어지지 않는다 */
  async copy(u: AuthUser, projectId: string, d: FinishCopyDto) {
    await this.lib.project(projectId);
    const src = await this.rows(projectId, d.ids);
    const xs = await this.prisma.dealFinishExtra.findMany({
      where: { finishId: { in: src.map((s) => s.id) } },
    });
    const ex = new Map(xs.map((x) => [x.finishId, x]));
    const space = d.space.trim();
    let sort = await this.nextSort(projectId);
    const made: { from: string; id: string }[] = [];
    for (const s of src) {
      const f = await this.prisma.finishSelection.create({
        data: {
          projectId,
          sort: sort++,
          space,
          category: s.category,
          materialId: s.materialId,
          name: s.name,
          spec: s.spec,
          qty: s.qty,
          unit: s.unit,
          note: s.note,
          by: u.id,
        },
      });
      made.push({ from: s.id, id: f.id });
      const x = ex.get(s.id);
      if (x)
        await this.prisma.dealFinishExtra.create({
          data: {
            finishId: f.id,
            projectId,
            brand: x.brand,
            model: x.model,
            w: x.w,
            d: x.d,
            h: x.h,
            photoId: d.photo ? x.photoId : null,
          },
        });
    }
    if (d.dup) {
      const all = await this.prisma.finishSelection.findMany({
        where: { projectId },
        orderBy: [{ sort: 'asc' }, { createdAt: 'asc' }],
        select: { id: true },
      });
      const newIds = new Set(made.map((m) => m.id));
      const order: string[] = [];
      for (const a of all) {
        if (newIds.has(a.id)) continue;
        order.push(a.id);
        for (const m of made) if (m.from === a.id) order.push(m.id);
      }
      await this.renumber(projectId, order);
    }
    await this.addGroups(projectId, [{ name: space, kind: 'MAT' }]);
    await this.audit.log({
      actor: u,
      action: 'deal.finish.copy',
      target: 'Project',
      targetId: projectId,
      diff: { from: d.ids, space, count: made.length },
    });
    return { added: made.length };
  }

  /** 마감재 라이브러리에서 고른 품목을 그룹에 담는다 */
  async pick(u: AuthUser, projectId: string, d: FinishPickDto) {
    await this.lib.project(projectId);
    const ms = await this.prisma.material.findMany({
      where: { id: { in: d.items.map((i) => i.materialId) } },
    });
    const byId = new Map(ms.map((m) => [m.id, m]));
    if (d.items.some((i) => !byId.has(i.materialId)))
      throw new NotFoundException('라이브러리 품목을 찾지 못했어요.');
    let sort = await this.nextSort(projectId);
    const space = d.space.trim();
    await this.prisma.finishSelection.createMany({
      data: d.items.map((i) => {
        const m = byId.get(i.materialId)!;
        return {
          projectId,
          sort: sort++,
          space,
          category: m.category,
          materialId: m.id,
          name: m.name,
          spec: m.spec,
          unit: m.unit,
          qty: i.qty ?? null,
          by: u.id,
        };
      }),
    });
    await this.addGroups(projectId, [{ name: space, kind: 'MAT' }]);
    await this.audit.log({
      actor: u,
      action: 'deal.finish.pick',
      target: 'Project',
      targetId: projectId,
      diff: { space, count: d.items.length },
    });
    return { added: d.items.length };
  }

  /* ───────── 묶음 작업 · 덧붙는 값 (마감재 목록을 돌려준다) ───────── */

  async groupAction(u: AuthUser, projectId: string, d: FinishGroupActionDto) {
    await this.lib.project(projectId);
    if (d.action === 'sort') await this.renumber(projectId, d.ids);
    else if (d.action === 'rename') {
      if (!d.space)
        throw new BadRequestException('바꿀 그룹 이름을 적어 주세요.');
      await this.rows(projectId, d.ids);
      await this.prisma.finishSelection.updateMany({
        where: { projectId, id: { in: d.ids } },
        data: { space: d.space.trim() },
      });
    } else if (d.action === 'remove') {
      const rs = await this.rows(projectId, d.ids);
      const idx = await this.orders.finishIndex(projectId);
      if (rs.some((r) => r.expenseId || idx.get(r.id)?.state === 'DONE'))
        throw new BadRequestException(
          '발주완료한 마감재가 있어요. 발주 탭에서 그 줄을 먼저 지워 주세요.',
        );
      await this.prisma.$transaction([
        this.prisma.dealFinishExtra.deleteMany({
          where: { finishId: { in: d.ids } },
        }),
        this.prisma.finishSelection.deleteMany({
          where: { projectId, id: { in: d.ids } },
        }),
      ]);
    } else {
      // 확정하고 발주 대기로
      const rs = await this.rows(projectId, d.ids);
      const cand = rs.filter((r) => r.status === 'CANDIDATE').map((r) => r.id);
      if (cand.length)
        await this.prisma.finishSelection.updateMany({
          where: { id: { in: cand } },
          data: { status: 'CONFIRMED', confirmedAt: new Date() },
        });
      await this.orders.collect(u, projectId, d.ids);
    }
    await this.audit.log({
      actor: u,
      action: `deal.finish.${d.action}`,
      target: 'Project',
      targetId: projectId,
      diff: { ids: d.ids, space: d.space },
    });
    return this.list(u, projectId);
  }

  async setExtra(
    u: AuthUser,
    projectId: string,
    fid: string,
    d: FinishExtraDto,
  ) {
    await this.rows(projectId, [fid]);
    if (d.photoId) {
      const [f] = await this.lib.ownFiles(u, [d.photoId]);
      if (!f.mime.startsWith('image/'))
        throw new BadRequestException('사진 파일을 골라 주세요.');
    }
    const data = {
      brand: d.brand === undefined ? undefined : d.brand.trim() || null,
      model: d.model === undefined ? undefined : d.model.trim() || null,
      w: d.w,
      d: d.d,
      h: d.h,
      photoId: d.photoId,
    };
    await this.prisma.dealFinishExtra.upsert({
      where: { finishId: fid },
      create: { finishId: fid, projectId, ...data },
      update: data,
    });
    await this.audit.log({
      actor: u,
      action: 'deal.finish.extra',
      target: 'FinishSelection',
      targetId: fid,
      diff: { projectId, ...d },
    });
    return this.list(u, projectId);
  }
}
