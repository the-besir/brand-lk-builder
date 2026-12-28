import { Injectable } from '@nestjs/common';
import { AiService } from '../../ai/ai.service';
import { docMime, docReadError } from '../../ai/doc-input';
import type { AuthUser } from '../../auth/auth.types';

const INSTRUCTIONS = `인테리어 회사 직원이 발주 창고에 품목을 넣으려고 올린 견적서 · 발주서 · 거래명세서 · 자재 목록 · 손글씨 메모를 읽는다.
문서에 있는 자재 · 품목 줄만 옮긴다. 합계 · 소계 · 부가세 · 운반비 같은 금액 줄은 빼고, 보이지 않는 것은 지어내지 않는다.
- name: 품명 (예: 석고보드, 실리콘). 브랜드와 규격은 따로 뺀다.
- brand: 제조사 · 브랜드 (예: KCC, 도우). 없으면 빈 글.
- spec: 규격 · 색상 · 두께 (예: 9.5T 900×1800, 백색). 없으면 빈 글.
- unit: 단위 (장 · 개 · 박스 · 포 · 롤 · 단 · m · ㎡ 등). 없으면 "개".
- qty: 수량 숫자. 없으면 1.
- note: 용도 · 비고가 적혀 있을 때만 짧게.
200줄까지. 한국어로 쓴다.`;

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['items'],
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'brand', 'spec', 'unit', 'qty', 'note'],
        properties: {
          name: { type: 'string' },
          brand: { type: 'string' },
          spec: { type: 'string' },
          unit: { type: 'string' },
          qty: { type: 'number' },
          note: { type: 'string' },
        },
      },
    },
  },
} as const;

export interface WarehouseReadItem {
  name: string;
  brand: string;
  spec: string;
  unit: string;
  qty: number;
  note: string;
}

const str = (v: unknown, max: number) =>
  typeof v === 'string' ? v.trim().slice(0, max) : '';

/** AI 가 준 품목을 창고 품목 칸에 맞춘다 (이름 없는 줄은 뺀다) */
export function cleanWarehouseItems(raw: unknown): WarehouseReadItem[] {
  const j = (raw && typeof raw === 'object' ? raw : {}) as {
    items?: unknown;
  };
  return (Array.isArray(j.items) ? (j.items as unknown[]) : [])
    .slice(0, 200)
    .map(
      (x) => (x && typeof x === 'object' ? x : {}) as Record<string, unknown>,
    )
    .map((l) => ({
      name: str(l.name, 100),
      brand: str(l.brand, 60),
      spec: str(l.spec, 100),
      unit: str(l.unit, 10) || '개',
      qty:
        typeof l.qty === 'number' && Number.isFinite(l.qty) && l.qty > 0
          ? Math.min(1_000_000, Math.round(l.qty * 100) / 100)
          : 1,
      note: str(l.note, 200),
    }))
    .filter((l) => l.name);
}

/** 발주 창고 '파일로 넣기'의 사진 · PDF 읽기: Claude 로 품목 줄을 뽑는다 */
@Injectable()
export class HomeWarehouseReadService {
  constructor(private readonly ai: AiService) {}

  async read(u: AuthUser, body: Buffer) {
    const mime = docMime(body);
    let raw: unknown;
    try {
      raw = await this.ai.readImage({
        task: 'warehouse.read',
        refType: 'warehouse.read',
        refId: u.id,
        image: body,
        mime,
        instructions: INSTRUCTIONS,
        prompt: '이 문서에서 자재 · 품목 줄을 뽑아 주세요.',
        schema: SCHEMA,
      });
    } catch (e) {
      throw docReadError(e, '품목');
    }
    return cleanWarehouseItems(raw);
  }
}
