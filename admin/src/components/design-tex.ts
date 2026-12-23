import type { DesignPattern } from '@the-besir/shared';

/**
 * 3D 무늬를 그려서 만든다 (마감재 사진이 없을 때). 같은 무늬 · 색 · 크기면 캐시.
 * 돌려주는 mm 는 그림 한 장이 실제로 덮는 가로 · 세로(mm) — 면 크기 ÷ mm 만큼 반복한다.
 */
export interface PatternImage {
  canvas: HTMLCanvasElement;
  mmX: number;
  mmY: number;
  roughness: number;
}

const cache = new Map<string, PatternImage | null>();

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 100000) / 100000;
  };
}
function hexRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
/** 밝기를 k 만큼 (−1 ~ 1) */
function shade(hex: string, k: number) {
  const [r, g, b] = hexRgb(hex);
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(k >= 0 ? v + (255 - v) * k : v * (1 + k))));
  return `rgb(${f(r)},${f(g)},${f(b)})`;
}
const lum = (hex: string) => {
  const [r, g, b] = hexRgb(hex);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
};

export function patternImage(pattern: DesignPattern, color: string, tile: number): PatternImage | null {
  if (pattern === 'plain' || typeof document === 'undefined') return null;
  const key = `${pattern}|${color}|${tile}`;
  if (cache.has(key)) return cache.get(key)!;
  const out = draw(pattern, color, Math.max(30, tile));
  cache.set(key, out);
  return out;
}

function draw(pattern: DesignPattern, color: string, tile: number): PatternImage | null {
  const c = document.createElement('canvas');
  const S = 512;
  c.width = S;
  c.height = S;
  const g = c.getContext('2d')!;
  const R = rng(hexRgb(color).reduce((a, v) => a * 31 + v, 7) + tile);
  const dark = lum(color) < 0.35;
  const grout = dark ? shade(color, 0.25) : shade(color, -0.22);
  g.fillStyle = color;
  g.fillRect(0, 0, S, S);

  if (pattern === 'wood') {
    // 판 4줄, 판마다 밝기 다르게, 이음매 엇갈리게, 결
    const n = 4;
    const ph = S / n;
    for (let i = 0; i < n; i++) {
      const joint = R() * S;
      for (const seg of [
        [0, joint],
        [joint, S],
      ]) {
        g.fillStyle = shade(color, (R() - 0.5) * 0.18);
        g.fillRect(seg[0], i * ph, seg[1] - seg[0], ph);
        for (let k = 0; k < 14; k++) {
          g.strokeStyle = `rgba(${dark ? '255,255,255' : '60,35,15'},${0.04 + R() * 0.07})`;
          g.lineWidth = 0.6 + R() * 1.4;
          g.beginPath();
          const y0 = i * ph + R() * ph;
          g.moveTo(seg[0], y0);
          for (let x = seg[0]; x <= seg[1]; x += 16) g.lineTo(x, y0 + Math.sin(x / (40 + R() * 40) + k) * 2.5);
          g.stroke();
        }
        g.fillStyle = 'rgba(0,0,0,0.25)';
        g.fillRect(seg[0], i * ph, 1.5, ph);
      }
      g.fillStyle = 'rgba(0,0,0,0.22)';
      g.fillRect(0, i * ph, S, 1.5);
    }
    return { canvas: c, mmX: tile * n * 2.5, mmY: tile * n, roughness: 0.55 };
  }
  if (pattern === 'herring') {
    // 쉐브론(45°) 판: 열마다 방향을 바꾼다. 가로 주기 = 열 2개, 세로 주기 = 판 두께의 정수배
    const cols = 2;
    const colW = S / cols;
    const h = S / 8;
    for (let ci = 0; ci < cols; ci++) {
      const dir = ci % 2 ? 1 : -1;
      for (let y = -S; y < 2 * S; y += h) {
        g.fillStyle = shade(color, (R() - 0.5) * 0.2);
        g.beginPath();
        const x0 = ci * colW;
        g.moveTo(x0, y);
        g.lineTo(x0 + colW, y + dir * colW);
        g.lineTo(x0 + colW, y + dir * colW + h);
        g.lineTo(x0, y + h);
        g.closePath();
        g.fill();
        g.strokeStyle = 'rgba(0,0,0,0.25)';
        g.lineWidth = 1.2;
        g.stroke();
      }
    }
    // 판 폭 tile → 세로 두께 h 는 tile·√2, 열 폭은 판 길이(4배) · cos45
    return { canvas: c, mmX: tile * 4 * Math.SQRT1_2 * cols, mmY: tile * Math.SQRT2 * 8, roughness: 0.55 };
  }
  if (pattern === 'tile') {
    const n = 2;
    const tw = S / n;
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        g.fillStyle = shade(color, (R() - 0.5) * 0.06);
        g.fillRect(i * tw, j * tw, tw, tw);
        // 살짝 얼룩
        for (let k = 0; k < 30; k++) {
          g.fillStyle = `rgba(${dark ? '255,255,255' : '0,0,0'},${R() * 0.025})`;
          g.beginPath();
          g.arc(i * tw + R() * tw, j * tw + R() * tw, 4 + R() * 18, 0, Math.PI * 2);
          g.fill();
        }
      }
    g.fillStyle = grout;
    const gw = Math.max(2, (S / (tile * n)) * 3);
    for (let i = 0; i <= n; i++) {
      g.fillRect(i * tw - gw / 2, 0, gw, S);
      g.fillRect(0, i * tw - gw / 2, S, gw);
    }
    return { canvas: c, mmX: tile * n, mmY: tile * n, roughness: 0.3 };
  }
  if (pattern === 'marble') {
    for (let k = 0; k < 22; k++) {
      g.strokeStyle = `rgba(${dark ? '235,235,235' : '90,90,95'},${0.05 + R() * 0.18})`;
      g.lineWidth = 0.6 + R() * 2.4;
      g.beginPath();
      let x = R() * S;
      let y = R() * S;
      g.moveTo(x, y);
      for (let s = 0; s < 8; s++) {
        x += (R() - 0.3) * 120;
        y += (R() - 0.5) * 120;
        g.quadraticCurveTo(x + (R() - 0.5) * 80, y + (R() - 0.5) * 80, x, y);
      }
      g.stroke();
    }
    g.fillStyle = grout;
    g.fillRect(0, 0, S, 1.5);
    g.fillRect(0, 0, 1.5, S);
    return { canvas: c, mmX: tile, mmY: tile, roughness: 0.2 };
  }
  if (pattern === 'concrete') {
    for (let k = 0; k < 2600; k++) {
      g.fillStyle = `rgba(${R() > 0.5 ? '255,255,255' : '0,0,0'},${R() * 0.06})`;
      g.fillRect(R() * S, R() * S, 1 + R() * 3, 1 + R() * 3);
    }
    for (let k = 0; k < 40; k++) {
      g.fillStyle = `rgba(0,0,0,${R() * 0.03})`;
      g.beginPath();
      g.arc(R() * S, R() * S, 20 + R() * 60, 0, Math.PI * 2);
      g.fill();
    }
    return { canvas: c, mmX: tile, mmY: tile, roughness: 0.9 };
  }
  if (pattern === 'paper') {
    for (let k = 0; k < 4000; k++) {
      g.fillStyle = `rgba(${R() > 0.5 ? '255,255,255' : '0,0,0'},${R() * 0.035})`;
      g.fillRect(R() * S, R() * S, 1, 1 + R() * 3);
    }
    return { canvas: c, mmX: tile, mmY: tile, roughness: 0.95 };
  }
  if (pattern === 'stripe') {
    const n = 4;
    for (let i = 0; i < n; i++) {
      g.fillStyle = i % 2 ? shade(color, -0.07) : color;
      g.fillRect((i * S) / n, 0, S / n, S);
    }
    return { canvas: c, mmX: tile * 2, mmY: tile * 2, roughness: 0.9 };
  }
  return null;
}

/** 무늬 고르기 칸에 보일 작은 그림 */
export function patternThumb(pattern: DesignPattern, color: string, tile: number) {
  const p = patternImage(pattern, color, tile);
  return p ? p.canvas.toDataURL('image/jpeg', 0.7) : null;
}
