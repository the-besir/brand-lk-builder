'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { SETTLE_OVER_TAGS } from '@the-besir/shared';
import { Icon, toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { full } from './interior';
import { Dlg, KindTag, Meter, MoneyInput, PayButton, PayTag, Stat, W, amountOf, md, openPrint, type PrintSection, type SpendList, type SpendRow } from './spend-lib';

/* ───────── 지출 목록 창 (정산 · 손익보고에서 금액을 누르면) ───────── */

/** 조건에 맞는 지출을 모아 보고, 그 자리에서 결제 확인까지 한다 */
export function SpendListDlg({ title, query, filter, write, onClose }: { title: string; query: Record<string, string>; filter?: (r: SpendRow) => boolean; write: boolean; onClose: (changed: boolean) => void }) {
  const [rows, setRows] = useState<SpendRow[] | null>(null);
  const [changed, setChanged] = useState(false);
  const [busy, setBusy] = useState(false);
  const qs = new URLSearchParams({ ...query, limit: '5000' }).toString();
  useEffect(() => {
    let live = true;
    api<SpendList>(`spend/list?${qs}`)
      .then((r) => live && setRows(r.rows.filter((x) => x.status !== 'REQUESTED')))
      .catch((e: Error) => toast(e.message));
    return () => {
      live = false;
    };
  }, [qs]);
  const list = (rows ?? []).filter((r) => !filter || filter(r));
  const sum = (l: SpendRow[]) => l.reduce((a, r) => a + (r.signed ?? 0), 0);
  const wait = list.filter((r) => !r.paid);
  const pay = async (ids: string[], paid: boolean) => {
    setBusy(true);
    try {
      for (let i = 0; i < ids.length; i += 300) await api('spend/paid', { body: { ids: ids.slice(i, i + 300), paid } });
      setRows((x) => (x ?? []).map((r) => (ids.includes(r.id) ? { ...r, paid, status: paid ? 'PAID' : r.status === 'PAID' ? 'RECEIVED' : r.status } : r)));
      setChanged(true);
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dlg
      wide
      title={title}
      sub={rows ? `${list.length}건 · 합계 ${W(sum(list))}` : undefined}
      onClose={() => onClose(changed)}
      foot={
        wait.length > 0 && write ? (
          <>
            <span className="sm mut grow">미지급 {wait.length}건</span>
            <button
              className="btn on"
              disabled={busy}
              onClick={() => {
                if (confirm(`미지급 ${wait.length}건 · ${W(sum(wait))}을 모두 지급 확인으로 바꿀까요?`))
                  void pay(
                    wait.map((r) => r.id),
                    true,
                  );
              }}
            >
              <Icon name="check" size={16} />
              모두 지급 확인
            </button>
          </>
        ) : undefined
      }
    >
      <div className="lk-sp-stats two">
        <Stat label="지급 확인" value={W(sum(list) - sum(wait))} />
        <Stat label="미지급" value={W(sum(wait))} tone={wait.length ? 'red' : undefined} />
      </div>
      {!rows ? (
        <p className="empty">불러오는 중이에요…</p>
      ) : !list.length ? (
        <p className="empty">해당하는 지출이 없어요.</p>
      ) : (
        <div className="lk-sp-mini">
          {list.map((r) => (
            <div key={r.id} className="it">
              <span className="d">{md(r.date)}</span>
              <span className="grow">
                <b>{r.item || r.payee || '내역 없음'}</b>
                <small>{[r.payee, r.project?.name ?? '사무실', r.trade].filter(Boolean).join(' · ')}</small>
              </span>
              <KindTag kind={r.kind} />
              <b className="amt">{W(r.signed)}</b>
              <PayTag paid={r.paid} />
              {write && <PayButton paid={r.paid} disabled={busy} onToggle={() => void pay([r.id], !r.paid)} />}
            </div>
          ))}
        </div>
      )}
    </Dlg>
  );
}

/* ───────── 현장 하나의 공정별 정산 ───────── */
interface TradeRow {
  trade: string;
  estimate: number;
  plan: number;
  planSet: boolean;
  spent: number;
  paid: number;
  unpaid: number;
  requested: number;
  count: number;
  diff: number;
  diffPct: number | null;
  planPct: number | null;
  over: number;
  note: { text: string; tags: string[]; at: string; byName: string } | null;
  guide: number;
}
export interface SiteSettle {
  id: string;
  name: string;
  basis: 'contract' | 'estimate' | 'draft' | 'none';
  estimateVersion: number | null;
  hasContract: boolean;
  contract: number;
  estimate: number;
  budget: number;
  spent: number;
  paidOut: number;
  unpaid: number;
  requested: number;
  left: number;
  progress: number | null;
  received: number;
  receivable: number;
  receivedPct: number | null;
  overCount: number;
  overSum: number;
  trades: TradeRow[];
  misc: { spent: number; count: number };
  labor: number;
  vat: { sales: number; purchase: number; rest: number; cashDiff: number; supplyDiff: number };
  rounds: { id: string; label: string; amount: number; due: string | null; paid: number; paidOn: string | null; state: string }[];
  forecast: { cost: number; profit: number; margin: number | null } | null;
}
const BASIS = { contract: '계약 금액', estimate: '계약한 견적', draft: '최근 견적(초안)', none: '기준 없음' };
const signed = (n: number) => `${n > 0 ? '+' : ''}${W(n)}`;
const p = (n: number | null) => (n == null ? '–' : `${n}%`);

const ROUND_STATE: Record<string, [string, string]> = { PAID: ['받음', 'grn'], OVERDUE: ['기한 지남', 'red'], PARTIAL: ['일부 받음', 'yel'] };

function printSite(d: SiteSettle, supply: boolean) {
  const sections: PrintSection[] = [
    {
      heading: '공정별 정산',
      note: supply ? '공급가액 기준' : '부가세 포함',
      head: ['공정', '견적', '실행가', '실지출', '실행가 대비', '견적과 차이', '지급 확인', '미지급', '초과 사유 · 메모'],
      right: [1, 2, 3, 4, 5, 6, 7],
      rows: [
        ...d.trades.map((t) => [t.trade, full(t.estimate), full(t.plan), full(t.spent), p(t.planPct), full(t.diff), full(t.paid), full(t.unpaid), [t.note?.tags.join(', '), t.note?.text].filter(Boolean).join(' · ')]),
        ...(d.misc.count ? [['공정 외 지출', '', '', full(d.misc.spent), '', '', '', '', '경비 등 공정에 붙지 않는 돈']] : []),
        ...(d.labor ? [['출근부 인건비', '', '', full(d.labor), '', '', full(d.labor), '', '']] : []),
      ],
      foot: ['총지출', full(d.estimate), full(d.trades.reduce((a, t) => a + t.plan, 0)), full(d.spent), '', '', full(d.paidOut), full(d.unpaid), ''],
    },
  ];
  if (d.rounds.length)
    sections.push({
      heading: '수금 회차',
      note: '부가세 포함',
      head: ['회차', '예정일', '금액', '받은 돈', '받은 날', '상태'],
      right: [2, 3],
      rows: d.rounds.map((r) => [r.label, r.due ?? '미정', full(r.amount), full(r.paid), r.paidOn ?? '', ROUND_STATE[r.state]?.[0] ?? '예정']),
    });
  sections.push({
    heading: '부가세 정산 (추정)',
    head: ['매출세액', '매입세액', '낼 부가세'],
    right: [0, 1, 2],
    rows: [[full(d.vat.sales), full(d.vat.purchase), full(d.vat.rest)]],
  });
  openPrint({
    title: `정산 내역서 · ${d.name}`,
    sub: `기준 ${BASIS[d.basis]} · ${new Date().toLocaleDateString('ko-KR')} 출력`,
    totals: [{ label: d.hasContract ? '계약 금액' : '예산', value: W(d.budget) }, { label: '실지출', value: W(d.spent) }, { label: '남은 돈', value: W(d.left) }, { label: '미지급', value: W(d.unpaid) }, ...(d.forecast ? [{ label: '예상 수익', value: `${W(d.forecast.profit)} (${p(d.forecast.margin)})` }] : [])],
    sections,
    note: '내부 보관용이에요. 부가세는 등록한 지출의 부가세 구분으로 어림한 값이라 신고 금액과 다를 수 있어요.',
  });
}

export function SiteSettleView({ d, supply, write, reload }: { d: SiteSettle; supply: boolean; write: boolean; reload: () => void }) {
  const [list, setList] = useState<{ title: string; query: Record<string, string>; filter?: (r: SpendRow) => boolean } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const misc = (r: SpendRow) => r.kind === '경비' || !r.trade;
  const show = (t?: TradeRow) => setList(t ? { title: `${t.trade} 지출`, query: { projectId: d.id, trade: t.trade }, filter: (r) => !misc(r) } : { title: '공정 외 지출', query: { projectId: d.id }, filter: misc });
  const paidMisc = d.paidOut - d.labor - d.trades.reduce((a, t) => a + t.paid, 0);

  return (
    <div className="lk-sp lk-sp-settle">
      <div className="lk-sp-stats">
        <Stat label={d.hasContract ? '계약 금액' : `예산 (${BASIS[d.basis]})`} value={W(d.budget)} />
        <Stat label="실지출" value={W(d.spent)} sub={d.progress == null ? undefined : `예산의 ${d.progress}%`} />
        <Stat label="남은 돈" value={W(d.left)} tone={d.left < 0 ? 'red' : undefined} />
        <Stat label="미지급" value={W(d.unpaid)} sub={d.requested ? `발주 요청 ${W(d.requested)} 별도` : undefined} />
        {d.forecast && (
          <>
            <Stat label="예상 원가" value={W(d.forecast.cost)} sub="실행가와 실지출 중 큰 쪽" />
            <Stat label="예상 수익" value={W(d.forecast.profit)} sub={`수익률 ${p(d.forecast.margin)}`} tone={d.forecast.profit < 0 ? 'red' : 'grn'} />
          </>
        )}
      </div>

      <section className="lk-sp-panel">
        <header>
          <h3>공정별 정산</h3>
          <span className="sm mut">
            기준 {BASIS[d.basis]}
            {d.estimateVersion ? ` · 견적 v${d.estimateVersion}` : ''}
          </span>
          <span className="grow" />
          <button className="btn sm" onClick={() => printSite(d, supply)}>
            <Icon name="printer" size={16} />
            정산 내역서 인쇄
          </button>
        </header>
        {!d.trades.length && <p className="empty">견적이나 지출이 들어오면 공정별로 모아 보여 드려요.</p>}
        <div className="lk-sp-trades">
          {d.trades.map((t) => (
            <TradeCard key={t.trade} t={t} projectId={d.id} open={open === t.trade} onOpen={() => setOpen(open === t.trade ? null : t.trade)} write={write} supply={supply} onList={() => show(t)} reload={reload} />
          ))}
          {d.misc.count > 0 && (
            <article className="lk-sp-tc flat">
              <div className="hd">
                <b>공정 외 지출</b>
                <span className="xs mut">경비처럼 공정에 붙지 않는 돈 · {d.misc.count}건</span>
              </div>
              <div className="nums">
                <Num label="실지출" onClick={() => show()}>
                  {W(d.misc.spent)}
                </Num>
                <Num label="지급 확인">{W(paidMisc)}</Num>
                <Num label="미지급" red={d.misc.spent - paidMisc > 0}>
                  {W(d.misc.spent - paidMisc)}
                </Num>
              </div>
            </article>
          )}
          {d.labor > 0 && (
            <article className="lk-sp-tc flat">
              <div className="hd">
                <b>출근부 인건비</b>
                <span className="xs mut">현장 출근부에 적은 일당</span>
              </div>
              <div className="nums">
                <Num label="실지출">{W(d.labor)}</Num>
              </div>
            </article>
          )}
        </div>
        <div className="lk-sp-total">
          <span>총지출</span>
          <b>{W(d.spent)}</b>
          <span className="sm">
            지급 확인 {W(d.paidOut)} · 미지급 {W(d.unpaid)}
          </span>
        </div>
      </section>

      <div className="lk-sp-duo">
        <section className="lk-sp-panel">
          <header>
            <h3>수금 회차</h3>
            <span className="grow" />
            <Link className="btn sm" href={`/proj/${d.id}?tab=pay`}>
              수금 탭 열기
            </Link>
          </header>
          {!d.rounds.length && <p className="empty">정해 둔 수금 회차가 없어요.</p>}
          <div className="lk-sp-mini">
            {d.rounds.map((r) => {
              const [label, tone] = ROUND_STATE[r.state] ?? ['예정', ''];
              return (
                <div key={r.id} className="it">
                  <span className="grow">
                    <b>{r.label}</b>
                    <small>{r.paidOn ? `${r.paidOn} 받음` : r.due ? `${r.due} 예정` : '예정일 없음'}</small>
                  </span>
                  <span className="amt">
                    <b>{W(r.amount)}</b>
                    {r.paid > 0 && r.paid < r.amount && <small>{W(r.paid)} 받음</small>}
                  </span>
                  <span className={`tag ${tone}`}>
                    {r.state === 'PAID' && <Icon name="check" size={12} />}
                    {label}
                  </span>
                </div>
              );
            })}
          </div>
          <p className="sm mut">
            받은 돈 {W(d.received)}
            {d.receivedPct != null ? ` (${d.receivedPct}%)` : ''} · 받을 돈 {W(d.receivable)}
          </p>
        </section>
        <section className="lk-sp-panel">
          <header>
            <h3>부가세 정산</h3>
            <span className="sm mut">추정</span>
          </header>
          <dl className="lk-sp-dl">
            <div>
              <dt>매출세액</dt>
              <dd>{W(d.vat.sales)}</dd>
            </div>
            <div>
              <dt>매입세액</dt>
              <dd>{W(d.vat.purchase)}</dd>
            </div>
            <div className="strong">
              <dt>{d.vat.rest < 0 ? '돌려받을 부가세' : '낼 부가세'}</dt>
              <dd>{W(Math.abs(d.vat.rest))}</dd>
            </div>
            {d.forecast && (
              <>
                <div>
                  <dt>현금으로 남는 돈</dt>
                  <dd>{W(d.vat.cashDiff)}</dd>
                </div>
                <div>
                  <dt>공급가로 남는 돈</dt>
                  <dd>{W(d.vat.supplyDiff)}</dd>
                </div>
              </>
            )}
          </dl>
          <p className="xs mut">부가세 포함으로 적은 지출만 매입세액으로 셈했어요.{d.forecast ? ' 두 남는 돈의 차이가 부가세라 서로 다른 것이 맞아요.' : ''}</p>
        </section>
      </div>
      {list && (
        <SpendListDlg
          {...list}
          write={write}
          onClose={(changed) => {
            setList(null);
            if (changed) reload();
          }}
        />
      )}
    </div>
  );
}

function Num({ label, children, red, onClick }: { label: string; children: ReactNode; red?: boolean; onClick?: () => void }) {
  const C = onClick ? 'button' : 'span';
  return (
    <C className={`num ${red ? 'red' : ''}`} {...(onClick ? { type: 'button' as const, onClick } : {})}>
      <small>{label}</small>
      <b>
        {children}
        {onClick && <Icon name="chevR" size={14} />}
      </b>
    </C>
  );
}

function TradeCard({ t, projectId, open, onOpen, write, supply, onList, reload }: { t: TradeRow; projectId: string; open: boolean; onOpen: () => void; write: boolean; supply: boolean; onList: () => void; reload: () => void }) {
  const [plan, setPlan] = useState(t.planSet ? full(t.plan) : '');
  const [text, setText] = useState(t.note?.text ?? '');
  const [tags, setTags] = useState<string[]>(t.note?.tags ?? []);
  const [busy, setBusy] = useState(false);
  const over = (t.planPct ?? 0) > 100;
  const edit = write && !supply;
  const put = async (what: 'plan' | 'note', body: object) => {
    setBusy(true);
    try {
      await api(`spend/settle/${projectId}/${what}`, { method: 'PUT', body: { trade: t.trade, ...body } });
      toast('저장했어요.');
      reload();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <article className={`lk-sp-tc ${over || t.over > 0 ? 'over' : ''}`}>
      <button type="button" className="hd" aria-expanded={open} onClick={onOpen}>
        <b>{t.trade}</b>
        {over && <span className="tag red">실행가 초과</span>}
        {t.over > 0 && <span className="tag red">견적보다 {W(t.over)} 더 씀</span>}
        {t.note?.tags.map((x) => (
          <span key={x} className="tag">
            {x}
          </span>
        ))}
        {t.note?.text && <span className="xs mut memo">{t.note.text}</span>}
        <span className="grow" />
        <Icon name="chevD" size={16} className={open ? 'flip' : ''} />
      </button>
      <div className="gauge">
        <Meter pct={t.planPct} label={`실행가 대비 ${p(t.planPct)}`} />
        <span className={`sm ${over ? 'red' : 'mut'}`}>{t.plan ? `실행가 대비 ${p(t.planPct)}` : '실행가 없음'}</span>
      </div>
      <div className="nums">
        <Num label="견적">{W(t.estimate)}</Num>
        <Num label={t.planSet ? '실행가 (직접 적음)' : '실행가'}>{W(t.plan)}</Num>
        <Num label={`실지출 ${t.count}건`} onClick={onList}>
          {W(t.spent)}
        </Num>
        <Num label="견적과 차이" red={t.diff < 0}>
          {signed(t.diff)}
          {t.diffPct != null && <em>{t.diffPct}%</em>}
        </Num>
        <Num label="지급 확인">{W(t.paid)}</Num>
        <Num label="미지급" red={t.unpaid > 0} onClick={t.unpaid > 0 ? onList : undefined}>
          {W(t.unpaid)}
        </Num>
      </div>
      {open && (
        <div className="ed">
          {t.requested > 0 && <p className="sm mut">아직 승인 전인 발주 요청이 {W(t.requested)} 있어요. 실지출에는 넣지 않았어요.</p>}
          {t.guide > 0 && <p className="sm mut">다른 현장에서 이 공정에 남긴 메모가 {t.guide}건 있어요. 견적을 쓸 때 참고하세요.</p>}
          {supply && write && <p className="sm mut">실행가와 메모는 공급가액 기준을 끄고 고칠 수 있어요.</p>}
          {edit && (
            <>
              <div className="ln">
                <label>실행가</label>
                <MoneyInput value={plan} onChange={setPlan} ariaLabel={`${t.trade} 실행가`} placeholder={full(t.plan) || '0'} calc />
                <button className="btn sm" disabled={busy || !plan || amountOf(plan) === (t.planSet ? t.plan : -1)} onClick={() => put('plan', { amount: amountOf(plan) })}>
                  저장
                </button>
                {t.planSet && (
                  <button className="btn sm ghost" disabled={busy} onClick={() => (setPlan(''), void put('plan', { amount: null }))}>
                    견적 원가로 되돌리기
                  </button>
                )}
              </div>
              <div className="ln">
                <label>초과 사유</label>
                {SETTLE_OVER_TAGS.map((x) => (
                  <button key={x} type="button" className={`chip ${tags.includes(x) ? 'on' : ''}`} aria-pressed={tags.includes(x)} onClick={() => setTags((a) => (a.includes(x) ? a.filter((y) => y !== x) : [...a, x]))}>
                    {x}
                  </button>
                ))}
              </div>
              <div className="ln">
                <label>메모</label>
                <input value={text} maxLength={500} placeholder="왜 더 들었는지, 다음 견적에 남길 말" onChange={(e) => setText(e.target.value)} />
                <button className="btn sm" disabled={busy || (text === (t.note?.text ?? '') && tags.join() === (t.note?.tags ?? []).join())} onClick={() => put('note', { text, tags })}>
                  저장
                </button>
              </div>
            </>
          )}
          {t.note && (
            <p className="xs mut">
              {t.note.byName} · {t.note.at.slice(0, 10)}에 남김
            </p>
          )}
        </div>
      )}
    </article>
  );
}

/* ───────── 계약 금액 채우기 ───────── */
export function ContractFillDlg({ rows, onClose }: { rows: { id: string; name: string; estimate: number }[]; onClose: (changed: boolean) => void }) {
  const [v, setV] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const save = useCallback(async () => {
    const todo = Object.entries(v).filter(([, x]) => amountOf(x) > 0);
    if (!todo.length) return toast('금액을 하나 이상 적어 주세요.');
    setBusy(true);
    let done = 0;
    try {
      for (const [id, x] of todo) {
        await api(`projects/${id}`, { method: 'PATCH', body: { contractAmount: amountOf(x) } });
        done++;
      }
      toast(`${done}곳의 계약 금액을 채웠어요.`);
      onClose(true);
    } catch (e) {
      toast(`${done ? `${done}곳은 저장했어요. ` : ''}${(e as Error).message}`);
      if (done) onClose(true);
    } finally {
      setBusy(false);
    }
  }, [v, onClose]);
  return (
    <Dlg
      title="계약 금액 채우기"
      sub="부가세 포함 금액으로 적어요. 비워 둔 곳은 그대로 둬요."
      onClose={() => onClose(false)}
      foot={
        <>
          <span className="grow" />
          <button className="btn acc" disabled={busy} onClick={save}>
            저장
          </button>
        </>
      }
    >
      <div className="lk-sp-mini">
        {rows.map((r) => (
          <div key={r.id} className="it">
            <span className="grow">
              <b>{r.name}</b>
              {r.estimate > 0 && (
                <button type="button" className="lk-sp-link" onClick={() => setV((x) => ({ ...x, [r.id]: full(r.estimate) }))}>
                  견적 {W(r.estimate)} 넣기
                </button>
              )}
            </span>
            <span className="fill">
              <MoneyInput value={v[r.id] ?? ''} onChange={(x) => setV((o) => ({ ...o, [r.id]: x }))} ariaLabel={`${r.name} 계약 금액`} placeholder="계약 금액" />
            </span>
          </div>
        ))}
      </div>
    </Dlg>
  );
}
