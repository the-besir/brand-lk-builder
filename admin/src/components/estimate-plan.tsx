'use client';

import { useEffect, useMemo, useState } from 'react';
import { inPoly, lineAmount, type DesignData, type DesignRoom } from '@the-besir/shared';
import { api } from '@the-besir/web/client';
import { DesignPlan } from './design-plan';
import { full } from './interior';

/** 손님의 3D 시안 목록 한 줄 (designs?leadId=) */
export type DesignSum = { id: string; name: string; rooms: number; estimate: { id: string; no: string; version: number } | null };
export type DesignOne = { id: string; name: string; data: DesignData };

/**
 * 견적과 이어진 평면도: 이 견적을 넣은 시안 → 같은 견적 번호의 다른 차수에 넣은 시안 → 방이 있는 가장 최근 시안.
 * 3D 시안을 볼 권한이 없거나 시안이 없으면 null (평면도 보기 버튼을 숨긴다)
 */
export function useEstimatePlan(leadId: string | undefined, estId: string, estNo: string | undefined) {
  const [list, setList] = useState<DesignSum[] | null>(null);
  const [pickId, setPickId] = useState<string | null>(null);
  const [design, setDesign] = useState<DesignOne | null>(null);

  useEffect(() => {
    if (!leadId) return;
    let off = false;
    api<DesignSum[]>(`designs?leadId=${encodeURIComponent(leadId)}`)
      .then((ds) => !off && setList(ds.filter((d) => d.rooms > 0)))
      .catch(() => !off && setList([]));
    return () => {
      off = true;
    };
  }, [leadId]);

  const auto = useMemo(() => {
    if (!list?.length) return null;
    return (list.find((d) => d.estimate?.id === estId) ?? list.find((d) => estNo && d.estimate?.no === estNo) ?? list[0]).id;
  }, [list, estId, estNo]);
  const useId = pickId && list?.some((d) => d.id === pickId) ? pickId : auto;

  useEffect(() => {
    if (!useId) return;
    let off = false;
    api<DesignOne>(`designs/${useId}`)
      .then((d) => !off && setDesign(d))
      .catch(() => !off && setDesign(null));
    return () => {
      off = true;
    };
  }, [useId]);

  return { list: list ?? [], design: design && design.id === useId ? design : null, pick: setPickId };
}

/** 견적 줄의 공간 이름 = 3D 시안 방 이름 (견적에 넣기는 앞 30자를 쓴다) */
export const roomKey = (r: DesignRoom) => r.name.slice(0, 30);

/** 고른 것(방 · 가구 · 문창)이 들어 있는 방의 공간 이름 */
function spaceOf(data: DesignData, id: string | null): string | null {
  if (!id) return null;
  const r = data.rooms.find((x) => x.id === id);
  if (r) return roomKey(r);
  const p = data.items.find((x) => x.id === id) ?? data.openings.find((x) => x.id === id);
  if (!p) return null;
  const at = data.rooms.find((x) => inPoly([p.x, p.y], x.pts)) ?? data.rooms.find((x) => x.x <= p.x && p.x <= x.x + x.w && x.y <= p.y && p.y <= x.y + x.d);
  return at ? roomKey(at) : null;
}

/**
 * 견적 · 상담 스튜디오의 평면도 그대로(문 · 창 · 가구까지), 고치지는 못한다.
 * 방(또는 그 안의 가구 · 문창)을 누르면 onPick(공간 이름). 아래 칩에 공간마다 금액, 평면도에 없는 공간도 칩으로.
 */
export function EstimatePlan({
  design,
  list,
  onDesign,
  sums,
  pick,
  onPick,
  height = 480,
}: {
  design: DesignOne;
  list: DesignSum[];
  onDesign: (id: string) => void;
  /** 공간 이름 → 금액 (줄에 나온 순서) */
  sums: [string, number][];
  pick: string | null;
  onPick: (space: string | null) => void;
  height?: number;
}) {
  const data = design.data;
  const sel = pick ? (data.rooms.find((r) => roomKey(r) === pick)?.id ?? null) : null;
  const total = sums.reduce((a, [, n]) => a + n, 0);
  const onPlan = new Set(data.rooms.map(roomKey));
  // 평면도에 있는 방 먼저(방 순서), 그다음 평면도에 없는 공간
  const sum = new Map(sums);
  const chips: [string, number, boolean][] = [
    ...data.rooms.map(roomKey).filter((k, i, a) => a.indexOf(k) === i && sum.has(k)).map((k) => [k, sum.get(k)!, true] as [string, number, boolean]),
    ...sums.filter(([s]) => !onPlan.has(s)).map(([s, n]) => [s, n, false] as [string, number, boolean]),
  ];

  return (
    <div className="lk-estplan">
      <div className="row wrap" style={{ gap: 8, alignItems: 'center' }}>
        <span className="sm mut">{list.length > 1 ? '평면도' : `평면도 · ${design.name}`}</span>
        {list.length > 1 && (
          <select value={design.id} onChange={(e) => (onDesign(e.target.value), onPick(null))} aria-label="평면도로 쓸 3D 시안" style={{ width: 'auto' }}>
            {list.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
                {d.estimate ? ` (${d.estimate.no} v${d.estimate.version})` : ''}
              </option>
            ))}
          </select>
        )}
        <span className="grow" />
        <span className="sm mut">방을 누르면 오른쪽에 그 공간 견적이 보여요</span>
      </div>
      <div style={{ margin: '8px 0', borderRadius: 12, overflow: 'hidden' }}>
        <DesignPlan data={data} selected={sel} onSelect={(id) => onPick(spaceOf(data, id))} onChange={() => undefined} readOnly height={height} roomNote={(r) => (sum.get(roomKey(r)) ? manwon(sum.get(roomKey(r))!) : null)} />
      </div>
      <div className="row wrap" style={{ gap: 6 }}>
        <button type="button" className={`chip${pick == null ? ' on' : ''}`} onClick={() => onPick(null)}>
          전체 {manwon(total)}
        </button>
        {chips.map(([s, n, on]) => (
          <button key={s} type="button" className={`chip${pick === s ? ' on' : ''}`} onClick={() => onPick(pick === s ? null : s)} title={on ? undefined : '평면도에 없는 공간'}>
            {s} {manwon(n)}
          </button>
        ))}
      </div>
    </div>
  );
}

type Line = { id?: string; name: string; trade: string; spec: string | null; unit: string; qty: number; price: number };

/** 고른 공간의 견적 (읽기 전용). 오른쪽 합계 칸 '손님이 낼 금액' 밑에 둔다 */
export function SpaceDetail({ space, lines, onClose }: { space: string; lines: Line[]; onClose: () => void }) {
  const rs = lines.filter((r) => r.name.trim());
  const sub = rs.reduce((a, r) => a + lineAmount(r), 0);
  return (
    <div className="lk-space">
      <div className="row" style={{ gap: 8, alignItems: 'baseline' }}>
        <b>{space}</b>
        <span className="sm mut">{rs.length}개</span>
        <span className="grow" />
        <b>{full(sub)}원</b>
        <button type="button" className="btn xs ghost" onClick={onClose} aria-label={`${space} 닫기`}>
          닫기
        </button>
      </div>
      {rs.length === 0 && <p className="sm mut">{space}에는 아직 견적 줄이 없어요.</p>}
      {rs.map((r, i) => (
        <div key={r.id ?? i} className="lk-space-line">
          <div className="row" style={{ gap: 8 }}>
            <span>{r.name}</span>
            <span className="grow" />
            <span>{full(lineAmount(r))}</span>
          </div>
          <div className="sm mut">{[r.trade, r.spec, r.qty !== 1 ? `${r.qty}${r.unit} × ${full(r.price)}` : ''].filter(Boolean).join(' · ')}</div>
        </div>
      ))}
    </div>
  );
}

/** 1,234만원 · 74.9만원 처럼 짧게 */
export function manwon(n: number) {
  if (n >= 10_000) {
    const man = n / 10_000;
    return `${man >= 100 ? Math.round(man).toLocaleString('ko-KR') : Math.round(man * 10) / 10}만원`;
  }
  return `${full(n)}원`;
}
