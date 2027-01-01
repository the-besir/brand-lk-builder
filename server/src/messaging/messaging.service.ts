import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { encryptField, maskPhone } from '../common/crypto';
import { PrismaService } from '../prisma/prisma.service';
import {
  approvedTemplates,
  fillTemplate,
  sendAlimtalk,
  sendSms,
  solapiReady,
  type AlimtalkTemplate,
} from './solapi';

/** 알림톡으로 보낼 수 있으면 채운 문구와 템플릿, 아니면 문자로 보낼 까닭 */
export type Plan =
  | {
      channel: 'alimtalk';
      text: string;
      tpl: Pick<
        AlimtalkTemplate,
        'templateId' | 'pfId' | 'name' | 'vars' | 'buttons'
      >;
      vars: Record<string, string>;
    }
  | { channel: 'sms'; why: string | null };

const TTL = 10 * 60_000;

/** 각 화면에서 바로 보내는 것 (승인함을 거치지 않는다). 기록에는 이 kind 로 남는다 */
export const DIRECT_KINDS = {
  'team.invite': { label: '팀원 초대', tpl: '팀원 초대' },
  'vendor.link': { label: '협력팀 일정 링크', tpl: '협력팀 일정 링크' },
} as const;
export type DirectKind = keyof typeof DIRECT_KINDS;

/**
 * 문자 · 알림톡 보내기. 템플릿은 솔라피에서 '이름'으로 찾는다(카카오 검수를 통과한 것만, 10분 기억).
 * 템플릿이 없거나 채울 값이 비면 문자로 보낸다.
 */
@Injectable()
export class MessagingService {
  private readonly logger = new Logger(MessagingService.name);
  private cache: { at: number; list: AlimtalkTemplate[] } | null = null;
  private loading: Promise<AlimtalkTemplate[]> | null = null;

  constructor(private readonly prisma: PrismaService) {}

  ready() {
    return solapiReady();
  }

  async templates(force = false): Promise<AlimtalkTemplate[]> {
    if (!solapiReady()) return [];
    if (!force && this.cache && Date.now() - this.cache.at < TTL)
      return this.cache.list;
    this.loading ??= approvedTemplates()
      .then((list) => {
        this.cache = { at: Date.now(), list };
        return list;
      })
      .finally(() => (this.loading = null));
    return this.loading;
  }

  /** 이름이 같은 승인 템플릿 (같은 이름이 여럿이면 나중 것) */
  async template(name: string) {
    const list = await this.templates();
    return list.filter((t) => t.name === name).at(-1) ?? null;
  }

  async plan(
    tplName: string | null | undefined,
    vars: Record<string, string | null | undefined> = {},
  ): Promise<Plan> {
    if (!tplName) return { channel: 'sms', why: '알림톡 템플릿이 없는 안내' };
    if (!solapiReady()) return { channel: 'sms', why: null };
    let t: AlimtalkTemplate | null;
    try {
      t = await this.template(tplName);
    } catch (e) {
      this.logger.warn(`알림톡 템플릿 읽기 실패: ${(e as Error).message}`);
      return {
        channel: 'sms',
        why: `알림톡 템플릿을 읽지 못했어요 (${(e as Error).message})`,
      };
    }
    if (!t)
      return {
        channel: 'sms',
        why: `'${tplName}' 알림톡 템플릿이 아직 승인 전이에요`,
      };
    const f = fillTemplate(t, vars);
    if (f.missing.length)
      return {
        channel: 'sms',
        why: `알림톡에 넣을 값이 비어 있어요 (${f.missing.join(', ')})`,
      };
    const clean = Object.fromEntries(
      t.vars.map((k) => [k, (vars[k] ?? '').trim()]),
    );
    return {
      channel: 'alimtalk',
      text: f.text,
      tpl: {
        templateId: t.templateId,
        pfId: t.pfId,
        name: t.name,
        vars: t.vars,
        buttons: t.buttons ?? 0,
      },
      vars: clean,
    };
  }

  sms(to: string, text: string, subject?: string) {
    return sendSms(to, text, subject);
  }

  alimtalk(
    to: string,
    t: Pick<AlimtalkTemplate, 'templateId' | 'pfId' | 'vars'>,
    vars: Record<string, string>,
  ) {
    return sendAlimtalk(to, t, vars);
  }

  /** 바로 보낸다: 알림톡이 되면 알림톡, 아니면 문자 */
  async deliver(
    to: string,
    tplName: string | null,
    vars: Record<string, string | null | undefined>,
    smsText: string,
  ) {
    const p = await this.plan(tplName, vars);
    if (p.channel === 'alimtalk') {
      const r = await this.alimtalk(to, p.tpl, p.vars);
      return { channel: 'alimtalk' as const, text: p.text, ...r };
    }
    const r = await this.sms(to, smsText);
    return { channel: 'sms' as const, text: smsText, ...r };
  }

  /**
   * 화면에서 바로 보내고 보낸 기록(Message)에 남긴다. 알림톡 템플릿이 없으면 문자로.
   * 실패하면 실패 기록(status FAILED, vars.error 에 까닭)을 남기고 까닭을 담아 던진다.
   */
  async sendDirect(d: {
    kind: DirectKind;
    refId: string;
    toName: string;
    phone: string;
    vars: Record<string, string | null | undefined>;
    smsText: string;
    by: string;
  }) {
    let r: Awaited<ReturnType<MessagingService['deliver']>>;
    try {
      r = await this.deliver(
        d.phone,
        DIRECT_KINDS[d.kind].tpl,
        d.vars,
        d.smsText,
      );
    } catch (e) {
      const error = (e as Error).message;
      await this.prisma.message.create({
        data: {
          kind: d.kind,
          refId: d.refId,
          channel: 'sms',
          toName: d.toName,
          toEnc: encryptField(d.phone),
          toMask: maskPhone(d.phone) ?? '번호 없음',
          text: d.smsText,
          status: 'FAILED',
          vars: { error },
          by: d.by,
        },
      });
      throw new BadRequestException(`보내지 못했어요. ${error}`);
    }
    await this.prisma.message.create({
      data: {
        kind: d.kind,
        refId: d.refId,
        channel: r.channel,
        toName: d.toName,
        toEnc: encryptField(d.phone),
        toMask: maskPhone(d.phone) ?? '번호 없음',
        text: r.text,
        status: 'SENT',
        sentAt: new Date(),
        providerId: r.id,
        by: d.by,
      },
    });
    return { channel: r.channel };
  }
}
