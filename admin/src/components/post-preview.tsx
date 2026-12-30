'use client';

import './post-preview.css';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/**
 * 게시물 미리보기: 올리면 인스타 · 스레드에서 어떻게 보이는지.
 * 깍두기와 엘케이빌더가 같은 파일을 쓴다. 한쪽만 고치지 말 것. 제품마다 다른 것은 넘겨받는 값(매장 수 · 버튼)뿐이다.
 * 글은 계정마다 실제로 올라갈 글(해시태그까지)을 그대로 받는다.
 */
export type PvCh = 'ig' | 'reel' | 'story' | 'th';
export interface PvMedia {
  url: string | null;
  type: 'image' | 'video';
}
/** 올린 결과 (예약 · 완료 · 실패) */
export interface PvState {
  label: string;
  tone?: 'ok' | 'warn' | 'bad';
  url?: string | null;
  error?: string | null;
}
export interface PvAccount {
  id: string;
  /** 매장 이름 (계정이 하나면 안 보인다) */
  name: string;
  handle: string;
  posts: { ch: PvCh; text: string; media: PvMedia[]; state?: PvState }[];
}
const KO: Record<PvCh, string> = { ig: '게시물', reel: '릴스', story: '스토리', th: '스레드' };
const ORDER: PvCh[] = ['ig', 'reel', 'story', 'th'];
/** 인스타 피드는 이만큼만 보이고 나머지는 '더 보기' 뒤에 있다 */
const FOLD = 125;

const P = {
  heart: 'M12 20.2S3.5 15.4 3.5 9.3A4.6 4.6 0 0 1 12 6.8a4.6 4.6 0 0 1 8.5 2.5c0 6.1-8.5 10.9-8.5 10.9Z',
  talk: 'M20.5 12a8.5 8.5 0 1 0-3.6 6.9l3.1.9-.9-3A8.4 8.4 0 0 0 20.5 12Z',
  send: 'm20.5 3.5-17 6.2 7 3.8 3.8 7 6.2-17Zm-10 10 4-4',
  save: 'M6 4h12v16.5l-6-4.6-6 4.6V4Z',
  left: 'm14.5 6-6 6 6 6',
  right: 'm9.5 6 6 6-6 6',
};
const I = ({ d }: { d: keyof typeof P }) => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={P[d]} />
  </svg>
);

function View({ m, onRatio }: { m?: PvMedia; onRatio?: (r: number) => void }) {
  if (!m?.url) return <span className="pv-none">사진 · 영상이 여기 보여요</span>;
  return m.type === 'video' ? (
    <video src={m.url} muted playsInline controls preload="metadata" onLoadedMetadata={(e) => onRatio?.(e.currentTarget.videoWidth / e.currentTarget.videoHeight)} />
  ) : (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={m.url} alt="" onLoad={(e) => onRatio?.(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight)} />
  );
}

/** 해시태그 · @아이디는 앱에서처럼 파란 글자 */
function Text({ t }: { t: string }) {
  return (
    <>
      {t.split(/([#@][^\s#@]+)/g).map((x, i) => (i % 2 ? <i key={i}>{x}</i> : x))}
    </>
  );
}

/** 지금 보는 매장 · 채널. 바깥(목록 · 글 칸)에서도 바꿀 수 있게 넘겨받는다 */
export interface PvSel {
  at: number;
  ch: PvCh | null;
}
export function PostPreview({ accounts, sel, onSel }: { accounts: PvAccount[]; sel?: PvSel; onSel?: (v: PvSel) => void }) {
  const [own, setOwn] = useState<PvSel>({ at: 0, ch: null });
  const { at: ai, ch: tab } = sel ?? own;
  const set = (v: Partial<PvSel>) => (onSel ?? setOwn)({ at: ai, ch: tab, ...v });
  const setAi = (at: number) => set({ at });
  const setTab = (ch: PvCh) => set({ ch });
  const [mi, setMi] = useState(0);
  const [more, setMore] = useState(false);
  const [ratio, setRatio] = useState(0.8);
  const n = accounts.length;
  const at = Math.min(ai, Math.max(0, n - 1));
  const a = accounts[at];
  const chs = ORDER.filter((c) => a?.posts.some((p) => p.ch === c));
  const ch = tab && chs.includes(tab) ? tab : chs[0];
  useEffect(() => {
    setMi(0);
    setMore(false);
  }, [at, ch]);
  if (!a || !ch) return <p className="pv-empty">올릴 곳을 고르면 미리보기가 보여요.</p>;

  const p = a.posts.find((x) => x.ch === ch)!;
  const k = Math.min(mi, Math.max(0, p.media.length - 1));
  const text = p.text.trim();
  const long = ch !== 'th' && (text.length > FOLD || text.split('\n').length > 3);
  const short = text.split('\n').slice(0, 3).join('\n').slice(0, FOLD).trimEnd();
  const who = a.handle || a.name;
  const head = (
    <div className="pv-h">
      <span className="pv-av" aria-hidden="true">
        {who.slice(0, 1).toUpperCase()}
      </span>
      <b>{who}</b>
    </div>
  );
  const icons = (
    <div className="pv-ic" aria-hidden="true">
      <I d="heart" />
      <I d="talk" />
      <I d="send" />
      {ch === 'ig' ? <I d="save" /> : null}
    </div>
  );
  const caption = (
    <p className="pv-tx">
      {ch !== 'th' ? <b>{who} </b> : null}
      {text ? <Text t={long && !more ? `${short}… ` : text} /> : <em>글이 여기 보여요</em>}
      {long ? (
        <button type="button" onClick={() => setMore(!more)}>
          {more ? ' 접기' : '더 보기'}
        </button>
      ) : null}
    </p>
  );
  const arrow = (d: 'left' | 'right', to: number, on: boolean, label: string) =>
    on ? (
      <button type="button" className={`pv-go is-${d}`} aria-label={label} onClick={() => setMi(to)}>
        <I d={d} />
      </button>
    ) : null;

  return (
    <div className="pv">
      {n > 1 ? (
        <div className="pv-acc">
          <button type="button" aria-label="이전 매장" onClick={() => setAi((at - 1 + n) % n)}>
            <I d="left" />
          </button>
          <label>
            <select aria-label="미리 볼 매장" value={at} onChange={(e) => setAi(Number(e.target.value))}>
              {accounts.map((x, i) => (
                <option key={x.id} value={i}>
                  {x.name}
                </option>
              ))}
            </select>
            <span>
              {a.name}{' '}
              <small>
                {at + 1}/{n}
              </small>
            </span>
          </label>
          <button type="button" aria-label="다음 매장" onClick={() => setAi((at + 1) % n)}>
            <I d="right" />
          </button>
        </div>
      ) : null}
      {chs.length > 1 ? (
        <div className="pv-seg" role="group" aria-label="미리 볼 곳">
          {chs.map((c) => (
            <button key={c} type="button" aria-pressed={c === ch} onClick={() => setTab(c)}>
              {KO[c]}
            </button>
          ))}
        </div>
      ) : null}
      {ch === 'story' || ch === 'reel' ? (
        <div className={`pv-card pv-tall is-${ch}`}>
          <View key={`${ch}${p.media[0]?.url}`} m={p.media[0]} />
          {head}
          {ch === 'reel' ? caption : null}
        </div>
      ) : ch === 'th' ? (
        <div className="pv-card is-th">
          {head}
          {caption}
          {p.media.length ? (
            <div className={`pv-row${p.media.length > 1 ? ' is-many' : ''}`}>
              {p.media.map((m, i) => (
                <View key={i} m={m} />
              ))}
            </div>
          ) : null}
          {icons}
        </div>
      ) : (
        <div className="pv-card">
          {head}
          {/* 인스타는 첫 사진의 비율로 모두 보여 준다 (세로 4:5 ~ 가로 1.91:1) */}
          <div className="pv-im" style={{ aspectRatio: ratio }}>
            <View key={`${k}${p.media[k]?.url}`} m={p.media[k]} onRatio={k ? undefined : (r) => r && setRatio(Math.min(1.91, Math.max(0.8, r)))} />
            {p.media.length > 1 ? (
              <span className="pv-cnt">
                {k + 1}/{p.media.length}
              </span>
            ) : null}
            {arrow('left', k - 1, k > 0, '이전 사진')}
            {arrow('right', k + 1, k < p.media.length - 1, '다음 사진')}
          </div>
          {icons}
          {caption}
        </div>
      )}
    </div>
  );
}

const whenKo = (iso: string) => new Date(iso).toLocaleString('ko-KR', { month: 'long', day: 'numeric', weekday: 'short', hour: 'numeric', minute: '2-digit' });

export interface PvAction {
  label: string;
  onClick: () => void;
  tone?: 'main' | 'danger';
  /** 있으면 한 번 더 묻는다 */
  ask?: string;
}

/**
 * 휴대폰 '더보기': 가끔 쓰는 할 일을 아래에서 올라오는 판에 모은다. 되돌릴 수 없는 일은 여기서 한 번 더 묻는다.
 * 자주 쓰는 것 하나둘만 밖에 두고 나머지를 넣는다.
 */
export function ActionSheet({ title, actions, busy, onClose }: { title: string; actions: PvAction[]; busy?: boolean; onClose: () => void }) {
  const [ask, setAsk] = useState<PvAction | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    const over = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    box.current?.focus();
    // 뒤에 있는 창보다 먼저 받는다 (Esc 는 이 판만 닫는다)
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' && e.key !== 'Tab') return;
      e.stopPropagation();
      if (e.key === 'Escape') return close.current();
      const L = [...(box.current?.querySelectorAll<HTMLElement>('button:not(:disabled)') ?? [])];
      const at = L.indexOf(document.activeElement as HTMLElement);
      e.preventDefault();
      L[(at + (e.shiftKey ? -1 : 1) + L.length) % L.length]?.focus();
    };
    window.addEventListener('keydown', key, true);
    return () => {
      window.removeEventListener('keydown', key, true);
      document.body.style.overflow = over;
      back?.focus?.();
    };
  }, []);
  const go = (x: PvAction) => {
    onClose();
    x.onClick();
  };
  return createPortal(
    <div className="tb pvs-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} className="pvs" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}>
        <p role={ask ? 'alert' : undefined}>{ask ? ask.ask : title}</p>
        {ask ? (
          <div>
            <button type="button" onClick={() => setAsk(null)}>
              아니요
            </button>
            <button type="button" className={ask.tone === 'danger' ? 'is-danger-on' : 'is-main'} disabled={busy} onClick={() => go(ask)}>
              {ask.label}
            </button>
          </div>
        ) : (
          <ul>
            {actions.map((x) => (
              <li key={x.label}>
                <button type="button" className={x.tone === 'danger' ? 'is-danger' : undefined} disabled={busy} onClick={() => (x.ask ? setAsk(x) : go(x))}>
                  {x.label}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>,
    document.body,
  );
}

/** 미리보기 창: 왼쪽은 올라갈 모양, 오른쪽은 올릴 곳, 아래는 할 일. 휴대폰은 위에서 아래로 */
export function PreviewDialog({
  accounts,
  status,
  when,
  note,
  actions,
  busy,
  onClose,
}: {
  accounts: PvAccount[];
  status: string;
  /** 예약했거나 올린 시각 (ISO) */
  when?: string | null;
  /** 시각 뒤에 붙일 말 (현장 이름) */
  note?: string;
  actions: PvAction[];
  busy?: boolean;
  onClose: () => void;
}) {
  const [sel, setSel] = useState<PvSel>({ at: 0, ch: null });
  const [ask, setAsk] = useState<PvAction | null>(null);
  const [more, setMore] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    const over = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    box.current?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') return close.current();
      if (e.key !== 'Tab' || !box.current) return;
      // 창 밖으로 나가지 않게
      const L = [...box.current.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], select, video')].filter((x) => x.offsetParent);
      const to = e.shiftKey ? L[L.length - 1] : L[0];
      const end = e.shiftKey ? L[0] : L[L.length - 1];
      const now = document.activeElement;
      if (now === end || !box.current.contains(now) || (e.shiftKey && now === box.current)) {
        e.preventDefault();
        to?.focus();
      }
    };
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('keydown', key);
      document.body.style.overflow = over;
      back?.focus?.();
    };
  }, []);

  const many = accounts.length > 1;
  const at = Math.min(sel.at, Math.max(0, accounts.length - 1));
  const cur = accounts[at];
  const ch = sel.ch && cur?.posts.some((p) => p.ch === sel.ch) ? sel.ch : ORDER.find((c) => cur?.posts.some((p) => p.ch === c));
  const pick = (v: PvSel) => {
    setSel(v);
    body.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const by = (a: PvAccount) => ORDER.flatMap((c) => a.posts.filter((p) => p.ch === c).slice(0, 1));
  /** 매장이 여럿이면 매장마다 한 줄, 하나면 채널마다 한 줄 */
  const rows = many
    ? accounts.map((a, i) => {
        const L = by(a);
        const bad = L.find((p) => p.state?.tone === 'bad');
        const st = bad?.state ?? L.find((p) => p.state?.tone === 'warn')?.state ?? L[0]?.state;
        return { id: a.id, on: i === at, name: a.name, sub: L.map((p) => KO[p.ch]).join(' · '), st, urls: L.filter((p) => p.state?.url), go: () => pick({ at: i, ch: sel.ch }) };
      })
    : cur
      ? by(cur).map((p) => ({ id: p.ch, on: p.ch === ch, name: KO[p.ch], sub: `@${cur.handle}`, st: p.state, urls: p.state?.url ? [p] : [], go: () => pick({ at: 0, ch: p.ch }) }))
      : [];

  // 휴대폰에서는 버튼을 둘까지만: 가장 중요한 일 하나 + 더보기
  const main = actions.find((x) => x.tone === 'main') ?? actions[actions.length - 1];
  const rest = actions.length > 2 ? actions.filter((x) => x !== main) : [];
  // 판에서는 자주 쓰는 것부터, 지우기는 맨 아래
  const sheet = [...rest].reverse().sort((a, b) => Number(a.tone === 'danger') - Number(b.tone === 'danger'));

  return createPortal(
    <div className="tb pvd-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} className="pvd" role="dialog" aria-modal="true" aria-label="게시물 미리보기" tabIndex={-1}>
        <header>
          <h2>미리보기</h2>
          <p>
            {[status, when ? whenKo(when) : '', note].filter(Boolean).join(' · ')}
          </p>
          <button type="button" className="pvd-x" aria-label="닫기" onClick={onClose}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
              <path d="m6 6 12 12M18 6 6 18" />
            </svg>
          </button>
        </header>
        <div className="pvd-b" ref={body}>
          <div className="pvd-v">
            <PostPreview accounts={accounts} sel={{ at, ch: sel.ch }} onSel={setSel} />
          </div>
          <section className="pvd-l">
            <h3>
              올릴 곳 <span>{rows.length}</span>
            </h3>
            <ul>
              {rows.map((r) => (
                <li key={r.id} className={r.on ? 'is-on' : undefined}>
                  <button type="button" aria-pressed={r.on} onClick={r.go}>
                    <span>
                      <b>{r.name}</b>
                      <small>{r.sub}</small>
                    </span>
                    {r.st ? <em className={r.st.tone ? `is-${r.st.tone}` : undefined}>{r.st.label}</em> : null}
                  </button>
                  {r.st?.error ? <p>{r.st.error}</p> : null}
                  {r.urls.length ? (
                    <div>
                      {r.urls.map((p) => (
                        <a key={p.ch} href={p.state!.url!} target="_blank" rel="noreferrer">
                          {KO[p.ch]} 보기
                        </a>
                      ))}
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        </div>
        {actions.length ? (
          <footer role={ask ? 'alert' : undefined}>
            {ask ? (
              <>
                <span>{ask.ask}</span>
                <button type="button" onClick={() => setAsk(null)}>
                  아니요
                </button>
                <button
                  type="button"
                  className={ask.tone === 'danger' ? 'is-danger-on' : 'is-main'}
                  disabled={busy}
                  onClick={() => {
                    setAsk(null);
                    ask.onClick();
                  }}
                >
                  {ask.label}
                </button>
              </>
            ) : (
              <>
                {rest.length ? (
                  <button type="button" className="is-more" aria-haspopup="dialog" disabled={busy} onClick={() => setMore(true)}>
                    더보기
                  </button>
                ) : null}
                {actions.map((x) => (
                  <button key={x.label} type="button" className={[x.tone ? `is-${x.tone}` : '', rest.includes(x) ? 'is-rest' : ''].join(' ').trim() || undefined} disabled={busy} onClick={() => (x.ask ? setAsk(x) : x.onClick())}>
                    {x.label}
                  </button>
                ))}
              </>
            )}
          </footer>
        ) : null}
        {more ? <ActionSheet title="더보기" actions={sheet} busy={busy} onClose={() => setMore(false)} /> : null}
      </div>
    </div>,
    document.body,
  );
}
