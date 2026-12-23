'use client';

import { useEffect, useRef, useState } from 'react';
import { DESIGN_FURNITURE, roomQty, type DesignData } from '@the-besir/shared';

const SNAP = 50;
const snap = (v: number) => Math.round(v / SNAP) * SNAP;
type Drag = { id: string; mode: 'move' | 'size'; sx: number; sy: number; ox: number; oy: number; ow: number; od: number };

/**
 * 2D 평면: 방 · 가구를 끌어 옮기고, 오른쪽 아래 손잡이로 크기를 바꾼다(5cm 단위).
 * 화면 좌표 → mm 는 SVG getScreenCTM 으로. 손가락으로도 된다(pointer 이벤트).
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
  // 끄는 동안에는 보기 범위를 고정한다(방을 옮길 때 화면이 따라 움직이지 않게)
  const [frozen, setFrozen] = useState<[number, number, number, number] | null>(null);
  // 실제 그려진 폭(px) — 글자 · 선 굵기를 화면 크기에 맞춘다
  const [px, setPx] = useState(600);
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setPx(el.clientWidth || 600));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const all = [...data.rooms, ...data.items.map((i) => ({ ...i, ...(i.rot === 90 ? { w: i.d, d: i.w } : {}) }))];
  const box: [number, number, number, number] = all.length
    ? [Math.min(...all.map((r) => r.x)), Math.min(...all.map((r) => r.y)), Math.max(...all.map((r) => r.x + r.w)), Math.max(...all.map((r) => r.y + r.d))]
    : [0, 0, 10000, 8000];
  const [x0, y0, x1, y1] = frozen ?? box;
  const pad = 800;
  const vb = [x0 - pad, y0 - pad, x1 - x0 + pad * 2, y1 - y0 + pad * 2];

  const pt = (e: React.PointerEvent) => {
    const m = svg.current!.getScreenCTM()!.inverse();
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m);
    return { x: p.x, y: p.y };
  };
  const start = (e: React.PointerEvent, id: string, mode: Drag['mode']) => {
    e.stopPropagation();
    onSelect(id);
    if (readOnly) return;
    const t = data.rooms.find((r) => r.id === id) ?? data.items.find((i) => i.id === id);
    if (!t) return;
    (e.target as Element).setPointerCapture(e.pointerId);
    const p = pt(e);
    setFrozen([x0, y0, x1, y1]);
    setDrag({ id, mode, sx: p.x, sy: p.y, ox: t.x, oy: t.y, ow: t.w, od: t.d });
  };
  const move = (e: React.PointerEvent) => {
    if (!drag) return;
    const p = pt(e);
    const dx = p.x - drag.sx;
    const dy = p.y - drag.sy;
    const patch =
      drag.mode === 'move'
        ? { x: snap(drag.ox + dx), y: snap(drag.oy + dy) }
        : { w: Math.max(drag.id.startsWith('f') ? 100 : 300, snap(drag.ow + dx)), d: Math.max(drag.id.startsWith('f') ? 100 : 300, snap(drag.od + dy)) };
    const isItem = data.items.some((i) => i.id === drag.id);
    if (isItem) {
      const it = data.items.find((i) => i.id === drag.id)!;
      // 돌린 가구는 화면의 가로 · 세로가 w · d 와 바뀐다
      const fixed = drag.mode === 'size' && it.rot === 90 ? { w: (patch as { d: number }).d, d: (patch as { w: number }).w } : patch;
      onChange({ ...data, items: data.items.map((i) => (i.id === drag.id ? { ...i, ...fixed } : i)) });
    } else onChange({ ...data, rooms: data.rooms.map((r) => (r.id === drag.id ? { ...r, ...patch } : r)) });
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
  // 1px 이 몇 mm 인지 (viewBox 는 가로 · 세로 중 좁은 쪽에 맞춰지므로 둘 다 본다)
  const ch = svg.current?.clientHeight || px * 0.8;
  const k = Math.max(vb[2] / px, vb[3] / ch);
  const handle = (x: number, y: number, id: string) =>
    !readOnly && selected === id ? (
      <rect key={`h-${id}`} x={x - 9 * k} y={y - 9 * k} width={18 * k} height={18 * k} rx={3 * k} fill="#3b82f6" stroke="#fff" strokeWidth={2 * k} style={{ cursor: 'nwse-resize' }} onPointerDown={(e) => start(e, id, 'size')} />
    ) : null;
  const sizeOf = (w: number, d: number) => `${(w / 1000).toFixed(2)} × ${(d / 1000).toFixed(2)}m`;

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
        const q = roomQty(r);
        const sel = selected === r.id;
        return (
          <g key={r.id}>
            <rect
              x={r.x}
              y={r.y}
              width={r.w}
              height={r.d}
              fill={r.floor.color}
              fillOpacity={0.35}
              stroke={sel ? '#3b82f6' : '#4b4740'}
              strokeWidth={(sel ? 4 : 2.5) * k}
              style={{ cursor: readOnly ? 'pointer' : 'move' }}
              onPointerDown={(e) => start(e, r.id, 'move')}
            />
            {r.w / k > 34 && r.d / k > 18 && (
              <text x={r.x + r.w / 2} y={r.y + r.d / 2 - (r.w / k > 120 && r.d / k > 40 ? 4 : -4) * k} textAnchor="middle" fontSize={13 * k} fontWeight={700} fill="#2b2925" pointerEvents="none">
                {r.name}
              </text>
            )}
            {r.w / k > 120 && r.d / k > 40 && (
              <text x={r.x + r.w / 2} y={r.y + r.d / 2 + 13 * k} textAnchor="middle" fontSize={10 * k} fill="#6b665e" pointerEvents="none">
                {q.floorM2}㎡ · {sizeOf(r.w, r.d)}
              </text>
            )}
          </g>
        );
      })}
      {data.items.map((it) => {
        const w = it.rot === 90 ? it.d : it.w;
        const d = it.rot === 90 ? it.w : it.d;
        const sel = selected === it.id;
        return (
          <g key={it.id}>
            <rect
              x={it.x}
              y={it.y}
              width={w}
              height={d}
              rx={4 * k}
              fill={it.color}
              stroke={sel ? '#3b82f6' : '#6b665e'}
              strokeWidth={(sel ? 3.5 : 1.5) * k}
              style={{ cursor: readOnly ? 'pointer' : 'move' }}
              onPointerDown={(e) => start(e, it.id, 'move')}
            />
            {Math.min(w, d) > 30 * k && (
              <text x={it.x + w / 2} y={it.y + d / 2 + 4 * k} textAnchor="middle" fontSize={10 * k} fill="#3b3833" pointerEvents="none">
                {DESIGN_FURNITURE[it.kind].label}
              </text>
            )}
          </g>
        );
      })}
      {data.rooms.map((r) => handle(r.x + r.w, r.y + r.d, r.id))}
      {data.items.map((it) => handle(it.x + (it.rot === 90 ? it.d : it.w), it.y + (it.rot === 90 ? it.w : it.d), it.id))}
    </svg>
  );
}
