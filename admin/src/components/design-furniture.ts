'use client';

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { weaveRelief } from './design-tex';
import { applyPbr } from './design-pbr';
import { DESIGN_FURNITURE, type DesignFurnitureKind, type DesignItem } from '@the-besir/shared';

/**
 * 가구 3D: 상자 하나 대신 부품(옆판 · 문짝 · 서랍 · 손잡이 · 선반 · 쿠션 · 다리 …)을 조립한다.
 * 그룹 안 좌표는 m. 가운데 바닥이 (0, 0, 0), 폭은 X, 깊이는 Z, 앞면은 +Z. 크기(mm)를 바꾸면 문짝 · 선반 칸 수가 맞춰진다.
 * 몸통 재질(body)은 부르는 쪽이 준다(색 · 무늬). 나머지(손잡이 · 상판 · 패브릭 · 유리 …)는 여기서 만든다.
 */

type Range = [number, number];
const T = 0.018; // 판 두께
const GAP = 0.003; // 문짝 사이

/** 천(침구 · 쿠션 · 매트리스) 짜임 요철: 모든 천 부품이 같이 쓴다 */
let weaveTex: THREE.CanvasTexture | null = null;
function weaveMap() {
  if (weaveTex) return weaveTex;
  const c = weaveRelief();
  if (!c) return null;
  weaveTex = new THREE.CanvasTexture(c);
  weaveTex.wrapS = weaveTex.wrapT = THREE.RepeatWrapping;
  weaveTex.colorSpace = THREE.NoColorSpace;
  weaveTex.repeat.set(16, 16);
  // 3D 화면이 다시 지을 때 버리지 않게
  weaveTex.userData.keep = true;
  return weaveTex;
}
/** 거칠기 0.9 이상은 천으로 보고 짜임 요철을 단다 */
const std = (color: string, roughness = 0.6, metalness = 0) => {
  const m = new THREE.MeshStandardMaterial({ color, roughness, metalness });
  // 침구 · 쿠션: 실제 마 짜임 사진 (못 받았으면 그린 짜임 요철)
  if (roughness >= 0.9 && applyPbr(m, 'fabric', color, [5, 5])) return m;
  const w = roughness >= 0.9 ? weaveMap() : null;
  if (w) {
    m.normalMap = w;
    m.normalScale.set(0.5, 0.5);
  }
  return m;
};
const metal = () => std('#b8babd', 0.3, 0.85);
const dark = () => std('#2b2b2d', 0.5);

/** x · y · z 범위로 상자 하나 */
function box(g: THREE.Group, m: THREE.Material, x: Range, y: Range, z: Range, round = 0) {
  const w = x[1] - x[0];
  const h = y[1] - y[0];
  const d = z[1] - z[0];
  if (w <= 0.001 || h <= 0.001 || d <= 0.001) return null;
  const r = Math.min(round, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001);
  const geo = r > 0.002 ? new RoundedBoxGeometry(w, h, d, 3, r) : new THREE.BoxGeometry(w, h, d);
  const mesh = new THREE.Mesh(geo, m);
  mesh.position.set((x[0] + x[1]) / 2, (y[0] + y[1]) / 2, (z[0] + z[1]) / 2);
  g.add(mesh);
  return mesh;
}
/** 세운 원기둥 (rx · rz 로 타원) */
function cyl(g: THREE.Group, m: THREE.Material, cx: number, cz: number, y: Range, rx: number, rz = rx, seg = 24) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, y[1] - y[0], seg), m);
  mesh.scale.set(rx, 1, rz);
  mesh.position.set(cx, (y[0] + y[1]) / 2, cz);
  g.add(mesh);
  return mesh;
}
/** n 등분 */
const split = (a: number, b: number, n: number): Range[] => Array.from({ length: n }, (_, i) => [a + ((b - a) * i) / n, a + ((b - a) * (i + 1)) / n]);
const cols = (w: number, each: number) => Math.max(1, Math.round(w / each));

/** 세로 손잡이 (문짝 가장자리) */
function vHandle(g: THREE.Group, x: number, y: number, zf: number, len = 0.22) {
  box(g, metal(), [x - 0.006, x + 0.006], [y - len / 2, y + len / 2], [zf, zf + 0.025], 0.004);
}
/** 가로 손잡이 (서랍 · 상부장) */
function hHandle(g: THREE.Group, x: number, y: number, zf: number, len = 0.16) {
  box(g, metal(), [x - len / 2, x + len / 2], [y - 0.006, y + 0.006], [zf, zf + 0.025], 0.004);
}

/** 문짝 줄: x 구간을 문짝 여러 장으로, 손잡이는 짝마다 가운데 쪽 */
function doors(g: THREE.Group, body: THREE.Material, x: Range, y: Range, zf: number, each = 0.45, handleY?: number, handle: 'v' | 'h-bottom' | 'h-top' = 'v') {
  const n = cols(x[1] - x[0], each);
  split(x[0], x[1], n).forEach(([a, b], i) => {
    box(g, body, [a + GAP, b - GAP], [y[0] + GAP, y[1] - GAP], [zf - T, zf], 0.002);
    const hy = handleY ?? (y[0] + y[1]) / 2;
    if (handle === 'v') {
      // 두 짝씩 마주 보게: 짝수는 오른쪽 끝, 홀수는 왼쪽 끝 (한 장이면 오른쪽)
      const right = n === 1 || i % 2 === 0;
      vHandle(g, right ? b - 0.04 : a + 0.04, hy, zf, Math.min(0.3, (y[1] - y[0]) * 0.4));
    } else hHandle(g, (a + b) / 2, handle === 'h-bottom' ? y[0] + 0.04 : y[1] - 0.04, zf, Math.min(0.2, (b - a) * 0.5));
  });
}
/** 서랍 줄 */
function drawers(g: THREE.Group, body: THREE.Material, x: Range, y: Range, zf: number, rows: number, colsN = 1) {
  for (const [a, b] of split(x[0], x[1], colsN))
    for (const [y0, y1] of split(y[0], y[1], rows)) {
      box(g, body, [a + GAP, b - GAP], [y0 + GAP, y1 - GAP], [zf - T, zf], 0.002);
      hHandle(g, (a + b) / 2, y1 - Math.min(0.05, (y1 - y0) * 0.3), zf, Math.min(0.18, (b - a) * 0.45));
    }
}
/** 몸통(옆판 · 위아래판 · 뒤판) + 걸레받이. 앞은 열려 있다 */
function carcass(g: THREE.Group, body: THREE.Material, W: number, H: number, D: number, plinth = 0.06) {
  const x0 = -W / 2;
  const x1 = W / 2;
  const zb = -D / 2;
  const zf = D / 2 - T;
  if (plinth > 0) box(g, std('#3d3a36', 0.7), [x0 + 0.02, x1 - 0.02], [0, plinth], [zb, zf - 0.04]);
  box(g, body, [x0, x0 + T], [0, H], [zb, zf]);
  box(g, body, [x1 - T, x1], [0, H], [zb, zf]);
  box(g, body, [x0, x1], [H - T, H], [zb, zf]);
  box(g, body, [x0 + T, x1 - T], [plinth, plinth + T], [zb, zf]);
  box(g, body, [x0 + T, x1 - T], [plinth, H - T], [zb, zb + 0.008]);
  return { x0: x0 + T, x1: x1 - T, zb, zf: D / 2, bottom: plinth + T, top: H - T };
}
/** 칸 안의 책 · 상자 몇 개 (빈 선반이 덜 허전하게, 늘 같은 모양) */
function books(g: THREE.Group, span: Range, y0: number, zb: number, zf: number, seed: number, maxH: number) {
  const colors = ['#8c6f56', '#c9b79c', '#5f6b70', '#a24d3c', '#e2dccf', '#3f5a4d'];
  let x = span[0] + 0.02;
  let k = seed;
  const end = span[0] + (span[1] - span[0]) * 0.55;
  while (x < end) {
    k = (k * 9301 + 49297) % 233280;
    const w = 0.02 + (k % 30) / 1000;
    const h = Math.min(maxH - 0.03, 0.18 + (k % 70) / 1000);
    if (h < 0.08) break;
    box(g, std(colors[k % colors.length], 0.8), [x, x + w], [y0, y0 + h], [zb + 0.03, Math.min(zf - 0.02, zb + 0.24)]);
    x += w + 0.002;
  }
}

function wardrobe(g: THREE.Group, b: THREE.Material, W: number, H: number, D: number) {
  const c = carcass(g, b, W, H, D);
  doors(g, b, [-W / 2, W / 2], [c.bottom - T, H], c.zf, 0.45, Math.min(1.05, H / 2));
}
function shoe(g: THREE.Group, b: THREE.Material, W: number, H: number, D: number) {
  const c = carcass(g, b, W, H, D, 0.1);
  // 가운데 열린 칸 (열쇠 · 소품 두는 곳)
  const n0 = Math.min(1.0, H * 0.42);
  const n1 = n0 + 0.3;
  doors(g, b, [-W / 2, W / 2], [c.bottom - T, n0], c.zf, 0.45, n0 - 0.12);
  box(g, b, [c.x0, c.x1], [n0, n0 + T], [c.zb, c.zf - T]);
  box(g, b, [c.x0, c.x1], [n1 - T, n1], [c.zb, c.zf - T]);
  if (n1 + 0.2 < H) doors(g, b, [-W / 2, W / 2], [n1, H], c.zf, 0.45, n1 + 0.12);
}
function shelf(g: THREE.Group, b: THREE.Material, W: number, H: number, D: number) {
  const c = carcass(g, b, W, H, D);
  const doorTop = Math.min(0.8, H * 0.4);
  doors(g, b, [-W / 2, W / 2], [c.bottom - T, doorTop], c.zf, 0.45, doorTop - 0.1, 'h-top');
  const rows = Math.max(1, Math.round((c.top - doorTop) / 0.36));
  split(doorTop, c.top, rows).forEach(([y0, y1], i) => {
    if (i > 0) box(g, b, [c.x0, c.x1], [y0, y0 + T], [c.zb, c.zf - 0.01]);
    if (i % 2 === 0) books(g, [c.x0, c.x1], y0 + T, c.zb, c.zf, i + 3, y1 - y0);
  });
  box(g, b, [c.x0, c.x1], [doorTop, doorTop + T], [c.zb, c.zf - 0.01]);
}
function lowshelf(g: THREE.Group, b: THREE.Material, W: number, H: number, D: number) {
  const c = carcass(g, b, W, H, D, 0.04);
  const nc = cols(W, 0.4);
  const nr = Math.max(1, Math.round((c.top - c.bottom) / 0.33));
  split(c.x0, c.x1, nc).forEach(([a], i) => i > 0 && box(g, b, [a - T / 2, a + T / 2], [c.bottom, c.top], [c.zb, c.zf - 0.005]));
  split(c.bottom, c.top, nr).forEach(([y0], i) => i > 0 && box(g, b, [c.x0, c.x1], [y0 - T / 2, y0 + T / 2], [c.zb, c.zf - 0.005]));
  split(c.x0, c.x1, nc).forEach(([a, z], i) => {
    const [y0, y1] = split(c.bottom, c.top, nr)[i % nr];
    if (i % 2 === 0) books(g, [a, z], y0 + T / 2, c.zb, c.zf, i + 7, y1 - y0);
  });
}
function drawerChest(g: THREE.Group, b: THREE.Material, W: number, H: number, D: number) {
  const c = carcass(g, b, W, H, D, 0.08);
  drawers(g, b, [-W / 2, W / 2], [c.bottom - T, H], c.zf, Math.max(2, Math.round((H - 0.08) / 0.22)), W > 0.8 ? 2 : 1);
}
function desk(g: THREE.Group, b: THREE.Material, W: number, H: number, D: number) {
  const top = 0.03;
  box(g, b, [-W / 2, W / 2], [H - top, H], [-D / 2, D / 2], 0.003);
  // 왼쪽 옆판 다리, 오른쪽 서랍 3단 (좌우 반전이면 반대)
  box(g, b, [-W / 2, -W / 2 + T * 1.5], [0, H - top], [-D / 2, D / 2 - 0.02]);
  const dw = Math.min(0.42, W * 0.35);
  const x0 = W / 2 - dw;
  box(g, b, [x0, W / 2], [0, H - top], [-D / 2, D / 2 - T - 0.02]);
  drawers(g, b, [x0, W / 2], [0.04, H - top - 0.005], D / 2 - 0.02, 3);
  box(g, b, [-W / 2 + T, x0], [H - top - 0.25, H - top], [-D / 2, -D / 2 + T]);
}
function tvStand(g: THREE.Group, b: THREE.Material, W: number, H: number, D: number) {
  const legs = 0.1;
  for (const x of [-W / 2 + 0.06, W / 2 - 0.06]) for (const z of [-D / 2 + 0.06, D / 2 - 0.06]) cyl(g, dark(), x, z, [0, legs], 0.015);
  box(g, b, [-W / 2, W / 2], [legs, H], [-D / 2, D / 2 - T], 0.004);
  const n = cols(W, 0.45);
  split(-W / 2, W / 2, n).forEach(([a, z]) => box(g, b, [a + GAP, z - GAP], [legs + 0.01, H - 0.02], [D / 2 - T, D / 2], 0.003));
  // 서랍 앞 홈 (손잡이 없는 푸시 도어 느낌)
  box(g, std('#2f2b27', 0.8), [-W / 2 + 0.01, W / 2 - 0.01], [H - 0.035, H - 0.02], [D / 2 - 0.001, D / 2 + 0.001]);
  // TV (65인치쯤, 폭에 맞춤)
  const tw = Math.min(1.45, W * 0.8);
  const th = tw * 0.57;
  box(g, dark(), [-0.12, 0.12], [H, H + 0.012], [-0.08, 0.06]);
  box(g, dark(), [-0.02, 0.02], [H, H + 0.08], [-0.03, 0.0]);
  box(g, std('#111214', 0.25, 0.2), [-tw / 2, tw / 2], [H + 0.07, H + 0.07 + th], [-0.03, 0.0], 0.004);
}
function sink(g: THREE.Group, b: THREE.Material, W: number, H: number, D: number) {
  const top = 0.02;
  const c = carcass(g, b, W, H - top, D - 0.02, 0.1);
  doors(g, b, [-W / 2, W / 2], [c.bottom - T, H - top - 0.004], c.zf - 0.01, 0.5, H - top - 0.08, 'h-top');
  box(g, std('#e8e6e2', 0.35), [-W / 2, W / 2], [H - top, H], [-D / 2, D / 2], 0.003);
  // 싱크 볼 · 수전 (왼쪽 1/3), 쿡탑 (오른쪽)
  const sx = -W / 2 + Math.min(0.55, W * 0.28);
  box(g, std('#9fa3a8', 0.25, 0.8), [sx - 0.38, sx + 0.38], [H - 0.002, H + 0.001], [-D / 2 + 0.1, D / 2 - 0.08]);
  box(g, std('#7d8186', 0.3, 0.8), [sx - 0.36, sx + 0.36], [H - 0.0005, H + 0.0015], [-D / 2 + 0.12, D / 2 - 0.1]);
  cyl(g, metal(), sx, -D / 2 + 0.06, [H, H + 0.3], 0.016);
  const sp = box(g, metal(), [sx - 0.012, sx + 0.012], [H + 0.27, H + 0.3], [-D / 2 + 0.06, -D / 2 + 0.26], 0.006);
  if (sp) sp.rotation.x = 0.1;
  if (W > 1.4) {
    const cx = W / 2 - Math.min(0.45, W * 0.22);
    box(g, std('#141414', 0.15, 0.3), [cx - 0.3, cx + 0.3], [H, H + 0.006], [-D / 2 + 0.06, D / 2 - 0.06], 0.003);
    for (const [ox, oz, r] of [[-0.14, -0.09, 0.09], [0.14, -0.09, 0.07], [-0.14, 0.11, 0.07], [0.14, 0.11, 0.09]] as const)
      cyl(g, std('#3a3a3a', 0.4), cx + ox, oz, [H + 0.006, H + 0.007], r, r, 32);
  }
}
function upper(g: THREE.Group, b: THREE.Material, W: number, H: number, D: number) {
  // carcass 는 바닥판이 걸레받이 위에 있으니 상부장은 직접
  box(g, b, [-W / 2, W / 2], [0, H], [-D / 2, D / 2 - T]);
  doors(g, b, [-W / 2, W / 2], [0, H], D / 2, 0.45, 0, 'h-bottom');
  box(g, std('#fff6dd', 0.3), [-W / 2 + 0.03, W / 2 - 0.03], [-0.006, 0], [-D / 2 + 0.04, -D / 2 + 0.08]);
}
function island(g: THREE.Group, b: THREE.Material, W: number, H: number, D: number) {
  const top = 0.03;
  const over = Math.min(0.3, D * 0.3);
  const zb = -D / 2 + over;
  box(g, std('#3d3a36', 0.7), [-W / 2 + 0.02, W / 2 - 0.02], [0, 0.1], [zb + 0.02, D / 2 - 0.06]);
  box(g, b, [-W / 2, W / 2], [0.1, H - top], [zb, D / 2 - T]);
  drawers(g, b, [-W / 2, W / 2], [0.1, H - top - 0.004], D / 2, 2, cols(W, 0.6));
  box(g, std('#e8e6e2', 0.3), [-W / 2 - 0.02, W / 2 + 0.02], [H - top, H], [-D / 2, D / 2 + 0.02], 0.004);
}
function fridge(g: THREE.Group, b: THREE.Material, W: number, H: number, D: number) {
  box(g, b, [-W / 2, W / 2], [0.02, H], [-D / 2, D / 2 - 0.04], 0.01);
  const split1 = H * 0.58;
  // 위 양문 · 아래 서랍 둘
  for (const [x0, x1] of split(-W / 2, W / 2, 2)) box(g, b, [x0 + GAP, x1 - GAP], [H - split1 + GAP, H - GAP], [D / 2 - 0.04, D / 2], 0.008);
  for (const [x0, x1] of split(-W / 2, W / 2, 2)) box(g, b, [x0 + GAP, x1 - GAP], [0.02, H - split1 - GAP], [D / 2 - 0.04, D / 2], 0.008);
  vHandle(g, -0.03, H - split1 + 0.35, D / 2, 0.45);
  vHandle(g, 0.03, H - split1 + 0.35, D / 2, 0.45);
  hHandle(g, -W / 4, H - split1 - 0.06, D / 2, 0.25);
  hHandle(g, W / 4, H - split1 - 0.06, D / 2, 0.25);
}
function sofa(g: THREE.Group, b: THREE.Material, W: number, H: number, D: number) {
  const legs = 0.08;
  for (const x of [-W / 2 + 0.08, W / 2 - 0.08]) for (const z of [-D / 2 + 0.08, D / 2 - 0.08]) cyl(g, dark(), x, z, [0, legs], 0.018);
  const arm = Math.min(0.2, W * 0.1);
  const seatTop = Math.min(0.45, H * 0.56);
  box(g, b, [-W / 2, W / 2], [legs, seatTop - 0.1], [-D / 2, D / 2], 0.03);
  for (const s of [-1, 1]) box(g, b, s < 0 ? [-W / 2, -W / 2 + arm] : [W / 2 - arm, W / 2], [legs, Math.min(H, seatTop + 0.18)], [-D / 2, D / 2], 0.05);
  const back = Math.min(0.24, D * 0.28);
  box(g, b, [-W / 2 + arm, W / 2 - arm], [seatTop - 0.1, H], [-D / 2, -D / 2 + back * 0.55], 0.04);
  const n = W - 2 * arm > 1.6 ? 3 : W - 2 * arm > 0.9 ? 2 : 1;
  split(-W / 2 + arm, W / 2 - arm, n).forEach(([a, z]) => {
    box(g, b, [a + 0.005, z - 0.005], [seatTop - 0.1, seatTop], [-D / 2 + back * 0.5, D / 2 - 0.005], 0.04);
    const bc = box(g, b, [a + 0.01, z - 0.01], [seatTop, H - 0.03], [-D / 2 + back * 0.45, -D / 2 + back], 0.05);
    if (bc) bc.rotation.x = -0.1;
  });
  // 쿠션 하나 (포인트 색)
  const p = box(g, std('#d8cbb3', 0.95), [-W / 2 + arm + 0.05, -W / 2 + arm + 0.45], [seatTop, seatTop + 0.38], [-D / 2 + back + 0.02, -D / 2 + back + 0.14], 0.05);
  if (p) p.rotation.set(-0.25, 0.25, 0);
}
function table(g: THREE.Group, b: THREE.Material, W: number, H: number, D: number) {
  box(g, b, [-W / 2, W / 2], [H - 0.035, H], [-D / 2, D / 2], 0.008);
  const ix = W / 2 - 0.07;
  const iz = D / 2 - 0.07;
  for (const x of [-ix, ix]) for (const z of [-iz, iz]) box(g, b, [x - 0.025, x + 0.025], [0, H - 0.035], [z - 0.025, z + 0.025], 0.004);
}
function chair(g: THREE.Group, b: THREE.Material, W: number, H: number, D: number) {
  const seat = Math.min(0.46, H * 0.56);
  const ix = W / 2 - 0.03;
  const iz = D / 2 - 0.03;
  for (const x of [-ix, ix]) for (const z of [-iz, iz]) box(g, b, [x - 0.015, x + 0.015], [0, seat - 0.03], [z - 0.015, z + 0.015]);
  box(g, b, [-W / 2, W / 2], [seat - 0.03, seat], [-D / 2, D / 2], 0.008);
  for (const x of [-ix, ix]) box(g, b, [x - 0.015, x + 0.015], [seat, H], [-D / 2 + 0.015, -D / 2 + 0.045]);
  box(g, b, [-W / 2 + 0.01, W / 2 - 0.01], [H - 0.16, H], [-D / 2 + 0.015, -D / 2 + 0.04], 0.008);
}
function bed(g: THREE.Group, b: THREE.Material, W: number, H: number, D: number) {
  const legs = 0.06;
  const head = Math.min(0.08, D * 0.05);
  for (const x of [-W / 2 + 0.06, W / 2 - 0.06]) for (const z of [-D / 2 + 0.1, D / 2 - 0.06]) box(g, dark(), [x - 0.02, x + 0.02], [0, legs], [z - 0.02, z + 0.02]);
  const frameTop = Math.max(legs + 0.12, H - 0.22);
  box(g, b, [-W / 2, W / 2], [legs, frameTop], [-D / 2 + head, D / 2], 0.015);
  box(g, b, [-W / 2, W / 2], [legs, Math.max(H + 0.5, 0.95)], [-D / 2, -D / 2 + head], 0.02);
  // 매트리스 · 이불 · 베개
  box(g, std('#f5f3ef', 0.9), [-W / 2 + 0.02, W / 2 - 0.02], [frameTop, H], [-D / 2 + head + 0.01, D / 2 - 0.02], 0.04);
  box(g, std('#e9e3d8', 0.95), [-W / 2 + 0.01, W / 2 - 0.01], [H - 0.04, H + 0.04], [-D / 2 + head + (D - head) * 0.3, D / 2 - 0.005], 0.035);
  box(g, std('#ddd3c4', 0.95), [-W / 2 + 0.005, W / 2 - 0.005], [H, H + 0.045], [D / 2 - 0.45, D / 2 - 0.12], 0.02);
  const np = W >= 1.2 ? 2 : 1;
  split(-W / 2 + 0.08, W / 2 - 0.08, np).forEach(([a, z]) => {
    const p = box(g, std('#ffffff', 0.95), [a + 0.03, z - 0.03], [H, H + 0.13], [-D / 2 + head + 0.06, -D / 2 + head + 0.42], 0.06);
    if (p) p.rotation.x = -0.18;
  });
}
function nightstand(g: THREE.Group, b: THREE.Material, W: number, H: number, D: number) {
  const legs = 0.08;
  for (const x of [-W / 2 + 0.04, W / 2 - 0.04]) for (const z of [-D / 2 + 0.04, D / 2 - 0.04]) cyl(g, dark(), x, z, [0, legs], 0.012);
  box(g, b, [-W / 2, W / 2], [legs, H], [-D / 2, D / 2 - T], 0.006);
  drawers(g, b, [-W / 2, W / 2], [legs + 0.01, H - 0.01], D / 2, 2);
}
function bathtub(g: THREE.Group, b: THREE.Material, W: number, H: number, D: number) {
  const rim = 0.07;
  box(g, b, [-W / 2, W / 2], [0, H - 0.25], [-D / 2, D / 2], 0.01);
  box(g, b, [-W / 2, W / 2], [H - 0.25, H], [-D / 2, -D / 2 + rim], 0.01);
  box(g, b, [-W / 2, W / 2], [H - 0.25, H], [D / 2 - rim, D / 2], 0.01);
  box(g, b, [-W / 2, -W / 2 + rim], [H - 0.25, H], [-D / 2, D / 2], 0.01);
  box(g, b, [W / 2 - rim, W / 2], [H - 0.25, H], [-D / 2, D / 2], 0.01);
  box(g, std('#d5e4ea', 0.1), [-W / 2 + rim, W / 2 - rim], [H - 0.2, H - 0.19], [-D / 2 + rim, D / 2 - rim]);
  cyl(g, metal(), W / 2 - 0.15, -D / 2 + 0.035, [H, H + 0.14], 0.014);
  box(g, metal(), [W / 2 - 0.16, W / 2 - 0.14], [H + 0.12, H + 0.14], [-D / 2 + 0.03, -D / 2 + 0.15], 0.008);
}
function shower(g: THREE.Group, b: THREE.Material, W: number, H: number, D: number) {
  box(g, std('#f4f4f2', 0.4), [-W / 2, W / 2], [0, 0.05], [-D / 2, D / 2], 0.01);
  const glass = new THREE.MeshPhysicalMaterial({ color: b instanceof THREE.MeshStandardMaterial ? b.color : '#cfe0e6', transparent: true, opacity: 0.3, roughness: 0.05 });
  box(g, glass, [-W / 2, W / 2], [0.05, H], [D / 2 - 0.01, D / 2]);
  box(g, glass, [-W / 2, -W / 2 + 0.01], [0.05, H], [-D / 2, D / 2]);
  box(g, metal(), [-W / 2, W / 2], [H - 0.02, H], [D / 2 - 0.015, D / 2 + 0.005]);
  box(g, metal(), [-W / 2 - 0.005, -W / 2 + 0.015], [H - 0.02, H], [-D / 2, D / 2]);
  cyl(g, metal(), 0, -D / 2 + 0.03, [0.9, H - 0.1], 0.012);
  cyl(g, metal(), 0, -D / 2 + 0.12, [H - 0.12, H - 0.1], 0.1, 0.1, 32);
}
function toilet(g: THREE.Group, b: THREE.Material, W: number, H: number, D: number) {
  const tankD = Math.min(0.2, D * 0.3);
  box(g, b, [-W / 2, W / 2], [0.38, H], [-D / 2, -D / 2 + tankD], 0.025);
  cyl(g, b, 0, -D / 2 + tankD + 0.02, [0, 0.36], W * 0.32, 0.12);
  cyl(g, b, 0, D / 2 - (D - tankD) / 2 + 0.01, [0.0, 0.38], W * 0.42, (D - tankD) / 2 - 0.01, 32);
  cyl(g, std('#f7f7f5', 0.3), 0, D / 2 - (D - tankD) / 2 + 0.01, [0.38, 0.41], W * 0.45, (D - tankD) / 2, 32);
  box(g, metal(), [W / 2 - 0.1, W / 2 - 0.04], [H - 0.012, H + 0.004], [-D / 2 + 0.05, -D / 2 + 0.1], 0.004);
}
function vanity(g: THREE.Group, b: THREE.Material, W: number, H: number, D: number) {
  const bottom = Math.min(0.3, H * 0.35);
  box(g, b, [-W / 2, W / 2], [bottom, H - 0.03], [-D / 2, D / 2 - T]);
  doors(g, b, [-W / 2, W / 2], [bottom, H - 0.035], D / 2, 0.4, H - 0.09, 'h-top');
  box(g, std('#f7f7f5', 0.25), [-W / 2, W / 2], [H - 0.03, H], [-D / 2, D / 2], 0.006);
  cyl(g, std('#e4e8ea', 0.15), 0, 0.02, [H - 0.001, H + 0.001], Math.min(0.24, W * 0.3), Math.min(0.17, D * 0.34), 40);
  cyl(g, metal(), 0, -D / 2 + 0.06, [H, H + 0.2], 0.014);
  box(g, metal(), [-0.012, 0.012], [H + 0.18, H + 0.2], [-D / 2 + 0.06, -D / 2 + 0.18], 0.006);
  // 거울 (벽에)
  const mw = Math.min(0.8, W * 0.9);
  box(g, std('#c9d3d8', 0.05, 0.9), [-mw / 2, mw / 2], [H + 0.3, H + 1.1], [-D / 2, -D / 2 + 0.02], 0.01);
}

// ───────────── 더한 가구 · 가전 · 소품

/** 앞(+Z)을 보는 원판 (세탁기 문 등) */
function disc(g: THREE.Group, m: THREE.Material, cx: number, cy: number, z: number, r: number, dep = 0.03) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, dep, 40), m);
  mesh.rotation.x = Math.PI / 2;
  mesh.position.set(cx, cy, z + dep / 2);
  g.add(mesh);
  return mesh;
}
/** 몸통 재질의 색 (따로 만든 재질에 같은 색을 쓸 때) */
const colorOf = (b: THREE.Material) => (b instanceof THREE.MeshStandardMaterial ? b.color.clone() : new THREE.Color('#cccccc'));
const mirrorM = () => std('#c9d3d8', 0.05, 0.9);

function ovenTall(g: THREE.Group, b: THREE.Material, W: number, H: number, D: number) {
  const c = carcass(g, b, W, H, D, 0.1);
  const o0 = Math.min(0.85, H * 0.37);
  const o1 = o0 + 0.95;
  drawers(g, b, [-W / 2, W / 2], [c.bottom - T, o0], c.zf, 2);
  // 오븐 · 전자레인지 (검은 유리)
  const glass = std('#1c1d1f', 0.15, 0.3);
  box(g, glass, [-W / 2 + 0.02, W / 2 - 0.02], [o0 + 0.01, o0 + 0.55], [c.zf - T, c.zf], 0.004);
  hHandle(g, 0, o0 + 0.5, c.zf, W * 0.6);
  box(g, glass, [-W / 2 + 0.02, W / 2 - 0.02], [o0 + 0.57, o1 - 0.01], [c.zf - T, c.zf], 0.004);
  if (o1 + 0.2 < H) doors(g, b, [-W / 2, W / 2], [o1, H], c.zf, 0.6, o1 + 0.08, 'h-bottom');
}
function dishwasher(g: THREE.Group, b: THREE.Material, W: number, H: number, D: number) {
  box(g, std('#3d3a36', 0.7), [-W / 2 + 0.02, W / 2 - 0.02], [0, 0.1], [-D / 2, D / 2 - 0.05]);
  box(g, b, [-W / 2, W / 2], [0.1, H - 0.02], [-D / 2, D / 2 - T]);
  box(g, b, [-W / 2 + GAP, W / 2 - GAP], [0.1, H - 0.03], [D / 2 - T, D / 2], 0.003);
  box(g, dark(), [-W / 2 + 0.04, W / 2 - 0.04], [H - 0.09, H - 0.06], [D / 2, D / 2 + 0.002]);
  hHandle(g, 0, H - 0.13, D / 2, W * 0.7);
  box(g, std('#e8e6e2', 0.35), [-W / 2, W / 2], [H - 0.02, H], [-D / 2, D / 2], 0.003);
}
function kfridge(g: THREE.Group, b: THREE.Material, W: number, H: number, D: number) {
  box(g, b, [-W / 2, W / 2], [0.02, H], [-D / 2, D / 2 - 0.04], 0.01);
  const m = H * 0.5;
  for (const [y0, y1] of [[0.02, m], [m, H]] as Range[]) for (const [x0, x1] of split(-W / 2, W / 2, 2)) box(g, b, [x0 + GAP, x1 - GAP], [y0 + GAP, y1 - GAP], [D / 2 - 0.04, D / 2], 0.008);
  for (const y of [m - 0.07, H - 0.07]) for (const x of [-W / 4, W / 4]) hHandle(g, x, y, D / 2, 0.22);
}
/** 드럼 한 대 (세탁기 · 건조기 · 타워의 한 칸) */
function drum(g: THREE.Group, b: THREE.Material, W: number, y0: number, y1: number, D: number) {
  box(g, b, [-W / 2, W / 2], [y0, y1], [-D / 2, D / 2], 0.02);
  const h = y1 - y0;
  box(g, std('#2a2c30', 0.3), [-W / 2 + 0.04, W / 2 - 0.04], [y1 - 0.12, y1 - 0.04], [D / 2, D / 2 + 0.004], 0.004);
  const r = Math.min(W * 0.36, (h - 0.16) * 0.42);
  const cy = y0 + (h - 0.12) / 2;
  disc(g, std('#c9cbce', 0.3, 0.6), 0, cy, D / 2, r, 0.03);
  disc(g, std('#1b1d20', 0.08, 0.2), 0, cy, D / 2 + 0.02, r * 0.74, 0.02);
}
function washer(g: THREE.Group, b: THREE.Material, W: number, H: number, D: number) {
  drum(g, b, W, 0.02, H, D);
}
function washtower(g: THREE.Group, b: THREE.Material, W: number, H: number, D: number) {
  drum(g, b, W, 0.02, H * 0.5, D);
  drum(g, b, W, H * 0.5, H, D);
}
function styler(g: THREE.Group, b: THREE.Material, W: number, H: number, D: number) {
  box(g, b, [-W / 2, W / 2], [0.02, H], [-D / 2, D / 2 - 0.03], 0.01);
  box(g, std('#3a3d42', 0.08, 0.6), [-W / 2 + GAP, W / 2 - GAP], [0.02, H - GAP], [D / 2 - 0.03, D / 2], 0.008);
  vHandle(g, W / 2 - 0.03, H * 0.55, D / 2, 0.5);
}
function standAc(g: THREE.Group, b: THREE.Material, W: number, H: number, D: number) {
  box(g, b, [-W / 2, W / 2], [0, H], [-D / 2, D / 2], Math.min(W, D) * 0.22);
  box(g, std('#c9cdd2', 0.5), [-W / 2 + 0.07, W / 2 - 0.07], [H * 0.35, H - 0.14], [D / 2 - 0.01, D / 2 + 0.003], 0.02);
  box(g, dark(), [-0.05, 0.05], [H - 0.11, H - 0.08], [D / 2 - 0.01, D / 2 + 0.004]);
}
function wallAc(g: THREE.Group, b: THREE.Material, W: number, H: number, D: number) {
  box(g, b, [-W / 2, W / 2], [0, H], [-D / 2, D / 2], 0.04);
  box(g, dark(), [-W / 2 + 0.06, W / 2 - 0.06], [0.03, 0.07], [D / 2 - 0.03, D / 2 + 0.002]);
}
function wallTv(g: THREE.Group, b: THREE.Material, W: number, H: number, D: number) {
  box(g, b, [-W / 2, W / 2], [0, H], [-D / 2, D / 2], 0.004);
  box(g, std('#08090a', 0.12, 0.3), [-W / 2 + 0.008, W / 2 - 0.008], [0.008, H - 0.008], [D / 2, D / 2 + 0.001]);
}
function purifier(g: THREE.Group, b: THREE.Material, W: number, H: number, D: number) {
  cyl(g, b, 0, 0, [0, H], W / 2, D / 2, 40);
  cyl(g, dark(), 0, 0, [H, H + 0.004], (W / 2) * 0.8, (D / 2) * 0.8, 40);
  box(g, std('#c9cdd2', 0.5), [-W * 0.3, W * 0.3], [H * 0.15, H * 0.75], [D / 2 - 0.03, D / 2 + 0.002], 0.02);
}
function lsofa(g: THREE.Group, b: THREE.Material, W: number, H: number, D: number) {
  const legs = 0.08;
  const seat = Math.min(0.45, H * 0.56);
  const sd = Math.min(0.95, D * 0.6); // 긴 쪽 앉는 깊이
  const cw = Math.min(0.95, W * 0.4); // 오른쪽 카우치 폭
  const back = 0.2;
  const arm = 0.18;
  for (const [x, z] of [[-W / 2 + 0.08, -D / 2 + 0.08], [W / 2 - 0.08, -D / 2 + 0.08], [-W / 2 + 0.08, -D / 2 + sd - 0.08], [W / 2 - 0.08, D / 2 - 0.08], [W / 2 - cw + 0.08, D / 2 - 0.08]] as const)
    cyl(g, dark(), x, z, [0, legs], 0.018);
  box(g, b, [-W / 2, W / 2], [legs, seat - 0.1], [-D / 2, -D / 2 + sd], 0.03);
  box(g, b, [W / 2 - cw, W / 2], [legs, seat - 0.1], [-D / 2 + sd - 0.05, D / 2], 0.03);
  box(g, b, [-W / 2, W / 2], [legs, H], [-D / 2, -D / 2 + back], 0.04);
  box(g, b, [-W / 2, -W / 2 + arm], [legs, seat + 0.18], [-D / 2, -D / 2 + sd], 0.05);
  const n = W - arm - cw > 1.4 ? 2 : 1;
  split(-W / 2 + arm, W / 2 - cw, n).forEach(([a, z]) => box(g, b, [a + 0.005, z - 0.005], [seat - 0.1, seat], [-D / 2 + back, -D / 2 + sd - 0.005], 0.04));
  box(g, b, [W / 2 - cw + 0.005, W / 2 - 0.005], [seat - 0.1, seat], [-D / 2 + back, D / 2 - 0.005], 0.04);
  split(-W / 2 + arm, W / 2, n + 1).forEach(([a, z]) => {
    const bc = box(g, b, [a + 0.01, z - 0.01], [seat, H - 0.03], [-D / 2 + back - 0.02, -D / 2 + back + 0.14], 0.05);
    if (bc) bc.rotation.x = -0.1;
  });
}
function roundTable(g: THREE.Group, b: THREE.Material, W: number, H: number, D: number) {
  cyl(g, b, 0, 0, [H - 0.03, H], W / 2, D / 2, 48);
  cyl(g, b, 0, 0, [0.02, H - 0.03], 0.035);
  const r = Math.min(W, D) * 0.28;
  cyl(g, b, 0, 0, [0, 0.02], r, r, 32);
}
function bench(g: THREE.Group, b: THREE.Material, W: number, H: number, D: number) {
  box(g, b, [-W / 2, W / 2], [H - 0.04, H], [-D / 2, D / 2], 0.006);
  for (const s of [-1, 1]) box(g, b, s < 0 ? [-W / 2 + 0.04, -W / 2 + 0.07] : [W / 2 - 0.07, W / 2 - 0.04], [0, H - 0.04], [-D / 2 + 0.02, D / 2 - 0.02]);
}
function stool(g: THREE.Group, b: THREE.Material, W: number, H: number, D: number) {
  cyl(g, b, 0, 0, [H - 0.05, H], W / 2, D / 2, 32);
  const r = Math.min(W, D) / 2 - 0.05;
  for (const a of [0.785, 2.356, 3.927, 5.497]) cyl(g, dark(), Math.cos(a) * r, Math.sin(a) * r, [0, H - 0.05], 0.012);
}
function dresser(g: THREE.Group, b: THREE.Material, W: number, H: number, D: number) {
  desk(g, b, W, H, D);
  const mw = Math.min(0.6, W * 0.6);
  box(g, b, [-mw / 2 - 0.02, mw / 2 + 0.02], [H + 0.03, H + 0.87], [-D / 2, -D / 2 + 0.02], 0.01);
  box(g, mirrorM(), [-mw / 2, mw / 2], [H + 0.05, H + 0.85], [-D / 2 + 0.02, -D / 2 + 0.025]);
}
function wallShelf(g: THREE.Group, b: THREE.Material, W: number, H: number, D: number) {
  const t = Math.min(H, 0.03);
  box(g, b, [-W / 2, W / 2], [0, t], [-D / 2, D / 2], 0.003);
  books(g, [-W / 2, W / 2], t, -D / 2 - 0.02, D / 2, 5, 0.3);
}
function rug(g: THREE.Group, b: THREE.Material, W: number, H: number, D: number) {
  box(g, b, [-W / 2, W / 2], [0, Math.min(H, 0.012)], [-D / 2, D / 2], 0.004);
  const m = new THREE.MeshStandardMaterial({ color: colorOf(b).multiplyScalar(0.8), roughness: 1 });
  box(g, m, [-W / 2 + 0.08, W / 2 - 0.08], [0, Math.min(H, 0.012) + 0.001], [-D / 2 + 0.08, D / 2 - 0.08]);
  box(g, b, [-W / 2 + 0.12, W / 2 - 0.12], [0, Math.min(H, 0.012) + 0.002], [-D / 2 + 0.12, D / 2 - 0.12]);
}
function plant(g: THREE.Group, b: THREE.Material, W: number, H: number, D: number) {
  const ph = Math.min(0.38, H * 0.3);
  cyl(g, b, 0, 0, [0, ph], W * 0.32, D * 0.32, 32);
  cyl(g, std('#3b2f26', 0.9), 0, 0, [ph - 0.01, ph], W * 0.3, D * 0.3, 32);
  cyl(g, std('#6b5643', 0.8), 0, 0, [ph, H * 0.6], 0.015);
  const leaf = std('#4f7a4a', 0.8);
  for (const [x, y, z, r] of [[0, 0.78, 0, 0.5], [0.14, 0.66, 0.06, 0.38], [-0.12, 0.7, -0.07, 0.4], [0.03, 0.9, 0.08, 0.32]]) {
    const m = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), leaf);
    m.scale.set(W * r, H * r * 0.32, D * r);
    m.position.set(W * x, H * y, D * z);
    g.add(m);
  }
}
function floorLamp(g: THREE.Group, b: THREE.Material, W: number, H: number, D: number) {
  cyl(g, b, 0, 0, [0, 0.02], W * 0.35, D * 0.35, 32);
  cyl(g, b, 0, 0, [0.02, H - 0.28], 0.01);
  const shade = new THREE.Mesh(
    new THREE.CylinderGeometry(W * 0.3, W * 0.45, 0.3, 32, 1, true),
    new THREE.MeshStandardMaterial({ color: '#f3ece0', roughness: 0.9, side: THREE.DoubleSide, emissive: new THREE.Color('#ffe7c2'), emissiveIntensity: 0.4 }),
  );
  shade.position.y = H - 0.15;
  g.add(shade);
}
function pendant(g: THREE.Group, b: THREE.Material, W: number, H: number, D: number) {
  cyl(g, dark(), 0, 0, [H * 0.45, H], 0.004);
  const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.035, Math.min(W, D) / 2, H * 0.45, 32, 1, true), new THREE.MeshStandardMaterial({ color: colorOf(b), roughness: 0.5, metalness: 0.3, side: THREE.DoubleSide }));
  shade.position.y = (H * 0.45) / 2;
  g.add(shade);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.045, 20, 12), new THREE.MeshStandardMaterial({ color: '#fff8ea', emissive: new THREE.Color('#ffe2b0'), emissiveIntensity: 1.6 }));
  bulb.position.y = 0.06;
  g.add(bulb);
}
function curtain(g: THREE.Group, b: THREE.Material, W: number, H: number, D: number) {
  box(g, metal(), [-W / 2, W / 2], [H - 0.02, H], [-D / 2 + 0.03, -D / 2 + 0.05]);
  const n = Math.max(6, Math.round(W / 0.09));
  split(-W / 2, W / 2, n).forEach(([a, z], i) => {
    const off = i % 2 ? 0.04 : 0;
    box(g, b, [a, z + 0.012], [0.01, H - 0.03], [-D / 2 + 0.05 + off, -D / 2 + 0.065 + off]);
  });
}
function standMirror(g: THREE.Group, b: THREE.Material, W: number, H: number, D: number) {
  box(g, b, [-W / 2, W / 2], [0, H], [-D / 2, -D / 2 + 0.03], 0.01);
  box(g, mirrorM(), [-W / 2 + 0.03, W / 2 - 0.03], [0.03, H - 0.03], [-D / 2 + 0.03, -D / 2 + 0.035]);
}
function mirrorCab(g: THREE.Group, b: THREE.Material, W: number, H: number, D: number) {
  box(g, b, [-W / 2, W / 2], [0, H], [-D / 2, D / 2 - T]);
  for (const [a, z] of split(-W / 2, W / 2, cols(W, 0.4))) box(g, mirrorM(), [a + GAP, z - GAP], [GAP, H - GAP], [D / 2 - T, D / 2], 0.003);
}

const BUILD: Record<DesignFurnitureKind, (g: THREE.Group, b: THREE.Material, W: number, H: number, D: number) => void> = {
  wardrobe,
  shelf,
  drawer: drawerChest,
  lowshelf,
  desk,
  shoe,
  tv: tvStand,
  pantry: wardrobe,
  wallshelf: wallShelf,
  sink,
  upper,
  island,
  oventall: ovenTall,
  dishwasher,
  fridge,
  kfridge,
  washer,
  dryer: washer,
  washtower,
  styler,
  standac: standAc,
  wallac: wallAc,
  walltv: wallTv,
  purifier,
  sofa,
  lsofa,
  armchair: sofa,
  coffee: table,
  sidetable: roundTable,
  table,
  roundtable: roundTable,
  chair,
  bench,
  stool,
  bed,
  bedk: bed,
  beds: bed,
  dresser,
  rug,
  plant,
  floorlamp: floorLamp,
  pendant,
  curtain,
  mirror: standMirror,
  nightstand,
  bathtub,
  shower,
  toilet,
  vanity,
  mirrorcab: mirrorCab,
};

// ───────────────────────── 실제 3D 모델 (Poly Haven, CC0 — public/models/LICENSE.txt)

/**
 * 조립 대신 실제 모델을 쓰는 가구. 모델은 가구 크기(폭 · 깊이 · 높이)에 맞춰 늘린다(uniform: 비율 그대로, 화분 같은 것).
 * rot: 모델 앞면을 +Z 로 돌리는 각(도). tint: 색을 바꾸면 그 재질(이름에 포함)에 색을 곱한다.
 */
const MODELS: Partial<Record<DesignFurnitureKind, { file: string; rot?: number; uniform?: boolean; tint?: string }>> = {
  armchair: { file: 'modern_arm_chair_01', tint: 'pillow' },
  coffee: { file: 'modern_coffee_table_01', rot: 90, tint: 'table' },
  sidetable: { file: 'side_table_01', tint: 'side_table' },
  chair: { file: 'dining_chair_02', tint: 'chair' },
  plant: { file: 'potted_plant_02', uniform: true },
  tv: { file: 'modern_wooden_cabinet', tint: 'modern_wooden_cabinet' },
};
type Tpl = { scene: THREE.Group; size: THREE.Vector3; center: THREE.Vector3; minY: number };
const tpls = new Map<DesignFurnitureKind, Tpl>();
let modelsP: Promise<void> | null = null;

/** 실제 모델을 다 받아 둔다 (한 번만). 못 받은 것은 조립 가구로 그린다 */
export function loadFurnitureModels(): Promise<void> {
  if (modelsP) return modelsP;
  const loader = new GLTFLoader();
  modelsP = Promise.all(
    (Object.entries(MODELS) as [DesignFurnitureKind, NonNullable<(typeof MODELS)[DesignFurnitureKind]>][]).map(async ([kind, m]) => {
      try {
        const g = await loader.loadAsync(`/models/${m.file}.glb`);
        const scene = new THREE.Group();
        const root = g.scene;
        root.rotation.y = ((m.rot ?? 0) * Math.PI) / 180;
        scene.add(root);
        scene.updateMatrixWorld(true);
        // 같이 쓰는 모양 · 무늬는 3D 화면이 다시 지을 때 버리지 않게
        root.traverse((o) => {
          if (!(o instanceof THREE.Mesh)) return;
          o.geometry.userData.keep = true;
          for (const mat of Array.isArray(o.material) ? o.material : [o.material]) {
            mat.userData.keep = true;
            for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap'] as const) {
              const t = (mat as THREE.MeshStandardMaterial)[k];
              if (t) t.userData.keep = true;
            }
          }
        });
        const box = new THREE.Box3().setFromObject(scene);
        tpls.set(kind, { scene, size: box.getSize(new THREE.Vector3()), center: box.getCenter(new THREE.Vector3()), minY: box.min.y });
      } catch (e) {
        console.warn(`가구 모델을 못 받았어요 (${kind}) → 조립 가구로`, e);
      }
    }),
  ).then(() => {
    modelsDone = true;
  });
  return modelsP;
}
let modelsDone = false;
/** 실제 모델 받기가 끝났나 (못 받은 것 포함) */
export const furnitureModelsReady = () => modelsDone;

/** 모델을 가구 크기에 맞춰 g 에 넣는다. 모델이 없으면 false */
function modelInto(g: THREE.Group, it: DesignItem, W: number, H: number, D: number) {
  const m = MODELS[it.kind];
  const t = tpls.get(it.kind);
  if (!m || !t) return false;
  const obj = t.scene.clone(true);
  let sx = W / t.size.x;
  let sy = H / t.size.y;
  let sz = D / t.size.z;
  // 화분처럼 비율을 지키는 것: 키에 맞추되 잎이 자리보다 1.6배 넘게 퍼지지 않게
  if (m.uniform) sx = sy = sz = Math.min(sy, 1.6 * Math.min(sx, sz));
  const wrap = new THREE.Group();
  wrap.add(obj);
  obj.position.set(-t.center.x, -t.minY, -t.center.z);
  wrap.scale.set(sx, sy, sz);
  // 색을 기본에서 바꿨으면 그 재질에 색을 곱한다 (무늬는 모델 것 그대로)
  if (m.tint && it.color.toLowerCase() !== DESIGN_FURNITURE[it.kind].color.toLowerCase())
    obj.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const src = o.material as THREE.MeshStandardMaterial;
      if (!src.name?.includes(m.tint!)) return;
      const c = src.clone();
      c.userData = {};
      c.color = new THREE.Color(it.color).multiplyScalar(1.6);
      o.material = c;
    });
  g.add(wrap);
  return true;
}

/** 가구 하나 → 평면 자리에 놓인 3D 그룹 (가운데 · 방향 · 반전 · 띄움까지). 모든 면에 pick = 가구 id */
export function furnitureObject(it: DesignItem, body: THREE.Material, selected = false) {
  const inner = new THREE.Group();
  if (!modelInto(inner, it, it.w / 1000, it.h / 1000, it.d / 1000)) BUILD[it.kind](inner, body, it.w / 1000, it.h / 1000, it.d / 1000);
  else inner.userData.model = true;
  const outer = new THREE.Group();
  outer.add(inner);
  if (it.flip) inner.scale.x = -1;
  inner.rotation.y = (-it.rot * Math.PI) / 180;
  const fw = it.rot === 90 || it.rot === 270 ? it.d : it.w;
  const fd = it.rot === 90 || it.rot === 270 ? it.w : it.d;
  outer.position.set((it.x + fw / 2) / 1000, DESIGN_FURNITURE[it.kind].lift / 1000 + 0.003, (it.y + fd / 2) / 1000);
  outer.userData.pick = it.id;
  outer.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.castShadow = true;
    o.receiveShadow = true;
    o.userData.pick = it.id;
    if (selected) {
      // 몸통 재질은 같이 쓰니 고른 표시는 복제한 재질에
      const m = (o.material as THREE.MeshStandardMaterial).clone();
      m.userData = {};
      m.emissive = new THREE.Color('#3b82f6');
      m.emissiveIntensity = 0.28;
      o.material = m;
    }
  });
  return outer;
}

// ───────────────────────── 목록 그림 (한 번 그려 두고 data URL 로)

const thumbs = new Map<string, string>();
let thumbR: { renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera } | null = null;

/** 가구 목록 카드 그림: 기본 크기 · 색으로 비스듬히 위에서 */
export function furnitureThumb(kind: DesignFurnitureKind, size = 160): string {
  const hit = thumbs.get(kind);
  if (hit) return hit;
  if (typeof document === 'undefined') return '';
  try {
    if (!thumbR) {
      const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
      renderer.setPixelRatio(1);
      renderer.setSize(size, size * 0.75, false);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      // 흰 바탕 카드에서 밝은 가구가 날아가 보이지 않게 3D 화면보다 어둡게
      renderer.toneMappingExposure = 0.78;
      const scene = new THREE.Scene();
      const pm = new THREE.PMREMGenerator(renderer);
      scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
      scene.environmentIntensity = 0.55;
      scene.add(new THREE.HemisphereLight('#ffffff', '#8f8a80', 0.5));
      const sun = new THREE.DirectionalLight('#fff6e8', 1.6);
      sun.position.set(3, 6, 4);
      scene.add(sun);
      thumbR = { renderer, scene, camera: new THREE.PerspectiveCamera(30, 4 / 3, 0.05, 50) };
    }
    const { renderer, scene, camera } = thumbR;
    const f = DESIGN_FURNITURE[kind];
    const it: DesignItem = { id: 't', kind, x: -f.w / 2, y: -f.d / 2, w: f.w, d: f.d, h: f.h, rot: 0, flip: false, color: f.color, pattern: 'plain' };
    const obj = furnitureObject(it, new THREE.MeshStandardMaterial({ color: f.color, roughness: 0.7 }));
    obj.position.y = 0;
    scene.add(obj);
    const bb = new THREE.Box3().setFromObject(obj);
    const c = bb.getCenter(new THREE.Vector3());
    const r = bb.getSize(new THREE.Vector3()).length() / 2;
    const dist = r / Math.sin((camera.fov * Math.PI) / 360) * 0.9;
    camera.position.set(c.x + dist * 0.55, c.y + dist * 0.45, c.z + dist * 0.7);
    camera.lookAt(c);
    renderer.render(scene, camera);
    const url = renderer.domElement.toDataURL('image/png');
    scene.remove(obj);
    disposeObject(obj);
    thumbs.set(kind, url);
    return url;
  } catch {
    return '';
  }
}

/** 그룹 안 모든 모양 · 재질 버리기 (같이 쓰는 몸통 재질은 keep 에) */
export function disposeObject(o: THREE.Object3D, keep?: Set<THREE.Material>) {
  o.traverse((x) => {
    if (!(x instanceof THREE.Mesh)) return;
    if (!x.geometry.userData.keep) x.geometry.dispose();
    for (const m of Array.isArray(x.material) ? x.material : [x.material]) if (!keep?.has(m) && !m.userData.keep) m.dispose();
  });
}
