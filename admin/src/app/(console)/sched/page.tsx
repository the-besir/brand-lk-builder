'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { PROJECT_STATES, type BoardFilter, type ProjectStateKey } from '@the-besir/shared';
import { Empty, Icon, toast } from '@the-besir/ui';
import { api, useMe } from '@the-besir/web/client';
import { BoardCalendar, BoardLegend, BoardList } from '@/components/board-calendar';
import { ChecklistBundle } from '@/components/board-checklist';
import { ColorSettings, CopyDialog, TradeManager, ViewSettings } from '@/components/board-dialogs';
import {
  Check,
  Seg2,
  dayDiff, addDay,
  addMonth,
  md,
  mdw,
  monthEnd,
  monthStart,
  savePrefs,
  useBoardMeta,
  useNarrow,
  useOutside,
  weekOf,
  type BoardMeta,
  type BoardOverview,
  type BProject,
  type BTask,
} from '@/components/board-lib';
import { BoardTimeline } from '@/components/board-timeline';
import { MessageModal } from '@/components/message';
import { TaskSide } from '@/components/task-side';

const TABS = [
  ['calendar', '진행 일정'],
  ['combined', '통합'],
  ['list', '목록'],
  ['timeline', '타임라인'],
] as const;
type TabKey = (typeof TABS)[number][0];
const isTab = (v: string | null): v is TabKey => TABS.some(([k]) => k === v);
/** 칩 순서: 진행중이 맨 앞 */
const STATE_ORDER: ProjectStateKey[] = ['IN_PROGRESS', 'PLANNED', 'QUOTING', 'COMPLETED', 'HALTED', 'ON_HOLD'];
const NO_FILTER: BoardFilter = { managers: [], trades: [], vendors: [] };

/**
 * 현장 일정: 여러 현장의 공정 일정을 한 달력에 모아 본다. 막대를 누르면 옆 패널에서 보고 고친다.
 * 새 일정은 그 현장의 일정 탭에서 만든다. 탭 넷: 진행 일정 · 통합(수금 · 팀 일정 같이) · 목록 · 타임라인.
 */
export default function SchedPage() {
  const meta = useBoardMeta();
  if (!meta) return <Empty>불러오는 중…</Empty>;
  return <Board meta={meta} />;
}

function Board({ meta }: { meta: BoardMeta }) {
  const pf = meta.prefs;
  const today = meta.today;
  const narrow = useNarrow();
  const { me } = useMe();
  const moveEnabled=me?.access.proj==='WRITE' && me?.access.sched==='WRITE';
  const canWrite = me?.access.sched === 'WRITE';
  const [tab, setTabState] = useState<TabKey>('calendar');
  const [anchor, setAnchor] = useState(today);
  const [data, setData] = useState<BoardOverview | null>(null);
  const [filter, setFilter] = useState<BoardFilter>(pf.filter ?? NO_FILTER);
  const [keep, setKeep] = useState(!!pf.filter);
  const [pop, setPop] = useState(false);
  const [open, setOpen] = useState<{ t: BTask; p: BProject } | null>(null);
  const [dlg, setDlg] = useState<null | 'view' | 'colors' | 'trades' | 'copy'>(null);
  const popRef = useOutside(pop, () => setPop(false));

  // 주소의 ?tab= 을 따른다. 모르는 값이면 마지막에 본 탭. ?vendor= 는 그 협력팀 일정만 거른다
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const t = q.get('tab');
    setTabState(isTab(t) ? t : t && isTab(pf.tab) ? pf.tab : 'calendar');
    const v = q.get('vendor');
    if (v) setFilter({ ...NO_FILTER, vendors: [v] });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const setTab = (t: TabKey) => {
    setTabState(t);
    savePrefs({ tab: t });
    const q = new URLSearchParams(window.location.search);
    if (t === 'calendar') q.delete('tab');
    else q.set('tab', t);
    const s = q.toString();
    window.history.replaceState(null, '', `${window.location.pathname}${s ? `?${s}` : ''}`);
  };

  const isCal = tab === 'calendar' || tab === 'combined';
  const wk = narrow ? 4 : 5;
  const range = useMemo(() => {
    if (tab === 'timeline') return { from: addDay(today, -550), to: addDay(today, 550), weeks: [] as string[], label: '', month: undefined as string | undefined };
    if (tab === 'list') {
      const from = pf.listSpan === 'week' ? weekOf(anchor, pf.weekStart) : anchor;
      const to = addDay(from, pf.listSpan === 'week' ? 6 : 13);
      return { from, to, weeks: [], label: `${mdw(from)} ~ ${mdw(to)}`, month: undefined };
    }
    if (pf.span === 'month') {
      const m = monthStart(anchor);
      const ws = weekOf(m, pf.weekStart);
      const last = weekOf(monthEnd(m), pf.weekStart);
      const weeks: string[] = [];
      for (let d = ws; d <= last; d = addDay(d, 7)) weeks.push(d);
      return { from: ws, to: addDay(last, 6), weeks, label: `${m.slice(0, 4)}. ${Number(m.slice(5, 7))}`, month: m.slice(0, 7) };
    }
    const ws = weekOf(anchor, pf.weekStart);
    const weeks = Array.from({ length: wk }, (_, i) => addDay(ws, i * 7));
    const to = addDay(ws, wk * 7 - 1);
    return { from: ws, to, weeks, label: `${mdw(ws)} ~ ${mdw(to)}`, month: undefined };
  }, [tab, anchor, pf.span, pf.listSpan, pf.weekStart, wk, today]);

  const states = pf.states.join(',');
  const load = useCallback(() => {
    api<BoardOverview>(`board/overview?from=${range.from}&to=${range.to}&states=${states}`)
      .then(setData)
      .catch((e: Error) => toast(e.message));
  }, [range.from, range.to, states]);
  useEffect(load, [load]);
  useEffect(() => {
    window.addEventListener('board:reload', load);
    return () => window.removeEventListener('board:reload', load);
  }, [load]);

  const step = (dir: 1 | -1) => {
    if (tab === 'list') setAnchor(addDay(range.from, dir * (pf.listSpan === 'week' ? 7 : 14)));
    else if (pf.span === 'month') setAnchor(addMonth(anchor, dir));
    else setAnchor(addDay(range.from, dir * wk * 7));
  };
  const stepLabel = tab === 'list' ? (pf.listSpan === 'week' ? '1주' : '2주') : pf.span === 'month' ? '달' : `${wk}주`;

  const toggleState = (k: ProjectStateKey) => {
    const next = pf.states.includes(k) ? pf.states.filter((x) => x !== k) : [...pf.states, k];
    if (!next.length) return toast('현장 상태를 하나는 골라 주세요.');
    savePrefs({ states: next });
  };
  const applyFilter = (f: BoardFilter, k = keep) => {
    setFilter(f);
    if (k) savePrefs({ filter: f });
  };
  const flip = (key: keyof BoardFilter, id: string) => applyFilter({ ...filter, [key]: filter[key].includes(id) ? filter[key].filter((x) => x !== id) : [...filter[key], id] });
  const nFilter = filter.managers.length + filter.trades.length + filter.vendors.length;

  /** 거른 결과 */
  const view = useMemo(() => {
    if (!data) return null;
    const projects = data.projects.filter((p) => !filter.managers.length || p.managerIds.some((m) => filter.managers.includes(m)) || (filter.managers.includes('none') && !p.managerIds.length));
    const ok = new Set(projects.map((p) => p.id));
    const tasks = data.tasks.filter(
      (t) =>
        ok.has(t.projectId) &&
        (!filter.trades.length || filter.trades.includes(t.trade)) &&
        (!filter.vendors.length || t.vendorIds.some((v) => filter.vendors.includes(v)) || (filter.vendors.includes('none') && !t.vendorIds.length)),
    );
    return { projects, tasks, pays: data.pays.filter((x) => ok.has(x.projectId)), office: data.office };
  }, [data, filter]);

  /** 옆 패널에 연다. 지금 보이는 기간 밖의 공정이면 달력도 그 날로 옮긴다 */
  const show = (t: BTask, p: BProject) => {
    setOpen({ t, p });
    if (tab !== 'timeline' && (t.endDate < range.from || t.startDate > range.to)) setAnchor(t.startDate);
  };
  // 달력이 새로 오면 열어 둔 공정도 새 값으로
  const live = open && (data?.tasks.find((x) => x.id === open.t.id) ?? open.t);

  /** 필터 판의 숫자: 지금 받은 것 기준 */
  const facets = useMemo(() => {
    const ps = data?.projects ?? [];
    const ts = data?.tasks ?? [];
    return {
      managers: meta.users.map((u) => ({ u, n: ps.filter((p) => p.managerIds.includes(u.id)).length })).filter((x) => x.n > 0 || filter.managers.includes(x.u.id)),
      noManager: ps.filter((p) => !p.managerIds.length).length,
      trades: [...new Set(ts.map((t) => t.trade))],
      vendors: meta.vendors.map((v) => ({ v, n: ts.filter((t) => t.vendorIds.includes(v.id)).length })).filter((x) => x.n > 0 || filter.vendors.includes(x.v.id)),
      noVendor: ts.filter((t) => !t.vendorIds.length).length,
    };
  }, [data, meta.users, meta.vendors, filter]);

  const print = (form: 'calendar' | 'gantt') => {
    const m = (pf.span === 'month' && isCal ? monthStart(anchor) : today).slice(0, 7);
    const q = new URLSearchParams({ form, from: m, to: m, states });
    if (tab === 'combined') q.set('combined', '1');
    // 지금 거른 그대로 인쇄한다
    for (const k of ['managers', 'trades', 'vendors'] as const) if (filter[k].length) q.set(k, filter[k].join(','));
    window.open(`/print/board?${q}`, '_blank');
  };

  return (
    <div className="lk-bt">
      <div className="tabs" role="tablist">
        {TABS.map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={`tab ${tab === k ? 'on' : ''}`} onClick={() => setTab(k)}>
            {l}
          </button>
        ))}
      </div>

      <div className="lk-bt-top">
        <div className="lk-bt-states" role="group" aria-label="표시할 현장">
          <span className="xs mut">표시할 현장</span>
          {STATE_ORDER.map((k) => (
            <button key={k} className={`chip ${pf.states.includes(k) ? 'on' : ''}`} aria-pressed={pf.states.includes(k)} onClick={() => toggleState(k)}>
              {PROJECT_STATES[k].label}
            </button>
          ))}
        </div>
        <div className="lk-bt-pop" ref={popRef}>
          <button className={`btn sm ${nFilter ? 'on' : ''}`} onClick={() => setPop(!pop)} aria-expanded={pop} aria-haspopup="dialog">
            <Icon name="filter" size={16} />
            필터{nFilter ? ` ${nFilter}` : ''}
            <Icon name="chevD" size={14} />
          </button>
          {pop && (
            <div className="lk-bt-filter" role="dialog" aria-label="담당자 · 공정 · 협력팀으로 보기">
              <div className="row">
                <b className="grow">담당자 · 공정 · 협력팀으로 보기</b>
                <button className="btn xs" onClick={() => applyFilter(NO_FILTER)} disabled={!nFilter}>
                  초기화
                </button>
              </div>
              <Check
                on={keep}
                onChange={(v) => {
                  setKeep(v);
                  savePrefs({ filter: v ? filter : null });
                }}
                sub="끄면 이번에만 적용돼요."
              >
                다음에 볼 때도 이 필터로 보기
              </Check>
              <h4>담당자</h4>
              <div className="opts">
                {facets.managers.map(({ u, n }) => (
                  <label key={u.id}>
                    <input type="checkbox" checked={filter.managers.includes(u.id)} onChange={() => flip('managers', u.id)} />
                    {u.id === meta.me ? `내 현장 ${n}곳` : `${u.name} ${n}곳`}
                  </label>
                ))}
                <label>
                  <input type="checkbox" checked={filter.managers.includes('none')} onChange={() => flip('managers', 'none')} />
                  담당 미지정 {facets.noManager}곳
                </label>
              </div>
              <h4>
                공정 <small>지금 보이는 기간의 일정에 붙은 공정</small>
              </h4>
              <div className="chips">
                {facets.trades.length === 0 && <span className="xs mut">이 기간에는 일정이 없어요.</span>}
                {facets.trades.map((t) => (
                  <button key={t} className={`chip ${filter.trades.includes(t) ? 'on' : ''}`} aria-pressed={filter.trades.includes(t)} onClick={() => flip('trades', t)}>
                    {t}
                  </button>
                ))}
              </div>
              <h4>
                협력팀 <small>지금 보이는 기간의 일정에 태그된 팀</small>
              </h4>
              <div className="opts">
                {facets.vendors.map(({ v, n }) => (
                  <label key={v.id}>
                    <input type="checkbox" checked={filter.vendors.includes(v.id)} onChange={() => flip('vendors', v.id)} />
                    {v.name} {n}건
                  </label>
                ))}
                <label>
                  <input type="checkbox" checked={filter.vendors.includes('none')} onChange={() => flip('vendors', 'none')} />
                  태그 없는 일정 {facets.noVendor}건
                </label>
              </div>
            </div>
          )}
        </div>
      </div>

      {tab !== 'timeline' && (
        <div className="lk-bt-bar">
          {isCal ? (
            <Seg2
              label="달력 기간"
              value={pf.span}
              onChange={(v) => {
                savePrefs({ span: v });
                setAnchor(today);
              }}
              options={[
                ['today', narrow ? '오늘' : `오늘부터 ${wk}주`],
                ['month', narrow ? '월' : '한 달'],
              ]}
            />
          ) : (
            <Seg2
              label="목록 기간"
              value={pf.listSpan}
              onChange={(v) => {
                savePrefs({ listSpan: v });
                setAnchor(today);
              }}
              options={[
                ['today', narrow ? '오늘' : '오늘부터 2주'],
                ['week', narrow ? '주' : '한 주'],
              ]}
            />
          )}
          <button className="btn sm" onClick={() => setDlg('view')} aria-label="보기 설정" title="보기 설정">
            <Icon name="settings" size={16} />
            <span className="lbl">보기 설정</span>
          </button>
          <div className="lk-bt-nav">
            <button className="btn sm" onClick={() => step(-1)} aria-label={`이전 ${stepLabel}`} title={`이전 ${stepLabel}`}>
              <Icon name="chevL" size={16} />
            </button>
            <b>{narrow && !range.month ? `${md(range.from)} ~ ${md(range.to)}` : range.label}</b>
            <button className="btn sm" onClick={() => step(1)} aria-label={`다음 ${stepLabel}`} title={`다음 ${stepLabel}`}>
              <Icon name="chevR" size={16} />
            </button>
            <button className="btn sm" onClick={() => setAnchor(today)}>
              오늘
            </button>
          </div>
          {isCal && (
            <div className="lk-bt-act">
              <button className="btn sm" onClick={() => setDlg('copy')}>
                <Icon name="copy" size={16} />
                일정 복사
              </button>
              <button className="btn sm lk-bt-print" onClick={() => print('calendar')}>
                <Icon name="printer" size={16} />
                PDF 인쇄
              </button>
            </div>
          )}
        </div>
      )}

      {!view ? (
        <Empty>불러오는 중…</Empty>
      ) : tab === 'timeline' ? (
        <BoardTimeline meta={meta} projects={view.projects} tasks={view.tasks} onPrint={() => print('gantt')} onOpen={show} openId={open?.t.id} />
      ) : tab === 'list' ? (
        <BoardList meta={meta} projects={view.projects} tasks={view.tasks} pays={view.pays} office={view.office} from={range.from} to={range.to} onOpen={show} openId={open?.t.id} />
      ) : (
        <>
          <div
            onDragStart={(e) => {
              const bar = (e.target as HTMLElement).closest<HTMLElement>('[data-task]');
              if (moveEnabled && bar?.draggable) e.dataTransfer.setData('application/x-lk-task', JSON.stringify([bar.dataset.members, bar.dataset.origin]));
            }}
            onDragOver={(e) => {
              if (moveEnabled && e.dataTransfer.types.includes('application/x-lk-task')) e.preventDefault();
            }}
            onDrop={async (e) => {
              if (!moveEnabled) return;
              const dest = (e.target as HTMLElement).closest<HTMLElement>('[data-date]')?.dataset.date;
              const raw = e.dataTransfer.getData('application/x-lk-task');
              if (!raw || !dest) return;
              e.preventDefault();
              try {
                const [keys, origin] = JSON.parse(raw);
                const ids = new Set<string>(keys.split(','));
                const tasks = view.tasks.filter((t) => ids.has(t.id));
                const first = tasks[0];
                if (!first || origin === dest || tasks.length !== ids.size || tasks.some((t) => t.projectId !== first.projectId)) return;
                if (tasks.length > 120) return toast('묶음 표시를 해제한 뒤 나누어 이동해 주세요.');
                const delta = dayDiff(origin, dest);
                const items = tasks.map((t) => ({ id: t.id, startDate: addDay(t.startDate, delta), endDate: addDay(t.endDate, delta) }));
                const from = items.map((t) => t.startDate).sort()[0],
                  to = items
                    .map((t) => t.endDate)
                    .sort()
                    .pop();
                if (!confirm(first.name + ' 일정 ' + tasks.length + '건을 ' + from + ' ~ ' + to + '로 이동할까요?')) return;
                const path = 'board/projects/' + first.projectId + '/tasks';
                await api(path, { method: 'PATCH', body: { items } });
                load();
                toast('일정을 이동했어요.');
              } catch (err) {
                load();
                toast((err as Error).message);
              }
            }}
          >
            <BoardCalendar
              moveEnabled={moveEnabled}
              onOpen={show}
              openId={open?.t.id}
              meta={meta}
              projects={view.projects}
              tasks={view.tasks}
              pays={view.pays}
              office={tab === 'combined' ? view.office : []}
              weeks={range.weeks}
              month={range.month}
              combined={tab === 'combined'}
            />
          </div>
          <BoardLegend meta={meta} projects={view.projects} combined={tab === 'combined'} />
          {view.projects.length === 0 && <p className="sm mut">고른 상태의 현장이 없어요. 위에서 표시할 현장을 더 골라 보세요.</p>}
        </>
      )}

      {tab === 'calendar' && (
        <>
          <ChecklistBundle />
          {canWrite && <VendorShare />}
        </>
      )}
      <p className="xs mut lk-bt-foot">막대를 누르면 옆에서 바로 보고 고쳐요. 새 일정은 그 현장의 일정 탭에서 만들어요.</p>

      {open && live && <TaskSide meta={meta} task={live} project={open.p} canWrite={moveEnabled} onOpen={show} onClose={() => setOpen(null)} onChanged={load} />}

      {dlg === 'view' && <ViewSettings meta={meta} mode={tab === 'list' ? 'list' : 'calendar'} onClose={() => setDlg(null)} onColors={() => setDlg('colors')} />}
      {dlg === 'colors' && <ColorSettings meta={meta} onClose={() => setDlg(null)} onTrades={() => setDlg('trades')} />}
      {dlg === 'trades' && <TradeManager meta={meta} onClose={() => setDlg('colors')} />}
      {dlg === 'copy' && <CopyDialog meta={meta} onClose={() => setDlg(null)} />}
    </div>
  );
}

interface UpcomingVendor {
  vendorId: string;
  name: string;
  trade: string;
  hasPhone: boolean;
  tasks: number;
  first: string;
  lastSentAt: string | null;
}

/** 앞으로 2주 안에 공정이 있는 협력업체(일정에 태그된 협력업체)에 일정 문자. 확인하고 바로 보낸다 */
function VendorShare() {
  const [d, setD] = useState<{ ready: boolean; vendors: UpcomingVendor[]; off?: boolean } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const load = useCallback(() => {
    api<{ ready: boolean; vendors: UpcomingVendor[] }>('messages/vendors')
      .then(setD)
      // 서버에 아직 없어도 자리는 남긴다
      .catch(() => setD({ ready: false, vendors: [], off: true }));
  }, []);
  useEffect(load, [load]);
  if (!d) return null;
  return (
    <section className="lk-pan lk-bt-share" id="vendor-share">
      <h3>업체에 2주 공정 보내기</h3>
      <p className="sm mut">{d.ready ? '확인하고 바로 문자로 보내요.' : '문자 연결 전이라 글을 복사해서 직접 보내요.'}</p>
      {d.off ? (
        <p className="sm mut">아직 연결 전이에요. 연결되면 여기서 업체별로 바로 보낼 수 있어요.</p>
      ) : d.vendors.length === 0 ? (
        <p className="sm mut">앞으로 2주 안에 공정이 있는 협력업체가 없어요. 일정에 협력업체를 태그하면 여기에 나와요.</p>
      ) : (
        d.vendors.map((v) => (
          <div key={v.vendorId} className="it">
            <div className="grow">
              <b>{v.name}</b>
              {!v.hasPhone && <span className="tag red">번호 없음</span>}
              <div className="sm mut">
                {v.trade} · 공정 {v.tasks}건 · 첫 공정 {md(v.first.slice(0, 10))}
                {v.lastSentAt ? ` · 마지막 안내 ${md(v.lastSentAt.slice(0, 10))}` : ''}
              </div>
            </div>
            <button className="btn sm" onClick={() => setOpen(v.vendorId)}>
              문자
            </button>
          </div>
        ))
      )}
      {open && (
        <MessageModal
          kind="vendor.schedule"
          refId={open}
          onClose={() => {
            setOpen(null);
            load();
          }}
        />
      )}
    </section>
  );
}
