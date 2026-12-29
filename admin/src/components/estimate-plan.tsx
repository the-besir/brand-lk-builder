'use client';

import { useEffect, useMemo, useState } from 'react';
import { type DesignData, type DesignRoom } from '@the-besir/shared';
import { api } from '@the-besir/web/client';
import { full } from './interior';

/** 손님의 3D 시안 목록 한 줄 (designs?leadId=) */
type DesignSum = { id: string; name: string; rooms: number; estimate: { id: string; no: string; version: number } | null };
type DesignOne = { id: string; name: string; data: DesignData };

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

/**
 * 평면도 위에 방마다 견적 금액을 적는다. 방을 누르면 그 공간 내역만 아래에 보인다.
 * 평면도에 없는 공간(공통 · 철거 · 경비 등)은 아래 칩으로.
 */
export function EstimatePlan({
  design,
  list,
  onDesign,
  sums,
  pick,
  onPick,
}: {
  design: DesignOne;
  list: DesignSum[];
  onDesign: (id: string) => void;
  /** 공간 이름 → 금액 (줄에 나온 순서) */
  sums: [string, number][];
  pick: string | null;
  onPick: (space: string | null) => void;
}) {
  const rooms = design.data.rooms;
  const sum = new Map(sums);
  const onPlan = new Set(rooms.map(roomKey));
  const others = sums.filter(([s]) => !onPlan.has(s));
  const total = sums.reduce((a, [, n]) => a + n, 0);

  return (
    <div className="lk-estplan">
      <div className="row wrap" style={{ gap: 8, alignItems: 'center' }}>
        <span className="sm mut">
          {list.length > 1 ? '평면도' : `평면도 · ${design.name}`}
        </span>
        {list.length > 1 && (
          <select value={design.id} onChange={(e) => (onDesign(e.target.value), onPick(null))} aria-label="평면도로 쓸 3D 시안">
            {list.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
                {d.estimate ? ` (${d.estimate.no} v${d.estimate.version})` : ''}
              </option>
            ))}
          </select>
        )}
        <span className="grow" />
        <span className="sm mut">방을 누르면 그 공간 내역만 보여요</span>
      </div>
      <PlanSvg rooms={rooms} sums={sums} pick={pick} onPick={onPick} />
      <div className="row wrap" style={{ gap: 6 }}>
        <button type="button" className={`chip${pick == null ? ' on' : ''}`} onClick={() => onPick(null)}>
          전체 {full(total)}원
        </button>
        {others.map(([s, n]) => (
          <button key={s} type="button" className={`chip${pick === s ? ' on' : ''}`} onClick={() => onPick(pick === s ? null : s)} title="평면도에 없는 공간">
            {s} {full(n)}원
          </button>
        ))}
      </div>
    </div>
  );
}

/** 방마다 이름과 금액을 적은 평면도. 방을 누르면 onPick(공간 이름), 다시 누르면 null */
export function PlanSvg({ rooms, sums, pick, onPick, maxHeight = 420 }: { rooms: DesignRoom[]; sums: [string, number][]; pick: string | null; onPick: (space: string | null) => void; maxHeight?: number }) {
  const sum = new Map(sums);
  const max = Math.max(1, ...rooms.map((r) => sum.get(roomKey(r)) ?? 0));
  const xs = rooms.flatMap((r) => r.pts.map((p) => p[0]));
  const ys = rooms.flatMap((r) => r.pts.map((p) => p[1]));
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  const w = Math.max(...xs) - x0;
  const h = Math.max(...ys) - y0;
  const pad = Math.max(w, h) * 0.03;
  const fs = Math.max(w, h) / 34;

  return (
    <svg viewBox={`${x0 - pad} ${y0 - pad} ${w + pad * 2} ${h + pad * 2}`} role="img" aria-label="평면도 공간별 견적" style={{ width: '100%', maxHeight, display: 'block', margin: '8px 0' }}>
        {rooms.map((r) => {
          const k = roomKey(r);
          const n = sum.get(k) ?? 0;
          const on = pick === k;
          const cx = r.x + r.w / 2;
          const cy = r.y + r.d / 2;
          const small = Math.min(r.w, r.d) < fs * 4;
          return (
            <g key={r.id} onClick={() => onPick(on ? null : k)} style={{ cursor: 'pointer' }} role="button" aria-pressed={on} aria-label={`${r.name} ${n ? `${full(n)}원` : '견적 없음'}`}>
              <polygon
                points={r.pts.map((p) => p.join(',')).join(' ')}
                fill={on ? 'var(--acc)' : n ? 'var(--acc)' : 'var(--bg2)'}
                fillOpacity={on ? 0.45 : n ? 0.08 + 0.27 * (n / max) : 1}
                stroke={on ? 'var(--acc)' : 'var(--fg)'}
                strokeWidth={on ? fs / 4 : fs / 9}
                strokeLinejoin="round"
              />
              <text x={cx} y={cy - fs * 0.15} textAnchor="middle" fontSize={small ? fs * 0.75 : fs} fontWeight={700} fill="var(--fg)">
                {r.name}
              </text>
              <text x={cx} y={cy + fs * (small ? 0.85 : 1.15)} textAnchor="middle" fontSize={small ? fs * 0.7 : fs * 0.9} fill={n ? 'var(--fg)' : 'var(--mut)'}>
                {n ? `${won(n)}` : '견적 없음'}
              </text>
            </g>
          );
        })}
    </svg>
  );
}

/** 1,234만 · 980만 · 35만 처럼 평면도 안에 짧게 */
function won(n: number) {
  if (n >= 10_000) {
    const man = n / 10_000;
    return `${man >= 100 ? Math.round(man).toLocaleString('ko-KR') : Math.round(man * 10) / 10}만원`;
  }
  return `${full(n)}원`;
}
