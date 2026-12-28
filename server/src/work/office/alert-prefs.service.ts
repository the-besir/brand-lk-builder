import { Injectable } from '@nestjs/common';
import {
  ALERT_DETAIL_DEFAULT,
  type AlertDetail,
  type AlertGroupKey,
} from '@the-besir/shared';
import type { AuthUser } from '../../auth/auth.types';
import { PrismaService } from '../../prisma/prisma.service';
import type { AlertPrefsDto } from './office.dto';
import { OfficePeople } from './office-people';

export interface Prefs {
  off: string[];
  detail: AlertDetail;
}
const key = (userId: string) => `alerts.prefs.${userId}`;

/**
 * 사람마다 알림 설정 (끈 묶음 · 브리핑 시각 · 짧게/길게 · 일정 알림 때 · 휴대폰 안내).
 * 끈 묶음 · 짧게는 NotificationsService.notifyUsers 가 이 값을 읽어 거른다. 브리핑 시각 · 일정 알림 때(아침에 모아서)는 아직 쓰지 않는다.
 */
@Injectable()
export class AlertPrefsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly people: OfficePeople,
  ) {}

  async get(u: AuthUser): Promise<Prefs> {
    const v = await this.people.setting<Partial<Prefs> | null>(key(u.id), null);
    return {
      off: Array.isArray(v?.off) ? v.off : [],
      detail: { ...ALERT_DETAIL_DEFAULT, ...(v?.detail ?? {}) },
    };
  }

  async put(u: AuthUser, d: AlertPrefsDto) {
    const cur = await this.get(u);
    const next: Prefs = {
      off: d.off ? [...new Set(d.off)] : cur.off,
      detail: {
        ...cur.detail,
        ...(d.detail?.briefTime ? { briefTime: d.detail.briefTime } : {}),
        ...(d.detail?.short
          ? { short: [...new Set(d.detail.short)] as AlertGroupKey[] }
          : {}),
        ...(d.detail?.scheduleWhen
          ? {
              scheduleWhen: d.detail
                .scheduleWhen as AlertDetail['scheduleWhen'],
            }
          : {}),
        ...(d.detail?.phone
          ? { phone: d.detail.phone as AlertDetail['phone'] }
          : {}),
      },
    };
    await this.people.put(u, key(u.id), next);
    return next;
  }

  /** 알림 하나 지우기 (내 것만) */
  async remove(u: AuthUser, id: string) {
    await this.prisma.notification.deleteMany({ where: { id, userId: u.id } });
    return { ok: true };
  }
}
