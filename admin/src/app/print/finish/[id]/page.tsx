'use client';

import { use, useEffect, useState } from 'react';
import { ESTIMATE_SPACES, FINISH_STATUS } from '@the-besir/shared';
import { api } from '@the-besir/web/client';
import type { Finish, Project } from '@/components/interior';

/**
 * 마감재 확인서 인쇄 · PDF 저장 (손님 서명용). 금액 · 원가는 찍지 않는다.
 * 확정한 것만 찍는 게 기본이고, 후보까지 찍어 손님과 고를 때 써도 된다.
 */
const COMPANY = { name: '(주)엘케이빌더', sub: '인테리어 · 리모델링' };

export default function FinishPrint({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [p, setP] = useState<Project | null>(null);
  const [rows, setRows] = useState<Finish[] | null>(null);
  const [all, setAll] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    Promise.all([api<Project>(`projects/${id}`), api<Finish[]>(`projects/${id}/finishes`)])
      .then(([p, f]) => {
        setP(p);
        setRows(f);
        // 확정한 게 하나도 없으면 후보까지 보여 준다
        if (!f.some((x) => x.status !== 'CANDIDATE')) setAll(true);
      })
      .catch((x: Error) => setErr(x.message));
  }, [id]);
  useEffect(() => {
    if (p) document.title = `마감재 확인서 ${p.name}`;
  }, [p]);

  if (err) return <div style={{ padding: 40 }}>{err}</div>;
  if (!p || !rows) return <div style={{ padding: 40 }}>불러오는 중…</div>;

  const list = rows.filter((r) => all || r.status !== 'CANDIDATE');
  const spaces: string[] = [];
  for (const s of [...ESTIMATE_SPACES, ...list.map((r) => r.space)]) if (list.some((r) => r.space === s) && !spaces.includes(s)) spaces.push(s);
  const now = new Date();
  const ymd = `${now.getFullYear()}년 ${now.getMonth() + 1}월 ${now.getDate()}일`;

  return (
    <div className="fp">
      <style>{CSS}</style>
      <div className="no-print bar">
        <label>
          <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> 후보까지 찍기
        </label>
        <button onClick={() => window.print()}>인쇄 · PDF로 저장</button>
      </div>
      <div className="page">
        <h1>마감재 확인서</h1>
        <div className="fp-head">
          <table className="kv">
            <tbody>
              <tr>
                <th>현장</th>
                <td>{p.name}</td>
              </tr>
              <tr>
                <th>주소</th>
                <td>
                  {p.address}
                  {p.areaPyeong ? ` (${p.areaPyeong}평)` : ''}
                </td>
              </tr>
              <tr>
                <th>고객</th>
                <td>{p.lead ? `${p.lead.name} 님` : ''}</td>
              </tr>
              <tr>
                <th>작성일</th>
                <td>{ymd}</td>
              </tr>
            </tbody>
          </table>
          <div className="fp-co">
            <div className="fp-co-name">{COMPANY.name}</div>
            <div>{COMPANY.sub}</div>
            {p.manager && <div>담당 {p.manager.name}</div>}
          </div>
        </div>

        {spaces.length === 0 && <p>확정한 마감재가 없어요.</p>}
        {spaces.map((sp) => (
          <div key={sp} className="sp">
            <h2>{sp}</h2>
            <table className="lines">
              <thead>
                <tr>
                  <th style={{ width: 92 }}>사진</th>
                  <th style={{ width: '13%' }}>분류</th>
                  <th>품명 · 모델 · 색상</th>
                  <th style={{ width: '11%' }}>수량</th>
                  <th style={{ width: '22%' }}>비고</th>
                  {all && <th style={{ width: '9%' }}>상태</th>}
                </tr>
              </thead>
              <tbody>
                {list
                  .filter((r) => r.space === sp)
                  .map((r) => (
                    <tr key={r.id}>
                      <td>
                        {r.photoUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={r.photoUrl} alt="" />
                        ) : null}
                      </td>
                      <td>{r.category}</td>
                      <td>
                        <b>
                          {r.material?.brand ? `${r.material.brand} ` : ''}
                          {r.name}
                        </b>
                        {r.spec && <div className="spec">{r.spec}</div>}
                      </td>
                      <td>{r.qty != null ? `${r.qty.toLocaleString('ko-KR')} ${r.unit ?? ''}` : ''}</td>
                      <td>{r.note ?? ''}</td>
                      {all && <td>{FINISH_STATUS[r.status]}</td>}
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        ))}

        <ul className="notes">
          <li>위 마감재로 시공하는 것을 확인합니다. 확인 후 변경하면 자재 반품 · 재주문 비용과 공기가 늘어날 수 있습니다.</li>
          <li>사진은 실제 색감과 다를 수 있으니 샘플로 확인해 주세요.</li>
        </ul>
        <div className="sign">
          <div>
            고객 확인 <span className="line" /> (서명)
          </div>
          <div>
            {COMPANY.name} <span className="line" /> (인)
          </div>
        </div>
      </div>
    </div>
  );
}

const CSS = `
html,body{background:#e9e9ec!important;color:#111!important}
.fp{font-size:12px;line-height:1.5;color:#111}
.fp .bar{position:sticky;top:0;display:flex;gap:16px;align-items:center;justify-content:center;padding:10px;background:#111;color:#fff;font-size:13px;z-index:2}
.fp .bar label{display:flex;gap:6px;align-items:center;color:#fff;margin:0}
.fp .bar input{width:auto}
.fp .bar button{background:#2f5d2a;color:#fff;border:0;border-radius:8px;padding:8px 14px;font-weight:700;cursor:pointer}
.fp .page{background:#fff;width:210mm;min-height:297mm;margin:16px auto;padding:16mm 14mm;box-shadow:0 2px 12px rgba(0,0,0,.12)}
.fp h1{text-align:center;font-size:24px;letter-spacing:8px;margin:0 0 18px}
.fp h2{font-size:13px;margin:16px 0 6px;border-left:3px solid #2f5d2a;padding-left:6px}
.fp .fp-head{display:flex;gap:16px;justify-content:space-between;align-items:flex-start}
.fp .kv{border-collapse:collapse;flex:1}
.fp .kv th{text-align:left;width:60px;color:#555;font-weight:600;padding:2px 8px 2px 0;vertical-align:top}
.fp .kv td{padding:2px 0}
.fp .fp-co{text-align:right;color:#444;min-width:150px}
.fp .fp-co-name{font-size:16px;font-weight:800;color:#111}
.fp table.lines{width:100%;border-collapse:collapse}
.fp table.lines th,.fp table.lines td{border:1px solid #cfcfd4;padding:4px 6px;text-align:left;vertical-align:middle;white-space:normal;color:#111;background:#fff}
.fp table.lines thead th{background:#f3f3f5;font-weight:600}
.fp table.lines img{width:80px;height:60px;object-fit:cover;display:block;border-radius:3px}
.fp table.lines tr{break-inside:avoid}
.fp .spec{color:#666}
.fp .notes{margin:18px 0 0;padding-left:18px;color:#333}
.fp .sign{display:flex;justify-content:space-between;margin-top:36px;font-size:13px}
.fp .sign .line{display:inline-block;width:120px;border-bottom:1px solid #111;margin:0 6px}
@page{size:A4;margin:10mm}
@media print{
  html,body{background:#fff!important}
  .fp .no-print{display:none}
  .fp .page{width:auto;min-height:0;margin:0;padding:0;box-shadow:none}
}
`;
