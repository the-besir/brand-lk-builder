'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ESTIMATE_STATUS, ESTIMATE_STATUS_KEYS, type EstimateStatusKey } from '@the-besir/shared';
import { Card, Empty, Kpi, toast } from '@the-besir/ui';
import { api, useCan, useMe } from '@the-besir/web/client';
import { lastPlace } from '@/components/came-from';
import { DesignCards, type DesignRow } from '@/components/design-tab';
import { ESTIMATE_TONE, md, won, type EstimateSummary } from '@/components/interior';

/**
 * 견적 · 상담 스튜디오: 모든 손님의 견적 목록. 줄을 누르면 견적서 화면(/studio/est/견적id)으로 간다.
 * 새 견적은 손님마다 만들므로 문의 · 상담에서 손님을 열고 견적서 탭에서 시작한다. 3D 시안도 손님 상담 창 '3D 렌더링' 탭에서 만들고, 여기에는 최근 시안을 모아 보여 준다.
 */
export default function StudioPage() {
  const { me } = useMe();
  const canDesign = useCan()('est.studio');
  const canSeeCost = me?.user.canSeeCost ?? false;
  const [rows, setRows] = useState<EstimateSummary[] | null>(null);
  const [filter, setFilter] = useState<EstimateStatusKey | ''>('');
  const [q, setQ] = useState('');
  const router = useRouter();
  // 견적서를 보고 돌아와도 고르던 조건이 남아 있게 한다
  const [ready, setReady] = useState(false);
  const top = useRef<number | null>(null);
  useEffect(() => {
    setReady(true);
    if (!lastPlace()?.startsWith('/studio/')) return;
    try {
      const s = JSON.parse(sessionStorage.getItem('studio-list') ?? '{}') as { filter?: EstimateStatusKey | ''; q?: string; top?: number };
      top.current = s.top ?? null;
      if (s.filter) setFilter(s.filter);
      if (s.q) setQ(s.q);
    } catch {
      /* 저장된 조건이 없으면 전체 */
    }
  }, []);
  const keep = useRef({ filter, q });
  keep.current = { filter, q };
  useEffect(() => {
    if (!ready) return;
    // 견적 · 3D 시안을 누르는 순간의 조건과 스크롤 자리를 남긴다
    const save = () => sessionStorage.setItem('studio-list', JSON.stringify({ ...keep.current, top: window.scrollY }));
    window.addEventListener('click', save, true);
    return () => window.removeEventListener('click', save, true);
  }, [ready]);
  const go = (id: string) => router.push(`/studio/est/${id}`);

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

  useEffect(() => {
    if (!rows || !designs || top.current === null) return;
    window.scrollTo(0, top.current);
    top.current = null;
  }, [rows, designs]);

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
                  <tr key={r.id} onClick={(e) => !(e.target as Element).closest('a') && go(r.id)} style={{ cursor: 'pointer' }}>
                    <td>{md(r.date)}</td>
                    <td className="sm">
                      <Link
                        href={`/studio/est/${r.id}`}
                        style={{ color: 'inherit' }}
                        onClick={(e) => {
                          if (e.metaKey || e.ctrlKey || e.shiftKey) return;
                          e.preventDefault();
                          go(r.id);
                        }}
                      >
                        {r.no}
                      </Link>{' '}
                      <span className="mut">v{r.version}</span>
                    </td>
                    <td className="b">{r.lead.name}</td>
                    <td style={{ whiteSpace: 'normal', minWidth: 180 }}>{r.title}</td>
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

    </div>
  );
}
