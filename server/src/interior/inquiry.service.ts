import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import {
  INQUIRY_CHANNELS,
  RETIRED_INQUIRY_CHANNELS,
  inquirySource,
} from '@the-besir/shared';
import { encryptField, normalizePhone, phoneHash } from '../common/crypto';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import type { PublicInquiryDto } from './inquiry.dto';

const HOUR = 3_600_000;
/** 같은 번호로 하루에 받는 문의 폼 수 */
const PER_PHONE_DAY = 3;
/** 문의 폼 전체로 한 시간에 받는 수 (로봇이 몰려올 때 막는 둑) */
const GLOBAL_HOUR = 60;
/** 이 기간 안에 같은 번호로 진행 중인 문의가 있으면 새로 만들지 않고 그 문의에 붙인다 */
const MERGE_DAYS = 60;
/** 바깥(오늘의집 · 리틀리)에서 가져온 문의 한 건. 못 읽은 칸은 null */
export interface ExternalInquiry {
  /** 바깥 번호. 같은 것은 한 번만 넣는다 */
  ref: string;
  /** 신청한 날 YYYY-MM-DD (한국 날짜) */
  day: string | null;
  name: string | null;
  phone: string | null;
  address: string | null;
  areaPyeong: number | null;
  budgetMan: number | null;
  timing: string | null;
  /** 메모 맨 위에 적을 줄 */
  lines: string[];
  message: string | null;
  /** 연락처가 없을 때 메모에 남길 말 */
  noPhone: string;
}
/** '오늘의집으로' · '리틀리로': 받침이 있으면(ㄹ 받침 빼고) '으로' */
const withRo = (w: string) => {
  const c = w.charCodeAt(w.length - 1) - 0xac00;
  const jong = c >= 0 && c < 11172 ? c % 28 : 0;
  return `${w}${jong && jong !== 8 ? '으로' : '로'}`;
};
const kstToday = () =>
  new Date(Date.now() + 9 * HOUR).toISOString().slice(0, 10);

/**
 * 공개 문의 폼 (portal /inquiry, 로그인 없음).
 * - 링크의 ?ch= 코드로 유입 채널(Lead.source)을 남긴다. 접수마다 LeadEvent(kind 'web', to = 채널)를 남겨 횟수 제한 · 문의 폼 링크 화면에 쓴다
 * - 같은 번호로 60일 안에 계약 전 문의가 있으면 새 문의 대신 그 문의의 상담 기록(문자 · 카톡)으로 붙인다
 * - 덫 칸(website)이 채워져 오면 받은 척하고 버린다. 번호당 하루 3번, 전체 한 시간 60번
 * - 대표 · 문의 메뉴 권한이 있는 직원에게 알림
 * 응답에는 문의 id 같은 내부 값을 주지 않는다.
 */
@Injectable()
export class InquiryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  async submit(d: PublicInquiryDto) {
    if (d.website?.trim()) return { ok: true };
    const phone = normalizePhone(d.phone);
    if (!/^0\d{8,10}$/.test(phone))
      throw new BadRequestException('연락처를 다시 확인해 주세요.');
    const hash = phoneHash(phone);
    const now = Date.now();

    const [recentAll, recentMine] = await Promise.all([
      this.prisma.leadEvent.count({
        where: { kind: 'web', at: { gte: new Date(now - HOUR) } },
      }),
      this.prisma.leadEvent.count({
        where: {
          kind: 'web',
          at: { gte: new Date(now - 24 * HOUR) },
          lead: { phoneHash: hash },
        },
      }),
    ]);
    if (recentAll >= GLOBAL_HOUR || recentMine >= PER_PHONE_DAY)
      throw new HttpException(
        '문의가 많아 잠시 받지 못하고 있어요. 전화로 연락 주시거나 잠시 뒤 다시 남겨 주세요.',
        HttpStatus.TOO_MANY_REQUESTS,
      );

    const source = inquirySource(d.ch);
    const name = d.name.trim();
    const lines = [
      d.scope && `공사 범위: ${d.scope}`,
      d.areaPyeong && `평수: ${d.areaPyeong}평`,
      d.budgetMan != null &&
        `생각하는 예산: ${d.budgetMan.toLocaleString('ko-KR')}만원`,
      d.desiredTiming && `희망 시기: ${d.desiredTiming}`,
      d.message?.trim(),
    ].filter(Boolean) as string[];
    const summary = lines.join('\n');
    // 새 문의는 평수 · 예산 · 희망 시기가 제 칸에 들어가니 메모에는 범위와 내용만
    const memo = [d.scope && `공사 범위: ${d.scope}`, d.message?.trim()]
      .filter(Boolean)
      .join('\n');

    const existing = await this.prisma.lead.findFirst({
      where: {
        phoneHash: hash,
        status: { not: 'CONTRACTED' },
        projects: { none: {} },
        receivedAt: { gte: new Date(now - MERGE_DAYS * 24 * HOUR) },
      },
      orderBy: { receivedAt: 'desc' },
    });

    let leadId: string;
    if (existing) {
      leadId = existing.id;
      await this.prisma.$transaction([
        this.prisma.leadLog.create({
          data: {
            leadId,
            kind: 'MESSAGE',
            content: `문의 폼으로 다시 문의 (${source}${name !== existing.name ? `, 이름 ${name}` : ''})${summary ? `\n${summary}` : ''}`,
          },
        }),
        this.prisma.leadEvent.create({
          data: { leadId, kind: 'web', to: source },
        }),
        this.prisma.lead.update({
          where: { id: leadId },
          data: { consentAt: new Date() },
        }),
      ]);
    } else {
      const l = await this.prisma.lead.create({
        data: {
          name,
          phoneEnc: encryptField(phone),
          phoneHash: hash,
          address: d.address?.trim() ?? '',
          areaPyeong: d.areaPyeong,
          budget: d.budgetMan != null ? d.budgetMan * 10_000 : undefined,
          source,
          receivedAt: new Date(`${kstToday()}T00:00:00Z`),
          memo: memo || null,
          desiredTiming: d.desiredTiming || null,
          consentAt: new Date(),
          externalRef: {
            web: {
              // 뺀 채널의 옛 링크도 어디서 왔는지는 코드로 남긴다 (채널은 '기타')
              ch:
                d.ch &&
                (d.ch in INQUIRY_CHANNELS ||
                  (RETIRED_INQUIRY_CHANNELS as readonly string[]).includes(
                    d.ch,
                  ))
                  ? d.ch
                  : 'home',
              ref: d.ref?.slice(0, 300) || null,
            },
          },
          events: { create: { kind: 'web', to: source } },
        },
      });
      leadId = l.id;
    }

    const staff = await this.prisma.user.findMany({
      where: {
        active: true,
        OR: [
          { kind: { in: ['ADMIN', 'OPERATOR'] } },
          { permissions: { some: { menu: 'lead', access: { not: 'NONE' } } } },
        ],
      },
      select: { id: true },
    });
    await this.notifications.notifyUsers(
      staff.map((u) => u.id),
      {
        kind: 'lead.web',
        title: existing
          ? `${name}님이 문의 폼으로 다시 문의했어요`
          : `새 문의: ${name}님 (${source})`,
        body: summary.slice(0, 200) || undefined,
        link: `/lead?open=${leadId}`,
      },
    );
    return { ok: true };
  }

  /**
   * 오늘의집 시공 파트너센터 상담 신청 (맥미니 수집기 ohou.inquiries 결과).
   * 번호를 가린 신청(수락 전)은 번호 없이 넣는다. 넣는 규칙은 intake 와 같다.
   */
  async fromOhou(result: Record<string, unknown>) {
    const raw = Array.isArray(result.inquiries) ? result.inquiries : [];
    const str = (v: unknown, max: number) =>
      typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null;
    const int = (v: unknown, min: number, max: number) =>
      typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max
        ? Math.round(v)
        : null;
    const items: ExternalInquiry[] = [];
    for (const r of raw.slice(0, 100) as Record<string, unknown>[]) {
      const ref = str(r?.id, 64);
      if (!ref) continue;
      items.push({
        ref,
        day: str(r.requestedAt, 10),
        name: str(r.name, 30),
        phone: str(r.phone, 20),
        address: str(r.address, 200),
        areaPyeong: int(r.areaPyeong, 1, 2000),
        budgetMan: int(r.budgetMan, 1, 1_000_000),
        timing: str(r.timing, 60),
        lines: [`오늘의집 상담 신청 #${ref}`],
        message: str(r.message, 2000),
        noPhone: '연락처는 오늘의집 파트너센터에서 확인해 주세요',
      });
    }
    const { added } = await this.intake('ohou', INQUIRY_CHANNELS.ohou, items);
    return { added };
  }

  /** 리틀리 문의 (리틀리가 적어 두는 구글 시트를 서버가 읽어 온 줄, litly.service) */
  fromLitly(items: ExternalInquiry[]) {
    return this.intake('litly', INQUIRY_CHANNELS.litly, items);
  }

  /**
   * 바깥에서 가져온 문의를 문의 · 상담으로.
   * - 바깥 번호(ref)로 한 번만 넣는다 (LeadEvent kind = 채널 코드, from = ref)
   * - 같은 번호로 60일 안에 계약 전 문의가 있으면 그 문의의 상담 기록에 붙인다 (문의 폼과 같다)
   * - 처음 연결했을 때 지난 문의가 한꺼번에 들어와 알림이 쏟아지지 않게, 30일 넘은 것은 넣지 않고 알림은 한 번에 모아서
   */
  private async intake(
    kind: 'ohou' | 'litly',
    source: string,
    items: ExternalInquiry[],
  ) {
    const now = Date.now();
    const oldest = new Date(now - 30 * 24 * HOUR).toISOString().slice(0, 10);
    const made: { id: string; name: string; merged: boolean }[] = [];
    for (const r of items.slice(0, 100)) {
      const ref = r.ref.slice(0, 64);
      const done = await this.prisma.leadEvent.findFirst({
        where: { kind, from: ref },
        select: { id: true },
      });
      if (done) continue;
      const day =
        r.day && /^\d{4}-\d{2}-\d{2}$/.test(r.day) ? r.day : kstToday();
      if (day < oldest) continue;
      const name = r.name ?? `${source} 고객`;
      const p = normalizePhone(r.phone ?? '');
      const phone = /^0\d{8,11}$/.test(p) ? p : null;
      const hash = phone ? phoneHash(phone) : null;
      const { areaPyeong, budgetMan, timing, message } = r;
      const address = r.address ?? '';
      const summary = [
        ...r.lines,
        areaPyeong && `평수: ${areaPyeong}평`,
        budgetMan && `생각하는 예산: ${budgetMan.toLocaleString('ko-KR')}만원`,
        timing && `희망 시기: ${timing}`,
        !phone && r.noPhone,
        message,
      ]
        .filter(Boolean)
        .join('\n');
      const existing = hash
        ? await this.prisma.lead.findFirst({
            where: {
              phoneHash: hash,
              status: { not: 'CONTRACTED' },
              projects: { none: {} },
              receivedAt: { gte: new Date(now - MERGE_DAYS * 24 * HOUR) },
            },
            orderBy: { receivedAt: 'desc' },
          })
        : null;
      if (existing) {
        await this.prisma.$transaction([
          this.prisma.leadLog.create({
            data: {
              leadId: existing.id,
              kind: 'MESSAGE',
              content: `${withRo(source)} 다시 문의${name !== existing.name ? ` (이름 ${name})` : ''}\n${summary}`,
            },
          }),
          this.prisma.leadEvent.create({
            data: { leadId: existing.id, kind, from: ref, to: source },
          }),
        ]);
        made.push({ id: existing.id, name, merged: true });
        continue;
      }
      const l = await this.prisma.lead.create({
        data: {
          name,
          phoneEnc: phone ? encryptField(phone) : null,
          phoneHash: hash,
          address,
          areaPyeong: areaPyeong ?? undefined,
          budget: budgetMan != null ? budgetMan * 10_000 : undefined,
          source,
          receivedAt: new Date(`${day}T00:00:00Z`),
          memo: summary,
          desiredTiming: timing,
          externalRef: { [kind]: { id: ref } },
          events: { create: { kind, from: ref, to: source } },
        },
      });
      made.push({ id: l.id, name, merged: false });
    }
    if (made.length) {
      const staff = await this.prisma.user.findMany({
        where: {
          active: true,
          OR: [
            { kind: { in: ['ADMIN', 'OPERATOR'] } },
            {
              permissions: { some: { menu: 'lead', access: { not: 'NONE' } } },
            },
          ],
        },
        select: { id: true },
      });
      const one = made.length === 1 ? made[0] : null;
      await this.notifications.notifyUsers(
        staff.map((u) => u.id),
        {
          kind: `lead.${kind}`,
          title: one
            ? one.merged
              ? `${one.name}님이 ${withRo(source)} 다시 문의했어요`
              : `새 문의: ${one.name}님 (${source})`
            : `${kind === 'ohou' ? '오늘의집 상담 신청' : `${source} 문의`} ${made.length}건이 들어왔어요`,
          body: made
            .map((m) => m.name)
            .join(', ')
            .slice(0, 200),
          link: one ? `/lead?open=${one.id}` : '/lead',
        },
      );
    }
    return { added: made.length, merged: made.filter((m) => m.merged).length };
  }

  /** 문의 폼 링크 화면: 최근 문의 폼 접수와 이번 달 채널별 수 */
  async recent() {
    const monthStart = new Date(`${kstToday().slice(0, 7)}-01T00:00:00+09:00`);
    const [events, month] = await Promise.all([
      this.prisma.leadEvent.findMany({
        where: { kind: { in: ['web', 'ohou', 'litly'] } },
        orderBy: { at: 'desc' },
        take: 30,
        select: {
          id: true,
          at: true,
          to: true,
          lead: { select: { id: true, name: true, status: true } },
        },
      }),
      this.prisma.leadEvent.groupBy({
        by: ['to'],
        where: {
          kind: { in: ['web', 'ohou', 'litly'] },
          at: { gte: monthStart },
        },
        _count: { _all: true },
      }),
    ]);
    return {
      recent: events.map((e) => ({
        id: e.id,
        at: e.at.toISOString(),
        channel: e.to,
        lead: e.lead,
      })),
      month: Object.fromEntries(month.map((m) => [m.to ?? '', m._count._all])),
    };
  }
}
