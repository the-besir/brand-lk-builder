import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma, Vendor, VendorExtra, VendorPerson } from '@prisma/client';
import {
  COMPANY_DEFAULT,
  projectColor,
  type LinkPhoneMode,
} from '@the-besir/shared';
import { AuditService } from '../../audit/audit.service';
import type { AuthUser } from '../../auth/auth.types';
import {
  decryptField,
  encryptField,
  maskPhone,
  normalizePhone,
  randomToken,
  sha256,
} from '../../common/crypto';
import { CompanyService } from '../../interior/company.service';
import { MessagingService } from '../../messaging/messaging.service';
import { PrismaService } from '../../prisma/prisma.service';
import { DAY_MS, iso, kstToday } from '../work-lib';
import { tokenShape } from './invite.service';
import { TeamAccess } from './team-access';
import { VendorReportService } from './vendor-report.service';
import { TEAM_KEY } from './team-perms';
import type {
  ImportDto,
  LinkDto,
  VendorPeopleDto,
  VendorSaveDto,
} from './team.dto';

/** 진행 현장으로 세는 상태 (vendors.service 와 같다) */
const ACTIVE = ['CONTRACTED', 'STARTED', 'IN_PROGRESS'] as const;

type Row = Vendor & { extra: VendorExtra | null; people: VendorPerson[] };

const clean = (s: string | null | undefined) => (s ?? '').trim();
const phoneEnc = (raw: string | null | undefined) => {
  const d = normalizePhone(raw ?? '');
  return d ? encryptField(d) : null;
};
/** 명단의 "목공, 전기·조명 / 타일" 을 나눈다 ('·' 는 공정 이름 안에 있어 나누지 않는다) */
export const splitTrades = (s: string | undefined) =>
  [
    ...new Set(
      (s ?? '')
        .split(/[,/\n;|]+/)
        .map((x) => x.trim())
        .filter(Boolean),
    ),
  ].slice(0, 20);

/**
 * 팀 관리 > 협력팀 · 거래처 (메뉴 team). 업체 자체는 기존 Vendor(협력업체) 를 쓰고,
 * 이 화면에만 있는 칸(종류 · 별칭 · 공정 여럿 · 지급 형태 · 링크 …)은 VendorExtra, 팀원 · 담당자는 VendorPerson.
 * 계좌는 원가 열람 권한(canSeeCost)이 있을 때만 풀어서 준다.
 */
@Injectable()
export class VendorTeamService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly access: TeamAccess,
    private readonly reports: VendorReportService,
    private readonly messaging: MessagingService,
    private readonly company: CompanyService,
  ) {}

  /* ───────── 읽기 ───────── */

  private linkUrl(token: string | null) {
    const base = process.env.PORTAL_URL?.replace(/\/$/, '');
    return base && token ? `${base}/v/${token}` : null;
  }

  private async phoneMode(): Promise<LinkPhoneMode> {
    const s = await this.prisma.setting.findUnique({
      where: { key: TEAM_KEY.vendorLink },
    });
    const m = (s?.value as { phoneMode?: string } | null)?.phoneMode;
    return m === 'COMPANY' ? 'COMPANY' : 'MANAGER';
  }

  private async rows(ids?: string[]): Promise<Row[]> {
    const vs = await this.prisma.vendor.findMany({
      where: ids ? { id: { in: ids } } : {},
      orderBy: [{ active: 'desc' }, { trade: 'asc' }, { name: 'asc' }],
    });
    const vid = vs.map((v) => v.id);
    const [ex, ps] = await Promise.all([
      this.prisma.vendorExtra.findMany({ where: { vendorId: { in: vid } } }),
      this.prisma.vendorPerson.findMany({
        where: { vendorId: { in: vid } },
        orderBy: [{ sort: 'asc' }, { createdAt: 'asc' }],
      }),
    ]);
    const em = new Map(ex.map((e) => [e.vendorId, e]));
    return vs.map((v) => ({
      ...v,
      extra: em.get(v.id) ?? null,
      people: ps.filter((p) => p.vendorId === v.id),
    }));
  }

  private async one(id: string) {
    const [r] = await this.rows([id]);
    if (!r) throw new NotFoundException('업체를 찾지 못했어요.');
    return r;
  }

  private async activeCounts(ids: string[]) {
    if (!ids.length) return {} as Record<string, number>;
    const [tasks, exps] = await Promise.all([
      this.prisma.scheduleTask.findMany({
        where: {
          vendorId: { in: ids },
          project: { status: { in: [...ACTIVE] }, deletedAt: null },
        },
        select: { vendorId: true, projectId: true },
        distinct: ['vendorId', 'projectId'],
      }),
      this.prisma.expense.findMany({
        where: {
          vendorId: { in: ids },
          project: { status: { in: [...ACTIVE] }, deletedAt: null },
        },
        select: { vendorId: true, projectId: true },
        distinct: ['vendorId', 'projectId'],
      }),
    ]);
    const sets = new Map<string, Set<string>>();
    for (const x of [...tasks, ...exps]) {
      if (!x.vendorId || !x.projectId) continue;
      const s = sets.get(x.vendorId) ?? new Set<string>();
      s.add(x.projectId);
      sets.set(x.vendorId, s);
    }
    return Object.fromEntries([...sets].map(([k, s]) => [k, s.size])) as Record<
      string,
      number
    >;
  }

  private shape(u: AuthUser, r: Row, active = 0) {
    const e = r.extra;
    const trades = e?.trades.length ? e.trades : r.trade ? [r.trade] : [];
    return {
      id: r.id,
      kind: (e?.kind ?? 'PARTNER') as 'PARTNER' | 'SUPPLIER',
      name: r.name,
      alias: e?.alias ?? '',
      trade: trades[0] ?? r.trade,
      trades,
      contactName: r.contactName,
      phone: decryptField(r.phoneEnc),
      payType: e?.payType ?? null,
      unitPrice: e?.unitPrice ?? null,
      unit: e?.unit ?? '일',
      taxOnUs: e?.taxOnUs ?? false,
      payMethod: e?.payMethod ?? '',
      hasBankAccount: !!r.bankAccountEnc,
      ...(u.canSeeCost ? { bankAccount: decryptField(r.bankAccountEnc) } : {}),
      payTerm: r.payTerm,
      rating: r.rating,
      memo: r.memo,
      address: e?.address ?? '',
      homepage: e?.homepage ?? '',
      favorite: e?.favorite ?? false,
      active: r.active,
      members: r.people.map((p) => ({
        id: p.id,
        name: p.name,
        phone: decryptField(p.phoneEnc),
        role: p.role,
        dayPay: p.dayPay,
        hasAccount: !!p.accountEnc,
        ...(u.canSeeCost ? { account: decryptField(p.accountEnc) } : {}),
        tax33: p.tax33,
        lead: p.lead,
      })),
      activeProjects: active,
      link: {
        has: !!e?.linkTokenHash,
        on: !!e?.linkOn,
        opens: e?.linkOpens ?? 0,
        lastAt: e?.linkLastAt ?? null,
      },
      createdAt: r.createdAt,
    };
  }

  private async viewOne(u: AuthUser, id: string) {
    const [r, c] = await Promise.all([this.one(id), this.activeCounts([id])]);
    return this.shape(u, r, c[id] ?? 0);
  }

  async list(u: AuthUser) {
    const rs = await this.rows();
    const [c, phoneMode] = await Promise.all([
      this.activeCounts(rs.map((r) => r.id)),
      this.phoneMode(),
    ]);
    return {
      vendors: rs.map((r) => this.shape(u, r, c[r.id] ?? 0)),
      phoneMode,
      canSeeCost: u.canSeeCost,
    };
  }

  /* ───────── 쓰기 ───────── */

  private extraData(d: VendorSaveDto) {
    const x: Prisma.VendorExtraUncheckedUpdateInput = {};
    if (d.kind !== undefined) x.kind = d.kind;
    if (d.alias !== undefined) x.alias = d.alias.trim();
    if (d.trades !== undefined)
      x.trades = [...new Set(d.trades.map((t) => t.trim()).filter(Boolean))];
    if (d.payType !== undefined) x.payType = d.payType || null;
    if (d.unitPrice !== undefined) x.unitPrice = d.unitPrice;
    if (d.unit !== undefined) x.unit = d.unit.trim() || '일';
    if (d.taxOnUs !== undefined) x.taxOnUs = d.taxOnUs;
    if (d.payMethod !== undefined) x.payMethod = d.payMethod.trim();
    if (d.address !== undefined) x.address = d.address.trim();
    if (d.homepage !== undefined) x.homepage = d.homepage.trim();
    if (d.favorite !== undefined) x.favorite = d.favorite;
    return x;
  }

  async create(u: AuthUser, d: VendorSaveDto) {
    const name = clean(d.name);
    if (!name) throw new BadRequestException('업체 이름을 적어 주세요.');
    const kind = d.kind ?? 'PARTNER';
    const trades = [
      ...new Set((d.trades ?? []).map((t) => t.trim()).filter(Boolean)),
    ];
    if (kind === 'PARTNER' && !trades.length)
      throw new BadRequestException('공정을 하나 이상 골라 주세요.');
    const v = await this.prisma.$transaction(async (tx) => {
      const v = await tx.vendor.create({
        data: {
          name,
          trade: trades[0] ?? '',
          contactName: clean(d.contactName) || null,
          phoneEnc: phoneEnc(d.phone),
          rating: d.rating ?? 4,
          bankAccountEnc:
            u.canSeeCost && clean(d.bankAccount)
              ? encryptField(clean(d.bankAccount))
              : null,
          memo: clean(d.memo) || null,
          payTerm: clean(d.payTerm) || null,
          active: d.active ?? true,
        },
      });
      await tx.vendorExtra.create({
        data: {
          ...(this.extraData({
            ...d,
            kind,
            trades,
          }) as Prisma.VendorExtraUncheckedCreateInput),
          vendorId: v.id,
        },
      });
      return v;
    });
    await this.audit.log({
      actor: u,
      action: 'team.vendor.create',
      target: 'Vendor',
      targetId: v.id,
      diff: { name, kind, trades },
    });
    return this.viewOne(u, v.id);
  }

  async update(u: AuthUser, id: string, d: VendorSaveDto) {
    const before = await this.one(id);
    const data: Prisma.VendorUpdateInput = {};
    if (d.name !== undefined) {
      if (!clean(d.name))
        throw new BadRequestException('업체 이름을 적어 주세요.');
      data.name = clean(d.name);
    }
    if (d.trades !== undefined && d.trades.length)
      data.trade = d.trades[0].trim();
    if (d.contactName !== undefined)
      data.contactName = clean(d.contactName) || null;
    if (d.phone !== undefined) data.phoneEnc = phoneEnc(d.phone);
    if (d.rating !== undefined) data.rating = d.rating;
    if (d.memo !== undefined) data.memo = clean(d.memo) || null;
    if (d.payTerm !== undefined) data.payTerm = clean(d.payTerm) || null;
    if (d.active !== undefined) data.active = d.active;
    // 계좌는 원가 열람 권한이 있을 때만 바꾼다 (없으면 보낸 값은 무시)
    if (d.bankAccount !== undefined && u.canSeeCost)
      data.bankAccountEnc = clean(d.bankAccount)
        ? encryptField(clean(d.bankAccount))
        : null;
    const extra = this.extraData(d);
    await this.prisma.$transaction(async (tx) => {
      if (Object.keys(data).length)
        await tx.vendor.update({ where: { id }, data });
      if (Object.keys(extra).length)
        await tx.vendorExtra.upsert({
          where: { vendorId: id },
          create: {
            trades: before.trade ? [before.trade] : [],
            ...(extra as Prisma.VendorExtraUncheckedCreateInput),
            vendorId: id,
          },
          update: extra,
        });
      // 이름이 바뀌면 공정표의 업체 이름도 맞춘다
      if (data.name && data.name !== before.name)
        await tx.scheduleTask.updateMany({
          where: { vendorId: id },
          data: { vendor: data.name as string },
        });
    });
    const { phone, bankAccount, ...rest } = d;
    await this.audit.log({
      actor: u,
      action: 'team.vendor.update',
      target: 'Vendor',
      targetId: id,
      diff: {
        ...rest,
        ...(phone !== undefined ? { phone: '(변경)' } : {}),
        ...(bankAccount !== undefined && u.canSeeCost
          ? { bankAccount: '(변경)' }
          : {}),
      },
    });
    return this.viewOne(u, id);
  }

  /** 지우기: 업체 · 덧붙임 · 팀원 · 평가는 지우고, 일정 · 지출은 업체 연결만 풀린다(SetNull) */
  async remove(u: AuthUser, ids: string[]) {
    const vs = await this.prisma.vendor.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true },
    });
    const found = vs.map((v) => v.id);
    if (!found.length) return { removed: 0 };
    await this.prisma.$transaction([
      this.prisma.vendorPerson.deleteMany({
        where: { vendorId: { in: found } },
      }),
      this.prisma.vendorExtra.deleteMany({
        where: { vendorId: { in: found } },
      }),
      this.prisma.vendor.deleteMany({ where: { id: { in: found } } }),
    ]);
    await this.audit.log({
      actor: u,
      action: 'team.vendor.delete',
      target: 'Vendor',
      diff: { names: vs.map((v) => v.name), ids: found },
    });
    return { removed: found.length };
  }

  /** 팀원 · 담당자를 통째로 맞춘다. 계좌는 권한이 없으면 있던 값을 그대로 둔다 */
  async setPeople(u: AuthUser, id: string, d: VendorPeopleDto) {
    const r = await this.one(id);
    const have = new Map(r.people.map((p) => [p.id, p]));
    const keep = new Set<string>();
    let leadSeen = false;
    const ops: Prisma.PrismaPromise<unknown>[] = [];
    d.members.forEach((m, sort) => {
      const lead = !!m.lead && !leadSeen;
      if (lead) leadSeen = true;
      const base = {
        name: m.name.trim(),
        phoneEnc: phoneEnc(m.phone),
        role: clean(m.role) || null,
        dayPay: m.dayPay ?? null,
        tax33: !!m.tax33,
        lead,
        sort,
      };
      const acct =
        u.canSeeCost && m.account !== undefined
          ? {
              accountEnc: clean(m.account)
                ? encryptField(clean(m.account))
                : null,
            }
          : {};
      if (m.id && have.has(m.id)) {
        keep.add(m.id);
        ops.push(
          this.prisma.vendorPerson.update({
            where: { id: m.id },
            data: { ...base, ...acct },
          }),
        );
      } else {
        ops.push(
          this.prisma.vendorPerson.create({
            data: { vendorId: id, ...base, ...acct },
          }),
        );
      }
    });
    const drop = r.people.filter((p) => !keep.has(p.id)).map((p) => p.id);
    if (drop.length)
      ops.unshift(
        this.prisma.vendorPerson.deleteMany({ where: { id: { in: drop } } }),
      );
    await this.prisma.$transaction(ops);
    await this.audit.log({
      actor: u,
      action: 'team.vendor.people',
      target: 'Vendor',
      targetId: id,
      diff: { count: d.members.length, removed: drop.length },
    });
    return this.viewOne(u, id);
  }

  /* ───────── 명단 가져오기 ───────── */

  /** 같은 종류에서 이름이 같으면 빈칸 아닌 값만 고치고, 없으면 새로 만든다 */
  async importRows(u: AuthUser, d: ImportDto) {
    const rs = await this.rows();
    const byName = new Map(
      rs
        .filter((r) => (r.extra?.kind ?? 'PARTNER') === d.kind)
        .map((r) => [r.name.trim(), r]),
    );
    let created = 0;
    const updated: string[] = [];
    for (const row of d.rows) {
      const name = row.name.trim();
      if (!name) continue;
      const trades = splitTrades(row.trades);
      const price = row.unitPrice?.replace(/\D/g, '');
      const unitPrice = price ? Math.min(Number(price), 1_000_000_000) : null;
      const bank = u.canSeeCost ? clean(row.bankAccount) : '';
      const hit = byName.get(name);
      if (hit) {
        const data: Prisma.VendorUpdateInput = {};
        if (trades.length) data.trade = trades[0];
        if (clean(row.contactName)) data.contactName = clean(row.contactName);
        if (clean(row.phone)) data.phoneEnc = phoneEnc(row.phone);
        if (clean(row.memo)) data.memo = clean(row.memo);
        if (bank) data.bankAccountEnc = encryptField(bank);
        const extra: Prisma.VendorExtraUncheckedUpdateInput = {};
        if (clean(row.alias)) extra.alias = clean(row.alias);
        if (trades.length) extra.trades = trades;
        if (unitPrice != null) extra.unitPrice = unitPrice;
        if (clean(row.address)) extra.address = clean(row.address);
        if (clean(row.homepage)) extra.homepage = clean(row.homepage);
        if (!Object.keys(data).length && !Object.keys(extra).length) continue;
        await this.prisma.$transaction([
          this.prisma.vendor.update({ where: { id: hit.id }, data }),
          this.prisma.vendorExtra.upsert({
            where: { vendorId: hit.id },
            create: {
              kind: d.kind,
              trades: hit.trade ? [hit.trade] : [],
              ...(extra as Prisma.VendorExtraUncheckedCreateInput),
              vendorId: hit.id,
            },
            update: extra,
          }),
        ]);
        updated.push(hit.id);
      } else {
        const v = await this.prisma.vendor.create({
          data: {
            name,
            trade: trades[0] ?? '',
            contactName: clean(row.contactName) || null,
            phoneEnc: phoneEnc(row.phone),
            bankAccountEnc: bank ? encryptField(bank) : null,
            memo: clean(row.memo) || null,
          },
        });
        await this.prisma.vendorExtra.create({
          data: {
            vendorId: v.id,
            kind: d.kind,
            alias: clean(row.alias),
            trades,
            unitPrice,
            address: clean(row.address),
            homepage: clean(row.homepage),
          },
        });
        byName.set(name, { ...v, extra: null, people: [] });
        created++;
      }
    }
    await this.audit.log({
      actor: u,
      action: 'team.vendor.import',
      target: 'Vendor',
      diff: { kind: d.kind, created, updated: updated.length },
    });
    return { created, updated };
  }

  /* ───────── 일정 모아보기 링크 ───────── */

  async link(id: string) {
    const r = await this.one(id);
    const e = r.extra;
    return {
      on: !!e?.linkOn,
      url: this.linkUrl(decryptField(e?.linkTokenEnc)),
      opens: e?.linkOpens ?? 0,
      lastAt: e?.linkLastAt ?? null,
      hasPhone: !!r.phoneEnc || r.people.some((p) => !!p.phoneEnc),
      /** 보낼 번호 (가린 것). 보내기 전에 화면에 보여 준다 */
      to: maskPhone(
        decryptField(r.phoneEnc ?? r.people.find((p) => !!p.phoneEnc)?.phoneEnc),
      ),
    };
  }

  /** 켜기 · 끄기 · 새 주소. 처음 켤 때 주소가 없으면 만든다 */
  async setLink(u: AuthUser, id: string, d: LinkDto) {
    const r = await this.one(id);
    const e = r.extra;
    const on = d.on ?? !!e?.linkOn;
    const token =
      d.regenerate || (on && !e?.linkTokenHash) ? randomToken() : null;
    const data = {
      linkOn: on,
      ...(token
        ? {
            linkTokenHash: sha256(token),
            linkTokenEnc: encryptField(token),
            linkOpens: 0,
            linkLastAt: null,
          }
        : {}),
    };
    await this.prisma.vendorExtra.upsert({
      where: { vendorId: id },
      create: {
        vendorId: id,
        trades: r.trade ? [r.trade] : [],
        ...data,
      },
      update: data,
    });
    await this.audit.log({
      actor: u,
      action: 'team.vendor.link',
      target: 'Vendor',
      targetId: id,
      diff: { on, ...(token ? { newLink: true } : {}) },
    });
    return this.link(id);
  }

  /**
   * 일정 모아보기 링크 보내기: 솔라피 '협력팀 일정 링크' 알림톡(승인 전이면 문자).
   * 받는 번호는 업체 전화, 없으면 첫 담당자 전화. 솔라피 키가 없으면 example: true
   */
  async sendLink(u: AuthUser, id: string) {
    await this.access.need(u, 'client.alimtalk');
    const l = await this.link(id);
    if (!l.on || !l.url)
      throw new BadRequestException('링크를 먼저 켜 주세요.');
    const r = await this.one(id);
    const person = r.people.find((p) => !!p.phoneEnc);
    const phone = decryptField(r.phoneEnc ?? person?.phoneEnc);
    if (!phone) throw new BadRequestException('전화번호를 먼저 넣어 주세요.');
    if (!this.messaging.ready()) {
      await this.audit.log({
        actor: u,
        action: 'team.vendor.link.send',
        target: 'Vendor',
        targetId: id,
        diff: { example: true },
      });
      return { ok: true, example: true, sent: null };
    }
    const co = await this.company.get();
    const token = decryptField(r.extra?.linkTokenEnc);
    const res = await this.messaging.sendDirect({
      kind: 'vendor.link',
      refId: id,
      toName: r.contactName || r.name,
      phone,
      vars: { 회사명: co.name, 업체명: r.name, 토큰: token },
      smsText: [
        `[${co.name}] ${r.name}님, 맡아 주실 현장 일정을 확인하실 수 있는 링크입니다.`,
        '일정이 바뀌면 이 링크에 바로 반영됩니다.',
        l.url,
      ].join('\n'),
      by: u.id,
    });
    await this.audit.log({
      actor: u,
      action: 'team.vendor.link.send',
      target: 'Vendor',
      targetId: id,
      diff: { channel: res.channel },
    });
    return { ok: true, example: false, sent: res.channel };
  }

  async setPhoneMode(u: AuthUser, phoneMode: string) {
    await this.access.boss(u);
    await this.prisma.setting.upsert({
      where: { key: TEAM_KEY.vendorLink },
      create: {
        key: TEAM_KEY.vendorLink,
        value: { phoneMode },
        updatedBy: u.id,
      },
      update: { value: { phoneMode }, updatedBy: u.id },
    });
    await this.audit.log({
      actor: u,
      action: 'team.vendor.link-setting',
      target: 'Setting',
      targetId: TEAM_KEY.vendorLink,
      diff: { phoneMode },
    });
    return { phoneMode };
  }

  /* ───────── 협력팀이 여는 화면 (로그인 없음) ───────── */

  /**
   * 이 팀이 태그된 일정만 준다. 금액 · 고객 연락처 · 출입번호는 아예 넣지 않는다.
   * 지난 30일 ~ 앞으로 120일, 휴지통 · 중단 현장은 뺀다.
   */
  async view(token: string) {
    if (!tokenShape(token))
      throw new NotFoundException('링크를 찾지 못했어요.');
    const e = await this.prisma.vendorExtra.findUnique({
      where: { linkTokenHash: sha256(token) },
    });
    if (!e || !e.linkOn) throw new NotFoundException('링크를 찾지 못했어요.');
    const v = await this.prisma.vendor.findUnique({
      where: { id: e.vendorId },
    });
    if (!v || !v.active) throw new NotFoundException('링크를 찾지 못했어요.');
    await this.prisma.vendorExtra.update({
      where: { vendorId: e.vendorId },
      data: { linkOpens: { increment: 1 }, linkLastAt: new Date() },
    });

    // 공정표에서 이 팀을 두 번째 이후로 붙인 공정도 (첫 팀만 ScheduleTask.vendorId 에 들어간다)
    const tagged = await this.reports.taskIdsOf(v.id);
    const today = kstToday();
    const from = new Date(Date.parse(`${today}T00:00:00Z`) - 30 * DAY_MS);
    const to = new Date(Date.parse(`${today}T00:00:00Z`) + 120 * DAY_MS);
    const [tasks, mode, companyRow] = await Promise.all([
      this.prisma.scheduleTask.findMany({
        where: {
          OR: [{ vendorId: v.id }, { id: { in: tagged } }],
          endDate: { gte: from },
          startDate: { lte: to },
          project: { deletedAt: null, status: { not: 'HALTED' } },
        },
        orderBy: [{ startDate: 'asc' }, { sort: 'asc' }],
        take: 500,
        select: {
          id: true,
          projectId: true,
          trade: true,
          name: true,
          startDate: true,
          endDate: true,
          done: true,
          memo: true,
          project: {
            select: {
              id: true,
              name: true,
              alias: true,
              address: true,
              colorKey: true,
              managerId: true,
            },
          },
        },
      }),
      this.phoneMode(),
      this.prisma.setting.findUnique({ where: { key: 'company.profile' } }),
    ]);
    const company = {
      ...COMPANY_DEFAULT,
      ...((companyRow?.value ?? {}) as Partial<typeof COMPANY_DEFAULT>),
    };
    const companyName = company.name?.trim() || COMPANY_DEFAULT.name;
    const companyPhone = normalizePhone(company.phone ?? '');
    const mids = [
      ...new Set(tasks.map((t) => t.project.managerId).filter(Boolean)),
    ] as string[];
    const managers = mids.length
      ? await this.prisma.user.findMany({
          where: { id: { in: mids }, active: true },
          select: { id: true, name: true, phone: true },
        })
      : [];
    const mm = new Map(managers.map((m) => [m.id, m]));
    const ids = tasks.map((t) => t.id);
    const [extras, reports] = await Promise.all([
      this.prisma.boardTaskExtra.findMany({
        where: { taskId: { in: ids } },
        select: {
          taskId: true,
          vendorIds: true,
          startTime: true,
          confirmed: true,
          tentative: true,
        },
      }),
      this.reports.forView(v.id, ids),
    ]);
    const ex = new Map(extras.map((x) => [x.taskId, x]));
    // 공정표에서 이 팀을 뺀 공정(첫 팀 칸에만 남은 것)은 보이지 않게
    const mine = tasks.filter((t) => {
      const x = ex.get(t.id);
      return x?.vendorIds.length ? x.vendorIds.includes(v.id) : true;
    });
    const extra = (e.trades.length ? e.trades : [v.trade]).filter(Boolean);

    return {
      vendor: { name: v.name, trades: extra },
      company: { name: companyName, phone: companyPhone },
      today,
      tasks: mine.map((t) => {
        const x = ex.get(t.id);
        const c = projectColor(t.project);
        const m =
          mode === 'MANAGER' && t.project.managerId
            ? mm.get(t.project.managerId)
            : undefined;
        const mPhone = m ? decryptField(m.phone) : null;
        return {
          id: t.id,
          projectId: t.projectId,
          project: t.project.alias || t.project.name,
          address: t.project.address,
          color: { bg: c.bg, fg: c.fg },
          trade: t.trade,
          name: t.name,
          startDate: iso(t.startDate),
          endDate: iso(t.endDate),
          startTime: x?.startTime ?? null,
          done: t.done,
          confirmed: x?.confirmed ?? false,
          tentative: x?.tentative ?? false,
          reports: reports.get(t.id) ?? [],
          memo: t.memo,
          callName: m && mPhone ? m.name : companyName,
          callPhone: (m && mPhone) || companyPhone || null,
        };
      }),
    };
  }
}
