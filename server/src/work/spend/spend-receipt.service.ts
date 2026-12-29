import { Injectable } from '@nestjs/common';
import { BOARD_TRADES, SPEND_METHODS, SPEND_VAT_KEYS } from '@the-besir/shared';
import { AiService } from '../../ai/ai.service';
import { docMime, docReadError } from '../../ai/doc-input';
import type { AuthUser } from '../../auth/auth.types';
import { kstToday } from '../work-lib';
import { SK, SpendStore } from './spend.store';

const KINDS = ['자재', '인건', '외주', '경비'] as const;

const INSTRUCTIONS = `인테리어 회사 직원이 지출을 적으려고 올린 영수증 · 카드 전표 · 세금계산서 · 거래명세서 · 견적서를 읽는다.
보이는 글자만 옮기고 지어내지 않는다. 안 보이는 칸은 빈 글(숫자는 0)로 둔다.
- date: 거래일 YYYY-MM-DD. 연도가 없으면 올해로 본다.
- amount: 실제로 낸 총액(부가세 포함 합계, 원 단위 정수). 공급가와 세액이 따로 있으면 더한 합계.
- payee: 가게 · 거래처 상호 (대표자 이름이 아니라 상호).
- account: 문서에 적힌 입금 계좌("은행 계좌번호 예금주")가 있을 때만.
- kind: 자재(자재 · 공구 · 소모품) · 인건(일당 · 노임) · 외주(공사 도급) · 경비(식대 · 주유 · 주차 · 택배 등) 중 하나.
- trade: 주어진 공정 목록에서 품목에 맞는 것 하나. 애매하면 빈 글.
- item: 지출 내용 한 줄 요약 (예: "실리콘 외 3건").
- vatType: 세금계산서 · 부가세가 붙은 영수증 · 카드 전표면 "포함", 간이영수증 · 현금 거래로 부가세가 없으면 "현금거래", 면세 품목만이면 "없음".
- method: 카드 전표 · 카드 승인이면 "카드", 현금영수증 · 현금이면 "현금", 계좌이체 · 입금 안내면 "계좌이체", 모르면 빈 글.
- lines: 품목 줄 (품명 · 규격 · 수량 · 단위 · 단가). 단가가 없으면 줄 금액을 수량으로 나눈다. 30줄까지.
  - name 은 품명만, 두께 · 크기 · 길이 · 색 · 모델 같은 규격(예: 9.5T, F30, 백색, 30×30×3600)은 spec 에 따로 적는다. 괄호 안 규격도 spec 으로.
  - unit 은 문서에 적힌 단위(장 · 개 · 통 · 박스 · m 등)만. 안 적혀 있으면 빈 글.`;

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'date',
    'amount',
    'payee',
    'account',
    'kind',
    'trade',
    'item',
    'vatType',
    'method',
    'lines',
  ],
  properties: {
    date: { type: 'string' },
    amount: { type: 'integer' },
    payee: { type: 'string' },
    account: { type: 'string' },
    kind: { type: 'string', enum: [...KINDS] },
    trade: { type: 'string' },
    item: { type: 'string' },
    vatType: { type: 'string', enum: [...SPEND_VAT_KEYS] },
    method: { type: 'string', enum: [...SPEND_METHODS, ''] },
    lines: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'spec', 'qty', 'unit', 'cost'],
        properties: {
          name: { type: 'string' },
          spec: { type: 'string' },
          qty: { type: 'number' },
          unit: { type: 'string' },
          cost: { type: 'integer' },
        },
      },
    },
  },
} as const;

export interface ReceiptRead {
  example: false;
  source: string;
  date: string;
  amount: number;
  payee: string;
  account: string;
  kind: string;
  trade: string;
  item: string;
  vatType: string;
  method: string;
  lines: {
    name: string;
    spec: string | null;
    qty: number;
    unit: string;
    cost: number;
  }[];
}

const str = (v: unknown, max: number) =>
  typeof v === 'string' ? v.trim().slice(0, max) : '';
const int = (v: unknown, max = 2_000_000_000) =>
  typeof v === 'number' && Number.isFinite(v)
    ? Math.min(max, Math.max(0, Math.round(v)))
    : 0;

/** AI 가 준 값을 화면에 넣을 수 있는 값으로만 남긴다 */
export function cleanReceipt(
  raw: unknown,
  source: string,
  trades: string[],
  today: string,
): ReceiptRead {
  const j = (raw && typeof raw === 'object' ? raw : {}) as Record<
    string,
    unknown
  >;
  const date = str(j.date, 10);
  const okDate =
    /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    !Number.isNaN(Date.parse(`${date}T00:00:00Z`)) &&
    date <= today
      ? date
      : today;
  const pick = <T extends string>(v: unknown, xs: readonly T[], d: T | '') =>
    xs.includes(v as T) ? (v as T) : d;
  const lines = (Array.isArray(j.lines) ? (j.lines as unknown[]) : [])
    .slice(0, 30)
    .map(
      (x) => (x && typeof x === 'object' ? x : {}) as Record<string, unknown>,
    )
    .map((l) => ({
      name: str(l.name, 100),
      spec: str(l.spec, 100) || null,
      qty:
        typeof l.qty === 'number' && l.qty > 0
          ? Math.min(1_000_000, Math.round(l.qty * 100) / 100)
          : 1,
      // 문서에 단위가 없으면 비워 둔다(지어낸 '개' 대신 직원이 채운다)
      unit: str(l.unit, 10),
      cost: int(l.cost),
    }))
    .filter((l) => l.name);
  return {
    example: false,
    source,
    date: okDate,
    amount: int(j.amount),
    payee: str(j.payee, 60),
    account: str(j.account, 100),
    kind: pick(j.kind, KINDS, '자재'),
    trade: pick(str(j.trade, 40), trades, ''),
    item: str(j.item, 100),
    vatType: pick(j.vatType, SPEND_VAT_KEYS, '포함'),
    method: pick(j.method, SPEND_METHODS, ''),
    lines,
  };
}

/** 지출 등록의 영수증 읽기: 사진 · PDF 를 Claude 로 읽어 지출 칸을 채울 값을 준다 */
@Injectable()
export class SpendReceiptService {
  constructor(
    private readonly ai: AiService,
    private readonly store: SpendStore,
  ) {}

  async read(u: AuthUser, body: Buffer, name: string): Promise<ReceiptRead> {
    const mime = docMime(body);
    const custom = await this.store.setting<string[]>(SK.trades, []);
    const trades = [...BOARD_TRADES.map((t) => t.name), ...custom];
    const today = kstToday();
    let raw: unknown;
    try {
      raw = await this.ai.readImage({
        task: 'spend.receipt',
        refType: 'spend.receipt',
        refId: u.id,
        image: body,
        mime,
        instructions: INSTRUCTIONS,
        prompt: `오늘은 ${today} 이에요. 공정 목록: ${trades.join(', ')}\n이 영수증을 읽어 주세요.`,
        schema: SCHEMA,
      });
    } catch (e) {
      throw docReadError(e, '영수증');
    }
    return cleanReceipt(raw, name || '영수증', trades, today);
  }
}
