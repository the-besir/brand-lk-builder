import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  DESIGN_MAX_SHOTS,
  DESIGN_PRESETS,
  MATERIAL_TRADE,
  TRADES,
  cleanDesign,
  designLines,
  designQty,
  presetDesign,
  presetForPyeong,
  type DesignData,
  type DesignMaterial,
  type DesignPreset,
} from '@the-besir/shared';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import { FilesService } from '../files/files.service';
import { PrismaService } from '../prisma/prisma.service';
import type { EstimateItemDto } from './estimate.dto';
import { EstimatesService } from './estimates.service';
import type {
  CreateDesignDto,
  DesignPanoDto,
  DesignShotDto,
  DesignToEstimateDto,
  SaveDesignDto,
} from './design.dto';

/**
 * 보이는 캡처(목록 · 개수 · 손님 링크): 방마다 미리 구운 360° 실사(kind 'pano')를 빼고,
 * AI 실사가 대신하는 원본 3D 캡처도 뺀다
 */
export const SHOWN_SHOT = {
  kind: { not: 'pano' },
  renders: { none: {} },
} as const;

/** pano 캡션에 넣는 정보: 어느 방 · 눈 자리(mm) · 구울 때의 시안 지문 */
interface PanoMeta {
  room: string;
  x: number;
  y: number;
  hash: string;
}
const panoMeta = (c: string | null): PanoMeta | null => {
  try {
    const m = JSON.parse(c ?? '') as PanoMeta;
    return typeof m.room === 'string' && typeof m.hash === 'string' ? m : null;
  } catch {
    return null;
  }
};

/** 마감재 분류 → 견적 공종 (없는 공종이면 기타·관리) */
export const designTrade = (category: string) => {
  const t = MATERIAL_TRADE[category];
  return t && (TRADES as readonly string[]).includes(t) ? t : '기타·관리';
};

const MAT_SELECT = {
  id: true,
  category: true,
  brand: true,
  name: true,
  spec: true,
  unit: true,
  price: true,
  photo: { select: { id: true, key: true } },
} as const;

/**
 * 3D 상담 스튜디오 (메뉴 studio). 손님(문의)마다 평면 여러 장, 3D 캡처, 마감재를 고른 면은 견적 줄로.
 * 평면은 저장할 때 cleanDesign 으로 다듬어 개수 · 크기 · 색을 막는다.
 */
@Injectable()
export class DesignService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly files: FilesService,
    private readonly estimates: EstimatesService,
  ) {}

  async list(leadId?: string) {
    const ds = await this.prisma.design.findMany({
      where: leadId ? { leadId } : {},
      orderBy: { updatedAt: 'desc' },
      take: leadId ? 50 : 60,
      include: {
        lead: { select: { id: true, name: true, areaPyeong: true } },
        estimate: {
          select: { id: true, no: true, version: true, status: true },
        },
        shots: {
          where: SHOWN_SHOT,
          orderBy: { sort: 'asc' },
          take: 1,
          include: { file: { select: { id: true, key: true } } },
        },
        _count: { select: { shots: { where: SHOWN_SHOT } } },
      },
    });
    const urls = await this.files.urls(
      ds.flatMap((d) => d.shots.map((s) => s.file)),
    );
    return ds.map((d) => {
      const data = cleanDesign(d.data);
      const q = designQty(data);
      return {
        id: d.id,
        leadId: d.leadId,
        leadName: d.lead.name,
        name: d.name,
        shared: d.shared,
        rooms: data.rooms.length,
        innerM2: q.innerM2,
        innerPyeong: q.innerPyeong,
        shots: d._count.shots,
        thumb: d.shots[0] ? (urls[d.shots[0].file.id] ?? null) : null,
        estimate: d.estimate,
        updatedAt: d.updatedAt.toISOString(),
      };
    });
  }

  async get(id: string) {
    const d = await this.prisma.design.findUnique({
      where: { id },
      include: {
        lead: {
          select: { id: true, name: true, areaPyeong: true, siteName: true },
        },
        estimate: {
          select: { id: true, no: true, version: true, status: true },
        },
        shots: {
          orderBy: { sort: 'asc' },
          include: { file: { select: { id: true, key: true } } },
        },
      },
    });
    if (!d) throw new NotFoundException('3D 시안을 찾지 못했어요.');
    const data = cleanDesign(d.data);
    const used = this.materialIds(data);
    const mats = used.length
      ? await this.prisma.material.findMany({
          where: { id: { in: used } },
          select: MAT_SELECT,
        })
      : [];
    const urls = await this.files.urls([
      ...d.shots.map((s) => s.file),
      ...mats.flatMap((m) => (m.photo ? [m.photo] : [])),
    ]);
    return {
      id: d.id,
      name: d.name,
      shared: d.shared,
      lead: d.lead,
      data,
      qty: designQty(data),
      materials: mats.map((m) => this.matView(m, urls)),
      source: d.source ?? null,
      estimate: d.estimate,
      shots: this.shown(d.shots).map((s) => {
        const src = s.sourceId
          ? d.shots.find((o) => o.id === s.sourceId)
          : undefined;
        return {
          id: s.id,
          kind: s.kind,
          caption: s.caption,
          url: urls[s.file.id] ?? null,
          source: src
            ? {
                id: src.id,
                caption: src.caption,
                url: urls[src.file.id] ?? null,
              }
            : null,
          createdAt: s.createdAt.toISOString(),
        };
      }),
      panos: d.shots.flatMap((s) => {
        const m = s.kind === 'pano' ? panoMeta(s.caption) : null;
        const url = urls[s.file.id];
        return m && url
          ? [{ id: s.id, roomId: m.room, x: m.x, y: m.y, hash: m.hash, url }]
          : [];
      }),
      updatedAt: d.updatedAt.toISOString(),
    };
  }

  /** 고를 마감재 (사용 중인 것, 판매 단가 · 사진 — 원가는 안 보낸다) */
  async materials() {
    const ms = await this.prisma.material.findMany({
      where: { active: true },
      orderBy: [{ category: 'asc' }, { name: 'asc' }],
      take: 1000,
      select: MAT_SELECT,
    });
    const urls = await this.files.urls(
      ms.flatMap((m) => (m.photo ? [m.photo] : [])),
    );
    return ms.map((m) => this.matView(m, urls));
  }

  async create(u: AuthUser, d: CreateDesignDto) {
    const lead = await this.prisma.lead.findUnique({
      where: { id: d.leadId },
      select: { id: true, areaPyeong: true },
    });
    if (!lead) throw new NotFoundException('문의를 찾지 못했어요.');
    let data: DesignData;
    let name: string;
    if (d.copyFrom) {
      const src = await this.prisma.design.findFirst({
        where: { id: d.copyFrom, leadId: d.leadId },
      });
      if (!src) throw new NotFoundException('복사할 시안을 찾지 못했어요.');
      data = cleanDesign(src.data);
      name = d.name?.trim() || `${src.name} 복사`;
    } else {
      const preset: DesignPreset = d.preset ?? presetForPyeong(lead.areaPyeong);
      data = presetDesign(preset);
      const n = await this.prisma.design.count({ where: { leadId: d.leadId } });
      name =
        d.name?.trim() ||
        `${n + 1}안 ${DESIGN_PRESETS[preset].label.split(' ')[0]}`;
    }
    const r = await this.prisma.design.create({
      data: {
        leadId: d.leadId,
        name: name.slice(0, 40),
        data: data as unknown as Prisma.InputJsonValue,
        createdBy: u.id,
      },
    });
    await this.audit.log({
      actor: u,
      action: 'design.create',
      target: 'Design',
      targetId: r.id,
      diff: { leadId: d.leadId, preset: d.preset, copyFrom: d.copyFrom },
    });
    return this.get(r.id);
  }

  async save(u: AuthUser, id: string, d: SaveDesignDto) {
    const old = await this.prisma.design.findUnique({ where: { id } });
    if (!old) throw new NotFoundException('3D 시안을 찾지 못했어요.');
    const data = d.data === undefined ? undefined : cleanDesign(d.data);
    await this.prisma.design.update({
      where: { id },
      data: {
        name: d.name?.trim() || undefined,
        shared: d.shared,
        data: data as unknown as Prisma.InputJsonValue | undefined,
      },
    });
    if (d.shared !== undefined && d.shared !== old.shared)
      await this.audit.log({
        actor: u,
        action: 'design.share',
        target: 'Design',
        targetId: id,
        diff: { shared: d.shared },
      });
    return this.get(id);
  }

  async remove(u: AuthUser, id: string) {
    const d = await this.prisma.design.findUnique({
      where: { id },
      include: { shots: { select: { fileId: true } } },
    });
    if (!d) throw new NotFoundException('3D 시안을 찾지 못했어요.');
    await this.prisma.design.delete({ where: { id } });
    await this.files.remove(d.shots.map((s) => s.fileId));
    await this.audit.log({
      actor: u,
      action: 'design.delete',
      target: 'Design',
      targetId: id,
      diff: { leadId: d.leadId, name: d.name },
    });
  }

  async addShot(u: AuthUser, id: string, d: DesignShotDto) {
    const n = await this.prisma.designShot.count({
      where: { designId: id, ...SHOWN_SHOT },
    });
    if (!(await this.prisma.design.count({ where: { id } })))
      throw new NotFoundException('3D 시안을 찾지 못했어요.');
    if (n >= DESIGN_MAX_SHOTS)
      throw new BadRequestException(
        `캡처는 ${DESIGN_MAX_SHOTS}장까지예요. 안 쓰는 캡처를 지워 주세요.`,
      );
    await this.checkFile(u, d.fileId);
    await this.prisma.designShot.create({
      data: {
        designId: id,
        fileId: d.fileId,
        sort: n,
        caption: d.caption?.trim() || null,
      },
    });
    await this.touch(id);
    return this.get(id);
  }

  /**
   * 360° 실사 한 자리를 저장 (같은 자리의 예전 것은 지운다). roomId 는 자리 이름: 첫 자리는 방 id, 그다음은 방id#1 · #2 …(1m 간격). 3D 화면이 알아서 굽고 올린다.
   * hash 는 구울 때의 시안 지문: 평면 · 가구 · 마감이 바뀌면 화면이 다시 굽는다.
   */
  async putPano(u: AuthUser, id: string, d: DesignPanoDto) {
    if (!(await this.prisma.design.count({ where: { id } })))
      throw new NotFoundException('3D 시안을 찾지 못했어요.');
    await this.checkFile(u, d.fileId);
    const old = await this.prisma.designShot.findMany({
      where: { designId: id, kind: 'pano' },
      select: { fileId: true, caption: true },
    });
    const drop = old.filter((o) => panoMeta(o.caption)?.room === d.roomId);
    // 로드뷰식: 방마다 1m 간격으로 자리가 여럿이라 (예전 자리 그림이 남아 있을 수도 있어) 넉넉히
    if (old.length - drop.length >= 300)
      throw new BadRequestException('360° 실사는 시안마다 300장까지예요.');
    const meta: PanoMeta = { room: d.roomId, x: d.x, y: d.y, hash: d.hash };
    await this.prisma.designShot.create({
      data: {
        designId: id,
        fileId: d.fileId,
        sort: 1000,
        kind: 'pano',
        caption: JSON.stringify(meta),
      },
    });
    if (drop.length) await this.files.remove(drop.map((o) => o.fileId));
    const s = await this.prisma.designShot.findUniqueOrThrow({
      where: { fileId: d.fileId },
    });
    const [f] = await this.prisma.fileObject.findMany({
      where: { id: d.fileId },
      select: { id: true, key: true },
    });
    const urls = await this.files.urls(f ? [f] : []);
    return {
      id: s.id,
      roomId: d.roomId,
      x: d.x,
      y: d.y,
      hash: d.hash,
      url: urls[d.fileId] ?? null,
    };
  }

  async removeShot(id: string, shotId: string) {
    const s = await this.prisma.designShot.findFirst({
      where: { id: shotId, designId: id },
    });
    if (!s) throw new NotFoundException('캡처를 찾지 못했어요.');
    await this.files.remove([s.fileId]);
    await this.touch(id);
    return this.get(id);
  }

  /** 견적에 넣을 줄 미리 보기 */
  async lines(id: string) {
    const d = await this.prisma.design.findUnique({ where: { id } });
    if (!d) throw new NotFoundException('3D 시안을 찾지 못했어요.');
    const data = cleanDesign(d.data);
    const lines = designLines(data, await this.designMats(data), designTrade);
    const ests = await this.prisma.estimate.findMany({
      where: { leadId: d.leadId },
      orderBy: { version: 'desc' },
      select: { id: true, no: true, version: true, title: true, status: true },
    });
    return {
      lines,
      noMaterial:
        data.rooms.length * 3 -
        lines.filter((l) => l.surface !== 'opening').length,
      estimates: ests,
    };
  }

  /**
   * 견적에 넣기: estimateId 가 있으면 그 견적(같은 손님, 계약 전) 뒤에 줄을 더하고, 없으면 새 버전을 만든다.
   * 원가는 견적 저장이 마감재 라이브러리 원가로 채운다(원가를 못 보는 직원도)
   */
  async toEstimate(u: AuthUser, id: string, d: DesignToEstimateDto) {
    const ds = await this.prisma.design.findUnique({ where: { id } });
    if (!ds) throw new NotFoundException('3D 시안을 찾지 못했어요.');
    const data = cleanDesign(ds.data);
    const lines = designLines(data, await this.designMats(data), designTrade);
    if (!lines.length)
      throw new BadRequestException(
        '마감재를 고른 면이 없어요. 방의 바닥 · 벽 · 천장에 라이브러리 마감재를 골라 주세요.',
      );
    let estimateId = d.estimateId;
    if (estimateId) {
      const e = await this.prisma.estimate.findUnique({
        where: { id: estimateId },
        select: { leadId: true, status: true },
      });
      if (!e || e.leadId !== ds.leadId)
        throw new NotFoundException('이 손님의 견적을 찾지 못했어요.');
      if (e.status === 'CONTRACTED')
        throw new BadRequestException(
          '계약된 견적에는 넣을 수 없어요. 새 버전으로 넣어 주세요.',
        );
    } else {
      estimateId = (await this.estimates.create(u, { leadId: ds.leadId })).id;
    }
    const e = await this.prisma.estimate.findUniqueOrThrow({
      where: { id: estimateId },
      include: { items: { orderBy: { sort: 'asc' } } },
    });
    const keep: EstimateItemDto[] = e.items.map((it) => ({
      id: it.id,
      space: it.space,
      trade: it.trade,
      name: it.name,
      spec: it.spec,
      unit: it.unit,
      qty: it.qty,
      price: it.price,
      cost: u.canSeeCost ? it.cost : undefined,
      materialId: it.materialId,
    }));
    if (keep.length + lines.length > 500)
      throw new BadRequestException('견적 줄이 500개를 넘어요.');
    await this.estimates.save(u, estimateId, {
      title: e.title,
      date: e.date.toISOString().slice(0, 10),
      discountPct: e.discountPct,
      memo: e.memo,
      items: [
        ...keep,
        ...lines.map((l) => ({
          space: l.space,
          trade: l.trade,
          name: l.name,
          spec: l.spec,
          unit: l.unit,
          qty: l.qty,
          price: l.price,
          materialId: l.materialId,
        })),
      ],
    });
    // 시안 목록 · 편집 화면에 '견적 있음'으로 보이게 마지막으로 넣은 견적을 적어 둔다 (고친 시각은 그대로)
    await this.prisma
      .$executeRaw`UPDATE "Design" SET "estimateId" = ${estimateId} WHERE id = ${id}`;
    await this.audit.log({
      actor: u,
      action: 'design.estimate',
      target: 'Design',
      targetId: id,
      diff: { estimateId, no: e.no, lines: lines.length, new: !d.estimateId },
    });
    return {
      estimateId,
      no: e.no,
      added: lines.length,
      guess: lines.filter((l) => l.guess).length,
    };
  }

  /** 손님 견적 링크의 '3D 시안' (보이기로 한 시안의 캡처만) */
  async forLink(leadId: string) {
    const ds = await this.prisma.design.findMany({
      where: { leadId, shared: true, shots: { some: SHOWN_SHOT } },
      orderBy: { createdAt: 'asc' },
      include: {
        shots: {
          where: SHOWN_SHOT,
          orderBy: { sort: 'asc' },
          include: { file: { select: { id: true, key: true } } },
        },
      },
    });
    const urls = await this.files.urls(
      ds.flatMap((d) => d.shots.map((s) => s.file)),
    );
    return ds.map((d) => {
      const q = designQty(cleanDesign(d.data));
      return {
        name: d.name,
        innerPyeong: q.innerPyeong,
        rooms: q.rooms.map((r) => ({ name: r.name, floorM2: r.floorM2 })),
        shots: d.shots.flatMap((s) =>
          urls[s.file.id]
            ? [{ url: urls[s.file.id]!, caption: s.caption, kind: s.kind }]
            : [],
        ),
      };
    });
  }

  /** 캡처를 넣거나 지우면 시안 목록의 '고침' 시각도 바뀌게 */
  private touch(id: string) {
    return this.prisma.design.update({
      where: { id },
      data: { updatedAt: new Date() },
    });
  }

  /** 캡처 모음에 보일 것: pano 와 AI 실사가 대신하는 원본 캡처를 뺀다 */
  private shown<
    T extends { id: string; kind: string; sourceId: string | null },
  >(shots: T[]) {
    const replaced = new Set(
      shots.flatMap((s) => (s.sourceId ? [s.sourceId] : [])),
    );
    return shots.filter((s) => s.kind !== 'pano' && !replaced.has(s.id));
  }

  private materialIds(d: DesignData) {
    return [
      ...new Set([
        ...d.rooms.flatMap((r) =>
          [r.floor, r.wall, r.ceiling].flatMap((f) =>
            f.materialId ? [f.materialId] : [],
          ),
        ),
        ...d.openings.flatMap((o) => (o.materialId ? [o.materialId] : [])),
      ]),
    ];
  }

  private async designMats(d: DesignData): Promise<DesignMaterial[]> {
    const ids = this.materialIds(d);
    if (!ids.length) return [];
    return this.prisma.material.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        category: true,
        brand: true,
        name: true,
        spec: true,
        unit: true,
        price: true,
      },
    });
  }

  private matView(
    m: {
      id: string;
      category: string;
      brand: string | null;
      name: string;
      spec: string | null;
      unit: string;
      price: number;
      photo: { id: string; key: string } | null;
    },
    urls: Record<string, string | null>,
  ) {
    return {
      id: m.id,
      category: m.category,
      brand: m.brand,
      name: m.name,
      spec: m.spec,
      unit: m.unit,
      price: m.price,
      photoUrl: m.photo ? (urls[m.photo.id] ?? null) : null,
    };
  }

  /** 이 사람이 방금 올린 사진이고 아직 아무 데도 안 붙었는지 */
  private async checkFile(u: AuthUser, id: string) {
    const f = await this.prisma.fileObject.findUnique({
      where: { id },
      select: {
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
    if (!f)
      throw new BadRequestException(
        '올린 캡처를 찾지 못했어요. 다시 찍어 주세요.',
      );
    if (
      f.uploadedBy !== u.id ||
      f.sitePhoto ||
      f.expenseFile ||
      f.material ||
      f.asPhoto ||
      f.projectDoc ||
      f.punchPhoto ||
      f.inspectionPhoto ||
      f.designShot ||
      !f.mime.startsWith('image/')
    )
      throw new BadRequestException('이 사진은 붙일 수 없어요.');
  }
}
