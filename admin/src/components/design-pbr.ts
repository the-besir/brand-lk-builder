import * as THREE from 'three';

/**
 * 실제 재질 사진(Poly Haven CC0, admin/public/textures): 색 · 요철(노멀) · 거칠기 세 장.
 * 색 사진은 결(밝기 변화)만 쓰고 색은 시안에서 고른 색으로 칠한다 → 같은 마루라도 고른 색 그대로.
 * 처음 한 번 다 받아 두고(loadPbr), 받기 전이나 못 받으면 예전처럼 그린 무늬를 쓴다.
 */
export type PbrKey = 'wood' | 'herring' | 'concrete' | 'paper' | 'fabric' | 'oak';

interface PbrSet {
  file: string;
  /** 사진 한 장이 덮는 실제 크기 mm (무늬 한 장 크기 tile 로) */
  mm: (tile: number) => number;
  /** 결 세기: 1 이면 사진 밝기 변화 그대로, 작을수록 고른 색에 가깝게 */
  grain: number;
  /** 요철 세기 */
  normal: number;
}
const SETS: Record<PbrKey, PbrSet> = {
  // 강마루: 사진 한 장에 판 8줄 → 판 폭 = tile
  wood: { file: 'laminate_floor_02', mm: (t) => 8 * t, grain: 1, normal: 1 },
  // 헤링본: 3.4m 사진에 판 폭 약 85mm
  herring: { file: 'herringbone_parquet', mm: (t) => (3400 * t) / 85, grain: 0.9, normal: 1 },
  concrete: { file: 'smooth_concrete_floor', mm: () => 2000, grain: 0.8, normal: 0.8 },
  // 벽지: 고운 회벽 결 (실크 벽지처럼 옅게)
  paper: { file: 'plastered_wall_04', mm: () => 1600, grain: 0.5, normal: 0.6 },
  // 천 (소파 · 침구 · 커튼): 마 짜임
  fabric: { file: 'rough_linen', mm: () => 270, grain: 0.7, normal: 1 },
  // 원목 가구: 오크 무늬목
  oak: { file: 'oak_veneer_01', mm: () => 1830, grain: 1, normal: 0.6 },
};
/** 그린 무늬 → 실제 재질 (없는 무늬는 그린 무늬 그대로) */
export const PATTERN_PBR: Partial<Record<string, PbrKey>> = { wood: 'wood', herring: 'herring', concrete: 'concrete', paper: 'paper' };

const loaded = new Map<PbrKey, { diff: HTMLImageElement; nor: THREE.Texture; rough: THREE.Texture }>();
let loadP: Promise<void> | null = null;
let ready = false;

function img(url: string) {
  return new Promise<HTMLImageElement>((ok, no) => {
    const i = new Image();
    i.decoding = 'async';
    i.onload = () => ok(i);
    i.onerror = () => no(new Error(url));
    i.src = url;
  });
}
function tex(i: HTMLImageElement, color: boolean) {
  const t = new THREE.Texture(i);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

/** 실제 재질을 다 받아 둔다 (한 번만). 못 받은 것은 그린 무늬로 */
export function loadPbr(): Promise<void> {
  if (loadP) return loadP;
  if (typeof document === 'undefined') return Promise.resolve();
  loadP = Promise.all(
    (Object.entries(SETS) as [PbrKey, PbrSet][]).map(async ([k, s]) => {
      try {
        const [d, n, r] = await Promise.all(['diff', 'nor_gl', 'rough'].map((m) => img(`/textures/${s.file}_${m}.jpg`)));
        loaded.set(k, { diff: d!, nor: tex(n!, false), rough: tex(r!, false) });
      } catch (e) {
        console.warn(`재질 사진을 못 받았어요 (${k}) → 그린 무늬로`, e);
      }
    }),
  ).then(() => {
    ready = true;
  });
  return loadP;
}
/** 실제 재질 받기가 끝났나 (못 받은 것 포함) */
export const pbrReady = () => ready;

/** 색 사진의 결 + 고른 색 → 캔버스 (재질 · 색마다 한 번) */
const tinted = new Map<string, THREE.CanvasTexture>();
function tintMap(k: PbrKey, color: string) {
  const key = `${k}|${color}`;
  const hit = tinted.get(key);
  if (hit) return hit;
  const src = loaded.get(k)!.diff;
  const c = document.createElement('canvas');
  c.width = src.naturalWidth;
  c.height = src.naturalHeight;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(src, 0, 0);
  const im = g.getImageData(0, 0, c.width, c.height);
  const p = im.data;
  let sum = 0;
  for (let i = 0; i < p.length; i += 4) sum += 0.299 * p[i]! + 0.587 * p[i + 1]! + 0.114 * p[i + 2]!;
  const mean = Math.max(1, sum / (p.length / 4));
  const n = parseInt(color.slice(1), 16);
  const cr = (n >> 16) & 255;
  const cg = (n >> 8) & 255;
  const cb = n & 255;
  const gr = SETS[k].grain;
  for (let i = 0; i < p.length; i += 4) {
    const l = (0.299 * p[i]! + 0.587 * p[i + 1]! + 0.114 * p[i + 2]!) / mean;
    const f = 1 + (l - 1) * gr;
    p[i] = Math.min(255, cr * f);
    p[i + 1] = Math.min(255, cg * f);
    p[i + 2] = Math.min(255, cb * f);
  }
  g.putImageData(im, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  tinted.set(key, t);
  return t;
}

/**
 * 재질에 실제 사진(색 · 요철 · 거칠기)을 단다. repeat: 면 uv 1 당 반복 수 (면 크기 m ÷ 사진 크기 m 를 넘기려면 pbrSize 로).
 * 받기 전이면 false (그린 무늬 그대로)
 */
export function applyPbr(m: THREE.MeshStandardMaterial, k: PbrKey, color: string, repeat: [number, number]) {
  const L = loaded.get(k);
  if (!L) return false;
  const one = (t: THREE.Texture) => {
    const c = t.clone();
    c.userData = {};
    c.repeat.set(repeat[0], repeat[1]);
    c.needsUpdate = true;
    return c;
  };
  m.map = one(tintMap(k, color));
  m.color = new THREE.Color('#ffffff');
  m.normalMap = one(L.nor);
  m.normalScale.set(SETS[k].normal, SETS[k].normal);
  m.roughnessMap = one(L.rough);
  m.roughness = 1;
  m.needsUpdate = true;
  return true;
}
/** 사진 한 장이 덮는 크기 (m) */
export const pbrSize = (k: PbrKey, tile: number) => SETS[k].mm(tile) / 1000;
