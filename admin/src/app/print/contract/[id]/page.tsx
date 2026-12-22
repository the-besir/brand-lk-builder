'use client';

import { use, useEffect, useState } from 'react';
import { companyAccountLine, wonInKorean } from '@the-besir/shared';
import { api } from '@the-besir/web/client';
import { useCompany } from '@/components/company';
import { full, tel, type Billing, type Project } from '@/components/interior';

/**
 * 공사 계약서 인쇄 · PDF (손님과 한 부씩 서명). 현장 · 고객 · 계약 금액 · 공사 기간 · 수금 회차는 현장 정보에서,
 * 조항과 시공자 정보는 설정 > 회사 정보 · 견적 문구에서. 원가는 없다.
 */
export default function ContractPrint({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [p, setP] = useState<Project | null>(null);
  const [b, setB] = useState<Billing | null>(null);
  const [err, setErr] = useState('');
  const co = useCompany();

  useEffect(() => {
    Promise.all([api<Project>(`projects/${id}`), api<Billing>(`projects/${id}/billing`)])
      .then(([p, b]) => {
        setP(p);
        setB(b);
      })
      .catch((x: Error) => setErr(x.message));
  }, [id]);
  useEffect(() => {
    if (p) document.title = `공사 계약서 ${p.name}`;
  }, [p]);

  if (err) return <div style={{ padding: 40 }}>{err}</div>;
  if (!p || !b || !co) return <div style={{ padding: 40 }}>불러오는 중…</div>;

  const ymd = (v: string | null) => (v ? `${v.slice(0, 4)}년 ${Number(v.slice(5, 7))}월 ${Number(v.slice(8, 10))}일` : '        년     월     일');
  const terms = co.contractTerms
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const k = l.indexOf(':');
      return k > 0 && k <= 20 ? { title: l.slice(0, k).trim(), body: l.slice(k + 1).trim() } : { title: '', body: l };
    });
  const acc = companyAccountLine(co);
  const supply = Math.round(p.contractAmount / 1.1);
  const missing = [!p.contractAmount && '계약 금액', !p.startDate && '착공일', !p.endDate && '준공일', !b.milestones.length && '수금 일정'].filter(Boolean);

  return (
    <div className="ct">
      <style>{CSS}</style>
      <div className="no-print bar">
        <span>{missing.length ? `비어 있는 칸: ${missing.join(' · ')} (현장 정보 · 수금 탭에서 채우면 찍혀요)` : '두 부 인쇄해 한 부씩 나눠 가지세요'}</span>
        <button onClick={() => window.print()}>인쇄 · PDF로 저장</button>
      </div>
      <div className="page">
        <h1>인테리어 공사 계약서</h1>
        <p className="lead">
          발주자 <b>{p.lead?.name ?? '            '}</b>(이하 &lsquo;발주자&rsquo;)와 시공자 <b>{co.name}</b>(이하 &lsquo;시공자&rsquo;)는 아래 공사에 관하여 다음과 같이 계약한다.
        </p>

        <table className="kv">
          <tbody>
            <tr>
              <th>공사명</th>
              <td colSpan={3}>{p.name}</td>
            </tr>
            <tr>
              <th>공사 장소</th>
              <td colSpan={3}>
                {p.address || ' '}
                {p.areaPyeong ? ` (${p.areaPyeong}평)` : ''}
              </td>
            </tr>
            <tr>
              <th>공사 기간</th>
              <td colSpan={3}>
                착공 {ymd(p.startDate)} ~ 준공 {ymd(p.endDate)}
              </td>
            </tr>
            <tr>
              <th>계약 금액</th>
              <td colSpan={3}>
                {p.contractAmount ? (
                  <>
                    <b>
                      금 {wonInKorean(p.contractAmount)}원정 (₩{full(p.contractAmount)})
                    </b>{' '}
                    · 부가가치세 포함 (공급가 {full(supply)}원 · 부가세 {full(p.contractAmount - supply)}원)
                  </>
                ) : (
                  '금                              원정 (부가가치세 포함)'
                )}
              </td>
            </tr>
            {p.estimate && (
              <tr>
                <th>공사 내용</th>
                <td colSpan={3}>
                  계약 견적서 {p.estimate.no} (v{p.estimate.version}) 및 마감재 확인서에 따름
                </td>
              </tr>
            )}
          </tbody>
        </table>

        <h2>대금 지급 일정</h2>
        <table className="lines">
          <thead>
            <tr>
              <th>회차</th>
              <th className="r">금액 (VAT 포함)</th>
              <th>지급 기한</th>
              <th>비고</th>
            </tr>
          </thead>
          <tbody>
            {b.milestones.length ? (
              b.milestones.map((m) => (
                <tr key={m.id}>
                  <td>
                    {m.label}
                    {m.ratio ? ` (${m.ratio}%)` : ''}
                  </td>
                  <td className="r">{full(m.amount)}원</td>
                  <td>{m.dueDate ? ymd(m.dueDate) : ''}</td>
                  <td>{m.memo ?? ''}</td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={4} style={{ height: 60 }} />
              </tr>
            )}
          </tbody>
        </table>
        {acc && <div className="bank">입금 계좌: {acc}</div>}

        <h2>계약 조항</h2>
        <ol className="terms">
          {terms.map((t, k) => (
            <li key={k}>
              <b>
                제{k + 1}조{t.title ? ` (${t.title})` : ''}
              </b>{' '}
              {t.body}
            </li>
          ))}
        </ol>
        <p className="close">이 계약을 증명하기 위하여 계약서 2부를 작성하여 발주자와 시공자가 서명 · 날인하고 각 1부씩 보관한다.</p>
        <p className="date">{ymd(p.contractDate)}</p>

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
                  {p.lead?.name ?? ''} <span className="seal">(서명)</span>
                </td>
              </tr>
              <tr>
                <th>연락처</th>
                <td>{p.lead?.phone ? tel(p.lead.phone) : ''}</td>
              </tr>
              <tr>
                <th>주소</th>
                <td>{p.address}</td>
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
                <th>상호</th>
                <td>{co.name}</td>
              </tr>
              <tr>
                <th>대표자</th>
                <td>
                  {co.ceo} <span className="seal">(인)</span>
                </td>
              </tr>
              <tr>
                <th>사업자번호</th>
                <td>{co.bizNo}</td>
              </tr>
              <tr>
                <th>주소</th>
                <td>{co.address}</td>
              </tr>
              <tr>
                <th>연락처</th>
                <td>{co.phone}</td>
              </tr>
            </tbody>
          </table>
        </div>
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
.ct h1{text-align:center;font-size:22px;letter-spacing:6px;margin:0 0 16px}
.ct h2{font-size:13px;margin:16px 0 6px;border-left:3px solid #2f5d2a;padding-left:6px}
.ct .lead{margin:0 0 12px}
.ct table.kv{width:100%;border-collapse:collapse}
.ct table.kv th,.ct table.kv td{border:1px solid #cfcfd4;padding:5px 8px;text-align:left;vertical-align:top;color:#111;background:#fff}
.ct table.kv th{width:84px;background:#f3f3f5;font-weight:600;white-space:nowrap}
.ct table.lines{width:100%;border-collapse:collapse}
.ct table.lines th,.ct table.lines td{border:1px solid #cfcfd4;padding:4px 8px;text-align:left;color:#111;background:#fff}
.ct table.lines thead th{background:#f3f3f5;font-weight:600}
.ct .r{text-align:right!important}
.ct .bank{margin-top:6px;color:#111}
.ct table th{position:static!important;backdrop-filter:none!important}
.ct .terms{margin:0;padding-left:0;list-style:none}
.ct .terms li{margin:0 0 6px;break-inside:avoid}
.ct .close{margin:16px 0 4px}
.ct .date{text-align:center;font-size:14px;margin:12px 0 16px}
.ct .parties{display:flex;gap:14px;break-inside:avoid}
.ct .parties .party{flex:1}
.ct .party .ph{text-align:center;width:auto}
.ct .seal{color:#888;margin-left:10px}
@page{size:A4;margin:12mm}
@media print{
  html,body{background:#fff!important}
  .ct .no-print{display:none}
  .ct .page{width:auto;min-height:0;margin:0;padding:0;box-shadow:none}
}
`;
