'use client';

import { use, useEffect, useState } from 'react';
import { toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { full, tel } from '@/components/interior';
import { orderText } from '@/components/order-plan';

interface Sheet {
  id: string;
  date: string;
  needBy: string | null;
  trade: string;
  item: string;
  status: string;
  memo: string | null;
  amount: number | null;
  lines: { ref: string; name: string; spec: string | null; unit: string; qty: number; cost: number | null }[];
  project: { name: string; address: string; manager: string | null };
  vendor: { name: string; contactName: string | null; phone: string | null } | null;
}

/**
 * 발주서 (업체에 보내는 용도). 견적으로 만든 발주의 줄 · 수량 · 현장 주소 · 필요한 날.
 * 단가는 금액을 볼 수 있을 때만, ?price=0 이면 빼고 인쇄한다. '문자 문구 복사'로 업체 문자에 붙여 넣는다.
 */
export default function OrderPrint({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [s, setS] = useState<Sheet | null>(null);
  const [company, setCompany] = useState<{ name: string; phone: string; address: string; bizNo?: string } | null>(null);
  const [err, setErr] = useState('');
  const [price, setPrice] = useState(true);

  useEffect(() => {
    setPrice(new URLSearchParams(window.location.search).get('price') !== '0');
    Promise.all([api<Sheet>(`expenses/${id}/sheet`), api<{ name: string; phone: string; address: string; bizNo?: string }>('company')])
      .then(([x, c]) => {
        setS(x);
        setCompany(c);
        document.title = `발주서 ${x.trade} ${x.project.name}`;
      })
      .catch((x: Error) => setErr(x.message));
  }, [id]);

  if (err) return <div style={{ padding: 40 }}>{err}</div>;
  if (!s || !company) return <div style={{ padding: 40 }}>불러오는 중…</div>;
  const dot = (v: string) => `${v.slice(0, 4)}. ${Number(v.slice(5, 7))}. ${Number(v.slice(8, 10))}.`;
  const hasPrice = s.lines.some((l) => (l.cost ?? 0) > 0);
  const showPrice = price && hasPrice;
  const supply = s.lines.reduce((a, l) => a + Math.round(l.qty * (l.cost ?? 0)), 0);
  const copy = async () => {
    await navigator.clipboard.writeText(orderText({ ...s, company: company.name }));
    toast('문자 문구를 복사했어요. 업체 문자에 붙여 넣으세요.');
  };

  return (
    <div className="ct">
      <style>{CSS}</style>
      <div className="no-print bar">
        <label style={{ display: 'flex', gap: 6, alignItems: 'center', whiteSpace: 'nowrap' }}>
          <input type="checkbox" checked={price} onChange={(e) => setPrice(e.target.checked)} disabled={!hasPrice} />
          단가 넣기
        </label>
        <button onClick={copy} className="ghost">
          문자 문구 복사
        </button>
        <button onClick={() => window.print()}>인쇄 · PDF로 저장</button>
      </div>
      <div className="page">
        <h1>발 주 서</h1>
        <p className="lead">
          {dot(s.date)} · {s.trade}
          {showPrice ? ' · 금액은 원' : ''}
        </p>
        <table className="kv">
          <tbody>
            <tr>
              <th>받는 곳</th>
              <td>
                {s.vendor ? (
                  <>
                    {s.vendor.name}
                    {s.vendor.contactName ? ` · ${s.vendor.contactName}` : ''}
                    {s.vendor.phone ? ` · ${tel(s.vendor.phone)}` : ''}
                  </>
                ) : (
                  '–'
                )}
              </td>
              <th>보낸 곳</th>
              <td>
                {company.name}
                {company.phone ? ` · ${company.phone}` : ''}
                {s.project.manager ? ` · 담당 ${s.project.manager}` : ''}
              </td>
            </tr>
            <tr>
              <th>현장</th>
              <td colSpan={3}>
                {s.project.name}
                {s.project.address ? ` · ${s.project.address}` : ''}
              </td>
            </tr>
            <tr>
              <th>필요한 날</th>
              <td className="b">{s.needBy ? dot(s.needBy) : '협의'}</td>
              <th>품목</th>
              <td>{s.item}</td>
            </tr>
          </tbody>
        </table>
        <h2>발주 내역</h2>
        <table className="lines">
          <thead>
            <tr>
              <th style={{ width: 28 }}>#</th>
              <th>품명</th>
              <th>규격</th>
              <th className="r">수량</th>
              <th>단위</th>
              {showPrice && <th className="r">단가</th>}
              {showPrice && <th className="r">금액</th>}
            </tr>
          </thead>
          <tbody>
            {s.lines.map((l, i) => (
              <tr key={l.ref}>
                <td>{i + 1}</td>
                <td>{l.name}</td>
                <td>{l.spec ?? ''}</td>
                <td className="r">{+l.qty.toFixed(2)}</td>
                <td>{l.unit}</td>
                {showPrice && <td className="r">{full(l.cost ?? 0)}</td>}
                {showPrice && <td className="r">{full(Math.round(l.qty * (l.cost ?? 0)))}</td>}
              </tr>
            ))}
            {showPrice && (
              <>
                <tr>
                  <td colSpan={6} className="b">
                    공급가
                  </td>
                  <td className="r">{full(supply)}</td>
                </tr>
                <tr>
                  <td colSpan={6} className="b">
                    합계 (VAT 포함)
                  </td>
                  <td className="r b">{full(s.amount ?? Math.round(supply * 1.1))}</td>
                </tr>
              </>
            )}
          </tbody>
        </table>
        {s.memo && (
          <>
            <h2>전달 사항</h2>
            <p style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{s.memo}</p>
          </>
        )}
        <p className="sub">
          수량 · 규격이 현장과 다르면 납품 전에 {company.name}
          {company.phone ? ` (${company.phone})` : ''}으로 알려 주세요. 납품 때 거래명세서를 함께 주세요.
        </p>
      </div>
    </div>
  );
}

const CSS = `
html[data-mood],html[data-mood] body{background:#eff3f8!important;color:#111!important}
.ct{font-size:13px;line-height:1.6;color:#111}
.ct .bar{position:sticky;top:0;display:flex;gap:16px;align-items:center;justify-content:center;padding:10px;background:#fff;color:#505966;font-size:13px;z-index:2}
.ct .bar button{background:#2f5d2a;color:#fff;border:0;border-radius:12px;min-height:40px;padding:0 16px;font-weight:600;cursor:pointer}
.ct .bar button.ghost{background:#eff3f8;color:#12161c}
.ct .page{background:#fff;width:210mm;min-height:297mm;margin:16px auto;padding:16mm 16mm;box-shadow:0 1px 3px rgba(16,24,40,.08)}
.ct h1{text-align:center;font-size:22px;letter-spacing:0;margin:0 0 6px}
.ct h2{font-size:13px;margin:16px 0 6px}
.ct .lead{margin:0 0 12px;text-align:center;color:#505966;font-size:12px}
.ct table.kv,.ct table.lines{width:100%;border-collapse:collapse}
.ct table.kv th,.ct table.kv td,.ct table.lines th,.ct table.lines td{border:0;border-bottom:1px solid #dcdfe4;padding:6px 8px;text-align:left;vertical-align:top;color:#111;background:#fff}
.ct table.kv th{width:80px;background:#f8faff;font-weight:600;white-space:nowrap}
.ct table.lines thead th{background:#f8faff;font-weight:600}
.ct table th{position:static!important;backdrop-filter:none!important}
.ct .r{text-align:right!important;font-variant-numeric:tabular-nums}
.ct .b{font-weight:600}
.ct .sub{font-size:12px;color:#505966;margin:8px 0 0}
@page{size:A4;margin:12mm}
@media print{
  html[data-mood],html[data-mood] body{background:#fff!important}
  .ct .no-print{display:none}
  .ct .page{width:auto;min-height:0;margin:0;padding:0;box-shadow:none}
}
`;
