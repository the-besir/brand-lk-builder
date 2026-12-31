'use client';

import { use, useEffect, useState } from 'react';
import { TRADES, companyAccountLine, designQty, estimateExtra, estimateTotals, lineAmount } from '@the-besir/shared';
import { api } from '@the-besir/web/client';
import { CompanyLines, useCompany } from '@/components/company';
import { PlanPrint, shotsByRoom, useEstimateDesign } from '@/components/estimate-design';
import { full, type Estimate } from '@/components/interior';

/** '손님' · '고객님'처럼 끝나는 이름에 '님'이 겹치지 않게 */
const honor = (n: string) => (n.trim().endsWith('님') ? n.trim() : `${n.trim()} 님`);

/**
 * 견적서 인쇄 · PDF 저장 화면 (손님에게 주는 문서). 원가 · 이익은 어떤 권한이어도 찍지 않는다.
 * 표지(단지명) → 견적서 → 평면도 → 공간별 디자인(3D 캡처 · AI 실사). 평면도 · 사진은 이 문의의 3D 시안에서 바로 가져온다.
 * 브라우저 인쇄 창에서 'PDF로 저장'을 고르면 PDF 가 된다. 서버 PDF · 견적 링크 발송은 다음 단계.
 */
export default function EstimatePrint({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [e, setE] = useState<Estimate | null>(null);
  const [err, setErr] = useState('');
  const co = useCompany();
  const design = useEstimateDesign(e?.lead.id, id);

  useEffect(() => {
    api<Estimate>(`estimates/${id}`)
      .then(setE)
      .catch((x: Error) => setErr(x.message));
  }, [id]);
  useEffect(() => {
    if (!e) return;
    document.title = `견적서 ${e.no}${e.version > 1 ? `-${e.version}차` : ''} ${e.lead.name}`;
  }, [e]);

  if (err) return <div style={{ padding: 40 }}>{err}</div>;
  if (!e || !co || design === undefined) return <div style={{ padding: 40 }}>불러오는 중</div>;

  // 손님 문서라 원가는 계산에 넣지 않는다
  const t = estimateTotals(e.items.map((i) => ({ qty: i.qty, price: i.price })), e.discountPct, estimateExtra(e.externalRef));
  const spaces: string[] = [];
  for (const i of e.items) if (!spaces.includes(i.space)) spaces.push(i.space);
  const trades = [...TRADES, ...new Set(e.items.map((i) => i.trade).filter((x) => !(TRADES as readonly string[]).includes(x)))]
    .map((tr) => ({ tr, sum: e.items.filter((i) => i.trade === tr).reduce((a, i) => a + lineAmount(i), 0) }))
    .filter((x) => x.sum > 0);
  const valid = new Date(new Date(e.date).getTime() + co.validDays * 86_400_000);
  // 표지 큰 글씨: 단지명 → 주소 → 견적 이름 (둘 다 빈 예전 문의도 빈칸이 안 되게)
  const site = e.lead.siteName?.trim() || e.lead.address.trim() || e.title;
  const groups = design ? shotsByRoom(design) : [];
  // 표지 사진: 거실 실사 → 아무 실사 → 첫 캡처
  const living = design?.data.rooms.filter((r) => r.kind === 'living').map((r) => r.name) ?? [];
  const renders = design?.shots.filter((s) => s.kind === 'render') ?? [];
  const hero = renders.find((s) => living.some((n) => n && s.caption?.includes(n))) ?? renders[0] ?? design?.shots[0];
  const hasPlan = !!design?.data.rooms.length;
  const q = hasPlan && design ? designQty(design.data) : null;
  const ymd = (d: string | Date) => {
    const x = new Date(d);
    return `${x.getFullYear()}년 ${x.getMonth() + 1}월 ${x.getDate()}일`;
  };

  return (
    <div className="est-print">
      <style>{CSS}</style>
      <div className="no-print bar">
        <span>
          미리보기 · 원가는 찍히지 않아요
          {!design ? ' · 3D 시안이 없어 평면도 · 사진은 빠져요' : !groups.length ? ' · 3D 캡처가 없어 공간별 디자인은 빠져요' : ''}
        </span>
        <button onClick={() => window.print()}>인쇄 · PDF로 저장</button>
      </div>
      <div className="page cover">
          <p>인테리어 견적서</p>
          <h1>{site}</h1>
          {site !== e.title && <p className="sub">{e.title}</p>}
          {site !== e.lead.address && e.lead.address && <p>{e.lead.address}</p>}
          {hero?.url && (
            // eslint-disable-next-line @next/next/no-img-element
            <img className="hero" src={hero.url} alt={hero.caption ?? '디자인 이미지'} />
          )}
          <table className="kv">
            <tbody>
              <tr>
                <th>고객</th>
                <td>{honor(e.lead.name)} 귀하</td>
              </tr>
              <tr>
                <th>견적 번호</th>
                <td>{e.version > 1 ? `${e.no} (${e.version}차)` : e.no}</td>
              </tr>
              <tr>
                <th>견적일</th>
                <td>{ymd(e.date)}</td>
              </tr>
              <tr>
                <th>합계 금액</th>
                <td>
                  <b>{full(t.total)}원</b> (VAT 포함)
                </td>
              </tr>
            </tbody>
          </table>
          <div className="by">
            <CompanyLines c={co} nameClass="ep-co-name" />
          </div>
      </div>
      <div className="page">
        <h1>견 적 서</h1>
        <div className="ep-head">
          <table className="kv">
            <tbody>
              <tr>
                <th>견적 번호</th>
                <td>
                  {e.version > 1 ? `${e.no} (${e.version}차)` : e.no}
                </td>
              </tr>
              <tr>
                <th>견적일</th>
                <td>{ymd(e.date)}</td>
              </tr>
              <tr>
                <th>고객</th>
                <td>{honor(e.lead.name)} 귀하</td>
              </tr>
              <tr>
                <th>공사명</th>
                <td>{e.title}</td>
              </tr>
              <tr>
                <th>현장</th>
                <td>
                  {e.lead.address}
                  {e.lead.areaPyeong ? ` (${e.lead.areaPyeong}평)` : ''}
                </td>
              </tr>
              <tr>
                <th>유효 기간</th>
                <td>{ymd(valid)}까지</td>
              </tr>
            </tbody>
          </table>
          <div className="ep-co">
            <CompanyLines c={co} nameClass="ep-co-name" />
            {e.byName && <div>담당 {e.byName}</div>}
          </div>
        </div>

        <div className="grand">
          <span>합계 금액 (VAT 포함)</span>
          <b>₩ {full(t.total)}</b>
        </div>

        <h2>공종별 요약</h2>
        <table className="lines">
          <thead>
            <tr>
              <th>공종</th>
              <th className="r">금액</th>
            </tr>
          </thead>
          <tbody>
            {trades.map((x) => (
              <tr key={x.tr}>
                <td>{x.tr}</td>
                <td className="r">{full(x.sum)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <Totals t={t} pct={e.discountPct} />

        <h2>공간별 내역</h2>
        {spaces.map((sp) => {
          const items = e.items.filter((i) => i.space === sp);
          return (
            <table key={sp} className="lines space">
              <thead>
                <tr className="sp">
                  <th colSpan={6}>
                    {sp}
                    <span className="r" style={{ float: 'right' }}>
                      {full(items.reduce((a, i) => a + lineAmount(i), 0))}
                    </span>
                  </th>
                </tr>
                <tr>
                  <th style={{ width: '16%' }}>공종</th>
                  <th>품명 · 규격</th>
                  <th style={{ width: '7%' }}>단위</th>
                  <th className="r" style={{ width: '8%' }}>
                    수량
                  </th>
                  <th className="r" style={{ width: '14%' }}>
                    단가
                  </th>
                  <th className="r" style={{ width: '15%' }}>
                    금액
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((i, k) => (
                  <tr key={i.id ?? k}>
                    <td>{i.trade}</td>
                    <td>
                      {i.name}
                      {i.spec ? <span className="spec"> · {i.spec}</span> : null}
                    </td>
                    <td>{i.unit}</td>
                    <td className="r">{i.qty.toLocaleString('ko-KR')}</td>
                    <td className="r">{full(i.price)}</td>
                    <td className="r">{full(lineAmount(i))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          );
        })}

        <h2>비고</h2>
        <ul className="notes">
          {e.memo
            ?.split('\n')
            .filter((l) => l.trim())
            .map((l, k) => <li key={k}>{l}</li>)}
          <li>견적 유효 기간은 견적일로부터 {co.validDays}일입니다.</li>
          {co.estimateNotes
            .split('\n')
            .filter((l) => l.trim())
            .map((l, k) => (
              <li key={`n${k}`}>{l}</li>
            ))}
          {companyAccountLine(co) && <li>입금 계좌: {companyAccountLine(co)}</li>}
        </ul>
        <div className="foot">
          {co.name}
          {` · ${e.no}${e.version > 1 ? ` (${e.version}차)` : ''}`}
        </div>
      </div>
      {design && hasPlan && (
        <div className="page brk">
          <h1>평 면 도</h1>
          <p className="ep-sub">
            {[site, q ? `전용 약 ${q.innerPyeong}평 (${q.innerM2}㎡)` : '', `방 ${design.data.rooms.length}곳`].filter(Boolean).join(' · ')}
          </p>
          <PlanPrint data={design.data} />
          <p className="ep-note">상담용 평면이라 실제 치수와 조금 다를 수 있어요. 시공 전 현장 실측으로 맞춰 드립니다.</p>
        </div>
      )}
      {groups.length > 0 && (
        <div className="page brk">
          <h1>공간별 디자인</h1>
          <p className="ep-sub">{site} · AI 예시 이미지는 실제 시공과 다를 수 있어요.</p>
          {groups.map(([room, shots]) => (
            <section key={room} className="ep-room">
              <h2>{room}</h2>
              <div className="ep-shots">
                {shots.map((s) => (
                  <figure key={s.id}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={s.url!} alt={s.caption ?? room} />
                    <figcaption>{s.kind === 'render' ? `AI 예시 이미지${s.caption ? ` · ${s.caption.replace(/^AI · /, '')}` : ''}` : `3D 시안${s.caption ? ` · ${s.caption}` : ''}`}</figcaption>
                  </figure>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

function Totals({ t, pct }: { t: ReturnType<typeof estimateTotals>; pct: number }) {
  return (
    <table className="lines totals">
      <tbody>
        <tr>
          <th>공사금액</th>
          <td className="r">{full(t.sale)}</td>
        </tr>
        {t.discount > 0 && (
          <tr>
            <th>할인 ({pct}%)</th>
            <td className="r">-{full(t.discount)}</td>
          </tr>
        )}
        {t.cut > 0 && (
          <tr>
            <th>단수 조정</th>
            <td className="r">-{full(t.cut)}</td>
          </tr>
        )}
        <tr>
          <th>공급가</th>
          <td className="r">{full(t.supply)}</td>
        </tr>
        <tr>
          <th>부가세 (10%)</th>
          <td className="r">{full(t.vat)}</td>
        </tr>
        <tr className="sum">
          <th>합계 (VAT 포함)</th>
          <td className="r">{full(t.total)}</td>
        </tr>
      </tbody>
    </table>
  );
}

const CSS = `
.est-print .cover{display:flex;flex-direction:column}
.est-print .cover>p{margin:0;font-size:14px;color:#505966}
.est-print .cover>p:first-child{margin-top:28mm}
.est-print .cover h1{text-align:left;font-size:36px;line-height:1.3;letter-spacing:0;margin:10px 0 6px}
.est-print .cover .sub{font-size:16px;color:#111}
.est-print .cover .hero{display:block;width:100%;aspect-ratio:16/10;object-fit:cover;border-radius:8px;margin-top:12mm}
.est-print .cover .kv{flex:none;margin-top:12mm;font-size:14px}
.est-print .cover .kv th{width:96px}
.est-print .cover .by{margin-top:auto}
@media print{.est-print .page.cover{min-height:270mm!important;break-after:page}.est-print .page.brk{break-before:page}}
.est-print .ep-sub{text-align:center;color:#505966;margin:-10px 0 14px}
.est-print .ep-plan{display:block;width:100%;max-height:220mm;margin:0 auto}
.est-print .ep-note{color:#6b7482;font-size:11px;margin-top:8px}
.est-print .ep-room{break-inside:avoid-page;margin-bottom:10px}
.est-print .ep-room h2{border-bottom:1px solid #dcdfe4;padding-bottom:4px}
.est-print .ep-shots{display:grid;grid-template-columns:repeat(2,1fr);gap:8px}
.est-print .ep-shots figure{margin:0;break-inside:avoid}
.est-print .ep-shots img{display:block;width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:6px}
.est-print .ep-shots figcaption{font-size:11px;color:#505966;margin-top:2px}

html[data-mood],html[data-mood] body{background:#eff3f8!important;color:#111!important}
.est-print{font-size:12px;line-height:1.5;color:#111}
.est-print .bar{position:sticky;top:0;display:flex;gap:12px;align-items:center;justify-content:center;padding:10px;background:#fff;color:#505966;font-size:13px;z-index:2}
.est-print .bar button{background:#2f5d2a;color:#fff;border:0;border-radius:12px;min-height:40px;padding:0 16px;font-weight:600;cursor:pointer}
.est-print .page{background:#fff;width:210mm;min-height:297mm;margin:16px auto;padding:16mm 14mm;box-shadow:0 1px 3px rgba(16,24,40,.08)}
.est-print h1{text-align:center;font-size:26px;letter-spacing:0;margin:0 0 18px}
.est-print h2{font-size:13px;margin:18px 0 6px}
.est-print .ep-head{display:flex;gap:16px;justify-content:space-between;align-items:flex-start}
.est-print .kv{border-collapse:collapse;flex:1}
.est-print .kv th{text-align:left;width:72px;color:#505966;font-weight:600;padding:2px 8px 2px 0;vertical-align:top}
.est-print .kv td{padding:2px 0}
.est-print .ep-co{text-align:right;color:#505966;min-width:150px}
.est-print .ep-co-name{font-size:16px;font-weight:600;color:#111}
.est-print .grand{display:flex;justify-content:space-between;align-items:center;border:2px solid #111;padding:10px 14px;margin:14px 0 4px;font-size:14px}
.est-print .grand b{font-size:20px}
.est-print table.lines{width:100%;border-collapse:collapse;margin-bottom:8px}
.est-print table.lines th,.est-print table.lines td{border:0;border-bottom:1px solid #dcdfe4;padding:6px 8px;text-align:left;white-space:normal;color:#111;background:#fff}
.est-print table.lines thead th{background:#f8faff;font-weight:600}
.est-print table.lines tr.sp th{background:#eff5ed;font-weight:600}
.est-print .r{text-align:right!important}
.est-print .spec{color:#505966}
.est-print table.totals{width:50%;margin-left:50%}
.est-print table.totals th{background:#f8faff;font-weight:600}
.est-print table.totals tr.sum th,.est-print table.totals tr.sum td{font-weight:600;font-size:13px}
.est-print .space{break-inside:auto}
.est-print .space tr{break-inside:avoid}
.est-print .notes{margin:0;padding-left:18px;color:#333}
.est-print .foot{margin-top:24px;text-align:center;color:#6b7482;font-size:12px}
@page{size:A4;margin:10mm}
@media print{
  html[data-mood],html[data-mood] body{background:#fff!important}
  .est-print .no-print{display:none}
  .est-print .page{width:auto;min-height:0;margin:0;padding:0;box-shadow:none}
}
`;
