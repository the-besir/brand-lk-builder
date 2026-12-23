import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  INSPECTION_ITEMS,
  INSPECTION_MAX_PHOTOS,
  type InspectionResult,
  type TRADES,
} from '@the-besir/shared';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import { FilesService } from '../files/files.service';
import { PrismaService } from '../prisma/prisma.service';
import type { SaveInspectionDto } from './inspection.dto';
import { PunchService } from './punch.service';

const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const kstToday = () =>
  new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);

export interface InspectionItem {
  key: string;
  label: string;
  result: InspectionResult | null;
  note: string | null;
  /** '고칠 것'으로 넘긴 손볼 곳 */
  punchId: string | null;
  punchNo: number | null;
}

/** 공종의 기본 점검 항목 (없으면 빈 배열 = 점검 안 해도 되는 공종) */
export const templateFor = (trade: string) =>
  INSPECTION_ITEMS[trade as (typeof TRADES)[number]] ?? [];

/** 점검해야 하는 공정: 기본 항목이 있는 공종이고, 끝냈거나 끝날 날이 오늘이거나 지났다 */
export const inspectionDue = (
  t: { trade: string; done: boolean; endDate: string },
  today: string,
) => templateFor(t.trade).length > 0 && (t.done || t.endDate <= today);

/** 새 점검표 항목 (기본 항목에서) */
export const freshItems = (trade: string): InspectionItem[] =>
  templateFor(trade).map((label, i) => ({
    key: `t${i}`,
    label,
    result: null,
    note: null,
    punchId: null,
    punchNo: null,
  }));

/**
 * 저장할 항목 정리: 키가 같으면 넘긴 손볼 곳은 이어 간다. 새 키는 n0, n1 … 로 붙인다.
 * 끝낼 때(finish)는 모든 항목 결과가 있어야 한다
 */
export function mergeItems(
  prev: InspectionItem[],
  given: {
    key?: string;
    label: string;
    result?: InspectionResult | null;
    note?: string | null;
  }[],
  finish: boolean,
): InspectionItem[] {
  if (!given.length)
    throw new BadRequestException('점검 항목을 하나 이상 적어 주세요.');
  const old = new Map(prev.map((i) => [i.key, i]));
  const used = new Set<string>();
  let n = 0;
  const out = given.map((g) => {
    let key = g.key && old.has(g.key) && !used.has(g.key) ? g.key : '';
    if (!key) {
      while (old.has(`n${n}`) || used.has(`n${n}`)) n++;
      key = `n${n}`;
    }
    used.add(key);
    const o = old.get(key);
    const label = g.label.trim();
    if (!label) throw new BadRequestException('항목 이름을 적어 주세요.');
    return {
      key,
      label,
      result: g.result ?? null,
      note: g.note?.trim() || null,
      punchId: o?.punchId ?? null,
      punchNo: o?.punchNo ?? null,
    };
  });
  if (finish) {
    const left = out.filter((i) => !i.result).length;
    if (left)
      throw new BadRequestException(
        `결과를 안 고른 항목이 ${left}개 있어요. 모두 고른 뒤 점검을 끝내 주세요.`,
      );
  }
  return out;
}

/** 점검 요약 (준공 확인 · 오늘 현장) */
export function inspectionSummary(
  tasks: {
    trade: string;
    done: boolean;
    endDate: string;
    name: string;
    status: string | null;
  }[],
  today: string,
) {
  const needed = tasks.filter((t) => templateFor(t.trade).length > 0);
  const due = needed.filter((t) => inspectionDue(t, today));
  const done = needed.filter((t) => t.status === 'DONE');
  return {
    needed: needed.length,
    done: done.length,
    pending: due.filter((t) => t.status !== 'DONE').map((t) => t.name),
  };
}

const include = {
  photos: {
    include: { file: { select: { id: true, key: true } } },
    orderBy: { createdAt: 'asc' },
  },
} satisfies Prisma.InspectionInclude;
type Row = Prisma.InspectionGetPayload<{ include: typeof include }>;

/**
 * 품질 점검표 (현장 '품질 점검' 탭, 메뉴 proj). 공정마다 한 장.
 * - 항목은 공종 기본 항목에서 시작하고 더하거나 고칠 수 있다
 * - 점검을 끝내면 '고칠 것' 항목은 손볼 곳으로 넘어간다(그 공정 업체 · 공종으로). 끝낸 뒤 고쳐 저장해도 새 '고칠 것'은 넘긴다
 * - 사진은 비공개 저장소, 직원이 올린 · 아무 데도 안 붙은 사진만
 * - 고객 페이지: 끝낸 점검표 중 '고객 페이지에 보이기'인 것만, 내부 메모는 빼고
 */
@Injectable()
export class InspectionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly files: FilesService,
    private readonly punch: PunchService,
  ) {}

  private async view(rows: Row[]) {
    const urls = await this.files.urls(
      rows.flatMap((r) => r.photos.map((p) => p.file)),
    );
    const ids = [
      ...new Set(rows.map((r) => r.doneBy).filter((x): x is string => !!x)),
    ];
    const users = ids.length
      ? await this.prisma.user.findMany({
          where: { id: { in: ids } },
          select: { id: true, name: true },
        })
      : [];
    return rows.map(({ photos, ...r }) => ({
      ...r,
      items: r.items as unknown as InspectionItem[],
      doneByName: r.doneBy
        ? (users.find((u) => u.id === r.doneBy)?.name ?? null)
        : null,
      photos: photos.map((p) => ({
        id: p.id,
        itemKey: p.itemKey,
        url: urls[p.file.id] ?? null,
      })),
    }));
  }

  async list(projectId: string) {
    const p = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: { id: true },
    });
    if (!p) throw new NotFoundException('현장을 찾지 못했어요.');
    const today = kstToday();
    const [tasks, rows] = await Promise.all([
      this.prisma.scheduleTask.findMany({
        where: { projectId },
        orderBy: [{ startDate: 'asc' }, { sort: 'asc' }],
        select: {
          id: true,
          trade: true,
          name: true,
          startDate: true,
          endDate: true,
          done: true,
          vendor: true,
        },
      }),
      this.prisma.inspection.findMany({
        where: { projectId },
        include,
        orderBy: { createdAt: 'asc' },
      }),
    ]);
    const views = await this.view(rows);
    const list = tasks.map((t) => {
      const v = {
        ...t,
        startDate: iso(t.startDate)!,
        endDate: iso(t.endDate)!,
      };
      const ins = views.find((x) => x.taskId === t.id) ?? null;
      return {
        task: v,
        template: templateFor(t.trade),
        due: inspectionDue(v, today),
        inspection: ins,
      };
    });
    return {
      today,
      tasks: list,
      /** 공정을 지워 연결이 끊긴 점검표 */
      orphans: views.filter((x) => !x.taskId),
      summary: inspectionSummary(
        list.map((l) => ({ ...l.task, status: l.inspection?.status ?? null })),
        today,
      ),
    };
  }

  async save(
    u: AuthUser,
    projectId: string,
    taskId: string,
    d: SaveInspectionDto,
  ) {
    const task = await this.prisma.scheduleTask.findFirst({
      where: { id: taskId, projectId },
      select: { id: true, trade: true, name: true, vendorId: true },
    });
    if (!task) throw new NotFoundException('공정을 찾지 못했어요.');
    const had = await this.prisma.inspection.findUnique({
      where: { taskId },
      include: { photos: { select: { id: true } } },
    });
    const finish = !!d.done || had?.status === 'DONE';
    const prev =
      (had?.items as unknown as InspectionItem[] | undefined) ??
      freshItems(task.trade);
    const items = d.items
      ? mergeItems(prev, d.items, finish)
      : mergeItems(prev, prev, finish);
    const photos = d.photos ?? [];
    if ((had?.photos.length ?? 0) + photos.length > INSPECTION_MAX_PHOTOS)
      throw new BadRequestException(
        `사진은 한 점검표에 ${INSPECTION_MAX_PHOTOS}장까지예요.`,
      );
    const keys = new Set(items.map((i) => i.key));
    if (photos.some((p) => p.itemKey && !keys.has(p.itemKey)))
      throw new BadRequestException('사진을 붙일 항목을 찾지 못했어요.');
    await this.checkFiles(
      u,
      photos.map((p) => p.fileId),
    );

    // 끝낼 때: 아직 안 넘긴 '고칠 것'을 손볼 곳으로
    const made: number[] = [];
    if (finish)
      for (const i of items)
        if (i.result === 'fix' && !i.punchId) {
          const r = await this.punch.fromInspection(u, projectId, {
            content: `[${task.name} 점검] ${i.label}${i.note ? ` · ${i.note}` : ''}`,
            trade: task.trade,
            vendorId: task.vendorId,
          });
          i.punchId = r.id;
          i.punchNo = r.no;
          made.push(r.no);
        }

    const data = {
      trade: task.trade,
      title: task.name,
      items: items as unknown as Prisma.InputJsonValue,
      ...(d.note !== undefined ? { note: d.note?.trim() || null } : {}),
      ...(d.shared !== undefined ? { shared: d.shared } : {}),
      ...(finish && had?.status !== 'DONE'
        ? { status: 'DONE', doneAt: new Date(), doneBy: u.id }
        : {}),
    };
    const ins = had
      ? await this.prisma.inspection.update({ where: { id: had.id }, data })
      : await this.prisma.inspection.create({
          data: { ...data, projectId, taskId, createdBy: u.id },
        });
    if (photos.length)
      await this.prisma.inspectionPhoto.createMany({
        data: photos.map((p) => ({
          inspectionId: ins.id,
          fileId: p.fileId,
          itemKey: p.itemKey || null,
        })),
      });
    await this.audit.log({
      actor: u,
      action:
        finish && had?.status !== 'DONE'
          ? 'inspection.done'
          : 'inspection.save',
      target: 'Inspection',
      targetId: ins.id,
      diff: {
        projectId,
        taskId,
        results: items.map((i) => i.result),
        photos: photos.length,
        punch: made,
      },
    });
    return { ...(await this.list(projectId)), punchMade: made };
  }

  async reopen(u: AuthUser, projectId: string, taskId: string) {
    const ins = await this.one(projectId, taskId);
    if (ins.status !== 'DONE')
      throw new BadRequestException('아직 끝내지 않은 점검표예요.');
    await this.prisma.inspection.update({
      where: { id: ins.id },
      data: { status: 'DRAFT', doneAt: null, doneBy: null },
    });
    await this.audit.log({
      actor: u,
      action: 'inspection.reopen',
      target: 'Inspection',
      targetId: ins.id,
      diff: { projectId, taskId },
    });
    return this.list(projectId);
  }

  async removePhoto(
    u: AuthUser,
    projectId: string,
    taskId: string,
    photoId: string,
  ) {
    const ins = await this.one(projectId, taskId);
    const ph = await this.prisma.inspectionPhoto.findFirst({
      where: { id: photoId, inspectionId: ins.id },
    });
    if (!ph) throw new NotFoundException('사진을 찾지 못했어요.');
    await this.prisma.inspectionPhoto.delete({ where: { id: photoId } });
    await this.files.remove([ph.fileId]);
    return this.list(projectId);
  }

  /** 점검표 지우기 (넘긴 손볼 곳은 남는다) */
  async remove(u: AuthUser, projectId: string, id: string) {
    const ins = await this.prisma.inspection.findFirst({
      where: { id, projectId },
      include: { photos: { select: { fileId: true } } },
    });
    if (!ins) throw new NotFoundException('점검표를 찾지 못했어요.');
    await this.prisma.inspection.delete({ where: { id } });
    await this.files.remove(ins.photos.map((p) => p.fileId));
    await this.audit.log({
      actor: u,
      action: 'inspection.remove',
      target: 'Inspection',
      targetId: id,
      diff: { projectId, title: ins.title, status: ins.status },
    });
    return this.list(projectId);
  }

  /** 오늘 현장: 점검해야 하는데 안 끝낸 공정 */
  async pendingFor(projectIds: string[], today = kstToday()) {
    if (!projectIds.length) return [];
    const tasks = await this.prisma.scheduleTask.findMany({
      where: {
        projectId: { in: projectIds },
        trade: { in: Object.keys(INSPECTION_ITEMS) },
        OR: [
          { done: true },
          { endDate: { lte: new Date(`${today}T00:00:00Z`) } },
        ],
      },
      orderBy: [{ endDate: 'asc' }, { sort: 'asc' }],
      select: {
        id: true,
        projectId: true,
        trade: true,
        name: true,
        endDate: true,
        inspection: { select: { status: true } },
      },
    });
    return tasks
      .filter((t) => t.inspection?.status !== 'DONE')
      .map((t) => ({
        projectId: t.projectId,
        taskId: t.id,
        trade: t.trade,
        name: t.name,
        endDate: iso(t.endDate)!,
        started: !!t.inspection,
      }));
  }

  /** 준공 확인 창: 점검 요약 */
  async summaryFor(projectId: string) {
    const tasks = await this.prisma.scheduleTask.findMany({
      where: { projectId },
      select: {
        trade: true,
        done: true,
        endDate: true,
        name: true,
        inspection: { select: { status: true } },
      },
    });
    return inspectionSummary(
      tasks.map((t) => ({
        ...t,
        endDate: iso(t.endDate)!,
        status: t.inspection?.status ?? null,
      })),
      kstToday(),
    );
  }

  /** 고객 페이지: 끝낸 · 보이기로 한 점검표 (내부 메모 · 사람 이름 없이) */
  async forShare(projectId: string) {
    const rows = await this.prisma.inspection.findMany({
      where: { projectId, status: 'DONE', shared: true },
      include,
      orderBy: { doneAt: 'asc' },
    });
    if (!rows.length) return null;
    const urls = await this.files.urls(
      rows.flatMap((r) => r.photos.map((p) => p.file)),
    );
    return rows.map((r) => ({
      id: r.id,
      trade: r.trade,
      title: r.title,
      doneAt: r.doneAt?.toISOString() ?? null,
      items: (r.items as unknown as InspectionItem[]).map((i) => ({
        key: i.key,
        label: i.label,
        result: i.result,
        note: i.note,
        punchNo: i.punchNo,
      })),
      photos: r.photos.map((p) => ({
        id: p.id,
        itemKey: p.itemKey,
        url: urls[p.file.id] ?? null,
      })),
    }));
  }

  private async one(projectId: string, taskId: string) {
    const ins = await this.prisma.inspection.findFirst({
      where: { taskId, projectId },
    });
    if (!ins) throw new NotFoundException('점검표를 찾지 못했어요.');
    return ins;
  }

  private async checkFiles(u: AuthUser, ids: string[]) {
    if (!ids.length) return;
    if (new Set(ids).size !== ids.length)
      throw new BadRequestException('같은 사진이 두 번 들어 있어요.');
    const fs = await this.prisma.fileObject.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        uploadedBy: true,
        mime: true,
        sitePhoto: { select: { id: true } },
        expenseFile: { select: { id: true } },
        material: { select: { id: true } },
        asPhoto: { select: { id: true } },
        projectDoc: { select: { id: true } },
        punchPhoto: { select: { id: true } },
        inspectionPhoto: { select: { id: true } },
        designShot: { select: { id: true } },
      },
    });
    if (fs.length !== ids.length)
      throw new BadRequestException(
        '올린 사진을 찾지 못했어요. 다시 올려 주세요.',
      );
    if (
      fs.some(
        (f) =>
          f.uploadedBy !== u.id ||
          !f.mime.startsWith('image/') ||
          f.sitePhoto ||
          f.expenseFile ||
          f.material ||
          f.asPhoto ||
          f.projectDoc ||
          f.punchPhoto ||
          f.inspectionPhoto ||
          f.designShot,
      )
    )
      throw new BadRequestException(
        '이 사진은 쓸 수 없어요. 새로 올려 주세요.',
      );
  }
}
