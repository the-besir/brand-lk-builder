'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { ESTIMATE_STATUS, estimateExtra, estimateTotals, lineAmount } from '@the-besir/shared';
import { Empty, toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { full, won, type Estimate, type EstimateItem, type EstimateSummary } from './interior';
import { PlanSvg, roomKey, useEstimatePlan } from './estimate-plan';

/**
 * 손님 상담 창 '견적서' 탭: 고치지 않고 손님과 같이 보는 화면.
 * 왼쪽 평면도(3D 시안)에서 방을 누르면 오른쪽에 그 공간 견적, 아무것도 안 고르면 전체 견적.
 * 고치기는 '견적서 편집'(견적 화면)에서.
 */
export function EstimateView({ leadId, firstId, canWrite }: { leadId: string; firstId?: string; canWrite: boolean }) {
  const [list, setList] = useState<EstimateSummary[] | null>(null);
  const [id, setId] = useState<string | null>(firstId ?? null);
  const [est, setEst] = useState<Estimate | null>(null);
  const [pick, setPick] = useState<string | null>(null);

  useEffect(() => {
    let off = false;
    api<EstimateSummary[]>(`estimates?leadId=${encodeURIComponent(leadId)}`)
      .then((xs) => {
        if (off) return;
        const sorted = [...xs].sort((a, b) => b.version - a.version || b.updatedAt.localeCompare(a.updatedAt));
        setList(sorted);
        setId((cur) => (cur && sorted.some((x) => x.id === cur) ? cur : (sorted[0]?.id ?? null)));
      })
      .catch((e: Error) => !off && (toast(e.message), setList([])));
    return () => {
      off = true;
    };
  }, [leadId]);

  useEffect(() => {
    if (!id) return;
    let off = false;
    api<Estimate>(`estimates/${id}`)
      .then((e) => !off && (setEst(e), setPick(null)))
      .catch((e: Error) => !off && toast(e.message));
    return () => {
      off = true;
    };
  }, [id]);

  const cur = est && est.id === id ? est : null;
  const fp = useEstimatePlan(leadId, id ?? '', cur?.no);

  /** 공간 순서는 줄에 나온 순서 */
  const groups = useMemo(() => {
    const m = new Map<string, EstimateItem[]>();
    for (const it of cur?.items ?? []) {
      if (!it.name.trim()) continue;
      m.set(it.space, [...(m.get(it.space) ?? []), it]);
    }
    return [...m.entries()].map(([space, items]) => ({ space, items, sum: items.reduce((a, r) => a + lineAmount(r), 0) }));
  }, [cur]);
  const sums = useMemo<[string, number][]>(() => groups.map((g) => [g.space, g.sum]), [groups]);

  if (!list) return <Empty>견적을 불러오는 중이에요.</Empty>;
  if (!list.length)
    return (
      <Empty>
        아직 견적이 없어요.
        {canWrite && (
          <>
            {' '}
            <Link className="acc" href={`/studio/est/new?lead=${leadId}&from=lead`}>
              견적서 만들기
            </Link>
          </>
        )}
      </Empty>
    );

  const x = estimateExtra(cur?.externalRef);
  const t = cur ? estimateTotals(cur.items.map((r) => ({ qty: r.qty, price: r.price })), cur.discountPct, x) : null;
  const rooms = fp.design?.data.rooms ?? [];
  const onPlan = new Set(rooms.map(roomKey));
  const others = sums.filter(([s]) => !onPlan.has(s));
  const shown = pick ? groups.filter((g) => g.space === pick) : groups;

  return (
    <div className="lk-estview">
      <div className="row wrap" style={{ gap: 8, alignItems: 'center' }}>
        <select value={id ?? ''} onChange={(e) => setId(e.target.value)} aria-label="견적 차수" style={{ width: 'auto' }}>
          {list.map((e) => (
            <option key={e.id} value={e.id}>
              {e.no} v{e.version} · {ESTIMATE_STATUS[e.status]}
            </option>
          ))}
        </select>
        {cur && <span className="sm mut">{cur.title}</span>}
        <span className="grow" />
        {fp.list.length > 1 && fp.design && (
          <select value={fp.design.id} onChange={(e) => (fp.pick(e.target.value), setPick(null))} aria-label="평면도로 쓸 3D 시안" style={{ width: 'auto' }}>
            {fp.list.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        )}
        {id && (
          <Link className="btn sm" href={`/studio/est/${id}?from=lead`}>
            견적서 편집
          </Link>
        )}
      </div>

      {!cur ? (
        <Empty>견적을 불러오는 중이에요.</Empty>
      ) : (
        <div className="lk-estview-body">
          <div className="lk-estview-plan">
            {fp.design ? (
              <>
                <PlanSvg rooms={rooms} sums={sums} pick={pick} onPick={setPick} maxHeight={560} />
                <div className="row wrap" style={{ gap: 6 }}>
                  <button type="button" className={`chip${pick == null ? ' on' : ''}`} onClick={() => setPick(null)}>
                    전체 견적
                  </button>
                  {others.map(([s, n]) => (
                    <button key={s} type="button" className={`chip${pick === s ? ' on' : ''}`} onClick={() => setPick(pick === s ? null : s)} title="평면도에 없는 공간">
                      {s} {won(n)}
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <Empty>3D 시안을 만들면 평면도 위에서 공간별 견적을 볼 수 있어요.</Empty>
            )}
          </div>

          <aside className="lk-estview-side">
            <header className="row" style={{ gap: 8, alignItems: 'baseline' }}>
              <h3 style={{ margin: 0 }}>{pick ?? '전체 견적'}</h3>
              <span className="grow" />
              {pick && (
                <button type="button" className="btn xs ghost" onClick={() => setPick(null)}>
                  전체 보기
                </button>
              )}
            </header>
            {pick && !shown.length && <p className="sm mut">{pick}에는 아직 견적 줄이 없어요.</p>}
            {shown.map((g) => (
              <section key={g.space} className="lk-estview-grp">
                <button type="button" className="row lk-estview-head" onClick={() => setPick(pick === g.space ? null : g.space)} disabled={!!pick}>
                  <b>{g.space}</b>
                  <span className="grow" />
                  <b>{full(g.sum)}원</b>
                </button>
                {pick &&
                  g.items.map((r, i) => (
                    <div key={r.id ?? i} className="lk-estview-line">
                      <div className="row">
                        <span>{r.name}</span>
                        <span className="grow" />
                        <span>{full(lineAmount(r))}</span>
                      </div>
                      <div className="sm mut">{[r.trade, r.spec, r.qty !== 1 ? `${r.qty}${r.unit} × ${full(r.price)}` : ''].filter(Boolean).join(' · ')}</div>
                    </div>
                  ))}
              </section>
            ))}
            {!pick && t && (
              <dl className="lk-estview-sum">
                {(t.discount > 0 || t.cut > 0) && (
                  <>
                    <dt>공사금액</dt>
                    <dd>{full(t.sale)}</dd>
                  </>
                )}
                {t.discount > 0 && (
                  <>
                    <dt>할인 {cur.discountPct}%</dt>
                    <dd>-{full(t.discount)}</dd>
                  </>
                )}
                {t.cut > 0 && (
                  <>
                    <dt>단수 조정</dt>
                    <dd>-{full(t.cut)}</dd>
                  </>
                )}
                <dt>공급가</dt>
                <dd>{full(t.supply)}</dd>
                <dt>부가세</dt>
                <dd>{full(t.vat)}</dd>
                <dt className="b">합계 (부가세 포함)</dt>
                <dd className="b">{full(t.total)}원</dd>
              </dl>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}
