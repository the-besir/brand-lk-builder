'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { CHECKLIST_SORTS, holidayName, type ChecklistSort } from '@the-besir/shared';
import { Empty, Icon, toast } from '@the-besir/ui';
import { api, useMe } from '@the-besir/web/client';
import { TradeManager } from './board-dialogs';
import { DateInput } from './date-field';
import { TimeText } from './lk-form';
import { OfficeAddDialog } from './office-add-dialog';
import {
  BoardModal,
  PeoplePicker,
  Seg2,
  TradePicker,
  WD,
  addDay,
  addMonth,
  copyText,
  dayDiff,
  dow,
  hit,
  md,
  monthEnd,
  monthStart,
  todayStr,
  tradeSwatch,
  useBoardMeta,
  weekOf,
  type BTask,
  type BoardMeta,
} from './board-lib';

/**
 * 현장 체크리스트 · 체크리스트 창고 · 빠른 추가 창 · 현장 일정 화면 아래 묶음.
 * 기한은 날짜 고정이거나 일정 연동이다(연동한 일정이 옮겨지면 마감도 따라간다 — 서버가 읽을 때 계산).
 */

type Base = 'START' | 'END';
export interface CItem {
  id: string;
  projectId: string;
  text: string;
  trade: string | null;
  /** 계산된 마감일 */
  due: string | null;
  dueDate: string | null;
  startDate?: string | null;
  dueTime?: string | null;
  dueTaskId: string | null;
  dueTaskName: string | null;
  dueOffset: number | null;
  dueBase: Base | null;
  assigneeIds: string[];
  assignees: string[];
  doneAt: string | null;
  doneByName: string | null;
  sort: number;
  byName: string | null;
  createdAt: string;
}
interface CTpl {
  id: string;
  trade: string;
  text: string;
  setName: string | null;
  offset: number | null;
  base: Base;
  sort: number;
}
interface CProject {
  id: string;
  name: string;
  alias: string | null;
  colorKey: string | null;
}
interface ListOne {
  project: CProject;
  sort: ChecklistSort;
  items: CItem[];
}
/** 기한 칸의 값: 없음 · 날짜 고정 · 일정 연동 */
type Due = { kind: 'none' } | { kind: 'date'; date: string; start?: string | null; time?: string | null } | { kind: 'task'; taskId: string; name: string; offset: number; base: Base };

const fail = (e: unknown) => toast((e as Error).message);
const dueOf = (i: CItem): Due =>
  i.dueTaskId ? { kind: 'task', taskId: i.dueTaskId, name: i.dueTaskName ?? '일정', offset: i.dueOffset ?? 0, base: i.dueBase ?? 'START' } : i.dueDate ? { kind: 'date', date: i.dueDate, start: i.startDate, time: i.dueTime } : { kind: 'none' };
const dueBody = (d: Due) =>
  d.kind === 'task' ? { dueTaskId: d.taskId, dueOffset: d.offset, dueBase: d.base } : d.kind === 'date' ? { dueDate: d.date, startDate: d.start && d.start <= d.date ? d.start : null, dueTime: d.time || null } : { dueDate: null };
const ruleText = (offset: number, base: Base) => `${base === 'END' ? '마지막날' : '첫날'}${offset === 0 ? '' : offset < 0 ? ` ${-offset}일 전` : ` ${offset}일 후`}`;
const dueText = (d: Due) => (d.kind === 'none' ? '없음' : d.kind === 'date' ? `${d.start && d.start < d.date ? `${md(d.start)} ~ ` : ''}${md(d.date)} (${WD[dow(d.date)]})${d.time ? ` ${d.time}` : ''}` : `${d.name} ${ruleText(d.offset, d.base)}`);
const swatchStyle = (trade: string, meta: BoardMeta) => {
  const s = tradeSwatch(trade, meta);
  return { '--c-bg': s.bg, '--c-fg': s.fg } as CSSProperties;
};
/** 작업자에게 보낼 글 */
function talkText(project: string, items: CItem[]) {
  const lines = items.map((i) => `· ${i.text}${i.trade ? ` (${i.trade})` : ''}${i.due ? ` — ${md(i.due)}까지` : ''}`);
  return [`[${project}] 확인 부탁드려요.`, ...lines].join('\n');
}
const byDue = (a: CItem, b: CItem) => (a.due ?? '9999').localeCompare(b.due ?? '9999') || a.sort - b.sort;

/* ───────── 기한 고르기 ───────── */

function DuePicker({ tasks, value, onClose, onPick }: { tasks: BTask[]; value: Due; onClose: () => void; onPick: (d: Due) => void }) {
  const now = todayStr();
  const start = value.kind === 'date' ? value.date : value.kind === 'task' ? (tasks.find((t) => t.id === value.taskId)?.startDate ?? now) : now;
  const [month, setMonth] = useState(monthStart(start));
  const [link, setLink] = useState<{ taskId: string; name: string; offset: number; base: Base } | null>(value.kind === 'task' ? value : null);
  const first = weekOf(month, 0);
  const weeks = Math.ceil((dayDiff(first, monthEnd(month)) + 1) / 7);
  const days = Array.from({ length: weeks * 7 }, (_, i) => addDay(first, i));
  const [dir, setDir] = useState<'before' | 'same' | 'after'>(link ? (link.offset < 0 ? 'before' : link.offset > 0 ? 'after' : 'same') : 'same');
  const [n, setN] = useState(link && link.offset ? Math.abs(link.offset) : 1);
  const offset = dir === 'same' ? 0 : dir === 'before' ? -n : n;
  return (
    <BoardModal
      title="기한 선택"
      onClose={onClose}
      width={560}
      cls="lk-cl-duewin"
      foot={
        <>
          <button className="btn ghost" onClick={() => onPick({ kind: 'none' })}>
            기한 없음
          </button>
          <span className="grow" />
          {link && (
            <button className="btn acc" onClick={() => onPick({ kind: 'task', ...link, offset })}>
              이 일정에 연동
            </button>
          )}
        </>
      }
    >
      <div data-guard-skip className="col lk-cl-due">
        <div className="row">
          <button className="btn sm" onClick={() => setMonth(addMonth(month, -1))} aria-label="이전 달">
            <Icon name="chevL" size={18} />
          </button>
          <b className="lk-cl-month">
            {month.slice(0, 4)}년 {Number(month.slice(5, 7))}월
          </b>
          <button className="btn sm" onClick={() => setMonth(addMonth(month, 1))} aria-label="다음 달">
            <Icon name="chevR" size={18} />
          </button>
          <span className="grow" />
          <button className="btn sm ghost" onClick={() => setMonth(monthStart(now))}>
            오늘
          </button>
        </div>
        <p className="xs mut">빈 날짜를 누르면 그 날로 마감이 고정돼요. 일정을 누르면 그 일정에 연동돼, 일정이 옮겨지면 마감도 따라가요.</p>
        <div className="lk-cl-cal">
          {[...WD].map((w, i) => (
            <span key={w} className={`hd ${i === 0 ? 'sun' : i === 6 ? 'sat' : ''}`}>
              {w}
            </span>
          ))}
          {days.map((d) => {
            const hol = holidayName(d);
            const on = tasks.filter((t) => t.startDate <= d && t.endDate >= d);
            const w = dow(d);
            return (
              <div key={d} className={`cell ${d.slice(0, 7) !== month.slice(0, 7) ? 'out' : ''} ${d === now ? 'now' : ''} ${value.kind === 'date' && value.date === d ? 'on' : ''}`}>
                <button type="button" className={`day ${hol || w === 0 ? 'sun' : w === 6 ? 'sat' : ''}`} onClick={() => onPick(value.kind === 'date' ? { ...value, date: d } : { kind: 'date', date: d })} aria-label={`${md(d)} 로 고정`}>
                  <b>{Number(d.slice(8))}</b>
                  {hol && <small>{hol}</small>}
                </button>
                {on.map((t) => (
                  <button
                    type="button"
                    key={t.id}
                    className={`ev ${link?.taskId === t.id ? 'on' : ''}`}
                    title={`${t.name} ${md(t.startDate)} ~ ${md(t.endDate)}`}
                    onClick={() => setLink({ taskId: t.id, name: t.name, offset, base: link?.base ?? 'START' })}
                  >
                    {t.name}
                  </button>
                ))}
              </div>
            );
          })}
        </div>
        {link && (
          <div className="lk-cl-rule">
            <span className="row">
              <Icon name="link" size={16} />
              <b>{link.name}</b> 일정의
            </span>
            <Seg2
              label="기준"
              value={link.base}
              onChange={(base) => setLink({ ...link, base })}
              options={[
                ['START', '첫날'],
                ['END', '마지막날'],
              ]}
            />
            <Seg2
              label="전후"
              value={dir}
              onChange={setDir}
              options={[
                ['before', '전'],
                ['same', '당일'],
                ['after', '후'],
              ]}
            />
            {dir !== 'same' && (
              <label className="row lk-cl-days">
                <input type="number" min={1} max={60} value={n} onChange={(e) => setN(Math.max(1, Math.min(60, Number(e.target.value) || 1)))} aria-label="일수" />일
              </label>
            )}
          </div>
        )}
      </div>
    </BoardModal>
  );
}

/* ───────── 항목 적는 칸 (추가 줄 · 고치기 창 · 빠른 추가 창이 같이 쓴다) ───────── */

interface Draft {
  text: string;
  trade: string | null;
  due: Due;
  assigneeIds: string[];
}
const EMPTY: Draft = { text: '', trade: null, due: { kind: 'none' }, assigneeIds: [] };

function ItemFields({
  meta,
  tasks,
  value,
  onChange,
  onEnter,
  autoFocus,
  action,
  estimate,
}: {
  meta: BoardMeta;
  tasks: BTask[];
  /** 견적서에 든 공정 */
  estimate?: string[];
  value: Draft;
  onChange: (d: Draft) => void;
  onEnter?: () => void;
  autoFocus?: boolean;
  /** 글칸 오른쪽 버튼 */
  action?: React.ReactNode;
}) {
  const [open, setOpen] = useState<'trade' | 'due' | 'who' | 'manage' | null>(null);
  const names = value.assigneeIds.map((id) => meta.users.find((u) => u.id === id)?.name).filter(Boolean);
  const siteTrades = useMemo(() => [...tasks.map((t) => t.trade), ...(estimate ?? [])], [tasks, estimate]);
  return (
    <div className="lk-cl-fields">
      <div className="row">
        <input
          className="grow"
          value={value.text}
          maxLength={200}
          autoFocus={autoFocus}
          onChange={(e) => onChange({ ...value, text: e.target.value })}
          onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && onEnter?.()}
          placeholder="새 항목 (예: 거실 콘센트 위치 확인)"
          aria-label="할 일"
        />
        {action}
      </div>
      <div className="lk-cl-opts">
        <button type="button" className={value.trade ? 'set' : ''} onClick={() => setOpen('trade')}>
          <small>공정</small>
          <span>{value.trade ?? '공정 태그'}</span>
          <Icon name="chevD" size={16} />
        </button>
        <button type="button" className={value.due.kind !== 'none' ? 'set' : ''} onClick={() => setOpen('due')}>
          <small>기한</small>
          <span>{dueText(value.due)}</span>
          <Icon name={value.due.kind === 'task' ? 'link' : 'cal'} size={16} />
        </button>
        <button type="button" className={names.length ? 'set' : ''} onClick={() => setOpen('who')}>
          <small>담당자</small>
          <span>{names.length ? names.join(', ') : '담당자 선택'}</span>
          <Icon name="chevD" size={16} />
        </button>
      </div>
      {value.due.kind === 'date' && (
        <div className="lk-cl-span">
          <div>
            <label>시작일 (선택)</label>
            <DateInput
              value={value.due.start ?? ''}
              max={value.due.date}
              aria-label="시작일"
              onChange={(e) => value.due.kind === 'date' && onChange({ ...value, due: { ...value.due, start: e.target.value || null } })}
            />
          </div>
          <div>
            <label>마감 시각 (선택)</label>
            <TimeText
              label="마감 시각"
              value={value.due.time ?? ''}
              onChange={(time) => value.due.kind === 'date' && onChange({ ...value, due: { ...value.due, time: time || null } })}
            />
          </div>
        </div>
      )}
      {open === 'trade' && (
        <TradePicker
          trades={meta.trades}
          siteTrades={siteTrades}
          value={value.trade}
          onClose={() => setOpen(null)}
          onPick={(trade) => {
            onChange({ ...value, trade });
            setOpen(null);
          }}
          onManage={() => setOpen('manage')}
        />
      )}
      {open === 'manage' && <TradeManager meta={meta} onClose={() => setOpen('trade')} />}
      {open === 'due' && (
        <DuePicker
          tasks={tasks}
          value={value.due}
          onClose={() => setOpen(null)}
          onPick={(due) => {
            onChange({ ...value, due });
            setOpen(null);
          }}
        />
      )}
      {open === 'who' && (
        <PeoplePicker
          users={meta.users}
          value={value.assigneeIds}
          onClose={() => setOpen(null)}
          onDone={(assigneeIds) => {
            onChange({ ...value, assigneeIds });
            setOpen(null);
          }}
        />
      )}
    </div>
  );
}
const draftBody = (d: Draft) => ({ text: d.text.trim(), trade: d.trade, assigneeIds: d.assigneeIds, ...dueBody(d.due) });

/* ───────── 창고 ───────── */

function RuleEdit({ offset, base, onChange, disabled }: { offset: number | null; base: Base; onChange: (offset: number | null, base: Base) => void; disabled?: boolean }) {
  const dir = offset == null ? 'none' : offset < 0 ? 'before' : offset > 0 ? 'after' : 'same';
  const n = offset ? Math.abs(offset) : 1;
  return (
    <div className="lk-cl-ruleedit" data-guard-skip>
      <select
        value={dir}
        disabled={disabled}
        aria-label="마감 기준"
        onChange={(e) => {
          const v = e.target.value;
          onChange(v === 'none' ? null : v === 'same' ? 0 : v === 'before' ? -n : n, base);
        }}
      >
        <option value="none">마감 없음</option>
        <option value="before">전</option>
        <option value="same">당일</option>
        <option value="after">후</option>
      </select>
      {(dir === 'before' || dir === 'after') && (
        <input
          type="number"
          min={1}
          max={60}
          value={n}
          disabled={disabled}
          aria-label="일수"
          onChange={(e) => {
            const k = Math.max(1, Math.min(60, Number(e.target.value) || 1));
            onChange(dir === 'before' ? -k : k, base);
          }}
        />
      )}
      {dir !== 'none' && (
        <select value={base} disabled={disabled} aria-label="기준 날" onChange={(e) => onChange(offset, e.target.value as Base)}>
          <option value="START">첫날 기준</option>
          <option value="END">마지막날 기준</option>
        </select>
      )}
    </div>
  );
}

function StoreDialog({
  meta,
  projectId,
  projectItems,
  siteTrades,
  canWrite,
  onClose,
  onPoured,
}: {
  meta: BoardMeta;
  projectId?: string;
  projectItems?: CItem[];
  siteTrades?: string[];
  canWrite: boolean;
  onClose: () => void;
  /** 현장에 담은 뒤 */
  onPoured?: (r: ListOne) => void;
}) {
  const [tpls, setTpls] = useState<CTpl[] | null>(null);
  const [view, setView] = useState<'items' | 'sets'>('items');
  const [trade, setTrade] = useState<string | null>(null);
  const [sel, setSel] = useState<string[]>([]);
  const [text, setText] = useState('');
  const [rule, setRule] = useState<{ offset: number | null; base: Base }>({ offset: null, base: 'START' });
  const [setName, setSetName] = useState<string | null>(null);
  const [edit, setEdit] = useState<{ id: string; text: string } | null>(null);
  const [manage, setManage] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<CTpl[]>('board/checklist/templates').then(setTpls).catch(fail);
  }, []);

  const rail = useMemo(() => {
    const names = meta.trades.filter((t) => !t.off).map((t) => t.name);
    for (const t of tpls ?? []) if (!names.includes(t.trade)) names.push(t.trade);
    return names.map((name) => ({ name, n: (tpls ?? []).filter((t) => t.trade === name).length, site: siteTrades?.includes(name) ?? false }));
  }, [meta.trades, tpls, siteTrades]);
  const cur = trade ?? rail.find((r) => r.n > 0)?.name ?? rail[0]?.name ?? '';
  const sets = useMemo(() => [...new Set((tpls ?? []).map((t) => t.setName).filter((x): x is string => !!x))], [tpls]);
  if (!tpls) {
    return (
      <BoardModal title="체크리스트 창고" onClose={onClose} wide>
        <Empty>불러오는 중…</Empty>
      </BoardModal>
    );
  }
  const list = tpls.filter((t) => t.trade === cur);
  const toggle = (id: string) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  const add = async () => {
    const v = text.trim();
    if (!v || !cur) return;
    try {
      const t = await api<CTpl>('board/checklist/templates', { body: { trade: cur, text: v, offset: rule.offset, base: rule.base } });
      setTpls([...tpls, t]);
      setText('');
    } catch (e) {
      fail(e);
    }
  };
  const patch = async (id: string, body: Partial<Pick<CTpl, 'text' | 'offset' | 'base' | 'setName'>>) => {
    try {
      const t = await api<CTpl>(`board/checklist/templates/${id}`, { method: 'PATCH', body });
      setTpls(tpls.map((x) => (x.id === id ? t : x)));
    } catch (e) {
      fail(e);
    }
  };
  const del = async (ids: string[]) => {
    if (!confirm(ids.length > 1 ? `고른 ${ids.length}개를 창고에서 지울까요?` : '이 항목을 창고에서 지울까요?')) return;
    try {
      await api('board/checklist/templates/remove', { body: { ids } });
      setTpls(tpls.filter((t) => !ids.includes(t.id)));
      setSel(sel.filter((x) => !ids.includes(x)));
      toast('창고에서 지웠어요.');
    } catch (e) {
      fail(e);
    }
  };
  const makeSet = async (ids: string[], name: string | null) => {
    try {
      setTpls(await api<CTpl[]>('board/checklist/templates/set', { body: { ids, setName: name } }));
      setSetName(null);
      setSel([]);
      toast(name ? `“${name}” 세트로 묶었어요.` : '세트에서 뺐어요.');
      if (name) setView('sets');
    } catch (e) {
      fail(e);
    }
  };
  const pour = async (path: string, body: Record<string, unknown>) => {
    if (!projectId || busy) return;
    setBusy(true);
    try {
      const r = await api<ListOne & { added: number; skipped: number }>(`board/checklist/${path}`, { body: { projectId, ...body } });
      toast(r.added ? `${r.added}개를 담았어요.${r.skipped ? ` 이미 있는 ${r.skipped}개는 건너뛰었어요.` : ''}` : '새로 담을 항목이 없어요. 이미 다 담겨 있어요.');
      onPoured?.(r);
      setSel([]);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  const fromSite = async () => {
    const ids = (projectItems ?? []).map((i) => i.id);
    if (!ids.length) return toast('이 현장에 항목이 없어요.');
    try {
      const r = await api<{ added: number; skipped: number; templates: CTpl[] }>('board/checklist/to-store', { body: { ids } });
      setTpls(r.templates);
      toast(r.added ? `${r.added}개를 창고에 넣었어요.` : '이미 창고에 다 있어요.');
    } catch (e) {
      fail(e);
    }
  };

  const row = (t: CTpl, inSet?: boolean) => (
    <div key={t.id} className={`lk-cl-trow ${sel.includes(t.id) ? 'on' : ''}`}>
      <input type="checkbox" data-guard-skip checked={sel.includes(t.id)} onChange={() => toggle(t.id)} aria-label={`${t.text} 고르기`} />
      <div className="grow">
        {edit?.id === t.id ? (
          <input
            autoFocus
            value={edit.text}
            maxLength={200}
            onChange={(e) => setEdit({ id: t.id, text: e.target.value })}
            onBlur={() => {
              if (edit.text.trim() && edit.text.trim() !== t.text) void patch(t.id, { text: edit.text.trim() });
              setEdit(null);
            }}
            onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && (e.target as HTMLInputElement).blur()}
          />
        ) : (
          <button type="button" className="txt" disabled={!canWrite} onClick={() => setEdit({ id: t.id, text: t.text })} title="눌러서 고치기">
            {t.text}
          </button>
        )}
        {inSet ? (
          <span className="lk-cl-chip" style={swatchStyle(t.trade, meta)}>
            {t.trade}
          </span>
        ) : (
          t.setName && <span className="tag">{t.setName}</span>
        )}
      </div>
      {inSet ? (
        <span className="xs mut">{t.offset == null ? '마감 없음' : ruleText(t.offset, t.base)}</span>
      ) : (
        <RuleEdit offset={t.offset} base={t.base} disabled={!canWrite} onChange={(offset, base) => void patch(t.id, { offset, base })} />
      )}
      {canWrite && (
        <button className="btn sm ghost lk-cl-ic" onClick={() => (inSet ? void makeSet([t.id], null) : void del([t.id]))} aria-label={inSet ? '세트에서 빼기' : '지우기'} title={inSet ? '세트에서 빼기' : '지우기'}>
          <Icon name={inSet ? 'x' : 'trash'} size={18} />
        </button>
      )}
    </div>
  );

  return (
    <BoardModal
      title="체크리스트 창고"
      onClose={onClose}
      wide
      cls="lk-cl-storewin"
      foot={
        <>
          <span className="sm mut">{sel.length ? `${sel.length}개 고름` : '회사 공용 · 모든 현장이 같이 써요'}</span>
          <span className="grow" />
          {canWrite && sel.length > 0 && (
            <>
              <button className="btn ghost dan" onClick={() => void del(sel)}>
                지우기
              </button>
              <button className="btn" onClick={() => setSetName('')}>
                세트로 묶기
              </button>
            </>
          )}
          {projectId && canWrite && (
            <button className="btn acc" disabled={!sel.length || busy} onClick={() => void pour('from-store', { templateIds: sel })}>
              이 현장에 담기
            </button>
          )}
        </>
      }
    >
      <div className="row lk-cl-storebar" data-guard-skip>
        <Seg2
          label="보기"
          value={view}
          onChange={setView}
          options={[
            ['items', `항목 ${tpls.length}`],
            ['sets', `세트 ${sets.length}`],
          ]}
        />
        <span className="grow" />
        {projectId && canWrite && (
          <>
            <button className="btn sm" disabled={busy} onClick={() => void pour('from-schedule', {})} title="이 현장 일정에 잡힌 공정의 창고 항목을 한 번에 담아요">
              일정 공정대로 전부 담기
            </button>
            {projectItems && (
            <button className="btn sm" onClick={() => void fromSite()} title="이 현장 체크리스트를 창고에 넣어요">
              이 현장 항목 넣기
            </button>
            )}
          </>
        )}
        {canWrite && (
          <button className="btn sm ghost" onClick={() => setManage(true)}>
            공정 관리
          </button>
        )}
      </div>

      {setName !== null && (
        <div className="row lk-cl-setname">
          <input
            autoFocus
            value={setName}
            maxLength={30}
            onChange={(e) => setSetName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && setName.trim() && void makeSet(sel, setName.trim())}
            placeholder="세트 이름 (예: 마감 전 고객 확인)"
            list="lk-cl-sets"
          />
          <datalist id="lk-cl-sets">
            {sets.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
          <button className="btn" disabled={!setName.trim()} onClick={() => void makeSet(sel, setName.trim())}>
            묶기
          </button>
          <button className="btn ghost" onClick={() => setSetName(null)}>
            그만두기
          </button>
        </div>
      )}

      {view === 'items' ? (
        <div className="lk-cl-store">
          <nav className="lk-cl-rail" aria-label="공정" data-guard-skip>
            {rail.map((r) => (
              <button key={r.name} type="button" className={r.name === cur ? 'on' : ''} onClick={() => setTrade(r.name)}>
                <span className="grow">{r.name}</span>
                {r.site && <i title="이 현장 일정에 있는 공정" />}
                {r.n > 0 && <small>{r.n}</small>}
              </button>
            ))}
            {canWrite && (
              <button type="button" className="add" onClick={() => setManage(true)}>
                <Icon name="plus" size={16} />
                공정 추가
              </button>
            )}
          </nav>
          <div className="lk-cl-tlist">
            <h4>
              {cur}
              <small>{list.length}개</small>
            </h4>
            {list.length === 0 && (
              <div className="lk-cl-none">
                <p>이 공정에 담아 둔 항목이 없어요.</p>
                {projectId && canWrite && (projectItems?.length ?? 0) > 0 && (
                  <button className="btn sm" onClick={() => void fromSite()}>
                    지금 현장 항목으로 시작
                  </button>
                )}
              </div>
            )}
            {list.map((t) => (
              row(t)
            ))}
            {canWrite && (
              <div className="lk-cl-tadd">
                <input
                  value={text}
                  maxLength={200}
                  data-guard-skip
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && void add()}
                  placeholder="항목을 적고 Enter — 저장되고 다음 줄이 바로 열려요"
                  aria-label="창고 항목"
                />
                <div className="row">
                  <span className="xs mut">마감 기준 · 그 공정 일정에서</span>
                  <RuleEdit offset={rule.offset} base={rule.base} onChange={(offset, base) => setRule({ offset, base })} />
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="lk-cl-sets">
          {sets.length === 0 && <Empty>세트가 없어요. 항목 보기에서 항목을 고르고 ‘세트로 묶기’를 눌러요.</Empty>}
          {sets.map((s) => {
            const rows = tpls.filter((t) => t.setName === s);
            const all = rows.every((r) => sel.includes(r.id));
            return (
              <section key={s}>
                <header className="row">
                  <b>{s}</b>
                  <small className="mut">{rows.length}개</small>
                  <span className="grow" />
                  <button className="btn sm" onClick={() => setSel(all ? sel.filter((x) => !rows.some((r) => r.id === x)) : [...new Set([...sel, ...rows.map((r) => r.id)])])}>
                    {all ? '고르기 풀기' : '전부 고르기'}
                  </button>
                  {canWrite && (
                    <button className="btn sm ghost" onClick={() => confirm(`“${s}” 세트를 풀까요? 항목은 창고에 남아요.`) && void makeSet(rows.map((r) => r.id), null)}>
                      세트 풀기
                    </button>
                  )}
                </header>
                {rows.map((t) => (
                  row(t, true)
                ))}
              </section>
            );
          })}
        </div>
      )}
      {manage && <TradeManager meta={meta} onClose={() => setManage(false)} />}
    </BoardModal>
  );
}

/* ───────── 현장 체크리스트 ───────── */

export function ProjectChecklist({ projectId }: { projectId: string }) {
  const meta = useBoardMeta();
  const { me } = useMe();
  const canWrite = me?.access.proj === 'WRITE';
  const [d, setD] = useState<ListOne | null>(null);
  const [tasks, setTasks] = useState<BTask[]>([]);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [edit, setEdit] = useState<{ id: string; draft: Draft } | null>(null);
  const [picking, setPicking] = useState<string[] | null>(null);
  const [store, setStore] = useState(false);
  const [doneOpen, setDoneOpen] = useState(false);
  const [estTrades, setEstTrades] = useState<string[]>([]);
  const [drag, setDrag] = useState<{ id: string; over: string | null } | null>(null);
  const [busy, setBusy] = useState(false);

  const loadTasks = useCallback(() => {
    api<{ tasks: BTask[]; estimateTrades?: string[] }>(`board/projects/${projectId}`)
      .then((r) => {
        setTasks(r.tasks);
        setEstTrades(r.estimateTrades ?? []);
      })
      .catch(() => setTasks([]));
  }, [projectId]);
  useEffect(() => {
    setD(null);
    api<ListOne>(`board/checklist?projectId=${projectId}`).then(setD).catch(fail);
    loadTasks();
  }, [projectId, loadTasks]);

  const now = todayStr();
  const todo = useMemo(() => {
    const l = (d?.items ?? []).filter((i) => !i.doneAt);
    return d?.sort === 'MANUAL' ? l.sort((a, b) => a.sort - b.sort) : l.sort(byDue);
  }, [d]);
  const done = useMemo(() => (d?.items ?? []).filter((i) => i.doneAt).sort((a, b) => (b.doneAt ?? '').localeCompare(a.doneAt ?? '')), [d]);

  if (!d || !meta) {
    return (
      <section className="lk-cl">
        <Empty>체크리스트를 불러오는 중…</Empty>
      </section>
    );
  }
  const put = (it: CItem) => setD({ ...d, items: d.items.some((x) => x.id === it.id) ? d.items.map((x) => (x.id === it.id ? it : x)) : [...d.items, it] });
  const manual = d.sort === 'MANUAL';

  const add = async () => {
    if (!draft.text.trim()) return toast('할 일을 적어 주세요.');
    if (busy) return;
    setBusy(true);
    try {
      put(await api<CItem>('board/checklist', { body: { projectId, ...draftBody(draft) } }));
      // 공정 · 담당자는 이어서 적기 쉽게 남겨 둔다
      setDraft({ ...draft, text: '' });
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  const patch = async (id: string, body: Record<string, unknown>, msg?: string) => {
    try {
      put(await api<CItem>(`board/checklist/${id}`, { method: 'PATCH', body }));
      if (msg) toast(msg);
      return true;
    } catch (e) {
      fail(e);
      return false;
    }
  };
  const del = async (it: CItem) => {
    if (!confirm(`“${it.text}” 항목을 지울까요?`)) return;
    try {
      await api(`board/checklist/${it.id}`, { method: 'DELETE' });
      setD({ ...d, items: d.items.filter((x) => x.id !== it.id) });
      toast('지웠어요.');
    } catch (e) {
      fail(e);
    }
  };
  const setSort = async (mode: ChecklistSort) => {
    setD({ ...d, sort: mode });
    try {
      await api('board/checklist/sort', { method: 'PUT', body: { projectId, mode } });
    } catch (e) {
      fail(e);
    }
  };
  const reorder = async (ids: string[]) => {
    const order = [...ids, ...done.map((x) => x.id)];
    setD({ ...d, items: d.items.map((x) => ({ ...x, sort: order.indexOf(x.id) })) });
    try {
      setD(await api<ListOne>('board/checklist/reorder', { body: { projectId, ids: order } }));
    } catch (e) {
      fail(e);
    }
  };
  const move = (id: string, to: string | number) => {
    const ids = todo.map((x) => x.id);
    const from = ids.indexOf(id);
    const at = typeof to === 'number' ? from + to : ids.indexOf(to);
    if (from < 0 || at < 0 || at >= ids.length || from === at) return;
    ids.splice(at, 0, ...ids.splice(from, 1));
    void reorder(ids);
  };
  const pourAll = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const r = await api<ListOne & { added: number; skipped: number; trades: number }>('board/checklist/from-schedule', { body: { projectId } });
      setD(r);
      toast(
        !r.trades
          ? '이 현장에 일정이 없어요. 일정을 먼저 넣어 주세요.'
          : r.added
            ? `일정 공정에 맞는 ${r.added}개를 담았어요.`
            : r.skipped
              ? '새로 담을 항목이 없어요. 이미 다 담겨 있어요.'
              : '일정 공정에 맞는 창고 항목이 없어요. 창고에 먼저 넣어 주세요.',
      );
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  const picked = d.items.filter((i) => picking?.includes(i.id));
  const toStore = async () => {
    try {
      const r = await api<{ added: number; skipped: number }>('board/checklist/to-store', { body: { ids: picking } });
      toast(r.added ? `${r.added}개를 창고에 넣었어요.${r.skipped ? ` 이미 있는 ${r.skipped}개는 건너뛰었어요.` : ''}` : '이미 창고에 다 있어요.');
      setPicking(null);
    } catch (e) {
      fail(e);
    }
  };

  const row = (it: CItem) => {
    const late = !it.doneAt && it.due && it.due < now;
    const on = picking?.includes(it.id);
    const dragOk = manual && canWrite && !picking && !it.doneAt;
    return (
      <li
        key={it.id}
        className={`lk-cl-row ${it.doneAt ? 'done' : ''} ${on ? 'on' : ''} ${drag?.over === it.id ? 'over' : ''} ${drag?.id === it.id ? 'drag' : ''}`}
        draggable={dragOk}
        onDragStart={(e) => {
          if (!dragOk) return;
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', it.id);
          setDrag({ id: it.id, over: null });
        }}
        onDragOver={(e) => {
          if (!drag || it.doneAt) return;
          e.preventDefault();
          if (drag.over !== it.id) setDrag({ ...drag, over: it.id });
        }}
        onDrop={(e) => {
          e.preventDefault();
          if (drag) move(drag.id, it.id);
          setDrag(null);
        }}
        onDragEnd={() => setDrag(null)}
      >
        {picking ? (
          <input type="checkbox" className="pick" checked={!!on} onChange={() => setPicking(on ? picking.filter((x) => x !== it.id) : [...picking, it.id])} aria-label={`${it.text} 고르기`} />
        ) : (
          <>
            {dragOk && (
              <span className="grip" title="끌어서 순서 바꾸기" aria-hidden="true">
                <Icon name="grip" size={18} />
              </span>
            )}
            <button
              type="button"
              className="chk"
              disabled={!canWrite}
              aria-pressed={!!it.doneAt}
              aria-label={it.doneAt ? '완료 되돌리기' : '완료로 표시'}
              title={it.doneAt ? '완료 되돌리기' : '완료로 표시'}
              onClick={() => void patch(it.id, { done: !it.doneAt }, it.doneAt ? '해야할 일로 되돌렸어요.' : '완료로 표시했어요.')}
            >
              {it.doneAt && <Icon name="check" size={16} />}
            </button>
          </>
        )}
        <div className="body">
          <p>{it.text}</p>
          <div className="meta">
            {it.trade && (
              <span className="lk-cl-chip" style={swatchStyle(it.trade, meta)}>
                {it.trade}
              </span>
            )}
            {it.due && (
              <span className={`due ${late ? 'late' : ''}`} title={it.dueTaskId ? `${it.dueTaskName} 일정에 연동 · ${ruleText(it.dueOffset ?? 0, it.dueBase ?? 'START')}` : '날짜 고정'}>
                <Icon name={it.dueTaskId ? 'link' : 'cal'} size={14} />
                {md(it.due)} ({WD[dow(it.due)]}){late && ` · ${dayDiff(it.due, now)}일 지남`}
                {it.dueTaskId && <small>{it.dueTaskName} {ruleText(it.dueOffset ?? 0, it.dueBase ?? 'START')}</small>}
              </span>
            )}
            {it.assignees.length > 0 && (
              <span className="who">
                <Icon name="user" size={14} />
                {it.assignees.join(', ')}
              </span>
            )}
            {it.doneAt && (
              <span className="who">
                {md(it.doneAt.slice(0, 10))} 완료{it.doneByName ? ` · ${it.doneByName}` : ''}
              </span>
            )}
          </div>
        </div>
        {!picking && (
          <div className="acts">
            {dragOk && (
              <span className="updown">
                <button className="btn sm ghost lk-cl-ic" onClick={() => move(it.id, -1)} aria-label="위로">
                  <Icon name="up" size={18} />
                </button>
                <button className="btn sm ghost lk-cl-ic" onClick={() => move(it.id, 1)} aria-label="아래로">
                  <Icon name="up" size={18} style={{ transform: 'rotate(180deg)' }} />
                </button>
              </span>
            )}
            {canWrite && !it.doneAt && (
              <button
                className="btn sm ghost lk-cl-ic"
                onClick={() => setEdit({ id: it.id, draft: { text: it.text, trade: it.trade, due: dueOf(it), assigneeIds: it.assigneeIds } })}
                aria-label="고치기"
                title="고치기"
              >
                <Icon name="pen" size={18} />
              </button>
            )}
            <button className="btn sm ghost lk-cl-ic" onClick={() => void copyText(talkText(d.project.name, [it]), '작업자에게 보낼 글을 복사했어요.')} aria-label="카톡 글 복사" title="작업자에게 카톡 복사">
              <Icon name="copy" size={18} />
            </button>
            {canWrite && (
              <button className="btn sm ghost lk-cl-ic" onClick={() => void del(it)} aria-label="지우기" title="지우기">
                <Icon name="trash" size={18} />
              </button>
            )}
          </div>
        )}
      </li>
    );
  };

  return (
    <section className="lk-cl" aria-label="체크리스트">
      <header className="lk-cl-head">
        <h3>
          체크리스트
          <small>
            해야할 일 {todo.length} · 완료 {done.length}
          </small>
        </h3>
        <span className="grow" />
        <div data-guard-skip>
          <Seg2 label="정렬" value={d.sort} onChange={(v) => void setSort(v)} options={(Object.keys(CHECKLIST_SORTS) as ChecklistSort[]).map((k) => [k, CHECKLIST_SORTS[k]])} />
        </div>
      </header>

      {canWrite && !picking && (
        <div className="lk-cl-add">
          <ItemFields
            meta={meta}
            tasks={tasks}
            estimate={estTrades}
            value={draft}
            onChange={setDraft}
            onEnter={() => void add()}
            action={
              <button className="btn acc" disabled={busy} onClick={() => void add()}>
                추가
              </button>
            }
          />
        </div>
      )}

      {picking ? (
        <div className="lk-cl-bar on">
          <b>{picking.length ? `${picking.length}개 고름` : '선택된 항목 없음'}</b>
          <button className="btn sm ghost" onClick={() => setPicking(picking.length === d.items.length ? [] : d.items.map((i) => i.id))}>
            {picking.length === d.items.length ? '모두 풀기' : '모두 고르기'}
          </button>
          <span className="grow" />
          <button className="btn sm" disabled={!picking.length} onClick={() => void copyText(talkText(d.project.name, picked), '고른 항목을 카톡 글로 복사했어요.')}>
            카톡 복사
          </button>
          {canWrite && (
            <button className="btn sm" disabled={!picking.length} onClick={() => void toStore()}>
              체크리스트 창고에 넣기
            </button>
          )}
          <button className="btn sm ghost" onClick={() => setPicking(null)}>
            취소
          </button>
        </div>
      ) : (
        <div className="lk-cl-bar">
          <button className="btn sm" disabled={!d.items.length} onClick={() => setPicking([])}>
            골라서 복사 · 담기
          </button>
          <button className="btn sm" onClick={() => setStore(true)}>
            체크리스트 창고
          </button>
          {canWrite && (
            <button className="btn sm" disabled={busy} onClick={() => void pourAll()} title="이 현장 일정에 잡힌 공정의 창고 항목을 한 번에 담아요. 다시 누르면 새 공정만 더해요">
              일정 공정대로 전부 담기
            </button>
          )}
          {manual && <span className="xs mut hint">끌어서 순서를 바꿔요. 마감일순으로 돌아가도 이 순서는 남아요.</span>}
        </div>
      )}

      <h4 className="lk-cl-sub">해야할 일 {todo.length}개</h4>
      {todo.length === 0 ? (
        <p className="lk-cl-empty">해야할 항목이 없어요.</p>
      ) : (
        <ul className="lk-cl-list">
          {todo.map((it) => (
            row(it)
          ))}
        </ul>
      )}

      <button type="button" className="lk-cl-sub fold" onClick={() => setDoneOpen(!doneOpen)} aria-expanded={doneOpen}>
        <Icon name="check" size={16} />
        완료된 일 {done.length}개
        <Icon name="chevD" size={16} style={{ transform: doneOpen ? 'rotate(180deg)' : undefined }} />
      </button>
      {doneOpen &&
        (done.length === 0 ? (
          <p className="lk-cl-empty">아직 완료한 항목이 없어요.</p>
        ) : (
          <ul className="lk-cl-list">
            {done.map((it) => (
              row(it)
            ))}
          </ul>
        ))}

      {edit && (
        <BoardModal
          title="항목 고치기"
          onClose={() => setEdit(null)}
          width={560}
          foot={
            <>
              <span className="grow" />
              <button className="btn ghost" onClick={() => setEdit(null)}>
                취소
              </button>
              <button
                className="btn acc"
                onClick={async () => {
                  if (!edit.draft.text.trim()) return toast('할 일을 적어 주세요.');
                  if (await patch(edit.id, draftBody(edit.draft), '저장했어요.')) setEdit(null);
                }}
              >
                저장
              </button>
            </>
          }
        >
          <ItemFields meta={meta} tasks={tasks} estimate={estTrades} value={edit.draft} onChange={(draft) => setEdit({ id: edit.id, draft })} autoFocus />
        </BoardModal>
      )}
      {store && (
        <StoreDialog
          meta={meta}
          projectId={projectId}
          projectItems={d.items}
          siteTrades={[...tasks.map((t) => t.trade), ...estTrades]}
          canWrite={!!canWrite}
          onClose={() => setStore(false)}
          onPoured={(r) => setD({ project: r.project, sort: r.sort, items: r.items })}
        />
      )}
    </section>
  );
}

/* ───────── 빠른 추가 창 (홈 등 다른 화면에서) ───────── */

export function ChecklistAddDialog({ projectId, onClose, onSaved }: { projectId?: string; onClose: () => void; onSaved?: () => void }) {
  const { me } = useMe();
  const meta = useBoardMeta();
  const [projects, setProjects] = useState<{ id: string; name: string; status: string }[] | null>(null);
  const [pid, setPid] = useState(projectId ?? '');
  const [q, setQ] = useState('');
  const [tasks, setTasks] = useState<BTask[]>([]);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [store, setStore] = useState(false);
  const [company, setCompany] = useState(false);

  useEffect(() => {
    if (projectId) return;
    api<{ id: string; name: string; status: string; deletedAt?: string | null }[]>('projects')
      .then((l) => setProjects(l.filter((p) => !p.deletedAt)))
      .catch(fail);
  }, [projectId]);
  useEffect(() => {
    setTasks([]);
    if (!pid) return;
    api<{ tasks: BTask[] }>(`board/projects/${pid}`)
      .then((r) => setTasks(r.tasks))
      .catch(() => setTasks([]));
  }, [pid]);

  const save = async () => {
    if (!pid) return toast('현장을 골라 주세요.');
    if (!draft.text.trim()) return toast('할 일을 적어 주세요.');
    if (busy) return;
    setBusy(true);
    try {
      await api('board/checklist', { body: { projectId: pid, ...draftBody(draft) } });
      toast('체크리스트에 넣었어요.');
      onSaved?.();
      onClose();
    } catch (e) {
      fail(e);
      setBusy(false);
    }
  };
  const shown = (projects ?? []).filter((p) => hit(q, p.name));
  if (company)
    return (
      <OfficeAddDialog
        mode="todo"
        onClose={onClose}
        onSaved={() => {
          onSaved?.();
          onClose();
        }}
      />
    );
  if (store && meta && pid)
    return (
      <StoreDialog
        meta={meta}
        projectId={pid}
        siteTrades={tasks.map((t) => t.trade)}
        canWrite
        onClose={() => setStore(false)}
        onPoured={() => {
          onSaved?.();
          onClose();
        }}
      />
    );
  return (
    <BoardModal
      title="체크리스트 추가"
      onClose={onClose}
      width={560}
      foot={
        <>
          {meta && pid && (
            <button className="btn" onClick={() => setStore(true)}>
              창고에서 담기
            </button>
          )}
          <span className="grow" />
          <button className="btn ghost" onClick={onClose}>
            취소
          </button>
          <button className="btn acc" disabled={busy || !meta || !pid || !draft.text.trim()} onClick={() => void save()}>
            추가
          </button>
        </>
      }
    >
      {!projectId && me?.access.office === 'WRITE' && (
        <div className="seg" role="tablist" data-guard-skip>
          <button role="tab" aria-selected className="on">
            현장 할 일
          </button>
          <button role="tab" aria-selected={false} onClick={() => setCompany(true)}>
            회사 할 일
          </button>
        </div>
      )}
      {!projectId && (
        <div className="lk-cl-proj">
          <label htmlFor="lk-cl-pq">현장</label>
          {pid ? (
            <div className="row lk-cl-picked">
              <b className="grow">{projects?.find((p) => p.id === pid)?.name ?? '현장'}</b>
              <button
                className="btn sm"
                onClick={() => {
                  setPid('');
                  // 현장이 바뀌면 일정 연동은 맞지 않는다
                  setDraft({ ...draft, due: draft.due.kind === 'task' ? { kind: 'none' } : draft.due });
                }}
              >
                바꾸기
              </button>
            </div>
          ) : (
            <>
              <input id="lk-cl-pq" data-guard-skip value={q} onChange={(e) => setQ(e.target.value)} placeholder="현장 이름 · 초성으로 찾기" />
              <div className="lk-bd-picks">
                {!projects && <p className="sm mut">불러오는 중…</p>}
                {projects && shown.length === 0 && <p className="sm mut">찾는 현장이 없어요.</p>}
                {shown.map((p) => (
                  <button key={p.id} type="button" onClick={() => setPid(p.id)}>
                    <span className="grow">
                      <b>{p.name}</b>
                    </span>
                    <Icon name="chevR" size={18} />
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}
      {meta && (projectId || pid) && <ItemFields meta={meta} tasks={tasks} value={draft} onChange={setDraft} onEnter={() => void save()} autoFocus />}
    </BoardModal>
  );
}

/* ───────── 현장 일정 화면 아래 묶음 (모든 현장) ───────── */

export function ChecklistBundle() {
  const { me } = useMe();
  const canWrite = me?.access.proj === 'WRITE';
  const [d, setD] = useState<{ projects: CProject[]; items: CItem[] } | null>(null);
  const [pid, setPid] = useState('');
  const [more, setMore] = useState(false);
  /** 방금 체크한 일. 잠깐 제자리에 두었다가 완료된 일로 한꺼번에 옮긴다 (줄이 밀려 다른 것을 누르지 않게) */
  const [held, setHeld] = useState<string[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const busy = useRef(new Set<string>());
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  useEffect(() => {
    // 프로젝트 메뉴 권한이 없으면 조용히 아무것도 그리지 않는다
    api<{ projects: CProject[]; items: CItem[] }>('board/checklist')
      .then(setD)
      .catch(() => setD(null));
  }, []);
  if (!d) return null;

  const name = (id: string) => d.projects.find((p) => p.id === id)?.name ?? '현장';
  const items = d.items.filter((i) => !pid || i.projectId === pid);
  const left = items.filter((i) => !i.doneAt).length;
  const todo = items.filter((i) => !i.doneAt || held.includes(i.id)).sort(byDue);
  const finished = items.filter((i) => i.doneAt).length;
  const done = items.filter((i) => i.doneAt && !held.includes(i.id)).sort((a, b) => (b.doneAt ?? '').localeCompare(a.doneAt ?? ''));
  const now = todayStr();

  const toggle = async (it: CItem) => {
    if (busy.current.has(it.id)) return;
    busy.current.add(it.id);
    try {
      const r = await api<CItem>(`board/checklist/${it.id}`, { method: 'PATCH', body: { done: !it.doneAt } });
      setD((v) => v && { ...v, items: v.items.map((x) => (x.id === it.id ? r : x)) });
      setHeld((v) => (r.doneAt ? [...v, it.id] : v.filter((x) => x !== it.id)));
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setHeld([]), 5000);
      toast(r.doneAt ? '완료로 표시했어요.' : '해야할 일로 되돌렸어요.');
    } catch (e) {
      fail(e);
    } finally {
      busy.current.delete(it.id);
    }
  };
  const del = async (it: CItem) => {
    if (!confirm(`“${it.text}” 항목을 지울까요?`)) return;
    try {
      await api(`board/checklist/${it.id}`, { method: 'DELETE' });
      setD({ ...d, items: d.items.filter((x) => x.id !== it.id) });
      toast('지웠어요.');
    } catch (e) {
      fail(e);
    }
  };
  const row = (it: CItem) => {
    const late = !it.doneAt && it.due && it.due < now;
    return (
      <li key={it.id} className={`lk-cl-row ${it.doneAt ? 'done' : ''}`}>
        <button
          type="button"
          className="chk"
          disabled={!canWrite}
          aria-pressed={!!it.doneAt}
          aria-label={`${it.text} ${it.doneAt ? '완료 되돌리기' : '완료로 표시'}`}
          title={it.doneAt ? '완료 되돌리기' : '완료로 표시'}
          onClick={() => void toggle(it)}
        >
          {it.doneAt && <Icon name="check" size={16} />}
        </button>
        <div className="body">
          <p>{it.text}</p>
          <div className="meta">
            <Link href={`/proj/${it.projectId}?tab=sched`} className="site">
              {name(it.projectId)}
            </Link>
            {it.trade && <span>{it.trade}</span>}
            {it.due && (
              <span className={`due ${late ? 'late' : ''}`}>
                <Icon name={it.dueTaskId ? 'link' : 'cal'} size={14} />
                {md(it.due)}
                {late && ` · ${dayDiff(it.due, now)}일 지남`}
              </span>
            )}
            <span className="who">
              {md(it.createdAt.slice(0, 10))} 등록{it.byName ? ` · ${it.byName}` : ''}
            </span>
          </div>
        </div>
        <div className="acts">
          {canWrite && held.includes(it.id) && (
            <button className="btn sm" onClick={() => void toggle(it)}>
              되돌리기
            </button>
          )}
          <button className="btn sm ghost lk-cl-ic" onClick={() => void copyText(talkText(name(it.projectId), [it]), '작업자에게 보낼 글을 복사했어요.')} aria-label="카톡 글 복사" title="작업자에게 카톡 복사">
            <Icon name="copy" size={18} />
          </button>
          {canWrite && (
            <button className="btn sm ghost lk-cl-ic" onClick={() => void del(it)} aria-label="지우기" title="지우기">
              <Icon name="x" size={18} />
            </button>
          )}
        </div>
      </li>
    );
  };
  return (
    <section className="lk-cl bundle" aria-label="체크리스트">
      <header className="lk-cl-head">
        <h3>
          체크리스트
          <small>
            총 {items.length}건 · 진행 {left} · 완료 {finished}
          </small>
        </h3>
        <span className="grow" />
        <select value={pid} onChange={(e) => setPid(e.target.value)} aria-label="현장 고르기">
          <option value="">모든 프로젝트</option>
          {d.projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </header>
      <h4 className="lk-cl-sub">해야할 일 ({left})</h4>
      {todo.length === 0 ? (
        <p className="lk-cl-empty">해야할 항목이 없어요. 현장 → 일정 탭 아래에서 넣어요.</p>
      ) : (
        <ul className="lk-cl-list">
          {todo.map((it) => (
            row(it)
          ))}
        </ul>
      )}
      {done.length > 0 && (
        <>
          <h4 className="lk-cl-sub">
            <Icon name="check" size={16} />
            완료된 일 ({done.length})
          </h4>
          <ul className="lk-cl-list">
            {(more ? done : done.slice(0, 5)).map((it) => (
              row(it)
            ))}
          </ul>
          {done.length > 5 && (
            <button className="btn sm ghost lk-cl-more" onClick={() => setMore(!more)}>
              {more ? '접기' : `${done.length - 5}개 더 보기`}
            </button>
          )}
        </>
      )}
    </section>
  );
}
