'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import {
  EXPENSE_STATUS,
  PURCHASE_EVIDENCE,
  PURCHASE_EVIDENCE_KEYS,
  SALES_EVIDENCE,
  SALES_EVIDENCE_KEYS,
  type ExpenseStatusKey,
  type PurchaseEvidence,
  type SalesEvidence,
} from '@the-besir/shared';
import { Card, Empty, Kpi, toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { full, md, won } from './interior';

interface Sale {
  id: string;
  date: string;
  project: { id: string; name: string };
  customer: string | null;
  label: string | null;
  method: string;
  amount: number;
  supply: number;
  vat: number;
  evidence: SalesEvidence | null;
  evidenceSet: boolean;
  evidenceNo: string | null;
  evidenceOn: string | null;
  missing: boolean;
}
interface Purchase {
  id: string;
  date: string;
  project: { id: string; name: string };
  vendor: string | null;
  trade: string;
  item: string;
  status: ExpenseStatusKey;
  method: string | null;
  amount: number;
  supply: number;
  vat: number;
  evidence: PurchaseEvidence | null;
  evidenceSet: boolean;
  hasTaxFile: boolean;
  deductible: boolean;
  missing: boolean;
}
type By = Record<string, { count: number; amount: number; supply: number; vat: number }>;
interface Vat {
  year: number;
  q: number;
  from: string;
  to: string;
  due: string;
  label: string;
  today: string;
  sales: Sale[];
  purchases: Purchase[];
  salesBy: By;
  purchaseBy: By;
  totals: {
    sales: number;
    salesSupply: number;
    salesVat: number;
    purchases: number;
    deductible: number;
    inputVat: number;
    lostVat: number;
    payable: number;
    salesMissing: number;
    purchaseMissing: number;
    labor: number;
  };
}

const sw = (n: number) => (n < 0 ? `−${won(-n)}` : won(n) || '0');

/** CSV 내려받기 (엑셀에서 한글이 깨지지 않게 BOM) */
function downloadCsv(name: string, rows: (string | number | null)[][]) {
  const esc = (v: string | number | null) => {
    const s = v == null ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const blob = new Blob(['﻿' + rows.map((r) => r.map(esc).join(',')).join('\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

/**
 * 수금 · 손익 '부가세' 탭: 분기마다 매출(입금) · 매입(지출) 증빙을 챙기고 예상 세액을 본다.
 * 증빙 칸을 바로 고칠 수 있고, 세무사에게 줄 CSV 를 내려받는다. 숫자는 신고 참고용.
 */
export function VatPanel({ canWrite }: { canWrite: boolean }) {
  const now = new Date(Date.now() + 9 * 3600_000);
  const init = () => {
    const sp = new URLSearchParams(typeof window === 'undefined' ? '' : window.location.search);
    const y = Number(sp.get('y')) || now.getUTCFullYear();
    const q = Number(sp.get('q')) || Math.floor(now.getUTCMonth() / 3) + 1;
    return { y, q };
  };
  const [sel, setSel] = useState(init);
  const [v, setV] = useState<Vat | null>(null);
  const [only, setOnly] = useState(false);

  const reload = useCallback(() => {
    api<Vat>(`vat?year=${sel.y}&q=${sel.q}`)
      .then(setV)
      .catch((e: Error) => toast(e.message));
  }, [sel]);
  useEffect(reload, [reload]);

  const patch = async (path: string, body: Record<string, unknown>) => {
    try {
      await api(`vat/${path}`, { method: 'PATCH', body });
      toast('증빙을 바꿨어요.');
      reload();
    } catch (e) {
      toast((e as Error).message);
    }
  };

  const quarters: { y: number; q: number }[] = [];
  for (let i = 0; i < 8; i++) {
    const idx = now.getUTCFullYear() * 4 + Math.floor(now.getUTCMonth() / 3) - i;
    quarters.push({ y: Math.floor(idx / 4), q: (idx % 4) + 1 });
  }

  if (!v)
    return (
      <Card>
        <Empty>불러오는 중…</Empty>
      </Card>
    );
  const t = v.totals;
  const sales = only ? v.sales.filter((x) => x.missing) : v.sales;
  const purchases = only ? v.purchases.filter((x) => x.missing) : v.purchases;
  const tag = `${v.year}-${v.q}분기`;

  return (
    <div className="col" style={{ gap: 14 }}>
      <div className="row wrap" style={{ gap: 8 }}>
        <select value={`${sel.y}-${sel.q}`} onChange={(e) => setSel({ y: Number(e.target.value.split('-')[0]), q: Number(e.target.value.split('-')[1]) })} style={{ width: 'auto' }}>
          {quarters.map((x) => (
            <option key={`${x.y}-${x.q}`} value={`${x.y}-${x.q}`}>
              {x.y}년 {x.q}분기
            </option>
          ))}
        </select>
        <span className="sm">
          <b>{v.label}</b> · 신고 마감 {md(v.due)}
        </span>
        <label className="row sm" style={{ gap: 4, cursor: 'pointer' }}>
          <input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} style={{ width: 'auto' }} />
          빠진 것만 보기
        </label>
        <span className="grow" />
        <button
          className="btn sm"
          onClick={() =>
            downloadCsv(`매출_${tag}.csv`, [
              ['입금일', '현장', '고객', '회차', '방법', '합계', '공급가', '세액', '증빙', '승인번호', '발행일'],
              ...v.sales.map((x) => [x.date, x.project.name, x.customer, x.label, x.method, x.amount, x.supply, x.vat, x.evidence ? SALES_EVIDENCE[x.evidence] : '발행 필요', x.evidenceNo, x.evidenceOn]),
            ])
          }
        >
          매출 CSV
        </button>
        <button
          className="btn sm"
          onClick={() =>
            downloadCsv(`매입_${tag}.csv`, [
              ['지출일', '현장', '업체', '공종', '품목', '상태', '합계', '공급가', '세액', '증빙', '공제'],
              ...v.purchases.map((x) => [x.date, x.project.name, x.vendor, x.trade, x.item, EXPENSE_STATUS[x.status], x.amount, x.supply, x.vat, x.evidence ? PURCHASE_EVIDENCE[x.evidence] : '확인 필요', x.deductible ? '공제' : '불공제']),
            ])
          }
        >
          매입 CSV
        </button>
      </div>

      <div className="grid g4">
        <Kpi label="매출세액" value={sw(t.salesVat)} sub={`매출 ${sw(t.sales)} (공급가 ${sw(t.salesSupply)})`} />
        <Kpi label="매입세액 (공제)" value={sw(t.inputVat)} sub={`공제 매입 ${sw(t.deductible)} / 전체 ${sw(t.purchases)}`} />
        <Kpi label="예상 납부 세액" value={sw(t.payable)} sub="참고용 · 실제 신고는 세무사 확인" />
        <Kpi
          label="빠진 증빙"
          value={`${t.salesMissing + t.purchaseMissing}건`}
          sub={t.lostVat ? `공제 못 받는 세액 ${sw(t.lostVat)}` : `매출 ${t.salesMissing} · 매입 ${t.purchaseMissing}`}
        />
      </div>

      <Card title={`매출 · 입금 ${v.sales.length}건 (입금일 기준)`}>
        <div className="col" style={{ gap: 8 }}>
          <Summary by={v.salesBy} labels={SALES_EVIDENCE} missing="발행 필요" />
          {sales.length === 0 ? (
            <Empty>{only ? '빠진 매출 증빙이 없어요.' : '이 분기 입금이 없어요.'}</Empty>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>입금일</th>
                  <th>현장 · 고객</th>
                  <th style={{ textAlign: 'right' }}>합계</th>
                  <th style={{ textAlign: 'right' }}>세액</th>
                  <th>증빙</th>
                  <th>승인번호</th>
                </tr>
              </thead>
              <tbody>
                {sales.map((x) => (
                  <tr key={x.id}>
                    <td>{md(x.date)}</td>
                    <td>
                      <Link href={`/proj/${x.project.id}?tab=pay`}>{x.project.name}</Link>
                      <div className="xs mut">
                        {x.customer ?? ''}
                        {x.label ? ` · ${x.label}` : ''} · {x.method}
                      </div>
                    </td>
                    <td style={{ textAlign: 'right' }}>{full(x.amount)}</td>
                    <td style={{ textAlign: 'right' }} className="mut">
                      {full(x.vat)}
                    </td>
                    <td>
                      {canWrite ? (
                        <select
                          value={x.evidenceSet ? (x.evidence ?? '') : ''}
                          onChange={(e) => patch(`payments/${x.id}`, { evidence: e.target.value || null })}
                          style={{ width: 'auto', borderColor: x.missing ? 'var(--red)' : undefined }}
                        >
                          <option value="">{x.method === '카드' ? '카드 결제 (자동)' : '발행 필요'}</option>
                          {SALES_EVIDENCE_KEYS.map((k) => (
                            <option key={k} value={k}>
                              {SALES_EVIDENCE[k]}
                            </option>
                          ))}
                        </select>
                      ) : x.evidence ? (
                        SALES_EVIDENCE[x.evidence]
                      ) : (
                        <span className="tag red">발행 필요</span>
                      )}
                      {x.missing && x.evidence === 'NONE' && <div className="xs red">10만 원 이상 현금 입금은 현금영수증 의무 발행</div>}
                    </td>
                    <td>
                      {canWrite && x.evidence && x.evidence !== 'NONE' && x.evidence !== 'CARD' ? (
                        <input
                          defaultValue={x.evidenceNo ?? ''}
                          key={x.evidenceNo ?? ''}
                          placeholder="승인번호"
                          maxLength={40}
                          onBlur={(e) => e.target.value !== (x.evidenceNo ?? '') && patch(`payments/${x.id}`, { evidence: x.evidence, evidenceNo: e.target.value })}
                          style={{ width: 150 }}
                        />
                      ) : (
                        <span className="sm mut">{x.evidenceNo ?? ''}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <div className="xs mut">인테리어(실내건축)는 현금영수증 의무 발행 업종이에요. 10만 원 이상 현금 · 계좌이체 입금은 세금계산서나 현금영수증을 발행해 주세요 (손님 번호를 모르면 국세청 지정 번호로 자진 발급).</div>
        </div>
      </Card>

      <Card title={`매입 · 지출 ${v.purchases.length}건 (지출일 기준, 발주 요청만 된 건 제외)`}>
        <div className="col" style={{ gap: 8 }}>
          <Summary by={v.purchaseBy} labels={PURCHASE_EVIDENCE} missing="확인 필요" />
          {purchases.length === 0 ? (
            <Empty>{only ? '확인할 매입이 없어요.' : '이 분기 지출이 없어요.'}</Empty>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>지출일</th>
                  <th>업체 · 품목</th>
                  <th style={{ textAlign: 'right' }}>합계</th>
                  <th style={{ textAlign: 'right' }}>세액</th>
                  <th>증빙</th>
                </tr>
              </thead>
              <tbody>
                {purchases.map((x) => (
                  <tr key={x.id}>
                    <td>{md(x.date)}</td>
                    <td>
                      {x.vendor ?? <span className="mut">업체 미지정</span>} · {x.item}
                      <div className="xs mut">
                        {x.project.id ? <Link href={`/proj/${x.project.id}?tab=exp`}>{x.project.name}</Link> : <Link href="/exp">{x.project.name}</Link>}{x.trade ? ` · ${x.trade}` : ''} · {EXPENSE_STATUS[x.status]}
                        {x.method ? ` · ${x.method}` : ''}
                      </div>
                    </td>
                    <td style={{ textAlign: 'right' }}>{full(x.amount)}</td>
                    <td style={{ textAlign: 'right' }} className={x.deductible ? '' : 'mut'}>
                      {x.deductible ? full(x.vat) : <s>{full(x.vat)}</s>}
                    </td>
                    <td>
                      {canWrite ? (
                        <select
                          value={x.evidenceSet ? (x.evidence ?? '') : ''}
                          onChange={(e) => patch(`expenses/${x.id}`, { evidence: e.target.value || null })}
                          style={{ width: 'auto', borderColor: x.missing ? 'var(--red)' : undefined }}
                        >
                          <option value="">{x.evidence ? `${PURCHASE_EVIDENCE[x.evidence]} (자동)` : '확인 필요'}</option>
                          {PURCHASE_EVIDENCE_KEYS.map((k) => (
                            <option key={k} value={k}>
                              {PURCHASE_EVIDENCE[k]}
                            </option>
                          ))}
                        </select>
                      ) : x.evidence ? (
                        PURCHASE_EVIDENCE[x.evidence]
                      ) : (
                        <span className="tag yel">확인 필요</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <div className="xs mut">
            지출에 &lsquo;세금계산서&rsquo; 첨부가 있으면 세금계산서로, 카드로 냈으면 사업용 카드로 자동 분류해요. 세금계산서 · 사업용 카드 · 현금영수증(지출증빙)만 매입세액을 공제받아요.
            {t.labor > 0 && ` 이 분기 출역 인건비 ${full(t.labor)}원은 부가세가 없어 빠져 있어요.`}
          </div>
        </div>
      </Card>
    </div>
  );
}

function Summary({ by, labels, missing }: { by: By; labels: Record<string, string>; missing: string }) {
  const keys = Object.keys(by).sort((a, b) => (a === 'MISSING' ? 1 : b === 'MISSING' ? -1 : 0));
  if (!keys.length) return null;
  return (
    <div className="row wrap" style={{ gap: 6 }}>
      {keys.map((k) => (
        <span key={k} className={`tag ${k === 'MISSING' ? 'red' : 'w'}`}>
          {k === 'MISSING' ? missing : labels[k]} {by[k].count}건 · {won(by[k].amount) || '0'}
        </span>
      ))}
    </div>
  );
}
