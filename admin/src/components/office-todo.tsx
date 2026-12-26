'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { TODO_VISIBILITY } from '@the-besir/shared';
import { Icon, toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { OfficeAddDialog } from './office-add-dialog';
import { NONE, PeopleChips, PrintButton, Who } from './office-bits';
import { mdShort, projectLabel, projectTone, timeLabel, type OfBase, type OfCheck, type OfTodo } from './office-lib';

interface Board {
  today: string;
  todos: OfTodo[];
  checks: OfCheck[];
}
type Col = 'star' | 'open' | 'done';
type Card = { kind: 'todo'; t: OfTodo } | { kind: 'check'; t: OfCheck };
const COLS: { key: Col; label: string }[] = [
  { key: 'star', label: '중요' },
  { key: 'open', label: '미완료' },
  { key: 'done', label: '완료' },
];

const colOf = (x: Card): Col => (x.t.doneAt ? 'done' : x.t.important ? 'star' : 'open');
const ownerOf = (x: Card) => x.t.assigneeIds[0] ?? NONE;
const dueOf = (x: Card) => x.t.dueDate;
const idOf = (x: Card) => `${x.kind}:${x.t.id}`;

/**
 * 할 일 판: 담당자 줄 × 중요 / 미완료 / 완료. 회사 할 일(Todo)과 현장 체크리스트(ChecklistItem)를 한 판에 모은다.
 * 완료 체크 · 별 · 담당자 더하기는 누르는 즉시 저장되고, 카드는 칸 사이로 끌어 담당자 · 상태를 바꾼다.
 */
export function OfficeTodo({ base, onChanged }: { base: OfBase; onChanged: () => void }) {
  const [data, setData] = useState<Board | null>(null);
  const [people, setPeople] = useState<string[]>([]);
  const [add, setAdd] = useState<{ todo?: OfTodo; check?: OfCheck; assigneeId?: string | null } | null>(null);
  const [drag, setDrag] = useState<Card | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [whoFor, setWhoFor] = useState<string | null>(null);

  const load = useCallback(() => {
    api<Board>('office/todos')
      .then(setData)
      .catch((e: Error) => toast(e.message));
  }, []);
  useEffect(load, [load]);

  const cards = useMemo<Card[]>(() => (data ? [...data.todos.map((t) => ({ kind: 'todo' as const, t })), ...data.checks.map((c) => ({ kind: 'check' as const, t: c }))] : []), [data]);
  const today = data?.today ?? '';
  const late = (x: Card) => colOf(x) !== 'done' && !!dueOf(x) && dueOf(x)! < today;
  const sum = {
    open: cards.filter((x) => colOf(x) !== 'done').length,
    late: cards.filter(late).length,
    star: cards.filter((x) => colOf(x) === 'star').length,
    done: cards.filter((x) => colOf(x) === 'done').length,
  };

  const rows = [...base.members.map((m) => ({ id: m.id, name: m.name, job: m.jobRole })), { id: NONE, name: '담당 미지정', job: null as string | null }].filter((r) => !people.length || people.includes(r.id));
  const known = new Set(base.members.map((m) => m.id));
  const rowOf = (x: Card) => (known.has(ownerOf(x)) ? ownerOf(x) : NONE);

  /** 바로 저장: 화면을 먼저 바꾸고 실패하면 다시 불러온다 */
  const patch = async (x: Card, body: Record<string, unknown>, local: Partial<OfTodo>) => {
    const swap = <T extends OfTodo>(list: T[]) => list.map((y) => (y.id === x.t.id ? { ...y, ...local } : y));
    setData((d) => d && (x.kind === 'todo' ? { ...d, todos: swap(d.todos) } : { ...d, checks: swap(d.checks) }));
    try {
      await api(`office/${x.kind === 'todo' ? 'todos' : 'checks'}/${x.t.id}`, { method: 'PATCH', body });
      onChanged();
    } catch (e) {
      toast((e as Error).message);
      load();
    }
  };
  const toggleDone = (x: Card) => void patch(x, { done: !x.t.doneAt }, { doneAt: x.t.doneAt ? null : new Date().toISOString() });

  const drop = (row: string, col: Col) => {
    const x = drag;
    setDrag(null);
    setOver(null);
    if (!x) return;
    const t = x.t;
    const rest = t.assigneeIds.slice(1).filter((id) => id !== row);
    const assigneeIds = row === NONE ? [] : [row, ...rest];
    const same = (t.assigneeIds[0] ?? NONE) === row;
    const body: Record<string, unknown> = {};
    const local: Partial<OfTodo> = {};
    if (!same) {
      body.assigneeIds = assigneeIds;
      local.assigneeIds = assigneeIds;
    }
    const cur: Col = t.doneAt ? 'done' : t.important ? 'star' : 'open';
    if (cur !== col) {
      body.done = col === 'done';
      local.doneAt = col === 'done' ? (t.doneAt ?? new Date().toISOString()) : null;
      if (col !== 'done') {
        body.important = col === 'star';
        local.important = col === 'star';
      }
    }
    if (Object.keys(body).length) void patch(x, body, local);
  };

  const card = (x: Card) => {
    const done = colOf(x) === 'done';
    const due = dueOf(x);
    const t = x.t;
    const id = idOf(x);
    const p = x.kind === 'check' ? base.projects.find((y) => y.id === x.t.projectId) : undefined;
    const tone = projectTone(p);
    return (
      <div
        key={id}
        className={`lk-of-td ${done ? 'done' : ''} ${drag && idOf(drag) === id ? 'drag' : ''}`}
        draggable
        onDragStart={(e) => {
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', t.id);
          setDrag(x);
        }}
        onDragEnd={() => {
          setDrag(null);
          setOver(null);
        }}
      >
        <button type="button" className={`ck ${done ? 'on' : ''}`} role="checkbox" aria-checked={done} aria-label={`${t.title} 완료`} onClick={() => toggleDone(x)}>
          {done && <Icon name="check" size={14} />}
        </button>
        <div className="b">
          <span className="t">{t.title}</span>
          <span className="m">
            {x.kind === 'check' && (
              <Link className="site" href={`/proj/${x.t.projectId}`} draggable={false} style={tone ? { background: tone.bg, color: tone.fg } : undefined} title="현장 체크리스트에 있는 일이에요. 누르면 현장으로 가요">
                {projectLabel(p)}
              </Link>
            )}
            {x.kind === 'check' && x.t.trade && <span>{x.t.trade}</span>}
            {t.tag && <span className="tg">{t.tag}</span>}
            {due && <span className={late(x) ? 'late' : ''}>{t.startDate ? `${mdShort(t.startDate)}–` : ''}{mdShort(due)}{t.dueTime ? ` ${timeLabel(t.dueTime)}` : ''}{late(x) ? ' 지남' : ' 까지'}</span>}
            {t.visibility !== 'ALL' && (
              <span title={TODO_VISIBILITY[t.visibility as keyof typeof TODO_VISIBILITY]?.desc}>
                <Icon name="lock" size={12} /> {TODO_VISIBILITY[t.visibility as keyof typeof TODO_VISIBILITY]?.label}
              </span>
            )}
            {t.assigneeIds.slice(1).map((id) => (
              <Who key={id} name={base.members.find((m) => m.id === id)?.name ?? '?'} />
            ))}
          </span>
          {whoFor === id && (
            <div className="who" data-guard-skip>
              {base.members.map((m) => (
                <label key={m.id}>
                  <input
                    type="checkbox"
                    checked={t.assigneeIds.includes(m.id)}
                    onChange={() => {
                      const ids = t.assigneeIds.includes(m.id) ? t.assigneeIds.filter((y) => y !== m.id) : [...t.assigneeIds, m.id];
                      void patch(x, { assigneeIds: ids }, { assigneeIds: ids });
                    }}
                  />
                  {m.name}
                </label>
              ))}
              <button type="button" className="btn xs" onClick={() => setWhoFor(null)}>
                닫기
              </button>
            </div>
          )}
        </div>
        <div className="a">
          <button type="button" className={`st ${t.important ? 'on' : ''}`} aria-pressed={t.important} aria-label="중요" title="중요 — 달력에도 보여요" onClick={() => void patch(x, { important: !t.important }, { important: !t.important })}>
            <Icon name="star" size={16} />
          </button>
          <button type="button" aria-label="담당자 더하기" title="담당자 더하기" aria-expanded={whoFor === id} onClick={() => setWhoFor(whoFor === id ? null : id)}>
            <Icon name="users" size={16} />
          </button>
          <button type="button" aria-label="고치기" title="고치기" onClick={() => setAdd(x.kind === 'todo' ? { todo: x.t } : { check: x.t })}>
            <Icon name="pen" size={16} />
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="lk-of-todo">
      <p className="lk-of-print">할 일 · {today.replaceAll('-', '. ')}</p>
      <PeopleChips members={base.members} value={people} onChange={setPeople} />
      <div className="lk-of-bar">
        <div className="lk-of-sum">
          <span>
            미완료 <b>{sum.open}</b>
          </span>
          <span className={sum.late ? 'late' : ''}>
            지남 <b>{sum.late}</b>
          </span>
          <span>
            <Icon name="star" size={14} />
            중요 <b>{sum.star}</b>
          </span>
          <span className="ok">
            <Icon name="check" size={14} />
            완료 <b>{sum.done}</b>
          </span>
        </div>
        <span className="grow" />
        <span className="only-wide">
          <PrintButton title="이 판을 인쇄하거나 PDF 로 저장해요" />
        </span>
        <button type="button" className="btn sm acc no-print" onClick={() => setAdd({})}>
          <Icon name="plus" size={16} />
          업무 추가
        </button>
      </div>

      {!data ? (
        <p className="empty">불러오는 중이에요…</p>
      ) : (
        <div className="lk-of-board">
          <div className="heads" aria-hidden="true">
            <span />
            {COLS.map((c) => (
              <span key={c.key} className={c.key}>
                {c.key === 'star' && <Icon name="star" size={14} />}
                {c.key === 'done' && <Icon name="check" size={14} />}
                {c.label}
              </span>
            ))}
          </div>
          {rows.map((r) => {
            const mine = cards.filter((x) => rowOf(x) === r.id);
            const open = mine.filter((x) => colOf(x) !== 'done').length;
            const lateN = mine.filter(late).length;
            return (
              <section key={r.id} className="prow" aria-label={`${r.name} 할 일`}>
                <header>
                  <Who name={r.id === NONE ? '?' : r.name} />
                  <div>
                    <b>{r.name}</b>
                    {r.job && <span className="xs mut"> {r.job}</span>}
                    <p className="xs mut">
                      미완료 {open}
                      {lateN > 0 && <span className="late"> · 지남 {lateN}</span>}
                    </p>
                  </div>
                  <button type="button" className="btn xs ghost no-print" aria-label={`${r.name} 업무 추가`} onClick={() => setAdd({ assigneeId: r.id === NONE ? null : r.id })}>
                    <Icon name="plus" size={14} />
                  </button>
                </header>
                {COLS.map((c) => {
                  const list = mine.filter((x) => colOf(x) === c.key).sort((x, y) => (dueOf(x) ?? '9').localeCompare(dueOf(y) ?? '9'));
                  const key = `${r.id}:${c.key}`;
                  return (
                    <div
                      key={c.key}
                      className={`well ${c.key} ${over === key ? 'over' : ''}`}
                      data-label={c.label}
                      onDragOver={(e) => {
                        if (!drag) return;
                        e.preventDefault();
                        if (over !== key) setOver(key);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        drop(r.id, c.key);
                      }}
                    >
                      {list.length > 0 && <h4>{c.label}</h4>}
                      {list.map(card)}
                    </div>
                  );
                })}
              </section>
            );
          })}
          {!cards.length && <p className="lk-of-hint">아직 할 일이 없어요. [업무 추가]로 첫 할 일을 적어 보세요. 현장 체크리스트 항목도 이 판에 함께 보여요.</p>}
        </div>
      )}

      {add && (
        <OfficeAddDialog
          base={base}
          mode="todo"
          todo={add.todo}
          check={add.check}
          assigneeId={add.assigneeId}
          onClose={() => setAdd(null)}
          onSaved={() => {
            setAdd(null);
            load();
            onChanged();
          }}
        />
      )}
    </div>
  );
}
