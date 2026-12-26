'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Icon, type IconName } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import type { InspData } from './inspect-tab';
import { dayDiff, md, tel, today, won, type Billing, type Expense, type Project, type SiteLog, type SitePhoto, type Task } from './interior';

/** 공정 상태. 색은 상태에만 쓴다: 끝남 · 늦음 · 하는 중 · 예정 */
export type TaskState = 'done' | 'late' | 'now' | 'plan';
export const TASK_STATE: Record<TaskState, string> = { done: '끝남', late: '늦음', now: '하는 중', plan: '예정' };
export function taskState(t: Pick<Task, 'startDate' | 'endDate' | 'done'>, now = today()): TaskState {
  if (t.done) return 'done';
  if (t.endDate.slice(0, 10) < now) return 'late';
  return t.startDate.slice(0, 10) <= now ? 'now' : 'plan';
}
const TONE: Record<TaskState, string> = { done: '', late: 'red', now: 'acc', plan: '' };

interface Data {
  tasks: Task[] | null;
  site: { logs: SiteLog[]; photos: SitePhoto[] } | null;
  bill: Billing | null;
  exp: Expense[] | null;
  insp: InspData | null;
}

/** 요약에 쓰는 자료를 읽기만 한다. 권한이 없거나 실패한 것은 그 칸만 비운다 */
export function useProjectData(id: string, ver: unknown): Data {
  const [d, setD] = useState<Data>({ tasks: null, site: null, bill: null, exp: null, insp: null });
  useEffect(() => {
    let live = true;
    const put = (k: keyof Data, path: string) =>
      api<never>(path)
        .then((v) => live && setD((x) => ({ ...x, [k]: v })))
        .catch(() => undefined);
    void put('tasks', `projects/${id}/tasks`);
    void put('site', `projects/${id}/site`);
    void put('bill', `projects/${id}/billing`);
    void put('exp', `expenses?projectId=${id}`);
    void put('insp', `projects/${id}/inspections`);
    return () => {
      live = false;
    };
  }, [id, ver]);
  return d;
}

/** 맨 위 현장 사진. 사진이 없으면 브랜드 녹색 바탕 */
export function ProjectHero({ p, photo, small }: { p: Project; photo: SitePhoto | null; small: boolean }) {
  const [bad, setBad] = useState(false);
  const url = !bad && photo?.url ? photo.url : null;
  return (
    <div className={`lk-hero ${small ? 'small' : ''} ${url ? '' : 'plain'}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {url && <img src={url} alt="" onError={() => setBad(true)} />}
      <div className="cap">
        <h1>{p.name}</h1>
        <p>
          {[
            p.lead && !p.name.includes(p.lead.name) ? `${p.lead.name} 님` : '',
            p.manager ? `${p.manager.name} 담당` : '',
            p.startDate ? `${md(p.startDate)} ~ ${md(p.endDate)}` : '',
            !small && p.contractAmount ? `계약 ${won(p.contractAmount)}` : '',
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      </div>
    </div>
  );
}

/** 개요: 진행 → 할 일 → 이번 공정 · 옆에 수금과 현장 정보 */
export function ProjectOverview({ p, d, onTab, onEdit }: { p: Project; d: Data; onTab: (k: string) => void; onEdit?: () => void }) {
  const now = today();
  const tasks = d.tasks ?? [];
  const st = tasks.map((t) => ({ t, s: taskState(t, now) }));
  const count = (s: TaskState) => st.filter((x) => x.s === s).length;
  const late = st.filter((x) => x.s === 'late').map((x) => x.t);
  const cur = st.find((x) => x.s === 'now')?.t;
  const closed = p.status === 'COMPLETED' || p.status === 'AFTER_SERVICE';
  const left = p.endDate ? dayDiff(now, p.endDate) : null;
  const title = closed ? '공사를 마쳤어요' : cur ? `${cur.name} 시공 ${dayDiff(cur.startDate, now) + 1}일째` : late[0] ? `${late[0].name} 마무리가 늦어요` : tasks.length ? '다음 공정을 기다려요' : '공정표를 먼저 만들어 주세요';

  const wait = (d.exp ?? []).filter((e) => e.status === 'ORDERED');
  const due = (d.insp?.tasks ?? []).filter((r) => r.due && r.template.length && r.inspection?.status !== 'DONE');
  const noLog = !closed && !!cur && !!d.site && !d.site.logs.some((l) => l.date.slice(0, 10) === now);
  const todo: { icon: IconName; t: string; s: string; b: string; tab: string; red?: boolean }[] = [];
  if (late[0]) todo.push({ icon: 'alert', red: true, t: `${late[0].name} 공정이 ${dayDiff(late[0].endDate, now)}일 늦었어요`, s: `${late[0].vendor ?? '업체 미정'} · ${md(late[0].endDate)}까지였어요${late.length > 1 ? ` · 외 ${late.length - 1}건` : ''}`, b: '공정표 보기', tab: 'sched' });
  if (wait.length) todo.push({ icon: 'exp', t: `받을 자재가 ${wait.length}건 있어요`, s: `${wait[0]!.item}${wait.length > 1 ? ` 외 ${wait.length - 1}건` : ''}`, b: '입고 확인', tab: 'exp' });
  if (noLog) todo.push({ icon: 'pen', t: '오늘 일지를 아직 안 썼어요', s: `${cur!.name} 공정이 진행 중이에요`, b: '일지 쓰기', tab: 'log' });
  if (due.length) todo.push({ icon: 'check', t: `품질 점검이 ${due.length}건 남았어요`, s: due.slice(0, 3).map((r) => r.task.name).join(' · '), b: '점검하기', tab: 'check' });

  const b = d.bill?.totals;
  const paid = b?.paid ?? p.paid;
  const total = b?.contract ?? p.contractAmount;
  const next = d.bill?.milestones.find((m) => m.state !== 'PAID');
  const near = st.filter((x) => x.s !== 'done').slice(0, 4);

  return (
    <div className="lk-ov">
      <section>
        <div className="hd">
          <h2>{title}</h2>
          {!closed && left != null && <span className="mut">{left >= 0 ? `준공까지 ${left}일` : `준공 예정일이 ${-left}일 지났어요`}</span>}
        </div>
        {tasks.length > 0 && (
          <>
            <div className="lk-prog" role="img" aria-label={`공정 ${tasks.length}개 중 ${count('done')}개 끝남, ${count('late')}개 늦음`}>
              {st.map(({ t, s }) => (
                <i key={t.id} className={s} style={{ flex: dayDiff(t.startDate, t.endDate) + 1 }} title={`${t.name} · ${TASK_STATE[s]}`} />
              ))}
            </div>
            <div className="lk-key">
              {(['done', 'late', 'now', 'plan'] as const).map((s) => (
                <span key={s}>
                  <i className={s} />
                  {TASK_STATE[s]} {count(s)}
                </span>
              ))}
            </div>
          </>
        )}
      </section>
      <div className="two">
        <div className="lk-pan">
          <h3>지금 할 일</h3>
          {todo.length === 0 ? (
            <p className="mut">지금 급한 일은 없어요.</p>
          ) : (
            todo.map((x, i) => (
              <div key={x.tab} className="it">
                <span className={x.red ? 'red' : 'mut'}>
                  <Icon name={x.icon} size={20} />
                </span>
                <div className="grow">
                  <b>{x.t}</b>
                  <div className="sm mut">{x.s}</div>
                </div>
                <button className={`btn sm ${i === 0 ? 'acc' : ''}`} onClick={() => onTab(x.tab)}>
                  {x.b}
                </button>
              </div>
            ))
          )}
          {near.length > 0 && (
            <>
              <h3 style={{ marginTop: 24 }}>이번 공정과 다음 공정</h3>
              {near.map(({ t, s }) => (
                <div key={t.id} className="it">
                  <span className="when mut">
                    {md(t.startDate)} ~ {md(t.endDate)}
                  </span>
                  <div className="grow">
                    <b>{t.name}</b> <span className="sm mut">{t.vendor ?? '업체 미정'}</span>
                  </div>
                  <span className={`tag ${TONE[s]}`}>{TASK_STATE[s]}</span>
                </div>
              ))}
            </>
          )}
        </div>
        <div className="col" style={{ gap: 16 }}>
          <div className="lk-pan">
            <h3>수금</h3>
            {total > 0 ? (
              <>
                <div className="big">
                  <b>{won(paid) || '0원'}</b> <span className="mut">/ {won(total)} 받음</span>
                </div>
                <div className="lk-meter">
                  <i style={{ width: `${Math.min(100, Math.round((paid / total) * 100))}%` }} />
                </div>
                <div className="row sm">
                  <span className="mut">{next ? '다음 받을 돈' : '남은 돈이 없어요'}</span>
                  <span className="grow" />
                  {next && (
                    <b>
                      {next.label} {won(next.amount - next.paid)}
                      {next.dueDate ? ` · ${md(next.dueDate)}` : ''}
                    </b>
                  )}
                </div>
              </>
            ) : (
              <p className="mut">계약 금액을 아직 안 적었어요.</p>
            )}
          </div>
          <div className="lk-pan">
            <div className="row" style={{ marginBottom: 12 }}>
              <h3 style={{ margin: 0 }}>현장 정보</h3>
              <span className="grow" />
              {onEdit && (
                <button className="btn sm quiet" onClick={onEdit}>
                  고치기
                </button>
              )}
            </div>
            <dl className="kv">
              <dt>고객</dt>
              <dd>
                {p.lead ? (
                  <Link href={`/lead?open=${p.lead.id}`} className="acc">
                    {p.lead.name} {p.lead.phone ? `· ${tel(p.lead.phone)}` : ''}
                  </Link>
                ) : (
                  '–'
                )}
              </dd>
              <dt>주소</dt>
              <dd>{p.address || '–'}</dd>
              <dt>평형</dt>
              <dd>{p.areaPyeong ? `${p.areaPyeong}평` : '–'}</dd>
              <dt>계약일</dt>
              <dd>{md(p.contractDate) || '–'}</dd>
              <dt>계약 견적</dt>
              <dd>
                {p.estimate ? (
                  <a href={`/print/estimate/${p.estimate.id}`} target="_blank" rel="noreferrer" className="acc">
                    {p.estimate.no} v{p.estimate.version}
                  </a>
                ) : (
                  '–'
                )}
              </dd>
              {p.memo && (
                <>
                  <dt>메모</dt>
                  <dd style={{ whiteSpace: 'pre-wrap' }}>{p.memo}</dd>
                </>
              )}
            </dl>
          </div>
        </div>
      </div>
    </div>
  );
}
