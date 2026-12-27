import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { AuthUser } from '../../auth/auth.types';
import { PrismaService } from '../../prisma/prisma.service';

/** Setting 키 (회사 공통 · 현장별 고객 페이지 덧붙임) */
export const DEAL_KEY = {
  copy: (kind: 'order' | 'pay') => `deal.copy.${kind}`,
  warehouseSort: 'deal.warehouseSort',
  standard: 'deal.standard',
  inquiryForm: 'inquiry.form',
  /** 고객 페이지 덧붙임 (share-extra.ts 주석과 같은 키) */
  share: (projectId: string) => `projx.share.${projectId}`,
  shareBase: 'projx.share.base',
  /** 공정 관리 (board 묶음이 쓰는 키로 본다) */
  boardTrades: 'board.trades',
  boardColors: 'board.colors',
};

export type DealProjectField = 'money' | 'finishGroups' | 'contract';

/** Setting · DealProject 읽고 쓰기 */
@Injectable()
export class DealStore {
  constructor(private readonly prisma: PrismaService) {}

  async setting<T>(key: string, fallback: T): Promise<T> {
    const s = await this.prisma.setting.findUnique({ where: { key } });
    return (s?.value as T | undefined) ?? fallback;
  }

  async put(u: AuthUser | null, key: string, value: unknown) {
    const v = value as Prisma.InputJsonValue;
    await this.prisma.setting.upsert({
      where: { key },
      create: { key, value: v, updatedBy: u?.id },
      update: { value: v, updatedBy: u?.id },
    });
  }

  async project(projectId: string) {
    return this.prisma.dealProject.findUnique({ where: { projectId } });
  }

  async field<T>(projectId: string, f: DealProjectField, fallback: T) {
    const d = await this.project(projectId);
    return (d?.[f] as T | null | undefined) ?? fallback;
  }

  async setField(projectId: string, f: DealProjectField, value: unknown) {
    const v = value as Prisma.InputJsonValue;
    await this.prisma.dealProject.upsert({
      where: { projectId },
      create: { projectId, [f]: v },
      update: { [f]: v },
    });
  }

  async tradeSort(projectId: string) {
    return (await this.project(projectId))?.tradeSort ?? [];
  }

  async setTradeSort(projectId: string, ids: string[]) {
    await this.prisma.dealProject.upsert({
      where: { projectId },
      create: { projectId, tradeSort: ids },
      update: { tradeSort: ids },
    });
  }
}
