'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { MILESTONE_STATE, PROJECT_STATUS, type MilestoneStateKey, type ProjectStatusKey } from '@the-besir/shared';
import { Card, Empty, Kpi, toast } from '@the-besir/ui';
import { api, useMe } from '@the-besir/web/client';
import { CloseListPanel } from '@/components/close-panel';
import { VatPanel } from '@/components/vat-panel';
import { MonthPanel } from '@/components/month-panel';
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
 * 입금 기록은 현장 상세의 수금 탭에서 한다. 손익(지출 · 원가)은 발주 · 지출이 붙으면 여기에 더한다.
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
  const [o, setO] = useState<Overview | null>(null);
  useEffect(() => {
    api<Overview>('billing/overview')
      .then(setO)
      .catch((e: Error) => toast(e.message));
  }, []);

  if (!o)
    return (
      <Card>
        <Empty>불러오는 중…</Empty>
      </Card>
    );
  const t = o.totals;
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

      <Card title="받을 돈 · 연체와 30일 안">
        {o.due.length === 0 ? (
          <Empty>30일 안에 받을 돈이나 연체가 없어요.</Empty>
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
              {o.due.map((d) => (
                <tr key={d.id}>
                  <td className={d.state === 'OVERDUE' ? 'red' : ''}>{d.dueDate ? md(d.dueDate) : '미정'}</td>
                  <td>
                    <Link href={`/proj/${d.projectId}`} className="b">
                      {d.project}
                    </Link>
                    {d.customer && <span className="xs mut"> · {d.customer}</span>}
                  </td>
                  <td>{d.label}</td>
                  <td style={{ textAlign: 'right' }} className="b">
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
                  <tr key={p.id}>
                    <td>
                      <span className={`tag ${PROJECT_TONE[p.status]}`}>{PROJECT_STATUS[p.status]}</span>{' '}
                      <Link href={`/proj/${p.id}`}>{p.name}</Link>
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
      <div className="xs mut">입금은 현장 → 수금 탭, 지출은 발주 · 지출에서 기록해요. 금액은 모두 VAT 포함. 예상 이익 = 계약 − (계약 견적의 원가 합계와 실지출 중 큰 쪽), 이익률 10% 아래는 빨간색.</div>
    </div>
  );
}
