'use client';

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Icon } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { CalHead, CalWeek, Marks, barPos, swVars } from '@/components/board-calendar';
import {
  Check,
  Seg2,
  WD,
  addDay,
  addMonth,
  barKind,
  barSwatch,
  dayDiff,
  dow,
  isAsVisit,
  md,
  monthEnd,
  monthStart,
  officeSwatch,
  orderProjects,
  placeWeek,
  teamSwatch,
  toSegs,
  useBoardMeta,
  useOutside,
  weekOf,
  type BOffice,
  type BProject,
  type BTask,
  type BoardMeta,
  type BoardOverview,
  type Seg,
} from '@/components/board-lib';
import { DateInput } from '@/components/date-field';

type Form = 'calendar' | 'gantt';
interface Opt {
  form: Form;
  unit: 'month' | 'day';
  from: string;
  to: string;
  one: boolean;
  tags: boolean;
}
interface Fixed {
  states: string;
  combined: boolean;
  managers: string[];
  trades: string[];
  vendors: string[];
}
interface Period {
  from: string;
  to: string;
  title: string;
  /** 이 달이 아닌 날짜는 흐리게 */
  month?: string;
}
const YM = /^\d{4}-(0[1-9]|1[0-2])$/;
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const MAX_MONTHS = 12;
const ymTitle = (m: string) => `${m.slice(0, 4)}년 ${Number(m.slice(5, 7))}월`;
const ymdDot = (v: string) => `${v.slice(0, 4)}. ${Number(v.slice(5, 7))}. ${Number(v.slice(8, 10))}.`;

/**
 * 현장 일정 인쇄 (A4 가로). 현장 일정의 [PDF 인쇄]가 새 창으로 연다.
 * 밖으로 나가기 쉬운 종이라 금액 · 주소 · 연락처 · 비공개 일정은 아예 그리지 않는다.
 */
export default function BoardPrint() {
  const meta = useBoardMeta();
  const [opt, setOpt] = useState<Opt | null>(null);
  const [fix, setFix] = useState<Fixed | null>(null);
  const [data, setData] = useState<BoardOverview | null>(null);
  const [err, setErr] = useState('');
  const [menu, setMenu] = useState(false);
  const [busy, setBusy] = useState(false);
  const menuRef = useOutside(menu, () => setMenu(false));
  const sheets = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!meta || opt) return;
    const q = new URLSearchParams(window.location.search);
    const ym = (k: string) => (YM.test(q.get(k) ?? '') ? q.get(k)! : meta.today.slice(0, 7));
    const from = `${ym('from')}-01`;
    const to = monthEnd(`${ym('to')}-01`);
    const ids = (k: string) => (q.get(k) ?? '').split(',').filter(Boolean);
    setOpt({ form: q.get('form') === 'gantt' ? 'gantt' : 'calendar', unit: 'month', from, to: to < from ? monthEnd(from) : to, one: false, tags: meta.prefs.showTags });
    setFix({ states: q.get('states') ?? '', combined: q.get('combined') === '1', managers: ids('managers'), trades: ids('trades'), vendors: ids('vendors') });
  }, [meta, opt]);

  const from = opt?.from;
  const to = opt?.to;
  const states = fix?.states;
  useEffect(() => {
    if (!from || !to || states === undefined) return;
    let live = true;
    // 달력은 첫 주 · 마지막 주에 걸친 앞뒤 날짜도 그린다
    api<BoardOverview>(`board/overview?from=${addDay(from, -7)}&to=${addDay(to, 7)}&states=${states}`)
      .then((r) => {
        if (!live) return;
        setErr('');
        setData(r);
      })
      .catch((e: Error) => live && setErr(e.message));
    return () => {
      live = false;
    };
  }, [from, to, states]);

  useEffect(() => {
    // 창 제목이 PDF 파일 이름이 된다
    if (meta && from && to) document.title = `${meta.company.name}_통합일정_${from}~${to}`;
  }, [meta, from, to]);

  const view = useMemo(() => {
    if (!data || !fix || !meta) return null;
    const { managers, trades, vendors } = fix;
    const projects = orderProjects(data.projects, meta.prefs.order).filter((p) => !managers.length || p.managerIds.some((m) => managers.includes(m)) || (managers.includes('none') && !p.managerIds.length));
    const ok = new Set(projects.map((p) => p.id));
    const tasks = data.tasks.filter(
      (t) =>
        ok.has(t.projectId) &&
        (!trades.length || trades.includes(t.trade)) &&
        (!vendors.length || t.vendorIds.some((v) => vendors.includes(v)) || (vendors.includes('none') && !t.vendorIds.length)),
    );
    return { projects, tasks, office: fix.combined ? data.office.filter((e) => !e.isPrivate) : [] };
  }, [data, fix, meta]);

  const periods = useMemo<Period[]>(() => {
    if (!opt) return [];
    const { from: a, to: b } = opt;
    const whole = a.slice(0, 7) === b.slice(0, 7) && a.endsWith('-01') && b === monthEnd(b);
    if (opt.one && !whole) return [{ from: a, to: b, title: opt.unit === 'month' ? `${ymTitle(a)} ~ ${ymTitle(b)}` : `${ymdDot(a)} ~ ${ymdDot(b)}` }];
    const out: Period[] = [];
    for (let m = monthStart(a); m <= b && out.length < 24; m = addMonth(m, 1)) out.push({ from: m < a ? a : m, to: monthEnd(m) > b ? b : monthEnd(m), title: ymTitle(m), month: m.slice(0, 7) });
    return out;
  }, [opt]);

  if (err && !data) return <div className="lk-bp-wait">{err}</div>;
  if (!meta || !opt || !fix || !view) return <div className="lk-bp-wait">불러오는 중</div>;

  const set = (p: Partial<Opt>) => setOpt({ ...opt, ...p });
  /** 범위 바꾸기: 거꾸로면 다른 쪽도 맞추고, 길면 12달까지만 */
  const range = (k: 'from' | 'to', v: string) => {
    if (!YMD.test(v)) return;
    let a = k === 'from' ? v : opt.from;
    let b = k === 'to' ? v : opt.to;
    if (b < a) {
      if (k === 'from') b = opt.unit === 'month' ? monthEnd(a) : a;
      else a = opt.unit === 'month' ? monthStart(b) : b;
    }
    const far = monthEnd(addMonth(a, MAX_MONTHS - 1));
    if (b > far) {
      if (k === 'from') b = far;
      else a = addMonth(b, 1 - MAX_MONTHS);
    }
    set({ from: a, to: b });
  };
  const months = (around: string) => Array.from({ length: 49 }, (_, i) => addMonth(around, i - 24).slice(0, 7));
  const monthOpts = [...new Set([...months(meta.today), opt.from.slice(0, 7), opt.to.slice(0, 7)])].sort();
  const filtered = fix.managers.length + fix.trades.length + fix.vendors.length > 0;

  const toImage = async () => {
    setMenu(false);
    setBusy(true);
    try {
      const pages = [...(sheets.current?.querySelectorAll<HTMLElement>('.lk-bp-sheet') ?? [])];
      const files: File[] = [];
      for (const [i, el] of pages.entries()) files.push(new File([await sheetPng(el)], `${document.title}${pages.length > 1 ? `_${i + 1}` : ''}.png`, { type: 'image/png' }));
      // 휴대폰은 공유 창(카톡 등)으로, 컴퓨터는 파일로 내려받는다
      if (window.matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files })) {
        await navigator.share({ files, title: document.title }).catch((e: Error) => {
          if (e.name !== 'AbortError') throw e;
        });
      } else
        for (const f of files) {
          const a = document.createElement('a');
          a.href = URL.createObjectURL(f);
          a.download = f.name;
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
          await new Promise((r) => setTimeout(r, 250));
        }
      setErr('');
    } catch {
      setErr('이미지로 만들지 못했어요. PDF로 저장을 써 주세요.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="lk-bp">
      <style>{'@page{size:A4 landscape;margin:10mm}'}</style>
      <div className="lk-bp-bar no-print">
        <Seg2
          label="모양"
          value={opt.form}
          onChange={(form: Form) => set({ form })}
          options={[
            ['calendar', '달력형'],
            ['gantt', '공정표형'],
          ]}
        />
        <div className="rng">
          {opt.unit === 'month' ? (
            <>
              <select aria-label="시작 달" value={opt.from.slice(0, 7)} onChange={(e) => range('from', `${e.target.value}-01`)}>
                {monthOpts.map((m) => (
                  <option key={m} value={m}>
                    {ymTitle(m)}
                  </option>
                ))}
              </select>
              ~
              <select aria-label="끝 달" value={opt.to.slice(0, 7)} onChange={(e) => range('to', monthEnd(`${e.target.value}-01`))}>
                {monthOpts.map((m) => (
                  <option key={m} value={m}>
                    {ymTitle(m)}
                  </option>
                ))}
              </select>
            </>
          ) : (
            <>
              <DateInput clearable={false} aria-label="시작 날짜" value={opt.from} onChange={(e) => range('from', e.target.value)} />
              ~
              <DateInput clearable={false} aria-label="끝 날짜" value={opt.to} onChange={(e) => range('to', e.target.value)} />
            </>
          )}
          <button className="btn sm ghost" onClick={() => set(opt.unit === 'month' ? { unit: 'day' } : { unit: 'month', from: monthStart(opt.from), to: monthEnd(opt.to) })}>
            {opt.unit === 'month' ? '날짜로' : '달로'}
          </button>
        </div>
        <Seg2
          label="쪽 나누기"
          value={opt.one ? 'one' : 'month'}
          onChange={(v: 'one' | 'month') => set({ one: v === 'one' })}
          options={[
            ['month', '월별'],
            ['one', '한 장에 모아'],
          ]}
        />
        <Check on={opt.tags} onChange={(tags) => set({ tags })}>
          태그 표시
        </Check>
        <span className="grow" />
        <div className="out" ref={menuRef}>
          <button className="btn acc" disabled={busy} aria-expanded={menu} aria-haspopup="menu" onClick={() => setMenu(!menu)}>
            <Icon name="printer" size={18} />
            {busy ? '만드는 중' : '인쇄 / PDF'}
            <Icon name="chevD" size={16} />
          </button>
          {menu && (
            <div className="pop" role="menu">
              {(
                [
                  ['인쇄', '프린터로 바로 보내요'],
                  ['PDF로 저장', "인쇄 창의 대상에서 'PDF로 저장'을 골라요"],
                ] as const
              ).map(([l, s]) => (
                <button
                  key={l}
                  role="menuitem"
                  onClick={() => {
                    setMenu(false);
                    setTimeout(() => window.print(), 50);
                  }}
                >
                  {l}
                  <small>{s}</small>
                </button>
              ))}
              <button role="menuitem" onClick={() => void toImage()}>
                이미지로 보내기
                <small>쪽마다 그림 파일 한 장이에요</small>
              </button>
            </div>
          )}
        </div>
        <button
          className="btn"
          onClick={() => {
            window.close();
            // 직접 연 탭이라 닫히지 않으면 현장 일정으로 돌아간다
            setTimeout(() => (window.location.href = '/sched'), 200);
          }}
        >
          닫기
        </button>
      </div>
      {(filtered || err) && <p className="lk-bp-note no-print">{err || '현장 일정에서 켜 둔 필터에 맞는 일정만 나와요.'}</p>}
      <div ref={sheets} className="lk-bp-sheets">
        {periods.map((p, i) => (
          <Sheet key={`${p.from}${p.to}`} meta={meta} title={`${p.title} 통합 일정`} no={i + 1} all={periods.length} fitKey={`${opt.form}${opt.tags}${p.from}${p.to}${view.tasks.length}${view.office.length}`} projects={used(view.projects, view.tasks, p, opt.form, meta)} office={view.office.length > 0}>
            {opt.form === 'calendar' ? <CalForm meta={meta} period={p} tags={opt.tags} {...view} /> : <GanttForm meta={meta} period={p} tags={opt.tags} {...view} />}
          </Sheet>
        ))}
      </div>
    </div>
  );
}

/** 그 쪽에 실제로 나오는 현장만 범례에 */
function used(projects: BProject[], tasks: BTask[], p: Period, form: Form, meta: BoardMeta) {
  const a = form === 'calendar' ? weekOf(p.from, meta.prefs.weekStart) : p.from;
  const b = form === 'calendar' ? addDay(weekOf(p.to, meta.prefs.weekStart), 6) : p.to;
  const on = new Set(tasks.filter((t) => t.startDate <= b && t.endDate >= a).map((t) => t.projectId));
  return projects.filter((x) => on.has(x.id));
}

/** 종이 한 장. 내용이 길면 한 장에 들어가게 줄인다 */
function Sheet({ meta, title, no, all, projects, office, fitKey, children }: { meta: BoardMeta; title: string; no: number; all: number; projects: BProject[]; office: boolean; fitKey: string; children: ReactNode }) {
  const area = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const [a, b] = [area.current, body.current];
    if (!a || !b) return;
    // 줄이면 옆으로 넓어져 줄 수가 달라질 수 있어 몇 번 맞춘다
    let z = 1;
    b.style.zoom = '1';
    for (let i = 0; i < 4; i++) {
      const over = b.getBoundingClientRect().height / a.clientHeight;
      if (over <= 1.002) break;
      z = Math.max(0.3, (z / over) * 0.995);
      b.style.zoom = String(z);
    }
  }, [fitKey, projects.length]);
  return (
    <section className="lk-bp-sheet">
      <header>
        <b>{meta.company.name}</b>
        <h1>{title}</h1>
        <span>
          {no}/{all}쪽 · 출력일 {ymdDot(meta.today)}
        </span>
      </header>
      <div className="area" ref={area}>
        <div ref={body}>{children}</div>
      </div>
      <footer>
        <div className="lg">
          {projects.map((p) => (
            <span key={p.id} className={barKind(p, meta.colors)} style={swVars(barSwatch(p, meta))}>
              <i />
              {p.name}
            </span>
          ))}
          {office && (
            <>
              <span style={swVars(teamSwatch('office', meta.colors))}>
                <i />팀 일정
              </span>
              <span style={swVars(teamSwatch('as', meta.colors))}>
                <i />
                A/S 방문
              </span>
            </>
          )}
        </div>
        <div className="ds">
          <span>
            <Icon name="check" size={12} /> 확정 일정
          </span>
          <span>
            <Icon name="triangle" size={12} /> 세모(미정) 일정
          </span>
          <span>현장 정보 · 금액 비공개</span>
        </div>
      </footer>
    </section>
  );
}

const tagsOf = (t: BTask, meta: BoardMeta) => {
  const v = t.vendorIds.map((id) => meta.vendors.find((x) => x.id === id)?.name);
  if (!t.vendorIds.length && t.vendor) v.push(t.vendor);
  return [...v, ...t.userIds.map((id) => meta.users.find((x) => x.id === id)?.name)].filter(Boolean).join(' · ');
};

type Item = { p: BProject; t: BTask } | { e: BOffice };
interface FormProps {
  meta: BoardMeta;
  period: Period;
  tags: boolean;
  projects: BProject[];
  tasks: BTask[];
  office: BOffice[];
}

function CalForm({ meta, period, tags, projects, tasks, office }: FormProps) {
  const pf = meta.prefs;
  const pmap = new Map(projects.map((p) => [p.id, p]));
  const segs: Seg<Item>[] = toSegs(tasks, pf.join).flatMap((s) => (pmap.has(s.group) ? [{ ...s, data: { p: pmap.get(s.group)!, t: s.data[0]! } }] : []));
  for (const e of office) segs.push({ key: `o${e.id}${e.date}`, group: '~office', from: e.date, to: e.endDate, data: { e } });
  const weeks: string[] = [];
  for (let d = weekOf(period.from, pf.weekStart); d <= period.to; d = addDay(d, 7)) weeks.push(d);
  return (
    <div className="lk-cal" style={{ '--lk-cal-f': '12px' } as CSSProperties}>
      <CalHead weekStart={pf.weekStart} />
      {weeks.map((ws) => {
        const { bars, lanes } = placeWeek(segs, ws, pf.align);
        return (
          <CalWeek key={ws} ws={ws} today="" lanes={lanes} cellClass={(d) => (d < period.from || d > period.to ? 'out' : '')}>
            {bars.map((b) => {
              const cls = `lk-cal-bar ${b.openL ? 'ol' : ''} ${b.openR ? 'or' : ''} ${b.c1 > b.c0 && pf.joinText === 'center' ? 'mid' : ''}`;
              if ('e' in b.data) {
                const { e } = b.data;
                return (
                  <span key={b.key} className={cls} style={{ ...barPos(b), ...swVars(officeSwatch(e, meta.colors)) }}>
                    <span className="t">
                      {e.time && <i>{e.time}</i>}
                      {e.title}
                    </span>
                  </span>
                );
              }
              const { p, t } = b.data;
              const tg = tags ? tagsOf(t, meta) : '';
              return (
                <span key={b.key} className={`${cls} ${barKind(p, meta.colors)}`} style={{ ...barPos(b), ...swVars(barSwatch(p, meta)) }}>
                  <Marks t={{ ...t, hideFromClient: false }} />
                  <span className="t">
                    {t.startTime && <i>{t.startTime}</i>}
                    <b>{p.alias}</b>
                    {t.name}
                  </span>
                  {tg && <em className="tg">{tg}</em>}
                </span>
              );
            })}
          </CalWeek>
        );
      })}
    </div>
  );
}

/** 공정표형: 왼쪽 현장, 오른쪽 날짜. 겹치지 않는 공정은 같은 줄에 놓아 종이를 아낀다 */
function GanttForm({ meta, period, tags, projects, tasks, office }: FormProps) {
  const { from, to } = period;
  const days = dayDiff(from, to) + 1;
  const pct = (d: string) => (dayDiff(from, d) / days) * 100;
  const list = Array.from({ length: days }, (_, i) => addDay(from, i));
  const step = days <= 45 ? 1 : days <= 200 ? 7 : 31;
  const marks = step === 1 ? list : step === 7 ? list.filter((d) => dow(d) === meta.prefs.weekStart) : list.filter((d) => d.endsWith('-01'));
  interface Bar {
    key: string;
    from: string;
    to: string;
    text: string;
    t?: BTask;
    e?: BOffice;
  }
  const pack = (bars: Bar[]) => {
    const ends: number[] = [];
    // 막대가 짧으면 글이 오른쪽으로 삐져나가므로 글 길이만큼 자리를 잡는다 (12px 글자 기준 어림)
    return bars
      .sort((a, b) => a.from.localeCompare(b.from) || b.to.localeCompare(a.to))
      .map((b) => {
        const l = Math.max(0, pct(b.from));
        const w = Math.min(100, pct(addDay(b.to, 1))) - l;
        const need = (b.text.length * 11 + 28) / 8.6;
        const out = w < need;
        const left = out && l + w + need > 100;
        const s = left ? l - need : l;
        const e = out && !left ? l + w + need : l + w;
        let r = ends.findIndex((x) => x <= s + 0.01);
        if (r < 0) r = ends.length;
        ends[r] = e;
        return { ...b, l, w, r, out, left };
      });
  };
  const inside = (a: string, b: string) => a <= to && b >= from;
  const rows = projects
    .map((p) => ({
      p,
      bars: pack(toSegs(tasks.filter((t) => t.projectId === p.id && inside(t.startDate, t.endDate)), true).map((s) => {
        const t = s.data[0]!;
        const tg = tags ? tagsOf(t, meta) : '';
        return { key: s.key, from: s.from, to: s.to, t, text: `${t.startTime ? `${t.startTime} ` : ''}${t.name}${tg ? ` · ${tg}` : ''}` };
      })),
    }))
    .filter((r) => r.bars.length);
  const team = pack(office.filter((e) => inside(e.date, e.endDate)).map((e) => ({ key: `${e.id}${e.date}`, from: e.date, to: e.endDate, e, text: `${e.time ? `${e.time} ` : ''}${e.title}` })));
  const lanes = (bars: { r: number }[]) => Math.max(1, ...bars.map((b) => b.r + 1));
  const draw = (bars: ReturnType<typeof pack>, p?: BProject) =>
    bars.map((b) => (
      <span
        key={b.key}
        className={`br ${p ? barKind(p, meta.colors) : ''} ${b.out ? 'out' : ''} ${b.left ? 'left' : ''}`}
        style={{ left: `${b.l}%`, width: `${b.w}%`, top: b.r * 24 + 4, ...swVars(p ? barSwatch(p, meta) : officeSwatch(b.e!, meta.colors)) }}
      >
        <span>
          {b.t && <Marks t={{ ...b.t, hideFromClient: false }} />}
          {b.text}
        </span>
      </span>
    ));
  return (
    <div className="lk-bp-gt">
      <div className="hd">
        <span className="nm">현장</span>
        <div className="ax">
          {marks.map((d, i) => (
            <span key={d} className={step === 1 ? (dow(d) === 0 ? 'sun' : dow(d) === 6 ? 'sat' : '') : ''} style={step > 1 && pct(d) > 96 ? { right: 0 } : { left: `${pct(d)}%`, width: step === 1 ? `${100 / days}%` : undefined }}>
              {step === 1 ? (
                <>
                  {i === 0 || d.endsWith('-01') ? `${Number(d.slice(5, 7))}월` : WD[dow(d)]}
                  <br />
                  <b>{Number(d.slice(8))}</b>
                </>
              ) : step === 7 ? (
                // 석 달이 넘으면 주 날짜가 붙으므로 한 칸씩 건너뛴다
                i % (days > 120 ? 2 : 1) === 0 && <b>{md(d)}</b>
              ) : (
                <b>{Number(d.slice(5, 7))}월</b>
              )}
            </span>
          ))}
        </div>
      </div>
      {rows.length + team.length === 0 && <p className="none">이 기간에는 잡힌 일정이 없어요.</p>}
      {[...rows.map((r) => ({ key: r.p.id, name: r.p.name, sub: r.p.managerIds.map((id) => meta.users.find((u) => u.id === id)?.name).filter(Boolean).join(' · '), n: lanes(r.bars), el: draw(r.bars, r.p) })), ...(team.length ? [{ key: '~office', name: '팀 일정', sub: team.some((b) => isAsVisit(b.e!)) ? 'A/S 방문 포함' : '', n: lanes(team), el: draw(team) }] : [])].map((r) => (
        <div key={r.key} className="rw" style={{ minHeight: Math.max(44, r.n * 24 + 8) }}>
          <span className="nm">
            <b>{r.name}</b>
            {r.sub && <small>{r.sub}</small>}
          </span>
          <div className="ax">
            {step === 1 && list.map((d) => (dow(d) === 0 ? <i key={d} className="wk" style={{ left: `${pct(d)}%`, width: `${100 / days}%` }} /> : null))}
            {step > 1 && marks.map((d) => <i key={d} className="ln" style={{ left: `${pct(d)}%` }} />)}
            {r.el}
          </div>
        </div>
      ))}
    </div>
  );
}

/** 종이 한 장을 그림으로. 화면의 스타일을 같이 담은 SVG 를 캔버스에 그린다 (밖으로 보내지 않고 브라우저 안에서만) */
async function sheetPng(el: HTMLElement): Promise<Blob> {
  const css = [...document.styleSheets]
    .flatMap((s) => {
      try {
        return [...s.cssRules].filter((r) => !(r instanceof CSSFontFaceRule) && !(r instanceof CSSMediaRule && r.conditionText === 'print')).map((r) => r.cssText);
      } catch {
        return [];
      }
    })
    .join('\n');
  const w = el.offsetWidth;
  const h = el.offsetHeight;
  const html = document.createElement('html');
  for (const a of document.documentElement.attributes) html.setAttribute(a.name, a.value);
  html.setAttribute('xmlns', 'http://www.w3.org/1999/xhtml');
  const style = document.createElement('style');
  style.textContent = css;
  const body = document.createElement('body');
  body.style.cssText = `margin:0;width:${w}px;height:${h}px;background:#fff`;
  const wrap = document.createElement('div');
  wrap.className = 'lk-bp';
  wrap.style.cssText = 'padding:0;min-height:0;background:none';
  const copy = el.cloneNode(true) as HTMLElement;
  copy.style.margin = '0';
  copy.style.boxShadow = 'none';
  wrap.append(copy);
  body.append(wrap);
  html.append(style, body);
  const xml = new XMLSerializer().serializeToString(html);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><foreignObject width="100%" height="100%">${xml}</foreignObject></svg>`;
  const img = new Image();
  await new Promise<void>((ok, no) => {
    img.onload = () => ok();
    img.onerror = () => no(new Error('image'));
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
  const c = document.createElement('canvas');
  c.width = w * 2;
  c.height = h * 2;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(img, 0, 0, c.width, c.height);
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('blob'))), 'image/png'));
}
