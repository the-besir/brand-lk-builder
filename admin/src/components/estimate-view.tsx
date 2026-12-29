'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { ESTIMATE_STATUS, estimateExtra, estimateTotals, lineAmount } from '@the-besir/shared';
import { Empty, toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { full, type Estimate, type EstimateItem, type EstimateSummary } from './interior';
import { EstimatePlan, SpaceDetail, useEstimatePlan } from './estimate-plan';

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
        {id && (
          <Link className="btn sm" href={`/studio/est/${id}?from=lead`}>
            견적서 편집
          </Link>
        )}
      </div>

      {!cur || !t ? (
        <Empty>견적을 불러오는 중이에요.</Empty>
      ) : (
        <div className="lk-estview-body">
          <div className="lk-estview-plan">
            {fp.design ? (
              <EstimatePlan design={fp.design} list={fp.list} onDesign={fp.pick} sums={sums} pick={pick} onPick={setPick} height={520} />
            ) : (
              <Empty>3D 시안을 만들면 평면도 위에서 공간별 견적을 볼 수 있어요.</Empty>
            )}
          </div>

          <aside className="lk-estview-side">
            <div>
              <span className="sm mut">손님이 낼 금액</span>
              <div className="lk-estview-total">{full(t.total)}원</div>
            </div>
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
              <dt>부가세{x.vatIn ? ' (단가에 포함)' : ' (10%)'}</dt>
              <dd>{full(t.vat)}</dd>
            </dl>
            {pick ? (
              <SpaceDetail space={pick} lines={groups.find((g) => g.space === pick)?.items ?? []} onClose={() => setPick(null)} />
            ) : (
              <div className="lk-space">
                <div className="row">
                  <b>공간별 견적</b>
                  <span className="grow" />
                  <span className="sm mut">누르면 내역</span>
                </div>
                {groups.map((g) => (
                  <button key={g.space} type="button" className="row lk-estview-head" onClick={() => setPick(g.space)}>
                    <span>{g.space}</span>
                    <span className="grow" />
                    <span>{full(g.sum)}원</span>
                  </button>
                ))}
              </div>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}
