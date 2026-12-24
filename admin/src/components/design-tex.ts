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

// ───────────────────────── 요철 (노멀 맵): 무늬 · 사진의 밝기를 높낮이로 보고 빛이 비스듬히 닿으면 결 · 줄눈이 도드라지게

/** 무늬마다 요철 세기 (줄눈 · 판 이음매는 깊게, 대리석은 거의 매끈) */
export const RELIEF: Record<DesignPattern, number> = { plain: 0.25, wood: 0.9, herring: 0.9, tile: 1.4, marble: 0.25, concrete: 0.7, paper: 0.6, stripe: 0.2 };

const reliefCache = new WeakMap<object, HTMLCanvasElement>();

/**
 * 그림(무늬 캔버스 · 마감재 사진) → 노멀 맵 캔버스. 밝기 = 높이(어두운 줄눈 · 결은 들어간다).
 * 가장자리는 이어 붙는다(반복 무늬). 사진은 256px 로 줄여서 계산 (요철은 세밀하지 않아도 된다)
 */
export function reliefOf(src: HTMLCanvasElement | HTMLImageElement | ImageBitmap, max = 512): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const hit = reliefCache.get(src);
  if (hit) return hit;
  const sw = 'naturalWidth' in src ? src.naturalWidth : src.width;
  const sh = 'naturalHeight' in src ? src.naturalHeight : src.height;
  if (!sw || !sh) return null;
  const k = Math.min(1, max / Math.max(sw, sh));
  const w = Math.max(8, Math.round(sw * k));
  const h = Math.max(8, Math.round(sh * k));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  try {
    g.drawImage(src, 0, 0, w, h);
    const px = g.getImageData(0, 0, w, h);
    const H = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) H[i] = (0.299 * px.data[i * 4] + 0.587 * px.data[i * 4 + 1] + 0.114 * px.data[i * 4 + 2]) / 255;
    // 살짝 펴기 (3x3) → 자잘한 노이즈 대신 큰 결 · 줄눈만 남게
    const B = new Float32Array(w * h);
    const at = (a: Float32Array, x: number, y: number) => a[((y + h) % h) * w + ((x + w) % w)];
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let s = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s += at(H, x + dx, y + dy);
        B[y * w + x] = s / 9;
      }
    // 그림 크기와 상관없이 비슷한 기울기가 되게 (512px 기준)
    const amp = 6 * (w / 512);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const dx = (at(B, x + 1, y - 1) + 2 * at(B, x + 1, y) + at(B, x + 1, y + 1) - at(B, x - 1, y - 1) - 2 * at(B, x - 1, y) - at(B, x - 1, y + 1)) * amp;
        const dy = (at(B, x - 1, y + 1) + 2 * at(B, x, y + 1) + at(B, x + 1, y + 1) - at(B, x - 1, y - 1) - 2 * at(B, x, y - 1) - at(B, x + 1, y - 1)) * amp;
        const nx = -dx;
        const ny = dy; // 캔버스 y 는 아래로, 노멀 맵 초록은 위로
        const l = Math.hypot(nx, ny, 1);
        const i = (y * w + x) * 4;
        px.data[i] = Math.round((nx / l * 0.5 + 0.5) * 255);
        px.data[i + 1] = Math.round((ny / l * 0.5 + 0.5) * 255);
        px.data[i + 2] = Math.round((1 / l * 0.5 + 0.5) * 255);
        px.data[i + 3] = 255;
      }
    g.putImageData(px, 0, 0);
  } catch {
    // 다른 도메인 사진(서명 URL 에 CORS 가 없으면)은 읽을 수 없다 → 요철 없이
    return null;
  }
  reliefCache.set(src, c);
  return c;
}

let plaster: HTMLCanvasElement | null = null;
/** 무늬 없는 면(칠 · 도장 · 무지 도배)의 아주 옅은 울퉁불퉁함. 한 장이 40cm 를 덮는다 */
export function plasterRelief(): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  if (plaster) return plaster;
  const S = 256;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  const R = rng(12345);
  g.fillStyle = '#808080';
  g.fillRect(0, 0, S, S);
  for (let k = 0; k < 900; k++) {
    g.fillStyle = `rgba(${R() > 0.5 ? '255,255,255' : '0,0,0'},${R() * 0.08})`;
    const r = 2 + R() * 9;
    const x = R() * S;
    const y = R() * S;
    // 가장자리 이어 붙게 네 번
    for (const ox of [-S, 0, S])
      for (const oy of [-S, 0, S]) {
        g.beginPath();
        g.arc(x + ox, y + oy, r, 0, Math.PI * 2);
        g.fill();
      }
  }
  plaster = reliefOf(c, 256);
  return plaster;
}

let weave: HTMLCanvasElement | null = null;
/** 패브릭 짜임 (소파 · 침구 · 쿠션 · 커튼). 한 장 = 약 2cm */
export function weaveRelief(): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  if (weave) return weave;
  const S = 128;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  const R = rng(777);
  const n = 8;
  const cell = S / n;
  g.fillStyle = '#606060';
  g.fillRect(0, 0, S, S);
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      // 바둑판처럼 가로실 · 세로실이 번갈아 위로
      const over = (i + j) % 2 === 0;
      const grd = over ? g.createLinearGradient(i * cell, 0, (i + 1) * cell, 0) : g.createLinearGradient(0, j * cell, 0, (j + 1) * cell);
      const v = 150 + R() * 40;
      grd.addColorStop(0, 'rgb(90,90,90)');
      grd.addColorStop(0.5, `rgb(${v},${v},${v})`);
      grd.addColorStop(1, 'rgb(90,90,90)');
      g.fillStyle = grd;
      g.fillRect(i * cell + 0.5, j * cell + 0.5, cell - 1, cell - 1);
    }
  weave = reliefOf(c, 128);
  return weave;
}
