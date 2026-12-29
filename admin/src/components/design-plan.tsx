'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useViewPose } from './design-view';
import {
  panoSpotList,
  designQty,
  DESIGN_FURNITURE,
  DESIGN_OPENINGS,
  isDoorKind,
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

const SNAP = 50;
const snap = (v: number) => Math.round(v / SNAP) * SNAP;
type Drag =
  | { kind: 'vertex'; id: string; i: number; pts: Pt[] }
  | { kind: 'edge'; id: string; i: number; sx: number; sy: number; rooms: DesignRoom[]; ops: DesignOpening[] }
  | { kind: 'item'; id: string; mode: 'move'; sx: number; sy: number; ox: number; oy: number; cx: number; cy: number; moved?: boolean }
  | { kind: 'size'; id: string; edges: ItemEdge[]; sx: number; sy: number; orig: DesignItem }
  | { kind: 'opening'; id: string }
  | { kind: 'owidth'; id: string; fixed: Pt; u: Pt };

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
 * 고른 방은 벽을 끌어 크기를 바꾸고(같은 줄의 옆 방 벽 · 문 · 창도 같이), 꼭짓점(동그라미)을 끌어 모양을 바꾸고 — 가로 · 세로 벽은 직각을 지킨다 —, 변 가운데 '+'를 끌면 꼭짓점이 늘어난다.
 * 문 · 창은 끌면 가장 가까운 벽에 붙는다. 화면 좌표 → mm 는 SVG getScreenCTM 으로, 손가락으로도 된다(pointer 이벤트).
 */
export function DesignPlan({
  data,
  selected,
  onSelect,
  onChange,
  readOnly,
  height = 520,
  mini,
  roomNote,
}: {
  data: DesignData;
  selected: string | null;
  onSelect: (id: string | null) => void;
  onChange: (d: DesignData) => void;
  readOnly?: boolean;
  height?: number | string;
  /** 3D 구석의 작은 평면도: 만질 수 없고, 버튼 · 고른 것 표시 대신 3D 에서 지금 서 있는 자리 · 바라보는 쪽을 그린다 */
  mini?: boolean;
  /**
   * 견적 보기: 방 이름 밑에 면적 대신 이 글자(예: 견적 금액)를 적는다.
   * 주면 확대 · 축소 · 화면 옮기기 · 변 길이 · 집 면적도 감춘다(늘 집 전체가 보인다)
   */
  roomNote?: (r: DesignRoom) => string | null;
}) {
  const fixed = !!roomNote;
  const svg = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  // 끄는 동안에는 보기 범위를 고정한다(꼭짓점 · 가구를 끌 때 화면이 따라 움직이지 않게)
  const [frozen, setFrozen] = useState<[number, number, number, number] | null>(null);
  const [px, setPx] = useState<[number, number]>([600, 480]);
  /** 확대해서 보는 범위 (가운데 · 너비 · 높이 mm). null 이면 집 전체에 맞춤 */
  const [view, setView] = useState<{ cx: number; cy: number; w: number; h: number } | null>(null);
  /** 빈 곳 · 방을 끌어 화면 옮기기 (안 움직이고 떼면 고르기) */
  const pan = useRef<{ sx: number; sy: number; cx: number; cy: number; w: number; h: number; k: number; moved: boolean; id: string | null } | null>(null);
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
  const fit = [x0 - pad, y0 - pad, x1 - x0 + pad * 2, y1 - y0 + pad * 2];
  const vb = view ? [view.cx - view.w / 2, view.cy - view.h / 2, view.w, view.h] : fit;
  // 1px 이 몇 mm 인지 (viewBox 는 가로 · 세로 중 좁은 쪽에 맞춰진다)
  const k = Math.max(vb[2] / px[0], vb[3] / px[1]);

  const pt = (e: React.PointerEvent): Pt => {
    const m = svg.current!.getScreenCTM()!.inverse();
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m);
    return [p.x, p.y];
  };
  /** 지금 화면이 보여 주는 범위 (viewBox 가 화면 비율과 달라도 실제로 보이는 만큼) */
  const shown = () => ({ cx: vb[0] + vb[2] / 2, cy: vb[1] + vb[3] / 2, w: px[0] * k, h: px[1] * k });
  /** 화면 점(mm) 기준 f 배 확대 (f < 1 이면 축소). 너무 작게(1.5m) · 너무 크게(집 전체의 1.5배)는 막는다 */
  const zoomAt = (f: number, at?: Pt) => {
    const v = shown();
    const maxW = Math.max(fit[2] / px[0], fit[3] / px[1]) * px[0] * 1.5;
    const w = Math.min(maxW, Math.max(1500, v.w / f));
    const g = w / v.w;
    const [ax, ay] = at ?? [v.cx, v.cy];
    setView({ cx: ax + (v.cx - ax) * g, cy: ay + (v.cy - ay) * g, w, h: v.h * g });
  };
  const zoomRef = useRef(zoomAt);
  const fixedRef = useRef(fixed);
  fixedRef.current = fixed;
  zoomRef.current = zoomAt;
  // 휠 · 트랙패드 두 손가락(집기)으로 커서 자리 기준 확대 · 축소 (페이지는 안 움직이게 passive 끔)
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (fixedRef.current) return;
      e.preventDefault();
      const m = el.getScreenCTM()?.inverse();
      if (!m) return;
      const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m);
      const d = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      zoomRef.current(Math.exp(-d * (e.ctrlKey ? 0.01 : 0.0012)), [p.x, p.y]);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);
  const startPan = (e: React.PointerEvent, id: string | null) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    svg.current?.setPointerCapture(e.pointerId);
    pan.current = { sx: e.clientX, sy: e.clientY, ...shown(), k, moved: false, id };
  };
  const begin = (e: React.PointerEvent, id: string, d: Drag | null) => {
    // 방은 눌러서 바로 고르지 않고, 끌면 화면 옮기기 · 그냥 떼면 고르기
    if (!d) return startPan(e, id);
    e.stopPropagation();
    onSelect(id);
    if (readOnly) return;
    (e.target as Element).setPointerCapture(e.pointerId);
    setFrozen([x0, y0, x1, y1]);
    setDrag(d);
  };
  const setRoom = (id: string, patch: Partial<DesignRoom>, ops = data.openings) =>
    onChange({ ...data, openings: ops, rooms: data.rooms.map((r) => (r.id === id ? { ...r, ...patch, ...(patch.pts ? bbox(patch.pts) : {}) } : r)) });

  const move = (e: React.PointerEvent) => {
    const P = pan.current;
    if (P) {
      const dx = e.clientX - P.sx;
      const dy = e.clientY - P.sy;
      if (!P.moved && Math.hypot(dx, dy) < 4) return;
      P.moved = true;
      if (fixed) return;
      setView({ cx: P.cx - dx * P.k, cy: P.cy - dy * P.k, w: P.w, h: P.h });
      return;
    }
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
    } else if (drag.kind === 'edge') {
      // 벽 하나를 그 벽에 직각 방향으로 민다. 같은 줄에 붙은 옆 방 벽 · 그 벽의 문 · 창도 같이 (방끼리 안 떨어지게)
      const r0 = drag.rooms.find((r) => r.id === drag.id)!;
      const a = r0.pts[drag.i];
      const b = r0.pts[(drag.i + 1) % r0.pts.length];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const nx = -(b[1] - a[1]) / L;
      const ny = (b[0] - a[0]) / L;
      const t = snap((x - drag.sx) * nx + (y - drag.sy) * ny);
      const dx = Math.round(nx * t);
      const dy = Math.round(ny * t);
      // 끄는 벽 위(같은 줄 · 두 끝 사이)에 있는 점만
      const onLine = (p: Pt) => {
        const along = (p[0] - a[0]) * ny - (p[1] - a[1]) * nx;
        return Math.abs((p[0] - a[0]) * nx + (p[1] - a[1]) * ny) < 2 && along > -2 && along < L + 2;
      };
      const rooms = drag.rooms.map((r) => {
        if (r.id === drag.id) {
          const pts = r.pts.map((p, j) => (j === drag.i || j === (drag.i + 1) % r.pts.length ? ([p[0] + dx, p[1] + dy] as Pt) : p));
          return { ...r, pts, ...bbox(pts) };
        }
        // 옆 방: 끄는 벽 안에 다 들어오는 변만 같이 민다 (더 긴 벽은 그대로 — 다른 방까지 끌려가지 않게)
        const hit = new Set<number>();
        r.pts.forEach((p, j) => {
          const q = r.pts[(j + 1) % r.pts.length];
          if (onLine(p) && onLine(q)) hit.add(j).add((j + 1) % r.pts.length);
        });
        if (!hit.size) return r;
        const pts = r.pts.map((p, j) => (hit.has(j) ? ([p[0] + dx, p[1] + dy] as Pt) : p));
        return { ...r, pts, ...bbox(pts) };
      });
      const ops = drag.ops.map((o) => (onLine([o.x, o.y]) ? { ...o, x: o.x + dx, y: o.y + dy } : o));
      onChange({ ...data, rooms, openings: ops });
    } else if (drag.kind === 'item') {
      // 누르기만 했을 때 손떨림(몇 px)으로 가구가 몇 mm 움직여 편집으로 잡히지 않게: 4px 넘게 끌어야 옮기기 시작
      if (!drag.moved && Math.hypot(e.clientX - drag.cx, e.clientY - drag.cy) < 4) return;
      drag.moved = true;
      const it = data.items.find((i) => i.id === drag.id)!;
      const next = snapItem({ ...it, x: Math.round((drag.ox + x - drag.sx) / 10) * 10, y: Math.round((drag.oy + y - drag.sy) / 10) * 10 }, data.rooms);
      // 자리가 그대로면 바꾸지 않는다 (바뀐 것으로 치면 3D 빛을 다시 굽는다)
      if (next.x === it.x && next.y === it.y) return;
      onChange({ ...data, items: data.items.map((i) => (i.id === drag.id ? next : i)) });
    } else if (drag.kind === 'size') {
      // 잡은 변만 움직이고 반대쪽 변은 그대로 (10mm 단위)
      const dx = x - drag.sx;
      const dy = y - drag.sy;
      const { fw, fd } = itemFoot(drag.orig);
      let next = drag.orig;
      for (const e of drag.edges) next = resizeItem(next, e, e === 'r' ? fw + dx : e === 'l' ? fw - dx : e === 'b' ? fd + dy : fd - dy);
      onChange({ ...data, items: data.items.map((i) => (i.id === drag.id ? { ...next, id: i.id } : i)) });
    } else if (drag.kind === 'owidth') {
      // 문 · 창 한쪽 끝을 끌어 폭 바꾸기 (반대쪽 끝은 그대로, 10mm 단위, 30cm ~ 6m)
      const t = (x - drag.fixed[0]) * drag.u[0] + (y - drag.fixed[1]) * drag.u[1];
      const w = Math.min(6000, Math.max(300, Math.round(t / 10) * 10));
      const c: Pt = [Math.round(drag.fixed[0] + (drag.u[0] * w) / 2), Math.round(drag.fixed[1] + (drag.u[1] * w) / 2)];
      onChange({ ...data, openings: data.openings.map((o) => (o.id === drag.id ? { ...o, w, x: c[0], y: c[1] } : o)) });
    } else {
      const q = snapToWall([x, y], data.rooms);
      if (q) onChange({ ...data, openings: data.openings.map((o) => (o.id === drag.id ? { ...o, x: q[0], y: q[1] } : o)) });
    }
  };
  const end = () => {
    const P = pan.current;
    if (P) {
      pan.current = null;
      if (!P.moved) onSelect(P.id);
      return;
    }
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
    <div style={{ position: 'relative', height, pointerEvents: mini ? 'none' : undefined }}>
      <svg
        ref={svg}
        viewBox={vb.join(' ')}
        style={{ display: 'block', width: '100%', height: '100%', background: '#fbfbfa', borderRadius: 20, border: '1px solid var(--line)', touchAction: 'none', userSelect: 'none' }}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
        onPointerDown={(e) => startPan(e, null)}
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
              fill={on ? '#47803e' : r.floor.color}
              fillOpacity={on ? 0.16 : 0.35}
              stroke={on ? '#2f5d2a' : '#4b4740'}
              strokeWidth={(on ? 5 : 3) * k}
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
                <text x={lx} y={ly + (big ? -4 : 4) * k} textAnchor="middle" fontSize={13 * k} fontWeight={700} fill={selected === r.id ? '#234720' : '#2b2925'}>
                  {r.name}
                </text>
              )}
              {roomNote
                ? r.w / k > 34 &&
                  r.d / k > 18 && (
                    <text x={lx} y={ly + (big ? 13 : 18) * k} textAnchor="middle" fontSize={11 * k} fontWeight={600} fill={roomNote(r) ? '#234720' : '#9a958c'}>
                      {roomNote(r) ?? '견적 없음'}
                    </text>
                  )
                : big && (
                    <text x={lx} y={ly + 13 * k} textAnchor="middle" fontSize={10 * k} fill="#6b665e">
                      {q.floorM2}㎡ ({q.pyeong}평)
                    </text>
                  )}
            </g>
          );
        })}
        {/* 벽 잡기: 어느 방이든 벽을 끌면 그 방을 고르고 벽이 직각으로 밀려 크기가 바뀐다 (고른 방 벽이 맨 위) */}
        {!readOnly &&
          [...data.rooms.filter((r) => r.id !== selected), ...data.rooms.filter((r) => r.id === selected)].map((r) =>
            r.pts.map((p, i) => {
              const q = r.pts[(i + 1) % r.pts.length];
              const cur = p[1] === q[1] ? 'ns-resize' : p[0] === q[0] ? 'ew-resize' : 'move';
              return (
                <line
                  key={`e${r.id}-${i}`}
                  x1={p[0]}
                  y1={p[1]}
                  x2={q[0]}
                  y2={q[1]}
                  stroke="transparent"
                  strokeWidth={10 * k}
                  style={{ cursor: cur }}
                  onPointerDown={(e) => {
                    const [sx, sy] = pt(e);
                    begin(e, r.id, { kind: 'edge', id: r.id, i, sx, sy, rooms: data.rooms, ops: data.openings });
                  }}
                />
              );
            }),
          )}
        {data.items.map((it) => {
          const { fw: w, fd: d } = itemFoot(it);
          const on = selected === it.id;
          // 앞면 쪽 변 (rot 0 = 아래, 90 = 왼쪽, 180 = 위, 270 = 오른쪽)
          const front: [number, number, number, number] =
            it.rot === 90 ? [it.x, it.y, it.x, it.y + d] : it.rot === 180 ? [it.x, it.y, it.x + w, it.y] : it.rot === 270 ? [it.x + w, it.y, it.x + w, it.y + d] : [it.x, it.y + d, it.x + w, it.y + d];
          const upper = DESIGN_FURNITURE[it.kind].lift > 0;
          return (
            <g key={it.id}>
              {on && <rect x={it.x - 5 * k} y={it.y - 5 * k} width={w + 10 * k} height={d + 10 * k} rx={7 * k} fill="#47803e" fillOpacity={0.12} stroke="#47803e" strokeOpacity={0.45} strokeWidth={6 * k} pointerEvents="none" />}
              <rect
                x={it.x}
                y={it.y}
                width={w}
                height={d}
                rx={4 * k}
                fill={it.color}
                fillOpacity={upper ? 0.55 : 1}
                stroke={on ? '#47803e' : '#6b665e'}
                strokeWidth={(on ? 3.5 : 1.5) * k}
                strokeDasharray={upper ? `${6 * k} ${4 * k}` : undefined}
                style={{ cursor: readOnly ? 'pointer' : 'move' }}
                onPointerDown={(e) => {
                  const [sx, sy] = pt(e);
                  begin(e, it.id, { kind: 'item', id: it.id, mode: 'move', sx, sy, ox: it.x, oy: it.y, cx: e.clientX, cy: e.clientY });
                }}
              />
              <line x1={front[0]} y1={front[1]} x2={front[2]} y2={front[3]} stroke={on ? '#47803e' : '#3b3833'} strokeWidth={4 * k} strokeLinecap="round" pointerEvents="none" />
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
          const door = isDoorKind(o.kind);
          const col = on ? '#47803e' : o.kind === 'entry' ? '#3f444b' : door ? '#8a5a2b' : o.kind === 'opening' ? '#9ca3af' : '#3a86c8';
          return (
            <g
              key={o.id}
              style={{ cursor: readOnly ? 'pointer' : 'grab' }}
              onPointerDown={(e) => begin(e, o.id, { kind: 'opening', id: o.id })}
              // 문을 두 번 누르면 열리는 쪽(방 안 ↔ 밖)을 바꾼다
              onDoubleClick={() => !readOnly && door && onChange({ ...data, openings: data.openings.map((x) => (x.id === o.id ? { ...x, swing: !x.swing } : x)) })}
            >
              {on && <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke="#47803e" strokeOpacity={0.3} strokeWidth={22 * k} strokeLinecap="round" />}
              {/* 벽을 지우는 흰 띠 + 표시 */}
              <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke="#fbfbfa" strokeWidth={9 * k} />
              {o.kind === 'double' ? (
                (() => {
                  // 양쪽 여닫이: 두 끝에서 가운데로 반 폭 문짝 두 개
                  const sg = o.swing ? -1 : 1;
                  const mid: Pt = [o.x, o.y];
                  const r = o.w / 2;
                  return ([
                    [a, mid],
                    [b, mid],
                  ] as [Pt, Pt][]).map(([H, E], j) => {
                    const T: Pt = [H[0] - uy * r * sg, H[1] + ux * r * sg];
                    const cross = (T[0] - H[0]) * (E[1] - H[1]) - (T[1] - H[1]) * (E[0] - H[0]);
                    return (
                      <g key={j}>
                        <line x1={H[0]} y1={H[1]} x2={T[0]} y2={T[1]} stroke={col} strokeWidth={2.5 * k} />
                        <path d={`M ${T[0]} ${T[1]} A ${r} ${r} 0 0 ${cross > 0 ? 1 : 0} ${E[0]} ${E[1]}`} fill="none" stroke={col} strokeWidth={1.2 * k} strokeDasharray={`${4 * k} ${3 * k}`} />
                      </g>
                    );
                  });
                })()
              ) : o.kind === 'sliding' ? (
                (() => {
                  // 미닫이: 벽 한쪽 면에 붙은 문짝(조금 더 길게) + 여는 방향 화살표
                  const sg = o.swing ? -1 : 1;
                  const off = 110;
                  const nx = -uy * sg * off;
                  const ny = ux * sg * off;
                  const dir = o.hinge ? -1 : 1;
                  const ax = o.x + nx + ux * dir * o.w * 0.25;
                  const ay = o.y + ny + uy * dir * o.w * 0.25;
                  const hx = ux * dir * 9 * k;
                  const hy = uy * dir * 9 * k;
                  return (
                    <>
                      <line x1={a[0] - ux * 30 + nx} y1={a[1] - uy * 30 + ny} x2={b[0] + ux * 30 + nx} y2={b[1] + uy * 30 + ny} stroke={col} strokeWidth={4 * k} strokeLinecap="round" />
                      <line x1={ax - hx * 2} y1={ay - hy * 2} x2={ax + hx} y2={ay + hy} stroke={col} strokeWidth={1.4 * k} />
                      <path d={`M ${ax + hx} ${ay + hy} L ${ax - hy * 0.6} ${ay + hx * 0.6} M ${ax + hx} ${ay + hy} L ${ax + hy * 0.6} ${ay - hx * 0.6}`} stroke={col} strokeWidth={1.4 * k} fill="none" />
                    </>
                  );
                })()
              ) : o.kind === 'folding' ? (
                (() => {
                  // 폴딩: 접힌 문짝 지그재그 (여는 쪽으로)
                  const sg = o.swing ? -1 : 1;
                  const n = Math.max(2, Math.round(o.w / 600 / 2) * 2);
                  const amp = (o.w / n) * 0.4;
                  const [H, E] = o.hinge ? [b, a] : [a, b];
                  const pts = Array.from({ length: n + 1 }, (_, i) => {
                    const t = i / n;
                    const z = i % 2 ? amp : 0;
                    return `${H[0] + (E[0] - H[0]) * t - uy * z * sg},${H[1] + (E[1] - H[1]) * t + ux * z * sg}`;
                  });
                  return <polyline points={pts.join(' ')} fill="none" stroke={col} strokeWidth={2.2 * k} strokeLinejoin="round" />;
                })()
              ) : door ? (
                (() => {
                  // 경첩(H)에서 문짝이 벽에 직각으로 열려 있고(T), 반대 끝(E)까지 호. swing 은 벽 반대편, hinge 는 경첩 끝 바꾸기
                  const [H, E] = o.hinge ? [b, a] : [a, b];
                  const sg = o.swing ? -1 : 1;
                  const T: Pt = [H[0] - uy * o.w * sg, H[1] + ux * o.w * sg];
                  const cross = (T[0] - H[0]) * (E[1] - H[1]) - (T[1] - H[1]) * (E[0] - H[0]);
                  return (
                    <>
                      <line x1={H[0]} y1={H[1]} x2={T[0]} y2={T[1]} stroke={col} strokeWidth={(o.kind === 'entry' ? 4 : 2.5) * k} />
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
        {(() => {
          const o = data.openings.find((x) => x.id === selected);
          if (!o) return null;
          const [ux, uy] = openingDir(o, data.rooms);
          const a: Pt = [o.x - (ux * o.w) / 2, o.y - (uy * o.w) / 2];
          const b: Pt = [o.x + (ux * o.w) / 2, o.y + (uy * o.w) / 2];
          const t = `${Math.round(o.w / 10)}cm`;
          const tx = o.x + uy * 22 * k;
          const ty = o.y - ux * 22 * k;
          const cur = Math.abs(ux) > Math.abs(uy) ? 'ew-resize' : 'ns-resize';
          return (
            <g>
              <g transform={`translate(${tx} ${ty})`} pointerEvents="none">
                <rect x={-(t.length * 3.6 + 6) * k} y={-8 * k} width={(t.length * 7.2 + 12) * k} height={16 * k} rx={4 * k} fill="#47803e" />
                <text x={0} y={4 * k} textAnchor="middle" fontSize={11 * k} fontWeight={700} fill="#fff">
                  {t}
                </text>
              </g>
              {!readOnly &&
                ([
                  [a, b, [-ux, -uy]],
                  [b, a, [ux, uy]],
                ] as [Pt, Pt, Pt][]).map(([end, fixed, u], j) => (
                  <circle
                    key={j}
                    cx={end[0]}
                    cy={end[1]}
                    r={5 * k}
                    fill="#fff"
                    stroke="#47803e"
                    strokeWidth={1.8 * k}
                    style={{ cursor: cur }}
                    onPointerDown={(e) => begin(e, o.id, { kind: 'owidth', id: o.id, fixed, u })}
                  />
                ))}
            </g>
          );
        })()}
        {sel && !fixed && (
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
                <text key={`len${i}`} x={mx} y={my + 4 * k} textAnchor="middle" fontSize={10 * k} fill="#234720" pointerEvents="none">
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
                        <circle cx={mid[0]} cy={mid[1]} r={5 * k} fill="#fff" stroke="#47803e" strokeWidth={1.2 * k} />
                        <text x={mid[0]} y={mid[1] + 3 * k} textAnchor="middle" fontSize={9 * k} fontWeight={700} fill="#47803e" pointerEvents="none">
                          +
                        </text>
                      </g>
                    )}
                    <circle
                      cx={p[0]}
                      cy={p[1]}
                      r={5 * k}
                      fill="#47803e"
                      stroke="#fff"
                      strokeWidth={1.5 * k}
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
        {mini && <SpotDots data={data} k={k} />}
        {mini && <ViewFan k={k} />}
      </svg>
      {/* 왼쪽 위: 평면도 정보 (집 면적 · 방 종류별 개수 · 가구) */}
      {!mini && !fixed && data.rooms.length > 0 && <PlanInfo data={data} />}
      {/* 오른쪽 위: 지금 고른 것 */}
      {!mini && (() => {
        const op = data.openings.find((o) => o.id === selected);
        const what = sel ? `방 · ${sel.name}` : selItem ? `가구 · ${DESIGN_FURNITURE[selItem.kind].label}` : op ? DESIGN_OPENINGS[op.kind].label : null;
        if (!what) return null;
        const tip = sel ? '벽을 끌면 크기, 점을 끌면 모양' : selItem ? '끌어서 옮기기, 바깥 점으로 크기' : '벽을 따라 끌어 옮기기, 양 끝 점으로 폭';
        return (
          <div style={{ position: 'absolute', right: 10, top: 10, display: 'flex', alignItems: 'center', gap: 8, padding: '6px 6px 6px 12px', borderRadius: 999, background: 'var(--cool-900)', color: '#fff', fontSize: 13, boxShadow: '0 2px 8px rgba(0,0,0,.15)' }}>
            <b>{what}</b>
            {!readOnly && <span style={{ opacity: 0.8, fontSize: 12 }}>{tip}</span>}
            <button type="button" onClick={() => onSelect(null)} title="고르기 풀기" style={{ border: 0, background: 'rgba(255,255,255,.2)', color: '#fff', borderRadius: 999, width: 22, height: 22, cursor: 'pointer', lineHeight: '22px', padding: 0 }}>
              <svg viewBox="0 0 24 24" width={14} height={14} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" style={{ display: 'block', margin: '4px auto' }}><path d="M18 6L6 18M6 6l12 12" /></svg>
            </button>
          </div>
        );
      })()}
      {/* 확대 · 축소 · 전체 맞춤 (휠 · 두 손가락으로도, 빈 곳이나 방을 끌면 화면 옮기기) */}
      {!mini && !fixed && (
      <div className="row" style={{ position: 'absolute', right: 10, bottom: 10, gap: 4 }}>
        <button type="button" className="btn sm" style={{ minWidth: 34 }} title="확대 (휠을 위로)" onClick={() => zoomAt(1.4)}>
          ＋
        </button>
        <button type="button" className="btn sm" style={{ minWidth: 34 }} title="축소 (휠을 아래로)" onClick={() => zoomAt(1 / 1.4)}>
          −
        </button>
        <button type="button" className="btn sm" disabled={!view} title="집 전체가 보이게" onClick={() => setView(null)}>
          맞춤
        </button>
      </div>
      )}
    </div>
  );
}

/** 작은 평면도: 360° 자리(로드뷰 화살표로 갈 수 있는 곳)를 작은 점으로 */
function SpotDots({ data, k }: { data: DesignData; k: number }) {
  const spots = useMemo(() => panoSpotList(data), [data]);
  return (
    <g pointerEvents="none">
      {spots.map((p) => (
        <circle key={p.key} cx={p.x} cy={p.y} r={5 * k} fill="#fff" stroke="#2f5d2a" strokeWidth={2 * k} opacity={0.9} />
      ))}
    </g>
  );
}

/**
 * 3D 에서 지금 서 있는 자리(점)와 바라보는 쪽 · 화각(부채꼴). 작은 평면도(mini)에서만 그린다.
 * 3D 가 그릴 때마다 이것만 다시 그린다.
 */
function ViewFan({ k }: { k: number }) {
  const v = useViewPose();
  if (!v) return null;
  const R = Math.max(1600, 80 * k);
  const c = '#2f5d2a';
  const base = Math.atan2(v.dy, v.dx);
  const half = Math.min(v.fov, Math.PI * 0.95) / 2;
  const a = [v.x + R * Math.cos(base - half), v.y + R * Math.sin(base - half)];
  const b = [v.x + R * Math.cos(base + half), v.y + R * Math.sin(base + half)];
  const dir = v.dx || v.dy;
  return (
    <g pointerEvents="none">
      <defs>
        <radialGradient id="view-fan" gradientUnits="userSpaceOnUse" cx={v.x} cy={v.y} r={R}>
          <stop offset="0" stopColor={c} stopOpacity={0.6} />
          <stop offset="1" stopColor={c} stopOpacity={0} />
        </radialGradient>
      </defs>
      {dir ? <path d={`M ${v.x} ${v.y} L ${a[0]} ${a[1]} A ${R} ${R} 0 0 1 ${b[0]} ${b[1]} Z`} fill="url(#view-fan)" /> : null}
      <circle cx={v.x} cy={v.y} r={11 * k} fill={c} stroke="#fff" strokeWidth={3.5 * k} />
      {dir ? <line x1={v.x} y1={v.y} x2={v.x + v.dx * 22 * k} y2={v.y + v.dy * 22 * k} stroke="#fff" strokeWidth={3 * k} strokeLinecap="round" /> : null}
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
      <rect x={-(t.length * 3.6 + 6) * k} y={-8 * k} width={(t.length * 7.2 + 12) * k} height={16 * k} rx={4 * k} fill="#47803e" />
      <text x={0} y={4 * k} textAnchor="middle" fontSize={11 * k} fontWeight={700} fill="#fff">
        {t}
      </text>
    </g>
  );
  const tick = 6 * k;
  const line = { stroke: '#47803e', strokeWidth: 1.4 * k, pointerEvents: 'none' as const };
  // 손잡이는 가구 테두리 바깥에 둔다 (작은 가구도 몸통을 잡아 옮길 수 있게)
  const o = 8 * k;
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
            x={h.x - 4.5 * k}
            y={h.y - 4.5 * k}
            width={9 * k}
            height={9 * k}
            rx={h.edges.length > 1 ? 2 * k : 4.5 * k}
            fill="#fff"
            stroke="#47803e"
            strokeWidth={1.8 * k}
            style={{ cursor: h.cursor }}
            onPointerDown={(e) => grab(e, h.edges)}
          />
        ))}
    </g>
  );
}

/** 평면도 왼쪽 위 정보: 집 면적(발코니 뺀 전용) · 방 종류별 개수(침실은 '방', 욕실은 '화장실'). 현관 · 드레스룸 · 발코니 · 가구 수는 안 보인다 */
const INFO_KINDS: [DesignRoom['kind'], string][] = [
  ['bed', '방'],
  ['living', '거실'],
  ['kitchen', '주방'],
  ['bath', '화장실'],
  ['etc', '기타'],
];
function PlanInfo({ data }: { data: DesignData }) {
  const q = designQty(data);
  const parts = INFO_KINDS.flatMap(([k, l]) => {
    const n = data.rooms.filter((r) => r.kind === k).length;
    return n ? [`${l} ${n}`] : [];
  });
  return (
    <div style={{ position: 'absolute', left: 10, top: 10, display: 'flex', alignItems: 'center', gap: 10, padding: '7px 14px', borderRadius: 999, background: 'rgba(255,255,255,.94)', border: '1px solid var(--line)', fontSize: 13, boxShadow: '0 2px 8px rgba(0,0,0,.06)', pointerEvents: 'none', whiteSpace: 'nowrap' }}>
      <b>
        집 {q.innerM2}㎡ ({q.innerPyeong}평)
      </b>
      <span style={{ color: 'var(--muted)' }}>{parts.join(' · ')}</span>
    </div>
  );
}
