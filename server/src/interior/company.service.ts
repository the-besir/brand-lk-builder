import { Injectable } from '@nestjs/common';
import { COMPANY_DEFAULT, type CompanyProfile } from '@the-besir/shared';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import type { UpdateCompanyDto } from './company.dto';

const KEY = 'company.profile';

/** 회사 정보 · 견적 문구 (Setting 'company.profile'). 빈 칸 · 옛 값은 기본값으로 채워 늘 모든 칸을 돌려준다 */
@Injectable()
export class CompanyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async get(): Promise<CompanyProfile> {
    const s = await this.prisma.setting.findUnique({ where: { key: KEY } });
    const v = (s?.value ?? {}) as Partial<CompanyProfile>;
    const out = { ...COMPANY_DEFAULT };
    for (const k of Object.keys(COMPANY_DEFAULT) as (keyof CompanyProfile)[]) {
      const x = v[k];
      if (typeof x === typeof COMPANY_DEFAULT[k])
        (out as Record<string, unknown>)[k] = x;
    }
    if (!out.name.trim()) out.name = COMPANY_DEFAULT.name;
    return out;
  }

  async update(u: AuthUser, d: UpdateCompanyDto): Promise<CompanyProfile> {
    const cur = await this.get();
    const next: Record<string, string | number> = { ...cur };
    const diff: Record<string, string | number> = {};
    for (const k of Object.keys(COMPANY_DEFAULT) as (keyof CompanyProfile)[]) {
      const x = d[k];
      if (x === undefined) continue;
      const val = typeof x === 'string' ? x.trim() : x;
      if (val !== cur[k]) {
        next[k] = val;
        diff[k] = val;
      }
    }
    if (!Object.keys(diff).length) return cur;
    await this.prisma.setting.upsert({
      where: { key: KEY },
      create: { key: KEY, value: next, updatedBy: u.id },
      update: { value: next, updatedBy: u.id },
    });
    await this.audit.log({
      actor: u,
      action: 'company.update',
      target: 'Setting',
      targetId: KEY,
      diff,
    });
    return next as unknown as CompanyProfile;
  }
}
