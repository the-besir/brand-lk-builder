'use client';

import * as THREE from 'three';
import type { DesignOpening, DesignRoom } from '@the-besir/shared';
import { openingDir } from './design-plan';

/**
 * 3D 문 (문 · 현관문 · 양쪽 여닫이 · 미닫이 · 폴딩 도어): 문틀 · 양쪽 문선 + 문짝.
 * - 여닫이(문 · 현관문 · 양쪽): 문짝이 경첩 축(pivot)에 달려 돈다. 여는 쪽(swing) · 경첩 끝(hinge)은 평면도와 같다
 * - 미닫이: 벽 한쪽 면(swing)에 붙은 문짝이 벽을 따라 미끄러진다. hinge 면 반대로 연다
 * - 폴딩: 유리 문짝 여러 장이 접히며 경첩 끝(hinge)으로 모인다. swing 쪽으로 튀어나온다
 * set(e) 로 0(닫힘) ~ 1(열림) 사이 모습을 만든다. 평면 (x, y) → 3D (X, Z), mm → m.
 */
const M = (mm: number) => mm / 1000;
/** 문틀 두께(보이는 면) · 깊이(벽 두께 양쪽 80 씩) */
const JAMB = 45;
const DEPTH = 170;
/** 문선 폭 · 두께 */
const CASE_W = 60;
const CASE_T = 12;
/** 문짝 두께 · 바닥 틈 */
const LEAF_T = 40;
const FLOOR_GAP = 8;

export interface DoorParts {
  /** 장면에 넣을 것들 (문틀 · 문짝) */
  objs: THREE.Object3D[];
  /** 0 = 닫힘, 1 = 다 열림 */
  set: (e: number) => void;
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

type Mats = { body: THREE.Material; trim: THREE.Material; metal: THREE.Material };

const box = (sx: number, sy: number, sz: number, m: THREE.Material) => {
  const b = new THREE.Mesh(new THREE.BoxGeometry(M(sx), M(sy), M(sz)), m);
  b.castShadow = true;
  b.receiveShadow = true;
  return b;
};

/**
 * 문짝 하나: 로컬 X 0 ~ w (0 이 경첩 · 뒤쪽 끝), Y 바닥부터, Z 가운데.
 * style: panel(몰딩 두 칸) · flush(민짜) / handle: lever(레버) · pull(세로 손잡이) · recess(미닫이 홈)
 */
function leafMesh(w: number, h: number, t: number, m: Mats, style: 'panel' | 'flush', handle: 'lever' | 'pull' | 'recess') {
  const leaf = new THREE.Group();
  const slab = box(w, h, t, m.body);
  slab.position.set(M(w / 2), M(FLOOR_GAP + h / 2), 0);
  leaf.add(slab);
  if (style === 'panel') {
    const inset = Math.min(110, w * 0.15);
    const mw = 14;
    const split = FLOOR_GAP + h * 0.42;
    const panels: [number, number][] = [
      [FLOOR_GAP + inset, split - inset / 2],
      [split + inset / 2, FLOOR_GAP + h - inset],
    ];
    for (const sz of [-1, 1]) {
      const z = M(sz * (t / 2 + 2));
      for (const [y0, y1] of panels) {
        const pw = w - 2 * inset;
        const ph = y1 - y0;
        if (pw < 100 || ph < 100) continue;
        for (const [sx, sy, px, py] of [
          [pw, mw, inset + pw / 2, y0],
          [pw, mw, inset + pw / 2, y1],
          [mw, ph, inset, (y0 + y1) / 2],
          [mw, ph, inset + pw, (y0 + y1) / 2],
        ] as const) {
          const mm = box(sx, sy, 4, m.trim);
          mm.position.set(M(px), M(py), z);
          leaf.add(mm);
        }
      }
    }
  }
  const hy = M(1000);
  const hx = M(w - 65);
  for (const sz of [-1, 1]) {
    const parts: THREE.Object3D[] = [];
    if (handle === 'lever') {
      // 동그란 받침 · 목 · 경첩 쪽으로 누운 레버
      const rose = new THREE.Mesh(new THREE.CylinderGeometry(M(27), M(27), M(10), 28), m.metal);
      rose.rotation.x = Math.PI / 2;
      rose.position.set(hx, hy, M(sz * (t / 2 + 5)));
      const neck = new THREE.Mesh(new THREE.CylinderGeometry(M(9), M(9), M(42), 16), m.metal);
      neck.rotation.x = Math.PI / 2;
      neck.position.set(hx, hy, M(sz * (t / 2 + 10 + 21)));
      const lever = new THREE.Mesh(new THREE.CapsuleGeometry(M(10), M(120), 4, 12), m.metal);
      lever.rotation.z = Math.PI / 2;
      lever.position.set(hx - M(55), hy, M(sz * (t / 2 + 10 + 38)));
      parts.push(rose, neck, lever);
    } else if (handle === 'pull') {
      // 현관문 세로 손잡이: 받침 두 개 + 긴 봉
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(M(14), M(14), M(700), 16), m.metal);
      bar.position.set(hx, hy, M(sz * (t / 2 + 50)));
      parts.push(bar);
      for (const dy of [-300, 300]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(M(10), M(10), M(50), 12), m.metal);
        post.rotation.x = Math.PI / 2;
        post.position.set(hx, hy + M(dy), M(sz * (t / 2 + 25)));
        parts.push(post);
      }
    } else {
      // 미닫이 손 홈: 앞 끝 가까이 세로로 긴 금속 판
      const r = box(30, 260, 4, m.metal);
      r.position.set(hx + M(20), hy, M(sz * (t / 2 + 1)));
      parts.push(r);
    }
    for (const x of parts) {
      x.castShadow = true;
      x.userData.doorHandle = true;
      leaf.add(x);
    }
  }
  return leaf;
}

/** 폴딩 도어 한 장: 알루미늄 테 + 유리 (로컬 X 0 ~ w) */
function glassPanel(w: number, h: number, frameM: THREE.Material, glassM: THREE.Material) {
  const g = new THREE.Group();
  const f = 45;
  const pane = new THREE.Mesh(new THREE.BoxGeometry(M(w - 2 * f), M(h - 2 * f), M(8)), glassM);
  pane.position.set(M(w / 2), M(FLOOR_GAP + h / 2), 0);
  g.add(pane);
  for (const [sx, sy, px, py] of [
    [w, f, w / 2, FLOOR_GAP + f / 2],
    [w, f, w / 2, FLOOR_GAP + h - f / 2],
    [f, h, f / 2, FLOOR_GAP + h / 2],
    [f, h, w - f / 2, FLOOR_GAP + h / 2],
  ] as const) {
    const b = box(sx, sy, 40, frameM);
    b.position.set(M(px), M(py), 0);
    g.add(b);
  }
  // 가운데 세로 손잡이 (한쪽)
  const hd = box(20, 300, 25, frameM);
  hd.position.set(M(w - f - 30), M(1000), M(30));
  hd.userData.doorHandle = true;
  g.add(hd);
  return g;
}

export function buildDoor(o: DesignOpening, rooms: DesignRoom[], o2: { color: string; selected: boolean; top: number }): DoorParts {
  const [ux, uy] = openingDir(o, rooms);
  const w = o.w;
  const top = o2.top;
  const kind = o.kind;
  const color = kind === 'entry' ? '#4a4f57' : o2.color;
  const body = new THREE.MeshStandardMaterial({ color, roughness: kind === 'entry' ? 0.35 : 0.45, metalness: kind === 'entry' ? 0.3 : 0 });
  if (o2.selected) {
    body.emissive = new THREE.Color('#3b82f6');
    body.emissiveIntensity = 0.25;
  }
  const trim = new THREE.MeshStandardMaterial({ color: new THREE.Color(kind === 'entry' ? '#f2eee7' : color).multiplyScalar(0.94), roughness: 0.4 });
  const metal = new THREE.MeshStandardMaterial({ color: '#c9cacc', metalness: 0.85, roughness: 0.28 });
  const mats: Mats = { body, trim, metal };
  const tag = (x: THREE.Object3D) => {
    x.traverse((c) => {
      c.userData.pick = o.id;
      c.userData.door = o.id;
    });
    return x;
  };

  // 문틀 + 문선: 문 가운데를 원점, 로컬 X = 벽 방향, Z = 벽 두께 방향 (폴딩 · 미닫이는 문틀 색을 흰색으로)
  const frameM = kind === 'entry' ? trim : body;
  const frame = new THREE.Group();
  frame.position.set(M(o.x), 0, M(o.y));
  frame.rotation.y = Math.atan2(-uy, ux);
  for (const sx of [-1, 1]) {
    const j = box(JAMB, top, DEPTH, frameM);
    j.position.set(M(sx * (w / 2 - JAMB / 2)), M(top / 2), 0);
    frame.add(j);
    for (const sz of [-1, 1]) {
      const c = box(CASE_W, top + CASE_W - 15, CASE_T, trim);
      c.position.set(M(sx * (w / 2 + CASE_W / 2 - 15)), M((top + CASE_W - 15) / 2), M(sz * (DEPTH / 2 + CASE_T / 2)));
      frame.add(c);
    }
  }
  const head = box(w, JAMB, DEPTH, frameM);
  head.position.set(0, M(top - JAMB / 2), 0);
  frame.add(head);
  for (const sz of [-1, 1]) {
    const c = box(w + 2 * (CASE_W - 15), CASE_W, CASE_T, trim);
    c.position.set(0, M(top - 15 + CASE_W / 2), M(sz * (DEPTH / 2 + CASE_T / 2)));
    frame.add(c);
  }
  // 현관문 바닥 턱 (돌)
  if (kind === 'entry') {
    const sill = box(w - 2 * JAMB, 20, DEPTH + 40, new THREE.MeshStandardMaterial({ color: '#8d8a85', roughness: 0.7 }));
    sill.position.set(0, M(10), 0);
    frame.add(sill);
  }
  tag(frame);

  const a: [number, number] = [o.x - (ux * w) / 2, o.y - (uy * w) / 2];
  const b: [number, number] = [o.x + (ux * w) / 2, o.y + (uy * w) / 2];
  const sg = o.swing ? -1 : 1;
  // 여는 쪽 (벽에 직각, 평면도 그림과 같은 규칙)
  const tx = -uy * sg;
  const ty = ux * sg;
  const leafH = top - JAMB - 3 - FLOOR_GAP;
  const inner = w - 2 * JAMB - 6;

  /** 경첩 끝 H 에서 E 쪽으로 폭 lw 문짝 하나 (여닫이) */
  const swingLeaf = (H: [number, number], E: [number, number], lw: number, handle: 'lever' | 'pull') => {
    const L = Math.hypot(E[0] - H[0], E[1] - H[1]) || 1;
    const dx = (E[0] - H[0]) / L;
    const dy = (E[1] - H[1]) / L;
    const yaw0 = Math.atan2(-dy, dx);
    const yaw1 = yaw0 + wrap(Math.atan2(-ty, tx) - yaw0);
    const pivot = new THREE.Group();
    pivot.position.set(M(H[0] + dx * (JAMB + 3)), 0, M(H[1] + dy * (JAMB + 3)));
    pivot.rotation.y = yaw0;
    pivot.userData.doorYaw0 = yaw0;
    const leaf = leafMesh(lw, leafH, kind === 'entry' ? 60 : LEAF_T, mats, kind === 'entry' ? 'flush' : 'panel', handle);
    // 경첩 3개
    for (const y of [200, leafH / 2, leafH - 200]) {
      const h = new THREE.Mesh(new THREE.CylinderGeometry(M(8), M(8), M(90), 12), metal);
      h.position.set(M(-2), M(FLOOR_GAP + y), 0);
      leaf.add(h);
    }
    pivot.add(tag(leaf));
    return { pivot, set: (e: number) => (pivot.rotation.y = yaw0 + (yaw1 - yaw0) * e) };
  };

  if (kind === 'double') {
    // 양쪽 여닫이: 양 끝에 경첩, 가운데서 만난다
    const mid: [number, number] = [o.x, o.y];
    const l = swingLeaf(a, mid, inner / 2 - 2, 'lever');
    const r = swingLeaf(b, mid, inner / 2 - 2, 'lever');
    return { objs: [frame, l.pivot, r.pivot], set: (e) => (l.set(e), r.set(e)) };
  }

  if (kind === 'sliding') {
    // 미닫이: 벽 면(여는 쪽)에 붙어 벽을 따라 미끄러진다. 문짝은 구멍보다 양쪽 30 씩 크다
    const lw = w - 2 * JAMB + 60;
    const dir = o.hinge ? -1 : 1;
    const off = DEPTH / 2 + CASE_T + LEAF_T / 2 + 6;
    const start: [number, number] = [a[0] + ux * (JAMB - 30) + tx * off, a[1] + uy * (JAMB - 30) + ty * off];
    const leaf = leafMesh(lw, leafH, LEAF_T, mats, 'flush', 'recess');
    // 손 홈이 여는 쪽 반대 끝(잡아 당기는 쪽)에 오게
    if (dir > 0) {
      leaf.scale.x = -1;
      leaf.position.x = M(lw);
    }
    const g = new THREE.Group();
    g.rotation.y = Math.atan2(-uy, ux);
    g.add(tag(leaf));
    // 위 레일
    const rail = box(lw * 2, 30, 30, metal);
    rail.position.set(M(dir > 0 ? lw : 0), M(top + 20), 0);
    const railG = new THREE.Group();
    railG.position.set(M(start[0]), 0, M(start[1]));
    railG.rotation.y = g.rotation.y;
    railG.add(rail);
    const place = (e: number) => {
      const s = dir * e * (lw - 120);
      g.position.set(M(start[0] + ux * s), 0, M(start[1] + uy * s));
    };
    place(0);
    return { objs: [frame, tag(railG), g], set: place };
  }

  if (kind === 'folding') {
    // 폴딩: 짝수 장 유리 문짝이 지그재그로 접혀 경첩 끝(H)으로 모인다
    const [H, E] = o.hinge ? [b, a] : [a, b];
    const n = Math.max(2, Math.round(inner / 600 / 2) * 2);
    const pw = inner / n;
    const dx = (E[0] - H[0]) / w;
    const dy = (E[1] - H[1]) / w;
    const frameAl = new THREE.MeshStandardMaterial({ color: o2.selected ? '#3b82f6' : '#5b5f66', metalness: 0.6, roughness: 0.35 });
    const glass = new THREE.MeshPhysicalMaterial({ color: '#cfe6f2', transparent: true, opacity: 0.28, roughness: 0.05, metalness: 0 });
    // 접는 틀: 로컬 X = H → E, 로컬 Z = 여는 쪽 (방향이 뒤집히면 Z 를 거울로)
    const box0 = new THREE.Group();
    box0.position.set(M(H[0] + dx * (JAMB + 3)), 0, M(H[1] + dy * (JAMB + 3)));
    box0.rotation.y = Math.atan2(-dy, dx);
    // 회전만으로 로컬 Z 는 (-dy, dx). 여는 쪽이 반대면 거울
    if (-dy * tx + dx * ty < 0) box0.scale.z = -1;
    const panels = Array.from({ length: n }, () => {
      const p = glassPanel(pw - 4, leafH, frameAl, glass);
      box0.add(p);
      return p;
    });
    const place = (e: number) => {
      const th = e * THREE.MathUtils.degToRad(84);
      panels.forEach((p, i) => {
        const x = i * pw * Math.cos(th);
        if (i % 2 === 0) {
          p.position.set(M(x), 0, 0);
          p.rotation.y = -th;
        } else {
          p.position.set(M(x), 0, M(pw * Math.sin(th)));
          p.rotation.y = th;
        }
      });
    };
    place(0);
    return { objs: [frame, tag(box0)], set: place };
  }

  // 문 · 현관문: 여닫이 한 짝
  const [H, E] = o.hinge ? [b, a] : [a, b];
  const one = swingLeaf(H, E, inner, kind === 'entry' ? 'pull' : 'lever');
  return { objs: [frame, one.pivot], set: one.set };
}
