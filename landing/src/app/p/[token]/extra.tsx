import { Fragment } from 'react';
import { Soft } from './soft';
import type { ReactNode } from 'react';
import type { ShareData, ShareExtra, ShareTask } from './data';
import { Comments } from './comments';
import { SaveAll } from './save-all';

/** 고객 페이지 덧붙임 구획: 현장 소식 · 상담 요약 · 주요 일정 · 연락처 · 시안 · 견적서 · 공정 달력 */
type Sec = (p: { id: string; title: string; sub?: ReactNode; children: ReactNode }) => ReactNode;

const day = (v: string) => {
  const d = new Date(`${v.slice(0, 10)}T00:00:00Z`);
  return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일 (${'일월화수목금토'[d.getUTCDay()]})`;
};
const won = (n: number) => `${n.toLocaleString('ko-KR')}원`;
const none = (t: string) => (
  <p className="mut" style={{ margin: 0, fontSize: 14 }}>
    {t}
  </p>
);
const soft = { background: 'var(--soft)', borderRadius: 12, padding: 12 } as const;
const cut = { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: 15, lineHeight: 1.65, margin: 0 } as const;

export function PhotoGrid({ photos, alt }: { photos: { id: string; url: string | null }[]; alt: string }) {
  const ps = photos.filter((p) => p.url);
  if (!ps.length) return null;
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 4, marginTop: 8 }}>
      {ps.map((p) => (
        <a key={p.id} href={p.url!} target="_blank" rel="noreferrer noopener" style={{ aspectRatio: '1', borderRadius: 12, overflow: 'hidden', background: 'var(--line)' }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={p.url!} alt={alt} loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
        </a>
      ))}
    </div>
  );
}

export function News({ S, token, news, peek }: { S: Sec; token: string; news: NonNullable<ShareExtra['news']>; peek: boolean }) {
  const general = news.comments.filter((c) => !c.logId);
  return (
    <S id="news" title="현장 소식" sub={news.logs.length ? `${news.logs.length}건` : undefined}>
      {!news.logs.length && none('공사가 시작되면 현장 소식을 올려 드려요.')}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
        {news.logs.map((l) => (
          <article key={l.id}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', marginBottom: 6 }}>
              <b style={{ fontSize: 14, fontWeight: 600 }}>{day(l.date)}</b>
              {l.trades.map((t) => (
                <span key={t} className="tag">
                  {t}
                </span>
              ))}
            </div>
            {l.content && <p style={cut}>{l.content}</p>}
            <PhotoGrid photos={l.photos} alt={`${day(l.date)} 현장`} />
            <Comments token={token} logId={l.id} list={news.comments.filter((c) => c.logId === l.id)} peek={peek} />
          </article>
        ))}
      </div>
      <div style={{ ...soft, marginTop: news.logs.length ? 24 : 12 }}>
        <b style={{ fontSize: 14, fontWeight: 600 }}>담당자에게 한마디</b>
        <Comments token={token} logId={null} list={general} peek={peek} open />
      </div>
    </S>
  );
}

export function Talk({ S, rows }: { S: Sec; rows: NonNullable<ShareExtra['talk']> }) {
  return (
    <S id="talk" title="상담 요약" sub={rows.length ? `${rows.length}건` : undefined}>
      {!rows.length && none('상담에서 정한 내용을 정리해 올려 드려요.')}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {rows.map((r) => (
          <div key={r.id} style={soft}>
            <div className="mut" style={{ fontSize: 13, marginBottom: 4 }}>
              {day(r.date)} · {r.kind}
            </div>
            <p style={cut}>{r.text}</p>
            <PhotoGrid photos={r.photos} alt="상담 자료" />
          </div>
        ))}
      </div>
    </S>
  );
}

export function Dates({ S, rows, today }: { S: Sec; rows: NonNullable<ShareExtra['dates']>; today: string }) {
  return (
    <S id="dates" title="주요 일정">
      {!rows.length && none('날짜가 정해지면 알려 드려요.')}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        {rows.map((r) => {
          const left = Math.round((Date.parse(r.date) - Date.parse(today)) / 86_400_000);
          return (
            <div key={r.id} style={{ display: 'flex', gap: 12, alignItems: 'center', padding: '10px 0', opacity: left < 0 ? 0.55 : 1 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 15, fontWeight: 600 }}>{r.label}</div>
                <div className="mut" style={{ fontSize: 13, overflowWrap: 'anywhere' }}>
                  {day(r.date)}
                  {r.time ? ` ${r.time}` : ''}
                  {r.memo ? ` · ${r.memo}` : ''}
                </div>
              </div>
              <span style={{ fontSize: 14, fontWeight: 600, color: left >= 0 && left <= 3 ? 'var(--acc)' : undefined, whiteSpace: 'nowrap' }}>
                {left < 0 ? '지났어요' : left === 0 ? '오늘' : `${left}일 남음`}
              </span>
            </div>
          );
        })}
      </div>
    </S>
  );
}

export function Contacts({ S, rows }: { S: Sec; rows: NonNullable<ShareExtra['contacts']> }) {
  const go = { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', minHeight: 44, padding: '0 16px', borderRadius: 12, fontSize: 14, fontWeight: 500, textDecoration: 'none', whiteSpace: 'nowrap' } as const;
  return (
    <S id="contact" title="연락처">
      {!rows.length && none('담당자 연락처를 곧 올려 드려요.')}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {rows.map((c) => (
          <div key={c.id} style={{ ...soft, display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
            <div style={{ flex: '1 1 120px', minWidth: 0 }}>
              <div style={{ fontSize: 15, fontWeight: 600 }}>{c.name}</div>
              {c.role && <div className="mut" style={{ fontSize: 13 }}>{c.role}</div>}
              {c.phone && <div className="mut nb" style={{ fontSize: 13 }}>{c.phone}</div>}
            </div>
            {c.phone && (
              <a href={`tel:${c.phone.replace(/[^\d+]/g, '')}`} aria-label={`${c.name}에게 전화하기`} style={{ ...go, background: 'var(--acc)', color: 'var(--white)' }}>
                전화
              </a>
            )}
            {c.kakao && (
              <a href={c.kakao} target="_blank" rel="noreferrer noopener" aria-label={`${c.name}에게 카카오톡 보내기`} style={{ ...go, background: 'var(--white)', color: 'inherit' }}>
                카카오톡
              </a>
            )}
          </div>
        ))}
      </div>
    </S>
  );
}

export function Designs({ S, rows }: { S: Sec; rows: NonNullable<ShareExtra['designs']> }) {
  const shots = rows.filter((r) => r.mime.startsWith('image/') && r.url);
  const files = rows.filter((r) => !shots.includes(r));
  return (
    <S id="design" title="시안" sub={rows.length ? `${rows.length}장` : undefined}>
      {!rows.length && none('시안이 준비되면 여기에서 보실 수 있어요.')}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        {shots.map((r) => (
          <figure key={r.id} style={{ margin: 0 }}>
            <a href={r.url!} target="_blank" rel="noreferrer noopener" style={{ display: 'block', borderRadius: 12, overflow: 'hidden', background: 'var(--line)' }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={r.url!} alt={r.title} loading="lazy" style={{ width: '100%', display: 'block' }} />
            </a>
            <figcaption style={{ fontSize: 14, fontWeight: 500, marginTop: 6 }}>
              {r.title}
              {r.note && <span className="mut" style={{ fontWeight: 400 }}> · {r.note}</span>}
            </figcaption>
          </figure>
        ))}
        {files.map((r) => (
          <a key={r.id} href={r.url ?? undefined} target="_blank" rel="noreferrer noopener" style={{ ...soft, display: 'flex', gap: 8, alignItems: 'center', minHeight: 44, color: 'inherit', textDecoration: 'none' }}>
            <b style={{ flex: 1, minWidth: 0, fontSize: 15, fontWeight: 500 }}>
              <Soft t={r.title} />
            </b>
            <span className="mut nb" style={{ fontSize: 13 }}>{r.url ? '열기' : '준비 중'}</span>
          </a>
        ))}
        {shots.length > 1 && <SaveAll name="시안" files={shots.map((s) => ({ name: s.title, url: s.url! }))} />}
      </div>
    </S>
  );
}

export function Quotes({ S, rows }: { S: Sec; rows: NonNullable<ShareExtra['quotes']> }) {
  return (
    <S id="quote" title="견적서" sub={rows.length > 1 ? `${rows.length}개 차수` : undefined}>
      {!rows.length && none('견적서가 준비되면 여기에서 보실 수 있어요.')}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {rows.map((q, n) => {
          const trades = [...new Set(q.items.map((i) => i.trade))];
          return (
            <details key={q.id} open={n === 0} style={soft}>
              <summary style={{ cursor: 'pointer', minHeight: 32, display: 'flex', gap: 8, alignItems: 'center' }}>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <b style={{ fontSize: 15, fontWeight: 600 }}>{q.version}차 견적</b>
                  <span className="mut" style={{ display: 'block', fontSize: 13 }}>
                    {day(q.date)} <span className="nb">· {q.no}</span>
                  </span>
                </span>
                <b className="nb" style={{ fontSize: 15, fontWeight: 600 }}>{won(q.totals.total)}</b>
              </summary>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 16, marginTop: 12 }}>
                {trades.map((t) => {
                  const its = q.items.filter((i) => i.trade === t);
                  return (
                    <div key={t}>
                      <div style={{ display: 'flex', fontSize: 14, fontWeight: 600, marginBottom: 4 }}>
                        <span style={{ flex: 1 }}>{t}</span>
                        <span>{won(its.reduce((a, i) => a + Math.round(i.qty * i.price), 0))}</span>
                      </div>
                      {its.map((i, k) => (
                        <div key={k} style={{ display: 'flex', gap: 12, padding: '4px 0', fontSize: 14 }}>
                          <span style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
                            {i.name}
                            <span className="mut" style={{ display: 'block', fontSize: 13 }}>
                              {[i.space, i.spec, `${i.qty.toLocaleString('ko-KR')}${i.unit}`].filter(Boolean).join(' · ')}
                            </span>
                          </span>
                          <span style={{ whiteSpace: 'nowrap' }}>{won(Math.round(i.qty * i.price))}</span>
                        </div>
                      ))}
                    </div>
                  );
                })}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 14 }}>
                  {([['할인', -q.totals.discount], ['단수 조정', -q.totals.cut], ['공급가액', q.totals.supply], ['부가세', q.totals.vat]] as const)
                    .filter(([, v]) => v)
                    .map(([l, v]) => (
                      <div key={l} style={{ display: 'flex' }}>
                        <span className="mut" style={{ flex: 1 }}>{l}</span>
                        {won(v)}
                      </div>
                    ))}
                  <div style={{ display: 'flex', fontSize: 16, fontWeight: 600 }}>
                    <span style={{ flex: 1 }}>합계</span>
                    {won(q.totals.total)}
                  </div>
                </div>
                {q.memo && <p style={{ ...cut, fontSize: 14 }}>{q.memo}</p>}
              </div>
            </details>
          );
        })}
      </div>
    </S>
  );
}

/** 하루짜리 칸은 두세 글자 너비라, 가운뎃점은 줄바꿈으로 두고 네 글자 넘는 낱말은 반으로 꺾는다 */
function OneDay({ t }: { t: string }) {
  return t
    .replace(' · ', ' ')
    .split(/(?<=[가-힣]{2})(?=[가-힣]{2}(?![가-힣]))/)
    .map((x, i) => (
      <Fragment key={i}>
        {i > 0 && <wbr />}
        {x}
      </Fragment>
    ));
}

/** 공정을 달력으로. 하루 칸에 그날 공정 이름을 적는다 */
/** 일정에 같이 보이는 결제 회차 (결제 일정 구획을 켠 현장만) */
export interface PayMark {
  id: string;
  label: string;
  date: string;
  state: 'PAID' | 'PARTIAL' | 'OVERDUE' | 'DUE';
}

export function SchedCalendar({ tasks, pays = [], today }: { tasks: ShareTask[]; pays?: PayMark[]; today: string }) {
  const months: string[] = [];
  const days = [...tasks.flatMap((t) => [t.startDate, t.endDate]), ...pays.map((p) => p.date)].sort();
  const last = days[days.length - 1] ?? today;
  for (let m = (days[0] ?? today).slice(0, 7); m <= last.slice(0, 7) && months.length < 12; ) {
    months.push(m);
    const [y, n] = m.split('-').map(Number) as [number, number];
    m = n === 12 ? `${y + 1}-01` : `${y}-${String(n + 1).padStart(2, '0')}`;
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {months.map((m) => {
        const [y, n] = m.split('-').map(Number) as [number, number];
        const lead = new Date(Date.UTC(y, n - 1, 1)).getUTCDay();
        const len = new Date(Date.UTC(y, n, 0)).getUTCDate();
        const iso = (d: number) => `${m}-${String(d).padStart(2, '0')}`;
        return (
          <div key={m}>
            <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 8 }}>
              {y}년 {n}월
            </div>
            <div className="cl-week mut">
              {[...'일월화수목금토'].map((w) => (
                <span key={w} style={{ textAlign: 'center' }}>
                  {w}
                </span>
              ))}
            </div>
            {Array.from({ length: Math.ceil((lead + len) / 7) }, (_, w) => {
              // 이 주에 든 이 달의 첫날 · 마지막 날
              const from = Math.max(1, w * 7 - lead + 1);
              const to = Math.min(len, w * 7 - lead + 7);
              const col = (d: number) => ((d + lead - 1) % 7) + 1;
              const lanes: number[] = [];
              const bars = tasks
                .filter((t) => t.startDate <= iso(to) && iso(from) <= t.endDate)
                .map((t) => {
                  const a = t.startDate < iso(from) ? from : Number(t.startDate.slice(8, 10));
                  const b = t.endDate > iso(to) ? to : Number(t.endDate.slice(8, 10));
                  let lane = lanes.findIndex((end) => end < a);
                  if (lane < 0) lane = lanes.length;
                  lanes[lane] = b;
                  return { t, a, b, lane };
                });
              // 결제일은 공정 아래 줄에 하루짜리 칩으로
              const payLane = lanes.length + 2;
              const chips = pays.filter((p) => p.date >= iso(from) && p.date <= iso(to));
              return (
                <div key={w} className="cl-week">
                  {Array.from({ length: to - from + 1 }, (_, i) => (
                    <span key={i} className="d" style={{ gridColumn: col(from + i), gridRow: 1 }}>
                      {iso(from + i) === today ? <b>{from + i}</b> : from + i}
                    </span>
                  ))}
                  {bars.map(({ t, a, b, lane }) => (
                    <span key={t.id} className={`bar ${b === a ? 'one' : 'wide'} ${t.done ? 'done' : ''}`} style={{ gridColumn: `${col(a)} / span ${b - a + 1}`, gridRow: lane + 2 }}>
                      {a === b ? <OneDay t={t.name} /> : t.name}
                    </span>
                  ))}
                  {chips.map((p, i) => {
                    const d = Number(p.date.slice(8, 10));
                    const row = payLane + chips.slice(0, i).filter((q) => q.date === p.date).length;
                    return (
                      <span key={p.id} className={`bar one pay ${p.state.toLowerCase()}`} style={{ gridColumn: col(d), gridRow: row }} title={`${p.label} · ${PAY_STATE[p.state]}`}>
                        <OneDay t={p.label} />
                      </span>
                    );
                  })}
                </div>
              );
            })}
          </div>
        );
      })}
      {pays.length > 0 && (
        <p className="cl-legend mut">
          <span className="bar pay" /> 결제일 <span className="bar pay paid" /> 완납 <span className="bar pay overdue" /> 기한 지남
        </p>
      )}
    </div>
  );
}

const PAY_STATE: Record<PayMark['state'], string> = { PAID: '완납', PARTIAL: '일부 입금', OVERDUE: '기한 지남', DUE: '예정' };

/** 구획마다 건수와, 사흘 안에 새로 올라온 것이 있는지 */
export function counts(d: ShareData, today: string) {
  const near = new Date(Date.parse(today) - 3 * 86_400_000).toISOString().slice(0, 10);
  const x = d.extra;
  const c: Record<string, number> = {};
  const f: Record<string, boolean> = {};
  const put = (k: string, dates: (string | null)[]) => {
    c[k] = dates.length;
    f[k] = dates.some((v) => !!v && v.slice(0, 10) >= near && v.slice(0, 10) <= today);
  };
  if (x?.news) put('news', x.news.logs.map((l) => l.date));
  if (x?.talk) put('talk', x.talk.map((t) => t.date));
  if (x?.designs) put('design', x.designs.map((t) => t.date));
  if (x?.quotes) put('quote', x.quotes.map((q) => q.pinnedAt));
  if (x?.dates) put('dates', x.dates.map(() => null));
  if (d.photos) put('photos', d.photos.map((p) => p.takenAt));
  if (d.finishes) put('finish', d.finishes.map(() => null));
  if (d.docs) put('docs', d.docs.map((q) => q.date));
  return { count: c, fresh: f };
}
