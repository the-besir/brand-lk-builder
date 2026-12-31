import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  DEFAULT_MSG_PRICES,
  summarizeMessages,
  type MsgPrices,
} from './message-usage';
import { bucketRange, type UsageUnit } from './usage.service';

const SETTING_KEY = 'msg.usage.prices';

/** 알림톡 · 문자 사용량 (관리자 전용 메뉴 msguse) */
@Injectable()
export class MessageUsageService {
  constructor(private readonly prisma: PrismaService) {}

  async prices(): Promise<MsgPrices> {
    const s = await this.prisma.setting.findUnique({
      where: { key: SETTING_KEY },
    });
    return {
      ...DEFAULT_MSG_PRICES,
      ...((s?.value ?? {}) as Partial<MsgPrices>),
    };
  }

  async setPrices(next: Partial<MsgPrices>, by: string) {
    const value: MsgPrices = { ...(await this.prices()), ...next };
    const v = value as unknown as Prisma.InputJsonValue;
    await this.prisma.setting.upsert({
      where: { key: SETTING_KEY },
      create: { key: SETTING_KEY, value: v, updatedBy: by },
      update: { value: v, updatedBy: by },
    });
    return value;
  }

  async summary(unit: UsageUnit, now = new Date()) {
    const { from } = bucketRange(now, unit);
    const [prices, rows] = await Promise.all([
      this.prices(),
      this.prisma.message.findMany({
        where: {
          manual: false,
          status: { in: ['SENT', 'FAILED'] },
          OR: [
            { sentAt: { gte: from } },
            { sentAt: null, createdAt: { gte: from } },
          ],
        },
        select: {
          kind: true,
          channel: true,
          text: true,
          status: true,
          manual: true,
          createdAt: true,
          sentAt: true,
        },
      }),
    ]);
    return summarizeMessages(rows, unit, prices, now);
  }
}
