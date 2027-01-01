import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { alertGroupOf } from '../work/alarms/alarm-calc';

export interface NewNotification {
  kind: string;
  title: string;
  body?: string;
  link?: string;
}

/**
 * 앱 안 알림함. 푸시·문자 발송은 이후 단계에서 여기에 붙인다.
 * 사람마다 알림 설정(Setting alerts.prefs.<userId>, ALERT_GROUPS 묶음)을 따른다:
 * 끈 묶음의 알림은 넣지 않고, '짧게' 고른 묶음은 본문 첫 줄만 넣는다. 묶음에 없는 종류는 늘 온다.
 */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(private readonly prisma: PrismaService) {}

  async notifyUsers(userIds: string[], n: NewNotification) {
    const ids = [...new Set(userIds.filter(Boolean))];
    if (!ids.length) return;
    // 이름이 '테스트2 손님'처럼 '님'으로 끝나면 '손님님'이 되지 않게
    n = {
      ...n,
      title: n.title.replace(/님님/g, '님'),
      ...(typeof n.body === 'string'
        ? { body: n.body.replace(/님님/g, '님') }
        : {}),
    };
    const data = await this.byPrefs(ids, n);
    if (!data.length) return;
    await this.prisma.notification.createMany({ data });
  }

  /** 알림 설정을 읽지 못하면 거르지 않고 모두에게 보낸다 */
  private async byPrefs(ids: string[], n: NewNotification) {
    const all = ids.map((userId) => ({ userId, ...n }));
    const group = alertGroupOf(n.kind);
    if (!group) return all;
    try {
      const rows = await this.prisma.setting.findMany({
        where: { key: { in: ids.map((id) => `alerts.prefs.${id}`) } },
      });
      const prefs = new Map(
        rows.map((r) => [
          r.key.slice('alerts.prefs.'.length),
          r.value as { off?: unknown; detail?: { short?: unknown } } | null,
        ]),
      );
      const has = (v: unknown) => Array.isArray(v) && v.includes(group);
      return all
        .filter((x) => !has(prefs.get(x.userId)?.off))
        .map((x) =>
          has(prefs.get(x.userId)?.detail?.short) && x.body
            ? { ...x, body: x.body.split('\n')[0] }
            : x,
        );
    } catch (e) {
      this.logger.warn(`알림 설정 읽기 실패: ${(e as Error).message}`);
      return all;
    }
  }

  /** 대표(ADMIN) 전원에게 */
  async notifyAdmins(n: NewNotification) {
    const admins = await this.prisma.user.findMany({
      where: { kind: 'ADMIN', active: true },
      select: { id: true },
    });
    await this.notifyUsers(
      admins.map((a) => a.id),
      n,
    );
  }

  /** 더비서 운영자(OPERATOR) 전원에게: 맥미니처럼 운영사가 돌보는 일 */
  async notifyOperators(n: NewNotification) {
    const ops = await this.prisma.user.findMany({
      where: { kind: 'OPERATOR', active: true },
      select: { id: true },
    });
    await this.notifyUsers(
      ops.map((a) => a.id),
      n,
    );
  }

  /** 안 읽은 알림은 모두(300개까지) 주고, 읽은 알림은 최근 50개만 붙인다. 종 숫자가 목록에서 세어지기 때문 */
  async list(userId: string) {
    const [unread, read] = await Promise.all([
      this.prisma.notification.findMany({
        where: { userId, readAt: null },
        orderBy: { createdAt: 'desc' },
        take: 300,
      }),
      this.prisma.notification.findMany({
        where: { userId, readAt: { not: null } },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
    ]);
    return [...unread, ...read].sort(
      (a, b) => b.createdAt.getTime() - a.createdAt.getTime(),
    );
  }

  async markRead(userId: string, ids?: string[]) {
    await this.prisma.notification.updateMany({
      where: {
        userId,
        readAt: null,
        ...(ids?.length ? { id: { in: ids } } : {}),
      },
      data: { readAt: new Date() },
    });
  }
}
