'use client';

import Link from 'next/link';
import type { CSSProperties } from 'react';
import { PROJECT_STATUS, type ProjectStatusKey } from '@the-besir/shared';
import { Icon } from '@the-besir/ui';
import { TASK_STATE, taskState } from './project-overview';
import { PROJECT_TONE, addDay, dayDiff, md, today, type Task } from './interior';

export interface BoardProject {
  id: string;
  name: string;
  status: ProjectStatusKey;
  manager: { name: string } | null;
  tasks: Task[];
}
const wd = (v: string) => new Date(`${v}T00:00:00Z`).getUTCDay();
const tip = (t: Task) => `${t.name} ${md(t.startDate)} ~ ${md(t.endDate)} · ${t.vendor ?? '업체 미정'}`;

/** 계단 공정표: 현장마다 공정이 한 층씩 내려간다. 휴대폰에서는 날짜순 목록 */
export function GanttBoard({ projects, from, days }: { projects: BoardProject[]; from: string; days: number }) {
  const now = today();
  const to = addDay(from, days - 1);
  const list = Array.from({ length: days }, (_, i) => addDay(from, i));
  const pct = (v: string) => (dayDiff(from, v) / days) * 100;
  const inView = (t: Task) => t.endDate.slice(0, 10) >= from && t.startDate.slice(0, 10) <= to;
  const showNow = now >= from && now <= to;
  return (
    <>
      <div className="lk-key">
        {(['late', 'now', 'plan', 'done'] as const).map((s) => (
          <span key={s}>
            <i className={`g-${s}`} />
            {TASK_STATE[s]}
          </span>
        ))}
        <span>
          <i className="g-sun" />
          일요일
        </span>
      </div>
      <div className="lk-gt" style={{ '--days': days } as CSSProperties}>
        <div className="in">
          <div className="names">
            {projects.map((p) => {
              const n = p.tasks.filter(inView).length;
              const late = p.tasks.filter((t) => taskState(t, now) === 'late');
              const worst = Math.max(0, ...late.map((t) => dayDiff(t.endDate, now)));
              return (
                <div key={p.id} style={{ height: Math.max(n * 32, 104) + 24 }}>
                  <Link href={`/proj/${p.id}`} className="b">
                    {p.name}
                  </Link>
                  <div className="sm mut">
                    {p.manager ? `${p.manager.name} 담당` : '담당 없음'}
                  </div>
                  <span className={`tag ${worst ? 'red' : PROJECT_TONE[p.status]}`}>
                    {worst ? (
                      <>
                        <Icon name="alert" size={14} />
                        {worst}일 늦음
                      </>
                    ) : (
                      PROJECT_STATUS[p.status]
                    )}
                  </span>
                </div>
              );
            })}
          </div>
          <div className="plot">
            {list.map((v, i) => (wd(v) === 0 ? <i key={v} className="sun" style={{ left: `${(i / days) * 100}%`, width: `${100 / days}%` }} /> : null))}
            <div className="days">
              {list.map((v, i) => (
                <span key={v} className={v === now ? 'on' : wd(v) === 0 ? 'red' : ''}>
                  {i === 0 || v.endsWith('-01') ? <b>{Number(v.slice(5, 7))}월</b> : '일월화수목금토'[wd(v)]}
                  <br />
                  {Number(v.slice(8))}
                </span>
              ))}
            </div>
            {showNow && (
              <i className="now" style={{ left: `${pct(now) + 50 / days}%` }}>
                <b>오늘</b>
              </i>
            )}
            {projects.map((p) => {
              const ts = p.tasks.filter(inView);
              return (
                <div key={p.id} className="lane2" style={{ height: Math.max(ts.length * 32, 104) + 24 }}>
                  {ts.length === 0 && <span className="sm mut">이 기간에는 공정이 없어요</span>}
                  {ts.map((t, i) => {
                    const l = Math.max(0, pct(t.startDate.slice(0, 10)));
                    const w = Math.min(100, pct(addDay(t.endDate, 1))) - l;
                    const out = w < 10;
                    return (
                      <Link
                        key={t.id}
                        href={`/proj/${p.id}?tab=sched`}
                        className={`bar g-${taskState(t, now)} ${out ? 'out' : ''} ${out && l > 80 ? 'left' : ''}`}
                        title={tip(t)}
                        style={{ left: `${l}%`, width: `${w}%`, top: i * 32 }}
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
      <DayList projects={projects} from={showNow ? now : from} to={to} />
    </>
  );
}

function DayList({ projects, from, to }: { projects: BoardProject[]; from: string; to: string }) {
  const now = today();
  const all = projects.flatMap((p) => p.tasks.filter((t) => !t.done).map((t) => ({ p, t })));
  const days = Array.from({ length: 14 }, (_, i) => addDay(from, i)).filter((v) => v <= to);
  const rows = days
    .map((v, i) => ({
      v,
      // 첫날은 하는 중 · 늦은 것까지, 다음 날부터는 그날 시작하는 것만
      r: all.filter(({ t }) => (i === 0 ? t.startDate.slice(0, 10) <= v && (v === now || t.endDate.slice(0, 10) >= v) : t.startDate.slice(0, 10) === v)),
    }))
    .filter((x) => x.r.length);
  return (
    <div className="lk-days">
      {rows.length === 0 && <p className="mut">앞으로 2주 안에 잡힌 공정이 없어요.</p>}
      {rows.map(({ v, r }) => (
        <section key={v}>
          <h3>
            {v === now ? '오늘 · ' : ''}
            {md(v)} ({'일월화수목금토'[wd(v)]})
          </h3>
          {r.map(({ p, t }) => {
            const s = taskState(t, now);
            return (
              <Link key={t.id} href={`/proj/${p.id}?tab=sched`} className="it">
                <div className="grow">
                  <b>{t.name}</b>
                  <div className="sm mut">
                    {p.name} · {t.vendor ?? '업체 미정'}
                  </div>
                </div>
                <span className={`tag ${s === 'late' ? 'red' : s === 'now' ? 'acc' : ''}`}>{s === 'late' ? `${dayDiff(t.endDate, now)}일 늦음` : `~ ${md(t.endDate)}`}</span>
              </Link>
            );
          })}
        </section>
      ))}
    </div>
  );
}
