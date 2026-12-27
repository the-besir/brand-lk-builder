'use client';

import { useCallback, useEffect, useState } from 'react';
import { MILESTONE_STATE, PROJECT_STATUS, type MilestoneStateKey, type ProjectStatusKey } from '@the-besir/shared';
import { Card, Empty, Kpi, toast } from '@the-besir/ui';
import { api, useCan, useMe } from '@the-besir/web/client';
import { CloseListPanel } from '@/components/close-panel';
import { VatPanel } from '@/components/vat-panel';
import { MonthPanel } from '@/components/month-panel';
import { PayPanel } from '@/components/pay-panel';
import { MILESTONE_TONE, PROJECT_TONE, full, md, won } from '@/components/interior';

interface Overview {
  today: string;
  projects: {
    id: string;
    name: string;
    status: ProjectStatusKey;
    customer: string | null;
    contract: number;
    paid: number;
    outstanding: number;
    /** 계약 견적의 원가 합계 (견적이 없으면 null) */
    planned: number | null;
    /** 발주 완료 이후 지출 */
    spent: number;
    /** 출역 인건비 (실지출에 포함) */
    labor?: number;
    requested: number;
    paidOut: number;
    profit: number;
    margin: number | null;
    /** 마감 정산을 확정한 현장 */
    closed?: boolean;
  }[];
  due: {
    projectId: string;
    project: string;
    customer: string | null;
    id: string;
    label: string;
    dueDate: string | null;
    amount: number;
    remaining: number;
    state: MilestoneStateKey;
  }[];
  /** 최근 30일에 받은 돈 */
  received?: {
    id: string;
    projectId: string;
    project: string;
    customer: string | null;
    milestoneId: string | null;
    label: string | null;
    amount: number;
    paidAt: string;
    method: string;
  }[];
  months: { month: string; amount: number; spent: number }[];
  totals: {
    contract: number;
    paid: number;
    outstanding: number;
    overdue: number;
    thisMonth: number;
    thisMonthSpent: number;
    spent: number;
    requested: number;
    profit: number;
  };
}

/**
 * 수금 · 손익: 진행 현장 전체의 계약 · 입금 · 미수, 연체 · 30일 안 받을 돈, 월별 입금.
 * 받을 돈이나 현장을 누르면 옆 패널에서 입금을 적는다. 손익(지출 · 원가)은 발주 · 지출이 붙으면 여기에 더한다.
 */
export default function FinPage() {
  const { me } = useMe();
  const [tab, setTab] = useState<'fin' | 'month' | 'close' | 'vat'>('fin');
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get('tab');
    if (t === 'close' || t === 'vat' || t === 'month') setTab(t);
  }, []);
  const go = (t: 'fin' | 'month' | 'close' | 'vat') => {
    setTab(t);
    window.history.replaceState(null, '', t === 'fin' ? window.location.pathname : `?tab=${t}`);
  };
  return (
    <div className="col" style={{ gap: 14 }}>
      <div className="tabs">
        <button className={`tab ${tab === 'fin' ? 'on' : ''}`} onClick={() => go('fin')}>
          수금 · 손익
        </button>
        <button className={`tab ${tab === 'month' ? 'on' : ''}`} onClick={() => go('month')}>
          월마감
        </button>
        <button className={`tab ${tab === 'close' ? 'on' : ''}`} onClick={() => go('close')}>
          마감 정산
        </button>
        <button className={`tab ${tab === 'vat' ? 'on' : ''}`} onClick={() => go('vat')}>
          부가세 · 증빙
        </button>
      </div>
      {tab === 'fin' ? <FinOverview /> : tab === 'month' ? <MonthPanel canWrite={me?.access.fin === 'WRITE'} /> : tab === 'close' ? <CloseListPanel /> : <VatPanel canWrite={me?.access.fin === 'WRITE'} />}
    </div>
  );
}

function FinOverview() {
  const { me } = useMe();
  const can = useCan();
  // 수금 내용은 현장 메뉴 권한이 있어야 볼 수 있다
  const canOpen = !!me && me.access.proj !== 'NONE' && can('con.billing');
  const [o, setO] = useState<Overview | null>(null);
  /** 받을 돈 목록. 이번에 다 받은 회차는 바로 빼지 않고 그 자리에 완납으로 남겨 둔다 */
  const [rows, setRows] = useState<Overview['due']>([]);
  const [view, setView] = useState<'due' | 'got'>('due');
  /** 받은 돈은 처음에 10건만 보여 준다 */
  const [all, setAll] = useState(false);
  /** 옆 패널에 연 회차. mid 가 없으면 현장에서 연 것, pay 는 받은 돈 목록에서 연 입금 */
  const [sel, setSel] = useState<{ pid: string; mid: string | null; pay?: string } | null>(null);
  const reload = useCallback(() => {
    api<Overview>('billing/overview')
      .then((x) => {
        setO(x);
        setRows((old) =>
          [...x.due, ...old.filter((d) => !x.due.some((n) => n.id === d.id)).map((d) => ({ ...d, remaining: 0, state: 'PAID' as const }))].sort((a, b) =>
            (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999'),
          ),
        );
      })
      .catch((e: Error) => toast(e.message));
  }, []);
  useEffect(reload, [reload]);
  const close = useCallback(() => setSel(null), []);

  if (!o)
    return (
      <Card>
        <Empty>불러오는 중…</Empty>
      </Card>
    );
  const t = o.totals;
  const openDue = (i: number) => {
    const d = rows[i];
    if (d) setSel({ pid: d.projectId, mid: d.id });
  };
  const got = o.received ?? [];
  const openGot = (i: number) => {
    const x = got[i];
    if (x) setSel({ pid: x.projectId, mid: x.milestoneId, pay: x.id });
  };
  const gotAt = sel?.pay ? got.findIndex((x) => x.id === sel.pay) : -1;
  const at = sel && !sel.pay ? rows.findIndex((d) => d.id === sel.mid) : -1;
  // 아래쪽에서 아직 못 받은 것을 먼저, 없으면 위에서부터 찾는다
  const nextAt = at < 0 ? -1 : [...rows.keys()].map((i) => (at + 1 + i) % rows.length).find((i) => i !== at && rows[i].state !== 'PAID') ?? -1;
  const next = rows[nextAt];
  // 다 받고 끝난 현장은 현장별 목록에 없어 입금 기록에서 이름을 찾는다
  const from = [...rows, ...got].find((x) => x.projectId === sel?.pid);
  const site = o.projects.find((p) => p.id === sel?.pid) ?? (from && { name: from.project, customer: from.customer });
  const max = Math.max(1, ...o.months.map((m) => Math.max(m.amount, m.spent)));

  return (
    <div className="col" style={{ gap: 14 }}>
      <div className="grid g4">
        <Kpi label="진행 현장 계약액" value={won(t.contract) || '0'} sub="VAT 포함" />
        <Kpi label="입금" value={won(t.paid) || '0'} sub={t.contract ? `수금률 ${Math.round((t.paid / t.contract) * 100)}%` : ''} />
        <Kpi label="미수" value={won(t.outstanding) || '0'} sub={t.overdue ? `연체 ${won(t.overdue)}` : '연체 없음'} />
        <Kpi
          label="예상 이익"
          value={won(t.profit) || '0'}
          sub={t.contract ? `이익률 ${Math.round((t.profit / t.contract) * 1000) / 10}% · 지출 ${won(t.spent) || '0'}` : ''}
        />
      </div>

      <Card
        title={view === 'due' ? '받을 돈 · 연체와 30일 안' : '받은 돈 · 최근 30일'}
        right={
          <div className="seg">
            <button className={view === 'due' ? 'on' : ''} aria-pressed={view === 'due'} onClick={() => setView('due')}>
              받을 돈 {o.due.length}
            </button>
            <button className={view === 'got' ? 'on' : ''} aria-pressed={view === 'got'} onClick={() => setView('got')}>
              받은 돈 {got.length}
            </button>
          </div>
        }
      >
        {view === 'got' ? (
          got.length === 0 ? (
            <Empty>최근 30일에 받은 돈이 없어요.</Empty>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>입금일</th>
                  <th>현장</th>
                  <th>회차</th>
                  <th style={{ textAlign: 'right' }}>받은 금액</th>
                  <th>방법</th>
                </tr>
              </thead>
              <tbody>
                {got.slice(0, all || gotAt >= 10 ? undefined : 10).map((x, i) => (
                  <tr key={x.id} className={x.id === sel?.pay ? 'cur' : ''} style={canOpen ? { cursor: 'pointer' } : undefined} onClick={canOpen ? () => openGot(i) : undefined}>
                    <td>{md(x.paidAt)}</td>
                    <td>
                      {canOpen ? <button className="lk-rowbtn b">{x.project}</button> : <b>{x.project}</b>}
                      {x.customer && !x.project.includes(x.customer) && <span className="xs mut"> · {x.customer}</span>}
                    </td>
                    <td>{x.label ?? <span className="mut">회차 없음</span>}</td>
                    <td style={{ textAlign: 'right' }} className="b">
                      {full(x.amount)}
                    </td>
                    <td>{x.method}</td>
                  </tr>
                ))}
              </tbody>
              {got.length > 10 && !all && gotAt < 10 && (
                <tfoot>
                  <tr>
                    <td colSpan={5}>
                      <button className="btn sm ghost" onClick={() => setAll(true)}>
                        {got.length - 10}건 더 보기
                      </button>
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          )
        ) : rows.length === 0 ? (
          <Empty>30일 안에 받을 돈이나 연체가 없어요.{got.length > 0 && ' 받은 입금은 위의 받은 돈에서 보고 고칠 수 있어요.'}</Empty>
        ) : (
          <table>
            <thead>
              <tr>
                <th>예정일</th>
                <th>현장</th>
                <th>회차</th>
                <th style={{ textAlign: 'right' }}>남은 금액</th>
                <th>상태</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((d, i) => (
                <tr key={d.id} className={d.id === sel?.mid && !sel.pay ? 'cur' : ''} style={canOpen ? { cursor: 'pointer' } : undefined} onClick={canOpen ? () => openDue(i) : undefined}>
                  <td className={d.state === 'OVERDUE' ? 'red' : ''}>{d.dueDate ? md(d.dueDate) : '미정'}</td>
                  <td>
                    {canOpen ? <button className="lk-rowbtn b">{d.project}</button> : <b>{d.project}</b>}
                    {d.customer && !d.project.includes(d.customer) && <span className="xs mut"> · {d.customer}</span>}
                  </td>
                  <td>{d.label}</td>
                  <td style={{ textAlign: 'right' }} className={d.state === 'PAID' ? 'mut' : 'b'}>
                    {full(d.remaining)}
                  </td>
                  <td>
                    <span className={`tag ${MILESTONE_TONE[d.state]}`}>{MILESTONE_STATE[d.state]}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <div className="col" style={{ gap: 14 }}>
        <Card title="현장별 수금 · 손익">
          {o.projects.length === 0 ? (
            <Empty>진행 중인 현장이 없어요.</Empty>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>현장</th>
                  <th style={{ textAlign: 'right' }}>계약</th>
                  <th style={{ textAlign: 'right' }}>미수</th>
                  <th style={{ textAlign: 'right' }}>수금률</th>
                  <th style={{ textAlign: 'right' }} title="계약 견적의 원가 합계">예정 원가</th>
                  <th style={{ textAlign: 'right' }} title="발주 완료 이후 지출">실지출</th>
                  <th style={{ textAlign: 'right' }} title="계약 − (예정 원가와 실지출 중 큰 쪽)">이익률</th>
                </tr>
              </thead>
              <tbody>
                {o.projects.map((p) => (
                  <tr key={p.id} className={sel && !sel.mid && !sel.pay && p.id === sel.pid ? 'cur' : ''} style={canOpen ? { cursor: 'pointer' } : undefined} onClick={canOpen ? () => setSel({ pid: p.id, mid: null }) : undefined}>
                    <td>
                      <span className={`tag ${PROJECT_TONE[p.status]}`}>{PROJECT_STATUS[p.status]}</span>{' '}
                      {canOpen ? <button className="lk-rowbtn">{p.name}</button> : p.name}
                      {p.closed && <span className="tag grn" style={{ marginLeft: 6 }}>마감</span>}
                    </td>
                    <td style={{ textAlign: 'right' }}>{won(p.contract) || '0'}</td>
                    <td style={{ textAlign: 'right' }} className={p.outstanding ? 'b' : 'mut'}>
                      {won(p.outstanding) || '0'}
                    </td>
                    <td style={{ textAlign: 'right' }}>{p.contract ? `${Math.round((p.paid / p.contract) * 100)}%` : '–'}</td>
                    <td style={{ textAlign: 'right' }} className="mut">
                      {p.planned != null ? won(p.planned) || '0' : '–'}
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      {won(p.spent) || '0'}
                      {!!p.labor && <div className="xs mut">인건비 {won(p.labor)}</div>}
                      {p.requested > 0 && <div className="xs mut">요청 {won(p.requested)}</div>}
                    </td>
                    {/* 원가 · 지출 근거가 하나도 없으면 이익률을 내지 않는다(100% 로 보이면 오해) */}
                    {p.margin == null || (!p.planned && p.spent === 0) ? (
                      <td style={{ textAlign: 'right' }} className="mut">
                        –
                      </td>
                    ) : (
                      <td style={{ textAlign: 'right' }} className={p.margin < 0.1 ? 'red b' : 'b'}>
                        {Math.round(p.margin * 1000) / 10}%
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
        <Card title="월별 입금 · 지출 (최근 12개월)">
          <div className="col" style={{ gap: 6 }}>
            <div className="row xs mut" style={{ gap: 12 }}>
              <span>
                <span style={{ color: 'var(--grn)' }}>■</span> 입금
              </span>
              <span>
                <span style={{ color: 'var(--yel)' }}>■</span> 지출(결제 완료일 · 급여 지급일)
              </span>
            </div>
            {o.months.map((m) => (
              <div key={m.month} className="row sm" style={{ gap: 8 }}>
                <span className="mut" style={{ width: 52 }}>
                  {m.month.slice(2).replace('-', '.')}
                </span>
                <div className="grow col" style={{ gap: 2 }}>
                  <div style={{ height: 7, borderRadius: 4, background: 'var(--line)' }}>
                    <div style={{ width: `${(m.amount / max) * 100}%`, height: 7, borderRadius: 4, background: 'var(--grn)' }} />
                  </div>
                  <div style={{ height: 7, borderRadius: 4, background: 'var(--line)' }}>
                    <div style={{ width: `${(m.spent / max) * 100}%`, height: 7, borderRadius: 4, background: 'var(--yel)' }} />
                  </div>
                </div>
                <span style={{ width: 120, textAlign: 'right' }} className="xs">
                  {m.amount ? won(m.amount) : '–'} / {m.spent ? won(m.spent) : '–'}
                </span>
              </div>
            ))}
          </div>
        </Card>
      </div>
      {sel && site && (
        <PayPanel
          projectId={sel.pid}
          milestoneId={sel.mid}
          payId={sel.pay}
          name={site.name}
          customer={site.customer}
          nav={
            gotAt >= 0
              ? { group: '받은 돈', at: gotAt, total: got.length, onGo: (s) => openGot(gotAt + s) }
              : at >= 0
                ? { group: '받을 돈', at, total: rows.length, onGo: (s) => openDue(at + s) }
                : undefined
          }
          next={next ? { label: `${next.project} ${next.label}`, onGo: () => openDue(nextAt) } : undefined}
          onPick={(mid) => setSel({ pid: sel.pid, mid })}
          onClose={close}
          onChanged={reload}
        />
      )}
      <div className="xs mut">입금은 받을 돈이나 현장을 눌러 적고, 지출은 발주 · 지출에서 기록해요. 금액은 모두 VAT 포함. 예상 이익 = 계약 − (계약 견적의 원가 합계와 실지출 중 큰 쪽), 이익률 10% 아래는 빨간색.</div>
    </div>
  );
}
