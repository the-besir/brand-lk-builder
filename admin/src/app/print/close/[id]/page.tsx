'use client';

import { use, useEffect, useState } from 'react';
import { api } from '@the-besir/web/client';
import { pct, type CloseState } from '@/components/close-panel';
import { full } from '@/components/interior';

/**
 * 현장 마감 정산서 인쇄 · PDF (내부 보관용, 원가 포함). 마감했으면 그때 굳힌 숫자, 아니면 지금 기록 기준.
 */
export default function ClosePrint({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [st, setSt] = useState<CloseState | null>(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    api<CloseState>(`close/${id}`)
      .then(setSt)
      .catch((x: Error) => setErr(x.message));
  }, [id]);
  useEffect(() => {
    if (st) document.title = `마감 정산서 ${st.live.projectName}`;
  }, [st]);

  if (err) return <div style={{ padding: 40 }}>{err}</div>;
  if (!st) return <div style={{ padding: 40 }}>불러오는 중…</div>;

  const a = st.active;
  const s = a?.snapshot ?? st.live;
  const ymd = (v: string | null) => (v ? `${v.slice(0, 4)}. ${Number(v.slice(5, 7))}. ${Number(v.slice(8, 10))}.` : '–');
  const sg = (n: number | null) => (n == null ? '–' : `${n < 0 ? '−' : ''}${full(Math.abs(n))}`);
  const diff = (a: number, p: number | null) => (p == null || a === p ? '–' : `${a > p ? '+' : '−'}${full(Math.abs(a - p))}`);

  return (
    <div className="ct">
      <style>{CSS}</style>
      <div className="no-print bar">
        <span>{a ? `${a.version}차 마감 (${ymd(a.closedOn)}) 때 굳힌 숫자예요` : '아직 마감 전이에요 · 지금 기록 기준 숫자예요'}</span>
        <button onClick={() => window.print()}>인쇄 · PDF로 저장</button>
      </div>
      <div className="page">
        <h1>현 장 마 감 정 산 서</h1>
        <p className="lead">내부 보관용 · 원가 포함 · 금액은 원, VAT 포함</p>
        <table className="kv">
          <tbody>
            <tr>
              <th>현장</th>
              <td>{s.projectName}</td>
              <th>고객</th>
              <td>{s.customer ?? '–'}</td>
            </tr>
            <tr>
              <th>계약일</th>
              <td>{ymd(s.contractDate)}</td>
              <th>준공일</th>
              <td>{ymd(s.completedOn)}</td>
            </tr>
            <tr>
              <th>담당</th>
              <td>{s.manager ?? '–'}</td>
              <th>마감</th>
              <td>
                {a ? `${ymd(a.closedOn)} · ${a.closedBy ?? ''}${a.version > 1 ? ` (${a.version}차)` : ''}` : '마감 전'}
              </td>
            </tr>
          </tbody>
        </table>

        <h2>매출 · 수금</h2>
        <table className="lines">
          <tbody>
            <tr>
              <th>계약 견적{s.estimateNo ? ` (${s.estimateNo})` : ''}</th>
              <td className="r">{sg(s.revenue.estimate)}</td>
            </tr>
            <tr>
              <th>변경 · 추가 공사</th>
              <td className="r">{sg(s.revenue.changes)}</td>
            </tr>
            <tr>
              <th>최종 계약 금액</th>
              <td className="r b">{full(s.revenue.contract)}</td>
            </tr>
            <tr>
              <th>입금</th>
              <td className="r">{full(s.revenue.paid)}</td>
            </tr>
            <tr>
              <th>미수</th>
              <td className="r">{full(s.revenue.outstanding)}</td>
            </tr>
          </tbody>
        </table>

        <h2>원가 (예상 · 실제)</h2>
        <table className="lines">
          <thead>
            <tr>
              <th>항목</th>
              <th className="r">예상 원가</th>
              <th className="r">실제 원가</th>
              <th className="r">차이</th>
            </tr>
          </thead>
          <tbody>
            {s.lines.map((l) => (
              <tr key={l.key}>
                <td>{l.label}</td>
                <td className="r">{sg(l.planned)}</td>
                <td className="r">{full(l.actual)}</td>
                <td className="r">{diff(l.actual, l.planned)}</td>
              </tr>
            ))}
            <tr>
              <td className="b">합계</td>
              <td className="r b">{sg(s.cost.planned)}</td>
              <td className="r b">{full(s.cost.actual)}</td>
              <td className="r b">{diff(s.cost.actual, s.cost.planned)}</td>
            </tr>
          </tbody>
        </table>
        <p className="sub">견적 원가(VAT 별도)에 10%를 더해 비교. 발주 요청만 된 지출 {full(s.cost.requested)}원은 넣지 않음. 결제 안 한 지출 {full(s.cost.unpaid)}원 포함.</p>

        <h2>이익</h2>
        <table className="lines">
          <thead>
            <tr>
              <th></th>
              <th className="r">견적 때 예상</th>
              <th className="r">실제</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th>이익</th>
              <td className="r">{sg(s.profit.planned)}</td>
              <td className="r b">{sg(s.profit.actual)}</td>
            </tr>
            <tr>
              <th>이익률</th>
              <td className="r">{pct(s.profit.plannedMargin)}</td>
              <td className="r b">{pct(s.profit.actualMargin)}</td>
            </tr>
          </tbody>
        </table>

        {(s.warnings.length > 0 || a?.note) && (
          <>
            <h2>메모 · 확인한 것</h2>
            <ul className="punch">
              {a?.note && <li>{a.note}</li>}
              {s.warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          </>
        )}
        {a && st.drift.length > 0 && (
          <p className="sub">마감 뒤 바뀜: {st.drift.map((d) => `${d.label} ${full(d.from)} → ${full(d.to)}`).join(' · ')}</p>
        )}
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
