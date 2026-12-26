'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { PURCHASE_EVIDENCE, SALES_EVIDENCE } from '@the-besir/shared';
import { Icon, toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { full } from './interior';
import { Check, Dlg, Meter, Stat, W, copyText, kindLabel, md, monthEnd, openPrint, signedW, type PrintSection } from './spend-lib';
import { ContractFillDlg, SpendListDlg } from './spend-settle';
import { download, writeXlsx, type Sheet } from './spend-xlsx';

type Hold = {
  name: string;
  count: number;
  gross: number;
  tax: number;
  net: number;
};
type Mix = { key: string; amount: number };
type Ref = { id: string; name: string; spent: number };
type Done = Ref & { contract: number; profit: number; margin: number | null };
type Row = Ref & {
  state: string;
  budget: number;
  contract: number;
  left: number;
  overCount: number;
  progress: number | null;
  received: number;
  receivedPct: number | null;
  receivable: number;
  unpaid: number;
  estimate: number;
  hasContract: boolean;
  overSum: number;
  overdueRounds: number;
  startDate: string | null;
  doneDate: string | null;
  manager?: { name: string } | null;
};
export type Settlement = {
  rows: Row[];
  summary: {
    sites: number;
    contract: number;
    spent: number;
    left: number;
    overSites: number;
    overSum: number;
    receivable: number;
    overdueSites: number;
    noContract: number;
  };
  counts: { IN_PROGRESS: number; COMPLETED: number; PLANNED: number };
  /** 원가 열람 권한이 없으면 오지 않는다 */
  done: null | {
    profit: number;
    margin: number | null;
    count: number;
    managers: {
      name: string;
      profit: number;
      contract: number;
      spent: number;
      margin: number | null;
      sites: Ref[];
    }[];
    excluded: { id: string; name: string; why: string }[];
  };
  tradeStats: Record<
    string,
    {
      trade: string;
      pct: number;
      sites: number;
      estimate: number;
      spent: number;
      over: (Ref & { estimate: number })[];
    }[]
  >;
};
export type Ledger = {
  cards: {
    basis: string;
    sales: number;
    received: number;
    other: number;
    spend: number;
    profit: number;
    diff: number;
    unpaid: number;
    unpaidVendors: number;
    unpaidCount: number;
    receivable: number;
  };
  months: {
    month: string;
    received: number;
    receivable: number;
    other: number;
    total: number;
    diff: number;
    unpaid: number;
    site: number;
    office: number;
    material: number;
    labor: number;
    outsource: number;
    vat: number;
    count: number;
  }[];
  vendors: {
    key: string;
    name: string;
    kind: string | null;
    count: number;
    total: number;
    paid: number;
    vat: number;
    unpaid: number;
  }[];
  vat: { sales: number; purchase: number; due: number };
  kinds: Mix[];
  vatMix: Mix[];
  noDue: number;
  overdue: {
    id: string;
    project: string;
    projectId: string;
    label: string;
    due: string;
    remaining: number;
    late: number;
  }[];
  book: {
    id: string;
    date: string;
    project: string;
    kind: string;
    trade: string;
    item: string;
    amount: number;
    payee: string;
    vat: number;
    paid: boolean;
    method: string;
  }[];
  receipts: {
    date: string;
    project: string;
    label: string;
    amount: number;
    method: string;
    evidence: string;
  }[];
  hold33: Hold[];
  hold09: Hold[];
  attendance: { project: string; worker: string; days: number; pay: number }[];
  years: {
    year: string;
    received: number;
    other: number;
    spend: number;
    diff: number;
  }[];
  doneSites: Done[];
};
const pct = (n: number | null) => (n == null ? '–' : `${n}%`);
export const evidenceLabel = (v: string | null) => (v ? ((SALES_EVIDENCE as Record<string, string>)[v] ?? (PURCHASE_EVIDENCE as Record<string, string>)[v] ?? v) : '');
const monthLabel = (ym: string) => `${ym.slice(0, 4)}년 ${Number(ym.slice(5, 7))}월`;

function exportFile(name: string, sheets: Sheet[], supply: boolean) {
  download(writeXlsx(sheets), `${name}-${supply ? '공급가' : '부가세포함'}.xlsx`);
}

/* ───────── 현장 정산 ───────── */
const STATES = [
  ['', '전체'],
  ['IN_PROGRESS', '진행중'],
  ['COMPLETED', '완료'],
  ['PLANNED', '예정'],
] as const;
const STATE_NAME: Record<string, string> = { IN_PROGRESS: '진행중', HALTED: '중단', COMPLETED: '완료', PLANNED: '예정' };

export function SettlementReport({ data: d, q, supply, period, write, reload }: { data: Settlement; q: string; supply: boolean; period: string; write: boolean; reload: () => void }) {
  const [state, pick] = useState('');
  const [only, setOnly] = useState<'' | 'over' | 'due' | 'late' | 'none'>('');
  const [range, setRange] = useState('m6');
  const [fill, setFill] = useState(false);
  const s = d.summary;
  const word = q.trim().toLowerCase();
  const rows = d.rows.filter((r) => (!state || r.state === state || (state === 'IN_PROGRESS' && r.state === 'HALTED')) && (!only || (only === 'over' ? r.overCount > 0 : only === 'due' ? r.receivable > 0 : only === 'late' ? r.overdueRounds > 0 : !r.hasContract)) && (!word || [r.name, r.manager?.name].join(' ').toLowerCase().includes(word)));
  const toggle = (k: typeof only) => setOnly(only === k ? '' : k);
  const none = d.rows.filter((r) => !r.hasContract);
  const head = ['현장', '상태', '착공일', '담당자', '계약', '예산', '실지출', '남은 돈', '수금', '미수', '미지급'];
  const line = (r: Row) => [r.name, STATE_NAME[r.state] ?? r.state, r.startDate ?? '', r.manager?.name ?? '', r.contract, r.budget, r.spent, r.left, r.received, r.receivable, r.unpaid];
  const print = () => {
    const sum = (k: 'contract' | 'budget' | 'spent' | 'left' | 'received' | 'receivable' | 'unpaid') => full(rows.reduce((a, r) => a + r[k], 0));
    openPrint({
      title: '현장 결산',
      sub: `${period} · ${supply ? '공급가액 기준' : '부가세 포함'} · ${rows.length}곳`,
      sections: [
        {
          heading: '현장별 정산',
          head,
          right: [4, 5, 6, 7, 8, 9, 10],
          rows: rows.map((r) => line(r).map((v) => (typeof v === 'number' ? full(v) : v))),
          foot: ['합계', '', '', '', sum('contract'), sum('budget'), sum('spent'), sum('left'), sum('received'), sum('receivable'), sum('unpaid')],
        },
        ...(d.done?.managers.length
          ? [
              {
                heading: '완료 현장 담당자별',
                head: ['담당자', '현장', '계약', '지출', '이익', '마진'],
                right: [1, 2, 3, 4, 5],
                rows: d.done.managers.map((m) => [m.name, `${m.sites.length}곳`, full(m.contract), full(m.spent), full(m.profit), pct(m.margin)]),
              },
            ]
          : []),
      ],
    });
  };
  const stats = d.tradeStats[range] ?? [];
  const top = Math.max(1, ...stats.flatMap((t) => [t.estimate, t.spent]));
  return (
    <div className="lk-sp">
      <div className="lk-sp-stats">
        <Stat label={`총도급액 · ${s.sites}곳`} value={W(s.contract)} />
        <Stat label="실지출" value={W(s.spent)} />
        <Stat label="남은 돈" value={W(s.left)} tone={s.left < 0 ? 'red' : undefined} />
        <Stat label={`견적 초과 · ${s.overSites}곳`} value={W(s.overSum)} tone={s.overSites ? 'red' : undefined} on={only === 'over'} onClick={() => toggle('over')} />
        <Stat label="미수" value={W(s.receivable)} sub={s.overdueSites ? `회차 지난 미수 ${s.overdueSites}곳` : '기한 지난 회차 없음'} on={only === 'due'} onClick={() => toggle('due')} />
      </div>
      {s.noContract > 0 && (
        <div className="lk-sp-notice">
          <Icon name="info" size={16} />
          <span className="grow">계약 금액이 없는 현장이 {s.noContract}곳 있어요. 채우면 총도급액과 남은 돈에 같이 셈해요.</span>
          <button className="btn sm" onClick={() => toggle('none')}>
            {only === 'none' ? '모두 보기' : '골라 보기'}
          </button>
          {write && (
            <button className="btn sm" onClick={() => setFill(true)}>
              채우기
            </button>
          )}
        </div>
      )}
      <section className="lk-sp-panel">
        <header>
          <div className="seg" role="group" aria-label="현장 상태">
            {STATES.map(([k, l]) => (
              <button key={k} className={state === k ? 'on' : ''} onClick={() => pick(k)}>
                {l} {k ? d.counts[k] : d.rows.length}
              </button>
            ))}
          </div>
          {s.overdueSites > 0 && (
            <button className={`chip ${only === 'late' ? 'on' : ''}`} onClick={() => toggle('late')}>
              회차 지난 미수 {s.overdueSites}
            </button>
          )}
          <span className="grow" />
          <button className="btn sm" disabled={!rows.length} onClick={print}>
            <Icon name="printer" size={16} />
            인쇄
          </button>
          <button className="btn sm" disabled={!rows.length} onClick={() => exportFile('현장결산', [{ name: '현장결산', rows: [head, ...rows.map(line)] }], supply)}>
            <Icon name="download" size={16} />
            엑셀
          </button>
        </header>
        {!rows.length && <p className="empty">해당하는 현장이 없어요.</p>}
        <div className="lk-sp-sites">
          {rows.map((r) => (
            <Link key={r.id} href={`/proj/${r.id}?tab=settle`} className="lk-sp-site">
              <span className="nm">
                <b>{r.name}</b>
                <small>{[STATE_NAME[r.state] ?? r.state, r.startDate && `${r.startDate} 착공`, r.manager?.name].filter(Boolean).join(' · ')}</small>
              </span>
              <span className="use">
                <span className="ln">
                  <small>{r.hasContract ? '계약' : '예산'} 대비 지출</small>
                  <b className={(r.progress ?? 0) > 100 ? 'red' : ''}>{pct(r.progress)}</b>
                </span>
                <Meter pct={r.progress} />
                <small>
                  {W(r.spent)} / {W(r.budget)}
                </small>
              </span>
              <span className="use">
                <span className="ln">
                  <small>수금</small>
                  <b>{pct(r.receivedPct)}</b>
                </span>
                <Meter pct={Math.min(100, r.receivedPct ?? 0)} />
                <small className={r.overdueRounds ? 'red' : ''}>
                  미수 {W(r.receivable)}
                  {r.overdueRounds ? ` · 기한 지난 회차 ${r.overdueRounds}` : ''}
                </small>
              </span>
              <span className="left">
                <small>남은 돈</small>
                <b className={r.left < 0 ? 'red' : ''}>{W(r.left)}</b>
                {r.overCount > 0 && <small className="red">초과 공정 {r.overCount}</small>}
                {!r.hasContract && <small>계약 금액 없음</small>}
              </span>
              <Icon name="chevR" size={16} />
            </Link>
          ))}
        </div>
      </section>
      <div className="lk-sp-duo">
        {d.done && (
          <section className="lk-sp-panel">
            <header>
              <h3>완료 현장 손익</h3>
              <span className="sm mut">{d.done.count}곳</span>
            </header>
            <div className="lk-sp-stats two">
              <Stat label="이익" value={W(d.done.profit)} tone={d.done.profit < 0 ? 'red' : 'grn'} />
              <Stat label="마진" value={pct(d.done.margin)} />
            </div>
            {d.done.managers.map((m) => (
              <details key={m.name} className="lk-sp-fold">
                <summary>
                  <b>{m.name}</b>
                  <span className="mut">{m.sites.length}곳</span>
                  <span className="grow" />
                  <b>{W(m.profit)}</b>
                  <span className="mut">{pct(m.margin)}</span>
                </summary>
                {m.sites.map((r) => (
                  <Link className="lk-sp-kv" key={r.id} href={`/proj/${r.id}?tab=settle`}>
                    <span>{r.name}</span>
                    <span>지출 {W(r.spent)}</span>
                  </Link>
                ))}
              </details>
            ))}
            {!!d.done.excluded.length && (
              <details className="lk-sp-fold">
                <summary>
                  <span className="mut">셈에서 뺀 현장 {d.done.excluded.length}곳</span>
                </summary>
                {d.done.excluded.map((r) => (
                  <p className="lk-sp-kv" key={r.id}>
                    <span>{r.name}</span>
                    <span>{r.why}</span>
                  </p>
                ))}
              </details>
            )}
          </section>
        )}
        <section className="lk-sp-panel">
          <header>
            <h3>공정별 견적과 실지출</h3>
            <span className="grow" />
            <div className="seg" role="group" aria-label="공정 집계 기간">
              {(
                [
                  ['m6', '6개월'],
                  ['m12', '1년'],
                  ['all', '전체'],
                ] as const
              ).map(([k, l]) => (
                <button key={k} className={range === k ? 'on' : ''} onClick={() => setRange(k)}>
                  {l}
                </button>
              ))}
            </div>
          </header>
          <p className="lk-sp-legend">
            <i className="b" />
            견적
            <i className="a" />
            실지출 · 완료 현장만
          </p>
          {!stats.length && <p className="empty">비교할 완료 현장이 없어요.</p>}
          {stats.map((t) => (
            <details key={t.trade} className="lk-sp-fold bars">
              <summary>
                <b className="k">{t.trade}</b>
                <span className="pair">
                  <i className="b" style={{ width: `${(t.estimate / top) * 100}%` }} />
                  <i className={`a ${t.pct > 0 ? 'over' : ''}`} style={{ width: `${(t.spent / top) * 100}%` }} />
                </span>
                <b className={t.pct > 0 ? 'red' : ''}>
                  {t.pct > 0 ? '+' : ''}
                  {t.pct}%
                </b>
              </summary>
              <p className="lk-sp-kv">
                <span>{t.sites}곳 합계</span>
                <span>
                  견적 {W(t.estimate)} · 지출 {W(t.spent)}
                </span>
              </p>
              {t.over.map((r) => (
                <Link className="lk-sp-kv" key={r.id} href={`/proj/${r.id}?tab=settle`}>
                  <span>{r.name}</span>
                  <span className="red">{W(r.spent - r.estimate)} 초과</span>
                </Link>
              ))}
            </details>
          ))}
        </section>
      </div>
      {fill && (
        <ContractFillDlg
          rows={none}
          onClose={(ok) => {
            setFill(false);
            if (ok) reload();
          }}
        />
      )}
    </div>
  );
}

/* ───────── 손익 보고 ───────── */
interface InRow {
  key: string;
  src: string;
  date: string | null;
  title: string;
  label: string;
  amount: number;
  method: string | null;
  state: string;
}
/** 그 달에 받은 돈 */
function MonthInDlg({ ym, onClose }: { ym: string; onClose: () => void }) {
  const [rows, setRows] = useState<InRow[] | null>(null);
  useEffect(() => {
    api<{ rows: InRow[] }>(`spend/incomes?from=${ym}-01&to=${monthEnd(ym)}`)
      .then((r) => setRows(r.rows.filter((x) => x.state === '입금')))
      .catch((e: Error) => toast(e.message));
  }, [ym]);
  return (
    <Dlg title={`${monthLabel(ym)} 입금`} sub={rows ? `${rows.length}건 · ${W(rows.reduce((a, r) => a + r.amount, 0))}` : undefined} onClose={onClose}>
      {!rows ? (
        <p className="empty">불러오는 중이에요…</p>
      ) : !rows.length ? (
        <p className="empty">이 달에 받은 돈이 없어요.</p>
      ) : (
        <div className="lk-sp-mini">
          {rows.map((r) => (
            <div className="it" key={r.key}>
              <span className="d">{md(r.date)}</span>
              <span className="grow">
                <b>{r.title}</b>
                <small>{[r.label, r.method].filter(Boolean).join(' · ')}</small>
              </span>
              <b className="amt">{W(r.amount)}</b>
            </div>
          ))}
        </div>
      )}
    </Dlg>
  );
}

/** 하나를 이루는 몫을 한 줄 띠로 보여 준다 */
function Band({ list, label }: { list: Mix[]; label: string }) {
  const on = list.filter((r) => r.amount > 0);
  const sum = on.reduce((a, r) => a + r.amount, 0);
  if (!sum) return <p className="empty">아직 지출이 없어요.</p>;
  return (
    <div className="lk-sp-band">
      <div className="bar" role="img" aria-label={`${label}: ${on.map((r) => `${r.key} ${Math.round((r.amount / sum) * 100)}%`).join(', ')}`}>
        {on.map((r) => (
          <i key={r.key} className={`c${list.indexOf(r)}`} style={{ flexGrow: r.amount }} />
        ))}
      </div>
      <ul>
        {on.map((r) => (
          <li key={r.key}>
            <i className={`c${list.indexOf(r)}`} />
            <span>{r.key}</span>
            <b>{W(r.amount)}</b>
            <em>{Math.round((r.amount / sum) * 100)}%</em>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function LedgerReport({ data: d, q, supply, period, month, write, reload }: { data: Ledger; q: string; supply: boolean; period: string; month: (s: string) => void; write: boolean; reload: () => void }) {
  const [kind, setKind] = useState('');
  const [vendor, setVendor] = useState('');
  const [type, setType] = useState('');
  const [exclude, setExclude] = useState<string[]>([]);
  const [pack, setPack] = useState(false);
  const [dlg, setDlg] = useState<{ what: 'in' | 'unpaid' | 'office' | 'all'; ym: string } | null>(null);
  const [all, setAll] = useState(false);
  const c = d.cards;
  const word = q.trim().toLowerCase();
  const book = d.book.filter((r) => (!kind || kind === r.kind) && (!vendor || r.payee === vendor) && (!word || [r.item, r.payee, r.project, r.trade, r.kind].join(' ').toLowerCase().includes(word)));
  const vendors = d.vendors.filter((v) => (!type || v.kind === type) && (!word || v.name.toLowerCase().includes(word)));
  const hold = (name: string, list: Hold[]): Sheet => ({ name, rows: [['작업자', '건수', '세전', '공제', '실지급'], ...list.map((r) => [r.name, r.count, r.gross, r.tax, r.net])] });
  const sheets: Sheet[] = [
    {
      name: '매입장',
      rows: [['일자', '현장', '종류', '공정', '내역', '거래처', '금액', '세액 추정', '지급', '결제수단'], ...d.book.map((r) => [r.date, r.project, r.kind, r.trade, r.item, r.payee, r.amount, r.vat, r.paid ? '완료' : '대기', r.method])],
    },
    { name: '거래처별 합계', rows: [['거래처', '건수', '매입', '세액 추정', '지급', '미지급'], ...d.vendors.map((r) => [r.name, r.count, r.total, r.vat, r.paid, r.unpaid])] },
    hold('인건비 3.3%', d.hold33),
    hold('고용보험 0.9%', d.hold09),
    { name: '현장 출근부', rows: [['현장', '작업자', '공수', '인건비'], ...d.attendance.map((r) => [r.project, r.worker, r.days, r.pay])] },
    { name: '수금 내역', rows: [['일자', '현장', '회차', '금액', '방법', '증빙'], ...d.receipts.map((r) => [r.date, r.project, r.label, r.amount, r.method, evidenceLabel(r.evidence)])] },
  ];
  const selected = sheets.filter((s) => !exclude.includes(s.name));
  const base = supply ? '공급가액 기준' : '부가세 포함';
  /** 표 하나를 인쇄 문서의 묶음으로 */
  const section = (s: Sheet): PrintSection => {
    const [head, ...rows] = s.rows;
    const right = head.map((_, i) => i).filter((i) => rows.length > 0 && rows.every((r) => typeof r[i] === 'number'));
    return { heading: s.name, note: `${rows.length}건`, head: head.map(String), right, rows: rows.map((r) => r.map((v) => (typeof v === 'number' ? full(v) || '0' : (v ?? '')))) };
  };
  const summary = [
    { label: '매출', value: W(c.sales) },
    { label: '기타수입', value: W(c.other) },
    { label: '매입 · 지출', value: W(c.spend) },
    { label: '매출세액(추정)', value: W(d.vat.sales) },
    { label: '매입세액(추정)', value: W(d.vat.purchase) },
    { label: '예상 납부', value: W(d.vat.due) },
  ];
  const copy = () => {
    const h = (l: Hold[]) => `${l.length}명 · 세전 ${W(l.reduce((a, r) => a + r.gross, 0))} · 공제 ${W(l.reduce((a, r) => a + r.tax, 0))}`;
    void copyText([`[세무 자료 요약] ${period} (${base})`, ...summary.map((s) => `· ${s.label}: ${s.value}`), `· 매입 ${d.book.length}건, 거래처 ${d.vendors.length}곳`, d.hold33.length ? `· 3.3% 원천징수: ${h(d.hold33)}` : '', d.hold09.length ? `· 고용보험 0.9%: ${h(d.hold09)}` : '', '자세한 내역은 엑셀로 보내 드릴게요.'].filter(Boolean).join('\n'), '요약을 복사했어요. 카카오톡에 붙여 넣으세요.');
  };
  const print = () =>
    openPrint({
      title: '손익 보고',
      sub: `${period} · ${base}`,
      totals: [...summary.slice(0, 3), { label: '차액', value: W(c.diff) }, { label: '미지급', value: W(c.unpaid) }, { label: '받을 돈', value: W(c.receivable) }],
      sections: [
        { heading: '월별', head: ['월', '입금', '기타수입', '지출', '차액', '미지급', '받을 돈'], right: [1, 2, 3, 4, 5, 6], rows: d.months.map((r) => [r.month, full(r.received), full(r.other), full(r.total), full(r.diff), full(r.unpaid), full(r.receivable)]) },
        {
          ...section({ name: '거래처별 지급', rows: [['거래처', '건수', '매입', '세액 추정', '지급', '미지급'], ...vendors.map((r) => [r.name, r.count, r.total, r.vat, r.paid, r.unpaid])] }),
          foot: ['합계', String(vendors.reduce((a, r) => a + r.count, 0)), ...(['total', 'vat', 'paid', 'unpaid'] as const).map((k) => full(vendors.reduce((a, r) => a + r[k], 0)) || '0')],
        },
        ...(d.doneSites.length ? [{ heading: '완료 현장', head: ['현장', '계약', '지출', '이익', '마진'], right: [1, 2, 3, 4], rows: d.doneSites.map((r) => [r.name, full(r.contract), full(r.spent), full(r.profit), pct(r.margin)]) }] : []),
      ],
      note: '세액은 등록한 지출의 부가세 구분으로 어림한 값이에요.',
    });
  const max = Math.max(1, ...d.months.flatMap((r) => [r.received + r.other, r.total]));
  const ymax = Math.max(1, ...d.years.flatMap((r) => [r.received + r.other, r.spend]));
  const months = [...new Set(book.map((r) => r.date.slice(0, 7)))].sort().reverse();
  const vsum = (k: 'total' | 'paid' | 'unpaid') => vendors.reduce((a, v) => a + v[k], 0);
  return (
    <div className="lk-sp">
      <div className="lk-sp-stats">
        <Stat label="매출" value={W(c.sales)} sub={`입금 ${W(c.received)}`} />
        <Stat label="기타수입" value={W(c.other)} />
        <Stat label="매입 · 지출" value={W(c.spend)} />
        <Stat label="차액" value={W(c.diff)} tone={c.diff < 0 ? 'red' : undefined} />
        <Stat label="미지급" value={W(c.unpaid)} sub={`${c.unpaidVendors}곳 · ${c.unpaidCount}건`} />
        <Stat label="이익" value={W(c.profit)} tone={c.profit < 0 ? 'red' : 'grn'} />
      </div>
      <div className="lk-sp-bar">
        <p className="sm mut grow">{c.basis === 'done' ? '요약은 준공한 현장 기준이고, 월별 내역과 매입장은 거래한 날 기준이에요.' : '매출은 받은 돈과 받을 돈을 더한 값이에요.'}</p>
        <button className="btn sm" onClick={print}>
          <Icon name="printer" size={16} />
          인쇄
        </button>
        <button className="btn sm" onClick={() => setPack(true)}>
          <Icon name="download" size={16} />
          세무사에게 보낼 자료
        </button>
      </div>
      <section className="lk-sp-panel">
        <header>
          <h3>월별 입금과 지출</h3>
          <p className="lk-sp-legend">
            <i className="a" />
            입금
            <i className="b" />
            지출
          </p>
        </header>
        <div className="lk-sp-mon">
          {d.months.map((r) => (
            <div key={r.month} className="it">
              <button type="button" className="k" title="이 달만 보기" onClick={() => month(r.month)}>
                {monthLabel(r.month)}
                <Icon name="chevR" size={14} />
              </button>
              <span className="pair">
                <i className="a" style={{ width: `${((r.received + r.other) / max) * 100}%` }} />
                <i className="b" style={{ width: `${(r.total / max) * 100}%` }} />
              </span>
              <span className="fig">
                <button type="button" onClick={() => setDlg({ what: 'in', ym: r.month })}>
                  <small>입금</small>
                  {W(r.received + r.other)}
                </button>
                <button type="button" onClick={() => setDlg({ what: 'all', ym: r.month })}>
                  <small>지출 {r.count}건</small>
                  {W(r.total)}
                </button>
                <span>
                  <small>차액</small>
                  <b className={r.diff < 0 ? 'red' : ''}>{signedW(r.diff)}</b>
                </span>
                <button type="button" onClick={() => setDlg({ what: 'unpaid', ym: r.month })}>
                  <small>미지급</small>
                  {W(r.unpaid)}
                </button>
                <button type="button" onClick={() => setDlg({ what: 'office', ym: r.month })}>
                  <small>사무실 경비</small>
                  {W(r.office)}
                </button>
              </span>
              <details>
                <summary className="xs mut">자세히</summary>
                <p className="sm mut">
                  현장 {W(r.site)} · 자재 {W(r.material)} · 인건 {W(r.labor)} · 외주 {W(r.outsource)} · 매입세액 추정 {W(r.vat)} · 받을 돈 {W(r.receivable)}
                </p>
              </details>
            </div>
          ))}
        </div>
      </section>
      <div className="lk-sp-duo">
        <section className="lk-sp-panel">
          <header>
            <h3>지출 구성</h3>
          </header>
          <Band list={d.kinds.map((k) => ({ ...k, key: kindLabel(k.key) }))} label="종류별 지출" />
          <h4>부가세 구분</h4>
          <Band list={d.vatMix.map((k) => ({ ...k, key: k.key === '포함' ? '부가세 포함' : k.key === '없음' ? '부가세 없음' : k.key }))} label="부가세 구분별 지출" />
        </section>
        <section className="lk-sp-panel">
          <header>
            <h3>기한 지난 미수 {d.overdue.length}건</h3>
            {d.noDue > 0 && <span className="sm mut">예정일 없는 회차 {d.noDue}건</span>}
          </header>
          {!d.overdue.length && <p className="empty">기한이 지난 미수가 없어요.</p>}
          <div className="lk-sp-mini">
            {d.overdue.map((r) => (
              <Link key={r.id} className="it" href={`/proj/${r.projectId}?tab=pay`}>
                <span className="grow">
                  <b>{r.project}</b>
                  <small>
                    {r.label} · {r.due}
                  </small>
                </span>
                <span className="amt">
                  <b>{W(r.remaining)}</b>
                  <small className="red">{r.late}일 지남</small>
                </span>
              </Link>
            ))}
          </div>
          <h4>부가세 (추정)</h4>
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
              <dt>예상 납부</dt>
              <dd>{W(d.vat.due)}</dd>
            </div>
          </dl>
        </section>
      </div>
      <section className="lk-sp-panel">
        <header>
          <h3>거래처별 지급</h3>
          <span className="sm mut">
            {vendors.length}곳 · 매입 {W(vsum('total'))} · 미지급 {W(vsum('unpaid'))}
          </span>
          <span className="grow" />
          <div className="seg" role="group" aria-label="거래처 구분">
            {(
              [
                ['', '모두'],
                ['PARTNER', '협력팀'],
                ['SUPPLIER', '거래처'],
              ] as const
            ).map(([k, l]) => (
              <button key={k} className={type === k ? 'on' : ''} onClick={() => setType(k)}>
                {l}
              </button>
            ))}
          </div>
        </header>
        {!vendors.length && <p className="empty">해당하는 거래처가 없어요.</p>}
        <div className="lk-sp-mini">
          {(all ? vendors : vendors.slice(0, 12)).map((v) => (
            <div className="it" key={v.key}>
              <span className="grow">
                <b>{v.name}</b>
                <small>
                  {v.count}건 · 세액 {W(v.vat)}
                </small>
              </span>
              <span className="amt">
                <b>{W(v.total)}</b>
                <small className={v.unpaid ? 'red' : ''}>{v.unpaid ? `미지급 ${W(v.unpaid)}` : '모두 지급'}</small>
              </span>
            </div>
          ))}
        </div>
        {vendors.length > 12 && (
          <button className="btn sm" onClick={() => setAll(!all)}>
            {all ? '접기' : `${vendors.length - 12}곳 더 보기`}
          </button>
        )}
      </section>
      <section className="lk-sp-panel">
        <header>
          <h3>매입장</h3>
          <span className="sm mut">
            {book.length}건 · {W(book.reduce((n, r) => n + r.amount, 0))}
          </span>
          <span className="grow" />
          <select className="lk-sp-pick" aria-label="지출 종류" value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="">모든 종류</option>
            {[...new Set(d.book.map((r) => r.kind))].map((k) => (
              <option key={k} value={k}>
                {kindLabel(k)}
              </option>
            ))}
          </select>
          <select className="lk-sp-pick" aria-label="매입 거래처" value={vendor} onChange={(e) => setVendor(e.target.value)}>
            <option value="">모든 거래처</option>
            {[...new Set(d.book.map((r) => r.payee))].filter(Boolean).map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </header>
        {months.map((m) => {
          const rows = book.filter((r) => r.date.startsWith(m));
          return (
            <details key={m} className="lk-sp-fold">
              <summary>
                <b>{monthLabel(m)}</b>
                <span className="mut">{rows.length}건</span>
                <span className="grow" />
                <b>{W(rows.reduce((n, r) => n + r.amount, 0))}</b>
              </summary>
              <div className="lk-sp-mini">
                {rows.map((r) => (
                  <div key={r.id} className="it">
                    <span className="d">{md(r.date)}</span>
                    <span className="grow">
                      <b>{r.item || r.payee || '내역 없음'}</b>
                      <small>{[r.project || '사무실', r.trade, r.payee].filter(Boolean).join(' · ')}</small>
                    </span>
                    <b className="amt">{W(r.amount)}</b>
                    <span className={`tag ${r.paid ? 'grn' : ''}`}>
                      {r.paid && <Icon name="check" size={12} />}
                      {r.paid ? '지급' : '대기'}
                    </span>
                  </div>
                ))}
              </div>
            </details>
          );
        })}
      </section>
      <div className="lk-sp-duo">
        <section className="lk-sp-panel">
          <header>
            <h3>연도별 실적</h3>
          </header>
          <div className="lk-sp-mon year">
            {d.years.map((r) => (
              <div className="it" key={r.year}>
                <b className="k">{r.year}년</b>
                <span className="pair">
                  <i className="a" style={{ width: `${((r.received + r.other) / ymax) * 100}%` }} />
                  <i className="b" style={{ width: `${(r.spend / ymax) * 100}%` }} />
                </span>
                <span className="fig">
                  <span>
                    <small>수입</small>
                    {W(r.received + r.other)}
                  </span>
                  <span>
                    <small>지출</small>
                    {W(r.spend)}
                  </span>
                  <span>
                    <small>차액</small>
                    <b className={r.diff < 0 ? 'red' : ''}>{signedW(r.diff)}</b>
                  </span>
                </span>
              </div>
            ))}
          </div>
        </section>
        <section className="lk-sp-panel">
          <header>
            <h3>완료 현장 {d.doneSites.length}곳</h3>
          </header>
          {!d.doneSites.length && <p className="empty">이 기간에 준공한 현장이 없어요.</p>}
          <div className="lk-sp-mini">
            {d.doneSites.map((r) => (
              <Link key={r.id} className="it" href={`/proj/${r.id}?tab=settle`}>
                <span className="grow">
                  <b>{r.name}</b>
                  <small>
                    계약 {W(r.contract)} · 지출 {W(r.spent)}
                  </small>
                </span>
                <span className="amt">
                  <b className={r.profit < 0 ? 'red' : ''}>{W(r.profit)}</b>
                  <small>마진 {pct(r.margin)}</small>
                </span>
              </Link>
            ))}
          </div>
        </section>
      </div>
      {dlg?.what === 'in' && <MonthInDlg ym={dlg.ym} onClose={() => setDlg(null)} />}
      {dlg && dlg.what !== 'in' && (
        <SpendListDlg
          title={`${monthLabel(dlg.ym)} ${dlg.what === 'unpaid' ? '미지급' : dlg.what === 'office' ? '사무실 경비' : '지출'}`}
          query={{ from: `${dlg.ym}-01`, to: monthEnd(dlg.ym), ...(dlg.what === 'office' ? { scope: 'office' } : dlg.what === 'unpaid' ? { pay: 'wait' } : {}) }}
          write={write}
          onClose={(ok) => {
            setDlg(null);
            if (ok) reload();
          }}
        />
      )}
      {pack && (
        <Dlg
          title="세무사에게 보낼 자료"
          sub={`${period} · ${base} · 찾기와 거래처 고르기는 적용하지 않은 전체 내역이에요.`}
          onClose={() => setPack(false)}
          foot={
            <>
              <button className="btn" onClick={copy}>
                <Icon name="copy" size={16} />
                요약 복사 (카톡용)
              </button>
              <span className="grow" />
              <button className="btn" disabled={!selected.length} onClick={() => openPrint({ title: '세무 자료', sub: `${period} · ${base}`, totals: summary, sections: selected.map(section), note: '세액은 등록한 지출의 부가세 구분으로 어림한 값이에요.' })}>
                <Icon name="file" size={16} />
                문서 열기
              </button>
              <button className="btn acc" disabled={!selected.length} onClick={() => exportFile('세무자료', selected, supply)}>
                <Icon name="download" size={16} />
                엑셀 저장
              </button>
            </>
          }
        >
          <div className="lk-sp-mini">
            {sheets.map((s) => (
              <div key={s.name} className="it">
                <span className="grow">
                  <Check checked={!exclude.includes(s.name)} onChange={() => setExclude((a) => (a.includes(s.name) ? a.filter((k) => k !== s.name) : [...a, s.name]))}>
                    {s.name}
                  </Check>
                </span>
                <span className="sm mut">{s.rows.length - 1}건</span>
              </div>
            ))}
          </div>
        </Dlg>
      )}
    </div>
  );
}
