'use client';

import { useEffect, useMemo, useState } from 'react';
import { DEAL_ESTIMATE_STATES, FEE_SPACE, lineAmount, type DealEstimateState } from '@the-besir/shared';
import { Empty, Icon, toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { useTradeColor } from './company-trades';
import { full, md, type Estimate, type EstimateItem } from './interior';
import { useOutside } from './board-lib';
import { QUOTE_TONE, quoteName, type Quote, type QuoteLine, type Quotes } from './projx-deal-kit';
import { Modal } from './projx-kit';
import { download, writeXlsx } from './spend-xlsx';
import type { PickedLine } from './template-picker';

export const diffText = (n: number) => (n ? `${n > 0 ? '+' : '−'}${full(Math.abs(n))}원` : '같은 금액');

/** 견적 상태 고르기: 작성 중 · 발송됨 · 수주 확정 · 대체됨 */
export function QuoteState({ state, disabled, onPick }: { state: DealEstimateState; disabled?: boolean; onPick: (s: DealEstimateState) => void }) {
  const [on, set] = useState(false);
  const box = useOutside(on, () => set(false));
  return (
    <span className="lk-dl-menu left" ref={box}>
      <button className={`tag ${QUOTE_TONE[state]} lk-dl-qs`} disabled={disabled} aria-expanded={on} onClick={() => set(!on)}>
        {DEAL_ESTIMATE_STATES[state]}
        {!disabled && <Icon name="chevD" size={14} />}
      </button>
      {on && (
        <div className="pop" role="menu">
          {(Object.keys(DEAL_ESTIMATE_STATES) as DealEstimateState[]).map((k) => (
            <button key={k} onClick={() => (set(false), k !== state && onPick(k))}>
              {DEAL_ESTIMATE_STATES[k]}
              {k === state && <Icon name="check" size={16} />}
            </button>
          ))}
        </div>
      )}
    </span>
  );
}

/** 수주 확정: 계약 금액까지 맞출지 함께 정한다 */
export function ConfirmQuote({ q, data, onYes, onClose }: { q: Quote; data: Quotes; onYes: (applyAmount: boolean) => Promise<boolean>; onClose: () => void }) {
  const next = q.total + data.changes;
  const same = next === data.contractAmount;
  const old = data.quotes.find((x) => x.state === 'CONTRACTED' && x.id !== q.id);
  const [apply, set] = useState(!same);
  const [busy, lock] = useState(false);
  return (
    <Modal
      title={`${quoteName(q)} 견적으로 수주를 확정할까요?`}
      onClose={onClose}
      foot={
        <button
          className="btn acc"
          disabled={busy}
          onClick={async () => {
            lock(true);
            if (await onYes(apply && !same)) onClose();
            else lock(false);
          }}
        >
          수주 확정
        </button>
      }
    >
      <p>확정하면 이 견적은 잠겨요. 고칠 일이 생기면 이 차수를 복사해 새 차수로 이어 가세요.</p>
      {old && <p className="sm mut">지금 확정된 {quoteName(old)} 견적은 &lsquo;대체됨&rsquo;으로 바뀌어요.</p>}
      {same ? (
        <p className="sm mut">계약 금액은 이미 {full(next)}원으로 같아요.</p>
      ) : (
        <label className="lk-dl-ck">
          <input type="checkbox" checked={apply} onChange={(e) => set(e.target.checked)} />
          <span>
            계약 금액도 {full(next)}원으로 바꾸기
            <small>
              지금 {full(data.contractAmount)}원{data.changes ? ` · 합의한 변경 공사 ${diffText(data.changes)} 포함` : ''}
            </small>
          </span>
        </label>
      )}
    </Modal>
  );
}

const keyOf = (l: QuoteLine) => [l.space, l.trade, l.name.replace(/\s+/g, '')].join('|');
/** 두 차수를 나란히 놓고 늘어난 것 · 빠진 것 · 바뀐 것을 본다 */
export function CompareQuotes({ quotes, first, onClose }: { quotes: Quote[]; first?: string; onClose: () => void }) {
  const start = Math.max(0, quotes.findIndex((q) => q.id === first));
  const [b, setB] = useState(quotes[start]!.id);
  const [a, setA] = useState((quotes[start + 1] ?? quotes.find((q) => q.id !== quotes[start]!.id) ?? quotes[0]!).id);
  const [all, setAll] = useState(false);
  const A = quotes.find((q) => q.id === a)!;
  const B = quotes.find((q) => q.id === b)!;
  const rows = useMemo(() => {
    const left = new Map<string, QuoteLine[]>();
    for (const l of A.items) left.set(keyOf(l), [...(left.get(keyOf(l)) ?? []), l]);
    const out: { k: string; a?: QuoteLine; b?: QuoteLine }[] = B.items.map((l) => ({ k: l.id, a: left.get(keyOf(l))?.shift(), b: l }));
    for (const ls of left.values()) for (const l of ls) out.push({ k: `x${l.id}`, a: l });
    return out;
  }, [A, B]);
  const v = (l?: QuoteLine) => (l ? lineAmount(l) : 0);
  const kind = (r: (typeof rows)[number]) => (!r.a ? '추가' : !r.b ? '빠짐' : v(r.a) !== v(r.b) || r.a.qty !== r.b.qty || r.a.spec !== r.b.spec ? '변경' : '');
  const shown = rows.filter((r) => all || kind(r));
  const spaces = [...new Set(shown.map((r) => (r.b ?? r.a)!.space))];
  const spec = (l: QuoteLine) => [l.spec, `${l.qty}${l.unit} × ${full(l.price)}`].filter(Boolean).join(' · ');
  const Pick = ({ v: val, on }: { v: string; on: (v: string) => void }) => (
    <select value={val} onChange={(e) => on(e.target.value)} aria-label="비교할 차수">
      {quotes.map((q) => (
        <option key={q.id} value={q.id}>
          {quoteName(q)} · {DEAL_ESTIMATE_STATES[q.state]}
        </option>
      ))}
    </select>
  );
  return (
    <Modal title="차수 비교" wide onClose={onClose}>
      <div className="lk-dl-cmp">
        <div>
          <Pick v={a} on={setA} />
          <b>{full(A.total)}원</b>
        </div>
        <Icon name="arrowR" size={20} />
        <div>
          <Pick v={b} on={setB} />
          <b>{full(B.total)}원</b>
        </div>
        <div className="df">
          <span>차이</span>
          <b>{diffText(B.total - A.total)}</b>
        </div>
      </div>
      <div className="row">
        <span className="sm mut">
          {(['추가', '빠짐', '변경'] as const).map((k) => `${k} ${rows.filter((r) => kind(r) === k).length}`).join(' · ')}
        </span>
        <span className="grow" />
        <label className="lk-dl-ck">
          <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />
          같은 항목도 보기
        </label>
      </div>
      {!shown.length && <Empty>두 차수의 항목이 같아요.</Empty>}
      <div className="lk-dl-picks tall">
        {spaces.map((s) => (
          <div key={s} className="g">
            <div className="hd">
              <b>{s}</b>
            </div>
            {shown
              .filter((r) => (r.b ?? r.a)!.space === s)
              .map((r) => {
                const l = (r.b ?? r.a)!;
                const k = kind(r);
                return (
                  <div key={r.k} className={`it ${k === '빠짐' ? 'out' : ''}`}>
                    <span>
                      {k && <span className={`tag ${k === '추가' ? 'grn' : k === '빠짐' ? 'red' : 'yel'}`}>{k}</span>} <b>{l.name}</b>
                      <small>{k === '변경' && r.a && r.b ? `${spec(r.a)} → ${spec(r.b)}` : `${l.trade} · ${spec(l)}`}</small>
                    </span>
                    <span className="amt">{k ? diffText(v(r.b) - v(r.a)) : `${full(v(l))}원`}</span>
                  </div>
                );
              })}
          </div>
        ))}
      </div>
    </Modal>
  );
}

interface Guide {
  consult: { id: string; trade: string | null; text: string; at: string; by: string }[];
  past: { trade: string; project: string; text: string; tags: string[]; at: string }[];
  pastHidden: boolean;
}
/** 견적을 쓰면서 옆에 두고 보는 서랍: 견적상담 메모 + 지난 현장 정산에서 남긴 공정 메모 */
export function GuideDrawer({ pid, trade, onClose }: { pid: string; trade: string | null; onClose: () => void }) {
  const dot = useTradeColor();
  const [g, set] = useState<Guide | null>(null);
  const [pick, setPick] = useState<string>('');
  useEffect(() => {
    api<Guide>(`deal/${pid}/guide`)
      .then(set)
      .catch((e: Error) => toast(e.message));
  }, [pid]);
  // 고치는 줄의 공정이 바뀌면 그 공정 메모를 먼저 보여 준다
  useEffect(() => {
    if (trade && g && [...g.consult, ...g.past].some((m) => m.trade === trade)) setPick(trade);
  }, [trade, g]);
  const trades = g ? [...new Set([...g.consult.map((m) => m.trade ?? '공정 미지정'), ...g.past.map((m) => m.trade)])] : [];
  const ok = (t: string | null) => !pick || (t ?? '공정 미지정') === pick;
  return (
    <aside className="lk-dl-drawer" aria-label="견적 가이드">
      <header>
        <h3>견적 가이드</h3>
        <span className="grow" />
        <button className="btn sm ghost" aria-label="가이드 닫기" onClick={onClose}>
          <Icon name="x" size={18} />
        </button>
      </header>
      {!g ? (
        <Empty>불러오는 중…</Empty>
      ) : !trades.length ? (
        <Empty>아직 메모가 없어요. 상담 탭의 견적상담이나 정산 탭의 공정 메모에 적으면 여기에 모여요.</Empty>
      ) : (
        <>
          <div className="lk-chips">
            <button className={`chip ${pick ? '' : 'on'}`} aria-pressed={!pick} onClick={() => setPick('')}>
              전체
            </button>
            {trades.map((t) => (
              <button key={t} className={`chip ${pick === t ? 'on' : ''}`} aria-pressed={pick === t} onClick={() => setPick(t)}>
                {t}
              </button>
            ))}
          </div>
          <h4>이번 상담에서</h4>
          {g.consult.filter((m) => ok(m.trade)).map((m) => (
            <article key={m.id}>
              <b>
                <i className="dot" style={{ background: m.trade ? dot(m.trade) : 'var(--cool-300)' }} />
                {m.trade ?? '공정 미지정'}
              </b>
              <p>{m.text}</p>
              <small>
                {m.by} · {md(m.at)}
              </small>
            </article>
          ))}
          {!g.consult.some((m) => ok(m.trade)) && <p className="sm mut">적어 둔 상담 메모가 없어요.</p>}
          <h4>지난 현장 정산에서</h4>
          {g.past.filter((m) => ok(m.trade)).map((m, i) => (
            <article key={i}>
              <b>
                <i className="dot" style={{ background: dot(m.trade) }} />
                {m.trade}
              </b>
              <p>{m.text}</p>
              {m.tags.length > 0 && <small>{m.tags.join(' · ')}</small>}
              <small>
                {m.project} · {md(m.at)}
              </small>
            </article>
          ))}
          {!g.past.some((m) => ok(m.trade)) && <p className="sm mut">{g.pastHidden ? '정산 권한이 있어야 볼 수 있어요.' : '남겨 둔 정산 메모가 없어요.'}</p>}
        </>
      )}
    </aside>
  );
}

interface PastQuote {
  id: string;
  no: string;
  version: number;
  title: string;
  date: string;
  state: DealEstimateState;
  total: number;
  areaPyeong: number | null;
}
/** 지난 견적에서 줄을 골라 지금 견적에 넣는다 */
export function PastQuotes({ pid, current, onApply, onClose }: { pid: string; current: string; onApply: (lines: PickedLine[]) => void; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [list, set] = useState<PastQuote[] | null>(null);
  const [est, setEst] = useState<Estimate | null>(null);
  const [off, setOff] = useState<Set<string>>(new Set());
  useEffect(() => {
    const t = setTimeout(
      () =>
        api<PastQuote[]>(`deal/${pid}/quotes/past?q=${encodeURIComponent(q.trim())}`)
          .then((r) => set(r.filter((x) => x.id !== current)))
          .catch((e: Error) => toast(e.message)),
      q ? 250 : 0,
    );
    return () => clearTimeout(t);
  }, [pid, q, current]);
  const lines = (est?.items ?? []).filter((i) => i.space !== FEE_SPACE);
  const k = (i: EstimateItem, n: number) => i.id ?? String(n);
  const picked = lines.filter((l, n) => !off.has(k(l, n)));
  const spaces = [...new Set(lines.map((l) => l.space))];
  const flip = (ids: string[], on: boolean) =>
    setOff((s) => {
      const n = new Set(s);
      for (const i of ids) if (on) n.delete(i);
        else n.add(i);
      return n;
    });
  return (
    <Modal
      title={est ? est.title : '지난 견적에서 가져오기'}
      onClose={onClose}
      foot={
        est && (
          <>
            <button className="btn ghost" onClick={() => setEst(null)}>
              다른 견적 고르기
            </button>
            <span className="grow" />
            <button className="btn acc" disabled={!picked.length} onClick={() => onApply(picked.map(({ id: _id, ...l }) => l as PickedLine))}>
              {picked.length}줄 넣기
            </button>
          </>
        )
      }
    >
      {!est ? (
        <>
          <input type="search" data-guard-skip value={q} onChange={(e) => setQ(e.target.value)} placeholder="공사명 · 견적 번호 · 고객" aria-label="지난 견적 찾기" />
          {!list ? (
            <Empty>불러오는 중…</Empty>
          ) : !list.length ? (
            <Empty>찾는 견적이 없어요.</Empty>
          ) : (
            <div className="lk-dl-picks">
              <div className="g">
                {list.map((x) => (
                  <button
                    key={x.id}
                    className="it"
                    onClick={() =>
                      api<Estimate>(`estimates/${x.id}`)
                        .then((e) => (setOff(new Set()), setEst(e)))
                        .catch((e: Error) => toast(e.message))
                    }
                  >
                    <span>
                      {x.title}
                      <small>{[x.no, `${x.version}차`, md(x.date), x.areaPyeong && `${x.areaPyeong}평`, DEAL_ESTIMATE_STATES[x.state]].filter(Boolean).join(' · ')}</small>
                    </span>
                    <span className="amt">{full(x.total)}원</span>
                    <Icon name="chevR" size={16} />
                  </button>
                ))}
              </div>
            </div>
          )}
        </>
      ) : (
        <>
          <p className="sm mut">수량과 단가가 그대로 들어가요. 넣은 뒤 지금 현장에 맞게 고쳐 주세요.</p>
          <div className="lk-dl-picks">
            {spaces.map((s) => {
              const ls = lines.map((l, n) => ({ l, id: k(l, n) })).filter((x) => x.l.space === s);
              const n = ls.filter((x) => !off.has(x.id)).length;
              return (
                <div key={s} className="g">
                  <div className="hd">
                    <label>
                      <input type="checkbox" checked={n === ls.length} ref={(el) => void (el && (el.indeterminate = n > 0 && n < ls.length))} onChange={(e) => flip(ls.map((x) => x.id), e.target.checked)} />
                      <b>{s}</b>
                    </label>
                  </div>
                  {ls.map(({ l, id }) => (
                    <label key={id} className="it">
                      <input type="checkbox" checked={!off.has(id)} onChange={(e) => flip([id], e.target.checked)} />
                      <span>
                        {l.name}
                        <small>{[l.trade, l.spec, `${l.qty}${l.unit} × ${full(l.price)}`].filter(Boolean).join(' · ')}</small>
                      </span>
                      <span className="amt">{full(lineAmount(l))}</span>
                    </label>
                  ))}
                </div>
              );
            })}
          </div>
        </>
      )}
    </Modal>
  );
}

/** 견적 엑셀. 원가는 넣지 않는다 */
export function quoteXlsx(name: string, items: Pick<EstimateItem, 'space' | 'trade' | 'name' | 'spec' | 'unit' | 'qty' | 'price'>[], t: { sale: number; discount: number; cut: number; supply: number; vat: number; total: number }) {
  download(
    writeXlsx([
      {
        name: '견적',
        widths: [12, 14, 28, 24, 8, 8, 12, 14],
        rows: [
          ['공간', '공정', '품명', '규격', '단위', '수량', '단가', '금액'],
          ...items.map((i) => [i.space, i.trade, i.name, i.spec, i.unit, i.qty, i.price, lineAmount(i)]),
          [],
          ...([['공사금액', t.sale], ['할인', -t.discount], ['단수 조정', -t.cut], ['공급가', t.supply], ['부가세', t.vat], ['합계', t.total]] as [string, number][]).filter(([l, v]) => v || !['할인', '단수 조정'].includes(l)).map(([l, v]) => [l, null, null, null, null, null, null, v]),
        ],
      },
    ]),
    `${name}.xlsx`,
  );
}
