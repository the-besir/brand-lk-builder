import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { HomeWarehousePack, Prisma } from '@prisma/client';
import { AuditService } from '../../audit/audit.service';
import type { AuthUser } from '../../auth/auth.types';
import { FilesService } from '../../files/files.service';
import { PrismaService } from '../../prisma/prisma.service';
import type { HomeOrderItemDto, HomeWarehouseDto } from './home.dto';
import { WAREHOUSE_EXAMPLE } from './home.logic';

export const LOGO_SHAPES = ['square', 'wide'] as const;
export type LogoShape = (typeof LOGO_SHAPES)[number];
type LogoSet = Partial<Record<LogoShape, string>>;
const LOGO_KEY = 'home.logo';
export const LOGO_MAX = 2 * 1024 * 1024;

/** 파일 앞 바이트로 이미지 종류를 본다 (보낸 content-type 은 믿지 않는다) */
export function sniffImage(b: Buffer): string | null {
  if (
    b.length >= 8 &&
    b
      .subarray(0, 8)
      .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  )
    return 'image/png';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff)
    return 'image/jpeg';
  if (
    b.length >= 12 &&
    b.subarray(0, 4).toString('latin1') === 'RIFF' &&
    b.subarray(8, 12).toString('latin1') === 'WEBP'
  )
    return 'image/webp';
  return null;
}

/** 품목 한 줄을 화면이 쓰는 모양으로 */
const item = (l: Partial<HomeOrderItemDto>) => ({
  name: String(l.name ?? '').trim(),
  brand: String(l.brand ?? '').trim(),
  spec: String(l.spec ?? '').trim(),
  unit: String(l.unit ?? '').trim() || '개',
  qty: Math.round(Number(l.qty ?? 1) * 1000) / 1000 || 1,
  note: String(l.note ?? '').trim(),
});

const pack = (p: HomeWarehousePack) => ({
  id: p.id,
  title: p.title,
  trade: p.trade,
  items: (Array.isArray(p.items) ? p.items : []).map((x) =>
    item(x as Partial<HomeOrderItemDto>),
  ),
});

/** 회사 로고(고객 페이지 · 문의 폼)와 회사 발주 창고 */
@Injectable()
export class HomeAssetService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly files: FilesService,
  ) {}

  /* ───────── 회사 로고 ───────── */

  private async logos(): Promise<LogoSet> {
    const s = await this.prisma.setting.findUnique({
      where: { key: LOGO_KEY },
    });
    return (s?.value as LogoSet | null) ?? {};
  }

  private async saveLogos(u: AuthUser, v: LogoSet) {
    await this.prisma.setting.upsert({
      where: { key: LOGO_KEY },
      create: { key: LOGO_KEY, value: v, updatedBy: u.id },
      update: { value: v, updatedBy: u.id },
    });
  }

  /** 등록한 모양들 */
  async logoShapes() {
    const v = await this.logos();
    return LOGO_SHAPES.filter((s) => !!v[s]);
  }

  async putLogo(u: AuthUser, shape: LogoShape, body: Buffer) {
    if (!body.length || body.length > LOGO_MAX)
      throw new BadRequestException(
        '2MB 이하 PNG, JPG, WebP 파일을 선택해 주세요.',
      );
    const mime = sniffImage(body);
    if (!mime)
      throw new BadRequestException(
        '2MB 이하 PNG, JPG, WebP 파일을 선택해 주세요.',
      );
    const f = await this.files.saveBuffer(
      u.id,
      body,
      mime,
      `logo-${shape}`,
      'logo',
    );
    const cur = await this.logos();
    const old = cur[shape];
    await this.saveLogos(u, { ...cur, [shape]: f.id });
    if (old) await this.files.remove([old]).catch(() => undefined);
    await this.audit.log({
      actor: u,
      action: 'company.logo',
      target: 'Setting',
      targetId: LOGO_KEY,
      diff: { shape, fileId: f.id },
    });
    return this.logoShapes();
  }

  async removeLogo(u: AuthUser, shape: LogoShape) {
    const cur = await this.logos();
    const old = cur[shape];
    if (old) {
      const next = { ...cur };
      delete next[shape];
      await this.saveLogos(u, next);
      await this.files.remove([old]).catch(() => undefined);
      await this.audit.log({
        actor: u,
        action: 'company.logo.delete',
        target: 'Setting',
        targetId: LOGO_KEY,
        diff: { shape },
      });
    }
    return this.logoShapes();
  }

  /** 로고 파일. 그 모양이 없으면 다른 모양으로 대신한다. 둘 다 없으면 null */
  async logoFile(shape: LogoShape) {
    const v = await this.logos();
    const id = v[shape] ?? v[shape === 'square' ? 'wide' : 'square'];
    return id ? this.files.read(id) : null;
  }

  /* ───────── 발주 창고 ───────── */

  async warehouse() {
    const rows = await this.prisma.homeWarehousePack.findMany({
      orderBy: [{ sort: 'asc' }, { createdAt: 'asc' }],
      take: 1000,
    });
    return rows.map(pack);
  }

  private items(d: HomeWarehouseDto) {
    const items = d.items.map(item).filter((l) => l.name);
    if (!items.length)
      throw new BadRequestException('품목을 하나 이상 골라 주세요.');
    return items as unknown as Prisma.InputJsonValue;
  }

  async addPack(u: AuthUser, d: HomeWarehouseDto) {
    const last = await this.prisma.homeWarehousePack.aggregate({
      _max: { sort: true },
    });
    const p = await this.prisma.homeWarehousePack.create({
      data: {
        title: d.title.trim(),
        trade: d.trade.trim(),
        items: this.items(d),
        sort: (last._max.sort ?? 0) + 1,
        by: u.id,
      },
    });
    await this.audit.log({
      actor: u,
      action: 'warehouse.create',
      target: 'HomeWarehousePack',
      targetId: p.id,
    });
    return this.warehouse();
  }

  /** 창고 묶음 고치기 (deal/warehouse/:id PUT 도 이걸 쓰면 된다) */
  async savePack(u: AuthUser, id: string, d: HomeWarehouseDto) {
    const p = await this.prisma.homeWarehousePack.findUnique({ where: { id } });
    if (!p) throw new NotFoundException('창고 품목을 찾지 못했어요.');
    await this.prisma.homeWarehousePack.update({
      where: { id },
      data: {
        title: d.title.trim(),
        trade: d.trade.trim(),
        items: this.items(d),
      },
    });
    await this.audit.log({
      actor: u,
      action: 'warehouse.update',
      target: 'HomeWarehousePack',
      targetId: id,
    });
    return this.warehouse();
  }

  async removePack(u: AuthUser, id: string) {
    const p = await this.prisma.homeWarehousePack.findUnique({ where: { id } });
    if (!p) throw new NotFoundException('창고 품목을 찾지 못했어요.');
    await this.prisma.homeWarehousePack.delete({ where: { id } });
    await this.audit.log({
      actor: u,
      action: 'warehouse.delete',
      target: 'HomeWarehousePack',
      targetId: id,
      diff: { title: p.title },
    });
    return this.warehouse();
  }

  /** 사진 · PDF 에서 품목 읽기 자리. AI 는 2단계라 지금은 예시만 준다 */
  example() {
    return WAREHOUSE_EXAMPLE.map((x) => ({ ...x }));
  }
}
