import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import { FilesService } from '../files/files.service';
import { PrismaService } from '../prisma/prisma.service';

const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const can = (u: AuthUser, menu: string) =>
  (u.access[menu] ?? 'NONE') !== 'NONE';

/** 문서함 한 줄 (공식 문서): 인쇄 · PDF 화면으로 간다 */
export interface OfficialDoc {
  key: string;
  label: string;
  /** 상태 글 (예: 서명 완료 · 확인 대기) */
  state: string | null;
  tone: 'grn' | 'yel' | 'w';
  date: string | null;
  href: string;
}

/**
 * 현장 문서함 (현장 '문서함' 탭, 메뉴 proj).
 * 공식 문서(견적서 · 계약서 · 변경 합의서 · 마감재 확인서 · 준공 확인서 · 정산서)는 상태와 인쇄 주소를 모아 보이고,
 * 도면 · 허가 같은 파일은 직접 올린다(고객 페이지 공개 선택). 지출 첨부(영수증 · 세금계산서)는 발주 · 지출 권한이 있으면 같이 보인다.
 */
@Injectable()
export class DocsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly files: FilesService,
    private readonly audit: AuditService,
  ) {}

  async list(u: AuthUser, projectId: string) {
    const p = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: {
        id: true,
        estimate: {
          select: { id: true, no: true, version: true, date: true },
        },
        contractSigns: {
          where: { status: { notIn: ['CANCELED', 'SUPERSEDED'] } },
          orderBy: { requestedAt: 'desc' },
          take: 1,
          select: { status: true, requestedAt: true, signedAt: true },
        },
        changeOrders: {
          where: { status: { not: 'CANCELED' } },
          orderBy: { seq: 'asc' },
          select: {
            id: true,
            seq: true,
            title: true,
            status: true,
            createdAt: true,
            approvedAt: true,
          },
        },
        completions: {
          where: { status: { notIn: ['CANCELED', 'SUPERSEDED'] } },
          orderBy: { requestedAt: 'desc' },
          take: 1,
          select: { status: true, completedOn: true },
        },
        closes: {
          where: { status: 'ACTIVE' },
          select: { closedOn: true, version: true },
        },
        _count: { select: { finishes: true } },
      },
    });
    if (!p) throw new NotFoundException('현장을 찾지 못했어요.');

    const official: OfficialDoc[] = [];
    if (p.estimate)
      official.push({
        key: 'estimate',
        label: `견적서 ${p.estimate.no} v${p.estimate.version}`,
        state: '계약 견적',
        tone: 'w',
        date: iso(p.estimate.date),
        href: `/print/estimate/${p.estimate.id}`,
      });
    const cs = p.contractSigns[0];
    official.push({
      key: 'contract',
      label: '공사 계약서',
      state: !cs
        ? '서명 전'
        : cs.status === 'SIGNED'
          ? '서명 완료'
          : '서명 대기',
      tone: cs?.status === 'SIGNED' ? 'grn' : cs ? 'yel' : 'w',
      date: cs ? iso(cs.signedAt ?? cs.requestedAt) : null,
      href: `/print/contract/${p.id}`,
    });
    for (const c of p.changeOrders)
      official.push({
        key: `change-${c.id}`,
        label: `변경 합의서 ${c.seq}회 · ${c.title}`,
        state:
          c.status === 'APPROVED'
            ? '합의 · 반영'
            : c.status === 'REQUESTED'
              ? '동의 대기'
              : '작성 중',
        tone:
          c.status === 'APPROVED'
            ? 'grn'
            : c.status === 'REQUESTED'
              ? 'yel'
              : 'w',
        date: iso(c.approvedAt ?? c.createdAt),
        href: `/print/change/${p.id}/${c.id}`,
      });
    if (p._count.finishes)
      official.push({
        key: 'finish',
        label: '마감재 확인서',
        state: `${p._count.finishes}개 품목`,
        tone: 'w',
        date: null,
        href: `/print/finish/${p.id}`,
      });
    const co = p.completions[0];
    official.push({
      key: 'completion',
      label: '준공 확인서 · 하자 보증서',
      state: !co
        ? '준공 전'
        : co.status === 'REQUESTED'
          ? '확인 대기'
          : co.status === 'SIGNED'
            ? '손님 서명'
            : '확인 기록',
      tone: !co ? 'w' : co.status === 'REQUESTED' ? 'yel' : 'grn',
      date: co ? iso(co.completedOn) : null,
      href: `/print/completion/${p.id}`,
    });
    // 정산서는 원가가 들어 있어 수금 · 손익 메뉴 + 원가 권한만
    if (u.canSeeCost && can(u, 'fin')) {
      const cl = p.closes[0];
      official.push({
        key: 'close',
        label: '현장 마감 정산서',
        state: cl
          ? `마감${cl.version > 1 ? ` · ${cl.version}차` : ''}`
          : '마감 전',
        tone: cl ? 'grn' : 'w',
        date: cl ? iso(cl.closedOn) : null,
        href: `/print/close/${p.id}`,
      });
    }

    const docs = await this.prisma.projectDoc.findMany({
      where: { projectId },
      orderBy: { createdAt: 'desc' },
      include: {
        file: {
          select: { id: true, key: true, name: true, mime: true, size: true },
        },
      },
    });

    // 지출 첨부: 발주 · 지출 권한이 있을 때만
    const receipts = can(u, 'exp')
      ? await this.prisma.expenseFile.findMany({
          where: { expense: { projectId } },
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            kind: true,
            expense: {
              select: {
                id: true,
                date: true,
                trade: true,
                item: true,
                amount: true,
                status: true,
                vendor: { select: { name: true } },
              },
            },
            file: {
              select: {
                id: true,
                key: true,
                name: true,
                mime: true,
                size: true,
              },
            },
          },
        })
      : null;

    const urls = await this.files.urls([
      ...docs.map((d) => d.file),
      ...(receipts ?? []).map((r) => r.file),
    ]);
    const names = await this.userNames(docs.map((d) => d.uploadedBy));

    return {
      official,
      docs: docs.map((d) => ({
        id: d.id,
        kind: d.kind,
        title: d.title,
        note: d.note,
        shared: d.shared,
        createdAt: d.createdAt.toISOString(),
        by: d.uploadedBy ? (names[d.uploadedBy] ?? null) : null,
        name: d.file.name,
        mime: d.file.mime,
        size: d.file.size,
        url: urls[d.file.id] ?? null,
      })),
      receipts: receipts
        ? receipts.map((r) => ({
            id: r.id,
            kind: r.kind,
            expenseId: r.expense.id,
            date: iso(r.expense.date),
            trade: r.expense.trade,
            item: r.expense.item,
            vendor: r.expense.vendor?.name ?? null,
            amount: r.expense.amount,
            status: r.expense.status,
            name: r.file.name,
            mime: r.file.mime,
            url: urls[r.file.id] ?? null,
          }))
        : null,
    };
  }

  async add(
    u: AuthUser,
    projectId: string,
    d: {
      fileId: string;
      kind: string;
      title: string;
      note?: string;
      shared?: boolean;
    },
  ) {
    const p = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: { id: true },
    });
    if (!p) throw new NotFoundException('현장을 찾지 못했어요.');
    const f = await this.prisma.fileObject.findUnique({
      where: { id: d.fileId },
      select: {
        uploadedBy: true,
        key: true,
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
        '올린 파일을 찾지 못했어요. 다시 올려 주세요.',
      );
    if (
      f.uploadedBy !== u.id ||
      !f.key.startsWith('doc/') ||
      f.sitePhoto ||
      f.expenseFile ||
      f.material ||
      f.asPhoto ||
      f.projectDoc ||
      f.punchPhoto ||
      f.inspectionPhoto ||
      f.designShot
    )
      throw new BadRequestException('이 파일은 붙일 수 없어요.');
    const doc = await this.prisma.projectDoc.create({
      data: {
        projectId,
        fileId: d.fileId,
        kind: d.kind,
        title: d.title.trim(),
        note: d.note?.trim() || null,
        shared: !!d.shared,
        uploadedBy: u.id,
      },
    });
    await this.audit.log({
      actor: u,
      action: 'doc.add',
      target: 'Project',
      targetId: projectId,
      diff: { id: doc.id, kind: d.kind, title: doc.title, shared: doc.shared },
    });
    return this.list(u, projectId);
  }

  async update(
    u: AuthUser,
    projectId: string,
    id: string,
    d: { kind?: string; title?: string; note?: string; shared?: boolean },
  ) {
    const cur = await this.one(projectId, id);
    await this.prisma.projectDoc.update({
      where: { id },
      data: {
        kind: d.kind,
        title: d.title?.trim(),
        note: d.note === undefined ? undefined : d.note.trim() || null,
        shared: d.shared,
      },
    });
    if (d.shared !== undefined && d.shared !== cur.shared)
      await this.audit.log({
        actor: u,
        action: d.shared ? 'doc.share' : 'doc.unshare',
        target: 'Project',
        targetId: projectId,
        diff: { id, title: cur.title },
      });
    return this.list(u, projectId);
  }

  async remove(u: AuthUser, projectId: string, id: string) {
    const cur = await this.one(projectId, id);
    // 문서 줄은 파일이 지워지면 같이 지워진다 (onDelete Cascade)
    await this.files.remove([cur.fileId]);
    await this.audit.log({
      actor: u,
      action: 'doc.remove',
      target: 'Project',
      targetId: projectId,
      diff: { id, title: cur.title },
    });
    return this.list(u, projectId);
  }

  /** 고객 페이지: 공개로 둔 문서만 */
  async forShare(projectId: string) {
    const docs = await this.prisma.projectDoc.findMany({
      where: { projectId, shared: true },
      orderBy: { createdAt: 'desc' },
      include: {
        file: { select: { id: true, key: true, mime: true, size: true } },
      },
    });
    const urls = await this.files.urls(docs.map((d) => d.file));
    return docs.map((d) => ({
      id: d.id,
      kind: d.kind,
      title: d.title,
      note: d.note,
      date: iso(d.createdAt),
      mime: d.file.mime,
      size: d.file.size,
      url: urls[d.file.id] ?? null,
    }));
  }

  private async one(projectId: string, id: string) {
    const d = await this.prisma.projectDoc.findFirst({
      where: { id, projectId },
    });
    if (!d) throw new NotFoundException('문서를 찾지 못했어요.');
    return d;
  }

  private async userNames(ids: (string | null)[]) {
    const uniq = [...new Set(ids.filter((x): x is string => !!x))];
    if (!uniq.length) return {} as Record<string, string>;
    const us = await this.prisma.user.findMany({
      where: { id: { in: uniq } },
      select: { id: true, name: true },
    });
    return Object.fromEntries(us.map((x) => [x.id, x.name])) as Record<
      string,
      string
    >;
  }
}
