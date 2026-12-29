import { Injectable } from '@nestjs/common';
import { AiService } from '../../ai/ai.service';
import type { AuthUser } from '../../auth/auth.types';
import { PrismaService } from '../../prisma/prisma.service';
import { kstToday } from '../work-lib';

const INSTRUCTIONS = [
  '너는 인테리어 회사 "엘케이빌더" 콘솔의 AI 비서다. 직원이 아침에 30초 안에 읽을 오늘 요약을 쓴다.',
  '입력은 홈 화면에 보이는 오늘의 숫자와 목록이다(일정 · 진행 현장 · 늦은 공정 · 상담 약속 · 수금 · 발주 · 승인 · A/S). 거기 있는 사실과 숫자만 쓴다. 없는 숫자 · 원인을 지어내지 않는다.',
  '형식: 3~5줄, 줄마다 한 문장. 줄 머리에 [핵심] [주의] [할 일] 중 하나를 붙인다.',
  '- [핵심]: 오늘 가장 중요한 것 1~2줄 (현장 · 일정 흐름)',
  '- [주의]: 늦은 공정, 밀린 수금, 기한 지난 것 등 (있을 때만)',
  '- [할 일]: 오늘 챙길 것 1~2줄 (상담 약속 · 승인 · 발주 포함)',
  '존댓말, 짧게. 머리말 · 맺음말 · 마크다운 없이 줄만.',
].join('\n');

/** 사람마다 오늘 요약 하나 (볼 수 있는 메뉴가 달라 홈 내용이 다르다) */
const key = (userId: string) => `home.summary:${userId}`;

export interface HomeSummary {
  date: string;
  body: string;
  at: string;
}

/** AI 가 쓴 줄만 남긴다: 머리 기호를 떼고 [핵심] [주의] [할 일] 줄 6줄까지 */
export function cleanSummary(text: string): string {
  const lines = text
    .split('\n')
    .map((l) => l.replace(/^[-*•\d.)\s]+(?=\[)/, '').trim())
    .filter(Boolean);
  const tagged = lines.filter((l) => /^\[(핵심|주의|할 일)\]/.test(l));
  return (tagged.length ? tagged : lines).slice(0, 6).join('\n');
}

/**
 * 홈 AI 요약 (안성깍두기 브리핑 AI 요약과 같은 방식). 화면이 만든 오늘 홈 문장을 AI 가 3~5줄로 줄이고
 * Setting 'home.summary:<userId>' 에 남긴다. 오늘 것이 없으면 화면이 처음 열 때 한 번 만들고, [다시 요약] 으로 새로.
 */
@Injectable()
export class HomeSummaryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ai: AiService,
  ) {}

  /** 오늘 요약 (없거나 지난 날 것이면 null) */
  async get(u: AuthUser): Promise<HomeSummary | null> {
    const s = await this.prisma.setting.findUnique({
      where: { key: key(u.id) },
    });
    const v = s?.value as HomeSummary | null | undefined;
    return v?.date === kstToday() ? v : null;
  }

  async make(u: AuthUser, text: string): Promise<HomeSummary> {
    const r = await this.ai.run({
      task: 'briefing.summary',
      instructions: INSTRUCTIONS,
      input: text,
      maxOutputTokens: 800,
      refType: 'User',
      refId: u.id,
    });
    const v: HomeSummary = {
      date: kstToday(),
      body: cleanSummary(r.text) || r.text.trim(),
      at: new Date().toISOString(),
    };
    await this.prisma.setting.upsert({
      where: { key: key(u.id) },
      create: { key: key(u.id), value: { ...v } },
      update: { value: { ...v } },
    });
    return v;
  }
}
