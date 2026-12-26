'use client';

import { use, useEffect, useState } from 'react';
import { api } from '@the-besir/web/client';
import { signed, type ChangeList } from '@/components/change-orders';
import { useCompany } from '@/components/company';
import { full, type Project } from '@/components/interior';

/**
 * 변경 · 추가 공사 합의서 인쇄 · PDF. 원가는 찍지 않는다.
 * 손님이 고객 페이지에서 서명했으면 서명 이미지와 전자 서명 기록을, 담당자가 기록했으면 그 기록을 함께 찍는다.
 */
export default function ChangePrint({ params }: { params: Promise<{ id: string; cid: string }> }) {
  const { id, cid } = use(params);
  const co = useCompany();
  const [p, setP] = useState<Project | null>(null);
  const [l, setL] = useState<ChangeList | null>(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    Promise.all([api<Project>(`projects/${id}`), api<ChangeList>(`projects/${id}/changes`)])
      .then(([p, l]) => {
        setP(p);
        setL(l);
      })
      .catch((x: Error) => setErr(x.message));
  }, [id]);
  const o = l?.orders.find((x) => x.id === cid);
  useEffect(() => {
    if (p && o) document.title = `변경 공사 합의서 ${o.seq} ${p.name}`;
  }, [p, o]);

  if (err) return <div style={{ padding: 40 }}>{err}</div>;
  if (!p || !l || !co) return <div style={{ padding: 40 }}>불러오는 중…</div>;
  if (!o) return <div style={{ padding: 40 }}>변경 공사를 찾지 못했어요.</div>;

  const kst = (v: string) => new Date(v).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' });
  const ymd = (v: string | null) => (v ? `${v.slice(0, 4)}년 ${Number(v.slice(5, 7))}월 ${Number(v.slice(8, 10))}일` : '        년     월     일');
  const done = o.status === 'APPROVED';
  const byCustomer = o.approvedVia === 'CUSTOMER';
  // 합의 전이면 지금 계약 금액 기준으로 보여 준다
  const prev = o.prevAmount ?? l.contractAmount;
  const next = o.nextAmount ?? l.contractAmount + o.total;
  const day = done && o.approvedAt ? new Date(Date.parse(o.approvedAt) + 9 * 3600_000).toISOString().slice(0, 10) : null;

  return (
    <div className="ct">
      <style>{CSS}</style>
      <div className="no-print bar">
        <span>
          {done
            ? byCustomer
              ? `고객 페이지 서명으로 합의됨 (${kst(o.approvedAt!)})`
              : `담당자 기록으로 합의됨 · ${o.approveNote ?? ''}`
            : o.status === 'REQUESTED'
              ? '손님 동의를 기다리는 내용이에요'
              : o.status === 'CANCELED'
                ? '취소된 변경 공사예요'
                : '작성 중이에요 · 인쇄해 서명받을 수 있어요'}
        </span>
        <button onClick={() => window.print()}>인쇄 · PDF로 저장</button>
      </div>
      <div className="page">
        <h1>변경 · 추가 공사 합의서</h1>
        <p className="lead">
          발주자 <b>{p.lead?.name || '            '}</b>와 시공자 <b>{co.name}</b>는 아래 공사의 계약 내용을 다음과 같이 변경하기로 합의한다. 이 합의서에 적지 않은 사항은 원 계약서에 따른다.
        </p>
        <table className="kv">
          <tbody>
            <tr>
              <th>공사명</th>
              <td>{p.name}</td>
            </tr>
            <tr>
              <th>공사 장소</th>
              <td>{p.address}</td>
            </tr>
            <tr>
              <th>변경 번호</th>
              <td>
                변경 {o.seq} · {o.title}
              </td>
            </tr>
            {o.reason && (
              <tr>
                <th>변경 사유</th>
                <td>{o.reason}</td>
              </tr>
            )}
          </tbody>
        </table>

        <h2>변경 내용</h2>
        <table className="lines">
          <thead>
            <tr>
              <th>항목</th>
              <th>규격</th>
              <th className="r">수량</th>
              <th className="r">단가</th>
              <th className="r">금액</th>
            </tr>
          </thead>
          <tbody>
            {o.items.map((it, k) => (
              <tr key={k}>
                <td>{it.name}</td>
                <td>{it.spec ?? ''}</td>
                <td className="r">
                  {it.qty} {it.unit}
                </td>
                <td className="r">{signed(it.price)}</td>
                <td className="r">{signed(Math.round(it.qty * it.price))}</td>
              </tr>
            ))}
            <tr>
              <td colSpan={4} className="r">
                공급가
              </td>
              <td className="r">{signed(o.supply)}</td>
            </tr>
            <tr>
              <td colSpan={4} className="r">
                부가가치세
              </td>
              <td className="r">{signed(o.vat)}</td>
            </tr>
            <tr className="sum">
              <td colSpan={4} className="r">
                변경 금액 (VAT 포함)
              </td>
              <td className="r">{signed(o.total)}원</td>
            </tr>
          </tbody>
        </table>

        <h2>계약 금액 변경</h2>
        <table className="kv">
          <tbody>
            <tr>
              <th>변경 전</th>
              <td>{full(prev)}원</td>
            </tr>
            <tr>
              <th>변경 금액</th>
              <td>{signed(o.total)}원</td>
            </tr>
            <tr>
              <th>변경 후</th>
              <td>
                <b>{full(next)}원</b> (부가가치세 포함)
              </td>
            </tr>
            <tr>
              <th>지급</th>
              <td>
                {o.total < 0
                  ? '남은 지급 회차에서 감액한다'
                  : o.applied?.length
                    ? o.applied.map((a) => (a.from === null ? `${a.label} ${full(a.to)}원` : `${a.label} ${full(a.from)}원 → ${full(a.to)}원`)).join(' · ')
                    : o.payMode === 'LAST'
                      ? '마지막 지급 회차에 더하여 지급한다'
                      : '추가 공사 대금으로 따로 지급한다'}
              </td>
            </tr>
          </tbody>
        </table>

        <p className="date">{ymd(day)}</p>
        <div className="parties">
          <table className="kv party">
            <tbody>
              <tr>
                <th colSpan={2} className="ph">
                  발주자
                </th>
              </tr>
              <tr>
                <th>성명</th>
                <td>
                  {byCustomer ? o.signerName : (p.lead?.name ?? '')}
                  {byCustomer && o.signImage ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={o.signImage} alt="서명" className="sigimg" />
                  ) : (
                    <span className="seal">(서명)</span>
                  )}
                </td>
              </tr>
            </tbody>
          </table>
          <table className="kv party">
            <tbody>
              <tr>
                <th colSpan={2} className="ph">
                  시공자
                </th>
              </tr>
              <tr>
                <th>상호 · 대표</th>
                <td>
                  {co.name} {co.ceo} <span className="seal">(인)</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        {done && byCustomer && (
          <div className="esign">
            전자 서명 기록 · 서명 {kst(o.approvedAt!)} · 서명자 {o.signerName} · 접속 {o.signIp ?? '–'} · 요청 {o.requestedAt ? kst(o.requestedAt) : '–'} · 문서 지문(SHA-256) {o.hash}
          </div>
        )}
        {done && !byCustomer && (
          <div className="esign">
            동의 기록 · {kst(o.approvedAt!)} · 기록 {o.approvedByName ?? ''} · {o.approveNote}
          </div>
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
.ct h1{text-align:center;font-size:21px;letter-spacing:0;margin:0 0 16px}
.ct h2{font-size:13px;margin:16px 0 6px}
.ct .lead{margin:0 0 12px}
.ct table.kv{width:100%;border-collapse:collapse}
.ct table.kv th,.ct table.kv td{border:0;border-bottom:1px solid #dcdfe4;padding:6px 8px;text-align:left;vertical-align:top;color:#111;background:#fff}
.ct table.kv th{width:84px;background:#f8faff;font-weight:600;white-space:nowrap}
.ct table.lines{width:100%;border-collapse:collapse}
.ct table.lines th,.ct table.lines td{border:0;border-bottom:1px solid #dcdfe4;padding:6px 8px;text-align:left;color:#111;background:#fff}
.ct table.lines thead th{background:#f8faff;font-weight:600}
.ct table.lines tr.sum td{font-weight:600;background:#f8faff}
.ct .r{text-align:right!important}
.ct table th{position:static!important;backdrop-filter:none!important}
.ct .date{text-align:center;font-size:14px;margin:22px 0 16px}
.ct .parties{display:flex;gap:14px;break-inside:avoid}
.ct .parties .party{flex:1}
.ct .party .ph{text-align:center;width:auto}
.ct .seal{color:#6b7482;margin-left:10px}
.ct .sigimg{height:44px;width:auto;vertical-align:middle;margin-left:10px}
.ct .esign{margin-top:14px;font-size:12px;color:#505966;word-break:break-all;border-top:1px dashed #dcdfe4;padding-top:6px}
@page{size:A4;margin:12mm}
@media print{
  html[data-mood],html[data-mood] body{background:#fff!important}
  .ct .no-print{display:none}
  .ct .page{width:auto;min-height:0;margin:0;padding:0;box-shadow:none}
}
`;
