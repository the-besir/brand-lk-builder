'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { BOARD_FONT_MAX, BOARD_FONT_MIN, BOARD_PREFS_DEFAULT, MILESTONE_STATE, OFFICE_ALARMS } from '@the-besir/shared';
import { Icon, toast } from '@the-besir/ui';
import { api, useCan } from '@the-besir/web/client';
import { ColorSettings, TradeManager } from './board-dialogs';
import { isAsVisit, manwon, projectSwatch, savePrefs, teamSwatch, useBoardMeta, userSwatch } from './board-lib';
import { OfficeAddDialog } from './office-add-dialog';
import { NONE, PeopleChips, Pop, PrintButton, Who, matchPeople } from './office-bits';
import {
  WD,
  addDays,
  addMonths,
  dateOf,
  holidayOf,
  mapUrl,
  mdLong,
  mdShort,
  memberTone,
  projectLabel,
  projectTone,
  timeLabel,
  todayIso,
  usePhone,
  useStored,
  weekStartOf,
  won,
  type MapApp,
  type OfBase,
  type OfCalendar,
  type OfCheck,
  type OfEvent,
  type OfPay,
  type OfTodo,
  type OfVisit,
} from './office-lib';

interface ViewSet {
  font: number;
  color: 'project' | 'person';
  weekStart: 0 | 1;
}
const VIEW0: ViewSet = { font: BOARD_PREFS_DEFAULT.font, color: 'project', weekStart: BOARD_PREFS_DEFAULT.weekStart };
const CAP = 4;

/** 결제 대기 지출의 지급 예정 (지출 관리의 지급 일정을 켠 회사만) */
interface OfOut {
  id: string;
  due: string;
  title: string;
  item: string;
  amount: number;
  project: string;
}
type Item = { kind: 'visit'; v: OfVisit } | { kind: 'out'; o: OfOut } | { kind: 'event'; e: OfEvent } | { kind: 'pay'; p: OfPay } | { kind: 'todo'; t: OfCalendar['todos'][number] };

/** 수금 카드 상태 글과 색 */
const payTone = (p: OfPay) => (p.state === 'PAID' ? 'paid' : p.state === 'OVERDUE' ? 'late' : p.state === 'PARTIAL' ? 'part' : 'due');

/**
 * 사무실 달력: 월간(오늘부터 5주 · 한 달) / 주간. 칸을 누르면 하루 패널, 수금 카드는 수금 창.
 * 일정 카드는 다른 날로 끌어 옮길 수 있다(반복 일정 제외).
 */
export function OfficeCalendar({ base, view, onChanged }: { base: OfBase; view: 'month' | 'week'; onChanged: () => void }) {
  const can = useCan();
  const phone = usePhone();
  const today = todayIso();
  const [mode, setMode] = useStored<'today' | 'month'>('lk.office.calMode', 'today');
  // 글씨 크기 · 색 기준 · 주 시작은 현장 일정과 같은 보기 설정(계정)을 쓴다. 현장 일정을 못 보는 사람은 이 브라우저에 둔다
  const meta = useBoardMeta(true);
  const [local, setLocal] = useStored<ViewSet>('lk.office.calView2', VIEW0);
  const set: ViewSet = meta ? { font: meta.prefs.font, color: meta.prefs.colorBy === 'owner' ? 'person' : 'project', weekStart: meta.prefs.weekStart } : local;
  const setSet = (n: ViewSet) => (meta ? savePrefs({ font: n.font, colorBy: n.color === 'person' ? 'owner' : 'project', weekStart: n.weekStart }) : setLocal(n));
  const font = Math.min(BOARD_FONT_MAX, Math.max(BOARD_FONT_MIN, set.font));
  const [dlg, setDlg] = useState<'colors' | 'trades' | null>(null);
  const [anchor, setAnchor] = useState(today);
  const [data, setData] = useState<OfCalendar | null>(null);
  const [outs, setOuts] = useState<OfOut[]>([]);
  const [payOnly, setPayOnly] = useState(false);
  const [people, setPeople] = useState<string[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [day, setDay] = useState<string | null>(null);
  const [pay, setPay] = useState<OfPay | null>(null);
  const [add, setAdd] = useState<{ date: string; event?: OfEvent; todo?: OfTodo; check?: OfCheck } | null>(null);
  const [drag, setDrag] = useState<{ e: OfEvent; from: string } | null>(null);
  const [over, setOver] = useState<string | null>(null);

  // 보이는 기간
  const range = useMemo(() => {
    if (view === 'week') {
      const from = weekStartOf(anchor, set.weekStart);
      return { from, to: addDays(from, 6), weeks: 1 };
    }
    if (mode === 'today') {
      const from = weekStartOf(anchor, set.weekStart);
      return { from, to: addDays(from, 34), weeks: 5 };
    }
    const first = `${anchor.slice(0, 7)}-01`;
    const from = weekStartOf(first, set.weekStart);
    const last = addDays(addMonths(first, 1), -1);
    const to = addDays(weekStartOf(last, set.weekStart), 6);
    return { from, to, weeks: Math.round((dateOf(to).getTime() - dateOf(from).getTime()) / 86_400_000 + 1) / 7 };
  }, [view, mode, anchor, set.weekStart]);

  const load = useCallback(() => {
    api<OfCalendar>(`office/calendar?from=${range.from}&to=${range.to}`)
      .then(setData)
      .catch((e: Error) => toast(e.message));
    // 지출을 볼 수 없는 사람에게는 지급 예정이 없다
    api<OfOut[]>(`spend/due?from=${range.from}&to=${range.to}`)
      .then(setOuts)
      .catch(() => setOuts([]));
  }, [range.from, range.to]);
  useEffect(load, [load]);

  const step = (n: number) => setAnchor(view === 'week' ? addDays(anchor, 7 * n) : mode === 'today' ? addDays(anchor, 35 * n) : addMonths(`${anchor.slice(0, 7)}-01`, n));
  const days = useMemo(() => Array.from({ length: range.weeks * 7 }, (_, i) => addDays(range.from, i)), [range]);
  const month = anchor.slice(0, 7);

  const periodLabel =
    view === 'week'
      ? `${range.from.slice(0, 4)}년 ${Number(range.from.slice(5, 7))}월 ${Math.ceil((Number(range.from.slice(8, 10)) + dateOf(`${range.from.slice(0, 7)}-01`).getDay()) / 7)}주 (${mdShort(range.from).replace('/', '.')} – ${mdShort(range.to).replace('/', '.')})`
      : mode === 'today'
        ? `${mdShort(range.from)} – ${mdShort(range.to)}`
        : `${anchor.slice(0, 4)}. ${Number(anchor.slice(5, 7))}`;

  const usedTags = useMemo(() => [...new Set((data?.events ?? []).map((e) => e.tag).filter((t): t is string => !!t))].sort(), [data]);

  // 날짜별 항목 (필터 적용)
  const byDay = useMemo(() => {
    const m = new Map<string, Item[]>();
    const push = (d: string, it: Item) => {
      if (d < range.from || d > range.to) return;
      const a = m.get(d);
      if (a) a.push(it);
      else m.set(d, [it]);
    };
    if (!data) return m;
    if (!payOnly) {
      for (const e of data.events) {
        if (!matchPeople(people, e.assigneeIds, e.allStaff)) continue;
        if (tags.length && !(e.tag && tags.includes(e.tag))) continue;
        for (let d = e.date; d <= (e.endDate ?? e.date); d = addDays(d, 1)) push(d, { kind: 'event', e });
      }
      if (!tags.length)
        for (const t of data.todos) {
          if (!t.dueDate || !matchPeople(people, t.assigneeIds)) continue;
          push(t.dueDate, { kind: 'todo', t });
        }
    }
    if (!tags.length && (payOnly || !people.length)) for (const p of data.pays) push(p.dueDate, { kind: 'pay', p });
    if (!tags.length && !payOnly && !people.length) for (const o of outs) push(o.due, { kind: 'out', o });
    if (!tags.length && !payOnly && !people.length) for (const v of data.visits ?? []) push(v.date, { kind: 'visit', v });
    const rank = { pay: 0, visit: 1, event: 1, todo: 2, out: 3 };
    for (const a of m.values()) a.sort((x, y) => rank[x.kind] - rank[y.kind] || (x.kind === 'event' && y.kind === 'event' ? (x.e.time ?? '').localeCompare(y.e.time ?? '') : 0));
    return m;
  }, [data, outs, payOnly, people, tags, range]);

  const projectOf = (id: string | null | undefined) => base.projects.find((p) => p.id === id);
  const memberOf = (id: string | undefined) => base.members.find((m) => m.id === id);
  const toneOf = (e: OfEvent) => {
    if (set.color === 'person') return meta && e.assigneeIds[0] ? userSwatch(e.assigneeIds[0], meta.colors) : memberTone(base.members, e.assigneeIds[0]);
    if (meta && isAsVisit(e)) return teamSwatch('as', meta.colors);
    const p = projectOf(e.projectId);
    return meta && p ? projectSwatch(p, meta.colors) : projectTone(p);
  };
  const whoLabel = (e: OfEvent) => (e.allStaff ? '전 직원' : e.assigneeIds.length ? `${memberOf(e.assigneeIds[0])?.name ?? '떠난 사람'}${e.assigneeIds.length > 1 ? ` 외 ${e.assigneeIds.length - 1}` : ''}` : '담당 미지정');

  const drop = async (target: string) => {
    const d = drag;
    setDrag(null);
    setOver(null);
    if (!d || d.from === target) return;
    const shift = Math.round((dateOf(target).getTime() - dateOf(d.from).getTime()) / 86_400_000);
    try {
      await api(`office/events/${d.e.id}`, { method: 'PATCH', body: { date: addDays(d.e.date, shift) } });
      toast(`${mdShort(addDays(d.e.date, shift))}로 옮겼어요.`);
      load();
    } catch (e) {
      toast((e as Error).message);
    }
  };

  const changed = () => {
    setAdd(null);
    load();
    onChanged();
  };

  const card = (it: Item, d: string) => {
    if (it.kind === 'visit')
      return (
        <Link key={`v${it.v.id}`} href={it.v.href} className={`lk-of-card out ${it.v.done ? 'done' : ''}`} title={`${it.v.title} · ${it.v.kind === 'lead' ? '문의 · 상담' : 'A/S'}에서 잡은 약속이에요. 고치려면 눌러서 그 화면으로 가요`} onClick={(ev) => ev.stopPropagation()}>
          <span className="t">
            <em>{it.v.kind === 'lead' ? '상담' : 'A/S'}</em>
            <span className="tx">
              {it.v.time ? `${it.v.time} ` : ''}
              {it.v.title}
            </span>
          </span>
        </Link>
      );
    if (it.kind === 'out')
      return (
        <Link key={`o${it.o.id}`} href="/exp?tab=pay" className="lk-of-card out" title={`${it.o.title} ${won(it.o.amount)} 지급 예정이에요`} onClick={(ev) => ev.stopPropagation()}>
          <span className="t">
            <em>지급</em>
            <span className="tx">
              {it.o.title} {manwon(it.o.amount)}
            </span>
          </span>
          <span className="s">{it.o.project}</span>
        </Link>
      );
    if (it.kind === 'pay') {
      const p = it.p;
      const tone = payTone(p);
      return (
        <button
          key={`p${p.id}`}
          type="button"
          className={`lk-of-card pay ${tone}`}
          title={`${p.label} ${won(p.amount)} — 계약 금액에서 자동으로 생긴 수금 예정이에요`}
          onClick={(ev) => {
            ev.stopPropagation();
            setPay(p);
          }}
        >
          <span className="t">
            {tone === 'paid' && <Icon name="check" size={12} />}
            <em>수금</em>
            <span className="tx">
              {p.label}
              {(view === 'week' || phone) && ` ${manwon(p.amount)}`}
            </span>
          </span>
          <span className="s">
            {view === 'month' && <b>{manwon(p.amount)}</b>}
            <span className="tx">
              {tone === 'late' ? '미수 · ' : tone === 'part' ? '일부 입금 · ' : ''}
              {projectLabel(projectOf(p.projectId))}
            </span>
          </span>
        </button>
      );
    }
    if (it.kind === 'todo') {
      const t = it.t;
      return (
        <div key={`t${t.id}`} className={`lk-of-card todo ${t.doneAt ? 'done' : ''}`}>
          <span className="t">
            <Icon name={t.doneAt ? 'check' : 'star'} size={12} />
            <span className="tx">{t.title}</span>
          </span>
          <span className="s">{t.projectId ? projectLabel(projectOf(t.projectId)) : '할 일'} · {t.assigneeIds.length ? (memberOf(t.assigneeIds[0])?.name ?? '') : '담당 미지정'}</span>
        </div>
      );
    }
    const e = it.e;
    const tone = toneOf(e);
    const p = projectOf(e.projectId);
    const movable = !phone && !e.repeat;
    return (
      <div
        key={`e${e.key}${d}`}
        className={`lk-of-card ev ${e.tag && ['연차', '반차', '반반차'].includes(e.tag) ? 'leave' : ''}`}
        style={tone ? { background: tone.bg, color: tone.fg } : undefined}
        draggable={movable}
        onDragStart={(ev) => {
          ev.dataTransfer.effectAllowed = 'move';
          ev.dataTransfer.setData('text/plain', e.id);
          setDrag({ e, from: d });
        }}
        onDragEnd={() => {
          setDrag(null);
          setOver(null);
        }}
      >
        <span className="t">
          {e.time && <b>{e.time}</b>}
          {e.isPrivate && <Icon name="lock" size={12} />}
          {e.repeat && <Icon name="repeat" size={12} />}
          {(e.tag === '반차' || e.tag === '반반차') && !e.title.includes(e.tag) && <b>{e.tag}</b>}
          <span className="tx">{e.title}</span>
        </span>
        <span className="s">
          {!e.allStaff && e.assigneeIds[0] && <Who name={memberOf(e.assigneeIds[0])?.name ?? '?'} />}
          {whoLabel(e)}
          {p ? ` · ${projectLabel(p)}` : ''}
        </span>
      </div>
    );
  };

  const order = Array.from({ length: 7 }, (_, i) => (i + set.weekStart) % 7);
  const filtering = payOnly || people.length > 0 || tags.length > 0;

  return (
    <div className={`lk-of-cal ${view}`} style={{ ['--fs' as string]: `${font}px`, ['--lh' as string]: `${font + 6}px` }}>
      {view === 'week' && (
        <PeopleChips
          members={base.members}
          value={people}
          onChange={setPeople}
          extra={
            can('con.billing') && (
            <button type="button" className={`chip ${payOnly ? 'on' : ''}`} aria-pressed={payOnly} onClick={() => setPayOnly(!payOnly)}>
              수금만
            </button>
            )
          }
        />
      )}
      <div className="lk-of-bar no-print">
        {view === 'month' && (
          <div className="seg" role="radiogroup" aria-label="보는 방식">
            <button role="radio" aria-checked={mode === 'today'} className={mode === 'today' ? 'on' : ''} title="이번 주부터 5주" onClick={() => setMode('today')}>
              오늘
            </button>
            <button role="radio" aria-checked={mode === 'month'} className={mode === 'month' ? 'on' : ''} title="한 달씩 보기" onClick={() => setMode('month')}>
              월
            </button>
          </div>
        )}
        <div className="nav">
          <button type="button" className="btn sm ghost" aria-label="이전" onClick={() => step(-1)}>
            <Icon name="chevL" size={16} />
          </button>
          <b>{periodLabel}</b>
          <button type="button" className="btn sm ghost" aria-label="다음" onClick={() => step(1)}>
            <Icon name="chevR" size={16} />
          </button>
        </div>
        <button type="button" className="btn sm" onClick={() => setAnchor(today)}>
          오늘
        </button>
        <Pop label={phone ? '' : '보기 설정'} icon="settings" title="보기 설정">
          {(close) => (
            <div className="lk-of-set">
              <b className="sm">글씨 크기</b>
              <div className="fz">
                <button type="button" className="btn sm" disabled={font <= BOARD_FONT_MIN} aria-label="글씨 작게" onClick={() => setSet({ ...set, font: font - 1 })}>
                  <Icon name="minus" size={16} />
                </button>
                <span>{font}px</span>
                <button type="button" className="btn sm" disabled={font >= BOARD_FONT_MAX} aria-label="글씨 크게" onClick={() => setSet({ ...set, font: font + 1 })}>
                  <Icon name="plus" size={16} />
                </button>
              </div>
              <b className="sm">색 기준</b>
              <div className="seg" role="radiogroup" aria-label="색 기준">
                <button role="radio" aria-checked={set.color === 'project'} className={set.color === 'project' ? 'on' : ''} onClick={() => setSet({ ...set, color: 'project' })}>
                  현장 색
                </button>
                <button role="radio" aria-checked={set.color === 'person'} className={set.color === 'person' ? 'on' : ''} onClick={() => setSet({ ...set, color: 'person' })}>
                  담당자 색
                </button>
              </div>
              <b className="sm">주 시작 요일</b>
              <div className="seg" role="radiogroup" aria-label="주 시작 요일">
                <button role="radio" aria-checked={set.weekStart === 0} className={set.weekStart === 0 ? 'on' : ''} onClick={() => setSet({ ...set, weekStart: 0 })}>
                  일요일
                </button>
                <button role="radio" aria-checked={set.weekStart === 1} className={set.weekStart === 1 ? 'on' : ''} onClick={() => setSet({ ...set, weekStart: 1 })}>
                  월요일
                </button>
              </div>
              {meta ? (
                <>
                  <button
                    type="button"
                    className="btn sm"
                    onClick={() => {
                      close();
                      setDlg('colors');
                    }}
                  >
                    <Icon name="palette" size={16} />
                    색 설정 열기
                  </button>
                  <p className="xs mut">내 계정에 저장돼요. 현장 일정 달력에도 똑같이 적용돼요.</p>
                </>
              ) : (
                <p className="xs mut">이 브라우저에만 저장돼요.</p>
              )}
            </div>
          )}
        </Pop>
        <span className="grow" />
        {view === 'month' && (
          <>
            {can('con.billing') && (
            <button type="button" className={`btn sm only-wide ${payOnly ? 'on' : ''}`} aria-pressed={payOnly} title="계약 금액에서 나온 수금 예정만 골라 봐요" onClick={() => setPayOnly(!payOnly)}>
              <Icon name="coin" size={16} />
              수금
            </button>
            )}
            <Pop label="담당자" on={people.length > 0} count={people.length} align="right">
              {() => (
                <div className="lk-of-filter">
                  <b className="sm">담당자로 거르기</b>
                  <label>
                    <input type="checkbox" checked={!people.length} onChange={() => setPeople([])} />
                    전체
                  </label>
                  {base.members.map((m) => (
                    <label key={m.id}>
                      <input type="checkbox" checked={people.includes(m.id)} onChange={() => setPeople(people.includes(m.id) ? people.filter((x) => x !== m.id) : [...people, m.id])} />
                      <Who name={m.name} />
                      <span className="grow">{m.name}</span>
                      {m.jobRole && <span className="xs mut">{m.jobRole}</span>}
                    </label>
                  ))}
                  <label>
                    <input type="checkbox" checked={people.includes(NONE)} onChange={() => setPeople(people.includes(NONE) ? people.filter((x) => x !== NONE) : [...people, NONE])} />
                    담당 미지정
                  </label>
                </div>
              )}
            </Pop>
            <span className="only-wide">
              <Pop label="태그" on={tags.length > 0} count={tags.length} align="right">
                {() => (
                  <div className="lk-of-filter">
                    <b className="sm">태그로 거르기</b>
                    {usedTags.length ? (
                      usedTags.map((t) => (
                        <label key={t}>
                          <input type="checkbox" checked={tags.includes(t)} onChange={() => setTags(tags.includes(t) ? tags.filter((x) => x !== t) : [...tags, t])} />
                          {t}
                        </label>
                      ))
                    ) : (
                      <p className="xs mut">이 기간에 태그 달린 일정이 없어요.</p>
                    )}
                    {tags.length > 0 && (
                      <button type="button" className="btn xs ghost" onClick={() => setTags([])}>
                        모두 풀기
                      </button>
                    )}
                  </div>
                )}
              </Pop>
            </span>
          </>
        )}
        <span className="only-wide">
          <PrintButton small={view === 'month'} />
        </span>
      </div>

      {filtering && (
        <p className="lk-of-hint no-print">
          <Icon name="filter" size={14} />
          거른 것만 보고 있어요.
          <button
            type="button"
            className="lk-of-link"
            onClick={() => {
              setPayOnly(false);
              setPeople([]);
              setTags([]);
            }}
          >
            모두 보기
          </button>
        </p>
      )}

      <p className="lk-of-print">사무실 {view === 'week' ? '주간' : '월간'} 일정 · {periodLabel}</p>
      <div className="lk-of-grid" style={{ ['--w' as string]: range.weeks }}>
        {view === 'month' &&
          order.map((w) => (
            <div key={w} className={`wd ${w === 0 ? 'sun' : w === 6 ? 'sat' : ''}`}>
              {WD[w]}
            </div>
          ))}
        {days.map((d) => {
          const w = dateOf(d).getDay();
          const hol = holidayOf(d);
          const items = byDay.get(d) ?? [];
          const cap = view === 'week' ? 99 : CAP;
          return (
            <div
              key={d}
              role="button"
              tabIndex={0}
              aria-label={`${mdLong(d)} ${items.length}건`}
              className={`cell ${d === today ? 'today' : ''} ${view === 'month' && mode === 'month' && d.slice(0, 7) !== month ? 'out' : ''} ${over === d ? 'over' : ''}`}
              onClick={() => setDay(d)}
              onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), setDay(d))}
              onDragOver={(e) => {
                if (!drag) return;
                e.preventDefault();
                if (over !== d) setOver(d);
              }}
              onDrop={(e) => {
                e.preventDefault();
                void drop(d);
              }}
            >
              <div className={`dn ${w === 0 || hol ? 'sun' : w === 6 ? 'sat' : ''}`}>
                {view === 'week' && <span className="w">{WD[w]}</span>}
                <span className="n">{(view === 'week' && !phone) || d.slice(8) === '01' || d === range.from ? mdShort(d) : Number(d.slice(8))}</span>
                {d === today && <span className="td">오늘</span>}
                {hol && <span className="h">{hol}</span>}
              </div>
              <div className="its">
                {items.slice(0, cap).map((it) => card(it, d))}
                {items.length > cap && <span className="more">+{items.length - cap}건 더</span>}
              </div>
            </div>
          );
        })}
      </div>
      {data && !data.events.length && !data.pays.length && !data.todos.length && !outs.length && !data.visits?.length && <p className="lk-of-hint">이 기간에는 일정이 없어요. 날짜 칸을 눌러 추가해 보세요.</p>}

      <button type="button" className="lk-of-fab no-print" aria-label="일정 · 할 일 추가" onClick={() => setAdd({ date: today })}>
        <Icon name="plus" size={24} />
      </button>

      {day && (
        <DayPanel
          base={base}
          day={day}
          items={byDay.get(day) ?? []}
          onDay={setDay}
          onClose={() => setDay(null)}
          onAdd={() => setAdd({ date: day })}
          onEdit={(e) => setAdd({ date: day, event: e })}
          onTodo={(t) => setAdd(t.projectId ? { date: day, check: t as OfCheck } : { date: day, todo: t })}
          onPay={setPay}
        />
      )}
      {pay && (
        <PayDialog
          pay={pay}
          project={projectLabel(projectOf(pay.projectId))}
          onClose={() => setPay(null)}
          onCleared={() => {
            setPay(null);
            changed();
          }}
        />
      )}
      {dlg === 'colors' && meta && <ColorSettings meta={meta} onClose={() => setDlg(null)} onTrades={() => setDlg('trades')} />}
      {dlg === 'trades' && meta && <TradeManager meta={meta} onClose={() => setDlg('colors')} />}
      {add && <OfficeAddDialog base={base} date={add.date} event={add.event} todo={add.todo} check={add.check} fromCalendar onClose={() => setAdd(null)} onSaved={changed} />}
    </div>
  );
}

/** 하루 패널: 그 날 일정 · 수금 · 중요한 할 일 */
function DayPanel({
  base,
  day,
  items,
  onDay,
  onClose,
  onAdd,
  onEdit,
  onTodo,
  onPay,
}: {
  base: OfBase;
  day: string;
  items: Item[];
  onDay: (d: string) => void;
  onClose: () => void;
  onAdd: () => void;
  onEdit: (e: OfEvent) => void;
  onTodo: (t: OfCalendar['todos'][number]) => void;
  onPay: (p: OfPay) => void;
}) {
  const [mapApp] = useStored<MapApp | null>('lk.office.mapApp', null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && !document.querySelector('.modal.show') && onClose();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);
  const projectOf = (id: string | null | undefined) => base.projects.find((p) => p.id === id);
  const names = (ids: string[]) => ids.map((id) => base.members.find((m) => m.id === id)?.name ?? '떠난 사람').join(', ');
  const hol = holidayOf(day);
  return (
    <div className="lk-of-daybg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside className="lk-of-day" role="dialog" aria-label={`${mdLong(day)} 일정`}>
        <header>
          <div>
            <h2>{mdLong(day)}</h2>
            {hol && <span className="xs lk-of-bad">{hol}</span>}
          </div>
          <span className="grow" />
          <button type="button" className="btn sm ghost" aria-label="앞날" onClick={() => onDay(addDays(day, -1))}>
            <Icon name="chevL" size={16} />
          </button>
          <button type="button" className="btn sm ghost" aria-label="뒷날" onClick={() => onDay(addDays(day, 1))}>
            <Icon name="chevR" size={16} />
          </button>
          <button type="button" className="btn sm ghost" aria-label="닫기" onClick={onClose}>
            <Icon name="x" size={16} />
          </button>
        </header>
        <div className="ls">
          {!items.length && <p className="empty">이 날 일정 · 할 일이 없어요.</p>}
          {items.map((it) => {
            if (it.kind === 'visit')
              return (
                <Link key={`v${it.v.id}`} href={it.v.href} className="it out">
                  <span className="dot" />
                  <span className="b">
                    <b>
                      {it.v.time ? `${it.v.time} ` : ''}
                      {it.v.title}
                    </b>
                    <span className="xs">{[it.v.kind === 'lead' ? '문의 · 상담 약속' : 'A/S 방문', it.v.done ? '끝남' : null].filter(Boolean).join(' · ')}</span>
                  </span>
                  <Icon name="chevR" size={16} />
                </Link>
              );
            if (it.kind === 'out')
              return (
                <Link key={`o${it.o.id}`} href="/exp?tab=pay" className="it out">
                  <span className="dot" />
                  <span className="b">
                    <b>
                      {it.o.title} {won(it.o.amount)}
                    </b>
                    <span className="xs">{[it.o.project, it.o.item, '지급 예정'].filter(Boolean).join(' · ')}</span>
                  </span>
                  <Icon name="chevR" size={16} />
                </Link>
              );
            if (it.kind === 'pay') {
              const p = it.p;
              const tone = payTone(p);
              return (
                <button key={`p${p.id}`} type="button" className={`it pay ${tone}`} onClick={() => onPay(p)}>
                  <span className="dot" />
                  <span className="b">
                    <b>
                      {p.label} {won(p.amount)}
                    </b>
                    <span className="xs">
                      {projectLabel(projectOf(p.projectId))} · {tone === 'late' ? '미수 (예정일 지남)' : MILESTONE_STATE[p.state]} · 계약 금액에서 자동
                    </span>
                  </span>
                  <Icon name="chevR" size={16} />
                </button>
              );
            }
            if (it.kind === 'todo') {
              const t = it.t;
              return (
                <div key={`t${t.id}`} className="it">
                  <span className="dot star">
                    <Icon name={t.doneAt ? 'check' : 'star'} size={14} />
                  </span>
                  <span className="b">
                    <b className={t.doneAt ? 'lk-of-struck' : ''}>{t.title}</b>
                    <span className="xs mut">
                      {t.projectId ? `${projectLabel(projectOf(t.projectId))} 체크리스트` : '할 일'} · {t.assigneeIds.length ? names(t.assigneeIds) : '담당 미지정'}
                      {t.dueTime ? ` · ${timeLabel(t.dueTime)}까지` : ''}
                    </span>
                  </span>
                  <button type="button" className="btn sm ghost" aria-label="할 일 고치기" onClick={() => onTodo(t)}>
                    <Icon name="pen" size={16} />
                  </button>
                </div>
              );
            }
            const e = it.e;
            const p = projectOf(e.projectId);
            const tone = projectTone(p);
            const where = e.place || p?.address;
            return (
              <div key={`e${e.key}`} className="it">
                <span className="dot" style={tone ? { background: tone.fg } : undefined} />
                <span className="b">
                  <b>
                    {e.isPrivate && <Icon name="lock" size={14} />}
                    {e.title}
                  </b>
                  <span className="xs mut">
                    {[p ? projectLabel(p) : null, e.allStaff ? '전 직원' : e.assigneeIds.length ? names(e.assigneeIds) : '담당 미지정', e.time ? timeLabel(e.time) : '종일', e.endDate ? `${mdShort(e.date)}–${mdShort(e.endDate)}` : null, e.tag]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                  {e.repeat && (
                    <span className="xs mut">
                      <Icon name="repeat" size={12} /> 반복 일정 · {e.repeatUntil}까지
                    </span>
                  )}
                  {e.time && e.alarm && (
                    <span className="xs mut">
                      <Icon name="bell" size={12} /> 알림 {OFFICE_ALARMS[e.alarm as keyof typeof OFFICE_ALARMS]}
                    </span>
                  )}
                  {e.memo && <span className="sm memo">{e.memo}</span>}
                  {p && (p.customerName || p.customerPhone) && (
                    <span className="xs">
                      {p.customerName}
                      {p.customerPhone && (
                        <a href={`tel:${p.customerPhone}`} className="lk-of-link">
                          <Icon name="tel" size={12} /> {p.customerPhone}
                        </a>
                      )}
                    </span>
                  )}
                  {where && (
                    <a className="xs lk-of-link" href={mapUrl(mapApp ?? 'kakao', where)} target="_blank" rel="noopener noreferrer">
                      <Icon name="map" size={12} /> {where}
                    </a>
                  )}
                </span>
                <button type="button" className="btn sm ghost" aria-label="일정 고치기" onClick={() => onEdit(e)}>
                  <Icon name="pen" size={16} />
                </button>
              </div>
            );
          })}
        </div>
        <footer>
          <button type="button" className="btn acc" onClick={onAdd}>
            <Icon name="plus" size={16} />
            일정 · 할 일 추가
          </button>
        </footer>
      </aside>
    </div>
  );
}

/** 수금 창: 회차 · 금액 · 예정일 · 현장 · 입금 상태 · 완료 해제. 입금 기록은 현장의 수금 탭에서 한다 */
function PayDialog({ pay, project, onClose, onCleared }: { pay: OfPay; project: string; onClose: () => void; onCleared: () => void }) {
  const tone = payTone(pay);
  const [busy, setBusy] = useState(false);
  /** 완료 해제 = 이 회차에 적힌 입금 기록을 지운다 */
  const clear = async () => {
    const list = pay.payments.map((x) => `${mdLong(x.paidAt)} ${won(x.amount)}`).join('\n');
    if (!confirm(`${pay.label} 입금 기록 ${pay.payments.length}건을 지우고 받지 않은 상태로 돌릴까요?\n\n${list}\n\n지운 입금 기록은 되돌릴 수 없어요.`)) return;
    setBusy(true);
    try {
      for (const x of pay.payments) await api(`projects/${pay.projectId}/payments/${x.id}`, { method: 'DELETE' });
      toast('입금 완료를 해제했어요.');
      onCleared();
    } catch (e) {
      toast((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <div className="modal show" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="box col lk-of-pay" role="dialog" aria-modal="true" aria-label="수금">
        <div className="row">
          <h2>
            수금 {pay.label} {won(pay.amount)}
          </h2>
          <span className="grow" />
          <button type="button" className="btn sm ghost" onClick={onClose}>
            닫기
          </button>
        </div>
        <dl>
          <dt>금액</dt>
          <dd>{won(pay.amount)}</dd>
          <dt>예정일</dt>
          <dd>{mdLong(pay.dueDate)}</dd>
          <dt>현장</dt>
          <dd>{project}</dd>
          <dt>받는 방식</dt>
          <dd>{pay.method ?? <span className="mut">아직 받은 기록이 없어요 — 수금 탭에서 입금을 기록할 때 골라요</span>}</dd>
          <dt>입금 상태</dt>
          <dd>
            <span className={`tag ${tone === 'paid' ? 'grn' : tone === 'late' ? 'red' : tone === 'part' ? 'yel' : ''}`}>{tone === 'late' ? '미수 (예정일 지남)' : MILESTONE_STATE[pay.state]}</span>
            {pay.paid > 0 && pay.paid < pay.amount && <span className="sm mut"> {won(pay.paid)} 받음 · {won(pay.amount - pay.paid)} 남음</span>}
          </dd>
        </dl>
        <p className="xs mut">계약 금액에서 자동으로 생긴 수금 예정이에요. 입금은 현장의 수금 탭에서 기록해요.</p>
        <div className="row">
          {pay.payments.length > 0 && (
            <button type="button" className="btn" disabled={busy} onClick={clear}>
              완료 해제
            </button>
          )}
          <span className="grow" />
          <Link className="btn acc" href={`/proj/${pay.projectId}?tab=pay`}>
            수금 탭에서 보기
            <Icon name="arrowR" size={16} />
          </Link>
        </div>
      </div>
    </div>
  );
}
