'use client';

import { use, useEffect, useState } from 'react';
import { api } from '@the-besir/web/client';
import { minus, pctOf, signed, type MonthState } from '@/components/month-panel';
import { full } from '@/components/interior';

/** 월마감 리포트 인쇄 · PDF (내부 보관용, 원가 포함). 마감했으면 그때 굳힌 숫자, 아니면 지금 기록 기준 */
export default function MonthPrint({ params }: { params: Promise<{ month: string }> }) {
  const { month } = use(params);
  const [st, setSt] = useState<MonthState | null>(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    api<MonthState>(`month-report?month=${month}`)
      .then(setSt)
      .catch((x: Error) => setErr(x.message));
  }, [month]);
  useEffect(() => {
    if (st) document.title = `월마감 리포트 ${st.live.label}`;
  }, [st]);

  if (err) return <div style={{ padding: 40 }}>{err}</div>;
  if (!st) return <div style={{ padding: 40 }}>불러오는 중…</div>;
  const c = st.close;
  const r = c?.snapshot ?? st.live;
  const b = r.balances;
  const ymd = (v: string) => `${v.slice(0, 4)}. ${Number(v.slice(5, 7))}. ${Number(v.slice(8, 10))}.`;

  return (
    <div className="ct">
      <style>{CSS}</style>
      <div className="no-print bar">
        <span>{c ? `${ymd(c.closedAt.slice(0, 10))} 마감 때 굳힌 숫자예요` : r.partial ? '아직 끝나지 않은 달 · 지금 기록 기준이에요' : '아직 마감 전 · 지금 기록 기준이에요'}</span>
        <button onClick={() => window.print()}>인쇄 · PDF로 저장</button>
      </div>
      <div className="page">
        <h1>월 마 감 리 포 트</h1>
        <p className="lead">
          {r.label} ({ymd(r.from)} ~ {ymd(r.to)}) · 내부 보관용 · 원가 포함 · 금액은 원, VAT 포함
        </p>
        <table className="kv">
          <tbody>
            <tr>
              <th>마감</th>
              <td>{c ? `${ymd(c.closedAt.slice(0, 10))} · ${c.byName ?? ''}` : '마감 전'}</td>
              <th>출력</th>
              <td>{ymd(st.today)}</td>
            </tr>
            {c?.note && (
              <tr>
                <th>메모</th>
                <td colSpan={3}>{c.note}</td>
              </tr>
            )}
          </tbody>
        </table>

        <h2>요약</h2>
        <table className="lines">
          <thead>
            <tr>
              <th>항목</th>
              <th className="r">{r.label}</th>
              <th className="r">{st.prev.label}</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th>입금 ({r.sales.count}건)</th>
              <td className="r b">{full(r.sales.total)}</td>
              <td className="r">{full(st.prev.sales)}</td>
            </tr>
            <tr>
              <th>원가</th>
              <td className="r">{full(r.cost.total)}</td>
              <td className="r">{full(st.prev.cost)}</td>
            </tr>
            <tr>
              <th>현금 흐름</th>
              <td className="r b">{signed(r.cash.net)}</td>
              <td className="r">{signed(st.prev.net)}</td>
            </tr>
            <tr>
              <th>부가세 예상</th>
              <td className="r">{full(r.vat.payable)}</td>
              <td className="r">{full(st.prev.vat)}</td>
            </tr>
          </tbody>
        </table>

        <h2>현금 흐름 (입금일 · 지급일 기준)</h2>
        <table className="lines">
          <tbody>
            <tr>
              <th>입금</th>
              <td className="r">{full(r.cash.in)}</td>
            </tr>
            <tr>
              <th>업체 지급</th>
              <td className="r">{minus(r.cash.vendorPaid)}</td>
            </tr>
            <tr>
              <th>급여 지급</th>
              <td className="r">{minus(r.cash.payrollPaid)}</td>
            </tr>
            <tr>
              <th>남은 돈</th>
              <td className="r b">{signed(r.cash.net)}</td>
            </tr>
          </tbody>
        </table>

        <h2>원가 (지출일 · 출역일 기준)</h2>
        <table className="lines">
          <tbody>
            {r.cost.byTrade.map((t) => (
              <tr key={t.trade}>
                <th>{t.trade}</th>
                <td className="r">{full(t.amount)}</td>
              </tr>
            ))}
            <tr>
              <th>합계</th>
              <td className="r b">{full(r.cost.total)}</td>
            </tr>
          </tbody>
        </table>

        <h2>현장별</h2>
        <table className="lines">
          <thead>
            <tr>
              <th>현장</th>
              <th className="r">이 달 입금</th>
              <th className="r">이 달 원가</th>
              <th className="r">계약</th>
              <th className="r">지금까지 원가</th>
              <th className="r">예상 이익률</th>
            </tr>
          </thead>
          <tbody>
            {r.projects.length === 0 && (
              <tr>
                <td colSpan={6}>이 달 입금 · 원가가 있는 현장이 없어요.</td>
              </tr>
            )}
            {r.projects.map((p) => (
              <tr key={p.id}>
                <td>{p.name}</td>
                <td className="r">{full(p.sales)}</td>
                <td className="r">{full(p.cost)}</td>
                <td className="r">{full(p.contract)}</td>
                <td className="r">{full(p.costAll)}</td>
                <td className="r">{p.contract ? pctOf(p.marginAll) : '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <h2>부가세 (참고용, 실제 신고는 세무사 확인)</h2>
        <table className="lines">
          <tbody>
            <tr>
              <th>매출세액</th>
              <td className="r">{full(r.vat.salesVat)}</td>
            </tr>
            <tr>
              <th>공제 매입세액</th>
              <td className="r">{minus(r.vat.inputVat)}</td>
            </tr>
            <tr>
              <th>예상 납부</th>
              <td className="r b">{full(r.vat.payable)}</td>
            </tr>
            <tr>
              <th>공제 못 받는 세액</th>
              <td className="r">{full(r.vat.lostVat)}</td>
            </tr>
          </tbody>
        </table>

        <h2>남은 돈 ({c ? '마감 때' : '출력 때'} 기준)</h2>
        <table className="lines">
          <tbody>
            <tr>
              <th>받을 돈</th>
              <td className="r">
                {full(b.receivable)}
                {b.receivableOverdue ? ` (연체 ${full(b.receivableOverdue)})` : ''}
              </td>
            </tr>
            <tr>
              <th>업체에 줄 돈</th>
              <td className="r">
                {full(b.owed)}
                {b.owedOverdue ? ` (밀림 ${full(b.owedOverdue)})` : ''}
              </td>
            </tr>
            <tr>
              <th>안 준 급여</th>
              <td className="r">{full(b.payrollUnpaid)}</td>
            </tr>
          </tbody>
        </table>

        <h2>이 달 일</h2>
        <table className="lines">
          <tbody>
            <tr>
              <th>새 계약</th>
              <td>
                {r.events.contracts.length}건 · {full(r.events.contractTotal)}원{r.events.contracts.length ? ` (${r.events.contracts.map((x) => x.name).join(', ')})` : ''}
              </td>
            </tr>
            <tr>
              <th>준공</th>
              <td>
                {r.events.completed.length}곳{r.events.completed.length ? ` (${r.events.completed.join(', ')})` : ''}
              </td>
            </tr>
            <tr>
              <th>새 문의</th>
              <td>{r.events.leads}건</td>
            </tr>
            <tr>
              <th>급여 명세</th>
              <td>
                {r.payroll.count}장 · {full(r.payroll.total)}원{r.payroll.unpaid ? ` (안 준 것 ${full(r.payroll.unpaid)}원)` : ''}
              </td>
            </tr>
          </tbody>
        </table>

        {r.warnings.length > 0 && (
          <>
            <h2>확인할 것</h2>
            <ul className="punch">
              {r.warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          </>
        )}
        {c && c.changed.length > 0 && <p className="sub">※ 마감 뒤 바뀐 기록: {c.changed.join(' · ')}</p>}
      </div>
    </div>
  );
}

const CSS = `
html[data-mood],html[data-mood] body{background:#eff3f8!important;color:#111!important}
.ct{font-size:13px;line-height:1.6;color:#111}
.ct .bar{position:sticky;top:0;display:flex;gap:16px;align-items:center;justify-content:center;padding:10px;background:#fff;color:#505966;font-size:13px;z-index:2}
.ct .bar button{background:#2f5d2a;color:#fff;border:0;border-radius:12px;min-height:40px;padding:0 16px;font-weight:600;cursor:pointer}
.ct .page{background:#fff;width:210mm;min-height:297mm;margin:16px auto;padding:16mm 16mm;box-shadow:0 1px 3px rgba(16,24,40,.08)}
.ct h1{text-align:center;font-size:22px;letter-spacing:0;margin:0 0 6px}
.ct h2{font-size:13px;margin:16px 0 6px}
.ct .lead{margin:0 0 12px;text-align:center;color:#505966;font-size:12px}
.ct table.kv,.ct table.lines{width:100%;border-collapse:collapse}
.ct table.kv th,.ct table.kv td,.ct table.lines th,.ct table.lines td{border:0;border-bottom:1px solid #dcdfe4;padding:6px 8px;text-align:left;vertical-align:top;color:#111;background:#fff}
.ct table.kv th,.ct table.lines tbody th{width:110px;background:#f8faff;font-weight:600;white-space:nowrap}
.ct table.lines thead th{background:#f8faff;font-weight:600}
.ct table th{position:static!important;backdrop-filter:none!important}
.ct .r{text-align:right!important;font-variant-numeric:tabular-nums}
.ct .b{font-weight:600}
.ct .sub{font-size:12px;color:#505966;margin:6px 0 0;overflow-wrap:anywhere}
.ct .punch{margin:0;padding-left:18px}
.ct .punch li{margin:0 0 4px}
@page{size:A4;margin:12mm}
@media print{
  html[data-mood],html[data-mood] body{background:#fff!important}
  .ct .no-print{display:none}
  .ct .page{width:auto;min-height:0;margin:0;padding:0;box-shadow:none}
}
`;
