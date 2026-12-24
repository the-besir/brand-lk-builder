'use client';

import { inPoly, type DesignData } from '@the-besir/shared';
import { useViewPose } from './design-view';

/**
 * 3D 오른쪽 위 작은 평면도: 방 윤곽 위에 지금 서 있는 자리(점)와 바라보는 쪽(부채꼴).
 * 지금 있는 방은 진하게, 아래에 방 이름. 3D 가 그릴 때마다 이것만 다시 그린다.
 */
export function DesignMiniMap({ data, width = 180 }: { data: DesignData; width?: number }) {
  const v = useViewPose();
  if (!v || !data.rooms.length) return null;
  const xs = data.rooms.flatMap((r) => r.pts.map((p) => p[0]));
  const ys = data.rooms.flatMap((r) => r.pts.map((p) => p[1]));
  const pad = 400;
  const x0 = Math.min(...xs) - pad;
  const y0 = Math.min(...ys) - pad;
  const w = Math.max(...xs) - x0 + pad;
  const h = Math.max(...ys) - y0 + pad;
  // 평면 mm 를 화면 px 로: 1px 이 몇 mm
  const k = w / width;
  const here = data.rooms.find((r) => inPoly([v.x, v.y], r.pts));
  const R = Math.max(1400, 34 * k);
  const base = Math.atan2(v.dy, v.dx);
  const half = Math.min(v.fov, Math.PI * 0.95) / 2;
  const a = [v.x + R * Math.cos(base - half), v.y + R * Math.sin(base - half)];
  const b = [v.x + R * Math.cos(base + half), v.y + R * Math.sin(base + half)];
  const dir = v.dx || v.dy;
  return (
    <div style={{ position: 'absolute', right: 10, top: 10, padding: 8, borderRadius: 10, background: 'rgba(255, 255, 255, 0.9)', boxShadow: '0 2px 10px rgba(0,0,0,0.18)', pointerEvents: 'none' }}>
      <svg width={width} height={(width * h) / w} viewBox={`${x0} ${y0} ${w} ${h}`} style={{ display: 'block' }}>
        <defs>
          <radialGradient id="mini-fan" gradientUnits="userSpaceOnUse" cx={v.x} cy={v.y} r={R}>
            <stop offset="0" stopColor="#2563eb" stopOpacity={0.55} />
            <stop offset="1" stopColor="#2563eb" stopOpacity={0} />
          </radialGradient>
        </defs>
        {data.rooms.map((r) => (
          <polygon key={r.id} points={r.pts.map((p) => p.join(',')).join(' ')} fill={r === here ? '#dbeafe' : '#f1f2f4'} stroke={r === here ? '#2563eb' : '#9ca3af'} strokeWidth={(r === here ? 1.6 : 1) * k} strokeLinejoin="round" />
        ))}
        {dir ? <path d={`M ${v.x} ${v.y} L ${a[0]} ${a[1]} A ${R} ${R} 0 0 1 ${b[0]} ${b[1]} Z`} fill="url(#mini-fan)" /> : null}
        <circle cx={v.x} cy={v.y} r={4.5 * k} fill="#2563eb" stroke="#fff" strokeWidth={1.8 * k} />
      </svg>
      <div className="xs" style={{ marginTop: 4, textAlign: 'center', fontWeight: 600, color: '#1f2937' }}>
        {here ? here.name : '집 밖'}
      </div>
    </div>
  );
}
