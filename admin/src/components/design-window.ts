'use client';

import * as THREE from 'three';
import type { DesignData, DesignOpening, DesignRoom } from '@the-besir/shared';
import { openingDir } from './design-plan';

/**
 * 3D 창 (창 · 큰 창/발코니 문): 우리나라 아파트 흰색 PVC 이중창.
 * - 바깥 틀(창틀) + 안쪽 · 바깥쪽 두 겹의 미서기 창짝. 겹마다 창짝 두 장(넓으면 네 장)이 레일 따라 앞뒤로 엇갈린다
 * - 창짝마다 테두리(살) + 유리. 유리는 옅게 비쳐서 두 겹이 겹쳐 보이고, 그 너머로 바깥 경치가 보인다
 * - 창(window)은 창대(인조대리석 판)를 안쪽에 붙인다
 * 창 가운데를 원점, 로컬 X = 벽 방향, Z = 벽 두께 방향. 평면 (x, y) → 3D (X, Z), mm → m.
 */
const M = (mm: number) => mm / 1000;
/** 창틀 보이는 폭 · 깊이 (벽 두께를 덮는다) */
const FRAME = 55;
const DEPTH = 190;
/** 창짝 테두리 폭 · 두께, 두 겹 사이 · 레일 사이 */
const SASH = 48;
const SASH_T = 32;
const LAYER = 70;
const RAIL = 36;

const box = (sx: number, sy: number, sz: number, m: THREE.Material) => {
  const b = new THREE.Mesh(new THREE.BoxGeometry(M(sx), M(sy), M(sz)), m);
  b.castShadow = true;
  b.receiveShadow = true;
  return b;
};

let mats: { pvc: THREE.Material; sel: THREE.Material; glass: THREE.Material; stone: THREE.Material; rail: THREE.Material } | null = null;
function windowMats() {
  if (!mats)
    mats = {
      pvc: new THREE.MeshStandardMaterial({ color: '#f5f5f2', roughness: 0.45 }),
      sel: new THREE.MeshStandardMaterial({ color: '#3b82f6', roughness: 0.45 }),
      // 옅은 청록 유리: 두 겹이 겹쳐도 바깥이 보이게 많이 비친다 (그리기 순서가 꼬이지 않게 깊이는 안 쓴다)
      // 유리는 얇은 판 한 장(앞뒤 두 면이 아니라): 실사 계산에서 빛이 유리를 지날 때마다 계산이 늘어서 (이중창 · 발코니 창을 지나면 8장)
      glass: new THREE.MeshPhysicalMaterial({ color: '#eaf5f7', transparent: true, opacity: 0.07, roughness: 0.02, metalness: 0, side: THREE.DoubleSide, depthWrite: false }),
      stone: new THREE.MeshStandardMaterial({ color: '#ebe7e0', roughness: 0.3 }),
      rail: new THREE.MeshStandardMaterial({ color: '#d9d9d6', roughness: 0.5 }),
    };
  return mats;
}

/** 창짝 하나: 테두리 네 변 + 유리 (로컬 원점 = 창짝 가운데) */
function sash(w: number, h: number, frameM: THREE.Material, glass: THREE.Material) {
  const g = new THREE.Group();
  for (const [sx, sy, px, py] of [
    [w, SASH, 0, h / 2 - SASH / 2],
    [w, SASH, 0, -h / 2 + SASH / 2],
    [SASH, h - 2 * SASH, -w / 2 + SASH / 2, 0],
    [SASH, h - 2 * SASH, w / 2 - SASH / 2, 0],
  ] as const) {
    const b = box(sx, sy, SASH_T, frameM);
    b.position.set(M(px), M(py), 0);
    g.add(b);
  }
  const pane = new THREE.Mesh(new THREE.PlaneGeometry(M(w - 2 * SASH + 10), M(h - 2 * SASH + 10)), glass);
  pane.castShadow = false;
  pane.renderOrder = 2;
  g.add(pane);
  return g;
}

/** 창 하나의 3D (창틀 · 두 겹 창짝 · 창대). 고른 창이면 창틀을 파랗게 */
export function buildWindow(o: DesignOpening, rooms: DesignRoom[], opt: { selected: boolean; sill: number; top: number }): THREE.Object3D[] {
  const m = windowMats();
  const frameM = opt.selected ? m.sel : m.pvc;
  const [ux, uy] = openingDir(o, rooms);
  const w = o.w;
  const sill = opt.sill;
  const h = opt.top - sill;
  if (w < 200 || h < 200) return [];
  const g = new THREE.Group();
  g.position.set(M(o.x), M(sill), M(o.y));
  g.rotation.y = Math.atan2(-uy, ux);

  // 창틀: 양옆 · 위 · 아래 (벽 두께 깊이)
  for (const sx of [-1, 1]) {
    const j = box(FRAME, h, DEPTH, frameM);
    j.position.set(M(sx * (w / 2 - FRAME / 2)), M(h / 2), 0);
    g.add(j);
  }
  for (const y of [FRAME / 2, h - FRAME / 2]) {
    const b = box(w - 2 * FRAME, FRAME, DEPTH, frameM);
    b.position.set(0, M(y), 0);
    g.add(b);
  }
  // 아래 틀의 레일 (창짝이 올라앉은 홈)
  for (const z of [-LAYER / 2 - RAIL / 2, -LAYER / 2 + RAIL / 2, LAYER / 2 - RAIL / 2, LAYER / 2 + RAIL / 2]) {
    const r = box(w - 2 * FRAME, 10, 6, m.rail);
    r.position.set(0, M(FRAME + 5), M(z));
    g.add(r);
  }

  // 두 겹(안 · 밖) 창짝. 겹마다 레일 두 줄에 창짝이 엇갈려 가운데서 겹친다
  const iw = w - 2 * FRAME;
  const ih = h - 2 * FRAME;
  const n = iw > 3200 ? 4 : 2;
  const overlap = 50;
  const sw = (iw + overlap * (n - 1)) / n;
  for (const layer of [-1, 1]) {
    for (let i = 0; i < n; i++) {
      const s = sash(sw, ih - 6, frameM, m.glass);
      const x = -iw / 2 + sw / 2 + i * (sw - overlap);
      const track = i % 2 === 0 ? -1 : 1;
      s.position.set(M(x), M(FRAME + ih / 2), M(layer * LAYER / 2 + track * RAIL / 2));
      g.add(s);
    }
  }

  // 창대: 창(허리 높이)만. 벽 양쪽으로 조금 나온 인조대리석 판
  if (sill > 300) {
    const sb = box(w + 80, 22, DEPTH + 90, m.stone);
    sb.position.set(0, M(-11), 0);
    g.add(sb);
  }

  g.traverse((x) => (x.userData.pick = o.id));
  return [g];
}

/**
 * 바깥 경치: 집을 둘러싼 커다란 원통 안쪽에 하늘 · 먼 산 · 아파트 단지 · 나무를 그린 그림을 붙인다(스스로 빛나는 재질이라 조명과 상관없이 보이고,
 * 실사 계산에서는 창으로 들어오는 바깥빛이 된다). 아래는 땅. 그림은 코드로 한 번만 그린다(사진 파일 없음).
 */
let sceneryTex: THREE.CanvasTexture | null = null;
function sceneryTexture() {
  if (sceneryTex) return sceneryTex;
  const W = 4096;
  const H = 1024;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  // 같은 경치가 늘 나오게 고정된 난수
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  // 하늘
  const sky = g.createLinearGradient(0, 0, 0, H * 0.62);
  sky.addColorStop(0, '#7fb1dc');
  sky.addColorStop(0.6, '#b9d6ec');
  sky.addColorStop(1, '#e6eef2');
  g.fillStyle = sky;
  g.fillRect(0, 0, W, H);
  // 구름
  g.fillStyle = 'rgba(255,255,255,0.55)';
  for (let i = 0; i < 26; i++) {
    const x = rnd() * W;
    const y = H * (0.08 + rnd() * 0.3);
    for (let k = 0; k < 6; k++) {
      g.beginPath();
      g.ellipse(x + (rnd() - 0.5) * 220, y + (rnd() - 0.5) * 30, 60 + rnd() * 120, 14 + rnd() * 22, 0, 0, Math.PI * 2);
      g.fill();
    }
  }
  const horizon = H * 0.62;
  // 먼 산 (두 겹)
  for (const [col, hgt, step] of [
    ['#9fb3b9', 0.13, 90],
    ['#86a08f', 0.08, 60],
  ] as const) {
    g.fillStyle = col;
    g.beginPath();
    g.moveTo(0, horizon);
    for (let x = 0; x <= W; x += step) g.lineTo(x, horizon - H * hgt * (0.35 + 0.65 * Math.abs(Math.sin(x / 700 + rnd() * 0.6))));
    g.lineTo(W, horizon);
    g.closePath();
    g.fill();
  }
  // 아파트 단지 (먼 것은 옅게, 가까운 것은 진하게 · 창문 점)
  for (const [tone, scale] of [
    [205, 0.55],
    [185, 0.8],
    [165, 1],
  ] as const) {
    let x = rnd() * 60;
    while (x < W) {
      const bw = (70 + rnd() * 90) * scale;
      const bh = H * (0.1 + rnd() * 0.2) * scale;
      const top = horizon + H * 0.05 * (1 - scale) - bh;
      const t = tone + Math.round(rnd() * 14);
      g.fillStyle = `rgb(${t},${t},${t + 4})`;
      g.fillRect(x, top, bw, horizon - top + H * 0.06);
      if (scale > 0.7) {
        g.fillStyle = `rgba(90,110,130,${0.25 + 0.15 * scale})`;
        for (let yy = top + 8; yy < horizon; yy += 11 * scale)
          for (let xx = x + 6; xx < x + bw - 6; xx += 13 * scale) g.fillRect(xx, yy, 6 * scale, 4 * scale);
      }
      x += bw + (20 + rnd() * 140) * scale;
    }
  }
  // 앞쪽 나무숲 · 땅
  g.fillStyle = '#5f7f55';
  for (let x = 0; x < W; x += 18) {
    const r = 16 + rnd() * 26;
    g.beginPath();
    g.arc(x, horizon + H * 0.07 - rnd() * 14, r, 0, Math.PI * 2);
    g.fill();
  }
  const ground = g.createLinearGradient(0, horizon + H * 0.07, 0, H);
  ground.addColorStop(0, '#6d8463');
  ground.addColorStop(1, '#8b8f82');
  g.fillStyle = ground;
  g.fillRect(0, horizon + H * 0.07, W, H);
  sceneryTex = new THREE.CanvasTexture(c);
  sceneryTex.colorSpace = THREE.SRGBColorSpace;
  sceneryTex.wrapS = THREE.RepeatWrapping;
  sceneryTex.anisotropy = 4;
  return sceneryTex;
}

/** 집 바깥 경치 원통 (집 가운데, 반지름 = 집 크기의 3배 이상 · 60m 이상). 눈높이가 그림의 지평선 조금 위에 오게 */
export function buildScenery(data: DesignData): THREE.Object3D[] {
  if (!data.rooms.length) return [];
  const xs = data.rooms.flatMap((r) => r.pts.map((p) => p[0]));
  const ys = data.rooms.flatMap((r) => r.pts.map((p) => p[1]));
  const cx = M((Math.min(...xs) + Math.max(...xs)) / 2);
  const cz = M((Math.min(...ys) + Math.max(...ys)) / 2);
  const size = M(Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)));
  const R = Math.max(60, size * 3);
  // 원통 높이: 지평선(그림의 62%)이 눈높이(1.5m)보다 조금 아래 → 아래로 길게
  const H = R * 0.9;
  const y0 = 1.2 - H * 0.38;
  const tex = sceneryTexture();
  const mat = new THREE.MeshStandardMaterial({ color: '#000000', emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 1, side: THREE.BackSide, fog: false });
  const cyl = new THREE.Mesh(new THREE.CylinderGeometry(R, R, H, 96, 1, true), mat);
  cyl.position.set(cx, y0 + H / 2, cz);
  cyl.userData.scenery = true;
  return [cyl];
}
