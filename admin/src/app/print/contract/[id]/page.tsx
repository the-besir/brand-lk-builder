'use client';

import { use, useEffect, useState } from 'react';
import { api } from '@the-besir/web/client';
import type { ContractState } from '@/components/contract';
import { full, tel, type Project } from '@/components/interior';

/**
 * 공사 계약서 인쇄 · PDF. 서버가 만든 계약서 내용(projects/:id/contract)으로 찍는다:
 * 서명 요청 · 서명된 건이 있으면 그때 굳힌 내용(서명 이미지 · 기록 포함), 없으면 지금 현장 · 설정 내용. 원가는 없다.
 */
export default function ContractPrint({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [p, setP] = useState<Project | null>(null);
  const [st, setSt] = useState<ContractState | null>(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    Promise.all([api<Project>(`projects/${id}`), api<ContractState>(`projects/${id}/contract`)])
      .then(([p, c]) => {
        setP(p);
        setSt(c);
      })
      .catch((x: Error) => setErr(x.message));
  }, [id]);
  useEffect(() => {
    if (p) document.title = `공사 계약서 ${p.name}`;
  }, [p]);

  if (err) return <div style={{ padding: 40 }}>{err}</div>;
  if (!p || !st) return <div style={{ padding: 40 }}>불러오는 중…</div>;

  // 서명 요청 · 서명된 건이 있으면 그때 굳힌 내용, 없으면 지금 내용
  const c = st.current;
  const s = c?.snapshot ?? st.live;
  const signed = c?.status === 'SIGNED' ? c : null;
  const ymd = (v: string | null) => (v ? `${v.slice(0, 4)}년 ${Number(v.slice(5, 7))}월 ${Number(v.slice(8, 10))}일` : '        년     월     일');
  const kst = (v: string) => new Date(v).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' });

  return (
    <div className="ct">
      <style>{CSS}</style>
      <div className="no-print bar">
        <span>
          {signed
            ? `온라인 서명 완료 (${kst(signed.signedAt!)}) · 서명한 내용 그대로예요`
            : c
              ? '서명 요청한 내용이에요 · 손님 서명 전'
              : st.missing.length
                ? `비어 있는 칸: ${st.missing.join(' · ')} (현장 정보 · 수금 탭에서 채우면 찍혀요)`
                : '두 부 인쇄해 한 부씩 나눠 가지세요'}
        </span>
        <button onClick={() => window.print()}>인쇄 · PDF로 저장</button>
      </div>
      <div className="page">
        <h1>인테리어 공사 계약서</h1>
        <p className="lead">
          발주자 <b>{s.customer || '            '}</b>(이하 &lsquo;발주자&rsquo;)와 시공자 <b>{s.company.name}</b>(이하 &lsquo;시공자&rsquo;)는 아래 공사에 관하여 다음과 같이 계약한다.
        </p>

        <table className="kv">
          <tbody>
            <tr>
              <th>공사명</th>
              <td>{s.projectName}</td>
            </tr>
            <tr>
              <th>공사 장소</th>
              <td>
                {s.address || ' '}
                {s.areaPyeong ? ` (${s.areaPyeong}평)` : ''}
              </td>
            </tr>
            <tr>
              <th>공사 기간</th>
              <td>
                착공 {ymd(s.startDate)} ~ 준공 {ymd(s.endDate)}
              </td>
            </tr>
            <tr>
              <th>계약 금액</th>
              <td>
                {s.amount ? (
                  <>
                    <b>
                      금 {s.amountKo}원정 (₩{full(s.amount)})
                    </b>{' '}
                    · 부가가치세 포함 (공급가 {full(s.supply)}원 · 부가세 {full(s.vat)}원)
                  </>
                ) : (
                  '금                              원정 (부가가치세 포함)'
                )}
              </td>
            </tr>
            {s.estimate && (
              <tr>
                <th>공사 내용</th>
                <td>계약 견적서 {s.estimate} 및 마감재 확인서에 따름</td>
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
            {s.milestones.length ? (
              s.milestones.map((m, k) => (
                <tr key={k}>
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
        {s.account && <div className="bank">입금 계좌: {s.account}</div>}

        <h2>계약 조항</h2>
        <ol className="terms">
          {s.terms.map((t, k) => (
            <li key={k}>
              <b>
                제{k + 1}조{t.title ? ` (${t.title})` : ''}
              </b>{' '}
              {t.body}
            </li>
          ))}
        </ol>
        <p className="close">
          {signed
            ? '이 계약은 발주자가 고객 페이지에서 내용을 확인하고 전자 서명하여 성립하였으며, 서명 기록과 함께 보관한다.'
            : '이 계약을 증명하기 위하여 계약서 2부를 작성하여 발주자와 시공자가 서명 · 날인하고 각 1부씩 보관한다.'}
        </p>
        <p className="date">{ymd(signed ? signed.signedAt!.slice(0, 10) : s.contractDate)}</p>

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
                  {signed ? signed.signerName : s.customer}
                  {signed?.signImage ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={signed.signImage} alt="서명" className="sigimg" />
                  ) : (
                    <span className="seal">(서명)</span>
                  )}
                </td>
              </tr>
              <tr>
                <th>연락처</th>
                <td>{p.lead?.phone ? tel(p.lead.phone) : ''}</td>
              </tr>
              <tr>
                <th>주소</th>
                <td>{s.address}</td>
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
                <td>{s.company.name}</td>
              </tr>
              <tr>
                <th>대표자</th>
                <td>
                  {s.company.ceo} <span className="seal">(인)</span>
                </td>
              </tr>
              <tr>
                <th>사업자번호</th>
                <td>{s.company.bizNo}</td>
              </tr>
              <tr>
                <th>주소</th>
                <td>{s.company.address}</td>
              </tr>
              <tr>
                <th>연락처</th>
                <td>{s.company.phone}</td>
              </tr>
            </tbody>
          </table>
        </div>
        {signed && (
          <div className="esign">
            전자 서명 기록 · 서명 {kst(signed.signedAt!)} · 서명자 {signed.signerName} · 접속 {signed.signIp ?? '–'} · 요청 {kst(signed.requestedAt)} · 문서 지문(SHA-256) {signed.hash}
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
.ct h1{text-align:center;font-size:22px;letter-spacing:0;margin:0 0 16px}
.ct h2{font-size:13px;margin:16px 0 6px}
.ct .lead{margin:0 0 12px}
.ct table.kv{width:100%;border-collapse:collapse}
.ct table.kv th,.ct table.kv td{border:0;border-bottom:1px solid #dcdfe4;padding:6px 8px;text-align:left;vertical-align:top;color:#111;background:#fff}
.ct table.kv th{width:84px;background:#f8faff;font-weight:600;white-space:nowrap}
.ct table.lines{width:100%;border-collapse:collapse}
.ct table.lines th,.ct table.lines td{border:0;border-bottom:1px solid #dcdfe4;padding:6px 8px;text-align:left;color:#111;background:#fff}
.ct table.lines thead th{background:#f8faff;font-weight:600}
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
