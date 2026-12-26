'use client';

import { use, useEffect, useState } from 'react';
import { api } from '@the-besir/web/client';
import type { CompletionState } from '@/components/completion';
import { full, tel, type Project } from '@/components/interior';

/**
 * 준공 확인서 + 하자 보증서 인쇄 · PDF (두 장). 확인 요청 · 서명 · 기록된 건이 있으면 그때 굳힌 내용, 없으면 지금 내용(준공일 오늘).
 * 손님이 서명했으면 서명 이미지와 전자 서명 기록을 찍는다.
 */
export default function CompletionPrint({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [p, setP] = useState<Project | null>(null);
  const [st, setSt] = useState<CompletionState | null>(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    Promise.all([api<Project>(`projects/${id}`), api<CompletionState>(`projects/${id}/completion`)])
      .then(([p, c]) => {
        setP(p);
        setSt(c);
      })
      .catch((x: Error) => setErr(x.message));
  }, [id]);
  useEffect(() => {
    if (p) document.title = `준공 확인서 · 하자 보증서 ${p.name}`;
  }, [p]);

  if (err) return <div style={{ padding: 40 }}>{err}</div>;
  if (!p || !st) return <div style={{ padding: 40 }}>불러오는 중…</div>;

  const c = st.current;
  const s = c?.snapshot ?? st.live;
  const signed = c?.status === 'SIGNED' ? c : null;
  const recorded = c?.status === 'RECORDED' ? c : null;
  const ymd = (v: string | null) => (v ? `${v.slice(0, 4)}년 ${Number(v.slice(5, 7))}월 ${Number(v.slice(8, 10))}일` : '        년     월     일');
  const kst = (v: string) => new Date(v).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' });

  const customerBox = (
    <table className="kv party">
      <tbody>
        <tr>
          <th colSpan={2} className="ph">
            발주자 (확인)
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
      </tbody>
    </table>
  );
  const companyBox = (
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
            {s.company.name} {s.company.ceo} <span className="seal">(인)</span>
          </td>
        </tr>
        <tr>
          <th>연락처</th>
          <td>{s.company.phone}</td>
        </tr>
      </tbody>
    </table>
  );

  return (
    <div className="ct">
      <style>{CSS}</style>
      <div className="no-print bar">
        <span>
          {signed
            ? `고객 페이지 서명으로 확인됨 (${kst(signed.signedAt!)})`
            : recorded
              ? `담당자 기록으로 확인됨 · ${recorded.recordNote ?? ''}`
              : c
                ? '손님 확인을 기다리는 내용이에요'
                : '아직 확인 요청 전이에요 · 준공일은 오늘로 찍혀요'}
        </span>
        <button onClick={() => window.print()}>인쇄 · PDF로 저장</button>
      </div>

      <div className="page">
        <h1>준 공 확 인 서</h1>
        <p className="lead">
          아래 공사가 계약 내용대로 완료되었음을 확인합니다. 아래 &lsquo;남은 손볼 곳&rsquo;은 시공자가 책임지고 마무리합니다.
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
                {s.address}
                {s.areaPyeong ? ` (${s.areaPyeong}평)` : ''}
              </td>
            </tr>
            <tr>
              <th>공사 기간</th>
              <td>
                착공 {ymd(s.startDate)} ~ 준공 <b>{ymd(s.completedOn)}</b>
              </td>
            </tr>
            <tr>
              <th>계약 금액</th>
              <td>
                {full(s.contractAmount)}원 (부가가치세 포함{s.changes ? `, 변경 · 추가 공사 ${s.changes}건 포함` : ''})
              </td>
            </tr>
            <tr>
              <th>정산</th>
              <td>
                입금 {full(s.paid)}원 · 남은 금액 <b>{full(s.outstanding)}원</b>
                {s.unpaid.map((u, k) => (
                  <div key={k} className="sub">
                    {u.label} {full(u.amount)}원{u.dueDate ? ` (${ymd(u.dueDate)}까지)` : ''}
                  </div>
                ))}
                {s.outstanding > 0 && s.account && <div className="sub">입금 계좌: {s.account}</div>}
              </td>
            </tr>
          </tbody>
        </table>
        <h2>남은 손볼 곳</h2>
        {s.punch.length ? (
          <ol className="punch">
            {s.punch.map((x, k) => (
              <li key={k}>{x}</li>
            ))}
          </ol>
        ) : (
          <p className="none">없음</p>
        )}
        <p className="date">{ymd(signed ? signed.signedAt!.slice(0, 10) : s.completedOn)}</p>
        <div className="parties">
          {customerBox}
          {companyBox}
        </div>
        {signed && (
          <div className="esign">
            전자 서명 기록 · 서명 {kst(signed.signedAt!)} · 서명자 {signed.signerName} · 접속 {signed.signIp ?? '–'} · 요청 {kst(signed.requestedAt)} · 문서 지문(SHA-256) {signed.hash}
          </div>
        )}
        {recorded && (
          <div className="esign">
            확인 기록 · {kst(recorded.signedAt ?? recorded.requestedAt)} · 기록 {recorded.recordedByName ?? ''} · {recorded.recordNote}
          </div>
        )}
      </div>

      <div className="page">
        <h1>하 자 보 증 서</h1>
        <p className="lead">
          시공자 <b>{s.company.name}</b>는 아래 공사에서 시공상 잘못으로 생긴 하자를 보증 기간 안에 무상으로 보수합니다.
        </p>
        <table className="kv">
          <tbody>
            <tr>
              <th>공사명</th>
              <td>{s.projectName}</td>
            </tr>
            <tr>
              <th>공사 장소</th>
              <td>{s.address}</td>
            </tr>
            <tr>
              <th>준공일</th>
              <td>{ymd(s.completedOn)} (보증 시작일)</td>
            </tr>
          </tbody>
        </table>
        <h2>보증 기간</h2>
        <table className="lines">
          <thead>
            <tr>
              <th>공종</th>
              <th style={{ width: 70 }}>기간</th>
              <th style={{ width: 150 }}>보증 끝</th>
            </tr>
          </thead>
          <tbody>
            {s.warranty.map((w) => (
              <tr key={w.years}>
                <td>{w.trades.join(' · ')}</td>
                <td>{w.years}년</td>
                <td>{ymd(w.until)}까지</td>
              </tr>
            ))}
          </tbody>
        </table>
        <h2>보증 안내</h2>
        <ol className="punch">
          <li>보증 기간은 준공일부터 셉니다 ({s.warrantyNote}).</li>
          <li>사용 부주의, 천재지변, 발주자가 따로 맡긴 공사 · 제품, 소모품(전구 · 실리콘 변색 등)은 보증에서 빠집니다.</li>
          <li>하자가 보이면 사진과 함께 고객 페이지 &lsquo;A/S 접수&rsquo; 또는 {s.company.phone || '시공자 연락처'}로 알려 주세요. 확인 뒤 방문 일정을 잡아 드립니다.</li>
          <li>제품 자체의 고장은 제조사 보증을 따르며, 접수를 도와 드립니다.</li>
        </ol>
        <p className="date">{ymd(s.completedOn)}</p>
        <div className="parties">{companyBox}</div>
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
.ct table th{position:static!important;backdrop-filter:none!important}
.ct .sub{font-size:12px;color:#505966;white-space:normal;overflow-wrap:anywhere}
.ct .punch{margin:0;padding-left:18px}
.ct .punch li{margin:0 0 4px}
.ct .none{margin:0;color:#505966}
.ct .date{text-align:center;font-size:14px;margin:24px 0 16px}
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
  .ct .page{width:auto;min-height:0;margin:0;padding:0;box-shadow:none;break-after:page}
  .ct .page:last-child{break-after:auto}
}
`;
