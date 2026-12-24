'use client';

import { inPoly, itemFoot, type DesignData } from '@the-besir/shared';
import { DesignPlan } from './design-plan';
import { useViewPose } from './design-view';

/** 작은 평면도를 실제로 그리는 크기(px)와 화면에 보이는 크기. 평면도 화면을 그대로 그려 줄인다 (글자 · 선 굵기 비율이 같게) */
const DRAW_W = 560;
const SHOW_W = 280;

/**
 * 3D 오른쪽 위 작은 평면도: 평면도 화면 그대로(방 · 문 · 창 · 가구)를 줄여서 보여 주고,
 * 그 위에 지금 서 있는 자리(점)와 바라보는 쪽(부채꼴), 아래에 지금 있는 방 이름.
 */
export function DesignMiniMap({ data }: { data: DesignData }) {
  const v = useViewPose();
  if (!data.rooms.length) return null;
  // 평면도 화면과 같은 범위 (방 · 가구 둘레 + 900mm)
  const xs: number[] = [];
  const ys: number[] = [];
  for (const r of data.rooms) xs.push(r.x, r.x + r.w), ys.push(r.y, r.y + r.d);
  for (const i of data.items) {
    const { fw, fd } = itemFoot(i);
    xs.push(i.x, i.x + fw);
    ys.push(i.y, i.y + fd);
  }
  const w = Math.max(...xs) - Math.min(...xs) + 1800;
  const h = Math.max(...ys) - Math.min(...ys) + 1800;
  const drawH = Math.round(Math.min(DRAW_W * 1.4, (DRAW_W * h) / w));
  const s = SHOW_W / DRAW_W;
  const here = v ? data.rooms.find((r) => inPoly([v.x, v.y], r.pts)) : undefined;
  return (
    <div style={{ position: 'absolute', right: 10, top: 10, padding: 6, borderRadius: 12, background: 'rgba(255, 255, 255, 0.94)', boxShadow: '0 2px 12px rgba(0,0,0,0.2)', pointerEvents: 'none' }}>
      <div style={{ width: SHOW_W, height: drawH * s, overflow: 'hidden', borderRadius: 8 }}>
        <div style={{ width: DRAW_W, height: drawH, transform: `scale(${s})`, transformOrigin: '0 0' }}>
          <DesignPlan data={data} selected={null} onSelect={() => undefined} onChange={() => undefined} readOnly mini height={drawH} />
        </div>
      </div>
      <div className="xs" style={{ marginTop: 4, textAlign: 'center', fontWeight: 600, color: '#1f2937' }}>
        {here ? `지금 ${here.name}` : '집 밖'}
      </div>
    </div>
  );
}
