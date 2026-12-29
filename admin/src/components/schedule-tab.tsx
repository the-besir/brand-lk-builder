'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { TRADES } from '@the-besir/shared';
import { Empty, toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { TradeOptions } from '@/components/company-trades';
import { ReviewCard } from './vendor-review';
import { addDay, dateInput, dayDiff, md, today, useVendorOptions, type Task } from './interior';
import { taskState } from './project-overview';
import { DateInput } from '@/components/date-field';
import { MessageButton } from './message';

/** 공종별 막대 색 (14개를 4가지 톤으로 돌려 쓴다) */
const TONES = ['var(--acc2)', 'var(--blu)', 'var(--yel)', 'var(--grn)'];
export const tradeColor = (trade: string) => TONES[Math.max(0, (TRADES as readonly string[]).indexOf(trade)) % TONES.length];

/**
 * 현장 상세 '공정표' 탭: 공정 목록 + 간트 막대.
 * 자동 생성은 계약한 견적의 공종(없으면 14개 전부)을 기본 일수로 이어 붙인다. 날짜를 고칠 때 '뒤 공정도 밀기'를 켜면 뒤 공정이 같이 움직인다.
 * 공정이 바뀌면 중도금 예정일(6번째 공정 시작)이 서버에서 다시 맞춰진다.
 */
export function ScheduleTab({
  projectId,
  startDate,
  endDate,
  canWrite,
  onChanged,
}: {
  projectId: string;
  startDate: string | null;
  /** 현장 공사 종료일. 공정표가 이보다 늦게 끝나면 맞추자고 알린다(잔금 기한이 종료일 기준이라) */
  endDate?: string | null;
  canWrite: boolean;
  onChanged: () => void;
}) {
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [shift, setShift] = useState(true);
  const [adding, setAdding] = useState(false);
  const [autoStart, setAutoStart] = useState(dateInput(startDate) || today());
  const vendors = useVendorOptions();

  const reload = useCallback(() => {
    api<Task[]>(`projects/${projectId}/tasks`)
      .then(setTasks)
      .catch((e: Error) => toast(e.message));
  }, [projectId]);
  useEffect(reload, [reload]);

  const run = async (path: string, body?: Record<string, unknown>, method = 'POST', msg = '저장했어요.') => {
    try {
      setTasks(await api<Task[]>(`projects/${projectId}/${path}`, { method, body }));
      toast(msg);
      onChanged();
      return true;
    } catch (e) {
      toast((e as Error).message);
      return false;
    }
  };

  const range = useMemo(() => {
    if (!tasks?.length) return null;
    const from = tasks.reduce((a, t) => (t.startDate < a ? t.startDate : a), tasks[0]!.startDate).slice(0, 10);
    const to = tasks.reduce((a, t) => (t.endDate > a ? t.endDate : a), tasks[0]!.endDate).slice(0, 10);
    return { from, to, days: dayDiff(from, to) + 1 };
  }, [tasks]);

  if (!tasks) return <Empty>불러오는 중…</Empty>;

  const auto = (replace: boolean) => {
    if (replace && !confirm('지금 공정표를 지우고 다시 만들까요? 고친 날짜 · 완료 표시가 사라져요.')) return;
    return run('tasks/auto', { start: autoStart, replace }, 'POST', '공정표를 만들었어요.');
  };

  const done = tasks.filter((t) => t.done).length;
  const now = today();

  const end = dateInput(endDate);
  const over = range && end && range.to > end ? range.to : null;
  const setEnd = async (v: string) => {
    try {
      await api(`projects/${projectId}`, { method: 'PATCH', body: { endDate: v } });
      toast(`공사 종료일을 ${md(v)}로 바꿨어요. 잔금 기한도 다시 맞췄어요.`);
      onChanged();
    } catch (e) {
      toast((e as Error).message);
    }
  };

  return (
    <div className="col" style={{ gap: 12 }}>
      {over && (
        <div className="note row wrap" style={{ gap: 8 }}>
          <span className="sm">
            공정표가 공사 종료일({md(end)})보다 늦은 <b>{md(over)}</b>에 끝나요. 잔금 기한은 종료일 기준이라 중도금보다 앞설 수 있어요.
          </span>
          <span className="grow" />
          {canWrite && (
            <button className="btn sm acc" onClick={() => setEnd(over)}>
              종료일을 {md(over)}로
            </button>
          )}
        </div>
      )}
      <datalist id="sched-vendors">
        {vendors.map((v) => (
          <option key={v.id} value={v.name}>
            {v.trade}
          </option>
        ))}
      </datalist>
      {tasks.length === 0 ? (
        <div className="card col" style={{ gap: 10 }}>
          <Empty>
            공정표가 없어요.
            {canWrite ? ' 착공일을 고르고 자동 생성하면 계약 견적의 공종을 순서대로 이어 붙여요(일요일 제외).' : ''}
          </Empty>
          {canWrite && (
            <div className="row" style={{ justifyContent: 'center', gap: 8 }}>
              <DateInput value={autoStart} onChange={(e) => setAutoStart(e.target.value)} style={{ width: 'auto' }} />
              <button className="btn acc" onClick={() => auto(false)}>
                공정표 자동 생성
              </button>
              <button className="btn" onClick={() => setAdding(true)}>
                직접 넣기
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="card col" style={{ gap: 10 }}>
          <div className="row wrap" style={{ gap: 8 }}>
            <span className="b">공정 {tasks.length}개</span>
            <span className="sm mut">
              완료 {done} · {range && `${md(range.from)} ~ ${md(range.to)} (${range.days}일)`}
            </span>
            <span className="grow" />
            {canWrite && (
              <>
                <label className="row sm" style={{ gap: 4, width: 'auto', margin: 0 }}>
                  <input type="checkbox" checked={shift} onChange={(e) => setShift(e.target.checked)} style={{ width: 'auto' }} />
                  날짜를 바꾸면 뒤 공정도 밀기
                </label>
                <button className="btn sm" onClick={() => setAdding((x) => !x)}>
                  {adding ? '닫기' : '+ 공정'}
                </button>
                <button className="btn sm ghost" onClick={() => auto(true)}>
                  다시 만들기
                </button>
              </>
            )}
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ minWidth: 900 }}>
              <thead>
                <tr>
                  <th style={{ width: 30 }}>완료</th>
                  <th style={{ width: 170 }}>공정</th>
                  <th style={{ width: 128 }}>시작</th>
                  <th style={{ width: 128 }}>끝</th>
                  <th style={{ width: 110 }}>업체</th>
                  <th>
                    {range && (
                      <div className="row xs mut">
                        <span>{md(range.from)}</span>
                        <span className="grow" />
                        <span>{md(range.to)}</span>
                      </div>
                    )}
                  </th>
                  {canWrite && <th style={{ width: 28 }} />}
                </tr>
              </thead>
              <tbody>
                {tasks.map((t) => {
                  const s = t.startDate.slice(0, 10);
                  const e = t.endDate.slice(0, 10);
                  const left = range ? (dayDiff(range.from, s) / range.days) * 100 : 0;
                  const width = range ? ((dayDiff(s, e) + 1) / range.days) * 100 : 0;
                  const late = !t.done && e < now;
                  const nowPct = range && now >= range.from && now <= range.to ? (dayDiff(range.from, now) / range.days) * 100 : null;
                  return (
                    <tr key={t.id} style={{ opacity: t.done ? 0.55 : 1 }}>
                      <td>
                        <input
                          type="checkbox"
                          checked={t.done}
                          disabled={!canWrite}
                          onChange={(ev) => run(`tasks/${t.id}`, { done: ev.target.checked }, 'PATCH', ev.target.checked ? '완료로 표시했어요.' : '완료를 풀었어요.')}
                        />
                      </td>
                      <td>
                        <div className="b sm">{t.name}</div>
                        {t.name !== t.trade && <div className="xs mut">{t.trade}</div>}
                      </td>
                      <td>
                        <DateInput
                          value={s}
                          disabled={!canWrite}
                          onChange={(ev) => {
                            const ns = ev.target.value;
                            if (!ns) return;
                            // 시작을 옮기면 기간을 그대로 두고 끝도 같이 옮긴다
                            const ne = addDay(ns, dayDiff(s, e));
                            run(`tasks/${t.id}`, { startDate: ns, endDate: ne, shiftFollowing: shift }, 'PATCH', '날짜를 옮겼어요.');
                          }}
                        />
                      </td>
                      <td>
                        <DateInput
                          value={e}
                          min={s}
                          disabled={!canWrite}
                          style={late ? { color: 'var(--red)' } : undefined}
                          onChange={(ev) => ev.target.value && run(`tasks/${t.id}`, { endDate: ev.target.value, shiftFollowing: shift }, 'PATCH', '기간을 바꿨어요.')}
                        />
                      </td>
                      <td>
                        <VendorInput
                          value={t.vendor ?? ''}
                          disabled={!canWrite}
                          onSave={(v) => run(`tasks/${t.id}`, { vendor: v || null }, 'PATCH', '업체를 넣었어요.')}
                        />
                      </td>
                      <td style={{ position: 'relative', minWidth: 260 }}>
                        <div style={{ position: 'relative', height: 18, background: 'var(--bg3)', borderRadius: 4 }}>
                          {nowPct !== null && (
                            <div style={{ position: 'absolute', left: `${nowPct}%`, top: -3, bottom: -3, width: 2, background: 'var(--red)', opacity: 0.6 }} />
                          )}
                          <div
                            title={`${t.name} ${md(s)} ~ ${md(e)}`}
                            style={{
                              position: 'absolute',
                              left: `${left}%`,
                              width: `${Math.max(width, 1.5)}%`,
                              top: 2,
                              bottom: 2,
                              borderRadius: 3,
                              background: { done: 'var(--brand-300)', late: 'var(--red)', now: 'var(--acc)', plan: 'var(--cool-300)' }[taskState(t)],
                            }}
                          />
                        </div>
                      </td>
                      {canWrite && (
                        <td style={{ whiteSpace: 'nowrap' }}>
                          {taskState(t) === 'plan' && <MessageButton kind="cust.task" refId={t.id} label="시작 안내" />}
                          <button
                            className="btn sm ghost"
                            title="공정 지우기"
                            onClick={() => confirm(`${t.name} 공정을 지울까요?`) && run(`tasks/${t.id}`, undefined, 'DELETE', '공정을 지웠어요.')}
                          >
                            ×
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="xs mut">빨간 막대 · 빨간 날짜는 끝날 날이 지났는데 완료 표시가 없는 공정이에요. 세로 빨간 선은 오늘.</div>
        </div>
      )}
      {tasks.length > 0 && <ReviewCard projectId={projectId} ver={tasks} />}
      {adding && canWrite && (
        <TaskForm
          defaultStart={tasks.length ? addDay(tasks[tasks.length - 1]!.endDate, 1) : autoStart}
          onCancel={() => setAdding(false)}
          onSubmit={async (body) => {
            if (await run('tasks', body, 'POST', '공정을 더했어요.')) setAdding(false);
          }}
        />
      )}
    </div>
  );
}

/** 업체 이름: 칸을 벗어나면 저장 */
function VendorInput({ value, disabled, onSave }: { value: string; disabled: boolean; onSave: (v: string) => void }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return (
    <input
      value={v}
      disabled={disabled}
      placeholder="–"
      list="sched-vendors"
      onChange={(e) => setV(e.target.value)}
      onBlur={() => v.trim() !== value && onSave(v.trim())}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />
  );
}

function TaskForm({
  defaultStart,
  onSubmit,
  onCancel,
}: {
  defaultStart: string;
  onSubmit: (b: Record<string, unknown>) => void;
  onCancel: () => void;
}) {
  const [f, setF] = useState({ trade: TRADES[0] as string, name: '', startDate: defaultStart.slice(0, 10), endDate: defaultStart.slice(0, 10), vendor: '' });
  return (
    <div className="note col" style={{ gap: 8 }}>
      <div className="row wrap" style={{ gap: 8, alignItems: 'flex-end' }}>
        <div style={{ width: 130 }}>
          <label>공종</label>
          <select value={f.trade} onChange={(e) => setF({ ...f, trade: e.target.value })}>
            <TradeOptions />
          </select>
        </div>
        <div className="grow" style={{ minWidth: 140 }}>
          <label>공정 이름</label>
          <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder={f.trade} />
        </div>
        <div style={{ width: 140 }}>
          <label>시작</label>
          <DateInput value={f.startDate} onChange={(e) => setF({ ...f, startDate: e.target.value, endDate: e.target.value > f.endDate ? e.target.value : f.endDate })} />
        </div>
        <div style={{ width: 140 }}>
          <label>끝</label>
          <DateInput value={f.endDate} min={f.startDate} onChange={(e) => setF({ ...f, endDate: e.target.value })} />
        </div>
        <div style={{ width: 120 }}>
          <label>업체</label>
          <input value={f.vendor} list="sched-vendors" onChange={(e) => setF({ ...f, vendor: e.target.value })} />
        </div>
      </div>
      <div className="row">
        <span className="grow" />
        <button className="btn sm ghost" onClick={onCancel}>
          취소
        </button>
        <button
          className="btn sm acc"
          onClick={() =>
            f.startDate && f.endDate
              ? onSubmit({ trade: f.trade, name: f.name.trim() || f.trade, startDate: f.startDate, endDate: f.endDate, vendor: f.vendor || undefined })
              : toast('날짜를 골라 주세요.')
          }
        >
          공정 더하기
        </button>
      </div>
    </div>
  );
}
