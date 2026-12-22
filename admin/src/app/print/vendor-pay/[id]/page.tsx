'use client';

import { use, useEffect, useState } from 'react';
import { api } from '@the-besir/web/client';
import { full } from '@/components/interior';

interface MonthDetail {
  month: string;
  vendors: {
    vendorId: string | null;
    name: string;
    trade: string | null;
    count: number;
    total: number;
    items: { id: string; date: string; paidAt: string; trade: string; item: string; amount: number; method: string | null; project: string }[];
  }[];
}

/**
 * 협력업체 월 지급 명세서 (업체에 보내 맞춰 보는 용도). ?month=YYYY-MM, 그 달에 지급 완료한 것만.
 * 원가 메뉴 정보라 콘솔(원가 권한)에서만 열린다.
 */
export default function VendorPayPrint({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [d, setD] = useState<MonthDetail | null>(null);
  const [company, setCompany] = useState<{ name: string; phone: string; address: string; bizNo?: string } | null>(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    const month = new URLSearchParams(window.location.search).get('month') ?? new Date().toISOString().slice(0, 7);
    Promise.all([api<MonthDetail>(`payables/month?month=${month}`), api<{ name: string; phone: string; address: string; bizNo?: string }>('company')])
      .then(([m, c]) => {
        setD(m);
        setCompany(c);
      })
      .catch((x: Error) => setErr(x.message));
  }, []);

  const v = d?.vendors.find((x) => (x.vendorId ?? 'none') === id);
  useEffect(() => {
    if (v && d) document.title = `지급 명세서 ${v.name} ${d.month}`;
  }, [v, d]);

  if (err) return <div style={{ padding: 40 }}>{err}</div>;
  if (!d || !company) return <div style={{ padding: 40 }}>불러오는 중…</div>;
  if (!v) return <div style={{ padding: 40 }}>이 달에 이 업체에 지급한 것이 없어요.</div>;
  const [y, m] = d.month.split('-');
  const dot = (s: string) => `${Number(s.slice(5, 7))}.${Number(s.slice(8, 10))}`;

  return (
    <div className="ct">
      <style>{CSS}</style>
      <div className="no-print bar">
        <span>업체에 보내 맞춰 보는 명세서예요 (지급 완료 기준)</span>
        <button onClick={() => window.print()}>인쇄 · PDF로 저장</button>
      </div>
      <div className="page">
        <h1>지 급 명 세 서</h1>
        <p className="lead">
          {y}년 {Number(m)}월 · 금액은 원, VAT 포함
        </p>
        <table className="kv">
          <tbody>
            <tr>
              <th>받는 곳</th>
              <td>
                {v.name}
                {v.trade ? ` (${v.trade})` : ''}
              </td>
              <th>보낸 곳</th>
              <td>
                {company.name}
                {company.phone ? ` · ${company.phone}` : ''}
              </td>
            </tr>
            <tr>
              <th>건수</th>
              <td>{v.count}건</td>
              <th>지급 합계</th>
              <td className="b">{full(v.total)}원</td>
            </tr>
          </tbody>
        </table>
        <h2>지급 내역</h2>
        <table className="lines">
          <thead>
            <tr>
              <th>지급일</th>
              <th>현장</th>
              <th>공종 · 품목</th>
              <th>발주 · 지출일</th>
              <th>방법</th>
              <th className="r">금액</th>
            </tr>
          </thead>
          <tbody>
            {v.items.map((i) => (
              <tr key={i.id}>
                <td>{dot(i.paidAt)}</td>
                <td>{i.project}</td>
                <td>
                  {i.trade} · {i.item}
                </td>
                <td>{dot(i.date)}</td>
                <td>{i.method ?? '–'}</td>
                <td className="r">{full(i.amount)}</td>
              </tr>
            ))}
            <tr>
              <td colSpan={5} className="b">
                합계
              </td>
              <td className="r b">{full(v.total)}</td>
            </tr>
          </tbody>
        </table>
        <p className="sub">내역이 다르면 {company.name}{company.phone ? ` (${company.phone})` : ''}으로 알려 주세요.</p>
      </div>
    </div>
  );
}

const CSS = `
html,body{background:#e9e9ec!important;color:#111!important}
.ct{font-size:12.5px;line-height:1.6;color:#111}
.ct .bar{position:sticky;top:0;display:flex;gap:16px;align-items:center;justify-content:center;padding:10px;background:#111;color:#fff;font-size:13px;z-index:2}
.ct .bar button{background:#2f5d2a;color:#fff;border:0;border-radius:8px;padding:8px 14px;font-weight:700;cursor:pointer}
.ct .page{background:#fff;width:210mm;min-height:297mm;margin:16px auto;padding:16mm 16mm;box-shadow:0 2px 12px rgba(0,0,0,.12)}
.ct h1{text-align:center;font-size:22px;letter-spacing:4px;margin:0 0 6px}
.ct h2{font-size:13px;margin:16px 0 6px;border-left:3px solid #2f5d2a;padding-left:6px}
.ct .lead{margin:0 0 12px;text-align:center;color:#555;font-size:11px}
.ct table.kv,.ct table.lines{width:100%;border-collapse:collapse}
.ct table.kv th,.ct table.kv td,.ct table.lines th,.ct table.lines td{border:1px solid #cfcfd4;padding:5px 8px;text-align:left;vertical-align:top;color:#111;background:#fff}
.ct table.kv th{width:80px;background:#f3f3f5;font-weight:600;white-space:nowrap}
.ct table.lines thead th{background:#f3f3f5;font-weight:600}
.ct table th{position:static!important;backdrop-filter:none!important}
.ct .r{text-align:right!important;font-variant-numeric:tabular-nums}
.ct .b{font-weight:700}
.ct .sub{font-size:11px;color:#555;margin:8px 0 0}
@page{size:A4;margin:12mm}
@media print{
  html,body{background:#fff!important}
  .ct .no-print{display:none}
  .ct .page{width:auto;min-height:0;margin:0;padding:0;box-shadow:none}
}
`;
