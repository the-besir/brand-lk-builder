import type { Metadata } from 'next';
import { headers } from 'next/headers';
import {Fragment} from 'react'
import {Items} from './items';
import { AsForm } from './as-form';
import { ConfirmButton } from './confirm-button';
import { ContractSection } from './contract';
import { ChangesSection } from './changes';
import { CompletionSection } from './completion';
import { AS_LABEL, FINISH_LABEL, MILESTONE_LABEL, loadShare, type ShareAs, type ShareAsk, type ShareData, type ShareDoc, type ShareFinish, type SharePhoto, type ShareSurvey, type ShareTask, type ShareWeek } from './data';
import { ReviewButton, SurveyForm } from './survey';
import { PunchList } from './punch';
import { ASK_STATUS, SHARE_THEMES } from '@the-besir/shared';
import { Contacts, Dates, Designs, News, Quotes, SchedCalendar, Talk, counts, type PayMark } from './extra';
import { sectionMeta } from './meta';
import { ddayLabel, progressOf, todayLine } from './progress';
import { Account, Soft } from './soft';
import '../../client.css';
import { OptOut } from './opt-out';
import { SaveAll } from './save-all';

export const dynamic = 'force-dynamic';

/** 카톡 · 문자 · 슬랙 같은 링크 미리 보기 로봇 */
const BOT = /kakaotalk-scrap|facebookexternalhit|facebookcatalog|slackbot|twitterbot|discordbot|telegrambot|whatsapp|linkedinbot|yeti|daumoa|bingbot|googlebot|bot\/|crawler|spider|preview/i;
const isBot = async () => BOT.test((await headers()).get('user-agent') ?? '');

/**
 * 링크 미리 보기 (카톡에 링크를 붙이면 뜨는 카드): 회사 로고 · 손님 이름 · 현장 이름. 주소 · 금액은 넣지 않는다.
 * 화면과 같은 loadShare 를 쓴다 (한 번 그리는 동안 서버에는 한 번만 간다). 화면이 열리면 카드도 늘 맞는 정보다
 */
export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const { token } = await params;
  const h = await headers();
  const host = h.get('x-forwarded-host') ?? h.get('host');
  const proto = h.get('x-forwarded-proto') ?? (host?.startsWith('localhost') ? 'http' : 'https');
  const d = await loadShare(token, !(await isBot())).catch(() => null);
  const co = d?.company?.name || '엘케이빌더';
  const title = d ? cardTitle(d.project.name, d.project.customerName) : '링크를 열 수 없어요';
  const description = d
    ? `${co}에서 보내 드린 고객 페이지예요. 공정 · 현장 사진 · 일정을 한곳에서 확인하세요.`
    : '링크가 바뀌었거나 닫혔어요. 담당자에게 새 링크를 받아 주세요.';
  return {
    metadataBase: host ? new URL(`${proto}://${host}`) : undefined,
    title: `${title} · ${co}`,
    description,
    robots: { index: false, follow: false },
    referrer: 'no-referrer',
    openGraph: { type: 'website', siteName: co, title, description, images: [{ url: '/logo/square', alt: co }] },
    twitter: { card: 'summary', title, description, images: ['/logo/square'] },
  };
}

/** 'OO 고객님 · 현장 공사 현황'. 현장 이름에 손님 이름이 이미 들어 있으면(상담 현장 자동 이름) 한 번만 */
function cardTitle(name: string, customer: string | null) {
  const who = customer?.trim();
  const site = (who ? name.split(who).join(' ') : name).replace(/\s+/g, ' ').trim();
  if (!who) return `${name} 공사 현황`;
  return site ? `${who} 고객님 · ${site} 공사 현황` : `${who} 고객님 공사 현황`;
}

/**
 * 고객 페이지 (손님용, 로그인 없음). 담당자가 콘솔 현장 상세 '고객 페이지' 탭에서 링크를 켜서 보낸다.
 * 공정 · 현장 사진 · 마감재(후보 확정) · 결제 일정. 원가 · 업체 · 내부 메모는 서버가 아예 주지 않는다.
 */

const SPACES = ['공통', '현관', '거실', '주방', '안방', '작은방1', '작은방2', '드레스룸', '욕실1', '욕실2', '발코니'];
const kstToday = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
/** 시각(UTC) → 한국 날짜 */
const kst = (v: string) => new Date(Date.parse(v) + 9 * 3600_000).toISOString();
const md = (v: string | null) => (v ? `${Number(v.slice(5, 7))}.${Number(v.slice(8, 10))}` : '');
const ymd = (v: string | null) => (v ? `${v.slice(0, 4)}년 ${Number(v.slice(5, 7))}월 ${Number(v.slice(8, 10))}일` : '');
const won = (n: number) => `${n.toLocaleString('ko-KR')}원`;

export default async function SharePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const d = await loadShare(token, !(await isBot()));
  if (!d) {
    return (
      <Shell>
        <div className="card" style={{ padding: 28, textAlign: 'center' }}>
          <h1 style={{ fontSize: 20, margin: '0 0 8px' }}>링크를 열 수 없어요</h1>
          <p className="mut" style={{ margin: 0, fontSize: 14 }}>
            링크가 바뀌었거나 닫혔어요. 담당자에게 새 링크를 받아 주세요.
          </p>
        </div>
      </Shell>
    );
  }
  const today = kstToday();
  const x = d.extra;
  const peek = !!d.peek;
  const meta = Object.assign(sectionMeta(), { titles: x?.titles ?? {}, badge: !!x?.badge, ...counts(d, today) });
  const order=[...new Set(d.sections)]
  const rank=(k:string)=>k==='docs'?100:k==='check'?order.indexOf('sched')+0.5:order.indexOf(k)
  const nav = [
    d.completion && ['completion', d.completion.status === 'REQUESTED' ? '준공 확인 · 확인 필요' : '준공 · 하자 보증'],
    d.punch && ['punch', d.punch.summary.open ? `손볼 곳 · ${d.punch.summary.open}건 남음` : '손볼 곳'],
    d.survey && ['survey', d.survey.status === 'OPEN' ? '만족도 조사 · 1분' : '만족도 조사'],
    d.contract && ['contract', '계약서'],
    d.changes && ['changes', d.changes.orders.some((o) => o.status === 'REQUESTED') ? '변경 공사 · 동의 필요' : '변경 공사'],
    !!d.weeks?.length && ['weeks', '주간 보고'],
    x?.dates && ['dates', '주요 일정'],
    x?.news && ['news', '현장 소식'],
    x?.designs && ['design', '시안'],
    x?.talk && ['talk', '상담 요약'],
    x?.quotes && ['quote', '견적서'],
    x?.contacts && ['contact', '연락처'],
    !!d.asks?.length && ['ask', '요청 처리 현황'],
    d.tasks && ['sched', '공정'],
    !!d.inspections?.length && ['check', '품질 점검'],
    d.photos && ['photos', '현장 사진'],
    (d.finishes || d.items) && ['finish', d.finishes ? '마감재' : x?.finishParts?.includes('APPLIANCE') === false ? '가구' : x?.finishParts?.includes('FURNITURE') === false ? '가전' : '가전 · 가구'],
    d.pay && ['pay', '결제 일정'],
    !!d.docs?.length && ['docs', '문서'],
    d.as && ['as', 'A/S'],
  ].filter(Boolean) as [string, string][];
 nav.sort(([a],[b])=>rank(a)-rank(b))

  return (
    <Shell acc={x && SHARE_THEMES[x.theme]?.acc}>
      {peek && (
        <p className="mut" style={{ margin: 0, fontSize: 13, textAlign: 'center' }}>
          미리 보기예요. 손님에게 보이는 그대로이고, 여기서는 저장되지 않아요.
        </p>
      )}
      <Header d={d} today={today} />
      {nav.length > 1 && (
        <nav style={{ display: 'flex', gap: 8, overflowX: 'auto', position: 'sticky', top: 0, zIndex: 2, padding: '10px 0', background: 'var(--bg)' }}>
          {nav.map(([k, l]) => (
            <a key={k} href={`#${k}`} className="chip" style={{ whiteSpace: 'nowrap', padding: '6px 14px', borderRadius: 999, fontSize: 14, minHeight: 40 }}>
              {meta.titles[k]?.title ?? l}
              {meta.badge && meta.fresh[k] && <span aria-label="새 소식" style={{ width: 6, height: 6, marginLeft: 6, borderRadius: 3, background: 'var(--acc)', display: 'inline-block', verticalAlign: 'middle' }} />}
            </a>
          ))}
        </nav>
      )}
      {d.completion && <CompletionSection token={token} c={d.completion} customerName={d.project.customerName} />}
      {d.punch && (
        <Section
          id="punch"
          title="손볼 곳"
          sub={d.punch.summary.total ? `남음 ${d.punch.summary.open} · 처리 ${d.punch.summary.done}` : '공사 중 · 준공 전에 처리해요'}
        >
          <PunchList token={token} p={d.punch} />
        </Section>
      )}
      {d.survey && <SurveySection token={token} s={d.survey} customerName={d.project.customerName} />}
      {d.contract && <ContractSection token={token} c={d.contract} customerName={d.project.customerName} />}
      {d.changes && <ChangesSection token={token} c={d.changes} customerName={d.project.customerName} />}
      {!!d.weeks?.length && <Weeks weeks={d.weeks} />}
      {order.map(k=><Fragment key={k}>
 {k==='sched'&&d.tasks&&<Schedule tasks={d.tasks} pays={payMarks(d)} today={today} cal={x?.sched.view==='cal'}/>}
 {k==='dates'&&x?.dates&&<Dates S={Section} rows={x.dates} today={today}/>}
 {k==='news'&&x?.news&&<News S={Section} token={token} news={x.news} peek={peek}/>}
 {k==='design'&&x?.designs&&<Designs S={Section} rows={x.designs}/>}
 {k==='talk'&&x?.talk&&<Talk S={Section} rows={x.talk}/>}
 {k==='quote'&&x?.quotes&&<Quotes S={Section} rows={x.quotes}/>}
 {k==='contact'&&x?.contacts&&<Contacts S={Section} rows={x.contacts}/>}
 {k==='ask'&&!!d.asks?.length&&<Asks rows={d.asks}/>}
 {k==='sched'&&!!d.inspections?.length&&<Inspections list={d.inspections}/>}
 {k==='photos'&&d.photos&&<Photos photos={d.photos} logs={d.siteLogs??[]}/>}
 {k==='finish'&&d.items&&<Section id={d.finishes?'items':'finish'} title={itemsTitle(x?.finishParts)}><Items token={token} rows={d.items} kinds={x?.finishParts}/></Section>}
 {k==='finish'&&d.finishes&&<Finishes token={token} list={d.finishes}/>}
 {k==='pay'&&d.pay&&<Pay pay={d.pay}/>}
 {k==='as'&&d.as&&<AfterService token={token} list={d.as} customerName={d.project.customerName} lock={!!x?.asLock}/>}
 </Fragment>)}
 {!!d.docs?.length&&<DocsList docs={d.docs}/>}
      <footer className="mut" style={{ textAlign: 'center', fontSize: 12, padding: '24px 0 40px' }}>
        (주)엘케이빌더 · 인테리어 · 리모델링
        {d.project.managerName && <div>담당 {d.project.managerName}</div>}
        {x && <OptOut token={token} off={x.optOut} peek={peek} />}
      </footer>
    </Shell>
  );
}

const itemsTitle = (k?: string[]) => [['가전', 'APPLIANCE'], ['가구', 'FURNITURE']].filter(([, v]) => !k || k.includes(v!)).map(([t]) => t).join(' · ');

/** 만족도 조사: 답하기 전에는 설문, 답한 뒤에는 고마움 + (4점 이상) 리뷰 안내 · (3점 이하) 담당 연락 안내 */
function SurveySection({ token, s, customerName }: { token: string; s: ShareSurvey; customerName: string | null }) {
  return (
    <Section id="survey" title="만족도 조사" sub={s.status === 'OPEN' ? '1분이면 끝나요' : '감사합니다'}>
      {s.status === 'OPEN' ? (
        <>
          <p className="mut" style={{ margin: '0 0 12px', fontSize: 14, lineHeight: 1.6 }}>
            {customerName ? `${customerName}님, ` : ''}공사를 맡겨 주셔서 감사합니다. 솔직하게 남겨 주시면 다음 시공에 꼭 반영할게요.
          </p>
          <SurveyForm token={token} trades={s.trades} />
        </>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <p style={{ margin: 0, fontSize: 15, lineHeight: 1.6 }}>
            <span style={{ color: 'var(--tb-warning)', letterSpacing: 1 }}>{'★'.repeat(s.score ?? 0)}</span> 소중한 의견 감사합니다.
            {s.low ? ' 불편을 드려 죄송해요. 담당자가 곧 연락드릴게요.' : ''}
          </p>
          {s.review && (
            <>
              <p className="mut" style={{ margin: 0, fontSize: 14, lineHeight: 1.6 }}>
                만족하셨다면 네이버 리뷰 한 줄이 저희처럼 작은 회사에 큰 힘이 돼요. 사진을 함께 올려 주시면 더 감사해요.
              </p>
              <ReviewButton token={token} reviewed={s.reviewed} />
            </>
          )}
        </div>
      )}
    </Section>
  );
}

/** 주간 공사 보고: 최신 것은 펼치고, 지난 것은 접어 둔다 */
function Weeks({ weeks }: { weeks: ShareWeek[] }) {
  const md = (v: string) => `${Number(v.slice(5, 7))}/${Number(v.slice(8, 10))}`;
  /** 인사 · 끝인사 줄은 페이지에서 빼고 본문만 */
  const body = (t: string) =>
    t
      .split('\n')
      .filter((l, i, a) => !(i === 0 && l.includes('안녕하세요')) && !(i === a.length - 1 && l.includes('연락 주세요')))
      .join('\n')
      .trim();
  return (
    <Section id="weeks" title="주간 보고" sub={`${weeks.length}주`}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {weeks.map((w, i) => (
          <details key={w.id} open={i === 0} style={{ border: '1px solid var(--line)', borderRadius: 12, padding: '10px 12px' }}>
            <summary style={{ cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600, fontSize: 15 }}>
              <span style={{ flex: 1 }}>
                {md(w.from)} ~ {md(w.to)}
              </span>
              {w.progress != null && (
                <span className="mut" style={{ fontWeight: 400, fontSize: 13 }}>
                  공정률 {w.progress}%
                </span>
              )}
            </summary>
            {w.progress != null && (
              <div style={{ height: 6, borderRadius: 4, background: 'var(--line)', margin: '10px 0 4px' }}>
                <div style={{ width: `${w.progress}%`, height: 6, borderRadius: 4, background: 'var(--acc)' }} />
              </div>
            )}
            <p style={{ whiteSpace: 'pre-wrap', margin: '8px 0 0', fontSize: 14, lineHeight: 1.65 }}>{body(w.text)}</p>
            {w.photos.length > 0 && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 4, marginTop: 10 }}>
                {w.photos.map((p) =>
                  p.url ? (
                    <a key={p.id} href={p.url} target="_blank" rel="noreferrer noopener" style={{ aspectRatio: '1', borderRadius: 12, overflow: 'hidden', background: 'var(--line)' }}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={p.url} alt={p.caption ?? p.trade ?? '현장 사진'} loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    </a>
                  ) : null,
                )}
              </div>
            )}
          </details>
        ))}
      </div>
    </Section>
  );
}

/** 담당자가 공개한 문서: 누르면 새 창에서 열린다 (주소는 7일 동안 유효, 페이지를 다시 열면 새로 받는다) */
function DocsList({ docs }: { docs: ShareDoc[] }) {
  return (
    <Section id="docs" title="문서" sub="도면 · 서류">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {docs.map((x) => (
          <a
            key={x.id}
            href={x.url ?? undefined}
            target="_blank"
            rel="noreferrer"
            style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', border: '1px solid var(--line)', borderRadius: 12, color: 'inherit', textDecoration: 'none', opacity: x.url ? 1 : 0.5 }}
          >
            <span style={{ flex: 1, minWidth: 0 }}>
              <b style={{ fontSize: 15 }}>
                <Soft t={x.title} />
              </b>
              <span className="mut" style={{ display: 'block', fontSize: 13 }}>
                {[x.kind, x.note].filter(Boolean).join(' · ')}
              </span>
            </span>
            <span className="mut nb" style={{ fontSize: 13, flexShrink: 0 }}>
              {x.mime === 'application/pdf' ? 'PDF' : '사진'} 열기 ›
            </span>
          </a>
        ))}
      </div>
    </Section>
  );
}

function Shell({ children, acc }: { children: React.ReactNode; acc?: string }) {
  return (
    <main className="cl" style={{ ...(acc ? { '--acc': acc } : {}), maxWidth: 560, margin: '0 auto', padding: '20px 16px', display: 'flex', flexDirection: 'column', gap: 14 }}>
      {children}
    </main>
  );
}

/** 요청 처리 현황: 카톡 · 문자로 물어보신 것과 지금 상태. 끝나지 않은 것부터 */
function Asks({ rows }: { rows: ShareAsk[] }) {
  const rank = { NEW: 1, CHECKING: 1, DOING: 0, HOLD: 2, DONE: 3 } as const;
  const list = [...rows].sort((a, b) => rank[a.status] - rank[b.status] || b.updatedAt.localeCompare(a.updatedAt));
  const done = rows.filter((r) => r.status === 'DONE').length;
  return (
    <Section id="ask" title="요청 처리 현황" sub={`${rows.length}건 중 완료 ${done}건`}>
      <ul className="cl-asks">
        {list.map((r) => (
          <li key={r.id}>
            <div className="q">
              <span className={`st ${r.status}`}>{ASK_STATUS[r.status]}</span>
              <span>{r.question}</span>
            </div>
            {r.reply && <p className="re">{r.reply}</p>}
            <p className="when mut">
              {r.askedOn && <>요청 {md(r.askedOn)} · </>}
              {r.status === 'DONE' && r.doneAt ? `완료 ${md(kst(r.doneAt))}` : `확인 ${md(kst(r.updatedAt))}`}
            </p>
          </li>
        ))}
      </ul>
    </Section>
  );
}

function Section({ id, title, sub, children }: { id: string; title: string; sub?: React.ReactNode; children: React.ReactNode }) {
  const m = sectionMeta();
  const own = m.titles[id];
  return (
    <section id={id} className="card" style={{ padding: 18, scrollMarginTop: 60 }}>
      <div className="cl-head">
        <h2>{own?.title ?? title}</h2>
        {m.badge && m.fresh[id] && <span className="tag">새 소식</span>}
        {sub && <span className="mut" style={{ fontSize: 13 }}>{sub}</span>}
      </div>
      {own?.desc && (
        <p className="mut" style={{ margin: '-4px 0 12px', fontSize: 14, lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>{own.desc}</p>
      )}
      {children}
    </section>
  );
}

function Bar({ pct }: { pct: number }) {
  return (
    <div style={{ height: 8, borderRadius: 99, background: 'var(--line)', overflow: 'hidden' }}>
      <div style={{ width: `${Math.max(0, Math.min(100, pct))}%`, height: '100%', background: 'var(--acc)' }} />
    </div>
  );
}

/** 맨 위 진행 상황 카드 (수플렉스 고객 페이지와 같은 모양 · 규칙, progress.ts) */
function Header({ d, today }: { d: ShareData; today: string }) {
  const p = d.project;
  const prog = progressOf(d, today);
  const badge = ddayLabel(d, prog, today);
  const dot = (v: string) => v.slice(0, 10).replaceAll('-', '.');
  return (
    <div className="cl-hero">
      <div className="top">
        <span className="logo">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={'/logo/square'} alt="" />
        </span>
        <b className="co">{d.company?.name || '엘케이빌더'}</b>
        {badge && <span className="dday">{badge}</span>}
      </div>
      <h1>{p.name}</h1>
      <p className="hi">{todayLine(d, prog, today)}</p>
      {prog && (
        <>
          <div className="prow">
            <span>시작 <span className="nb">{dot(prog.from)}</span></span>
            <b>진행 {prog.pct}%</b>
            <span>마감 <span className="nb">{dot(prog.to)}</span></span>
          </div>
          <div className="pbar" role="progressbar" aria-valuenow={prog.pct} aria-valuemin={0} aria-valuemax={100} aria-label="공사 진행">
            <i style={{ width: `${prog.pct}%` }} />
          </div>
        </>
      )}
    </div>
  );
}

/**
 * 공정 일정에 같이 보이는 결제 회차 (수플렉스처럼). 결제 일정 구획을 켠 현장만(d.pay 가 있을 때),
 * 날짜가 정해진 회차만. 콘솔에서 보일 기간을 골랐으면 그 안의 것만
 */
function payMarks(d: ShareData): PayMark[] {
  const pick = d.extra?.sched;
  return (d.pay?.milestones ?? [])
    .filter((m): m is typeof m & { dueDate: string } => !!m.dueDate)
    .map((m) => ({ id: m.id, label: m.label, date: m.dueDate.slice(0, 10), state: m.state }))
    .filter((m) => (!pick?.from || m.date >= pick.from) && (!pick?.to || m.date <= pick.to))
    .sort((a, b) => a.date.localeCompare(b.date));
}

function Schedule({ tasks, pays, today, cal }: { tasks: ShareTask[]; pays: PayMark[]; today: string; cal?: boolean }) {
  if (!tasks.length)
    return (
      <Section id="sched" title="공정">
        <p className="mut" style={{ margin: 0, fontSize: 14 }}>공정표를 준비하고 있어요.</p>
      </Section>
    );
  const now = tasks.filter((t) => !t.done && t.startDate <= today && today <= t.endDate);
  return (
    <Section id="sched" title="공정" sub={now.length ? `지금: ${now.map((t) => t.name).join(', ')}` : undefined}>
      {cal ? <SchedCalendar tasks={tasks} pays={pays} today={today} /> : (
      <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
        {[...tasks.map((t) => ({ at: t.startDate, t })), ...pays.map((p) => ({ at: p.date, p }))]
          .sort((a, b) => a.at.localeCompare(b.at) || ('p' in a ? 1 : -1))
          .map((row) => {
          if ('p' in row) {
            const p = row.p;
            return (
              <li key={`pay-${p.id}`} className={`cl-payrow ${p.state.toLowerCase()}`}>
                <span className="ic">₩</span>
                <span style={{ flex: 1, minWidth: 0, fontSize: 15, fontWeight: 500 }}>
                  {p.label}
                  <span className="mut" style={{ display: 'block', fontSize: 13, fontWeight: 400 }}>결제 · {MILESTONE_LABEL[p.state]}</span>
                </span>
                <span className="mut" style={{ fontSize: 13, whiteSpace: 'nowrap' }}>{md(p.date)}</span>
              </li>
            );
          }
          const t = row.t;
          const cur = !t.done && t.startDate <= today && today <= t.endDate;
          const late = !t.done && t.endDate < today;
          return (
            <li
              key={t.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                padding: '8px 10px',
                borderRadius: 12,
                background: cur ? 'color-mix(in srgb, var(--acc) 12%, transparent)' : undefined,
                opacity: t.done ? 0.6 : 1,
              }}
            >
              <span style={{ width: 20, textAlign: 'center', fontSize: 15 }}>{t.done ? '✓' : cur ? '●' : '○'}</span>
              <span style={{ flex: 1, minWidth: 0, fontSize: 15, fontWeight: cur ? 600 : 500 }}>
                {t.name}
                {(cur || late) && (
                  <span className="mut" style={{ display: 'block', fontSize: 13, fontWeight: 400 }}>
                    {cur ? '진행 중' : '마무리 중'}
                  </span>
                )}
              </span>
              <span className="mut" style={{ fontSize: 13, whiteSpace: 'nowrap' }}>
                {md(t.startDate)}
                {t.endDate !== t.startDate ? ` ~ ${md(t.endDate)}` : ''}
              </span>
            </li>
          );
        })}
      </ol>
      )}
      <p className="mut" style={{ margin: '10px 0 0', fontSize: 12 }}>현장 사정에 따라 하루 이틀 바뀔 수 있어요. 바뀌면 여기에 바로 반영돼요.</p>
    </Section>
  );
}

function Photos({ photos, logs }: { photos: SharePhoto[]; logs: { id: string; date: string; content: string }[] }) {
  if (!photos.length && !logs.length)
    return (
      <Section id="photos" title="현장 사진">
        <p className="mut" style={{ margin: 0, fontSize: 14 }}>공사가 시작되면 날마다 사진이 올라와요.</p>
      </Section>
    );
  const byDate = new Map<string, SharePhoto[]>();
  for (const p of photos) {
    const k = p.takenAt ?? '';
    byDate.set(k, [...(byDate.get(k) ?? []), p]);
  }
  for (const l of logs) if (!byDate.has(l.date)) byDate.set(l.date, []);
  return (
    <Section id="photos" title={photos.length ? '현장 사진' : '현장 소식'} sub={photos.length ? `${photos.length}장` : `${logs.length}건`}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {[...byDate.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([date, ps]) => (
          <div key={date}>
            <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 6 }}>{ymd(date)}</div>
            {logs.filter((l) => l.date === date).map((l) => (
              <p key={l.id} style={{ margin: '0 0 8px', fontSize: 14, lineHeight: 1.65, whiteSpace: 'pre-wrap' }}>{l.content}</p>
            ))}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 4 }}>
              {ps.map((p) =>
                p.url ? (
                  <a key={p.id} href={p.url} target="_blank" rel="noreferrer noopener" style={{ aspectRatio: '1', borderRadius: 12, overflow: 'hidden', background: 'var(--line)', position: 'relative' }}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={p.url} alt={p.caption ?? p.trade ?? '현장 사진'} loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    {(p.trade || p.caption) && (
                      <span style={{ position: 'absolute', left: 0, right: 0, bottom: 0, padding: '2px 6px', fontSize: 12, color: '#fff', background: 'linear-gradient(transparent, rgba(0,0,0,.6))', lineHeight: '16px' }}>
                        {p.caption ?? p.trade}
                      </span>
                    )}
                  </a>
                ) : null,
              )}
            </div>
          </div>
        ))}
      </div>
      {photos.filter((p) => p.url).length > 1 && <SaveAll name="현장 사진" files={photos.filter((p) => p.url).map((p) => ({ name: `${p.takenAt ?? ''} ${p.caption || p.trade || '현장'}`.trim(), url: p.url! }))} />}
    </Section>
  );
}

function Finishes({ token, list }: { token: string; list: ShareFinish[] }) {
  if (!list.length)
    return (
      <Section id="finish" title="마감재">
        <p className="mut" style={{ margin: 0, fontSize: 14 }}>담당자가 마감재 후보를 올리면 여기서 보고 고를 수 있어요.</p>
      </Section>
    );
  const spaces: string[] = [];
  for (const s of [...SPACES, ...list.map((f) => f.space)]) if (list.some((f) => f.space === s) && !spaces.includes(s)) spaces.push(s);
  const waiting = list.filter((f) => f.status === 'CANDIDATE').length;
  return (
    <Section id="finish" title="마감재" sub={waiting ? `고르실 것 ${waiting}개` : '모두 확정했어요'}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        {spaces.map((sp) => (
          <div key={sp}>
            <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 6 }}>{sp}</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {list
                .filter((f) => f.space === sp)
                .map((f) => (
                  <div key={f.id} style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', padding: 8, borderRadius: 12, border: '1px solid var(--line)' }}>
                    <div style={{ width: 72, height: 56, borderRadius: 12, overflow: 'hidden', background: 'var(--line)', flex: 'none' }}>
                      {f.photoUrl && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={f.photoUrl} alt="" loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                      )}
                    </div>
                    <div style={{ flex: '1 1 0', minWidth: 120 }}>
                      <div className="mut" style={{ fontSize: 13 }}>
                        {f.category}
                        {f.status !== 'CANDIDATE' && <span className="nb"> · ✓ {FINISH_LABEL[f.status]}</span>}
                      </div>
                      <div style={{ fontSize: 15, fontWeight: 600 }}>
                        {f.brand ? `${f.brand} ` : ''}
                        {f.name}
                      </div>
                      {(f.spec || f.note) && (
                        <div className="mut" style={{ fontSize: 13 }}>
                          {[f.spec, f.note].filter(Boolean).join(' · ')}
                        </div>
                      )}
                    </div>
                    {f.status === 'CANDIDATE' && (
                      <div style={{ marginLeft: 'auto' }}>
                        <ConfirmButton token={token} id={f.id} name={f.name} />
                      </div>
                    )}
                  </div>
                ))}
            </div>
          </div>
        ))}
      </div>
      <p className="mut" style={{ margin: '12px 0 0', fontSize: 12 }}>사진은 실제 색감과 다를 수 있어요. 확정한 뒤 바꾸시려면 담당자에게 말씀해 주세요.</p>
    </Section>
  );
}

function Pay({ pay }: { pay: NonNullable<ShareData['pay']> }) {
  return (
    <Section id="pay" title="결제 일정" sub="VAT 포함">
      <dl className="cl-sum">
        {(
          [
            ['계약 금액', pay.contract],
            ['입금 확인', pay.paid],
            ['남은 금액', pay.outstanding],
          ] as const
        ).map(([l, v]) => (
          <div key={l}>
            <dt>{l}</dt>
            <dd>{won(v)}</dd>
          </div>
        ))}
      </dl>
      {pay.contract > 0 && <Bar pct={(pay.paid / pay.contract) * 100} />}
      <div style={{ display: 'flex', flexDirection: 'column', marginTop: 12 }}>
        {pay.milestones.map((m) => (
          <div key={m.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 0', borderTop: '1px solid var(--line)' }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 15, fontWeight: 600 }}>{m.label}</div>
              <div className="mut" style={{ fontSize: 13 }}>{m.dueDate ? `${ymd(m.dueDate)}까지` : '날짜는 공정에 맞춰 알려 드려요'}</div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div className="nb" style={{ fontSize: 15, fontWeight: 600 }}>{won(m.amount)}</div>
              <div style={{ fontSize: 12, color: m.state === 'OVERDUE' ? 'var(--red)' : undefined }} className={m.state === 'OVERDUE' ? '' : 'mut'}>
                {MILESTONE_LABEL[m.state]}
                {m.state === 'PARTIAL' && <span className="nb" style={{ display: 'block' }}>{won(m.paid)} 받음</span>}
              </div>
            </div>
          </div>
        ))}
      </div>
      {pay.account && (
        <div style={{ marginTop: 10, padding: '10px 12px', borderRadius: 12, background: 'var(--soft, #f5f5f4)', fontSize: 14 }}>
          <span className="mut" style={{ fontSize: 12, display: 'block' }}>입금 계좌</span>
          <b><Account t={pay.account} /></b>
        </div>
      )}
      <p className="mut" style={{ margin: '8px 0 0', fontSize: 12 }}>입금하시면 담당자가 확인한 뒤 여기에 표시돼요.</p>
    </Section>
  );
}

function AfterService({ token, list, customerName, lock }: { token: string; list: ShareAs[]; customerName: string | null; lock?: boolean }) {
  return (
    <Section id="as" title="A/S" sub="하자 보증: 준공일로부터 1년 (설비 · 방수 2년)">
      {lock ? (
        <p className="mut" style={{ margin: 0, fontSize: 14 }}>지금은 여기서 접수를 받지 않아요. 담당자에게 연락해 주세요.</p>
      ) : (
        <AsForm token={token} customerName={customerName} />
      )}
      {list.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', marginTop: 12 }}>
          {list.map((a) => (
            <div key={a.id} style={{ padding: '12px 0', borderTop: '1px solid var(--line)', display: 'flex', flexDirection: 'column', gap: 4 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <b style={{ fontSize: 15, flex: 1 }}>{a.title}</b>
                <span className="tag" style={{ whiteSpace: 'nowrap' }}>
                  {AS_LABEL[a.status]}
                </span>
              </div>
              <div className="mut" style={{ fontSize: 13 }}>
                {a.no} · {ymd(a.createdAt.slice(0, 10))} 접수
                {a.status === 'SCHEDULED' && a.visitAt && <span className="nb"> · 방문 {visit(a.visitAt)}</span>}
                {a.status === 'DONE' && a.doneAt ? ` · ${ymd(a.doneAt.slice(0, 10))} 처리` : ''}
              </div>
              {a.resolution && <div style={{ fontSize: 14 }}>{a.resolution}</div>}
              {a.photos.some((p) => p.url) && (
                <div style={{ display: 'flex', gap: 4, overflowX: 'auto' }}>
                  {a.photos.map((p) =>
                    p.url ? (
                      <a key={p.id} href={p.url} target="_blank" rel="noreferrer noopener" style={{ position: 'relative', width: 72, height: 72, flex: 'none', borderRadius: 12, overflow: 'hidden' }}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={p.url} alt={p.kind} loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                        <span style={{ position: 'absolute', left: 0, right: 0, bottom: 0, fontSize: 12, color: '#fff', background: 'rgba(0,0,0,.5)', textAlign: 'center' }}>{p.kind}</span>
                      </a>
                    ) : null,
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </Section>
  );
}

/** 방문 일시: 12월 23일 (화) 14:00 (한국 시간) */
function visit(v: string) {
  const d = new Date(new Date(v).getTime() + 9 * 3600_000);
  const w = '일월화수목금토'[d.getUTCDay()];
  return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일 (${w}) ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}

const RESULT = { ok: { l: '이상 없음', c: 'var(--tb-success-text)' }, fix: { l: '고칠 것', c: 'var(--tb-danger-text)' }, na: { l: '해당 없음', c: '#888' } } as const;

/** 품질 점검: 공정이 끝날 때 확인한 항목 · 결과 · 사진. '고칠 것'은 손볼 곳 번호로 이어진다 */
function Inspections({ list }: { list: NonNullable<ShareData['inspections']> }) {
  const fixes = list.reduce((a, x) => a + x.items.filter((i) => i.result === 'fix').length, 0);
  return (
    <Section id="check" title="품질 점검" sub={`${list.length}개 공정 점검 끝${fixes ? ` · 고칠 것 ${fixes}건은 손볼 곳으로` : ''}`}>
      <div style={{ display: 'grid', gap: 8 }}>
        {list.map((x) => {
          const fix = x.items.filter((i) => i.result === 'fix').length;
          return (
            <details key={x.id} style={{ border: '1px solid var(--line)', borderRadius: 12, padding: '10px 12px' }}>
              <summary style={{ cursor: 'pointer', display: 'flex', gap: 8, alignItems: 'center', listStyle: 'none' }}>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <b style={{ fontSize: 15 }}>{x.title}</b>
                  <span className="mut" style={{ display: 'block', fontSize: 13 }}>
                    {[x.doneAt ? `${md(x.doneAt)} 점검` : '', `${x.items.length}개 항목`].filter(Boolean).join(' · ')}
                  </span>
                </span>
                <span className="nb" style={{ fontSize: 13, color: fix ? RESULT.fix.c : RESULT.ok.c }}>{fix ? `고칠 것 ${fix}` : '이상 없음'}</span>
              </summary>
              <div style={{ display: 'grid', gap: 8, marginTop: 10 }}>
                {x.items.map((i) => {
                  const ph = x.photos.filter((p) => p.itemKey === i.key && p.url);
                  return (
                    <div key={i.key} style={{ borderTop: '1px solid var(--line)', paddingTop: 8 }}>
                      <div style={{ display: 'flex', gap: 8, alignItems: 'baseline' }}>
                        <span style={{ flex: 1, fontSize: 14 }}>{i.label}</span>
                        {i.result && <span style={{ fontSize: 13, fontWeight: 600, color: RESULT[i.result].c, whiteSpace: 'nowrap' }}>{RESULT[i.result].l}</span>}
                      </div>
                      {(i.note || i.punchNo) && (
                        <div className="mut" style={{ fontSize: 13 }}>
                          {i.note}
                          {i.punchNo ? `${i.note ? ' · ' : ''}손볼 곳 #${i.punchNo}로 처리해요` : ''}
                        </div>
                      )}
                      {ph.length > 0 && (
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
                          {ph.map((p) => (
                            <a key={p.id} href={p.url!} target="_blank" rel="noreferrer">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img src={p.url!} alt={`${i.label} 사진`} style={{ width: 72, height: 72, objectFit: 'cover', borderRadius: 12 }} />
                            </a>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
                {x.photos.some((p) => !p.itemKey && p.url) && (
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', borderTop: '1px solid var(--line)', paddingTop: 8 }}>
                    {x.photos
                      .filter((p) => !p.itemKey && p.url)
                      .map((p) => (
                        <a key={p.id} href={p.url!} target="_blank" rel="noreferrer">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={p.url!} alt={`${x.title} 사진`} style={{ width: 72, height: 72, objectFit: 'cover', borderRadius: 12 }} />
                        </a>
                      ))}
                  </div>
                )}
              </div>
            </details>
          );
        })}
      </div>
    </Section>
  );
}
