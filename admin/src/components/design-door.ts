'use client';

import * as THREE from 'three';
import type { DesignOpening, DesignRoom } from '@the-besir/shared';
import { openingDir } from './design-plan';

/**
 * 3D 문: 문틀 · 양쪽 문선 · 패널 문짝(몰딩) · 레버 손잡이(양쪽) · 경첩 3개.
 * 문짝은 경첩 축(pivot)에 달려 있어 열고 닫을 수 있다. 여는 쪽 · 경첩 끝은 평면도와 같다 (swing · hinge).
 * 평면 (x, y) → 3D (X, Z), mm → m.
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
  /** 문틀 · 문선 (움직이지 않음) */
  frame: THREE.Group;
  /** 경첩 축. rotation.y 를 yaw0(닫힘) ↔ yaw1(열림) 사이로 돌린다 */
  pivot: THREE.Group;
  yaw0: number;
  yaw1: number;
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export function buildDoor(o: DesignOpening, rooms: DesignRoom[], o2: { color: string; selected: boolean; top: number }): DoorParts {
  const [ux, uy] = openingDir(o, rooms);
  const w = o.w;
  const top = o2.top;
  const body = new THREE.MeshStandardMaterial({ color: o2.color, roughness: 0.45 });
  if (o2.selected) {
    body.emissive = new THREE.Color('#3b82f6');
    body.emissiveIntensity = 0.25;
  }
  const trim = new THREE.MeshStandardMaterial({ color: new THREE.Color(o2.color).multiplyScalar(0.94), roughness: 0.4 });
  const metal = new THREE.MeshStandardMaterial({ color: '#c9cacc', metalness: 0.85, roughness: 0.28 });
  const box = (sx: number, sy: number, sz: number, m: THREE.Material) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(M(sx), M(sy), M(sz)), m);
    b.castShadow = true;
    b.receiveShadow = true;
    return b;
  };
  const tag = (x: THREE.Object3D) => {
    x.traverse((c) => {
      c.userData.pick = o.id;
      c.userData.door = o.id;
    });
    return x;
  };

  // 문틀 + 문선: 문 가운데를 원점, 로컬 X = 벽 방향, Z = 벽 두께 방향
  const frame = new THREE.Group();
  frame.position.set(M(o.x), 0, M(o.y));
  frame.rotation.y = Math.atan2(-uy, ux);
  for (const sx of [-1, 1]) {
    const j = box(JAMB, top, DEPTH, body);
    j.position.set(M(sx * (w / 2 - JAMB / 2)), M(top / 2), 0);
    frame.add(j);
    for (const sz of [-1, 1]) {
      const c = box(CASE_W, top + CASE_W - 15, CASE_T, trim);
      c.position.set(M(sx * (w / 2 + CASE_W / 2 - 15)), M((top + CASE_W - 15) / 2), M(sz * (DEPTH / 2 + CASE_T / 2)));
      frame.add(c);
    }
  }
  const head = box(w, JAMB, DEPTH, body);
  head.position.set(0, M(top - JAMB / 2), 0);
  frame.add(head);
  for (const sz of [-1, 1]) {
    const c = box(w + 2 * (CASE_W - 15), CASE_W, CASE_T, trim);
    c.position.set(0, M(top - 15 + CASE_W / 2), M(sz * (DEPTH / 2 + CASE_T / 2)));
    frame.add(c);
  }
  tag(frame);

  // 경첩 끝(H) · 반대 끝(E) · 열린 문짝 끝(T): 평면도 그림과 같은 규칙
  const a: [number, number] = [o.x - (ux * w) / 2, o.y - (uy * w) / 2];
  const b: [number, number] = [o.x + (ux * w) / 2, o.y + (uy * w) / 2];
  const [H, E] = o.hinge ? [b, a] : [a, b];
  const sg = o.swing ? -1 : 1;
  const dx = (E[0] - H[0]) / w;
  const dy = (E[1] - H[1]) / w;
  const tx = -uy * sg;
  const ty = ux * sg;
  const yaw0 = Math.atan2(-dy, dx);
  const yaw1 = yaw0 + wrap(Math.atan2(-ty, tx) - yaw0);

  const leafW = w - 2 * JAMB - 6;
  const leafH = top - JAMB - 3 - FLOOR_GAP;
  const pivot = new THREE.Group();
  pivot.position.set(M(H[0] + dx * (JAMB + 3)), 0, M(H[1] + dy * (JAMB + 3)));
  pivot.rotation.y = yaw0;
  pivot.userData.doorYaw0 = yaw0;
  const leaf = new THREE.Group();
  const slab = box(leafW, leafH, LEAF_T, body);
  slab.position.set(M(leafW / 2), M(FLOOR_GAP + leafH / 2), 0);
  leaf.add(slab);
  // 패널 몰딩: 위 · 아래 두 칸 (양면)
  const inset = 110;
  const mw = 14;
  const split = FLOOR_GAP + leafH * 0.42;
  const panels: [number, number][] = [
    [FLOOR_GAP + inset, split - inset / 2],
    [split + inset / 2, FLOOR_GAP + leafH - inset],
  ];
  for (const sz of [-1, 1]) {
    const z = M(sz * (LEAF_T / 2 + 2));
    for (const [y0, y1] of panels) {
      const pw = leafW - 2 * inset;
      const ph = y1 - y0;
      if (pw < 100 || ph < 100) continue;
      for (const [sx, sy, px, py] of [
        [pw, mw, inset + pw / 2, y0],
        [pw, mw, inset + pw / 2, y1],
        [mw, ph, inset, (y0 + y1) / 2],
        [mw, ph, inset + pw, (y0 + y1) / 2],
      ] as const) {
        const m = box(sx, sy, 4, trim);
        m.position.set(M(px), M(py), z);
        leaf.add(m);
      }
    }
  }
  // 레버 손잡이 (양쪽): 동그란 받침 · 목 · 경첩 쪽으로 누운 레버
  const hy = M(1000);
  const hx = M(leafW - 65);
  for (const sz of [-1, 1]) {
    const rose = new THREE.Mesh(new THREE.CylinderGeometry(M(27), M(27), M(10), 28), metal);
    rose.rotation.x = Math.PI / 2;
    rose.position.set(hx, hy, M(sz * (LEAF_T / 2 + 5)));
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(M(9), M(9), M(42), 16), metal);
    neck.rotation.x = Math.PI / 2;
    neck.position.set(hx, hy, M(sz * (LEAF_T / 2 + 10 + 21)));
    const lever = new THREE.Mesh(new THREE.CapsuleGeometry(M(10), M(120), 4, 12), metal);
    lever.rotation.z = Math.PI / 2;
    lever.position.set(hx - M(55), hy, M(sz * (LEAF_T / 2 + 10 + 38)));
    for (const x of [rose, neck, lever]) {
      x.castShadow = true;
      x.userData.doorHandle = true;
      leaf.add(x);
    }
  }
  // 걸쇠 판 (문짝 옆면)
  const latch = box(4, 70, 22, metal);
  latch.position.set(M(leafW + 2), hy, 0);
  leaf.add(latch);
  // 경첩 3개
  for (const y of [200, leafH / 2, leafH - 200]) {
    const h = new THREE.Mesh(new THREE.CylinderGeometry(M(8), M(8), M(90), 12), metal);
    h.position.set(M(-2), M(FLOOR_GAP + y), 0);
    leaf.add(h);
  }
  tag(leaf);
  pivot.add(leaf);
  return { frame, pivot, yaw0, yaw1 };
}
