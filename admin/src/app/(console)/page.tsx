'use client';

import { HOME_CHANGED, QuickDialog, QuickMenu } from '@/components/lk-quick';
import { Work } from '@/components/lk-work';
import { HomeSummary } from '@/components/home-summary';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { AS_STATUS, LEAD_LOG_KIND, LEAD_STATUS, LEAD_STATUS_KEYS, MILESTONE_STATE, PROJECT_STATUS, type AsStatusKey, type LeadLogKindKey, type LeadStatusKey, type MilestoneStateKey, type ProjectStatusKey } from '@the-besir/shared';
import { Card, Empty, Icon, Kpi, toast } from '@the-besir/ui';
import { api, useMe } from '@the-besir/web/client';
import { AS_TONE, MILESTONE_TONE, PROJECT_TONE, elapsed, full, md, mdt, won } from '@/components/interior';

interface DTask {
  id: string;
  trade: string;
  name: string;
  startDate: string;
  endDate: string;
  vendor: string | null;
  projectId: string;
  projectName: string;
}
interface DProject {
  id: string;
  name: string;
  status: ProjectStatusKey;
  startDate: string | null;
  endDate: string | null;
  managerName: string | null;
  tasksTotal: number;
  tasksDone: number;
  now: string[];
  lastTaskEnd: string | null;
  finishWaiting: number;
  shareOn: boolean;
  contractAmount?: number;
  paid?: number | null;
}
interface Today {
  tasks: number;
  sites: number;
  region: string;
  /** 회사 지역 지금 날씨(기상청). 못 받으면 null */
  temp: number | null;
  sky: string | null;
}
interface Dash {
  today: string;
  weekEnd: string;
  projects: { list: DProject[]; week: DTask[]; late: DTask[] } | null;
  leads: {
    appointments: { id: string; kind: LeadLogKindKey; content: string; scheduledAt: string; lead: { id: string; name: string; siteName: string | null } }[];
    thisMonth: number;
    pipeline: Partial<Record<LeadStatusKey, number>>;
  } | null;
  money: {
    monthPaid: number;
    outstanding: number;
    overdue: number;
    dues: { id: string; label: string; dueDate: string; left: number; state: MilestoneStateKey; projectId: string; projectName: string }[];
  } | null;
  expenses: { id: string; item: string; trade: string; amount: number | null; needBy: string | null; project: { id: string; name: string }; vendor: { name: string } | null }[] | null;
  approvals: number | null;
  as: { id: string; no: string; title: string; trade: string | null; status: AsStatusKey; visitAt: string | null; source: string; createdAt: string; project: { id: string; name: string }; vendor: { name: string } | null }[] | null;
}

/**
 * 대시보드: 진행 현장 · 이번 주 공정 · 상담 약속 · 받을 돈 · 처리할 발주 요청을 한 화면에.
 * 묶음마다 그 메뉴 권한이 있을 때만 서버가 채워 준다(없으면 그 칸이 안 보인다).
 */
export default function DashboardPage() {
  const { me } = useMe();
  const [d, setD] = useState<Dash | null>(null);
  const [now, setNow] = useState<Today | null>(null);
  const [receive, setReceive] = useState(false);
  useEffect(() => {
    const load = () => {
      api<Dash>('dashboard')
        .then(setD)
        .catch((e: Error) => toast(e.message));
      api<Today>('home/today')
        .then(setNow)
        .catch(() => undefined);
    };
    load();
    window.addEventListener(HOME_CHANGED, load);
    return () => window.removeEventListener(HOME_CHANGED, load);
  }, []);

  if (!d) {
    return (
      <Card>
        <Empty>불러오는 중</Empty>
      </Card>
    );
  }
  const p = d.projects;
  const started = p?.list.filter((x) => x.status !== 'CONTRACTED').length ?? 0;
  const pipeline = d.leads ? LEAD_STATUS_KEYS.filter((k) => k !== 'CONTRACTED').reduce((a, k) => a + (d.leads!.pipeline[k] ?? 0), 0) : 0;
  const nothing = !p && !d.leads && !d.money && !d.expenses && d.approvals == null && !d.as;

  return (
    <div className="col" style={{ gap: 14 }}>
      <div className="lk-today">
        <p>
          <span>{mdt(`${d.today}T00:00:00`).split(' ').slice(0, 2).join(' ')}</span>
          {now && (
            <>
              <span>
                오늘 일정 <b>{now.tasks}건</b>
              </span>
              <span>
                진행 현장 <b>{now.sites}곳</b>
              </span>
              {now.temp != null && (
                <span>
                  {now.region} {now.sky} <b>{now.temp}°</b>
                </span>
              )}
            </>
          )}
        </p>
        <span className="grow" />
        {me && (me.access.proj ?? 'NONE') !== 'NONE' && (
          <Link href="/proj/today" className="btn">
            오늘 현장
          </Link>
        )}
        {me && (me.access.lead ?? 'NONE') !== 'NONE' && (
          <Link href="/lead" className="btn">
            쇼룸 상담
          </Link>
        )}
        <QuickMenu />
      </div>
      {/* 홈(dash) 권한이 없는 직원은 요약을 만들 수 없어 카드를 숨긴다 */}
      {!nothing && me && (me.access.dash ?? 'NONE') !== 'NONE' && <HomeSummary text={homeBrief(d, now)} />}
      <Work>
        {d.as && (
          <Card>
            <div className="lk-bar">
              <h3 className="lk-sec">
                처리할 A/S <span className="n">{d.as.length}</span>
              </h3>
              <span className="grow" />
              {me?.access.as === 'WRITE' && (
                <button className="btn sm" onClick={() => setReceive(true)}>
                  <Icon name="plus" size={16} />
                  접수
                </button>
              )}
              <Link href="/proj?tab=as" className="btn sm ghost">
                전체
                <Icon name="chevR" size={14} />
              </Link>
            </div>
            {!d.as.length && <p className="sm mut">처리할 A/S 가 없어요. 고객이 고객 페이지에서 접수하면 여기에 바로 보여요.</p>}
            {d.as.slice(0, 8).map((a) => (
              <Link key={a.id} href={`/proj/${a.project.id}?tab=as`} className="lk-asrow">
                <span className="tx">
                  <b>
                    {a.title}
                    {a.source === '고객 페이지' && <span className="tag yel">고객 접수</span>}
                  </b>
                  <span className="sm mut">{[a.project.name, a.trade, a.vendor?.name].filter(Boolean).join(' · ')}</span>
                  <span className={`sm ${a.visitAt && a.visitAt.slice(0, 10) <= d.today ? 'b' : 'mut'}`}>{a.visitAt ? `방문 ${mdt(a.visitAt)}` : `${md(a.createdAt)} 접수`}</span>
                </span>
                <span className={`tag ${AS_TONE[a.status]}`}>{AS_STATUS[a.status]}</span>
              </Link>
            ))}
          </Card>
        )}
      </Work>
      {receive && <QuickDialog what="as" onClose={() => setReceive(false)} />}
      {nothing && (
        <Card>
          <Empty>볼 수 있는 메뉴 권한이 없어요. 대표나 관리자에게 권한을 받아 주세요.</Empty>
        </Card>
      )}

      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
        {p && <Kpi label="진행 현장" value={`${p.list.length}곳`} sub={`착공 이후 ${started} · 계약 ${p.list.length - started}`} />}
        {d.leads && <Kpi label="영업 중 문의" value={`${pipeline}건`} sub={`이번 달 새 문의 ${d.leads.thisMonth}건`} />}
        {d.money && <Kpi label="이번 달 입금" value={won(d.money.monthPaid) || '0원'} sub="VAT 포함" />}
        {d.money && (
          <Kpi
            label="미수금"
            value={won(d.money.outstanding) || '0원'}
            sub={d.money.overdue ? <span className="red">기한 지남 {won(d.money.overdue)}</span> : '기한 지난 돈 없음'}
          />
        )}
        {(d.expenses || d.approvals != null || d.as) && (
          <Kpi
            label="처리할 일"
            value={`${(d.expenses?.length ?? 0) + (d.approvals ?? 0) + (d.as?.length ?? 0)}건`}
            sub={[d.expenses && `발주 요청 ${d.expenses.length}`, d.as && `A/S ${d.as.length}`, d.approvals != null && `직원 요청 ${d.approvals}`].filter(Boolean).join(' · ')}
          />
        )}
      </div>

      {p && p.late.length > 0 && (
        <Card title={<span className="red">늦어진 공정 {p.late.length}</span>}>
          <TaskList tasks={p.late} today={d.today} late />
        </Card>
      )}

      {(p || d.leads) && (
        <div className="grid g2">
          {p && (!me?.access.sched||me.access.sched==='NONE') && (
            <Card title="이번 주 공정"  right={<Link href="/sched" className="sm acc">공정 일정표 →</Link>}>
              {p.week.length ? <TaskList tasks={p.week} today={d.today} /> : <Empty>앞으로 7일 안에 잡힌 공정이 없어요.</Empty>}
            </Card>
          )}
          {d.leads && (
            <Card title="이번 주 상담 · 실측 약속" right={<Link href="/lead" className="sm acc">문의 · 상담 →</Link>}>
              {d.leads.appointments.length ? (
                <div className="col" style={{ gap: 2 }}>
                  {d.leads.appointments.map((a) => (
                    <Link key={a.id} href={`/lead?open=${a.lead.id}`} className="row" style={{ gap: 10, padding: '7px 0', borderBottom: '1px solid var(--line)' }}>
                      <span className="sm b" style={{ width: 110, flex: 'none' }}>
                        {mdt(a.scheduledAt)}
                      </span>
                      <span className="tag">{LEAD_LOG_KIND[a.kind] ?? a.kind}</span>
                      <span className="grow" style={{ minWidth: 0 }}>
                        <b>{a.lead.name}</b>
                        <span className="sm mut"> {a.lead.siteName ?? ''} · {a.content}</span>
                      </span>
                    </Link>
                  ))}
                </div>
              ) : (
                <Empty>앞으로 7일 안에 잡힌 약속이 없어요.</Empty>
              )}
              <div className="row wrap" style={{ gap: 6, marginTop: 10 }}>
                {LEAD_STATUS_KEYS.map((k) => (
                  <span key={k} className="tag">
                    {LEAD_STATUS[k]} {d.leads!.pipeline[k] ?? 0}
                  </span>
                ))}
              </div>
            </Card>
          )}
        </div>
      )}

      {(d.money || d.expenses) && (
        <div className="grid g2">
          {d.money && (
            <Card title="받을 돈 · 2주 안" right={<Link href="/fin" className="sm acc">수금 · 손익 →</Link>}>
              {d.money.dues.length ? (
                <table className="lk-stack">
                  <tbody>
                    {d.money.dues.map((m) => (
                      <tr key={m.id}>
                        <td className="sm" style={{ width: 56 }}>
                          {md(m.dueDate)}
                        </td>
                        <td>
                          <Link href={`/proj/${m.projectId}`} className="acc">
                            {m.projectName}
                          </Link>
                          <span className="sm mut"> · {m.label}</span>
                        </td>
                        <td style={{ textAlign: 'right' }} className="b">
                          {full(m.left)}
                        </td>
                        <td style={{ width: 70 }}>
                          <span className={`tag ${MILESTONE_TONE[m.state]}`}>{m.state === 'OVERDUE' ? '연체' : m.state === 'PARTIAL' ? '일부' : '예정'}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <Empty>2주 안에 받을 돈이 없어요.</Empty>
              )}
            </Card>
          )}
          {d.expenses && (
            <Card title="발주 요청 처리 대기" right={<Link href="/exp" className="sm acc">발주 · 지출 →</Link>}>
              {d.expenses.length ? (
                <table className="lk-stack">
                  <tbody>
                    {d.expenses.slice(0, 8).map((e) => (
                      <tr key={e.id}>
                        <td className="sm" style={{ width: 70 }}>
                          {e.needBy ? <span className={e.needBy < d.today ? 'red b' : ''}>{md(e.needBy)}까지</span> : <span className="mut">–</span>}
                        </td>
                        <td>
                          {e.item}
                          <div className="xs mut">
                            {e.project.name} · {e.trade}
                            {e.vendor ? ` · ${e.vendor.name}` : ''}
                          </div>
                        </td>
                        <td style={{ textAlign: 'right' }}>{e.amount != null ? full(e.amount) : <span className="mut">–</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <Empty>처리할 발주 요청이 없어요.</Empty>
              )}
              {d.expenses.length > 8 && <div className="xs mut">외 {d.expenses.length - 8}건</div>}
            </Card>
          )}
        </div>
      )}

      {p && (
        <Card title="현장 진행표" right={<Link href="/proj" className="sm acc">현장 관리 →</Link>}>
          {p.list.length === 0 ? (
            <Empty>진행 중인 현장이 없어요. 문의 · 상담에서 계약 전환하면 여기에 보여요.</Empty>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table className="lk-stack prog">
                <thead>
                  <tr>
                    <th>현장</th>
                    <th>기간</th>
                    <th style={{ width: 130 }}>공기 경과</th>
                    <th style={{ width: 130 }}>공정</th>
                    <th>지금 공정</th>
                    {d.money && <th style={{ width: 120 }}>수금</th>}
                    <th>확인할 것</th>
                  </tr>
                </thead>
                <tbody>
                  {p.list.map((x) => {
                    const el = elapsed(x);
                    const tp = x.tasksTotal ? Math.round((x.tasksDone / x.tasksTotal) * 100) : null;
                    const behind = el != null && tp != null && el - tp >= 20;
                    const overEnd = x.lastTaskEnd && x.endDate && x.lastTaskEnd > x.endDate.slice(0, 10);
                    const pp = x.contractAmount ? Math.round(((x.paid ?? 0) / x.contractAmount) * 100) : null;
                    return (
                      <tr key={x.id}>
                        <td>
                          <span className={`tag ${PROJECT_TONE[x.status]}`} style={{ marginRight: 6 }}>
                            {PROJECT_STATUS[x.status]}
                          </span>
                          <Link href={`/proj/${x.id}`} className="b acc">
                            {x.name}
                          </Link>
                          {x.managerName && <div className="xs mut">담당 {x.managerName}</div>}
                        </td>
                        <td className="sm" data-l="기간">
                          {x.startDate ? `${md(x.startDate)} ~ ${md(x.endDate)}` : <span className="mut">미정</span>}
                        </td>
                        <td data-l="공기 경과">{el == null ? <span className="mut">–</span> : <Bar pct={el} label={`${el}%`} />}</td>
                        <td data-l="공정">{tp == null ? <span className="mut sm">공정표 없음</span> : <Bar pct={tp} label={`${x.tasksDone}/${x.tasksTotal}`} warn={behind} />}</td>
                        <td className="sm" data-l="지금">{x.now.length ? x.now.join(', ') : <span className="mut">–</span>}</td>
                        {d.money && <td data-l="수금">{pp == null ? <span className="mut">–</span> : <Bar pct={pp} label={`${pp}%`} />}</td>}
                        <td className="xs" data-l="확인할 것">
                          <div className="col" style={{ gap: 2 }}>
                            {behind && <span className="red">공정이 일정보다 늦어요</span>}
                            {overEnd && <span className="red">공정표가 종료일({md(x.endDate)})을 넘겨요</span>}
                            {x.finishWaiting > 0 && <span>마감재 후보 {x.finishWaiting}개 확정 전</span>}
                            {!x.shareOn && x.status !== 'CONTRACTED' && <span className="mut">고객 페이지 닫힘</span>}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}

function TaskList({ tasks, today, late }: { tasks: DTask[]; today: string; late?: boolean }) {
  return (
    <div className="col" style={{ gap: 2 }}>
      {tasks.map((t) => {
        const on = t.startDate <= today && today <= t.endDate;
        return (
          <Link key={t.id} href={`/proj/${t.projectId}`} className="row" style={{ gap: 10, padding: '7px 0', borderBottom: '1px solid var(--line)' }}>
            <span className={`sm ${late ? 'red b' : on ? 'b' : ''}`} style={{ width: 92, flex: 'none' }}>
              {md(t.startDate)}
              {t.endDate !== t.startDate ? ` ~ ${md(t.endDate)}` : ''}
            </span>
            <span className="grow" style={{ minWidth: 0 }}>
              <b>{t.name}</b>
              <span className="sm mut">
                {' '}
                · {t.projectName}
                {t.vendor ? ` · ${t.vendor}` : ''}
              </span>
            </span>
            {on && !late && <span className="tag yel">진행 중</span>}
            {late && <span className="tag red">마감 {md(t.endDate)}</span>}
          </Link>
        );
      })}
    </div>
  );
}

function Bar({ pct, label, warn }: { pct: number; label: string; warn?: boolean }) {
  return (
    <div className="row" style={{ gap: 6 }}>
      <div style={{ flex: 1, height: 6, borderRadius: 99, background: 'var(--bg3)', overflow: 'hidden' }}>
        <div style={{ width: `${Math.max(0, Math.min(100, pct))}%`, height: '100%', background: warn ? 'var(--red)' : 'var(--acc)' }} />
      </div>
      <span className="xs" style={{ width: 38, textAlign: 'right' }}>
        {label}
      </span>
    </div>
  );
}

/** 서버 시각(UTC ISO) → 한국 시간 'YYYY-MM-DD HH:mm'. 그대로 자르면 9시간 빠르게 읽힌다 */
const kstMin = (v: string) => new Date(Date.parse(v) + 9 * 3600_000).toISOString().slice(0, 16).replace('T', ' ');

/** 홈 AI 요약에 넘길 오늘 홈 문장. 화면에 보이는 것(권한 안의 묶음)만 적는다 */
function homeBrief(d: Dash, now: Today | null): string {
  const out: string[] = [`오늘 ${d.today} (이번 주 ${d.weekEnd}까지)`];
  if (now) out.push(`오늘 일정 ${now.tasks}건 · 진행 현장 ${now.sites}곳${now.temp != null ? ` · ${now.region} ${now.sky ?? ''} ${now.temp}도` : ''}`);
  const p = d.projects;
  if (p) {
    out.push(`\n[진행 현장 ${p.list.length}곳]`);
    for (const x of p.list.slice(0, 20))
      out.push(`- ${x.name} (${PROJECT_STATUS[x.status]}) 공정 ${x.tasksDone}/${x.tasksTotal}${x.endDate ? ` · 준공 예정 ${x.endDate}` : ''}${x.finishWaiting ? ` · 마감재 확정 기다림 ${x.finishWaiting}` : ''}`);
    if (p.late.length) {
      out.push(`\n[늦은 공정 ${p.late.length}건]`);
      for (const t of p.late.slice(0, 15)) out.push(`- ${t.projectName} ${t.trade} ${t.name} (끝날 날 ${t.endDate}${t.vendor ? ` · ${t.vendor}` : ''})`);
    }
    if (p.week.length) {
      out.push(`\n[이번 주 공정 ${p.week.length}건]`);
      for (const t of p.week.slice(0, 20)) out.push(`- ${t.startDate}~${t.endDate} ${t.projectName} ${t.trade} ${t.name}${t.vendor ? ` (${t.vendor})` : ''}`);
    }
  }
  if (d.leads) {
    const l = d.leads;
    out.push(`\n[문의 · 상담] 이번 달 문의 ${l.thisMonth}건 · ${LEAD_STATUS_KEYS.filter((k) => l.pipeline[k]).map((k) => `${LEAD_STATUS[k]} ${l.pipeline[k]}`).join(' · ')}`);
    for (const a of l.appointments.slice(0, 15)) out.push(`- 약속 ${kstMin(a.scheduledAt)} ${a.lead.name}${a.lead.siteName ? `(${a.lead.siteName})` : ''} ${LEAD_LOG_KIND[a.kind]} ${a.content}`);
  }
  if (d.money) {
    const m = d.money;
    out.push(`\n[수금] 이번 달 받은 돈 ${won(m.monthPaid)} · 받을 돈 ${won(m.outstanding)} · 기한 지난 돈 ${won(m.overdue)}`);
    for (const x of m.dues.slice(0, 15)) out.push(`- ${x.projectName} ${x.label} ${won(x.left)} 기한 ${x.dueDate} (${MILESTONE_STATE[x.state]})`);
  }
  if (d.expenses?.length) {
    out.push(`\n[처리할 발주 요청 ${d.expenses.length}건]`);
    for (const e of d.expenses.slice(0, 15)) out.push(`- ${e.project.name} ${e.trade} ${e.item}${e.amount != null ? ` ${won(e.amount)}` : ''}${e.needBy ? ` · 필요일 ${e.needBy}` : ''}`);
  }
  if (d.approvals) out.push(`\n[직원 요청] 승인 기다림 ${d.approvals}건`);
  if (d.as?.length) {
    out.push(`\n[처리할 A/S ${d.as.length}건]`);
    for (const a of d.as.slice(0, 15)) out.push(`- ${a.project.name} ${a.title} (${AS_STATUS[a.status]}${a.visitAt ? ` · 방문 ${kstMin(a.visitAt)}` : ''})`);
  }
  return out.join('\n').slice(0, 11000);
}
