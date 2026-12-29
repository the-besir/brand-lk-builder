import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma, ProjectStatus } from '@prisma/client';
import { AuditService } from '../../audit/audit.service';
import { CONSOLE_KINDS, type AuthUser } from '../../auth/auth.types';
import { PrismaService } from '../../prisma/prisma.service';
import { WeatherService } from '../../weather/weather.service';
import { day, kstToday, WorkLib } from '../work-lib';
import type {
  HomeClientItemDto,
  HomeGroupsDto,
  HomeItemsQueryDto,
  HomeLayoutDto,
  HomeMaterialsDto,
  HomeTaskAlarmDto,
} from './home.dto';
import {
  patchMaterials,
  regionOf,
  uniqueGroups,
  type MaterialView,
} from './home.logic';

/** 진행 현장으로 세는 상태 (옛 대시보드 · 오늘 현장과 같다) */
const ACTIVE: ProjectStatus[] = ['CONTRACTED', 'STARTED', 'IN_PROGRESS'];
/** 고객 가전 · 가구를 홈에서 모아 볼 현장: 준공 · A/S · 중단은 뺀다 */
const OPEN: ProjectStatus[] = [
  'QUOTING',
  'ON_HOLD',
  'CONTRACTED',
  'STARTED',
  'IN_PROGRESS',
];

const KEY = {
  layout: (userId: string) => `home.layout.${userId}`,
  groups: 'home.groups',
  materials: (projectId: string) => `home.materials.${projectId}`,
};

/** 콘솔 직원만 (고객 계정은 막는다) */
export function staffOnly(u: AuthUser) {
  if (!CONSOLE_KINDS.includes(u.kind))
    throw new ForbiddenException('직원만 쓸 수 있어요.');
}

/**
 * 홈 화면: 오늘 요약 · 활동 현황 · 홈 구성(사람마다) · 프로젝트 칸(회사 전체) · 홈 메모 ·
 * 고객이 등록한 가전/가구 · 마감재 보기 설정 · 현장 일정 미리 알림
 */
@Injectable()
export class HomeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly lib: WorkLib,
    private readonly weather: WeatherService,
  ) {}

  private async setting<T>(key: string, fallback: T): Promise<T> {
    const s = await this.prisma.setting.findUnique({ where: { key } });
    return (s?.value as T | undefined) ?? fallback;
  }

  private async put(u: AuthUser, key: string, value: unknown) {
    const v = value as Prisma.InputJsonValue;
    await this.prisma.setting.upsert({
      where: { key },
      create: { key, value: v, updatedBy: u.id },
      update: { value: v, updatedBy: u.id },
    });
  }

  /* ───────── 오늘 · 활동 현황 ───────── */

  /** 오늘 움직이는 공정 (끝나지 않았고 오늘이 기간 안) */
  private todayTasks(today: string) {
    return this.prisma.scheduleTask.count({
      where: {
        done: false,
        startDate: { lte: day(today) },
        endDate: { gte: day(today) },
        project: { deletedAt: null, status: { in: ACTIVE } },
      },
    });
  }

  /** 홈 머리: 오늘 일정 수 · 진행 현장 수 · 회사 지역 지금 날씨 */
  async today() {
    const today = kstToday();
    const [tasks, sites, company] = await Promise.all([
      this.todayTasks(today),
      this.prisma.project.count({
        where: { deletedAt: null, status: { in: ACTIVE } },
      }),
      this.prisma.setting.findUnique({ where: { key: 'company.profile' } }),
    ]);
    const raw = (company?.value as { address?: unknown } | null)?.address;
    const address = typeof raw === 'string' ? raw : '';
    const region = regionOf(address);
    // 회사 주소 지역의 지금 날씨(기상청). 키가 없거나 못 받으면 null — 화면은 날씨를 뺀다.
    // 회사 주소가 비어 있으면 엉뚱한 곳(서울) 날씨를 보이지 않게 날씨를 뺀다
    const w = address.trim() ? await this.weather.now(address, region) : null;
    return { tasks, sites, region, temp: w?.temp ?? null, sky: w?.sky ?? null };
  }

  /** 활동 현황 점: 오늘 움직이는 일정 · 프로젝트 수 · 등록한 일정 수 */
  async pulse() {
    const today = kstToday();
    const [active, projects, tasks] = await Promise.all([
      this.todayTasks(today),
      this.prisma.project.count({ where: { deletedAt: null } }),
      this.prisma.scheduleTask.count({
        where: { project: { deletedAt: null } },
      }),
    ]);
    return { projects, tasks, active };
  }

  /* ───────── 홈 구성 ───────── */

  async layout(u: AuthUser) {
    staffOnly(u);
    const [layout, groups] = await Promise.all([
      this.setting<{ order: string[]; off: string[] } | null>(
        KEY.layout(u.id),
        null,
      ),
      this.groups(),
    ]);
    return { layout, groups };
  }

  /** 회사 전체 프로젝트 칸. jsonb 는 키 순서를 지키지 않아 배열로 두고 객체로 돌려준다 */
  private async groups() {
    const rows = await this.setting<
      { name: string; states: string[] }[] | null
    >(KEY.groups, null);
    return Array.isArray(rows) ? uniqueGroups(rows) : null;
  }

  async saveLayout(u: AuthUser, d: HomeLayoutDto) {
    staffOnly(u);
    const value = { order: [...new Set(d.order)], off: [...new Set(d.off)] };
    await this.put(u, KEY.layout(u.id), value);
    return value;
  }

  async saveGroups(u: AuthUser, d: HomeGroupsDto) {
    const groups = uniqueGroups(d.groups);
    await this.put(
      u,
      KEY.groups,
      Object.entries(groups).map(([name, states]) => ({ name, states })),
    );
    await this.audit.log({
      actor: u,
      action: 'home.groups',
      target: 'Setting',
      targetId: KEY.groups,
      diff: { names: Object.keys(groups) },
    });
    return groups;
  }

  /* ───────── 홈 메모 ───────── */

  /**
   * 홈 '메모 체크리스트' 칸의 현장 메모: 프로젝트 메모 가운데 고정(pinned)했거나 홈에 꽂은 것.
   * 회사 메모(projectId 없음)는 화면이 office/memos 에서 homePinned 로 따로 가져온다
   */
  async memos() {
    const rows = await this.prisma.projectMemo.findMany({
      where: {
        projectId: { not: null },
        project: { deletedAt: null },
        OR: [{ pinned: true }, { homePinned: true }],
      },
      orderBy: { createdAt: 'desc' },
      take: 60,
      select: {
        id: true,
        tag: true,
        title: true,
        content: true,
        projectId: true,
        createdAt: true,
        project: { select: { name: true, alias: true } },
      },
    });
    return rows.map((r) => ({
      id: r.id,
      tag: r.tag,
      title: r.title,
      content: r.content,
      projectId: r.projectId!,
      createdAt: r.createdAt.toISOString(),
      project: r.project?.alias || r.project?.name || '',
    }));
  }

  /* ───────── 고객이 등록한 가전 · 가구 ───────── */

  async items(q: HomeItemsQueryDto) {
    if (q.projectId) await this.lib.project(q.projectId);
    const projects = await this.prisma.project.findMany({
      where: q.projectId
        ? { id: q.projectId }
        : { deletedAt: null, status: { in: OPEN } },
      select: { id: true, name: true, alias: true, customerName: true },
    });
    const byId = new Map(projects.map((p) => [p.id, p]));
    const rows = await this.prisma.homeClientItem.findMany({
      where: { projectId: { in: [...byId.keys()] } },
      orderBy: { createdAt: 'desc' },
      take: 500,
    });
    return rows.map((r) => {
      const p = byId.get(r.projectId);
      return {
        id: r.id,
        projectId: r.projectId,
        project: p?.alias || p?.name || '',
        customer: p?.customerName ?? null,
        kind: r.kind,
        name: r.name,
        model: r.model,
        size: r.size,
        url: r.url,
        checked: r.checked,
        createdAt: r.createdAt.toISOString(),
      };
    });
  }

  async checkItem(u: AuthUser, id: string, checked: boolean) {
    const r = await this.prisma.homeClientItem.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('등록한 제품을 찾지 못했어요.');
    await this.prisma.homeClientItem.update({
      where: { id },
      data: checked
        ? { checked: true, checkedBy: u.id, checkedAt: new Date() }
        : { checked: false, checkedBy: null, checkedAt: null },
    });
    await this.audit.log({
      actor: u,
      action: checked ? 'clientItem.check' : 'clientItem.uncheck',
      target: 'HomeClientItem',
      targetId: id,
    });
    return { id, checked };
  }

  /**
   * 고객 페이지에서 가전 · 가구를 등록한다. 고객 페이지 묶음(share/:token/items)이 토큰을 확인한 뒤 부른다.
   * 알림(customer.item)은 부르는 쪽에서 보낸다
   */
  async addClientItem(projectId: string, d: HomeClientItemDto) {
    await this.lib.project(projectId);
    const url = d.url?.trim() || null;
    if (url && !/^https?:\/\//i.test(url))
      throw new BadRequestException('주소는 http 로 시작해야 해요.');
    const r = await this.prisma.homeClientItem.create({
      data: {
        projectId,
        kind: d.kind,
        name: d.name.trim(),
        model: d.model?.trim() || null,
        size: d.size?.trim() || null,
        url,
      },
    });
    return { id: r.id };
  }

  /** 고객 페이지에 보일 그 현장의 가전 · 가구 */
  async clientItemsOf(projectId: string) {
    const rows = await this.prisma.homeClientItem.findMany({
      where: { projectId },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      name: r.name,
      model: r.model,
      size: r.size,
      url: r.url,
      checked: r.checked,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  /* ───────── 마감재 보기 설정 ───────── */

  async materials(projectId: string) {
    await this.lib.project(projectId);
    return this.setting<MaterialView>(KEY.materials(projectId), {});
  }

  async saveMaterials(u: AuthUser, projectId: string, d: HomeMaterialsDto) {
    await this.lib.project(projectId);
    if (d.trade === undefined && d.hidden === undefined)
      throw new BadRequestException('바꿀 것을 골라 주세요.');
    const cur = await this.setting<MaterialView>(KEY.materials(projectId), {});
    const next = patchMaterials(cur, d.ids, d);
    await this.put(u, KEY.materials(projectId), next);
    await this.audit.log({
      actor: u,
      action: 'finish.view',
      target: 'Project',
      targetId: projectId,
      diff: { ids: d.ids, trade: d.trade ?? null, hidden: d.hidden ?? null },
    });
    return next;
  }

  /* ───────── 현장 일정 미리 알림 ───────── */

  private async task(id: string) {
    const t = await this.prisma.scheduleTask.findFirst({
      where: { id, project: { deletedAt: null } },
      select: { id: true, projectId: true },
    });
    if (!t) throw new NotFoundException('일정을 찾지 못했어요.');
    return t;
  }

  async taskAlarm(id: string) {
    await this.task(id);
    const a = await this.prisma.homeTaskAlarm.findUnique({
      where: { taskId: id },
    });
    return { alarm: a?.alarm ?? null };
  }

  /** 보내는 일은 미리 알림 시계(work/alarms)가 맡는다. 여기서는 값만 남긴다 */
  async saveTaskAlarm(u: AuthUser, id: string, d: HomeTaskAlarmDto) {
    const t = await this.task(id);
    if (d.alarm)
      await this.prisma.homeTaskAlarm.upsert({
        where: { taskId: id },
        create: {
          taskId: id,
          projectId: t.projectId,
          alarm: d.alarm,
          by: u.id,
        },
        update: { alarm: d.alarm, by: u.id, sentAt: null },
      });
    else await this.prisma.homeTaskAlarm.deleteMany({ where: { taskId: id } });
    await this.audit.log({
      actor: u,
      action: 'schedule.alarm',
      target: 'ScheduleTask',
      targetId: id,
      diff: { alarm: d.alarm },
    });
    return { alarm: d.alarm };
  }
}
