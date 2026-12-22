'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Card, Empty, Kpi, toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { full, md, won } from './interior';

export interface CloseLine {
  key: string;
  label: string;
  planned: number | null;
  actual: number;
}
export interface CloseSnapshot {
  projectName: string;
  customer: string | null;
  manager: string | null;
  contractDate: string | null;
  completedOn: string | null;
  estimateNo: string | null;
  revenue: { estimate: number | null; changes: number; contract: number; paid: number; outstanding: number };
  lines: CloseLine[];
  cost: { planned: number | null; actual: number; unpaid: number; requested: number };
  profit: { planned: number | null; actual: number; plannedMargin: number | null; actualMargin: number | null };
  warnings: string[];
}
export interface CloseRecord {
  id: string;
  version: number;
  status: 'ACTIVE' | 'REPLACED' | 'REOPENED';
  closedOn: string;
  closedAt: string;
  closedBy: string | null;
  note: string | null;
  reopenedAt: string | null;
  reopenedBy: string | null;
  reopenNote: string | null;
  snapshot: CloseSnapshot;
}
export interface CloseState {
  projectStatus: string;
  canClose: boolean;
  live: CloseSnapshot;
  active: CloseRecord | null;
  drift: { label: string; from: number; to: number }[];
  history: CloseRecord[];
}

/** 음수도 읽히게: −120만 */
export const sw = (n: number | null | undefined) => (n == null ? '–' : n < 0 ? `−${won(-n)}` : won(n) || '0');
export const pct = (m: number | null | undefined) => (m == null ? '–' : `${Math.round(m * 1000) / 10}%`);
const dt = (v: string) => new Date(v).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

/** 공종별 예상 · 실제 원가 표 (화면 · 인쇄 같이 씀) */
export function CloseLines({ s }: { s: CloseSnapshot }) {
  if (!s.lines.length) return <Empty>기록된 원가가 없어요.</Empty>;
  return (
    <table>
      <thead>
        <tr>
          <th>항목</th>
          <th style={{ textAlign: 'right' }}>예상 원가</th>
          <th style={{ textAlign: 'right' }}>실제 원가</th>
          <th style={{ textAlign: 'right' }}>차이</th>
        </tr>
      </thead>
      <tbody>
        {s.lines.map((l) => {
          const diff = l.planned == null ? null : l.actual - l.planned;
          return (
            <tr key={l.key}>
              <td>{l.label}</td>
              <td style={{ textAlign: 'right' }} className="mut">
                {l.planned == null ? '–' : full(l.planned)}
              </td>
              <td style={{ textAlign: 'right' }}>{full(l.actual)}</td>
              <td style={{ textAlign: 'right' }} className={diff != null && diff > 0 ? 'red' : 'mut'}>
                {diff == null || diff === 0 ? '–' : `${diff > 0 ? '+' : '−'}${full(Math.abs(diff))}`}
              </td>
            </tr>
          );
        })}
        <tr>
          <td className="b">합계</td>
          <td style={{ textAlign: 'right' }} className="b">
            {s.cost.planned == null ? '–' : full(s.cost.planned)}
          </td>
          <td style={{ textAlign: 'right' }} className="b">
            {full(s.cost.actual)}
          </td>
          <td style={{ textAlign: 'right' }} className={s.cost.planned != null && s.cost.actual > s.cost.planned ? 'red b' : 'b'}>
            {s.cost.planned == null ? '–' : `${s.cost.actual >= s.cost.planned ? '+' : '−'}${full(Math.abs(s.cost.actual - s.cost.planned))}`}
          </td>
        </tr>
      </tbody>
    </table>
  );
}

/**
 * 현장 수금 탭 '마감 정산' 카드 (수금 · 손익 메뉴 + 원가 권한).
 * 준공 뒤 최종 매출 · 공종별 원가를 견적 때 예상과 비교하고 '마감 확정'으로 굳힌다.
 */
export function ProjectClose({ projectId, canWrite }: { projectId: string; canWrite: boolean }) {
  const [st, setSt] = useState<CloseState | null>(null);
  const [mode, setMode] = useState<'close' | 'reclose' | 'reopen' | null>(null);
  const [open, setOpen] = useState(false);

  const reload = useCallback(() => {
    api<CloseState>(`close/${projectId}`)
      .then(setSt)
      .catch((e: Error) => toast(e.message));
  }, [projectId]);
  useEffect(reload, [reload]);

  if (!st) return null;
  const a = st.active;
  const s = a?.snapshot ?? st.live;

  return (
    <div className="card col" style={{ gap: 12 }}>
      <div className="row" style={{ gap: 8 }}>
        <b>마감 정산</b>
        {a ? (
          <span className="tag grn">
            마감 {md(a.closedOn)}
            {a.version > 1 ? ` · ${a.version}차` : ''}
          </span>
        ) : (
          <span className="tag w">{st.canClose ? '마감 전' : '공사 중'}</span>
        )}
        {a && st.drift.length > 0 && <span className="tag yel">마감 뒤 바뀜</span>}
        <span className="grow" />
        <a className="btn sm ghost" href={`/print/close/${projectId}`} target="_blank" rel="noreferrer">
          정산서 인쇄
        </a>
        {canWrite && !a && st.canClose && (
          <button className="btn sm acc" onClick={() => setMode('close')}>
            마감 확정
          </button>
        )}
        {canWrite && a && (
          <>
            {st.drift.length > 0 && (
              <button className="btn sm acc" onClick={() => setMode('reclose')}>
                다시 마감
              </button>
            )}
            <button className="btn sm ghost" onClick={() => setMode('reopen')}>
              마감 풀기
            </button>
          </>
        )}
      </div>

      <div className="sm mut">
        {a
          ? `${a.closedBy ?? ''} ${dt(a.closedAt)} 확정한 숫자예요.${a.note ? ` 메모: ${a.note}` : ''}`
          : st.canClose
            ? '준공한 현장이에요. 지출 · 입금을 다 넣었으면 마감을 확정해 이 현장 이익을 굳혀요.'
            : '지금 기록 기준 숫자예요. 준공 확인을 받은 뒤 마감할 수 있어요.'}
      </div>

      {a && st.drift.length > 0 && (
        <div className="sm" style={{ background: 'var(--yel-bg, rgba(255,200,0,.12))', padding: '8px 10px', borderRadius: 8 }}>
          마감 뒤 바뀐 숫자:{' '}
          {st.drift.map((d) => `${d.label} ${full(d.from)} → ${full(d.to)}`).join(' · ')}
        </div>
      )}

      <div className="grid g4">
        <Kpi label="최종 매출" value={sw(s.revenue.contract)} sub={s.revenue.changes ? `변경 공사 ${s.revenue.changes > 0 ? '+' : ''}${sw(s.revenue.changes)}` : 'VAT 포함'} />
        <Kpi label="실제 원가" value={sw(s.cost.actual)} sub={s.cost.planned != null ? `예상 ${sw(s.cost.planned)}` : '예상 없음'} />
        <Kpi label="이익" value={sw(s.profit.actual)} sub={s.profit.planned != null ? `예상 ${sw(s.profit.planned)}` : ''} />
        <Kpi label="이익률" value={pct(s.profit.actualMargin)} sub={s.profit.plannedMargin != null ? `견적 때 ${pct(s.profit.plannedMargin)}` : ''} />
      </div>

      {!a && s.warnings.length > 0 && (
        <ul className="sm" style={{ margin: 0, paddingLeft: 18 }}>
          {s.warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}

      <div>
        <button className="btn sm ghost" onClick={() => setOpen(!open)}>
          {open ? '공종별 원가 접기' : `공종별 원가 보기 (${s.lines.length})`}
        </button>
      </div>
      {open && (
        <>
          <CloseLines s={s} />
          <div className="xs mut">견적 원가(VAT 별도)에 10%를 더해 지출(VAT 포함)과 비교해요. 발주 요청만 된 지출은 원가에 넣지 않아요.</div>
        </>
      )}

      {st.history.length > 0 && (
        <div className="xs mut col" style={{ gap: 2 }}>
          {st.history.map((h) => (
            <div key={h.id}>
              {h.version}차 마감 {md(h.closedOn)} · 이익 {sw(h.snapshot.profit.actual)} ·{' '}
              {h.status === 'REOPENED' ? `${h.reopenedBy ?? ''} 마감 풀기 (${h.reopenNote ?? ''})` : '다시 마감으로 바뀜'}
            </div>
          ))}
        </div>
      )}

      {mode && (
        <CloseModal
          projectId={projectId}
          mode={mode}
          st={st}
          onClose={() => setMode(null)}
          onDone={(n) => {
            setSt(n);
            setMode(null);
          }}
        />
      )}
    </div>
  );
}

function CloseModal({
  projectId,
  mode,
  st,
  onClose,
  onDone,
}: {
  projectId: string;
  mode: 'close' | 'reclose' | 'reopen';
  st: CloseState;
  onClose: () => void;
  onDone: (s: CloseState) => void;
}) {
  const [note, setNote] = useState('');
  const [ok, setOk] = useState(false);
  const [busy, setBusy] = useState(false);
  const s = st.live;
  const warn = mode !== 'reopen' && s.warnings.length > 0;

  const submit = async () => {
    setBusy(true);
    try {
      const n =
        mode === 'reopen'
          ? await api<CloseState>(`close/${projectId}/reopen`, { method: 'POST', body: { note } })
          : await api<CloseState>(`close/${projectId}`, { method: 'POST', body: { note: note || undefined, confirm: ok, replace: mode === 'reclose' } });
      toast(mode === 'reopen' ? '마감을 풀었어요.' : '마감을 확정했어요.');
      onDone(n);
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal show" style={{ zIndex: 150, paddingTop: 72 }} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="box col" style={{ gap: 12, width: 'min(520px, 94vw)' }}>
        <h2 style={{ margin: 0 }}>{mode === 'reopen' ? '마감 풀기' : mode === 'reclose' ? '지금 숫자로 다시 마감' : '마감 확정'}</h2>
        {mode === 'reopen' ? (
          <div className="sm">마감을 풀면 지출 · 입금을 고친 뒤 다시 마감할 수 있어요. 지금 마감 기록은 지우지 않고 남겨요.</div>
        ) : (
          <div className="sm col" style={{ gap: 4 }}>
            <div>
              최종 매출 <b>{full(s.revenue.contract)}원</b> · 실제 원가 <b>{full(s.cost.actual)}원</b>
            </div>
            <div>
              이익 <b className={s.profit.actual < 0 ? 'red' : ''}>{sw(s.profit.actual)}</b> ({pct(s.profit.actualMargin)})
              {s.profit.planned != null && <span className="mut"> · 견적 때 예상 {sw(s.profit.planned)} ({pct(s.profit.plannedMargin)})</span>}
            </div>
          </div>
        )}
        {warn && (
          <div className="col" style={{ gap: 6 }}>
            <div className="sm b">확인할 것</div>
            <ul className="sm" style={{ margin: 0, paddingLeft: 18 }}>
              {s.warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
            <label className="row sm" style={{ gap: 6, cursor: 'pointer' }}>
              <input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} style={{ width: 'auto' }} />
              확인했어요. 이대로 마감할게요.
            </label>
          </div>
        )}
        <div className="fg">
          <div>
            <label>{mode === 'reopen' ? '푸는 이유' : '메모 (선택)'}</label>
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={mode === 'reopen' ? '예: 타일 업체 지출 빠짐' : '예: 타일 추가 자재로 원가 넘음'}
              maxLength={mode === 'reopen' ? 200 : 300}
            />
          </div>
        </div>
        <div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
          <button className="btn ghost" onClick={onClose}>
            닫기
          </button>
          <button className="btn acc" disabled={busy || (warn && !ok) || (mode === 'reopen' && note.trim().length < 2)} onClick={submit}>
            {mode === 'reopen' ? '마감 풀기' : '마감 확정'}
          </button>
        </div>
      </div>
    </div>
  );
}

interface CloseList {
  year: string;
  closed: {
    projectId: string;
    version: number;
    closedOn: string;
    name: string;
    customer: string | null;
    manager: string | null;
    completedOn: string | null;
    contract: number;
    outstanding: number;
    plannedCost: number | null;
    cost: number;
    plannedProfit: number | null;
    plannedMargin: number | null;
    profit: number;
    margin: number | null;
  }[];
  months: { month: string; count: number; contract: number; cost: number; profit: number }[];
  waiting: {
    projectId: string;
    name: string;
    customer: string | null;
    completedOn: string | null;
    contract: number;
    outstanding: number;
    cost: number;
    profit: number;
    margin: number | null;
    warnings: number;
  }[];
  totals: { count: number; contract: number; cost: number; profit: number; plannedProfit: number; actualOfPlanned: number; plannedCount: number };
}

/** 수금 · 손익 '마감 정산' 탭: 마감 기다리는 현장 · 그 해 마감한 현장 · 월별 이익 */
export function CloseListPanel() {
  const thisYear = String(new Date().getFullYear());
  const [year, setYear] = useState(thisYear);
  const [l, setL] = useState<CloseList | null>(null);
  useEffect(() => {
    api<CloseList>(`close?year=${year}`)
      .then(setL)
      .catch((e: Error) => toast(e.message));
  }, [year]);

  if (!l)
    return (
      <Card>
        <Empty>불러오는 중…</Empty>
      </Card>
    );
  const t = l.totals;
  const max = Math.max(1, ...l.months.map((m) => Math.abs(m.profit)));
  const years = Array.from({ length: 4 }, (_, i) => String(Number(thisYear) - i));

  return (
    <div className="col" style={{ gap: 14 }}>
      <div className="row" style={{ gap: 8 }}>
        <select value={year} onChange={(e) => setYear(e.target.value)} style={{ width: 'auto' }}>
          {years.map((y) => (
            <option key={y} value={y}>
              {y}년
            </option>
          ))}
        </select>
        <span className="sm mut">마감 확정한 날 기준</span>
      </div>
      <div className="grid g4">
        <Kpi label="마감한 현장" value={`${t.count}곳`} sub={l.waiting.length ? `마감 기다림 ${l.waiting.length}곳` : '기다리는 현장 없음'} />
        <Kpi label="매출" value={sw(t.contract)} sub="VAT 포함" />
        <Kpi label="이익" value={sw(t.profit)} sub={t.contract ? `이익률 ${pct(t.profit / t.contract)} · 원가 ${sw(t.cost)}` : ''} />
        <Kpi
          label="견적 때 예상 대비"
          value={t.plannedCount ? `${t.actualOfPlanned - t.plannedProfit >= 0 ? '+' : ''}${sw(t.actualOfPlanned - t.plannedProfit)}` : '–'}
          sub={t.plannedCount ? `견적 있는 ${t.plannedCount}곳 · 예상 이익 ${sw(t.plannedProfit)}` : '비교할 견적 없음'}
        />
      </div>

      <Card title="마감 기다리는 현장 (준공했는데 마감 전)">
        {l.waiting.length === 0 ? (
          <Empty>마감을 기다리는 현장이 없어요.</Empty>
        ) : (
          <table>
            <thead>
              <tr>
                <th>준공일</th>
                <th>현장</th>
                <th style={{ textAlign: 'right' }}>매출</th>
                <th style={{ textAlign: 'right' }}>미수</th>
                <th style={{ textAlign: 'right' }}>원가</th>
                <th style={{ textAlign: 'right' }}>이익률 (지금)</th>
                <th>확인할 것</th>
              </tr>
            </thead>
            <tbody>
              {l.waiting.map((w) => (
                <tr key={w.projectId}>
                  <td>{w.completedOn ? md(w.completedOn) : '–'}</td>
                  <td>
                    <Link href={`/proj/${w.projectId}?tab=pay`} className="b">
                      {w.name}
                    </Link>
                    {w.customer && <span className="xs mut"> · {w.customer}</span>}
                  </td>
                  <td style={{ textAlign: 'right' }}>{sw(w.contract)}</td>
                  <td style={{ textAlign: 'right' }} className={w.outstanding ? 'b' : 'mut'}>
                    {sw(w.outstanding)}
                  </td>
                  <td style={{ textAlign: 'right' }}>{sw(w.cost)}</td>
                  <td style={{ textAlign: 'right' }} className={w.margin != null && w.margin < 0.1 ? 'red' : ''}>
                    {w.cost ? pct(w.margin) : '–'}
                  </td>
                  <td>{w.warnings ? <span className="tag yel">{w.warnings}건</span> : <span className="tag grn">없음</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <Card title={`${l.year}년 마감한 현장`}>
        {l.closed.length === 0 ? (
          <Empty>이 해에 마감한 현장이 없어요.</Empty>
        ) : (
          <table>
            <thead>
              <tr>
                <th>마감일</th>
                <th>현장</th>
                <th style={{ textAlign: 'right' }}>매출</th>
                <th style={{ textAlign: 'right' }}>원가</th>
                <th style={{ textAlign: 'right' }}>이익</th>
                <th style={{ textAlign: 'right' }}>이익률</th>
                <th style={{ textAlign: 'right' }}>견적 때</th>
              </tr>
            </thead>
            <tbody>
              {l.closed.map((c) => (
                <tr key={c.projectId}>
                  <td>{md(c.closedOn)}</td>
                  <td>
                    <Link href={`/proj/${c.projectId}?tab=pay`} className="b">
                      {c.name}
                    </Link>
                    {c.manager && <span className="xs mut"> · {c.manager}</span>}
                  </td>
                  <td style={{ textAlign: 'right' }}>{sw(c.contract)}</td>
                  <td style={{ textAlign: 'right' }}>{sw(c.cost)}</td>
                  <td style={{ textAlign: 'right' }} className={c.profit < 0 ? 'red b' : 'b'}>
                    {sw(c.profit)}
                  </td>
                  <td style={{ textAlign: 'right' }} className={c.margin != null && c.margin < 0.1 ? 'red' : ''}>
                    {pct(c.margin)}
                  </td>
                  <td style={{ textAlign: 'right' }} className="mut">
                    {pct(c.plannedMargin)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <Card title="월별 마감 이익">
        <div className="col" style={{ gap: 6 }}>
          {l.months.map((m) => (
            <div key={m.month} className="row sm" style={{ gap: 8 }}>
              <span className="mut" style={{ width: 52 }}>
                {m.month.slice(2).replace('-', '.')}
              </span>
              <div className="grow" style={{ height: 8, borderRadius: 4, background: 'var(--line)' }}>
                <div style={{ width: `${(Math.abs(m.profit) / max) * 100}%`, height: 8, borderRadius: 4, background: m.profit < 0 ? 'var(--red)' : 'var(--grn)' }} />
              </div>
              <span style={{ width: 150, textAlign: 'right' }} className="xs">
                {m.count ? `${m.count}곳 · ${sw(m.profit)}` : '–'}
              </span>
            </div>
          ))}
        </div>
      </Card>
      <div className="xs mut">금액은 모두 VAT 포함. 이익 = 최종 계약 금액 − (지출 + 인건비 + A/S 처리비). 견적 때 = 계약 견적과 합의된 변경 공사의 판매가 · 원가(VAT 10% 더함)로 본 이익률.</div>
    </div>
  );
}
