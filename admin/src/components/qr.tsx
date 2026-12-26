'use client';

import { qrPath } from '@the-besir/shared';

/** QR 에 담을 수 있는 길이인지 */
export const qrFits = (text: string) => {
  try {
    qrPath(text);
    return true;
  } catch {
    return false;
  }
};

/** QR 그림. 종이에서도 읽히게 둘레 여백 4칸이 들어 있다. 너무 긴 글이면 그리지 않는다 */
export function Qr({ text, size = 160, label = 'QR 코드' }: { text: string; size?: number; label?: string }) {
  if (!qrFits(text)) return null;
  const { d, size: n } = qrPath(text);
  return (
    <svg width={size} height={size} viewBox={`0 0 ${n} ${n}`} shapeRendering="crispEdges" role="img" aria-label={label} style={{ background: 'var(--white)' }}>
      <path d={d} fill="var(--cool-900)" />
    </svg>
  );
}
