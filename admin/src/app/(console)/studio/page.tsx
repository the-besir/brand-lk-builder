'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ESTIMATE_STATUS, ESTIMATE_STATUS_KEYS, type EstimateStatusKey } from '@the-besir/shared';
import { Card, Empty, Kpi, toast } from '@the-besir/ui';
import { api, useCan, useMe } from '@the-besir/web/client';
import { DesignCards, type DesignRow } from '@/components/design-tab';
import { LeadWindow } from '@/components/lead-window';
import { ESTIMATE_TONE, md, won, type EstimateSummary } from '@/components/interior';

/**
 * 견적 · 상담 스튜디오: 모든 손님의 견적 목록. 줄을 누르면 그 손님의 상담 창이 견적서 탭으로 열린다.
 * 새 견적은 손님마다 만들므로 문의 · 상담에서 손님을 열고 견적서 탭에서 시작한다. 3D 시안도 손님 상담 창 '3D 렌더링' 탭에서 만들고, 여기에는 최근 시안을 모아 보여 준다.
 */
export default function StudioPage() {
  const { me } = useMe();
  const canDesign = useCan()('est.studio');
  const canSeeCost = me?.user.canSeeCost ?? false;
  const [rows, setRows] = useState<EstimateSummary[] | null>(null);
  const [filter, setFilter] = useState<EstimateStatusKey | ''>('');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<{ leadId: string; estimateId: string } | null>(null);

  const reload = useCallback(() => {
    api<EstimateSummary[]>('estimates')
      .then(setRows)
      .catch((e: Error) => toast(e.message));
  }, []);
  useEffect(reload, [reload]);
  const [designs, setDesigns] = useState<DesignRow[] | null>(null);
  useEffect(() => {
    api<DesignRow[]>('designs')
      .then(setDesigns)
      .catch(() => setDesigns([]));
  }, []);
  const close = useCallback(() => setOpen(null), []);

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (
      rows?.filter(
        (r) =>
          (!filter || r.status === filter) &&
          (!s || [r.no, r.title, r.lead.name, r.lead.siteName ?? '', r.lead.address].some((x) => x.toLowerCase().includes(s))),
      ) ?? null
    );
  }, [rows, filter, q]);

  const month = new Date().toISOString().slice(0, 7);
  const thisMonth = rows?.filter((r) => r.date.startsWith(month)) ?? [];
  const sent = rows?.filter((r) => r.status === 'SENT') ?? [];
  const closed = thisMonth.filter((r) => r.status === 'CONTRACTED');

  return (
    <div className="col" style={{ gap: 14 }}>
      <div className="grid g3">
        <Kpi label="이번 달 견적" value={`${thisMonth.length}건`} sub={`합계 ${won(thisMonth.reduce((a, r) => a + r.totals.total, 0)) || '0'}`} />
        <Kpi label="발송 · 답 기다림" value={`${sent.length}건`} sub={`합계 ${won(sent.reduce((a, r) => a + r.totals.total, 0)) || '0'}`} />
        <Kpi label="이번 달 계약" value={`${closed.length}건`} sub={`합계 ${won(closed.reduce((a, r) => a + r.totals.total, 0)) || '0'}`} />
      </div>
      <div className="row wrap" style={{ gap: 8 }}>
        <div className="seg">
          {[{ k: '' as const, l: '전체' }, ...ESTIMATE_STATUS_KEYS.map((k) => ({ k, l: ESTIMATE_STATUS[k] }))].map((f) => (
            <button key={f.l} className={filter === f.k ? 'on' : ''} onClick={() => setFilter(f.k)}>
              {f.l}
            </button>
          ))}
        </div>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="번호 · 손님 · 공사명" style={{ maxWidth: 240 }} />
        <span className="grow" />
        <Link href="/lead" className="btn sm">
          손님 열고 새 견적 →
        </Link>
      </div>

      <Card>
        {!shown ? (
          <Empty>불러오는 중…</Empty>
        ) : shown.length === 0 ? (
          <Empty>
            {rows?.length ? '조건에 맞는 견적이 없어요.' : '아직 견적이 없어요. 문의 · 상담에서 손님을 열고 견적서 탭에서 새 견적을 만들어 주세요.'}
          </Empty>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table>
              <thead>
                <tr>
                  <th>견적일</th>
                  <th>번호</th>
                  <th>손님</th>
                  <th>공사명</th>
                  <th>상태</th>
                  <th style={{ textAlign: 'right' }}>공급가</th>
                  <th style={{ textAlign: 'right' }}>합계(VAT)</th>
                  {canSeeCost && <th style={{ textAlign: 'right' }}>이익률</th>}
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.id} onClick={() => setOpen({ leadId: r.leadId, estimateId: r.id })} style={{ cursor: 'pointer' }}>
                    <td>{md(r.date)}</td>
                    <td className="sm">
                      {r.no} <span className="mut">v{r.version}</span>
                    </td>
                    <td className="b">{r.lead.name}</td>
                    <td style={{ whiteSpace: 'normal' }}>{r.title}</td>
                    <td>
                      <span className={`tag ${ESTIMATE_TONE[r.status]}`}>{ESTIMATE_STATUS[r.status]}</span>
                    </td>
                    <td style={{ textAlign: 'right' }}>{won(r.totals.supply) || '0'}</td>
                    <td style={{ textAlign: 'right' }} className="b">
                      {won(r.totals.total) || '0'}
                    </td>
                    {canSeeCost && (
                      <td style={{ textAlign: 'right' }} className="mut">
                        {r.totals.margin !== null ? `${Math.round(r.totals.margin * 1000) / 10}%` : ''}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {canDesign && <Card title="최근 3D 시안">
        {!designs ? (
          <Empty>불러오는 중…</Empty>
        ) : designs.length === 0 ? (
          <Empty>아직 3D 시안이 없어요. 문의 · 상담에서 손님을 열고 &lsquo;3D 렌더링&rsquo; 탭에서 새 시안을 만들어요.</Empty>
        ) : (
          <DesignCards rows={designs.slice(0, 12)} showLead />
        )}
      </Card>}

      {open && (
        <LeadWindow
          id={open.leadId}
          initialTab="est"
          estimateId={open.estimateId}
          onClose={close}
          onChanged={reload}
        />
      )}
    </div>
  );
}
