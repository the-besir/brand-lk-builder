/* eslint-disable @typescript-eslint/require-await -- 가짜 DB */
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { randomToken, sha256 } from '../../common/crypto';
import { VendorReportService, vendorUploader } from './vendor-report.service';

const TOKEN = randomToken();

function setup(
  over: {
    taskVendor?: string;
    extraVendors?: string[];
    files?: {
      id: string;
      uploadedBy: string;
      sitePhoto: null | { id: string };
    }[];
  } = {},
) {
  const created: { sitePhotos: unknown[]; reports: unknown[]; done: string[] } =
    { sitePhotos: [], reports: [], done: [] };
  const tx = {
    sitePhoto: {
      create: jest.fn(
        async ({ data }: { data: unknown }) => (
          created.sitePhotos.push(data),
          { id: `sp${created.sitePhotos.length}` }
        ),
      ),
    },
    scheduleTask: {
      update: jest.fn(async ({ where }: { where: { id: string } }) =>
        created.done.push(where.id),
      ),
    },
    vendorReport: {
      create: jest.fn(
        async ({ data }: { data: unknown }) => (
          created.reports.push(data),
          { id: 'r1' }
        ),
      ),
    },
  };
  const prisma = {
    vendorExtra: {
      findUnique: jest.fn(
        async ({ where }: { where: { linkTokenHash: string } }) =>
          where.linkTokenHash === sha256(TOKEN)
            ? { vendorId: 'v1', linkOn: true }
            : null,
      ),
    },
    vendor: {
      findUnique: jest.fn(async () => ({
        id: 'v1',
        name: '한빛목공',
        active: true,
      })),
    },
    boardTaskExtra: {
      findUnique: jest.fn(async () =>
        over.extraVendors
          ? { vendorIds: over.extraVendors, userIds: ['u2'] }
          : null,
      ),
    },
    scheduleTask: {
      findFirst: jest.fn(async () => ({
        id: 't1',
        projectId: 'p1',
        trade: '목공',
        name: '목공 1차',
        done: false,
        vendorId: over.taskVendor ?? 'v1',
        project: { id: 'p1', name: '삼례 29평', managerId: 'u1' },
      })),
    },
    vendorReport: { count: jest.fn(async () => 0) },
    fileObject: { findMany: jest.fn(async () => over.files ?? []) },
    $transaction: jest.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
  };
  const notify = {
    notifyUsers: jest.fn(async () => undefined),
    notifyAdmins: jest.fn(async () => undefined),
  };
  const audit = { log: jest.fn(async () => undefined) };
  const files = { uploadAs: jest.fn(), urls: jest.fn() };
  const svc = new VendorReportService(
    prisma as never,
    files as never,
    notify as never,
    audit as never,
  );
  return { svc, created, notify };
}

describe('협력팀 보고 (일정 모아보기 링크)', () => {
  it('메모 · 사진 · 완료가 다 없으면 막는다', async () => {
    const { svc } = setup();
    await expect(
      svc.report(TOKEN, 't1', { by: '김반장' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('없는 링크 · 다른 팀 공정은 찾지 못한다', async () => {
    await expect(
      setup().svc.report(randomToken(), 't1', { by: '김반장', text: 'x' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      setup({ taskVendor: 'v9' }).svc.report(TOKEN, 't1', {
        by: '김반장',
        text: 'x',
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    // 공정표에서 여러 팀을 붙였으면 그 목록으로 본다
    await expect(
      setup({ taskVendor: 'v9', extraVendors: ['v9'] }).svc.report(
        TOKEN,
        't1',
        { by: '김반장', text: 'x' },
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('이 팀이 올리지 않았거나 이미 쓰인 사진은 막는다', async () => {
    const { svc } = setup({
      files: [{ id: 'f1', uploadedBy: 'share:p1', sitePhoto: null }],
    });
    await expect(
      svc.report(TOKEN, 't1', { by: '김반장', photoIds: ['f1'] }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('완료 + 사진: 숨긴 현장 사진으로 넣고 공정을 끝내고 담당 · 배정 직원에게 알린다', async () => {
    const { svc, created, notify } = setup({
      taskVendor: 'v9',
      extraVendors: ['v9', 'v1'],
      files: [{ id: 'f1', uploadedBy: vendorUploader('v1'), sitePhoto: null }],
    });
    const r = await svc.report(TOKEN, 't1', {
      by: ' 김반장 ',
      text: '몰딩 마감 끝',
      done: true,
      photoIds: ['f1'],
    });
    expect(r).toEqual({ id: 'r1', done: true });
    expect(created.done).toEqual(['t1']);
    expect(created.sitePhotos).toEqual([
      expect.objectContaining({
        projectId: 'p1',
        fileId: 'f1',
        trade: '목공',
        hidden: true,
        caption: '한빛목공 · 김반장 · 몰딩 마감 끝',
        by: 'vendor:v1',
      }),
    ]);
    expect(created.reports).toEqual([
      expect.objectContaining({
        by: '김반장',
        done: true,
        photoIds: ['sp1'],
        taskId: 't1',
        vendorId: 'v1',
      }),
    ]);
    expect(notify.notifyUsers).toHaveBeenCalledWith(
      ['u1', 'u2'],
      expect.objectContaining({
        kind: 'vendor.report',
        title: '한빛목공 · 삼례 29평 목공 1차: 작업 완료 · 사진 1장 · 메모',
        link: '/proj/p1?tab=sched',
      }),
    );
  });
});
