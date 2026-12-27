'use client';

import { useEffect, useState } from 'react';
import { Icon } from '@the-besir/ui';
import { inPoly, itemFoot, type DesignData } from '@the-besir/shared';
import { DesignPlan } from './design-plan';
import { useViewPose } from './design-view';

/** 작은 평면도를 실제로 그리는 크기(px)와 화면에 보이는 크기. 평면도 화면을 그대로 그려 줄인다 (글자 · 선 굵기 비율이 같게) */
const DRAW_W = 560;
const SHOW_W = 280;
/** 접어 둔 것을 이 브라우저에 기억한다 */
const FOLD_KEY = 'studio-minimap-folded';

/**
 * 3D 오른쪽 위 작은 평면도: 평면도 화면 그대로(방 · 문 · 창 · 가구)를 줄여서 보여 주고,
 * 그 위에 지금 서 있는 자리(점)와 바라보는 쪽(부채꼴).
 * 위 줄(지금 있는 방 이름)을 누르면 접히고, 접어도 방 이름은 남는다.
 */
export function DesignMiniMap({ data }: { data: DesignData }) {
  const v = useViewPose();
  const [folded, setFolded] = useState(false);
  useEffect(() => {
    try {
      setFolded(localStorage.getItem(FOLD_KEY) === '1');
    } catch {
      // 저장소를 못 쓰면 펼친 채로
    }
  }, []);
  const toggle = () => {
    setFolded(!folded);
    try {
      localStorage.setItem(FOLD_KEY, folded ? '0' : '1');
    } catch {
      // 기억만 못 한다
    }
  };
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
    <div style={{ position: 'absolute', right: 10, top: 10, borderRadius: 12, background: 'var(--white)', boxShadow: 'var(--tb-shadow-pop)', pointerEvents: 'none', overflow: 'hidden' }}>
      <button
        type="button"
        onClick={toggle}
        aria-expanded={!folded}
        title={folded ? '작은 평면도 펼치기' : '작은 평면도 접기'}
        style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, width: '100%', height: 40, padding: '0 12px 0 16px', border: 0, background: 'none', color: 'var(--tb-text)', font: 'var(--tb-label)', fontWeight: 600, cursor: 'pointer', pointerEvents: 'auto' }}
      >
        {here ? `지금 ${here.name}` : '집 밖'}
        <Icon name="chevD" size={16} style={{ transform: folded ? undefined : 'rotate(180deg)' }} />
      </button>
      {!folded && (
        <div style={{ width: SHOW_W, height: drawH * s, margin: '0 6px 6px', overflow: 'hidden', borderRadius: 8 }}>
          <div style={{ width: DRAW_W, height: drawH, transform: `scale(${s})`, transformOrigin: '0 0' }}>
            <DesignPlan data={data} selected={null} onSelect={() => undefined} onChange={() => undefined} readOnly mini height={drawH} />
          </div>
        </div>
      )}
    </div>
  );
}
