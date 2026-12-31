'use client';

import { useEffect, useState } from 'react';
import {
  DESIGN_DOOR_KINDS,
  DESIGN_FURNITURE,
  DESIGN_ROOM_KINDS,
  cleanDesign,
  designQty,
  itemFoot,
  labelPoint,
  type DesignData,
} from '@the-besir/shared';
import { api } from '@the-besir/web/client';
import { openingDir } from './design-plan';

/** 견적서에 싣는 3D 시안: 평면도와 캡처(실사가 있으면 실사). 캡처 모음과 같은 목록이라 실사를 만들면 바로 실린다 */
export interface EstimateDesign {
  name: string;
  data: DesignData;
  shots: { id: string; kind: 'capture' | 'render'; caption: string | null; url: string | null }[];
}

interface DesignRow {
  id: string;
  shots: number;
  updatedAt: string;
  estimate: { id: string } | null;
}

/**
 * 이 견적에 맞는 3D 시안: 이 견적과 이어진 시안 → 캡처가 있는 가장 최근 시안 → 가장 최근 시안.
 * 3D 스튜디오 권한이 없거나 시안이 없으면 null (견적서만 찍는다)
 */
export function useEstimateDesign(leadId: string | undefined, estimateId: string) {
  const [d, setD] = useState<EstimateDesign | null | undefined>(undefined);
  useEffect(() => {
    if (!leadId) return;
    let off = false;
    (async () => {
      try {
        const rows = await api<DesignRow[]>(`designs?leadId=${leadId}`);
        const byNew = [...rows].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        const pick = rows.find((r) => r.estimate?.id === estimateId) ?? byNew.find((r) => r.shots > 0) ?? byNew[0];
        if (!pick) return !off && setD(null);
        const v = await api<{ name: string; data: unknown; shots: EstimateDesign['shots'] }>(`designs/${pick.id}`);
        if (!off) setD({ name: v.name, data: cleanDesign(v.data), shots: v.shots.filter((s) => s.url) });
      } catch {
        if (!off) setD(null);
      }
    })();
    return () => {
      off = true;
    };
  }, [leadId, estimateId]);
  return d;
}

/** 캡처 이름('거실', 'AI · 호텔식 · 거실')에서 방을 찾아 방 순서대로 묶는다. 못 찾으면 '그 밖의 장면' */
export function shotsByRoom(d: EstimateDesign) {
  const names = [...new Set(d.data.rooms.map((r) => r.name.trim()).filter(Boolean))];
  const groups = new Map<string, EstimateDesign['shots']>();
  for (const s of d.shots) {
    const cap = s.caption ?? '';
    // '방'과 '안방'처럼 겹치면 긴 이름을 먼저
    const room = [...names].sort((a, b) => b.length - a.length).find((n) => cap.includes(n)) ?? '그 밖의 장면';
    groups.set(room, [...(groups.get(room) ?? []), s]);
  }
  // 캡처 모음 순서(찍은 순서)대로. '그 밖의 장면'은 맨 뒤
  return [...groups.entries()].sort((a, b) => (a[0] === '그 밖의 장면' ? 1 : 0) - (b[0] === '그 밖의 장면' ? 1 : 0));
}

/** 인쇄용 평면도 (그리기만, 손으로 고칠 수 없음). 방 · 문 · 창 · 가구와 방마다 이름 · 면적 */
export function PlanPrint({ data }: { data: DesignData }) {
  const pts = data.rooms.flatMap((r) => r.pts);
  if (!pts.length) return <p className="mut">평면이 아직 없어요.</p>;
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  const W = Math.max(...xs) - x0;
  const H = Math.max(...ys) - y0;
  const pad = Math.max(W, H) * 0.04;
  const unit = Math.max(W, H) / 100;
  const q = designQty(data);
  const area = new Map(q.rooms.map((r) => [r.id, r.floorM2]));
  return (
    <svg viewBox={`${x0 - pad} ${y0 - pad} ${W + pad * 2} ${H + pad * 2}`} className="ep-plan" role="img" aria-label="평면도">
      {data.rooms.map((r) => (
        <polygon
          key={r.id}
          points={r.pts.map((p) => p.join(',')).join(' ')}
          fill={DESIGN_ROOM_KINDS[r.kind]?.floor ?? '#ddd'}
          fillOpacity={0.28}
          stroke="#222"
          strokeWidth={unit * 0.6}
          strokeLinejoin="round"
        />
      ))}
      {data.items.map((it) => {
        const { fw, fd } = itemFoot(it);
        return (
          <rect
            key={it.id}
            x={it.x}
            y={it.y}
            width={fw}
            height={fd}
            fill="#fff"
            fillOpacity={0.7}
            stroke="#8a929e"
            strokeWidth={unit * 0.2}
          >
            <title>{DESIGN_FURNITURE[it.kind]?.label ?? ''}</title>
          </rect>
        );
      })}
      {data.openings.map((o) => {
        const [ux, uy] = openingDir(o, data.rooms);
        const a = [o.x - (ux * o.w) / 2, o.y - (uy * o.w) / 2];
        const b = [o.x + (ux * o.w) / 2, o.y + (uy * o.w) / 2];
        const door = DESIGN_DOOR_KINDS.includes(o.kind) || o.kind === 'opening';
        return (
          <g key={o.id}>
            {/* 벽을 지우고 문은 빈 칸, 창은 파란 줄 */}
            <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke="#fff" strokeWidth={unit * 1.2} />
            {!door && <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke="#4a7fc1" strokeWidth={unit * 0.5} />}
            {door && o.kind !== 'opening' && (
              <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke="#b07a45" strokeWidth={unit * 0.3} strokeDasharray={`${unit} ${unit * 0.6}`} />
            )}
          </g>
        );
      })}
      {data.rooms.map((r) => {
        const [lx, ly] = labelPoint(r.pts);
        const m2 = area.get(r.id);
        return (
          <g key={`l${r.id}`} textAnchor="middle" fontFamily="inherit">
            <text x={lx} y={ly} fontSize={unit * 2.6} fontWeight={600} fill="#111">
              {r.name}
            </text>
            {m2 ? (
              <text x={lx} y={ly + unit * 3.2} fontSize={unit * 2.1} fill="#505966">
                {m2}㎡
              </text>
            ) : null}
          </g>
        );
      })}
    </svg>
  );
}
