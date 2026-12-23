'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { PROJECT_STATUS, type ProjectStatusKey } from '@the-besir/shared';
import { Card, Empty, Kpi, toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { PROJECT_TONE, full, won } from './interior';

export interface MonthReport {
  month: string;
  label: string;
  from: string;
  to: string;
  partial: boolean;
  sales: { total: number; count: number; supply: number; vat: number };
  cost: { expenses: number; labor: number; total: number; count: number; byTrade: { trade: string; amount: number }[] };
  cash: { in: number; vendorPaid: number; payrollPaid: number; net: number };
  vat: { salesVat: number; inputVat: number; payable: number; lostVat: number };
  payroll: { count: number; total: number; unpaid: number };
  projects: { id: string; name: string; status: ProjectStatusKey | null; sales: number; cost: number; contract: number; paidAll: number; costAll: number; profitAll: number; marginAll: number | null }[];
  balances: { receivable: number; receivableOverdue: number; owed: number; owedOverdue: number; payrollUnpaid: number };
  events: { contracts: { name: string; amount: number }[]; contractTotal: number; completed: string[]; leads: number };
  warnings: string[];
}
export interface MonthState {
  month: string;
  today: string;
  live: MonthReport;
  prev: { month: string; label: string; sales: number; cost: number; net: number; vat: number };
  close: { closedAt: string; byName: string | null; note: string | null; snapshot: MonthReport; changed: string[] } | null;
  closedMonths: string[];
  canClose: boolean;
}

export const shiftMonth = (m: string, n: number) => {
  const [y, mm] = m.split('-').map(Number);
  const d = new Date(Date.UTC(y, mm - 1 + n, 1));
  return d.toISOString().slice(0, 7);
};
export const minus = (n: number) => (n ? `−${full(n)}` : '0');
export const signed = (n: number) => `${n < 0 ? '−' : n > 0 ? '+' : ''}${full(Math.abs(n))}원`;
export const pctOf = (v: number | null) => (v == null ? '–' : `${Math.round(v * 1000) / 10}%`);
const vs = (now: number, before: number) => {
  if (!before) return now ? '지난달 0원' : '지난달과 같음';
  const d = Math.round(((now - before) / Math.abs(before)) * 100);
  return `지난달보다 ${d >= 0 ? '+' : ''}${d}%`;
};

/** 월마감: 지난달 입금 · 원가 · 현금 흐름 · 부가세 예상 · 현장별 · 남은 돈. 마감하면 숫자를 굳힌다 */
export function MonthPanel({ canWrite }: { canWrite: boolean }) {
  const [month, setMonth] = useState<string | null>(null);
  const [st, setSt] = useState<MonthState | null>(null);
  const [showSnap, setShowSnap] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setMonth(new URLSearchParams(window.location.search).get('m'));
  }, []);
  const load = useCallback((m: string | null) => {
    api<MonthState>(`month-report${m ? `?month=${m}` : ''}`)
      .then((s) => {
        setSt(s);
        setShowSnap(true);
      })
      .catch((e: Error) => toast(e.message));
  }, []);
  useEffect(() => load(month), [load, month]);
  const go = (m: string) => {
    setMonth(m);
    window.history.replaceState(null, '', `?tab=month&m=${m}`);
  };

  const close = async () => {
    const note = window.prompt(`${st!.live.label}을 마감할까요? 지금 숫자를 굳혀 둬요. 메모 (선택)`, '');
    if (note === null) return;
    setBusy(true);
    try {
      setSt(await api<MonthState>('month-report/close', { body: { month: st!.month, note: note || undefined } }));
      toast('마감했어요.');
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const reopen = async () => {
    const note = window.prompt('다시 여는 까닭을 적어 주세요 (예: 11월 입금 하나 빠짐)', '');
    if (!note?.trim()) return;
    setBusy(true);
    try {
      setSt(await api<MonthState>('month-report/reopen', { body: { month: st!.month, note } }));
      toast('마감을 풀었어요. 고친 뒤 다시 마감해 주세요.');
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!st)
    return (
      <Card>
        <Empty>불러오는 중…</Empty>
      </Card>
    );
  const r = st.close && showSnap ? st.close.snapshot : st.live;
  const thisMonth = st.today.slice(0, 7);

  return (
    <div className="col" style={{ gap: 14 }}>
      <div className="row wrap" style={{ gap: 8 }}>
        <button className="btn sm" onClick={() => go(shiftMonth(st.month, -1))}>
          ◀
        </button>
        <select value={st.month} onChange={(e) => go(e.target.value)} style={{ width: 180 }}>
          {Array.from({ length: 36 }, (_, i) => shiftMonth(thisMonth, -i)).map((m) => (
            <option key={m} value={m}>
              {`${m.slice(0, 4)}년 ${Number(m.slice(5, 7))}월`}
              {st.closedMonths.includes(m) ? ' · 마감' : ''}
            </option>
          ))}
        </select>
        <button className="btn sm" disabled={st.month >= thisMonth} onClick={() => go(shiftMonth(st.month, 1))}>
          ▶
        </button>
        {st.close ? (
          <span className="tag grn">
            마감함 · {st.close.closedAt.slice(5, 10).replace('-', '.')} {st.close.byName ?? ''}
          </span>
        ) : st.live.partial ? (
          <span className="tag yel">진행 중인 달</span>
        ) : (
          <span className="tag">마감 전</span>
        )}
        <span className="grow" />
        <Link href={`/print/month/${st.month}`} target="_blank" className="btn sm" style={{ textDecoration: 'none' }}>
          인쇄 · PDF
        </Link>
        {canWrite &&
          (st.close ? (
            <button className="btn sm ghost" disabled={busy} onClick={reopen}>
              다시 열기
            </button>
          ) : (
            <button className="btn sm acc" disabled={busy || !st.canClose} title={st.canClose ? '' : '달이 끝난 뒤에 마감할 수 있어요'} onClick={close}>
              이 달 마감
            </button>
          ))}
      </div>

      {st.close && st.close.changed.length > 0 && (
        <div className="card col" style={{ gap: 6, borderColor: '#e0b44a' }}>
          <b>마감 뒤 이 달 기록이 바뀌었어요</b>
          <div className="sm">{st.close.changed.join(' · ')}</div>
          <div className="row" style={{ gap: 8 }}>
            <div className="seg">
              <button className={showSnap ? 'on' : ''} onClick={() => setShowSnap(true)}>
                마감 때 숫자
              </button>
              <button className={!showSnap ? 'on' : ''} onClick={() => setShowSnap(false)}>
                지금 숫자
              </button>
            </div>
            <span className="xs mut">맞으면 다시 열고 다시 마감해 주세요.</span>
          </div>
        </div>
      )}
      {st.close?.note && <div className="sm mut">마감 메모: {st.close.note}</div>}

      <MonthView r={r} prev={st.prev} />
    </div>
  );
}

export function MonthView({ r, prev }: { r: MonthReport; prev: MonthState['prev'] }) {
  const maxTrade = Math.max(1, ...r.cost.byTrade.map((t) => t.amount));
  const b = r.balances;
  return (
    <>
      {r.warnings.length > 0 && (
        <div className="card col" style={{ gap: 4 }}>
          <b>확인할 것</b>
          {r.warnings.map((w) => (
            <div key={w} className="sm">
              · {w}
            </div>
          ))}
        </div>
      )}

      <div className="grid g4">
        <Kpi label="입금" value={won(r.sales.total) || '0원'} sub={`${r.sales.count}건 · ${vs(r.sales.total, prev.sales)}`} />
        <Kpi label="원가" value={won(r.cost.total) || '0원'} sub={`지출 ${won(r.cost.expenses) || '0'} · 인건비 ${won(r.cost.labor) || '0'}`} />
        <Kpi label="현금 흐름" value={signed(r.cash.net)} sub={`입금 − 업체 지급 − 급여 · ${vs(r.cash.net, prev.net)}`} />
        <Kpi label="부가세 예상" value={won(r.vat.payable) || '0원'} sub="매출세액 − 공제 매입세액 (참고용)" />
      </div>

      <div className="grid g2">
        <Card title="현금 흐름">
          <table style={{ width: '100%' }}>
            <tbody>
              <tr>
                <td>들어온 돈 (입금)</td>
                <td className="r" style={{ textAlign: 'right' }}>{full(r.cash.in)}원</td>
              </tr>
              <tr>
                <td>업체 지급</td>
                <td className="r" style={{ textAlign: 'right' }}>{minus(r.cash.vendorPaid)}원</td>
              </tr>
              <tr>
                <td>급여 지급</td>
                <td className="r" style={{ textAlign: 'right' }}>{minus(r.cash.payrollPaid)}원</td>
              </tr>
              <tr>
                <td className="b">남은 돈</td>
                <td className="r b" style={{ textAlign: 'right' }}>{signed(r.cash.net)}</td>
              </tr>
            </tbody>
          </table>
          <div className="xs mut" style={{ marginTop: 6 }}>
            입금일 · 지급일 기준이에요. 원가(지출일 · 출역일 기준)와 다를 수 있어요.
          </div>
        </Card>
        <Card title="원가 · 공종별">
          {r.cost.byTrade.length === 0 ? (
            <Empty>이 달 원가 기록이 없어요.</Empty>
          ) : (
            <div className="col" style={{ gap: 6 }}>
              {r.cost.byTrade.map((t) => (
                <div key={t.trade} className="row" style={{ gap: 8 }}>
                  <span className="sm" style={{ width: 90, flex: '0 0 auto' }}>
                    {t.trade}
                  </span>
                  <div className="grow" style={{ height: 8, background: 'var(--line)', borderRadius: 4 }}>
                    <div style={{ width: `${(t.amount / maxTrade) * 100}%`, height: '100%', background: 'var(--acc, #4a6b3a)', borderRadius: 4 }} />
                  </div>
                  <span className="sm r" style={{ width: 110, flex: '0 0 auto', textAlign: 'right' }}>
                    {full(t.amount)}원
                  </span>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <Card title="현장별">
        {r.projects.length === 0 ? (
          <Empty>이 달 입금 · 원가가 있는 현장이 없어요.</Empty>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%' }}>
              <thead>
                <tr>
                  <th>현장</th>
                  <th style={{ textAlign: 'right' }}>이 달 입금</th>
                  <th style={{ textAlign: 'right' }}>이 달 원가</th>
                  <th style={{ textAlign: 'right' }}>계약</th>
                  <th style={{ textAlign: 'right' }}>지금까지 원가</th>
                  <th style={{ textAlign: 'right' }}>예상 이익률</th>
                </tr>
              </thead>
              <tbody>
                {r.projects.map((p) => (
                  <tr key={p.id}>
                    <td>
                      {p.status && <span className={`tag ${PROJECT_TONE[p.status]}`}>{PROJECT_STATUS[p.status]}</span>}{' '}
                      <Link href={`/proj/${p.id}`}>{p.name}</Link>
                    </td>
                    <td className="r" style={{ textAlign: 'right' }}>{full(p.sales)}</td>
                    <td className="r" style={{ textAlign: 'right' }}>{full(p.cost)}</td>
                    <td className="r" style={{ textAlign: 'right' }}>{full(p.contract)}</td>
                    <td className="r" style={{ textAlign: 'right' }}>{full(p.costAll)}</td>
                    <td className="r" style={{ textAlign: 'right', color: p.contract && p.profitAll < 0 ? 'var(--red, #c0392b)' : undefined }}>
                      {p.contract ? pctOf(p.marginAll) : '–'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <div className="grid g3">
        <Card title="남은 돈 (마감 · 조회 때 기준)">
          <table style={{ width: '100%' }}>
            <tbody>
              <tr>
                <td>받을 돈</td>
                <td className="r" style={{ textAlign: 'right' }}>{full(b.receivable)}원</td>
              </tr>
              {b.receivableOverdue > 0 && (
                <tr>
                  <td className="red">└ 연체</td>
                  <td className="r red" style={{ textAlign: 'right' }}>{full(b.receivableOverdue)}원</td>
                </tr>
              )}
              <tr>
                <td>업체에 줄 돈</td>
                <td className="r" style={{ textAlign: 'right' }}>{full(b.owed)}원</td>
              </tr>
              {b.owedOverdue > 0 && (
                <tr>
                  <td className="red">└ 밀림</td>
                  <td className="r red" style={{ textAlign: 'right' }}>{full(b.owedOverdue)}원</td>
                </tr>
              )}
              <tr>
                <td>안 준 급여</td>
                <td className="r" style={{ textAlign: 'right' }}>{full(b.payrollUnpaid)}원</td>
              </tr>
            </tbody>
          </table>
        </Card>
        <Card title="부가세 (참고용)">
          <table style={{ width: '100%' }}>
            <tbody>
              <tr>
                <td>매출세액</td>
                <td className="r" style={{ textAlign: 'right' }}>{full(r.vat.salesVat)}원</td>
              </tr>
              <tr>
                <td>공제 매입세액</td>
                <td className="r" style={{ textAlign: 'right' }}>{minus(r.vat.inputVat)}원</td>
              </tr>
              <tr>
                <td className="b">예상 납부</td>
                <td className="r b" style={{ textAlign: 'right' }}>{full(r.vat.payable)}원</td>
              </tr>
              {r.vat.lostVat > 0 && (
                <tr>
                  <td className="xs mut">공제 못 받는 세액</td>
                  <td className="r xs mut" style={{ textAlign: 'right' }}>{full(r.vat.lostVat)}원</td>
                </tr>
              )}
            </tbody>
          </table>
          <Link href="/fin?tab=vat" className="xs">
            증빙 고치러 가기 →
          </Link>
        </Card>
        <Card title="이 달 일">
          <table style={{ width: '100%' }}>
            <tbody>
              <tr>
                <td>새 계약</td>
                <td className="r" style={{ textAlign: 'right' }}>
                  {r.events.contracts.length}건 · {full(r.events.contractTotal)}원
                </td>
              </tr>
              <tr>
                <td>준공</td>
                <td className="r" style={{ textAlign: 'right' }}>{r.events.completed.length}곳</td>
              </tr>
              <tr>
                <td>새 문의</td>
                <td className="r" style={{ textAlign: 'right' }}>{r.events.leads}건</td>
              </tr>
              <tr>
                <td>급여 명세</td>
                <td className="r" style={{ textAlign: 'right' }}>
                  {r.payroll.count}장 · {full(r.payroll.total)}원
                </td>
              </tr>
            </tbody>
          </table>
          {r.events.contracts.length > 0 && (
            <div className="xs mut">
              {r.events.contracts
                .slice(0, 5)
                .map((c) => c.name)
                .join(', ')}
              {r.events.contracts.length > 5 ? ` 외 ${r.events.contracts.length - 5}건` : ''}
            </div>
          )}
        </Card>
      </div>
    </>
  );
}
