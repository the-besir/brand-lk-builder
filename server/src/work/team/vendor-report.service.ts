import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuditService } from '../../audit/audit.service';
import { sha256 } from '../../common/crypto';
import type { UploadDto } from '../../files/files.dto';
import { FilesService } from '../../files/files.service';
import { NotificationsService } from '../../notifications/notifications.service';
import { PrismaService } from '../../prisma/prisma.service';
import { day, kstToday } from '../work-lib';
import { tokenShape } from './invite.service';
import type { VendorReportDto } from './team.dto';

/** 협력팀이 올린 파일의 uploadedBy (가입이 없어 팀 단위로 센다) */
export const vendorUploader = (vendorId: string) => `vendor:${vendorId}`;

/** 한 시간에 올릴 수 있는 사진 · 하루에 보낼 수 있는 보고 (링크가 새도 막히게) */
const UPLOAD_PER_HOUR = 60;
const REPORT_PER_DAY = 80;
const PHOTOS_PER_REPORT = 10;

/**
 * 협력팀 보고 (가입 없이 일정 모아보기 링크로).
 * 협력팀은 자기 팀이 붙은 공정에만 작업 완료 · 사진 · 메모를 보낸다. 이름은 링크를 연 사람이 적는다.
 * 사진은 현장 사진(고객 페이지엔 숨김)으로 들어가고, 현장 담당 · 그 공정에 배정된 직원에게 알림이 간다.
 */
@Injectable()
export class VendorReportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly files: FilesService,
    private readonly notify: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  /** 링크 → 협력팀 (꺼진 링크 · 쉬는 팀은 못 찾음) */
  async vendorOf(token: string) {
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
    return v;
  }

  /** 이 팀이 붙은 공정 id (첫 팀은 ScheduleTask.vendorId, 여럿이면 BoardTaskExtra.vendorIds) */
  async taskIdsOf(vendorId: string) {
    const ex = await this.prisma.boardTaskExtra.findMany({
      where: { vendorIds: { has: vendorId } },
      select: { taskId: true },
    });
    return ex.map((x) => x.taskId);
  }

  private async taskFor(vendorId: string, taskId: string) {
    const extra = await this.prisma.boardTaskExtra.findUnique({
      where: { taskId },
      select: { vendorIds: true, userIds: true },
    });
    const t = await this.prisma.scheduleTask.findFirst({
      where: {
        id: taskId,
        project: { deletedAt: null, status: { not: 'HALTED' } },
      },
      include: {
        project: { select: { id: true, name: true, managerId: true } },
      },
    });
    const mine =
      !!t &&
      (extra?.vendorIds.length
        ? extra.vendorIds.includes(vendorId)
        : t.vendorId === vendorId);
    if (!t || !mine) throw new NotFoundException('일정을 찾지 못했어요.');
    return { t, userIds: extra?.userIds ?? [] };
  }

  /** 사진 올릴 자리 */
  async upload(token: string, d: UploadDto) {
    const v = await this.vendorOf(token);
    const recent = await this.prisma.fileObject.count({
      where: {
        uploadedBy: vendorUploader(v.id),
        createdAt: { gte: new Date(Date.now() - 3600_000) },
      },
    });
    if (recent >= UPLOAD_PER_HOUR)
      throw new BadRequestException(
        '사진을 너무 많이 올렸어요. 잠시 뒤 다시 해 주세요.',
      );
    return this.files.uploadAs(vendorUploader(v.id), d, 'site');
  }

  /** 보고 보내기: 메모 · 사진 · 작업 완료 중 하나는 있어야 한다 */
  async report(token: string, taskId: string, d: VendorReportDto) {
    const v = await this.vendorOf(token);
    const { t, userIds } = await this.taskFor(v.id, taskId);
    const by = d.by.trim().slice(0, 30);
    const text = d.text?.trim().slice(0, 1000) || null;
    const ids = [...new Set(d.photoIds ?? [])];
    const done = !!d.done && !t.done;
    if (!by) throw new BadRequestException('보내는 분 이름을 적어 주세요.');
    if (!text && !ids.length && !done)
      throw new BadRequestException(
        '메모나 사진을 넣거나 작업 완료를 골라 주세요.',
      );
    if (ids.length > PHOTOS_PER_REPORT)
      throw new BadRequestException(
        `사진은 한 번에 ${PHOTOS_PER_REPORT}장까지 보낼 수 있어요.`,
      );
    const today = await this.prisma.vendorReport.count({
      where: {
        vendorId: v.id,
        createdAt: { gte: new Date(Date.now() - 24 * 3600_000) },
      },
    });
    if (today >= REPORT_PER_DAY)
      throw new BadRequestException(
        '오늘은 더 보낼 수 없어요. 현장 담당에게 전화로 알려 주세요.',
      );
    if (ids.length) {
      const fs = await this.prisma.fileObject.findMany({
        where: { id: { in: ids } },
        select: {
          id: true,
          uploadedBy: true,
          sitePhoto: { select: { id: true } },
        },
      });
      if (
        fs.length !== ids.length ||
        fs.some((f) => f.uploadedBy !== vendorUploader(v.id) || f.sitePhoto)
      )
        throw new BadRequestException(
          '올린 사진을 찾지 못했어요. 다시 올려 주세요.',
        );
    }

    const caption = [v.name, by, text?.split('\n')[0]?.slice(0, 80)]
      .filter(Boolean)
      .join(' · ');
    const r = await this.prisma.$transaction(async (tx) => {
      const photos: { id: string }[] = [];
      for (const fileId of ids)
        photos.push(
          await tx.sitePhoto.create({
            data: {
              projectId: t.projectId,
              fileId,
              trade: t.trade,
              caption,
              // 손님에게 보일지는 현장 담당이 사진을 보고 정한다
              hidden: true,
              takenAt: day(kstToday()),
              by: vendorUploader(v.id),
            },
            select: { id: true },
          }),
        );
      if (done)
        await tx.scheduleTask.update({
          where: { id: t.id },
          data: { done: true },
        });
      return tx.vendorReport.create({
        data: {
          vendorId: v.id,
          projectId: t.projectId,
          taskId: t.id,
          by,
          text,
          done,
          photoIds: photos.map((p) => p.id),
        },
      });
    });

    await this.audit.log({
      actor: null,
      action: 'vendor.report',
      target: 'ScheduleTask',
      targetId: t.id,
      diff: { vendor: v.name, by, done, photos: ids.length },
    });
    const head = `${v.name} · ${t.project.name} ${t.name}`;
    const what = [
      done ? '작업 완료' : '',
      ids.length ? `사진 ${ids.length}장` : '',
      text ? '메모' : '',
    ]
      .filter(Boolean)
      .join(' · ');
    const n = {
      kind: 'vendor.report',
      title: `${head}: ${what}`,
      body: [`보낸 분 ${by}`, text].filter(Boolean).join('\n'),
      link: `/proj/${t.projectId}?tab=sched`,
    };
    const to = [t.project.managerId, ...userIds].filter(Boolean) as string[];
    if (to.length) await this.notify.notifyUsers(to, n);
    else await this.notify.notifyAdmins(n);
    return { id: r.id, done: done || t.done };
  }

  /** 링크 화면: 공정마다 이 팀이 보낸 보고 (최근 것부터) */
  async forView(vendorId: string, taskIds: string[]) {
    if (!taskIds.length) return new Map<string, ViewReport[]>();
    const rs = await this.prisma.vendorReport.findMany({
      where: { vendorId, taskId: { in: taskIds } },
      orderBy: { createdAt: 'desc' },
      take: 300,
    });
    const out = new Map<string, ViewReport[]>();
    for (const r of rs) {
      const l = out.get(r.taskId) ?? [];
      if (l.length < 5)
        l.push({
          by: r.by,
          text: r.text,
          done: r.done,
          photos: r.photoIds.length,
          at: r.createdAt.toISOString(),
        });
      out.set(r.taskId, l);
    }
    return out;
  }

  /** 콘솔: 공정 하나에 온 협력팀 보고 (사진 주소 포함). 열면 읽음으로 */
  async forTask(taskId: string) {
    const rs = await this.prisma.vendorReport.findMany({
      where: { taskId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    if (!rs.length) return [];
    const [vendors, photos] = await Promise.all([
      this.prisma.vendor.findMany({
        where: { id: { in: [...new Set(rs.map((r) => r.vendorId))] } },
        select: { id: true, name: true },
      }),
      this.prisma.sitePhoto.findMany({
        where: { id: { in: rs.flatMap((r) => r.photoIds) } },
        select: { id: true, file: { select: { id: true, key: true } } },
      }),
    ]);
    const urls = await this.files.urls(photos.map((p) => p.file));
    const vn = new Map(vendors.map((x) => [x.id, x.name]));
    const pu = new Map(photos.map((p) => [p.id, urls[p.file.id] ?? null]));
    const unread = rs.filter((r) => !r.readAt).map((r) => r.id);
    if (unread.length)
      await this.prisma.vendorReport.updateMany({
        where: { id: { in: unread } },
        data: { readAt: new Date() },
      });
    return rs.map((r) => ({
      id: r.id,
      vendor: vn.get(r.vendorId) ?? '협력팀',
      by: r.by,
      text: r.text,
      done: r.done,
      photos: r.photoIds.map((id) => ({ id, url: pu.get(id) ?? null })),
      unread: !r.readAt,
      at: r.createdAt.toISOString(),
    }));
  }
}

export interface ViewReport {
  by: string;
  text: string | null;
  done: boolean;
  photos: number;
  at: string;
}
