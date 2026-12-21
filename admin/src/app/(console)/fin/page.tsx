'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { MILESTONE_STATE, PROJECT_STATUS, type MilestoneStateKey, type ProjectStatusKey } from '@the-besir/shared';
import { Card, Empty, Kpi, toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { MILESTONE_TONE, PROJECT_TONE, full, md, won } from '@/components/interior';

interface Overview {
  today: string;
  projects: { id: string; name: string; status: ProjectStatusKey; customer: string | null; contract: number; paid: number; outstanding: number }[];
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
  months: { month: string; amount: number }[];
  totals: { contract: number; paid: number; outstanding: number; overdue: number; thisMonth: number };
}

/**
 * 수금 · 손익: 진행 현장 전체의 계약 · 입금 · 미수, 연체 · 30일 안 받을 돈, 월별 입금.
 * 입금 기록은 현장 상세의 수금 탭에서 한다. 손익(지출 · 원가)은 발주 · 지출이 붙으면 여기에 더한다.
 */
export default function FinPage() {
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
  const max = Math.max(1, ...o.months.map((m) => m.amount));

  return (
    <div className="col" style={{ gap: 14 }}>
      <div className="grid g4">
        <Kpi label="진행 현장 계약액" value={won(t.contract) || '0'} sub="VAT 포함" />
        <Kpi label="입금" value={won(t.paid) || '0'} sub={t.contract ? `수금률 ${Math.round((t.paid / t.contract) * 100)}%` : ''} />
        <Kpi label="미수" value={won(t.outstanding) || '0'} sub={t.overdue ? `연체 ${won(t.overdue)}` : '연체 없음'} />
        <Kpi label="이번 달 입금" value={won(t.thisMonth) || '0'} />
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

      <div className="grid g2" style={{ alignItems: 'start' }}>
        <Card title="현장별 수금">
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
                </tr>
              </thead>
              <tbody>
                {o.projects.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <span className={`tag ${PROJECT_TONE[p.status]}`}>{PROJECT_STATUS[p.status]}</span>{' '}
                      <Link href={`/proj/${p.id}`}>{p.name}</Link>
                    </td>
                    <td style={{ textAlign: 'right' }}>{won(p.contract) || '0'}</td>
                    <td style={{ textAlign: 'right' }} className={p.outstanding ? 'b' : 'mut'}>
                      {won(p.outstanding) || '0'}
                    </td>
                    <td style={{ textAlign: 'right' }}>{p.contract ? `${Math.round((p.paid / p.contract) * 100)}%` : '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
        <Card title="월별 입금 (최근 12개월)">
          <div className="col" style={{ gap: 6 }}>
            {o.months.map((m) => (
              <div key={m.month} className="row sm" style={{ gap: 8 }}>
                <span className="mut" style={{ width: 52 }}>
                  {m.month.slice(2).replace('-', '.')}
                </span>
                <div className="grow" style={{ height: 10, borderRadius: 5, background: 'var(--line)' }}>
                  <div style={{ width: `${(m.amount / max) * 100}%`, height: 10, borderRadius: 5, background: 'var(--grn)' }} />
                </div>
                <span style={{ width: 70, textAlign: 'right' }}>{m.amount ? won(m.amount) : '–'}</span>
              </div>
            ))}
          </div>
        </Card>
      </div>
      <div className="xs mut">입금 기록은 현장 관리 → 현장 → 수금 탭에서 해요. 지출 · 원가가 붙으면 현장별 이익률도 여기에 보여요.</div>
    </div>
  );
}
