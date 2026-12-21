import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { INQUIRY_CHANNELS, inquirySource } from '@the-besir/shared';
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
const kstToday = () =>
  new Date(Date.now() + 9 * HOUR).toISOString().slice(0, 10);

/**
 * 공개 문의 폼 (portal /inquiry, 로그인 없음).
 * - 링크의 ?ch= 코드로 유입 채널(Lead.source)을 남긴다. 접수마다 LeadEvent(kind 'web', to = 채널)를 남겨 횟수 제한 · 채널 연동 화면에 쓴다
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
              ch: d.ch && d.ch in INQUIRY_CHANNELS ? d.ch : 'home',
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

  /** 채널 연동 화면: 최근 문의 폼 접수와 이번 달 채널별 수 */
  async recent() {
    const monthStart = new Date(`${kstToday().slice(0, 7)}-01T00:00:00+09:00`);
    const [events, month] = await Promise.all([
      this.prisma.leadEvent.findMany({
        where: { kind: 'web' },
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
        where: { kind: 'web', at: { gte: monthStart } },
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
