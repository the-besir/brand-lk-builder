import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { SHARE_SECTIONS, companyAccountLine } from '@the-besir/shared';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import {
  decryptField,
  encryptField,
  randomToken,
  sha256,
} from '../common/crypto';
import { FilesService } from '../files/files.service';
import { PrismaService } from '../prisma/prisma.service';
import { AsService } from './as.service';
import type { ShareAsDto } from './as.dto';
import { BillingService } from './billing.service';
import { CompanyService } from './company.service';
import { ContractService } from './contract.service';
import { ChangeService } from './change.service';
import { CompletionService } from './completion.service';
import { DocsService } from './docs.service';
import { WeekReportService } from './week-report.service';
import { SurveyService, type SurveyAnswer } from './survey.service';
import { PunchService } from './punch.service';
import { InspectionService } from './inspection.service';
import type { SharePunchDto } from './punch.dto';
import type { ChangeSignDto } from './change.dto';
import type { UploadDto } from '../files/files.dto';
import type { ContractSignDto, UpdateShareDto } from './share.dto';
import { dealShareView } from '../work/deal/deal-share.view';

const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/** 직원 미리 보기 토큰: 30분. Setting 'share.peek.<토큰 해시>' 에 현장 id 만 둔다 (토큰 원문은 두지 않는다) */
export const PEEK_TTL_MS = 30 * 60_000;
const PEEK_PREFIX = 'share.peek.';
const peekKey = (token: string) => `${PEEK_PREFIX}${sha256(token)}`;
const portalBase = () => process.env.PORTAL_URL?.replace(/\/$/, '') || null;

/**
 * 고객 페이지: 손님이 로그인 없이 링크 하나로 공정 · 사진 · 마감재 · 결제 일정을 본다(portal /p/:token).
 * - 토큰은 32바이트 난수. DB 에는 해시(찾기용)와 암호문(콘솔에 링크를 다시 보여 주기용)만 둔다
 * - 원가 · 업체 · 지출 · 내부 메모는 어떤 경우에도 내보내지 않는다. 사진은 '고객 페이지에서 숨김'이 아닌 것만
 * - 손님은 후보 마감재를 '확정'할 수 있다(기록에 '고객'으로 남는다)
 * - 링크를 새로 만들면 전 링크는 바로 막힌다
 * - 콘솔은 링크가 꺼져 있어도 30분짜리 미리 보기 토큰(peek)으로 같은 화면을 본다. 미리 보기는 읽기만 되고 열람 수에 안 센다
 */
@Injectable()
export class ShareService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly files: FilesService,
    private readonly billing: BillingService,
    private readonly company: CompanyService,
    private readonly contracts: ContractService,
    private readonly changes: ChangeService,
    private readonly completions: CompletionService,
    private readonly as: AsService,
    private readonly docs: DocsService,
    private readonly weeks: WeekReportService,
    private readonly surveys: SurveyService,
    private readonly punch: PunchService,
    private readonly inspections: InspectionService,
  ) {}

  /* ── 콘솔 ── */

  async status(projectId: string) {
    const p = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: {
        shareOn: true,
        shareTokenEnc: true,
        shareSections: true,
        shareViewedAt: true,
        shareViews: true,
      },
    });
    if (!p) throw new NotFoundException('현장을 찾지 못했어요.');
    return {
      on: p.shareOn,
      token: decryptField(p.shareTokenEnc),
      sections: p.shareSections,
      viewedAt: p.shareViewedAt,
      views: p.shareViews,
      /** 손님 포털 주소 (서버 환경변수 PORTAL_URL, 없으면 null 이라 콘솔이 자기 기본 주소를 쓴다) */
      portal: portalBase(),
      /** 30분짜리 미리 보기 토큰. 링크가 꺼져 있어도 열린다 */
      peek: await this.mintPeek(projectId),
    };
  }

  /** 미리 보기 토큰을 새로 만들고, 시간이 지난 것은 지운다 */
  private async mintPeek(projectId: string) {
    const token = randomToken();
    const now = Date.now();
    await this.prisma.setting.deleteMany({
      where: {
        key: { startsWith: PEEK_PREFIX },
        updatedAt: { lt: new Date(now - PEEK_TTL_MS) },
      },
    });
    await this.prisma.setting.create({
      data: {
        key: peekKey(token),
        value: { projectId, exp: new Date(now + PEEK_TTL_MS).toISOString() },
      },
    });
    return token;
  }

  /** 미리 보기 토큰 → 현장 id (없거나 30분 지났으면 null) */
  private async peekProject(token: string) {
    const s = await this.prisma.setting.findUnique({
      where: { key: peekKey(token) },
    });
    const v = s?.value as { projectId?: string; exp?: string } | null;
    if (!v?.projectId || !v.exp || Date.parse(v.exp) < Date.now()) return null;
    return v.projectId;
  }

  /** 켜기 · 끄기 · 보일 묶음 · 링크 새로 만들기. 처음 켤 때 링크가 없으면 만든다 */
  async update(u: AuthUser, projectId: string, d: UpdateShareDto) {
    const p = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: { id: true, shareTokenHash: true },
    });
    if (!p) throw new NotFoundException('현장을 찾지 못했어요.');
    const newToken =
      d.regenerate || (d.on && !p.shareTokenHash) ? randomToken() : null;
    if (d.sections && d.sections.some((s) => !SHARE_SECTIONS.includes(s)))
      throw new BadRequestException('알 수 없는 묶음이에요.');
    await this.prisma.project.update({
      where: { id: projectId },
      data: {
        shareOn: d.on,
        shareSections: d.sections,
        ...(newToken
          ? {
              shareTokenHash: sha256(newToken),
              shareTokenEnc: encryptField(newToken),
              shareViews: 0,
              shareViewedAt: null,
            }
          : {}),
      },
    });
    await this.audit.log({
      actor: u,
      action: 'project.share',
      target: 'Project',
      targetId: projectId,
      diff: {
        on: d.on,
        sections: d.sections,
        ...(newToken ? { newLink: true } : {}),
      },
    });
    return this.status(projectId);
  }

  /* ── 손님 (로그인 없음) ── */

  /**
   * 링크 토큰 → 현장. 손님 쓰기(서명 · 접수 · 확정)는 진짜 링크만 받고,
   * 읽기(view)만 allowPeek 로 직원 미리 보기 토큰도 받는다
   */
  private async byToken(token: string, allowPeek = false) {
    // 토큰 모양이 아니면 DB 까지 가지 않는다
    if (!/^[A-Za-z0-9_-]{40,60}$/.test(token))
      throw new NotFoundException('링크를 찾지 못했어요.');
    const select = {
      id: true,
      shareOn: true,
      shareSections: true,
      name: true,
      address: true,
      areaPyeong: true,
      status: true,
      startDate: true,
      endDate: true,
      customerName: true,
      manager: { select: { name: true } },
      lead: { select: { name: true } },
    } as const;
    const p = await this.prisma.project.findUnique({
      where: { shareTokenHash: sha256(token) },
      select,
    });
    if (p?.shareOn) return { ...p, peek: false };
    const peekId = allowPeek && !p ? await this.peekProject(token) : null;
    const q = peekId
      ? await this.prisma.project.findUnique({ where: { id: peekId }, select })
      : null;
    if (q) return { ...q, peek: true };
    throw new NotFoundException(
      '링크를 찾지 못했어요. 담당자에게 새 링크를 받아 주세요.',
    );
  }

  /**
   * 링크 미리 보기(카톡 · 문자에 붙인 링크 카드)용 몇 글자. 열람으로 세지 않는다.
   * 주소 · 금액처럼 대화방에 그대로 보이면 안 되는 것은 주지 않는다
   */
  async card(token: string) {
    const p = await this.byToken(token, true);
    return {
      name: p.name,
      customerName: p.customerName || p.lead?.name || null,
      company: { name: (await this.company.get()).name },
    };
  }

  /** count=false: 링크 미리 보기 로봇(카톡 등)이 연 것이라 손님 열람으로 세지 않는다 */
  async view(token: string, count = true) {
    const p = await this.byToken(token, true);
    const has = (s: string) => p.shareSections.includes(s);
    // 직원 미리 보기는 손님 열람으로 세지 않는다
    if (!p.peek && count)
      await this.prisma.project.update({
        where: { id: p.id },
        data: { shareViewedAt: new Date(), shareViews: { increment: 1 } },
      });

    const tasks = has('sched')
      ? await this.prisma.scheduleTask.findMany({
          where: { projectId: p.id },
          orderBy: [{ startDate: 'asc' }, { sort: 'asc' }],
          select: {
            id: true,
            trade: true,
            name: true,
            startDate: true,
            endDate: true,
            done: true,
          },
        })
      : null;

    let photos: {
      id: string;
      trade: string | null;
      caption: string | null;
      takenAt: string | null;
      url: string | null;
    }[] = [];
    if (has('photos')) {
      const rows = await this.prisma.sitePhoto.findMany({
        where: { projectId: p.id, hidden: false },
        orderBy: [{ takenAt: 'desc' }, { createdAt: 'desc' }],
        take: 300,
        select: {
          id: true,
          trade: true,
          caption: true,
          takenAt: true,
          file: { select: { id: true, key: true } },
        },
      });
      const urls = await this.files.urls(rows.map((r) => r.file));
      photos = rows.map((r) => ({
        id: r.id,
        trade: r.trade,
        caption: r.caption,
        takenAt: iso(r.takenAt),
        url: urls[r.file.id] ?? null,
      }));
    }

    let finishes: unknown[] | null = null;
    if (has('finish')) {
      const rows = await this.prisma.finishSelection.findMany({
        where: { projectId: p.id },
        orderBy: [{ sort: 'asc' }, { createdAt: 'asc' }],
        select: {
          id: true,
          space: true,
          category: true,
          name: true,
          spec: true,
          qty: true,
          unit: true,
          note: true,
          status: true,
          confirmedAt: true,
          material: {
            select: { brand: true, photo: { select: { id: true, key: true } } },
          },
        },
      });
      const urls = await this.files.urls(
        rows.flatMap((r) => (r.material?.photo ? [r.material.photo] : [])),
      );
      finishes = rows.map(({ material, ...f }) => ({
        ...f,
        brand: material?.brand ?? null,
        photoUrl: material?.photo ? (urls[material.photo.id] ?? null) : null,
      }));
    }

    let pay: unknown = null;
    if (has('pay')) {
      const [b, co] = await Promise.all([
        this.billing.detail(p.id),
        this.company.get(),
      ]);
      pay = {
        account: companyAccountLine(co),
        contract: b.totals.contract,
        paid: b.totals.paid,
        outstanding: b.totals.outstanding,
        milestones: b.milestones.map((m) => ({
          id: m.id,
          label: m.label,
          amount: m.amount,
          paid: m.paid,
          dueDate: iso(m.dueDate),
          state: m.state,
        })),
      };
    }

    const as = has('as') ? await this.as.shareList(p.id) : null;
    const contract = await this.contracts.forShare(p.id);
    const changes = await this.changes.forShare(p.id);
    const completion = await this.completions.forShare(p.id);
    // 문서: 담당자가 '고객 페이지에 보이기'로 둔 것만 (도면 · 허가 등)
    const docs = await this.docs.forShare(p.id);
    // 주간 보고: 담당이 올린 것만, 사진 묶음을 쓸 때만
    const weeks =
      has('photos') || has('sched') ? await this.weeks.forShare(p.id) : [];
    const survey = await this.surveys.forShare(p.id);
    // 손볼 곳: 있거나 준공 전이면 (손님도 적을 수 있다)
    const punch = await this.punch.forShare(p.id);
    // 품질 점검: 공정 묶음을 보일 때, 끝낸 · 보이기로 한 점검표만
    const inspections = has('sched')
      ? await this.inspections.forShare(p.id)
      : null;

    const out = {
      as,
      docs,
      weeks,
      survey,
      punch,
      inspections,
      contract,
      changes,
      completion,
      project: {
        name: p.name,
        address: p.address,
        areaPyeong: p.areaPyeong,
        status: p.status,
        startDate: iso(p.startDate),
        endDate: iso(p.endDate),
        managerName: p.manager?.name ?? null,
        customerName: p.customerName || p.lead?.name || null,
      },
      /** 머리말에 쓰는 회사 이름 */
      company: { name: (await this.company.get()).name },
      sections: p.shareSections,
      tasks,
      photos: has('photos') ? photos : null,
      finishes,
      pay,
      /** 직원 미리 보기 (손님 화면은 보내기 버튼을 막는다) */
      ...(p.peek ? { peek: true } : {}),
    };
    // 고객 페이지 덧붙임(extra) · 가전 가구(items) · 공개 현장일지(siteLogs), 하나씩 내린 것 빼기 (work/deal)
    return dealShareView(this.prisma, this.files, p.id, out);
  }

  /** 손님 만족도 답 */
  async surveyAnswer(token: string, d: SurveyAnswer, ip: string | null) {
    const p = await this.byToken(token);
    return this.surveys.answer(p.id, d, { ip });
  }

  async surveyReview(token: string) {
    const p = await this.byToken(token);
    return this.surveys.review(p.id);
  }

  /** 손님 A/S 사진 올릴 자리 */
  async asUpload(token: string, d: UploadDto) {
    const p = await this.byToken(token);
    // A/S 접수 또는 준공 전 손볼 곳 사진
    if (
      !p.shareSections.includes('as') &&
      !['CONTRACTED', 'STARTED', 'IN_PROGRESS'].includes(p.status)
    )
      throw new NotFoundException('A/S 접수를 찾지 못했어요.');
    return this.as.shareUpload(p.id, d);
  }

  /** 손님이 적는 손볼 곳 (준공 전) */
  async punchCreate(token: string, d: SharePunchDto) {
    const p = await this.byToken(token);
    return this.punch.shareCreate(p.id, d);
  }

  /** 손님 A/S 접수 */
  async asCreate(token: string, d: ShareAsDto) {
    const p = await this.byToken(token);
    if (!p.shareSections.includes('as'))
      throw new NotFoundException('A/S 접수를 찾지 못했어요.');
    return this.as.shareCreate(p.id, d);
  }

  /** 손님이 후보 마감재를 확정 */
  async confirmFinish(token: string, fid: string) {
    const p = await this.byToken(token);
    if (!p.shareSections.includes('finish'))
      throw new NotFoundException('마감재를 찾지 못했어요.');
    const f = await this.prisma.finishSelection.findFirst({
      where: { id: fid, projectId: p.id },
    });
    if (!f) throw new NotFoundException('마감재를 찾지 못했어요.');
    if (f.status === 'CANDIDATE') {
      await this.prisma.finishSelection.update({
        where: { id: fid },
        data: { status: 'CONFIRMED', confirmedAt: new Date() },
      });
      await this.audit.log({
        actor: null,
        action: 'finish.customer_confirm',
        target: 'FinishSelection',
        targetId: fid,
        diff: { projectId: p.id, space: f.space, name: f.name, by: 'customer' },
      });
    }
    return { ok: true };
  }

  /** 손님 계약 서명 (고객 페이지) */
  async signContract(
    token: string,
    d: ContractSignDto,
    ip: string | null,
    ua: string | null,
  ) {
    const p = await this.byToken(token);
    return this.contracts.sign(p.id, d, {
      ip: d.clientIp || ip,
      ua: d.clientUa || ua,
    });
  }

  /** 손님 변경 공사 동의 (고객 페이지) */
  async signChange(
    token: string,
    cid: string,
    d: ChangeSignDto,
    ip: string | null,
    ua: string | null,
  ) {
    const p = await this.byToken(token);
    return this.changes.sign(p.id, cid, d, {
      ip: d.clientIp || ip,
      ua: d.clientUa || ua,
    });
  }

  /** 손님 준공 확인 서명 (고객 페이지) */
  async signCompletion(
    token: string,
    d: ContractSignDto,
    ip: string | null,
    ua: string | null,
  ) {
    const p = await this.byToken(token);
    return this.completions.sign(p.id, d, {
      ip: d.clientIp || ip,
      ua: d.clientUa || ua,
    });
  }
}
