'use client';

import Link from 'next/link';
import { useCan } from '@the-besir/web/client';
import { useMemo, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react';
import { holidayName } from '@the-besir/shared';
import { Empty, Icon } from '@the-besir/ui';
import {
  WD,
  addDay,
  barKind,
  barSwatch,
  dow,
  manwon,
  isAsVisit,
  md,
  officeSwatch,
  placeWeek,
  teamSwatch,
  toSegs,
  type BOffice,
  type BPay,
  type BProject,
  type BTask,
  type BoardMeta,
  type Placed,
  type Seg,
  type Swatch,
} from './board-lib';

export const swVars = (s: Swatch) => ({ '--c-bg': s.bg, '--c-fg': s.fg, '--c-line': s.line }) as CSSProperties;
/** 막대가 놓일 칸 · 줄 */
export const barPos = (b: { c0: number; c1: number; lane: number }): CSSProperties => ({ gridColumn: `${b.c0 + 1} / ${b.c1 + 2}`, gridRow: b.lane + 2 });

/** 요일 머리 줄 */
export function CalHead({ weekStart }: { weekStart: 0 | 1 }) {
  return (
    <div className="lk-cal-hd" aria-hidden="true">
      {Array.from({ length: 7 }, (_, i) => (weekStart + i) % 7).map((d) => (
        <span key={d} className={d === 0 ? 'sun' : d === 6 ? 'sat' : ''}>
          {WD[d]}
        </span>
      ))}
    </div>
  );
}

/**
 * 한 주: 날짜 칸 일곱 + 그 위에 놓이는 막대(children) + 맨 아랫줄(slots: 수금 칩 · 바로 적는 칸).
 * 선 대신 옅은 면으로 날짜를 나눈다.
 */
export function CalWeek({
  ws,
  today,
  lanes,
  children,
  slots,
  cellClass,
  onCell,
  minLanes = 2,
}: {
  ws: string;
  today: string;
  lanes: number;
  children?: ReactNode;
  /** 날짜별 맨 아랫줄 내용 */
  slots?: Record<string, ReactNode>;
  cellClass?: (d: string) => string;
  onCell?: (d: string, e: MouseEvent) => void;
  minLanes?: number;
}) {
  const days = Array.from({ length: 7 }, (_, i) => addDay(ws, i));
  const n = Math.max(lanes, minLanes);
  return (
    <div className="lk-cal-w" style={{ '--lanes': n } as CSSProperties}>
      {days.map((d, i) => {
        const hol = holidayName(d);
        const wd = dow(d);
        return (
          <div
            key={d}
            data-date={d}
            className={`cell ${wd === 0 || hol ? 'sun' : wd === 6 ? 'sat' : ''} ${d === today ? 'today' : ''} ${cellClass?.(d) ?? ''}`}
            style={{ gridColumn: i + 1 }}
            onClick={onCell ? (e) => onCell(d, e) : undefined}
          >
            <header>
              <b>{md(d)}</b>
              {hol && <small>{hol}</small>}
            </header>
          </div>
        );
      })}
      {children}
      {slots &&
        days.map((d, i) =>
          slots[d] ? (
            <div key={`s${d}`} className="slot" style={{ gridColumn: i + 1, gridRow: n + 2 }}>
              {slots[d]}
            </div>
          ) : null,
        )}
    </div>
  );
}

/** 막대 안 표시: 확정 · 세모 · 고객에게 숨김 */
export function Marks({ t }: { t: Pick<BTask, 'confirmed' | 'tentative' | 'hideFromClient' | 'done'> }) {
  return (
    <>
      {t.confirmed && <Icon name="check" size={12} className="mk" />}
      {t.tentative && <Icon name="triangle" size={12} className="mk" />}
      {t.hideFromClient && <Icon name="eyeOff" size={12} className="mk" />}
    </>
  );
}

export interface TipInfo {
  x: number;
  y: number;
  title: string;
  lines: string[];
}
export function CalTip({ tip }: { tip: TipInfo | null }) {
  if (!tip) return null;
  return (
    <div className="lk-cal-tip" role="tooltip" style={{ left: tip.x, top: tip.y }}>
      <b>{tip.title}</b>
      {tip.lines.filter(Boolean).map((l, i) => (
        <span key={i}>{l}</span>
      ))}
    </div>
  );
}
/** 올리면 뜨는 풍선 */
export function useTip() {
  const [tip, setTip] = useState<TipInfo | null>(null);
  const show = (e: MouseEvent, title: string, lines: string[]) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setTip({ x: Math.min(Math.max(8, r.left), window.innerWidth - 248), y: r.bottom + 6, title, lines });
  };
  return { tip, show, hide: () => setTip(null) };
}

/** 그냥 누르면 옆 패널, Ctrl · Cmd 를 누른 채면 원래 링크대로 새 탭 */
export const openInstead = (run?: () => void) => (e: MouseEvent) => {
  if (!run || e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
  e.preventDefault();
  run();
};

type Item = { kind: 'task'; tasks: BTask[]; p: BProject } | { kind: 'office'; e: BOffice };

/**
 * 모아 보기 달력: 현장 공정 막대를 주 단위로. onOpen 이 있으면 막대를 눌렀을 때 옆 패널을 열고, 없으면 그 현장 일정으로 간다.
 * 사무실 일정(office)은 받은 만큼 그리고, combined 이면 수금 칩도 같이 그린다.
 */
export function BoardCalendar({moveEnabled,onCell,onTask,swatchOf,nameOf,ghosts,cellClass,inSlots,tagIds,onOpen,openId,
  meta,
  projects,
  tasks,
  pays,
  office,
  weeks,
  month,
  combined,
}: {
  meta: BoardMeta;
  projects: BProject[];
  tasks: BTask[];
  pays: BPay[];
  office: BOffice[];
  weeks: string[];
  /** 한 달 보기일 때 그 달 (YYYY-MM). 다른 달 날짜는 흐리게 */
  month?: string;
  moveEnabled?:boolean;onCell?:(d:string)=>void;onTask?:(t:BTask)=>void; combined: boolean;
  /** 현장 한 곳 달력: 막대 색(공정색) · 막대 글(짧은 이름) · 옅게 같이 보일 다른 현장 · 날짜 칸 모양 · 칸 안에 넣을 것 · [태그] 를 띄울 일정 */
  swatchOf?: (t: BTask, p: BProject) => Swatch;
  nameOf?: (t: BTask) => string;
  ghosts?: Set<string>;
  cellClass?: (d: string) => string;
  inSlots?: Record<string, ReactNode>;
  tagIds?: string[];
  onOpen?: (t: BTask, p: BProject) => void;
  /** 옆 패널에 열려 있는 일정 */
  openId?: string;
}) {
  const pf = meta.prefs;
  const pmap = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);
  const { tip, show, hide } = useTip();
  const segs = useMemo(() => {
    const out: Seg<Item>[] = toSegs(tasks, pf.join)
      .filter((s) => pmap.has(s.group))
      .map((s) => ({ ...s, data: { kind: 'task' as const, tasks: s.data, p: pmap.get(s.group)! } }));
    if (ghosts?.size) out.sort((a, b) => Number(ghosts.has(a.group)) - Number(ghosts.has(b.group)));
    for (const e of office) out.push({ key: `o${e.id}${e.date}`, group: '~office', from: e.date, to: e.endDate, data: { kind: 'office', e } });
    return out;
  }, [tasks, office, pf.join, pmap, ghosts]);
  const vname = (id: string) => meta.vendors.find((v) => v.id === id)?.name;
  const uname = (id: string) => meta.users.find((u) => u.id === id)?.name;
  const paySw = teamSwatch('pay', meta.colors);

  const bar = (b: Placed<Item>) => {
    const cls = `lk-cal-bar ${b.openL ? 'ol' : ''} ${b.openR ? 'or' : ''} ${b.c1 > b.c0 && pf.joinText === 'center' ? 'mid' : ''}`;
    if (b.data.kind === 'office') {
      const e = b.data.e;
      return (
        <Link key={b.key} href="/office" className={`${cls} office`} style={{ ...barPos(b), ...swVars(officeSwatch(e, meta.colors)) }} onMouseEnter={(ev) => show(ev, e.title, [isAsVisit(e) ? 'A/S 방문' : '팀 일정', e.assigneeIds.map(uname).filter(Boolean).join(', ')])} onMouseLeave={hide}>
          <span className="t">
            {e.time && <i>{e.time}</i>}
            {e.title}
          </span>
        </Link>
      );
    }
    const { p } = b.data;
    const t = b.data.tasks[0]!;
    const ghost = !!ghosts?.has(p.id);
    const own = !!swatchOf && !ghost;
    const kind = own ? 'fill' : barKind(p, meta.colors);
    const tags = [...t.vendorIds.map(vname), ...t.userIds.map(uname)].filter(Boolean) as string[];
    if (!t.vendorIds.length && t.vendor) tags.unshift(t.vendor);
    return (
      <Link
        key={b.key}
        data-task={ghost ? undefined : t.id} data-origin={b.from} data-members={!ghost && (moveEnabled || onTask)?b.data.tasks.map(row=>row.id).join(","):undefined} draggable={!ghost && (!!onTask || !!moveEnabled)}
        onClick={onTask && !ghost?e=>{e.preventDefault();hide();onTask(t)}:onOpen?openInstead(()=>{hide();onOpen(t,p)}):undefined}
        href={`/proj/${p.id}?tab=sched`}
        className={`${cls} ${kind} ${b.data.tasks.every((x) => x.done) ? 'done' : ''} ${ghost ? 'ghost' : ''} ${openId && b.data.tasks.some((x) => x.id === openId) ? 'sel' : ''}`}
        style={{ ...barPos(b), ...swVars(own ? swatchOf!(t, p) : barSwatch(p, meta)) }}
        onMouseEnter={(ev) => show(ev, p.name, [`${t.startTime ? `${t.startTime} ` : ''}${t.name}`, tags.join(' · '), t.byName ? `작성 ${t.byName} ${md(t.createdAt.slice(0, 10))}` : ''])}
        onMouseLeave={hide}
      >
        <Marks t={t} />
        <span className="t">
          {t.startTime && <i>{t.startTime}</i>}
          {(ghost || (pf.showProject && !own)) && <b>{p.alias}</b>}
          {nameOf ? nameOf(t) : t.name}
        </span>
        {pf.showTags && tags.length > 0 && <em className="tg">{tags.join(' · ')}</em>}
        {tagIds?.includes(t.id) && !b.openR && (
          <span className="tb" data-tagbtn role="button">
            태그
          </span>
        )}
      </Link>
    );
  };

  return (
    <div className="lk-cal" style={{ '--lk-cal-f': `${pf.font}px` } as CSSProperties}>
      <CalHead weekStart={pf.weekStart} />
      {weeks.map((ws) => {
        const { bars, lanes } = placeWeek(segs, ws, pf.align);
        const slots: Record<string, ReactNode> = { ...inSlots };
        if (combined) {
          for (let i = 0; i < 7; i++) {
            const d = addDay(ws, i);
            const day = pays.filter((x) => x.date === d);
            if (day.length)
              slots[d] = day.map((x) => {
                const p = pmap.get(x.projectId);
                return (
                  <Link
                    key={x.id}
                    href={`/proj/${x.projectId}?tab=pay`}
                    className={`lk-cal-pay ${x.state.toLowerCase()}`}
                    style={swVars(paySw)}
                    onMouseEnter={(ev) => show(ev, p?.name ?? '수금', [`${x.label} ${manwon(x.amount)}`, x.state === 'PAID' ? '입금 완료' : x.state === 'PARTIAL' ? `일부 입금 ${manwon(x.paid)}` : d < meta.today ? '미수 (예정일 지남)' : '수금 예정'])}
                    onMouseLeave={hide}
                  >
                    {x.state === 'PAID' && <Icon name="check" size={12} />}
                    {x.state === 'PARTIAL' && <i className="half" aria-label="일부 입금" />}
                    <span>
                      {x.label} {manwon(x.amount)}
                    </span>
                  </Link>
                );
              });
          }
        }
        return (
          <CalWeek onCell={onCell} key={ws} ws={ws} today={meta.today} lanes={lanes} slots={slots} cellClass={cellClass ?? ((d) => (month && d.slice(0, 7) !== month ? 'out' : ''))}>
            {bars.map(bar)}
          </CalWeek>
        );
      })}
      <CalTip tip={tip} />
    </div>
  );
}

/** 범례: 현장 색 네모 + 이름 (그 현장 일정으로 가는 링크) */
export function BoardLegend({ meta, projects, combined }: { meta: BoardMeta; projects: BProject[]; combined?: boolean }) {
  const can = useCan();
  if (!projects.length) return null;
  return (
    <div className="lk-cal-legend">
      <span className="xs mut">현장</span>
      {projects.map((p) => (
        <Link key={p.id} href={`/proj/${p.id}?tab=sched`} className={barKind(p, meta.colors)} style={swVars(barSwatch(p, meta))}>
          <i />
          {p.name}
        </Link>
      ))}
      {combined && (
        <>
          <Link href="/office" style={swVars(teamSwatch('office', meta.colors))}>
            <i />팀 일정
          </Link>
          <Link href="/as" style={swVars(teamSwatch('as', meta.colors))}>
            <i />
            A/S 방문
          </Link>
          {can('con.billing') && (
            <span style={swVars(teamSwatch('pay', meta.colors))}>
              <i />
              수금
            </span>
          )}
        </>
      )}
    </div>
  );
}

/** 목록: 날짜별 줄. 일정 없는 날은 건너뛴다 */
export function BoardList({ meta, projects, tasks, pays, office, from, to, onOpen, openId }: { meta: BoardMeta; projects: BProject[]; tasks: BTask[]; pays: BPay[]; office: BOffice[]; from: string; to: string; onOpen?: (t: BTask, p: BProject) => void; openId?: string }) {
  const pmap = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);
  const days: string[] = [];
  for (let d = from; d <= to; d = addDay(d, 1)) days.push(d);
  const rows = days
    .map((d) => ({
      d,
      tasks: tasks.filter((t) => t.startDate <= d && t.endDate >= d && pmap.has(t.projectId)).sort((a, b) => (a.startTime ?? '99').localeCompare(b.startTime ?? '99')),
      pays: pays.filter((x) => x.date === d),
      office: office.filter((e) => e.date <= d && e.endDate >= d),
    }))
    .filter((r) => r.tasks.length || r.pays.length || r.office.length);
  if (!rows.length) return <Empty>이 기간에는 잡힌 일정이 없어요.</Empty>;
  const paySw = teamSwatch('pay', meta.colors);
  return (
    <div className="lk-bl" style={{ '--lk-cal-f': `${meta.prefs.font}px` } as CSSProperties}>
      {rows.map((r) => {
        const hol = holidayName(r.d);
        const wd = dow(r.d);
        return (
          <section key={r.d} className={r.d === meta.today ? 'today' : ''}>
            <div className={`day ${wd === 0 || hol ? 'sun' : wd === 6 ? 'sat' : ''}`}>
              <b>{Number(r.d.slice(8))}</b>
              <span>
                {Number(r.d.slice(5, 7))}월 {WD[wd]}
                {r.d === meta.today && ' · 오늘'}
              </span>
              {hol && <small>{hol}</small>}
            </div>
            <div className="rows">
              {r.tasks.map((t) => {
                const p = pmap.get(t.projectId)!;
                const kind = barKind(p, meta.colors);
                const teams = t.vendorIds.map((id) => meta.vendors.find((v) => v.id === id)).filter(Boolean);
                return (
                  <Link key={t.id} href={`/proj/${p.id}?tab=sched`} className={`${t.done ? 'done' : ''} ${t.id === openId ? 'sel' : ''}`} onClick={onOpen ? openInstead(() => onOpen(t, p)) : undefined}>
                    <i className={`sq ${kind}`} style={swVars(barSwatch(p, meta))} />
                    <span className="tm">{t.startTime ?? ''}</span>
                    <b>{p.alias}</b>
                    <span className="nm">
                      <Marks t={t} />
                      {t.name}
                    </span>
                    {teams.map((v) => (
                      <em key={v!.id}>
                        {v!.trade}({v!.name})
                      </em>
                    ))}
                    {!teams.length && t.vendor && <em>{t.vendor}</em>}
                  </Link>
                );
              })}
              {r.office.map((e) => (
                <Link key={`${e.id}${e.date}`} href="/office">
                  <i className="sq" style={swVars(officeSwatch(e, meta.colors))} />
                  <span className="tm">{e.time ?? ''}</span>
                  <b>{isAsVisit(e) ? 'A/S 방문' : '팀 일정'}</b>
                  <span className="nm">{e.title}</span>
                </Link>
              ))}
              {r.pays.map((x) => (
                <Link key={x.id} href={`/proj/${x.projectId}?tab=pay`}>
                  <i className="sq" style={swVars(paySw)} />
                  <span className="tm">수금</span>
                  <b>{pmap.get(x.projectId)?.alias}</b>
                  <span className="nm">
                    {x.state === 'PAID' && <Icon name="check" size={12} className="mk" />}
                    {x.label} {manwon(x.amount)}
                    {x.state === 'PAID' ? ' · 입금 완료' : x.state === 'PARTIAL' ? ' · 일부 입금' : r.d < meta.today ? ' · 미수' : ''}
                  </span>
                </Link>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
