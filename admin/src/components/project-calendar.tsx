'use client';
import { TaskAlarm } from './lk-task-alarm';
import { VendorReports } from './task-side';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api } from '@the-besir/web/client';
import { Icon, toast, Card } from '@the-besir/ui';
import { CalendarEdit } from './lk-calendar-edit';
import { BoardCalendar } from './board-calendar';
import {
  TagDialog,
  CopyDialog,
  ViewSettings,
  ColorSettings,
  TradeManager,
} from './board-dialogs';
import { DaySheet } from './project-day-sheet';
import { NoticeDialog } from './project-notice';
import {
  useBoardMeta,
  addDay,
  dayDiff,
  mdw,
  weekOf,
  projectSwatch,
  tradeSwatch,
  useNarrow,
  useOutside,
  type BOffice,
  type BTask,
  type BProject,
  type BoardOverview,
} from './board-lib';
import { ProjectChecklist } from './board-checklist';
export function ProjectCalendar({
  id,
  write,
  changed,
  start,
  end,
}: {
  id: string;
  write: boolean;
  changed: () => void;
  start: string | null;
  end: string | null;
}) {
  const meta = useBoardMeta();
  const [data, set] = useState<{ project: BProject; tasks: BTask[]; office?: BOffice[] }>();
  // 0 이면 공사 기간 전체. 앞뒤로 넘기면 한 주씩 창이 움직인다
  const [shift, go] = useState(0);
  const [target, aim] = useState('');
  const [view, look] = useState<'' | 'view' | 'colors' | 'trades' | 'notice'>('');
  const [printing, menu] = useState(false);
  const [sheet, openDay] = useState('');
  const [others, setOthers] = useState<BoardOverview>();
  const narrow = useNarrow();
  const pop = useOutside(printing, () => menu(false));
  const box = useRef<HTMLDivElement>(null);
  const [rev, bump] = useState(0);
  const [draft, edit] = useState<Partial<BTask>>();
  const [tags, tag] = useState<{ t: BTask; ids: string[] }>();
  const [copy, open] = useState(false);
  const [busy, lock] = useState(false);
  const [failed, fail] = useState(false);
  const base = 'board/projects/' + id;
  useEffect(() => {
    let live = true;
    fail(false);
    api<typeof data>(base)
      .then((r) => live && set(r))
      .catch((e) => {
        if (live) {
          fail(true);
          toast(e.message);
        }
      });
    return () => {
      live = false;
    };
  }, [base, rev]);
  const weekStart = meta?.prefs.weekStart ?? 0;
  const today = meta?.today ?? '';
  // 공사 기간과 잡힌 일정을 모두 담는 주들. 기간이 비어 있으면 오늘부터 다섯 주
  const weeks = useMemo(() => {
    const days = [
      start,
      end,
      ...(data?.tasks.flatMap((t) => [t.startDate, t.endDate]) ?? []),
    ]
      .filter((d): d is string => !!d)
      .map((d) => d.slice(0, 10))
      .sort();
    const from = days[0] ?? today;
    if (!from) return [];
    const last = days.length > 1 ? days[days.length - 1] : addDay(from, 34);
    const first = weekOf(from, weekStart);
    const n = Math.min(60, Math.floor(dayDiff(first, last) / 7) + 1);
    return Array.from({ length: n }, (_, i) => addDay(first, (i + shift) * 7));
  }, [data, start, end, today, weekStart, shift]);
  const from = weeks[0] ?? '';
  const to = from ? addDay(weeks[weeks.length - 1], 6) : '';
  const withOthers = !!meta?.prefs.others;
  const states = meta?.prefs.states.join(',') ?? '';
  useEffect(() => {
    if (!withOthers || !from) return setOthers(undefined);
    let live = true;
    api<BoardOverview>(`board/overview?from=${from}&to=${to}&states=${states}`)
      .then((r) => live && setOthers(r))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [withOthers, from, to, states, rev]);
  useEffect(() => {
    if (!target) return;
    box.current
      ?.querySelector('[data-date="' + target + '"]')
      ?.scrollIntoView({ block: 'center' });
    aim('');
  }, [target, weeks]);
  const ghosts = useMemo(
    () => new Set(others?.projects.map((p) => p.id).filter((x) => x !== id)),
    [others, id],
  );
  if (failed)
    return (
      <button className="btn" onClick={() => bump((v) => v + 1)}>
        다시 시도
      </button>
    );
  if (!data || !meta) return <Card>일정을 불러오는 중…</Card>;
  const { project, tasks } = data;
  const prefs = { ...meta.prefs, align: true };
  /** 그 날이 보이게 창을 옮기고 그 자리로 굴린다 */
  function jump(d: string) {
    if (d < from) go(shift - Math.ceil(dayDiff(d, from) / 7));
    else if (d > to) go(shift + Math.ceil(dayDiff(to, d) / 7));
    aim(d);
  }
  const short = (name: string) =>
    meta.trades.find((t) => t.name === name)?.short || name;
  const add = (date: string) => edit({ startDate: date, endDate: date });
  async function save(
    tid: string | undefined,
    body?: Record<string, unknown>,
    many?: string[],
  ) {
    if (busy) return;
    lock(true);
    try {
      await api(base + '/tasks' + (tid ? '/' + tid : ''), {
        method: !body ? 'DELETE' : tid || many ? 'PATCH' : 'POST',
        body: many
          ? { items: many.map((x) => ({ id: x, ...body })) }
          : !tid
            ? { items: [body] }
            : body,
      });
      if (!tid && body?.startDate && !sheet) jump(String(body.startDate));
      edit(undefined);
      tag(undefined);
      bump((v) => v + 1);
      changed();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      lock(false);
    }
  }
  const calendar = (c?: { slots: Record<string, ReactNode>; tagIds: string[] }) => (
    <BoardCalendar
      meta={{ ...meta, prefs }}
      projects={[project, ...(others?.projects.filter((p) => ghosts.has(p.id)) ?? [])]}
      tasks={[...tasks, ...(others?.tasks.filter((t) => ghosts.has(t.projectId)) ?? [])]}
      pays={[]}
      office={data.office ?? []}
      weeks={weeks}
      combined={false}
      onCell={write ? add : undefined}
      onTask={edit}
      ghosts={ghosts}
      swatchOf={(t, p) =>
        prefs.mono ? projectSwatch(p, meta.colors) : tradeSwatch(t.trade, meta)
      }
      nameOf={(t) => (narrow && t.name === t.trade ? short(t.name) : t.name)}
      cellClass={(d) =>
        start && (d < start.slice(0, 10) || (end && d > end.slice(0, 10)))
          ? 'out'
          : ''
      }
      inSlots={c?.slots}
      tagIds={c?.tagIds}
    />
  );
  const toolbar = (tools?: ReactNode) => (
    <div className="lk-pc-bar">
      <div className="mv">
        <button className="btn" aria-label="한 주 앞으로" onClick={() => go(shift - 1)}>
          <Icon name="chevL" size={16} />
        </button>
        <label className="btn" title="날짜로 이동">
          <Icon name="sched" size={16} />
          <span>
            {mdw(from).split(' ')[0]} ~ {mdw(to).split(' ')[0]}
          </span>
          <input
            type="date"
            data-guard-skip
            aria-label="날짜로 이동"
            onClick={(e) => e.currentTarget.showPicker?.()}
            onChange={(e) => e.target.value && jump(e.target.value)}
          />
        </label>
        <button className="btn" aria-label="한 주 뒤로" onClick={() => go(shift + 1)}>
          <Icon name="chevR" size={16} />
        </button>
        <button className="btn" onClick={() => jump(meta.today)}>
          오늘
        </button>
        {shift !== 0 && (
          <button className="btn ghost" onClick={() => go(0)}>
            전체 기간
          </button>
        )}
      </div>
      <span className="grow" />
      {tools}
      <button className="btn" onClick={() => look('view')} aria-label="보기 설정">
        <Icon name="settings" size={16} />
        <span className="lbl">보기 설정</span>
      </button>
      <div className="lk-state" ref={pop}>
        <button
          className="btn"
          aria-haspopup="menu"
          aria-expanded={printing}
          aria-label="인쇄"
          onClick={() => menu(!printing)}
        >
          <Icon name="printer" size={16} />
          <span className="lbl">인쇄</span>
        </button>
        {printing && (
          <div className="lk-menu" role="menu" onClick={() => menu(false)}>
            <a
              role="menuitem"
              href={`/print/schedule/${id}`}
              target="_blank"
              rel="noreferrer"
            >
              공정표 PDF
            </a>
            <button role="menuitem" onClick={() => look('notice')}>
              입주민 안내문
            </button>
          </div>
        )}
      </div>
      <button className="btn" onClick={() => open(true)} aria-label="일정 복사">
        <Icon name="copy" size={16} />
        <span className="lbl">일정 복사</span>
      </button>
      {write && (
        <button
          className="btn acc"
          onClick={() => {
            const d = meta.today >= from && meta.today <= to ? meta.today : from;
            if (narrow) openDay(d);
            else add(d);
          }}
        >
          <Icon name="plus" size={16} />
          일정
        </button>
      )}
    </div>
  );
  return (
    <div className="col lk-bt" style={{ gap: 16 }} ref={box}>
      {write ? (
        <CalendarEdit
          toolbar={toolbar}
          base={base}
          tasks={data.tasks}
          edit={edit}
          tag={(t, ids) => tag({ t, ids: ids ?? [t.id] })}
          onDay={narrow ? openDay : undefined}
          changed={() => {
            bump((v) => v + 1);
            changed();
          }}
        >
          {calendar}
        </CalendarEdit>
      ) : (
        <>
          {toolbar()}
          {calendar()}
        </>
      )}
      <Card>
        <h3>
          공정 목록 <span className="sm mut">{tasks.length}개</span>
        </h3>
        {!tasks.length && (
          <p className="sm mut">아직 잡힌 공정이 없어요. 달력에서 날짜를 눌러 적어 보세요.</p>
        )}
        {[...tasks]
          .sort((a, b) => a.startDate.localeCompare(b.startDate))
          .map((t) => (
            <div className="lk-line" key={t.id}>
              <input
                type="checkbox"
                aria-label={t.name + ' 완료'}
                disabled={!write || busy}
                checked={t.done}
                onChange={() => save(t.id, { done: !t.done })}
              />
              <button className="btn ghost" onClick={() => edit(t)}>
                {t.startDate.slice(5)} {t.startTime} · {t.name}
              </button>
              <span className="sm mut">
                {[
                  ...meta.users.filter((u) => t.userIds.includes(u.id)),
                  ...meta.vendors.filter((v) => t.vendorIds.includes(v.id)),
                ]
                  .map((u) => u.name)
                  .join(', ')}
              </span>
              {write && (
                <button
                  className="btn"
                  onClick={() => tag({ t, ids: [t.id] })}
                >
                  담당 · 협력팀
                </button>
              )}
            </div>
          ))}
      </Card>
      <ProjectChecklist projectId={id} />
      {copy && (
        <CopyDialog meta={meta} projectId={id} onClose={() => open(false)} />
      )}
      {tags && (
        <TagDialog
          meta={meta}
          task={tags.t}
          onClose={() => tag(undefined)}
          onSave={(vendorIds, userIds) =>
            save(undefined, { vendorIds, userIds }, tags.ids)
          }
        />
      )}
      {sheet && !tags && !draft && !view && (
        <DaySheet
          meta={meta}
          day={sheet}
          onDay={openDay}
          tasks={tasks}
          office={data.office ?? []}
          siteTrades={tasks.map((t) => t.trade)}
          busy={busy}
          onAdd={(item) =>
            save(undefined, { ...item, startDate: sheet, endDate: sheet })
          }
          onPatch={(tid, body) => save(tid, body)}
          onRemove={(tid) => save(tid)}
          onTag={(t) => tag({ t, ids: [t.id] })}
          onEdit={edit}
          onTrades={() => look('trades')}
          onClose={() => openDay('')}
        />
      )}
      {view === 'view' && (
        <ViewSettings
          meta={meta}
          mode="project"
          onClose={() => look('')}
          onColors={() => look('colors')}
          onTrades={() => look('trades')}
        />
      )}
      {view === 'colors' && (
        <ColorSettings
          meta={meta}
          onClose={() => look('')}
          onTrades={() => look('trades')}
        />
      )}
      {view === 'trades' && (
        <TradeManager meta={meta} onClose={() => look('')} />
      )}
      {view === 'notice' && (
        <NoticeDialog projectId={id} onClose={() => look('')} />
      )}
      {draft && (
        <div className="modal show">
          <form
            className="box col lk-new"
            role="dialog"
            onSubmit={(e) => {
              e.preventDefault();
              if (!write) return;
              const f = new FormData(e.currentTarget);
              if (String(f.get('startDate')) > String(f.get('endDate')))
                return toast('시작일과 종료일을 확인해 주세요.');
              void save(draft.id, {
                name: String(f.get('name')).trim(),
                trade: f.get('trade') || undefined,
                startDate: f.get('startDate'),
                endDate: f.get('endDate'),
                startTime: f.get('startTime') || null,
                memo: f.get('memo') || null,
                confirmed: f.get('state') === 'confirmed',
                tentative: f.get('state') === 'tentative',
                hideFromClient: f.has('hidden'),
              });
            }}
          >
            <h2>{draft.id ? '현장 일정' : '새 일정'}</h2>
            <fieldset
              disabled={!write}
              className="col"
              style={{ border: 0, padding: 0, gap: 12, minWidth: 0 }}
            >
              <label>
                일정 이름
                <input
                  name="name"
                  maxLength={60}
                  required
                  defaultValue={draft.name}
                />
              </label>
              <label>
                공정
                <input
                  list="trades"
                  name="trade"
                  maxLength={30}
                  defaultValue={draft.trade}
                />
              </label>
              <datalist id="trades">
                {meta.trades.map((t) => (
                  <option key={t.name}>{t.name}</option>
                ))}
              </datalist>
              <div className="lk-pair">
                <label>
                  시작일
                  <input
                    name="startDate"
                    type="date"
                    required
                    defaultValue={draft.startDate}
                  />
                </label>
                <label>
                  종료일
                  <input
                    name="endDate"
                    type="date"
                    required
                    defaultValue={draft.endDate}
                  />
                </label>
              </div>
              <div className="lk-pair">
                <label>
                  시작 시간
                  <input
                    name="startTime"
                    type="time"
                    defaultValue={draft.startTime || ''}
                  />
                </label>
                <label>
                  상태
                  <select
                    name="state"
                    defaultValue={
                      draft.confirmed
                        ? 'confirmed'
                        : draft.tentative
                          ? 'tentative'
                          : 'normal'
                    }
                  >
                    <option value="normal">일반</option>
                    <option value="confirmed">확정</option>
                    <option value="tentative">가예약</option>
                  </select>
                </label>
              </div>
              {draft.id && <TaskAlarm id={draft.id} />}
              <label>
                메모
                <textarea
                  name="memo"
                  defaultValue={draft.memo || ''}
                  maxLength={500}
                />
              </label>
              <label style={{ display: 'flex', alignItems: 'center' }}>
                <input
                  style={{ width: 18 }}
                  type="checkbox"
                  name="hidden"
                  defaultChecked={draft.hideFromClient}
                />
                고객에게 숨기기
              </label>
            </fieldset>
            {draft.id && <VendorReports taskId={draft.id} />}
            <div className="lk-bar">
              {write && draft.id && (
                <button
                  type="button"
                  disabled={busy}
                  className="btn lk-danger"
                  onClick={() => {
                    if (confirm('이 일정을 삭제할까요?')) void save(draft.id);
                  }}
                >
                  삭제
                </button>
              )}
              <span className="grow" />
              <button
                type="button"
                className="btn"
                onClick={() => edit(undefined)}
              >
                닫기
              </button>
              {write && (
                <button disabled={busy} className="btn acc">
                  저장
                </button>
              )}
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
