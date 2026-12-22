'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { EXPENSE_STATUS, PAYMENT_METHODS, type ExpenseStatusKey } from '@the-besir/shared';
import { Card, Empty, Kpi, toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { full, md, today, won } from './interior';

type PayState = 'OVERDUE' | 'TODAY' | 'WEEK' | 'MONTH' | 'LATER';
interface Item {
  id: string;
  date: string;
  trade: string;
  item: string;
  amount: number;
  status: ExpenseStatusKey;
  memo: string | null;
  due: string;
  dueSet: boolean;
  state: PayState;
  project: { id: string; name: string };
}
interface Group {
  vendorId: string | null;
  name: string;
  trade: string | null;
  payTerm: string | null;
  payTermLabel: string;
  bankAccount: string | null;
  total: number;
  overdue: number;
  dueWeek: number;
  paidThisMonth: number;
  items: Item[];
}
interface Payables {
  today: string;
  vendors: Group[];
  totals: { overdue: number; today: number; week: number; month: number; all: number; count: number; paidThisMonth: number };
}
interface MonthView {
  month: string;
  total: number;
  vendors: { vendorId: string | null; name: string; trade: string | null; count: number; total: number }[];
}

const STATE: Record<PayState, { label: string; tone: string }> = {
  OVERDUE: { label: '밀림', tone: 'red' },
  TODAY: { label: '오늘', tone: 'yel' },
  WEEK: { label: '이번 주', tone: 'blu' },
  MONTH: { label: '이번 달', tone: 'w' },
  LATER: { label: '다음 달 이후', tone: 'w' },
};
const RANGES = [
  { key: 'week', label: '이번 주까지 (밀림 포함)', ok: (s: PayState) => s === 'OVERDUE' || s === 'TODAY' || s === 'WEEK' },
  { key: 'month', label: '이번 달까지', ok: (s: PayState) => s !== 'LATER' },
  { key: 'all', label: '전체', ok: () => true },
] as const;

/**
 * 발주 · 지출 '지급 일정 · 업체 정산' 탭 (원가 권한).
 * 협력업체별로 줄 돈(발주 완료 · 입고)과 지급 예정일을 묶어 보이고, 골라서 한꺼번에 지급 완료 처리한다.
 */
export function PayablesPanel({ canWrite }: { canWrite: boolean }) {
  const [p, setP] = useState<Payables | null>(null);
  const [range, setRange] = useState<(typeof RANGES)[number]['key']>('week');
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [paying, setPaying] = useState(false);

  const reload = useCallback(() => {
    api<Payables>('payables')
      .then(setP)
      .catch((e: Error) => toast(e.message));
  }, []);
  useEffect(reload, [reload]);

  const ok = RANGES.find((r) => r.key === range)!.ok;
  const groups = useMemo(
    () => (p ? p.vendors.map((g) => ({ ...g, shown: g.items.filter((i) => ok(i.state)) })).filter((g) => g.shown.length) : []),
    [p, ok],
  );
  const all = useMemo(() => (p ? p.vendors.flatMap((g) => g.items.map((i) => ({ ...i, g }))) : []), [p]);
  const picked = all.filter((i) => sel.has(i.id));
  const pickedSum = picked.reduce((a, i) => a + i.amount, 0);

  const toggle = (ids: string[], on: boolean) => {
    const n = new Set(sel);
    for (const id of ids) {
      if (on) n.add(id);
      else n.delete(id);
    }
    setSel(n);
  };

  const setDue = async (id: string, v: string | null) => {
    try {
      await api(`expenses/${id}`, { method: 'PATCH', body: { payDue: v } });
      toast(v ? '지급 예정일을 바꿨어요.' : '업체 결제 조건대로 돌렸어요.');
      reload();
    } catch (e) {
      toast((e as Error).message);
    }
  };

  /** 은행 이체용: 업체마다 계좌 · 합계 한 줄씩 */
  const copyTransfer = async () => {
    const by = new Map<string, { name: string; bank: string | null; sum: number }>();
    for (const i of picked) {
      const k = i.g.vendorId ?? '';
      const x = by.get(k) ?? { name: i.g.name, bank: i.g.bankAccount, sum: 0 };
      x.sum += i.amount;
      by.set(k, x);
    }
    const text = [...by.values()].map((x) => `${x.name}\t${x.bank ?? '계좌 없음'}\t${x.sum}`).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      toast(`이체 목록 ${by.size}줄을 복사했어요. (업체 · 계좌 · 금액)`);
    } catch {
      toast('복사하지 못했어요.');
    }
  };

  if (!p)
    return (
      <Card>
        <Empty>불러오는 중…</Empty>
      </Card>
    );
  const t = p.totals;

  return (
    <div className="col" style={{ gap: 14 }}>
      <div className="grid g4">
        <Kpi label="밀린 지급" value={won(t.overdue) || '0'} sub={t.overdue ? '지급 예정일이 지났어요' : '없음'} />
        <Kpi label="오늘 지급" value={won(t.today) || '0'} sub={`이번 주까지 ${won(t.week) || '0'}`} />
        <Kpi label="이번 달 지급 예정" value={won(t.month) || '0'} sub={`줄 돈 전체 ${won(t.all) || '0'} · ${t.count}건`} />
        <Kpi label="이번 달 지급 완료" value={won(t.paidThisMonth) || '0'} sub="VAT 포함" />
      </div>

      <div className="row wrap" style={{ gap: 6 }}>
        {RANGES.map((r) => (
          <button key={r.key} className={`btn sm ${range === r.key ? 'acc' : 'ghost'}`} onClick={() => setRange(r.key)}>
            {r.label}
          </button>
        ))}
        <span className="grow" />
        <span className="xs mut">줄 돈 = 발주 완료 · 입고된 지출. 지급 예정일은 업체 결제 조건(협력업체에서 설정)으로 정해지고, 줄마다 바꿀 수 있어요.</span>
      </div>

      {groups.length === 0 ? (
        <Card>
          <Empty>{range === 'all' ? '줄 돈이 없어요.' : '이 기간에 지급할 것이 없어요.'}</Empty>
        </Card>
      ) : (
        groups.map((g) => {
          const ids = g.shown.map((i) => i.id);
          const allOn = ids.every((id) => sel.has(id));
          const sub = g.shown.reduce((a, i) => a + i.amount, 0);
          return (
            <div key={g.vendorId ?? 'none'} className="card col" style={{ gap: 10 }}>
              <div className="row wrap" style={{ gap: 8 }}>
                {canWrite && <input type="checkbox" checked={allOn} onChange={(e) => toggle(ids, e.target.checked)} style={{ width: 'auto' }} title="이 업체 모두 고르기" />}
                <b>{g.name}</b>
                {g.trade && <span className="xs mut">{g.trade}</span>}
                <span className="tag w">{g.payTermLabel}</span>
                {g.overdue > 0 && <span className="tag red">밀림 {won(g.overdue)}</span>}
                <span className="grow" />
                <span className="sm">
                  {g.bankAccount ? (
                    <>
                      {g.bankAccount}{' '}
                      <button
                        className="btn sm ghost"
                        onClick={() => navigator.clipboard.writeText(g.bankAccount!).then(() => toast('계좌를 복사했어요.'), () => toast('복사하지 못했어요.'))}
                      >
                        복사
                      </button>
                    </>
                  ) : g.vendorId ? (
                    <span className="mut">계좌 없음 · 협력업체에서 넣어 주세요</span>
                  ) : (
                    <span className="mut">지출에 업체를 지정하면 업체별로 묶여요</span>
                  )}
                </span>
                <b>{full(sub)}원</b>
              </div>
              <table>
                <thead>
                  <tr>
                    {canWrite && <th style={{ width: 28 }} />}
                    <th>지급 예정일</th>
                    <th>현장</th>
                    <th>품목</th>
                    <th>상태</th>
                    <th style={{ textAlign: 'right' }}>금액</th>
                  </tr>
                </thead>
                <tbody>
                  {g.shown.map((i) => (
                    <tr key={i.id}>
                      {canWrite && (
                        <td>
                          <input type="checkbox" checked={sel.has(i.id)} onChange={(e) => toggle([i.id], e.target.checked)} style={{ width: 'auto' }} />
                        </td>
                      )}
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <span className={`tag ${STATE[i.state].tone}`}>{STATE[i.state].label}</span>{' '}
                        {canWrite ? (
                          <input
                            type="date"
                            defaultValue={i.due}
                            key={i.due}
                            onBlur={(e) => e.target.value && e.target.value !== i.due && setDue(i.id, e.target.value)}
                            style={{ width: 140, display: 'inline-block' }}
                          />
                        ) : (
                          md(i.due)
                        )}
                        {i.dueSet && canWrite && (
                          <button className="btn sm ghost" onClick={() => setDue(i.id, null)} title="업체 결제 조건대로">
                            ↺
                          </button>
                        )}
                      </td>
                      <td>
                        <Link href={`/proj/${i.project.id}?tab=exp`} className="sm">
                          {i.project.name}
                        </Link>
                      </td>
                      <td>
                        <span className="xs mut">{i.trade} · </span>
                        {i.item}
                        <div className="xs mut">지출일 {md(i.date)}</div>
                      </td>
                      <td>
                        <span className="tag w">{EXPENSE_STATUS[i.status]}</span>
                      </td>
                      <td style={{ textAlign: 'right' }} className="b">
                        {full(i.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        })
      )}

      {canWrite && picked.length > 0 && (
        <div className="card row wrap" style={{ gap: 10, position: 'sticky', bottom: 12, zIndex: 5, boxShadow: '0 4px 20px rgba(0,0,0,.12)' }}>
          <b>
            {picked.length}건 · {full(pickedSum)}원
          </b>
          <span className="sm mut">업체 {new Set(picked.map((i) => i.g.vendorId ?? '')).size}곳</span>
          <span className="grow" />
          <button className="btn sm ghost" onClick={() => setSel(new Set())}>
            고르기 풀기
          </button>
          <button className="btn sm" onClick={copyTransfer}>
            이체 목록 복사
          </button>
          <button className="btn sm acc" onClick={() => setPaying(true)}>
            지급 완료 처리
          </button>
        </div>
      )}

      <MonthSettle />

      {paying && (
        <PayModal
          count={picked.length}
          sum={pickedSum}
          onClose={() => setPaying(false)}
          onPay={async (paidAt, method) => {
            try {
              setP(await api<Payables>('payables/pay', { method: 'POST', body: { ids: picked.map((i) => i.id), paidAt, method } }));
              toast(`${picked.length}건을 지급 완료로 바꿨어요.`);
              setSel(new Set());
              setPaying(false);
            } catch (e) {
              toast((e as Error).message);
            }
          }}
        />
      )}
    </div>
  );
}

function PayModal({ count, sum, onClose, onPay }: { count: number; sum: number; onClose: () => void; onPay: (paidAt: string, method: string) => Promise<void> }) {
  const [paidAt, setPaidAt] = useState(today());
  const [method, setMethod] = useState<string>('계좌이체');
  const [busy, setBusy] = useState(false);
  return (
    <div className="modal show" style={{ zIndex: 150, paddingTop: 72 }} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="box col" style={{ gap: 12, width: 'min(440px, 94vw)' }}>
        <h2 style={{ margin: 0 }}>지급 완료 처리</h2>
        <div className="sm">
          고른 {count}건 · <b>{full(sum)}원</b>을 결제 완료로 바꿔요. 손익 · 월별 지출에 이 지급일로 잡혀요.
        </div>
        <div className="fg fg2">
          <div>
            <label>지급일</label>
            <input type="date" value={paidAt} max={today()} onChange={(e) => setPaidAt(e.target.value)} />
          </div>
          <div>
            <label>방법</label>
            <select value={method} onChange={(e) => setMethod(e.target.value)}>
              {PAYMENT_METHODS.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          </div>
        </div>
        <div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
          <button className="btn ghost" onClick={onClose}>
            닫기
          </button>
          <button
            className="btn acc"
            disabled={busy || !paidAt}
            onClick={async () => {
              setBusy(true);
              await onPay(paidAt, method);
              setBusy(false);
            }}
          >
            지급 완료
          </button>
        </div>
      </div>
    </div>
  );
}

/** 월별 업체 정산: 그 달에 준 돈을 업체별로, 명세서 인쇄 */
function MonthSettle() {
  const [month, setMonth] = useState(today().slice(0, 7));
  const [m, setM] = useState<MonthView | null>(null);
  useEffect(() => {
    api<MonthView>(`payables/month?month=${month}`)
      .then(setM)
      .catch((e: Error) => toast(e.message));
  }, [month]);
  return (
    <Card title="월별 업체 정산 (지급 완료 기준)">
      <div className="col" style={{ gap: 10 }}>
        <div className="row" style={{ gap: 8 }}>
          <input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} style={{ width: 170 }} />
          {m && <span className="sm">합계 <b>{full(m.total)}원</b></span>}
        </div>
        {!m ? (
          <Empty>불러오는 중…</Empty>
        ) : m.vendors.length === 0 ? (
          <Empty>이 달에 지급 완료한 것이 없어요.</Empty>
        ) : (
          <table>
            <thead>
              <tr>
                <th>업체</th>
                <th style={{ textAlign: 'right' }}>건수</th>
                <th style={{ textAlign: 'right' }}>지급 합계</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {m.vendors.map((v) => (
                <tr key={v.vendorId ?? 'none'}>
                  <td>
                    <b>{v.name}</b>
                    {v.trade && <span className="xs mut"> · {v.trade}</span>}
                  </td>
                  <td style={{ textAlign: 'right' }}>{v.count}</td>
                  <td style={{ textAlign: 'right' }} className="b">
                    {full(v.total)}
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    <a className="btn sm" href={`/print/vendor-pay/${v.vendorId ?? 'none'}?month=${m.month}`} target="_blank" rel="noreferrer">
                      명세서
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </Card>
  );
}
