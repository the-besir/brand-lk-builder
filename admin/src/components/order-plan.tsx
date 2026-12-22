'use client';

import { useEffect, useMemo, useState } from 'react';
import { Empty, toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { EXPENSE_STATUS, type ExpenseStatusKey } from '@the-besir/shared';
import { full, md, num, useVendorOptions } from './interior';

interface PlanLine {
  ref: string;
  trade: string;
  space: string;
  name: string;
  spec: string | null;
  unit: string;
  qty: number;
  cost: number | null;
  source: string;
  orderedIn: { id: string; status: ExpenseStatusKey } | null;
}
interface PlanGroup {
  trade: string;
  lines: PlanLine[];
  planned: number | null;
  open: number | null;
  openCount: number;
  spent: number | null;
  orders: number;
  vendor: { id: string; name: string } | null;
  vendorFrom: string | null;
  needBy: string | null;
}
interface Plan {
  project: { id: string; name: string };
  estimate: { id: string; no: string; version: number } | null;
  changes: number;
  groups: PlanGroup[];
  total: { lines: number; open: number; amount: number | null };
}
interface Draft {
  refs: Set<string>;
  vendorId: string;
  needBy: string;
  amount: string;
  memo: string;
}

const lineAmount = (l: PlanLine) => (l.cost == null ? 0 : l.qty * l.cost);
const vat = (n: number) => Math.round(n * 1.1);

/**
 * 견적으로 발주 만들기 창 (현장 > 발주 · 지출).
 * 계약 견적 · 승인된 변경 공사 줄을 공종별로 보여 주고, 고른 줄을 공종 하나당 발주 요청 하나로 만든다.
 * 업체 · 필요한 날은 공정표 · 지난 발주에서 미리 채운다. 원가를 못 보면 금액은 숨기고 서버가 채운다.
 */
export function OrderPlan({ projectId, canSeeCost, onClose, onMade }: { projectId: string; canSeeCost: boolean; onClose: () => void; onMade: () => void }) {
  const vendors = useVendorOptions();
  const [plan, setPlan] = useState<Plan | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<Plan>(`expenses/plan/${projectId}`)
      .then((p) => {
        setPlan(p);
        setDrafts(
          Object.fromEntries(
            p.groups.map((g) => [g.trade, { refs: new Set<string>(), vendorId: g.vendor?.id ?? '', needBy: g.needBy ?? '', amount: '', memo: '' }]),
          ),
        );
      })
      .catch((e: Error) => toast(e.message));
  }, [projectId]);

  const set = (trade: string, f: (d: Draft) => Partial<Draft>) => setDrafts((ds) => ({ ...ds, [trade]: { ...ds[trade], ...f(ds[trade]) } }));
  const toggle = (trade: string, ref: string) =>
    set(trade, (d) => {
      const refs = new Set(d.refs);
      if (refs.has(ref)) refs.delete(ref);
      else refs.add(ref);
      return { refs };
    });
  const allOpen = (g: PlanGroup, on: boolean) => set(g.trade, () => ({ refs: new Set(on ? g.lines.filter((l) => !l.orderedIn).map((l) => l.ref) : []) }));
  const pickAll = () => plan?.groups.forEach((g) => allOpen(g, true));

  const chosen = useMemo(
    () =>
      (plan?.groups ?? [])
        .map((g) => ({ g, d: drafts[g.trade], lines: g.lines.filter((l) => drafts[g.trade]?.refs.has(l.ref)) }))
        .filter((x) => x.lines.length > 0),
    [plan, drafts],
  );
  const est = (x: (typeof chosen)[number]) => num(x.d.amount) ?? vat(x.lines.reduce((a, l) => a + lineAmount(l), 0));
  const total = chosen.reduce((a, x) => a + est(x), 0);

  const make = async () => {
    if (!chosen.length) return toast('발주할 줄을 골라 주세요.');
    const noVendor = chosen.filter((x) => !x.d.vendorId).map((x) => x.g.trade);
    if (noVendor.length && !confirm(`${noVendor.join(' · ')} 은(는) 업체 없이 만들어요. 나중에 고쳐서 넣어도 돼요. 계속할까요?`)) return;
    setBusy(true);
    try {
      const r = await api<{ count: number }>(`expenses/plan/${projectId}`, {
        method: 'POST',
        body: {
          groups: chosen.map((x) => ({
            trade: x.g.trade,
            refs: x.lines.map((l) => l.ref),
            vendorId: x.d.vendorId || undefined,
            needBy: x.d.needBy || undefined,
            memo: x.d.memo.trim() || undefined,
            amount: canSeeCost && num(x.d.amount) != null ? num(x.d.amount) : undefined,
          })),
        },
      });
      toast(`발주 요청 ${r.count}건을 만들었어요. 목록의 '발주서'로 업체에 보낼 수 있어요.`);
      onMade();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal show" style={{ zIndex: 150, paddingTop: 72 }} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="box col" style={{ gap: 12, width: 'min(920px, 96vw)', maxHeight: 'calc(100vh - 110px)', overflow: 'auto' }}>
        <div className="row" style={{ gap: 8 }}>
          <h2 style={{ margin: 0 }}>견적으로 발주 만들기</h2>
          <span className="grow" />
          <button className="btn sm ghost" onClick={onClose}>
            닫기
          </button>
        </div>
        {!plan ? (
          <Empty>불러오는 중…</Empty>
        ) : !plan.estimate && !plan.total.lines ? (
          <Empty>계약한 견적이 없어요. 현장 개요에서 계약 견적이 이어져 있어야 발주를 만들 수 있어요.</Empty>
        ) : (
          <>
            <div className="row wrap sm" style={{ gap: 8 }}>
              <span className="mut">
                {plan.estimate ? `견적 ${plan.estimate.no} v${plan.estimate.version}` : '견적 없음'}
                {plan.changes > 0 && ` · 승인된 변경 공사 ${plan.changes}건 포함`} · 남은 줄 {plan.total.open}/{plan.total.lines}
                {plan.total.amount != null && ` · 남은 원가 ${full(plan.total.amount)}원 (VAT 포함)`}
              </span>
              <span className="grow" />
              {plan.total.open > 0 && (
                <button className="btn sm" onClick={pickAll}>
                  남은 줄 모두 고르기
                </button>
              )}
            </div>
            {plan.groups.map((g) => {
              const d = drafts[g.trade];
              if (!d) return null;
              const sel = g.lines.filter((l) => d.refs.has(l.ref));
              const auto = vat(sel.reduce((a, l) => a + lineAmount(l), 0));
              const tv = vendors.filter((v) => v.trade === g.trade);
              const ov = vendors.filter((v) => v.trade !== g.trade);
              return (
                <div key={g.trade} className="card col" style={{ gap: 8, padding: 14 }}>
                  <div className="row wrap" style={{ gap: 8 }}>
                    <label className="b" style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: 6, margin: 0, fontSize: 15 }}>
                      <input
                        style={{ width: 'auto', margin: 0 }}
                        type="checkbox"
                        disabled={!g.openCount}
                        checked={g.openCount > 0 && sel.length === g.openCount}
                        onChange={(e) => allOpen(g, e.target.checked)}
                      />
                      {g.trade}
                    </label>
                    <span className="xs mut">
                      {g.openCount ? `남은 ${g.openCount}줄 / ${g.lines.length}줄` : '모두 발주함'}
                      {g.open != null && g.open > 0 && ` · 남은 원가 ${full(g.open)}원`}
                      {g.orders > 0 && ` · 이 공종 지출 ${g.orders}건${g.spent != null ? ` ${full(g.spent)}원` : ''}`}
                    </span>
                  </div>
                  <table className="sm">
                    <tbody>
                      {g.lines.map((l) => (
                        <tr key={l.ref} style={l.orderedIn ? { opacity: 0.5 } : undefined}>
                          <td style={{ width: 28 }}>
                            <input type="checkbox" style={{ width: 'auto', margin: 0 }} disabled={!!l.orderedIn} checked={d.refs.has(l.ref)} onChange={() => toggle(g.trade, l.ref)} />
                          </td>
                          <td className="xs mut" style={{ width: 70 }}>
                            {l.space}
                          </td>
                          <td style={{ whiteSpace: 'normal' }}>
                            {l.name} {l.spec && <span className="xs mut">{l.spec}</span>}
                          </td>
                          <td style={{ textAlign: 'right', width: 90 }}>
                            {+l.qty.toFixed(2)} {l.unit}
                          </td>
                          {canSeeCost && (
                            <td style={{ textAlign: 'right', width: 110 }} className={l.cost ? '' : 'xs red'}>
                              {l.cost ? `${full(Math.round(l.qty * l.cost))}` : '원가 없음'}
                            </td>
                          )}
                          <td style={{ width: 90, textAlign: 'right' }}>
                            {l.orderedIn ? <span className="tag">{EXPENSE_STATUS[l.orderedIn.status]}</span> : l.source !== '견적' ? <span className="tag blu">{l.source}</span> : null}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {sel.length > 0 && (
                    <div className="row wrap" style={{ gap: 8, alignItems: 'flex-end' }}>
                      <label className="col xs mut" style={{ gap: 4 }}>
                        업체{g.vendorFrom && d.vendorId === g.vendor?.id ? ` (추천: ${g.vendorFrom})` : ''}
                        <select value={d.vendorId} onChange={(e) => set(g.trade, () => ({ vendorId: e.target.value }))} style={{ width: 200 }}>
                          <option value="">업체 없이</option>
                          {tv.length > 0 && (
                            <optgroup label={g.trade}>
                              {tv.map((v) => (
                                <option key={v.id} value={v.id}>
                                  {v.name}
                                </option>
                              ))}
                            </optgroup>
                          )}
                          {ov.length > 0 && (
                            <optgroup label="다른 공종">
                              {ov.map((v) => (
                                <option key={v.id} value={v.id}>
                                  {v.name} · {v.trade}
                                </option>
                              ))}
                            </optgroup>
                          )}
                        </select>
                      </label>
                      <label className="col xs mut" style={{ gap: 4 }}>
                        필요한 날{g.needBy && d.needBy === g.needBy ? ' (공정표)' : ''}
                        <input type="date" value={d.needBy} onChange={(e) => set(g.trade, () => ({ needBy: e.target.value }))} style={{ width: 150 }} />
                      </label>
                      {canSeeCost && (
                        <label className="col xs mut" style={{ gap: 4 }}>
                          발주 금액 (VAT 포함)
                          <input
                            inputMode="numeric"
                            value={d.amount}
                            placeholder={full(auto)}
                            onChange={(e) => set(g.trade, () => ({ amount: e.target.value }))}
                            style={{ width: 140, textAlign: 'right' }}
                          />
                        </label>
                      )}
                      <label className="col xs mut grow" style={{ gap: 4, minWidth: 160 }}>
                        메모 (업체에 전할 말)
                        <input value={d.memo} maxLength={1000} onChange={(e) => set(g.trade, () => ({ memo: e.target.value }))} placeholder="예: 오전 9시 전 현장 입고" />
                      </label>
                    </div>
                  )}
                </div>
              );
            })}
            <div className="row wrap" style={{ gap: 8, position: 'sticky', bottom: -22, background: 'var(--card, #fff)', padding: '10px 0 22px', marginBottom: -22, borderTop: '1px solid var(--line)' }}>
              <span className="sm">
                발주 요청 <b>{chosen.length}건</b> · {chosen.reduce((a, x) => a + x.lines.length, 0)}줄
                {canSeeCost && (
                  <>
                    {' '}
                    · <b>{full(total)}원</b> <span className="xs mut">VAT 포함</span>
                  </>
                )}
                {!canSeeCost && <span className="xs mut"> · 금액은 견적 원가로 채워져요</span>}
              </span>
              <span className="grow" />
              <button className="btn ghost" onClick={onClose}>
                닫기
              </button>
              <button className="btn acc" disabled={busy || !chosen.length} onClick={make}>
                {busy ? '만드는 중…' : '발주 요청 만들기'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** 업체에 보낼 문자 문구 (발주서 내용을 짧게) */
export function orderText(s: {
  trade: string;
  needBy: string | null;
  memo: string | null;
  lines: { name: string; spec: string | null; unit: string; qty: number }[];
  project: { name: string; address: string; manager: string | null };
  company: string;
}) {
  return [
    `[${s.company}] ${s.trade} 발주`,
    `현장: ${s.project.name}`,
    s.project.address ? `주소: ${s.project.address}` : null,
    s.needBy ? `필요한 날: ${md(s.needBy)}` : null,
    '',
    ...s.lines.map((l) => `- ${l.name}${l.spec ? ` (${l.spec})` : ''} ${+l.qty.toFixed(2)}${l.unit}`),
    s.memo ? `\n${s.memo}` : null,
    s.project.manager ? `\n담당: ${s.project.manager}` : null,
  ]
    .filter((x) => x !== null)
    .join('\n');
}
