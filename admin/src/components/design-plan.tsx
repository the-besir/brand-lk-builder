'use client';

import { useEffect, useRef, useState } from 'react';
import {
  DESIGN_FURNITURE,
  bbox,
  itemFoot,
  resizeItem,
  snapItem,
  type DesignItem,
  type ItemEdge,
  labelPoint,
  openingOnRoom,
  roomQty,
  snapToWall,
  type DesignData,
  type DesignOpening,
  type DesignRoom,
  type Pt,
} from '@the-besir/shared';
import { useViewPose } from './design-view';

const SNAP = 50;
const snap = (v: number) => Math.round(v / SNAP) * SNAP;
type Drag =
  | { kind: 'vertex'; id: string; i: number; pts: Pt[] }
  | { kind: 'item'; id: string; mode: 'move'; sx: number; sy: number; ox: number; oy: number }
  | { kind: 'size'; id: string; edges: ItemEdge[]; sx: number; sy: number; orig: DesignItem }
  | { kind: 'opening'; id: string };

/** 문 · 창이 붙은 벽의 방향 (단위 벡터) */
export function openingDir(o: Pick<DesignOpening, 'x' | 'y' | 'w'>, rooms: DesignRoom[]): Pt {
  for (const r of rooms) {
    const at = openingOnRoom(o, r);
    if (at) {
      const a = r.pts[at.edge];
      const b = r.pts[(at.edge + 1) % r.pts.length];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
    }
  }
  return [1, 0];
}

/** 이 방의 가장 긴 변 가운데 (문 · 창 새로 놓을 자리) */
export function longestEdgeMid(r: DesignRoom): Pt {
  let best = { L: -1, p: r.pts[0] as Pt };
  r.pts.forEach((a, i) => {
    const b = r.pts[(i + 1) % r.pts.length];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L > best.L) best = { L, p: [Math.round((a[0] + b[0]) / 2), Math.round((a[1] + b[1]) / 2)] };
  });
  return best.p;
}

/**
 * 2D 평면: 문 · 창 · 가구를 끌어 옮긴다. 방은 통째로 옮기지 않는다(누르면 고르기만 — 방끼리 떨어지지 않게).
 * 3D 카메라가 있으면 그 자리 · 바라보는 쪽을 부채꼴로 그린다(ViewFan).
 * 고른 방은 꼭짓점(동그라미)을 끌어 모양을 바꾸고 — 가로 · 세로 벽은 직각을 지킨다 —, 변 가운데 '+'를 끌면 꼭짓점이 늘어난다.
 * 문 · 창은 끌면 가장 가까운 벽에 붙는다. 화면 좌표 → mm 는 SVG getScreenCTM 으로, 손가락으로도 된다(pointer 이벤트).
 */
export function DesignPlan({
  data,
  selected,
  onSelect,
  onChange,
  readOnly,
  height = 520,
}: {
  data: DesignData;
  selected: string | null;
  onSelect: (id: string | null) => void;
  onChange: (d: DesignData) => void;
  readOnly?: boolean;
  height?: number | string;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  // 끄는 동안에는 보기 범위를 고정한다(꼭짓점 · 가구를 끌 때 화면이 따라 움직이지 않게)
  const [frozen, setFrozen] = useState<[number, number, number, number] | null>(null);
  const [px, setPx] = useState<[number, number]>([600, 480]);
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setPx([el.clientWidth || 600, el.clientHeight || 480]));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const xs: number[] = [];
  const ys: number[] = [];
  for (const r of data.rooms) {
    xs.push(r.x, r.x + r.w);
    ys.push(r.y, r.y + r.d);
  }
  for (const i of data.items) {
    const { fw, fd } = itemFoot(i);
    xs.push(i.x, i.x + fw);
    ys.push(i.y, i.y + fd);
  }
  const box: [number, number, number, number] = xs.length ? [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] : [0, 0, 10000, 8000];
  const [x0, y0, x1, y1] = frozen ?? box;
  const pad = 900;
  const vb = [x0 - pad, y0 - pad, x1 - x0 + pad * 2, y1 - y0 + pad * 2];
  // 1px 이 몇 mm 인지 (viewBox 는 가로 · 세로 중 좁은 쪽에 맞춰진다)
  const k = Math.max(vb[2] / px[0], vb[3] / px[1]);

  const pt = (e: React.PointerEvent): Pt => {
    const m = svg.current!.getScreenCTM()!.inverse();
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m);
    return [p.x, p.y];
  };
  const begin = (e: React.PointerEvent, id: string, d: Drag | null) => {
    e.stopPropagation();
    onSelect(id);
    if (readOnly || !d) return;
    (e.target as Element).setPointerCapture(e.pointerId);
    setFrozen([x0, y0, x1, y1]);
    setDrag(d);
  };
  const setRoom = (id: string, patch: Partial<DesignRoom>, ops = data.openings) =>
    onChange({ ...data, openings: ops, rooms: data.rooms.map((r) => (r.id === id ? { ...r, ...patch, ...(patch.pts ? bbox(patch.pts) : {}) } : r)) });

  const move = (e: React.PointerEvent) => {
    if (!drag) return;
    const [x, y] = pt(e);
    if (drag.kind === 'vertex') {
      const n = drag.pts.length;
      const P = drag.pts;
      const nx = snap(x);
      const ny = snap(y);
      const pts = P.map((p) => [...p] as Pt);
      pts[drag.i] = [nx, ny];
      // 직각 모서리(가로 변 + 세로 변)면 붙은 두 변을 그대로 가로 · 세로로. 일직선 위 점(새로 넣은 점)은 마음대로
      const a = P[(drag.i - 1 + n) % n];
      const c = P[(drag.i + 1) % n];
      const v = P[drag.i];
      const corner = (a[1] === v[1] && c[0] === v[0]) || (a[0] === v[0] && c[1] === v[1]);
      if (corner)
        for (const j of [(drag.i - 1 + n) % n, (drag.i + 1) % n]) {
          if (P[j][1] === v[1]) pts[j] = [pts[j][0], ny];
          else if (P[j][0] === v[0]) pts[j] = [nx, pts[j][1]];
        }
      setRoom(drag.id, { pts });
    } else if (drag.kind === 'item') {
      const it = data.items.find((i) => i.id === drag.id)!;
      const next = snapItem({ ...it, x: Math.round((drag.ox + x - drag.sx) / 10) * 10, y: Math.round((drag.oy + y - drag.sy) / 10) * 10 }, data.rooms);
      onChange({ ...data, items: data.items.map((i) => (i.id === drag.id ? next : i)) });
    } else if (drag.kind === 'size') {
      // 잡은 변만 움직이고 반대쪽 변은 그대로 (10mm 단위)
      const dx = x - drag.sx;
      const dy = y - drag.sy;
      const { fw, fd } = itemFoot(drag.orig);
      let next = drag.orig;
      for (const e of drag.edges) next = resizeItem(next, e, e === 'r' ? fw + dx : e === 'l' ? fw - dx : e === 'b' ? fd + dy : fd - dy);
      onChange({ ...data, items: data.items.map((i) => (i.id === drag.id ? { ...next, id: i.id } : i)) });
    } else {
      const q = snapToWall([x, y], data.rooms);
      if (q) onChange({ ...data, openings: data.openings.map((o) => (o.id === drag.id ? { ...o, x: q[0], y: q[1] } : o)) });
    }
  };
  const end = () => {
    setDrag(null);
    setFrozen(null);
  };

  const grid = 1000;
  const gx: number[] = [];
  const gy: number[] = [];
  for (let v = Math.floor(vb[0] / grid) * grid; v < vb[0] + vb[2]; v += grid) gx.push(v);
  for (let v = Math.floor(vb[1] / grid) * grid; v < vb[1] + vb[3]; v += grid) gy.push(v);
  const sel = data.rooms.find((r) => r.id === selected);
  const selItem = data.items.find((i) => i.id === selected) ?? null;
  const m = (v: number) => `${(v / 1000).toFixed(2)}m`;

  return (
    <svg
      ref={svg}
      viewBox={vb.join(' ')}
      style={{ width: '100%', height, background: '#fbfbfa', borderRadius: 12, border: '1px solid var(--line)', touchAction: 'none', userSelect: 'none' }}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
      onPointerDown={() => onSelect(null)}
    >
      {gx.map((v) => (
        <line key={`x${v}`} x1={v} x2={v} y1={vb[1]} y2={vb[1] + vb[3]} stroke="#e7e5e0" strokeWidth={k} />
      ))}
      {gy.map((v) => (
        <line key={`y${v}`} y1={v} y2={v} x1={vb[0]} x2={vb[0] + vb[2]} stroke="#e7e5e0" strokeWidth={k} />
      ))}
      {data.rooms.map((r) => {
        const on = selected === r.id;
        return (
          <polygon
            key={r.id}
            points={r.pts.map((p) => p.join(',')).join(' ')}
            fill={r.floor.color}
            fillOpacity={0.35}
            stroke={on ? '#3b82f6' : '#4b4740'}
            strokeWidth={(on ? 4 : 3) * k}
            strokeLinejoin="round"
            style={{ cursor: 'pointer' }}
            onPointerDown={(e) => begin(e, r.id, null)}
          />
        );
      })}
      {data.rooms.map((r) => {
        const q = roomQty(r, data.openings);
        const [lx, ly] = labelPoint(r.pts);
        const big = r.w / k > 110 && r.d / k > 44;
        return (
          <g key={`l-${r.id}`} pointerEvents="none">
            {r.w / k > 34 && r.d / k > 18 && (
              <text x={lx} y={ly + (big ? -4 : 4) * k} textAnchor="middle" fontSize={13 * k} fontWeight={700} fill="#2b2925">
                {r.name}
              </text>
            )}
            {big && (
              <text x={lx} y={ly + 13 * k} textAnchor="middle" fontSize={10 * k} fill="#6b665e">
                {q.floorM2}㎡ ({q.pyeong}평)
              </text>
            )}
          </g>
        );
      })}
      {data.items.map((it) => {
        const { fw: w, fd: d } = itemFoot(it);
        const on = selected === it.id;
        // 앞면 쪽 변 (rot 0 = 아래, 90 = 왼쪽, 180 = 위, 270 = 오른쪽)
        const front: [number, number, number, number] =
          it.rot === 90 ? [it.x, it.y, it.x, it.y + d] : it.rot === 180 ? [it.x, it.y, it.x + w, it.y] : it.rot === 270 ? [it.x + w, it.y, it.x + w, it.y + d] : [it.x, it.y + d, it.x + w, it.y + d];
        const upper = DESIGN_FURNITURE[it.kind].lift > 0;
        return (
          <g key={it.id}>
            <rect
              x={it.x}
              y={it.y}
              width={w}
              height={d}
              rx={4 * k}
              fill={it.color}
              fillOpacity={upper ? 0.55 : 1}
              stroke={on ? '#3b82f6' : '#6b665e'}
              strokeWidth={(on ? 3.5 : 1.5) * k}
              strokeDasharray={upper ? `${6 * k} ${4 * k}` : undefined}
              style={{ cursor: readOnly ? 'pointer' : 'move' }}
              onPointerDown={(e) => {
                const [sx, sy] = pt(e);
                begin(e, it.id, { kind: 'item', id: it.id, mode: 'move', sx, sy, ox: it.x, oy: it.y });
              }}
            />
            <line x1={front[0]} y1={front[1]} x2={front[2]} y2={front[3]} stroke={on ? '#3b82f6' : '#3b3833'} strokeWidth={4 * k} strokeLinecap="round" pointerEvents="none" />
            {Math.min(w, d) > 30 * k && (
              <text x={it.x + w / 2} y={it.y + d / 2 + 4 * k} textAnchor="middle" fontSize={10 * k} fill="#3b3833" pointerEvents="none">
                {DESIGN_FURNITURE[it.kind].label}
              </text>
            )}
          </g>
        );
      })}
      {data.openings.map((o) => {
        const [ux, uy] = openingDir(o, data.rooms);
        const a: Pt = [o.x - (ux * o.w) / 2, o.y - (uy * o.w) / 2];
        const b: Pt = [o.x + (ux * o.w) / 2, o.y + (uy * o.w) / 2];
        const on = selected === o.id;
        const col = on ? '#3b82f6' : o.kind === 'door' ? '#8a5a2b' : o.kind === 'opening' ? '#9ca3af' : '#3a86c8';
        return (
          <g
            key={o.id}
            style={{ cursor: readOnly ? 'pointer' : 'grab' }}
            onPointerDown={(e) => begin(e, o.id, { kind: 'opening', id: o.id })}
            // 문을 두 번 누르면 열리는 쪽(방 안 ↔ 밖)을 바꾼다
            onDoubleClick={() => !readOnly && o.kind === 'door' && onChange({ ...data, openings: data.openings.map((x) => (x.id === o.id ? { ...x, swing: !x.swing } : x)) })}
          >
            {/* 벽을 지우는 흰 띠 + 표시 */}
            <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke="#fbfbfa" strokeWidth={9 * k} />
            {o.kind === 'door' ? (
              (() => {
                // 경첩(H)에서 문짝이 벽에 직각으로 열려 있고(T), 반대 끝(E)까지 호. swing 은 벽 반대편, hinge 는 경첩 끝 바꾸기
                const [H, E] = o.hinge ? [b, a] : [a, b];
                const sg = o.swing ? -1 : 1;
                const T: Pt = [H[0] - uy * o.w * sg, H[1] + ux * o.w * sg];
                const cross = (T[0] - H[0]) * (E[1] - H[1]) - (T[1] - H[1]) * (E[0] - H[0]);
                return (
                  <>
                    <line x1={H[0]} y1={H[1]} x2={T[0]} y2={T[1]} stroke={col} strokeWidth={2.5 * k} />
                    <path d={`M ${T[0]} ${T[1]} A ${o.w} ${o.w} 0 0 ${cross > 0 ? 1 : 0} ${E[0]} ${E[1]}`} fill="none" stroke={col} strokeWidth={1.2 * k} strokeDasharray={`${4 * k} ${3 * k}`} />
                  </>
                );
              })()
            ) : o.kind === 'opening' ? (
              <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={col} strokeWidth={2 * k} strokeDasharray={`${5 * k} ${4 * k}`} />
            ) : (
              <>
                <line x1={a[0] - uy * 3 * k} y1={a[1] + ux * 3 * k} x2={b[0] - uy * 3 * k} y2={b[1] + ux * 3 * k} stroke={col} strokeWidth={2 * k} />
                <line x1={a[0] + uy * 3 * k} y1={a[1] - ux * 3 * k} x2={b[0] + uy * 3 * k} y2={b[1] - ux * 3 * k} stroke={col} strokeWidth={2 * k} />
              </>
            )}
            {/* 잡기 쉬운 투명 띠 */}
            <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke="transparent" strokeWidth={18 * k} />
          </g>
        );
      })}
      {sel && (
        <g>
          {/* 변 길이 */}
          {sel.pts.map((p, i) => {
            const q = sel.pts[(i + 1) % sel.pts.length];
            const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
            if (L / k < 40) return null;
            const ux = (q[0] - p[0]) / L;
            const uy = (q[1] - p[1]) / L;
            const mx = (p[0] + q[0]) / 2 - uy * 14 * k;
            const my = (p[1] + q[1]) / 2 + ux * 14 * k;
            return (
              <text key={`len${i}`} x={mx} y={my + 4 * k} textAnchor="middle" fontSize={10 * k} fill="#1d4ed8" pointerEvents="none">
                {m(L)}
              </text>
            );
          })}
          {!readOnly &&
            sel.pts.map((p, i) => {
              const q = sel.pts[(i + 1) % sel.pts.length];
              const mid: Pt = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
              const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
              return (
                <g key={`h${i}`}>
                  {L / k > 70 && (
                    <g
                      style={{ cursor: 'copy' }}
                      onPointerDown={(e) => {
                        // 변 가운데에 꼭짓점을 넣고 바로 끈다
                        const pts = [...sel.pts];
                        pts.splice(i + 1, 0, [snap(mid[0]), snap(mid[1])]);
                        setRoom(sel.id, { pts });
                        begin(e, sel.id, { kind: 'vertex', id: sel.id, i: i + 1, pts });
                      }}
                    >
                      <circle cx={mid[0]} cy={mid[1]} r={8 * k} fill="#fff" stroke="#3b82f6" strokeWidth={1.5 * k} />
                      <text x={mid[0]} y={mid[1] + 4 * k} textAnchor="middle" fontSize={12 * k} fill="#3b82f6" pointerEvents="none">
                        +
                      </text>
                    </g>
                  )}
                  <circle
                    cx={p[0]}
                    cy={p[1]}
                    r={8 * k}
                    fill="#3b82f6"
                    stroke="#fff"
                    strokeWidth={2 * k}
                    style={{ cursor: 'grab' }}
                    onPointerDown={(e) => begin(e, sel.id, { kind: 'vertex', id: sel.id, i, pts: sel.pts })}
                    onDoubleClick={() => sel.pts.length > 3 && setRoom(sel.id, { pts: sel.pts.filter((_, j) => j !== i) })}
                  />
                </g>
              );
            })}
        </g>
      )}
      {selItem && <ItemSize it={selItem} k={k} readOnly={readOnly} grab={(e, edges) => {
        const [sx, sy] = pt(e);
        begin(e, selItem.id, { kind: 'size', id: selItem.id, edges, sx, sy, orig: selItem });
      }} />}
      <ViewFan k={k} />
    </svg>
  );
}

/**
 * 3D 에서 지금 보고 있는 자리(점)와 방향 · 화각(부채꼴). 위에서 똑바로 내려다볼 때는 점만.
 * 걷기 보기면 진하게, 바깥에서 둘러볼 때는 옅게. 3D 가 그릴 때마다 이것만 다시 그린다.
 */
function ViewFan({ k }: { k: number }) {
  const v = useViewPose();
  if (!v) return null;
  const R = Math.max(1600, 80 * k);
  const c = v.walking ? '#2563eb' : '#64748b';
  const base = Math.atan2(v.dy, v.dx);
  const half = Math.min(v.fov, Math.PI * 0.95) / 2;
  const a = [v.x + R * Math.cos(base - half), v.y + R * Math.sin(base - half)];
  const b = [v.x + R * Math.cos(base + half), v.y + R * Math.sin(base + half)];
  const dir = v.dx || v.dy;
  return (
    <g pointerEvents="none">
      <defs>
        <radialGradient id="view-fan" gradientUnits="userSpaceOnUse" cx={v.x} cy={v.y} r={R}>
          <stop offset="0" stopColor={c} stopOpacity={v.walking ? 0.5 : 0.35} />
          <stop offset="1" stopColor={c} stopOpacity={0} />
        </radialGradient>
      </defs>
      {dir ? <path d={`M ${v.x} ${v.y} L ${a[0]} ${a[1]} A ${R} ${R} 0 0 1 ${b[0]} ${b[1]} Z`} fill="url(#view-fan)" /> : null}
      <circle cx={v.x} cy={v.y} r={9 * k} fill={c} stroke="#fff" strokeWidth={3 * k} />
      {dir ? <line x1={v.x} y1={v.y} x2={v.x + v.dx * 18 * k} y2={v.y + v.dy * 18 * k} stroke="#fff" strokeWidth={2.5 * k} strokeLinecap="round" /> : null}
    </g>
  );
}

/**
 * 고른 가구: 바깥에 치수선(폭 · 깊이 cm, 높이는 아래 글자)과 손잡이(네 변 가운데 · 오른쪽 아래 모서리).
 * 손잡이를 끌면 그 변만 움직이고 반대쪽은 그대로. 다른 가구에 가리지 않게 맨 위에 그린다.
 */
function ItemSize({ it, k, readOnly, grab }: { it: DesignItem; k: number; readOnly?: boolean; grab: (e: React.PointerEvent, edges: ItemEdge[]) => void }) {
  const { fw: w, fd: d } = itemFoot(it);
  const off = 36 * k;
  const cm = (v: number) => `${Math.round(v / 10)}`;
  const tag = (x: number, y: number, t: string, rot = 0) => (
    <g transform={`translate(${x} ${y}) rotate(${rot})`} pointerEvents="none">
      <rect x={-(t.length * 3.6 + 6) * k} y={-8 * k} width={(t.length * 7.2 + 12) * k} height={16 * k} rx={4 * k} fill="#3b82f6" />
      <text x={0} y={4 * k} textAnchor="middle" fontSize={11 * k} fontWeight={700} fill="#fff">
        {t}
      </text>
    </g>
  );
  const tick = 6 * k;
  const line = { stroke: '#3b82f6', strokeWidth: 1.4 * k, pointerEvents: 'none' as const };
  // 손잡이는 가구 테두리 바깥에 둔다 (작은 가구도 몸통을 잡아 옮길 수 있게)
  const o = 10 * k;
  const handles: { edges: ItemEdge[]; x: number; y: number; cursor: string }[] = [
    { edges: ['l'], x: it.x - o, y: it.y + d / 2, cursor: 'ew-resize' },
    { edges: ['r'], x: it.x + w + o, y: it.y + d / 2, cursor: 'ew-resize' },
    { edges: ['t'], x: it.x + w / 2, y: it.y - o, cursor: 'ns-resize' },
    { edges: ['b'], x: it.x + w / 2, y: it.y + d + o, cursor: 'ns-resize' },
    { edges: ['r', 'b'], x: it.x + w + o, y: it.y + d + o, cursor: 'nwse-resize' },
  ];
  return (
    <g>
      {/* 폭: 위쪽 */}
      <line x1={it.x} y1={it.y - off} x2={it.x + w} y2={it.y - off} {...line} />
      <line x1={it.x} y1={it.y - off - tick} x2={it.x} y2={it.y - off + tick} {...line} />
      <line x1={it.x + w} y1={it.y - off - tick} x2={it.x + w} y2={it.y - off + tick} {...line} />
      {tag(it.x + w / 2, it.y - off, `${cm(w)}cm`)}
      {/* 깊이: 왼쪽 */}
      <line x1={it.x - off} y1={it.y} x2={it.x - off} y2={it.y + d} {...line} />
      <line x1={it.x - off - tick} y1={it.y} x2={it.x - off + tick} y2={it.y} {...line} />
      <line x1={it.x - off - tick} y1={it.y + d} x2={it.x - off + tick} y2={it.y + d} {...line} />
      {tag(it.x - off, it.y + d / 2, `${cm(d)}cm`, -90)}
      {/* 높이 */}
      {tag(it.x + w / 2, it.y + d + off, `높이 ${cm(it.h)}cm`)}
      {!readOnly &&
        handles.map((h) => (
          <rect
            key={h.edges.join('')}
            x={h.x - 6 * k}
            y={h.y - 6 * k}
            width={12 * k}
            height={12 * k}
            rx={h.edges.length > 1 ? 3 * k : 6 * k}
            fill="#fff"
            stroke="#3b82f6"
            strokeWidth={2.5 * k}
            style={{ cursor: h.cursor }}
            onPointerDown={(e) => grab(e, h.edges)}
          />
        ))}
    </g>
  );
}
