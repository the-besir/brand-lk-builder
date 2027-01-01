import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { read } from '@/api';
import { TRADES, estimateTotals, lineAmount } from '@the-besir/shared';
import { Account } from '../../p/[token]/soft';
import '../../client.css';
import { PrintButton } from './print-button';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: '견적서 · 엘케이빌더',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

/**
 * 손님 견적서 (로그인 없음). 담당자가 콘솔 견적서에서 '손님 링크'를 켜고 문자로 보낸다.
 * 서버가 원가 · 내부 필드를 아예 주지 않는다. 휴대폰에서 읽기 좋게 줄을 카드로 보여 주고, 인쇄하면 PDF 로 저장된다.
 */

interface Line {
  id: string;
  space: string;
  trade: string;
  name: string;
  spec: string | null;
  unit: string;
  qty: number;
  price: number;
}
interface EstimateView {
  no: string;
  version: number;
  title: string;
  date: string;
  validUntil: string;
  discountPct: number;
  vatIn?: boolean;
  cut?: number;
  memo: string | null;
  customer: string;
  address: string;
  areaPyeong: number | null;
  byName: string | null;
  items: Line[];
  /** 담당자가 '손님 견적 링크에 보이기'로 켠 3D 시안 캡처 */
  designs?: { name: string; innerPyeong: number; rooms: { name: string; floorM2: number }[]; shots: { url: string; caption: string | null; kind?: string }[] }[];
  company: {
    name: string;
    sub: string;
    ceo: string;
    bizNo: string;
    address: string;
    phone: string;
    email: string;
    account: string;
    validDays: number;
    notes: string;
  };
}

// 링크 미리 보기 로봇(카톡 등)과 회사에서 '열어 보기'(?preview=1)로 연 것은 손님 열람으로 세지 않는다
const BOT = /kakaotalk-scrap|facebookexternalhit|facebookcatalog|slackbot|twitterbot|discordbot|telegrambot|whatsapp|linkedinbot|yeti|daumoa|bingbot|googlebot|bot\/|crawler|spider|preview/i;
const load = (token: string, count: boolean) => read<EstimateView>(`estimate-view/${encodeURIComponent(token)}${count ? '' : '?count=0'}`);

const ymd = (v: string) => `${v.slice(0, 4)}년 ${Number(v.slice(5, 7))}월 ${Number(v.slice(8, 10))}일`;
const n = (v: number) => v.toLocaleString('ko-KR');
const SPACES = ['공통', '현관', '거실', '주방', '안방', '작은방1', '작은방2', '드레스룸', '욕실1', '욕실2', '발코니'];

export default async function EstimatePage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ preview?: string }> }) {
  const { token } = await params;
  const { preview } = await searchParams;
  const bot = BOT.test((await headers()).get('user-agent') ?? '');
  const e = await load(token, !preview && !bot);
  if (!e) {
    return (
      <main style={{ maxWidth: 560, margin: '0 auto', padding: '40px 16px' }}>
        <div className="card" style={{ padding: 28, textAlign: 'center' }}>
          <h1 style={{ fontSize: 20, margin: '0 0 8px' }}>링크를 열 수 없어요</h1>
          <p className="mut" style={{ margin: 0, fontSize: 14 }}>
            링크가 바뀌었거나 닫혔어요. 담당자에게 새 링크를 받아 주세요.
          </p>
        </div>
      </main>
    );
  }
  const t = estimateTotals(e.items.map((i) => ({ qty: i.qty, price: i.price })), e.discountPct, { vatIn: e.vatIn, cut: e.cut });
  const spaces = [...SPACES, ...new Set(e.items.map((i) => i.space))].filter((s, k, a) => a.indexOf(s) === k && e.items.some((i) => i.space === s));
  const trades = [...TRADES, ...new Set(e.items.map((i) => i.trade))]
    .filter((s, k, a) => a.indexOf(s) === k)
    .map((tr) => ({ tr, sum: e.items.filter((i) => i.trade === tr).reduce((a, i) => a + lineAmount(i), 0) }))
    .filter((x) => x.sum > 0);
  const notes = [
    ...(e.memo ?? '').split('\n'),
    `견적 유효 기간은 견적일로부터 ${e.company.validDays}일입니다.`,
    ...e.company.notes.split('\n'),
    e.company.account ? `입금 계좌: ${e.company.account}` : '',
  ].filter((l) => l.trim());
  const expired = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10) > e.validUntil;
  const co = e.company;

  return (
    <main className="est cl" style={{ maxWidth: 640, margin: '0 auto', padding: '20px 16px 48px', display: 'flex', flexDirection: 'column', gap: 14 }}>
      <style>{CSS}</style>
      <section className="card" style={{ padding: 20 }}>
        <div className="mut" style={{ fontSize: 13 }}>
          {co.name}
          {co.sub ? ` · ${co.sub}` : ''}
        </div>
        <h1 style={{ fontSize: 24, margin: '6px 0 2px' }}>{e.customer}님 견적서</h1>
        <div style={{ fontSize: 15 }}>{e.title}</div>
        <dl className="kv">
          <dt>견적 번호</dt>
          <dd>
            {e.version > 1 ? `${e.no} (${e.version}차)` : e.no}
          </dd>
          <dt>견적일</dt>
          <dd>{ymd(e.date)}</dd>
          {e.address && (
            <>
              <dt>현장</dt>
              <dd>
                {e.address}
                {e.areaPyeong ? ` (${e.areaPyeong}평)` : ''}
              </dd>
            </>
          )}
          <dt>유효 기간</dt>
          <dd>
            {ymd(e.validUntil)}까지
            {expired && <span style={{ color: 'var(--red)' }}> · 기간이 지났어요. 담당자에게 확인해 주세요.</span>}
          </dd>
          {e.byName && (
            <>
              <dt>담당</dt>
              <dd>{e.byName}</dd>
            </>
          )}
        </dl>
        <div className="grand">
          <span>합계 (VAT 포함)</span>
          <b>{n(t.total)}원</b>
        </div>
        <table className="sum">
          <tbody>
            <tr>
              <th>공사 금액</th>
              <td>{n(t.sale)}원</td>
            </tr>
            {t.discount > 0 && (
              <tr>
                <th>할인 ({e.discountPct}%)</th>
                <td>-{n(t.discount)}원</td>
              </tr>
            )}
            {t.cut > 0 && (
              <tr>
                <th>단수 조정</th>
                <td>-{n(t.cut)}원</td>
              </tr>
            )}
            <tr>
              <th>공급가</th>
              <td>{n(t.supply)}원</td>
            </tr>
            <tr>
              <th>부가세 (10%)</th>
              <td>{n(t.vat)}원</td>
            </tr>
          </tbody>
        </table>
      </section>

      <section className="card" style={{ padding: 20 }}>
        <h2>공종별 요약</h2>
        <table className="sum">
          <tbody>
            {trades.map((x) => (
              <tr key={x.tr}>
                <th>{x.tr}</th>
                <td>{n(x.sum)}원</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {(e.designs ?? []).length > 0 && (
        <section className="card" style={{ padding: 20 }}>
          <h2>3D 시안</h2>
          {(e.designs ?? []).map((d, k) => (
            <div key={k} style={{ marginBottom: 16 }}>
              <div style={{ fontWeight: 600, marginBottom: 4 }}>
                {d.name} <span className="mut" style={{ fontWeight: 400, fontSize: 13 }}>· 전용 약 {d.innerPyeong}평</span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 8 }}>
                {d.shots.map((s, i) => (
                  <figure key={i} style={{ margin: 0 }}>
                    <a href={s.url} target="_blank" rel="noreferrer">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={s.url} alt={s.caption ?? `${d.name} 3D 시안`} style={{ width: '100%', aspectRatio: '4 / 3', objectFit: 'cover', borderRadius: 12, border: '1px solid #e5e5e5' }} />
                    </a>
                    {(s.caption || s.kind === 'render') && (
                      <figcaption className="mut" style={{ fontSize: 12, marginTop: 2 }}>
                        {s.kind === 'render' ? `AI 예시 이미지${s.caption ? ` · ${s.caption.replace(/^AI · /, '')}` : ''} (실제 시공과 다를 수 있어요)` : s.caption}
                      </figcaption>
                    )}
                  </figure>
                ))}
              </div>
            </div>
          ))}
          <div className="mut" style={{ fontSize: 12 }}>상담용 3D 시안이에요. 실제 마감재 색 · 무늬와 조금 다를 수 있어요.</div>
        </section>
      )}

      <section className="card" style={{ padding: 20 }}>
        <h2>공간별 내역</h2>
        {spaces.map((sp) => {
          const rows = e.items.filter((i) => i.space === sp);
          return (
            <div key={sp} className="space">
              <div className="space-h">
                <b>{sp}</b>
                <span className="nb">{n(rows.reduce((a, i) => a + lineAmount(i), 0))}원</span>
              </div>
              {rows.map((i) => (
                <div key={i.id} className="line">
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div>
                      <span className="mut" style={{ fontSize: 12 }}>{i.trade}</span> {i.name}
                    </div>
                    {i.spec && <div className="mut" style={{ fontSize: 13 }}>{i.spec}</div>}
                    <div className="mut" style={{ fontSize: 12 }}>
                      <span className="nb">{n(i.qty)} {i.unit}</span> × <span className="nb">{n(i.price)}원</span>
                    </div>
                  </div>
                  <b style={{ whiteSpace: 'nowrap' }}>{n(lineAmount(i))}원</b>
                </div>
              ))}
            </div>
          );
        })}
      </section>

      <section className="card" style={{ padding: 20 }}>
        <h2>안내</h2>
        <ul style={{ margin: 0, paddingLeft: 18, fontSize: 14, lineHeight: 1.7 }}>
          {notes.map((l, k) => (
            <li key={k}>{l.startsWith('입금 계좌: ') ? <Account t={l} /> : l}</li>
          ))}
        </ul>
      </section>

      <div className="no-print" style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
        {co.phone && (
          <a href={`tel:${co.phone.replace(/[^0-9]/g, '')}`} style={{ padding: '10px 16px', borderRadius: 12, background: 'var(--acc)', color: '#fff', fontSize: 14, textDecoration: 'none' }}>
            전화 문의 {co.phone}
          </a>
        )}
        <PrintButton />
      </div>
      <footer className="mut" style={{ textAlign: 'center', fontSize: 12, lineHeight: 1.6 }}>
        <div>{co.name}</div>
        {(co.ceo || co.bizNo) && <div>{[co.ceo && `대표 ${co.ceo}`, co.bizNo && `사업자등록번호 ${co.bizNo}`].filter(Boolean).join(' · ')}</div>}
        {co.address && <div>{co.address}</div>}
        {co.email && <div>{co.email}</div>}
      </footer>
    </main>
  );
}

const CSS = `
.est h2{font-size:17px;margin:0 0 12px}
.est .kv{display:grid;grid-template-columns:auto minmax(0,1fr);gap:6px 14px;margin:14px 0 0;font-size:14px}
.est .kv dt{white-space:nowrap;color:var(--mut,#777)}.est .kv dd{margin:0}
.est .grand{display:flex;flex-wrap:wrap;gap:4px 12px;justify-content:space-between;align-items:baseline;margin-top:16px;padding:14px 16px;border-radius:12px;border:2px solid currentColor}
.est .grand b{margin-left:auto;white-space:nowrap;font-size:22px}
.est .sum{width:100%;border-collapse:collapse;margin-top:10px;font-size:14px}
.est .sum th,.est .sum td{border:0;padding:6px 0}.est .sum tr+tr th,.est .sum tr+tr td{border-top:1px solid var(--line)}.est .sum th{text-align:left;font-weight:400;color:var(--mut,#777)}.est .sum td{text-align:right}
.est .space{border-top:1px solid var(--line);padding:10px 0}
.est .space-h{display:flex;gap:12px;justify-content:space-between;margin-bottom:4px}
.est .line{display:flex;gap:10px;align-items:flex-start;padding:8px 0;font-size:14px;border-top:1px dashed var(--line)}
@media print{.no-print{display:none!important}.est .card{box-shadow:none!important;border:1px solid #ddd}body{background:#fff}}
`;
