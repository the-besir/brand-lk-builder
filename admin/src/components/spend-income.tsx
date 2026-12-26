'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { INCOME_EVIDENCE, INCOME_METHODS, INCOME_VAT } from '@the-besir/shared';
import { Icon, toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { DateInput } from './date-field';
import { full } from './interior';
import { evidenceLabel } from './spend-reports';
import { Check, Dlg, MoneyInput, PeriodPick, Stat, W, amountOf, openPrint, periodInit, periodLabel, periodRange } from './spend-lib';

type Other = { id: string; date: string; cat: string; amount: number; method: string; vat: string; evidence: string; issued: boolean; memo: string | null; received: boolean };
type Row = {
  key: string;
  id: string;
  roundId?: string;
  src: 'site' | 'round' | 'other';
  type: string;
  date: string | null;
  when: string | null;
  projectId: string | null;
  title: string;
  label: string;
  amount: number;
  method: string | null;
  evidence: string | null;
  issued: boolean;
  memo: string | null;
  state: '입금' | '미수' | '연체' | '일부';
};
type Cat = { name: string; active: boolean };
type Data = { rows: Row[]; others: Other[]; cats: Cat[]; noDue: number; totals: Record<'received' | 'receivable' | 'overdue' | 'other' | 'otherPending', { amount: number; count: number }> };

const TOTALS = [
  ['received', '받은 돈'],
  ['receivable', '받을 돈'],
  ['overdue', '그중 연체'],
  ['other', '기타수입 입금'],
  ['otherPending', '기타수입 미수'],
] as const;
type Pick = '' | (typeof TOTALS)[number][0];
const inPick = (r: Row, p: Pick) => p === '' || (p === 'received' && r.state === '입금') || (p === 'receivable' && r.state !== '입금') || (p === 'overdue' && r.state === '연체') || (p === 'other' && r.src === 'other' && r.state === '입금') || (p === 'otherPending' && r.src === 'other' && r.state !== '입금');

/** 수입 관리: 현장 수금과 기타수입을 한 줄로 이어 본다 */
export function IncomeReport({ today, write }: { today: string; write: boolean }) {
  const [period, setPeriod] = useState(() => periodInit(today));
  const [data, setData] = useState<Data | null>(null);
  const [rev, bump] = useState(0);
  const [busy, setBusy] = useState(false);
  const [pick, setPick] = useState<Pick>('');
  const [src, setSrc] = useState<'' | 'site' | 'other'>('');
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<Other | 'new' | null>(null);
  const [cats, setCats] = useState(false);
  const qs = new URLSearchParams(Object.entries(periodRange(period, today)).filter((e): e is [string, string] => !!e[1])).toString();
  useEffect(() => {
    let live = true;
    api<Data>(`spend/incomes?${qs}`)
      .then((r) => live && setData(r))
      .catch((e: Error) => toast(e.message));
    return () => {
      live = false;
    };
  }, [qs, rev]);
  const run = async (path: string, init: { method?: string; body?: unknown }, msg: string) => {
    setBusy(true);
    try {
      await api(`spend/${path}`, { method: 'POST', ...init });
      toast(msg);
      bump((v) => v + 1);
      return true;
    } catch (e) {
      toast((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  if (!data) return <p className="empty">불러오는 중이에요…</p>;
  const s = q.trim().toLowerCase();
  const rows = data.rows.filter((r) => inPick(r, pick) && (!src || (src === 'other') === (r.src === 'other')) && (!s || [r.title, r.label, r.type, r.state, r.memo, r.method, r.evidence].join(' ').toLowerCase().includes(s)));
  const toggleRound = (r: Row) => {
    const cancel = r.src === 'site';
    if (confirm(cancel ? `${r.title} ${r.label} ${W(r.amount)} 입금 한 건을 취소할까요?` : `${r.title} ${r.label} ${W(r.amount)}을 오늘 계좌이체로 받은 것으로 적을까요?`)) void run(`incomes/round/${r.roundId}/toggle`, { body: { amount: r.amount, ...(cancel ? { cancelPaymentId: r.id } : {}) } }, cancel ? '입금을 취소했어요.' : '받은 것으로 적었어요.');
  };
  const print = () =>
    openPrint({
      title: '수입 내역서',
      sub: periodLabel(period, today),
      totals: TOTALS.map(([k, l]) => ({ label: `${l} ${data.totals[k].count}건`, value: W(data.totals[k].amount) })),
      sections: [
        {
          heading: `수입 ${rows.length}건`,
          head: ['날짜', '구분', '현장 · 분류', '내용', '방법 · 증빙', '금액', '상태'],
          right: [5],
          rows: rows.map((r) => [r.date ?? '예정일 없음', r.type, r.title, r.label, [r.method, r.issued ? evidenceLabel(r.evidence) : ''].filter(Boolean).join(' · '), full(r.amount), r.state]),
          foot: ['합계', '', '', '', '', full(rows.reduce((a, r) => a + r.amount, 0)), ''],
        },
      ],
    });

  return (
    <div className="lk-sp">
      <div className="lk-sp-bar">
        <PeriodPick value={period} onChange={setPeriod} today={today} />
        <div className="seg" role="group" aria-label="수입 구분">
          {(
            [
              ['', '모두'],
              ['site', '현장 수금'],
              ['other', '기타수입'],
            ] as const
          ).map(([k, l]) => (
            <button key={k} className={src === k ? 'on' : ''} onClick={() => setSrc(k)}>
              {l}
            </button>
          ))}
        </div>
        <span className="grow" />
        <button className="btn sm" onClick={print} disabled={!rows.length}>
          <Icon name="printer" size={16} />
          인쇄
        </button>
        {write && (
          <>
            <button className="btn sm" onClick={() => setCats(true)}>
              분류 관리
            </button>
            <button className="btn sm acc" onClick={() => setEdit('new')}>
              <Icon name="plus" size={16} />
              기타수입 등록
            </button>
          </>
        )}
      </div>
      <div className="lk-sp-stats">
        {TOTALS.map(([k, l]) => (
          <Stat key={k} label={`${l} · ${data.totals[k].count}건`} value={W(data.totals[k].amount)} on={pick === k} onClick={() => setPick(pick === k ? '' : k)} tone={k === 'overdue' && data.totals[k].count ? 'red' : undefined} />
        ))}
      </div>
      <section className="lk-sp-panel">
        <header>
          <h3>
            {pick ? TOTALS.find(([k]) => k === pick)![1] : '수입 내역'} {rows.length}건
          </h3>
          {data.noDue > 0 && <span className="sm mut">예정일 없는 회차 {data.noDue}건</span>}
          <span className="grow" />
          <input type="search" className="lk-sp-q" value={q} aria-label="수입 찾기" placeholder="현장 · 내용 찾기" onChange={(e) => setQ(e.target.value)} />
        </header>
        {!rows.length && <p className="empty">해당하는 수입이 없어요.</p>}
        <div className="lk-sp-inrows">
          {rows.map((r) => (
            <div className="it" key={r.key}>
              <span className="d">
                <b>{r.date ? r.date.slice(2).replaceAll('-', '. ') : '예정일 없음'}</b>
                {r.date && r.when && <small className={r.state === '연체' ? 'red' : ''}>{r.when}</small>}
              </span>
              <span className="w">
                <b>{r.title}</b>
                <small>
                  {r.type}
                  {r.label && r.label !== r.type ? ` · ${r.label}` : ''}
                </small>
              </span>
              <span className="m">
                <small>{[r.method, r.evidence && r.evidence !== 'NONE' && r.evidence !== '발급안함' ? `${evidenceLabel(r.evidence)}${r.issued ? ' 발급' : ''}` : '', r.src === 'other' ? '' : r.memo].filter(Boolean).join(' · ')}</small>
              </span>
              <b className="amt">{W(r.amount)}</b>
              <span className={`tag ${r.state === '입금' ? 'grn' : r.state === '연체' ? 'red' : r.state === '일부' ? 'yel' : ''}`}>
                {r.state === '입금' && <Icon name="check" size={12} />}
                {r.state}
              </span>
              <span className="acts">
                {write && r.roundId && (
                  <button className="btn sm" disabled={busy} onClick={() => toggleRound(r)}>
                    {r.src === 'site' ? '입금 취소' : '입금 확인'}
                  </button>
                )}
                {r.projectId && (
                  <Link className="btn sm ghost" href={`/proj/${r.projectId}?tab=pay`}>
                    수금
                    <Icon name="chevR" size={14} />
                  </Link>
                )}
                {write && r.src === 'other' && (
                  <>
                    <button className="btn sm" disabled={busy} onClick={() => run(`incomes/${r.id}/toggle`, {}, '저장했어요.')}>
                      {r.state === '입금' ? '입금 취소' : '입금 확인'}
                    </button>
                    <button className="btn sm ghost" aria-label={`${r.title} 고치기`} onClick={() => setEdit(data.others.find((x) => x.id === r.id) ?? null)}>
                      고치기
                    </button>
                  </>
                )}
              </span>
            </div>
          ))}
        </div>
      </section>
      {edit && (
        <IncomeDlg
          cur={edit === 'new' ? null : edit}
          cats={data.cats}
          today={today}
          busy={busy}
          onClose={() => setEdit(null)}
          onSave={async (body) => {
            if (await run(edit === 'new' ? 'incomes' : `incomes/${edit.id}`, { method: edit === 'new' ? 'POST' : 'PATCH', body }, edit === 'new' ? '기타수입을 등록했어요.' : '고쳤어요.')) setEdit(null);
          }}
          onRemove={
            edit === 'new'
              ? undefined
              : async () => {
                  if (confirm(`${edit.cat} ${W(edit.amount)} 수입을 지울까요?`) && (await run(`incomes/${edit.id}`, { method: 'DELETE' }, '지웠어요.'))) setEdit(null);
                }
          }
        />
      )}
      {cats && <CatsDlg cats={data.cats} used={data.others} busy={busy} onClose={() => setCats(false)} onSave={async (next) => (await run('income-cats', { method: 'PUT', body: { cats: next } }, '분류를 저장했어요.')) && setCats(false)} />}
    </div>
  );
}

function IncomeDlg({ cur, cats, today, busy, onClose, onSave, onRemove }: { cur: Other | null; cats: Cat[]; today: string; busy: boolean; onClose: () => void; onSave: (body: object) => void; onRemove?: () => void }) {
  const use = cats.filter((c) => c.active || c.name === cur?.cat).map((c) => c.name);
  const names = cur && !use.includes(cur.cat) ? [cur.cat, ...use] : use;
  const [f, setF] = useState({
    date: cur?.date ?? today,
    cat: cur?.cat ?? names[0] ?? '기타수입',
    amount: cur ? full(cur.amount) : '',
    method: cur?.method ?? '계좌이체',
    vat: cur?.vat ?? INCOME_VAT[0],
    evidence: cur?.evidence ?? '발급안함',
    memo: cur?.memo ?? '',
    issued: cur?.issued ?? false,
    received: cur?.received ?? true,
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const choose = (k: 'method' | 'vat' | 'evidence' | 'cat', label: string, list: readonly string[]) => (
    <div className="lk-sp-f">
      <label>{label}</label>
      <select aria-label={label} value={f[k]} onChange={(e) => set(k, e.target.value)}>
        {list.map((v) => (
          <option key={v}>{v}</option>
        ))}
      </select>
    </div>
  );
  return (
    <Dlg
      title={cur ? '기타수입 고치기' : '기타수입 등록'}
      sub="현장 수금이 아닌 돈을 적어요. 현장 수금은 프로젝트의 수금 탭에서 적어요."
      onClose={onClose}
      foot={
        <>
          {onRemove && (
            <button className="btn ghost" disabled={busy} onClick={onRemove}>
              지우기
            </button>
          )}
          <span className="grow" />
          <button
            className="btn acc"
            disabled={busy}
            onClick={() => {
              if (!amountOf(f.amount)) return toast('금액을 넣어 주세요.');
              if (!f.date) return toast('날짜를 골라 주세요.');
              onSave({ ...f, amount: amountOf(f.amount) });
            }}
          >
            {cur ? '저장' : '등록'}
          </button>
        </>
      }
    >
      <div className="lk-sp-fields">
        <div className="lk-sp-f">
          <label>{f.received ? '받은 날' : '받을 날'}</label>
          <DateInput aria-label="날짜" value={f.date} onChange={(e) => set('date', e.target.value)} />
        </div>
        {choose('cat', '분류', names)}
        <div className="lk-sp-f">
          <label>금액</label>
          <MoneyInput value={f.amount} onChange={(v) => set('amount', v)} ariaLabel="금액" calc autoFocus={!cur} />
        </div>
        {choose('method', '받은 방법', INCOME_METHODS)}
        {choose('vat', '부가세', INCOME_VAT)}
        {choose('evidence', '증빙', INCOME_EVIDENCE)}
        <div className="lk-sp-f grow3">
          <label>메모</label>
          <input value={f.memo} maxLength={200} onChange={(e) => set('memo', e.target.value)} />
        </div>
      </div>
      <div className="row wrap">
        <Check checked={f.received} onChange={(v) => set('received', v)}>
          돈을 받았어요
        </Check>
        <Check checked={f.issued} onChange={(v) => set('issued', v)}>
          증빙을 발급했어요
        </Check>
      </div>
    </Dlg>
  );
}

/** 수입 분류: 이름 바꾸기 · 쓰지 않기 · 지우기 · 처음 골라 둘 분류 정하기 */
function CatsDlg({ cats, used, busy, onClose, onSave }: { cats: Cat[]; used: Other[]; busy: boolean; onClose: () => void; onSave: (c: (Cat & { was?: string })[]) => void }) {
  const [list, setList] = useState(() => cats.map((c) => ({ ...c, was: c.name as string | undefined })));
  const [name, setName] = useState('');
  const up = (i: number, p: Partial<Cat>) => setList((l) => l.map((c, j) => (j === i ? { ...c, ...p } : c)));
  const add = () => {
    const n = name.trim();
    if (!n) return;
    if (list.some((c) => c.name === n)) return toast('이미 있는 분류예요.');
    setList((l) => [...l, { name: n, active: true, was: undefined }]);
    setName('');
  };
  const first = list.findIndex((c) => c.active);
  return (
    <Dlg
      title="수입 분류 관리"
      sub="이름을 바꾸면 이미 적은 수입의 분류도 같이 바뀌어요."
      onClose={onClose}
      foot={
        <>
          <span className="grow" />
          <button
            className="btn acc"
            disabled={busy}
            onClick={() => {
              const names = list.map((c) => c.name.trim());
              if (names.some((n) => !n)) return toast('이름이 빈 분류가 있어요.');
              if (new Set(names).size !== names.length) return toast('이름이 같은 분류가 있어요.');
              onSave(list);
            }}
          >
            저장
          </button>
        </>
      }
    >
      <div className="lk-sp-mini">
        {list.map((c, i) => {
          const n = used.filter((o) => o.cat === c.was).length;
          return (
            <div key={c.was ?? `n${i}`} className="it">
              <span className="grow">
                <input value={c.name} maxLength={30} aria-label={`${i + 1}번째 분류 이름`} onChange={(e) => up(i, { name: e.target.value })} />
                {n > 0 && <small>{n}건에 쓰고 있어요</small>}
              </span>
              {i === first ? (
                <span className="tag">기본</span>
              ) : (
                <button type="button" className="btn sm ghost" disabled={!c.active} onClick={() => setList((l) => [l[i], ...l.filter((_, j) => j !== i)])}>
                  기본으로
                </button>
              )}
              <Check checked={c.active} onChange={(v) => up(i, { active: v })}>
                사용
              </Check>
              <button type="button" className="btn sm ghost" aria-label={`${c.name} 지우기`} disabled={list.length < 2} onClick={() => (!n || confirm(`${n}건에 쓰고 있는 분류예요. 적어 둔 수입에는 이름이 그대로 남아요. 목록에서 지울까요?`)) && setList((l) => l.filter((_, j) => j !== i))}>
                <Icon name="trash" size={16} />
              </button>
            </div>
          );
        })}
      </div>
      <div className="row">
        <input className="grow" value={name} maxLength={30} placeholder="새 분류 이름" aria-label="새 분류 이름" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
        <button type="button" className="btn" onClick={add}>
          추가
        </button>
      </div>
    </Dlg>
  );
}
