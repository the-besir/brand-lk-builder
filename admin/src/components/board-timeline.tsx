'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as RPointerEvent } from 'react';
import { PROJECT_STATES } from '@the-besir/shared';
import { Empty, Icon } from '@the-besir/ui';
import { openInstead, swVars } from './board-calendar';
import { WD, addDay, barKind, barSwatch, dayDiff, dow, md, orderProjects, savePrefs, weekOf, type BProject, type BTask, type BoardMeta } from './board-lib';

const MIN_DAYS = 14;
const MAX_DAYS = 730;
const STATE_TONE: Record<string, string> = { QUOTING: '', PLANNED: 'blu', IN_PROGRESS: 'acc', HALTED: 'red', ON_HOLD: '', COMPLETED: 'grn' };
const TASK_STATE = { late: '늦음', now: '하는 중', plan: '예정', done: '끝남' } as const;
const taskState = (t: BTask, now: string) => (t.done ? 'done' : t.endDate < now ? 'late' : t.startDate <= now ? 'now' : 'plan');

interface View {
  from: string;
  days: number;
  /** 트랙패드처럼 조금씩 오는 확대에서 하루가 안 되는 나머지 */
  frac?: number;
}

/**
 * 타임라인: 계단식 공정표(현장마다 공정이 한 층씩)에 현장 한 줄 보기 · 확대 · 이동 · D+N · 내 담당을 더했다.
 * 휠(또는 두 손가락 벌리기)로 확대 · 축소, 끌어서 좌우로 옮긴다. 왼쪽 현장 칸을 끌면 줄 순서가 바뀐다(내 계정에 저장).
 */
export function BoardTimeline({ meta, projects, tasks, onPrint, onOpen, openId }: { meta: BoardMeta; projects: BProject[]; tasks: BTask[]; onPrint?: () => void; onOpen?: (t: BTask, p: BProject) => void; openId?: string }) {
  const now = meta.today;
  const mode = meta.prefs.timeline;
  const home = (m: 'line' | 'stairs'): View => (m === 'line' ? { from: addDay(now, -30), days: 182 } : { from: addDay(weekOf(now, 1), -7), days: 35 });
  const [view, setView] = useState<View>(() => home(mode));
  const plot = useRef<HTMLDivElement>(null);
  const live = useRef(view);
  live.current = view;
  const moved = useRef(false);
  const ptrs = useRef(new Map<number, number>());
  const grab = useRef<{ x: number; from: string; gap: number; days: number } | null>(null);

  const zoom = (factor: number, at = 0.5) =>
    setView((v) => {
      const want = Math.min(MAX_DAYS, Math.max(MIN_DAYS, (v.days + (v.frac ?? 0)) * factor));
      const days = Math.round(want);
      const frac = want - days;
      if (days === v.days) return { ...v, frac };
      const center = dayDiff(v.from, addDay(v.from, Math.round(v.days * at)));
      return { from: addDay(v.from, center - Math.round(days * at)), days, frac };
    });
  const pan = (days: number) => setView((v) => ({ ...v, from: addDay(v.from, days) }));

  // 그래프 폭: 날짜 눈금이 겹치지 않게 솎는 데 쓴다
  const [width, setWidth] = useState(900);
  useEffect(() => {
    const el = plot.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth || 900));
    ro.observe(el);
    return () => ro.disconnect();
  }, [projects.length]);

  // 휠: 위아래로 굴리면 확대 · 축소, 옆으로 굴리면(또는 Shift) 이동. 끝까지 확대 · 축소했으면 화면이 움직인다
  useEffect(() => {
    const el = plot.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      const r = el.getBoundingClientRect();
      if (!e.ctrlKey && (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY))) {
        e.preventDefault();
        const d = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX;
        pan(Math.round((d / r.width) * live.current.days) || Math.sign(d));
        return;
      }
      if (!e.deltaY) return;
      const out = e.deltaY > 0;
      if (!e.ctrlKey && (out ? live.current.days >= MAX_DAYS : live.current.days <= MIN_DAYS)) return;
      e.preventDefault();
      // 마우스 휠 한 칸(100 안팎)이면 15%쯤, 트랙패드처럼 조금씩 오면 그만큼만
      zoom(Math.exp(Math.max(-0.14, Math.min(0.14, e.deltaY * (e.ctrlKey ? 0.01 : 0.0014)))), (e.clientX - r.left) / r.width);
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
    // 현장이 없다가 생기면 그때 붙인다
  }, [projects.length > 0]); // eslint-disable-line react-hooks/exhaustive-deps

  const down = (e: RPointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    ptrs.current.set(e.pointerId, e.clientX);
    const xs = [...ptrs.current.values()];
    grab.current = { x: e.clientX, from: live.current.from, gap: xs.length > 1 ? Math.abs(xs[0]! - xs[1]!) : 0, days: live.current.days };
    moved.current = false;
  };
  const move = (e: RPointerEvent) => {
    const g = grab.current;
    if (!g || !ptrs.current.has(e.pointerId) || !plot.current) return;
    ptrs.current.set(e.pointerId, e.clientX);
    const w = plot.current.getBoundingClientRect().width;
    const xs = [...ptrs.current.values()];
    if (xs.length > 1 && g.gap > 0) {
      // 두 손가락: 벌리면 확대
      const gap = Math.abs(xs[0]! - xs[1]!);
      if (Math.abs(gap - g.gap) > 6) {
        moved.current = true;
        const days = Math.round(Math.min(MAX_DAYS, Math.max(MIN_DAYS, (g.days * g.gap) / Math.max(24, gap))));
        setView((v) => ({ from: addDay(v.from, Math.round((v.days - days) / 2)), days }));
      }
      return;
    }
    const dx = e.clientX - g.x;
    if (Math.abs(dx) < 5) return;
    moved.current = true;
    setView((v) => ({ ...v, from: addDay(g.from, -Math.round((dx / w) * v.days)) }));
  };
  const up = (e: RPointerEvent) => {
    ptrs.current.delete(e.pointerId);
    if (!ptrs.current.size) grab.current = null;
  };

  const { from, days } = view;
  const to = addDay(from, days - 1);
  const pct = (v: string) => (dayDiff(from, v) / days) * 100;
  const showNow = now >= from && now <= to;

  /** 눈금: 좁게 보면 날마다, 조금 넓으면 주마다, 아주 넓으면 달마다 */
  const ticks = useMemo(() => {
    const out: { v: string; label: string; strong?: boolean }[] = [];
    if (days <= 45) return out;
    // 글자 하나가 차지하는 폭보다 눈금이 촘촘하면 몇 칸씩 건너뛰어 적는다(선은 그대로)
    const skip = (gap: number, need: number) => Math.max(1, Math.ceil(need / ((width * gap) / days)));
    if (days <= 200) {
      const k = skip(7, 44);
      let i = 0;
      for (let d = weekOf(from, meta.prefs.weekStart); d <= to; d = addDay(d, 7)) if (d >= from) out.push({ v: d, label: i++ % k === 0 ? md(d) : '', strong: Number(d.slice(8)) <= 7 });
    } else {
      const k = skip(30, 36);
      // 1월("27년 1월")은 폭이 두 배라 늘 적고, 나머지는 1월에서 k 칸씩 떨어진 달만 적는다
      const wide = k > 1 || (width * 30) / days < 64;
      for (let d = `${from.slice(0, 7)}-01`; d <= to; ) {
        const mo = Number(d.slice(5, 7));
        const show = mo === 1 || ((mo - 1) % k === 0 && !(wide && mo === 2) && 13 - mo >= k);
        if (d >= from) out.push({ v: d, label: !show ? '' : mo === 1 ? `${d.slice(2, 4)}년 1월` : `${mo}월`, strong: mo === 1 });
        const n = new Date(`${d}T00:00:00Z`);
        n.setUTCMonth(n.getUTCMonth() + 1);
        d = n.toISOString().slice(0, 10);
      }
    }
    return out;
  }, [from, to, days, width, meta.prefs.weekStart]);
  /** 하루 칸이 좁으면 날짜 글자를 며칠에 하나만 적는다 */
  const dayGap = Math.max(1, Math.ceil(20 / (width / days)));
  const list = days <= 45 ? Array.from({ length: days }, (_, i) => addDay(from, i)) : [];

  const rows = useMemo(
    () =>
      orderProjects(projects, meta.prefs.order).map((p) => {
        const ts = tasks.filter((t) => t.projectId === p.id);
        const s = p.startDate ?? ts.reduce<string | null>((a, t) => (!a || t.startDate < a ? t.startDate : a), null);
        const e = p.endDate ?? ts.reduce<string | null>((a, t) => (!a || t.endDate > a ? t.endDate : a), null);
        return { p, ts, s, e: e && s && e < s ? s : e };
      }),
    [projects, tasks, meta.prefs.order],
  );
  // 현장 줄 순서 끌어 바꾸기
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const dropOn = (target: string) => {
    setOver(null);
    setDrag(null);
    if (!drag || drag === target) return;
    const ids = rows.map((r) => r.p.id);
    const a = ids.indexOf(drag);
    const b = ids.indexOf(target);
    if (a < 0 || b < 0) return;
    ids.splice(b, 0, ids.splice(a, 1)[0]!);
    // 지금 안 보이는 현장(다른 상태)의 자리도 지킨다
    savePrefs({ order: [...ids, ...meta.prefs.order.filter((x) => !ids.includes(x))] });
  };
  const uname = (id: string) => meta.users.find((u) => u.id === id)?.name;
  const rowH = (ts: BTask[]) => (mode === 'line' ? 64 : Math.max(ts.filter((t) => t.endDate >= from && t.startDate <= to).length * 32, 104) + 24);
  const dn = (p: BProject, s: string | null) => {
    if (!s) return null;
    const n = dayDiff(s, now);
    if (p.state === 'COMPLETED') return null;
    return n >= 0 ? `D+${n}` : `D${n}`;
  };

  const setMode = (m: 'line' | 'stairs') => {
    savePrefs({ timeline: m });
    setView(home(m));
  };

  return (
    <div className="lk-tl">
      <div className="lk-bt-bar">
        <div className="seg" role="radiogroup" aria-label="타임라인 모양">
          <button role="radio" aria-checked={mode === 'stairs'} className={mode === 'stairs' ? 'on' : ''} onClick={() => setMode('stairs')}>
            공정 계단
          </button>
          <button role="radio" aria-checked={mode === 'line'} className={mode === 'line' ? 'on' : ''} onClick={() => setMode('line')}>
            현장 한 줄
          </button>
        </div>
        {mode === 'line' && (
          <button className="btn sm" onClick={() => savePrefs({ colorBy: meta.prefs.colorBy === 'project' ? 'owner' : 'project' })} title={meta.prefs.colorBy === 'project' ? '현장색으로 보는 중이에요. 누르면 담당자색으로 바뀌어요.' : '담당자색으로 보는 중이에요. 누르면 현장색으로 바뀌어요.'}>
            {meta.prefs.colorBy === 'project' ? '현장색' : '담당자색'}
          </button>
        )}
        {meta.prefs.order.length > 0 && (
          <button className="btn sm ghost" onClick={() => savePrefs({ order: [] })} title="착공일 순서로 되돌려요">
            순서 처음대로
          </button>
        )}
        <span className="grow" />
        <div className="lk-bt-nav">
          <button className="btn sm" onClick={() => zoom(1.4)} aria-label="축소" disabled={days >= MAX_DAYS}>
            <Icon name="minus" size={16} />
          </button>
          <button className="btn sm" onClick={() => zoom(1 / 1.4)} aria-label="확대" disabled={days <= MIN_DAYS}>
            <Icon name="plus" size={16} />
          </button>
          <button className="btn sm" onClick={() => pan(-Math.max(7, Math.round(days / 3)))} aria-label="앞 기간">
            <Icon name="chevL" size={16} />
          </button>
          <b className="sm">
            {md(from)} ~ {md(to)}
          </b>
          <button className="btn sm" onClick={() => pan(Math.max(7, Math.round(days / 3)))} aria-label="뒤 기간">
            <Icon name="chevR" size={16} />
          </button>
          <button className="btn sm" onClick={() => setView(home(mode))} title="오늘이 보이는 처음 자리로">
            오늘
          </button>
          {onPrint && (
            <button className="btn sm lk-bt-print" onClick={onPrint}>
              <Icon name="printer" size={16} />
              PDF 인쇄
            </button>
          )}
        </div>
      </div>
      <p className="xs mut lk-tl-hint">
        <span className="pc">휠을 돌려 확대 · 축소하고, 끌어서 좌우로 옮겨요. 왼쪽 현장 이름을 끌면 줄 순서가 바뀌어요.</span>
        <span className="mo">좌우로 밀어 옮기고, 두 손가락을 벌리거나 오므려 확대 · 축소해요.</span>
      </p>
      {mode === 'stairs' && (
        <div className="lk-key">
          {(['late', 'now', 'plan', 'done'] as const).map((s) => (
            <span key={s}>
              <i className={`g-${s}`} />
              {TASK_STATE[s]}
            </span>
          ))}
        </div>
      )}
      {rows.length === 0 ? (
        <Empty>보여 줄 현장이 없어요. 위에서 표시할 현장 상태를 골라 주세요.</Empty>
      ) : (
        <div className="lk-gt" style={{ '--days': days } as CSSProperties}>
          <div className="in">
            <div className="names">
              <div className="cnt xs mut">현장 {rows.length}곳</div>
              {rows.map(({ p, ts, s }) => {
                const mine = p.managerIds.includes(meta.me);
                const late = mode === 'stairs' ? Math.max(0, ...ts.filter((t) => !t.done && t.endDate < now).map((t) => dayDiff(t.endDate, now))) : 0;
                return (
                  <div
                    key={p.id}
                    className={`nm ${drag === p.id ? 'drag' : ''} ${over === p.id && drag !== p.id ? 'over' : ''}`}
                    style={{ height: rowH(ts) }}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('text/plain', p.name);
                      setDrag(p.id);
                    }}
                    onDragOver={(e) => {
                      if (!drag) return;
                      e.preventDefault();
                      setOver(p.id);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      dropOn(p.id);
                    }}
                    onDragEnd={() => {
                      setDrag(null);
                      setOver(null);
                    }}
                  >
                    <Link href={`/proj/${p.id}?tab=sched`} className="b" draggable={false}>
                      {p.name}
                    </Link>
                    <div className="who sm mut">{p.managerIds.map(uname).filter(Boolean).join(' · ') || '담당 없음'}</div>
                    <div className="tags">
                      {mine && <span className="tag me">내 담당</span>}
                      {late > 0 ? (
                        <span className="tag red">
                          <Icon name="alert" size={14} />
                          {late}일 늦음
                        </span>
                      ) : (
                        <span className={`tag ${STATE_TONE[p.state]}`}>{PROJECT_STATES[p.state].label}</span>
                      )}
                      {dn(p, s) && <span className="dn">{dn(p, s)}</span>}
                    </div>
                  </div>
                );
              })}
            </div>
            <div
              ref={plot}
              className={`plot ${days > 45 ? 'far' : ''}`}
              onPointerDown={down}
              onPointerMove={move}
              onPointerUp={up}
              onPointerCancel={up}
              onPointerLeave={up}
              onClickCapture={(e) => {
                if (moved.current) {
                  e.preventDefault();
                  e.stopPropagation();
                  moved.current = false;
                }
              }}
              onDragStart={(e) => e.preventDefault()}
            >
              {list.map((v, i) => (dow(v) === 0 ? <i key={v} className="sun" style={{ left: `${(i / days) * 100}%`, width: `${100 / days}%` }} /> : null))}
              {ticks.map((t) => (
                <i key={t.v} className={`tick ${t.strong ? 'strong' : ''}`} style={{ left: `${pct(t.v)}%` }} />
              ))}
              <div className="days">
                {list.map((v, i) => (
                  <span key={v} className={v === now ? 'on' : dow(v) === 0 ? 'red' : ''}>
                    {i === 0 || (v.endsWith('-01') && i >= dayGap) ? <b>{Number(v.slice(5, 7))}월</b> : dayGap > 1 ? '' : WD[dow(v)]}
                    <br />
                    {i % dayGap === 0 || v === now ? Number(v.slice(8)) : ''}
                  </span>
                ))}
                {ticks.map((t) => (
                  <span key={t.v} className={`tk ${t.strong ? 'on' : ''}`} style={{ left: `${pct(t.v)}%` }}>
                    {t.label}
                  </span>
                ))}
              </div>
              {showNow && (
                <i className="now" style={{ left: `${pct(now) + 50 / days}%` }}>
                  <b>오늘</b>
                </i>
              )}
              {rows.map(({ p, ts, s, e }) => {
                if (mode === 'line') {
                  const vis = s && e && e >= from && s <= to;
                  const l = s ? Math.max(0, pct(s)) : 0;
                  const w = e ? Math.min(100, pct(addDay(e, 1))) - l : 0;
                  return (
                    <div key={p.id} className="lane2 one" style={{ height: 64 }}>
                      {!s || !e ? (
                        <span className="sm mut">공사 기간이 아직 없어요</span>
                      ) : vis ? (
                        <span className={`bar proj ${barKind(p, meta.colors)} ${w < 12 ? 'out' : ''} ${w < 12 && l > 70 ? 'left' : ''}`} title={`${p.name}\n${md(s)} ~ ${md(e)}`} style={{ left: `${l}%`, width: `${Math.max(w, 0.6)}%`, top: 12, ...swVars(barSwatch(p, meta)) }}>
                          <span>{p.name}</span>
                        </span>
                      ) : (
                        <span className="sm mut">
                          {e < from ? '‹ ' : ''}
                          {md(s)} ~ {md(e)}
                          {s > to ? ' ›' : ''}
                        </span>
                      )}
                    </div>
                  );
                }
                const inView = ts.filter((t) => t.endDate >= from && t.startDate <= to);
                return (
                  <div key={p.id} className="lane2" style={{ height: rowH(ts) }}>
                    {inView.length === 0 && <span className="sm mut">이 기간에는 공정이 없어요</span>}
                    {inView.map((t, i) => {
                      const l = Math.max(0, pct(t.startDate));
                      const w = Math.min(100, pct(addDay(t.endDate, 1))) - l;
                      const out = w < 10;
                      return (
                        <Link
                          key={t.id}
                          href={`/proj/${p.id}?tab=sched`}
                          className={`bar g-${taskState(t, now)} ${out ? 'out' : ''} ${out && l > 80 ? 'left' : ''} ${t.id === openId ? 'sel' : ''}`}
                          onClick={onOpen ? openInstead(() => onOpen(t, p)) : undefined}
                          title={`${t.name} ${md(t.startDate)} ~ ${md(t.endDate)} · ${t.vendor ?? '업체 미정'}`}
                          style={{ left: `${l}%`, width: `${w}%`, top: i * 32 }}
                          draggable={false}
                        >
                          <span>{t.name}</span>
                        </Link>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
