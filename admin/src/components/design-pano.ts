'use client';

import * as THREE from 'three';
import { EquirectCamera } from 'three-gpu-pathtracer';
import { cleanDesign, inPoly, itemFoot, labelPoint, type DesignData, type DesignRoom } from '@the-besir/shared';
import { Finisher, makeStage, newTracer } from './design-hq';

/**
 * 방마다 360° 실사(로드뷰 한 지점)를 미리 구워 두고, 그 자리에 서면 계산 없이 바로 보여 준다.
 * 구운 그림은 서버에 저장(캡처 표 kind 'pano')되고, 방 · 그 방 가구 · 마감 · 문창이 바뀌면 그 방만 다시 굽는다.
 */

/** 눈높이 m (걷기 보기와 같다) */
export const PANO_EYE = 1.55;
/** 360° 그림 가로 픽셀 (세로는 반). 화면 72° 에 500px 남짓 */
export const PANO_W = 2048;

const M = (mm: number) => mm / 1000;

/** 방 하나의 360° 자리 (mm): 방 가운데에서 가까운 곳 중 가구(둘레 40cm)에 안 걸리는 곳 */
export function panoSpot(data0: DesignData, r0: DesignRoom): { x: number; y: number } {
  // 저장 전후(소수점 반올림)로 자리가 달라지지 않게 서버 모양으로
  const data = canon(data0);
  const r = data.rooms.find((x) => x.id === r0.id) ?? r0;
  const [cx, cy] = labelPoint(r.pts);
  const clear = (x: number, y: number) =>
    inPoly([x, y], r.pts) &&
    // 벽에서 40cm 는 떨어지게
    [
      [400, 0],
      [-400, 0],
      [0, 400],
      [0, -400],
    ].every(([dx, dy]) => inPoly([x + dx, y + dy], r.pts)) &&
    !data.items.some((it) => {
      const { fw, fd } = itemFoot(it);
      return x > it.x - 400 && x < it.x + fw + 400 && y > it.y - 400 && y < it.y + fd + 400;
    });
  const cands: [number, number][] = [[cx, cy]];
  for (const k of [0.2, 0.35, 0.5, 0.65]) for (const p of r.pts) cands.push([cx + (p[0] - cx) * k, cy + (p[1] - cy) * k]);
  const hit = cands.find(([x, y]) => clear(x, y));
  const [x, y] = hit ?? [cx, cy];
  return { x: Math.round(x), y: Math.round(y) };
}

/** 문자열 지문 (FNV-1a 32비트 둘) */
function fnv(s: string) {
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x5bd1e995) >>> 0;
  }
  return a.toString(36) + b.toString(36);
}

/**
 * 방 하나의 지문: 모든 방 모양(벽은 옆 방에도 보인다) · 문창 · 이 방 마감 · 이 방 안(가운데 기준) 가구.
 * 다른 방 가구를 옮겨도 이 방 그림은 그대로 쓴다.
 */
export function panoHash(data: DesignData, r: DesignRoom) {
  // 서버에 저장하면 돌아오는 모양(cleanDesign)으로 맞춰서 지문을 낸다: 저장 전후로 칸 순서 · 빠진 기본값만 다른데 다시 굽지 않게
  const c = canon(data);
  const room = c.rooms.find((x) => x.id === r.id) ?? cleanDesign({ rooms: [r] }).rooms[0]!;
  const inRoom = c.items.filter((it) => {
    const { fw, fd } = itemFoot(it);
    return inPoly([it.x + fw / 2, it.y + fd / 2], room.pts);
  });
  return 'v3' + fnv(JSON.stringify([c.rooms.map((x) => [x.pts, x.h]), c.openings, room, inRoom]));
}
/** 같은 시안이면 한 번만 정리 (방마다 부르니까) */
const canonCache = new WeakMap<DesignData, DesignData>();
function canon(d: DesignData) {
  let c = canonCache.get(d);
  if (!c) canonCache.set(d, (c = cleanDesign(d)));
  return c;
}

export interface BakeOptions {
  samples?: number;
  maxMs?: number;
  signal?: AbortSignal;
  onProgress?: (done: number) => void;
}

/**
 * 360° 실사 한 장 굽기. 화면 렌더러와 따로(보이지 않는 캔버스) 굽고, 장면은 복사본을 쓴다 (화면은 그대로 쓸 수 있다).
 * 2048×1024 · 24번 · 빛 튕김 2번 · 한 프레임에 2x2 조각 하나씩, 마지막에 경계를 살려 넓게 펴기 (맥미니에서 방 하나 13초 남짓).
 */
export async function bakePano(scene: THREE.Scene, data: DesignData, spot: { x: number; y: number }, base: THREE.WebGLRenderer, o: BakeOptions = {}): Promise<Blob> {
  const target = o.samples ?? 24;
  const maxMs = o.maxMs ?? 40_000;
  const renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(PANO_W, PANO_W / 2, false);
  renderer.outputColorSpace = base.outputColorSpace;
  renderer.toneMapping = base.toneMapping;
  renderer.toneMappingExposure = base.toneMappingExposure;

  // 장면 복사본 (형태 · 재질은 같이 쓴다). 화면 쪽 실사 무대 조명은 빼고 우리 것을 단다
  const sc = scene.clone();
  sc.traverse((x) => {
    if (x.userData.stageExtra) x.visible = false;
    // 문은 닫힌 모습으로 굽는다 (지문이 닫힌 문 기준)
    if (typeof x.userData.doorYaw0 === 'number') x.rotation.y = x.userData.doorYaw0;
  });
  const cam = new EquirectCamera();
  cam.position.set(M(spot.x), PANO_EYE, M(spot.y));
  cam.updateMatrixWorld();
  const stage = makeStage({ renderer, scene: sc, camera: cam }, data, true, true);
  stage.relight();
  stage.on();

  const pt = newTracer(renderer, 2);
  // 방 안은 빛 튕김 2번이면 충분히 밝다 (3번보다 20% 빠름)
  pt.bounces = 2;
  pt.renderToCanvas = false;
  const fin = new Finisher(renderer, pt);
  // 계산은 24번만 하고, 평소 3D 경계를 따라 넓게 펴서 자글자글함을 지운다
  fin.wide = true;
  const cubeRt = new THREE.WebGLCubeRenderTarget(1024, { type: THREE.HalfFloatType });
  try {
    pt.setScene(sc, cam);
    // 크기를 정하려고 한 번 돌린 뒤 처음부터
    pt.renderSample();
    pt.reset();
    // 경계 안내: 같은 자리에서 평소 3D 를 사방으로 찍어 펼친다
    const cc = new THREE.CubeCamera(0.05, 200, cubeRt);
    cc.position.copy(cam.position);
    cc.update(renderer, sc);
    fin.setGuideCube(cubeRt.texture);
    const t0 = performance.now();
    await new Promise<void>((ok, no) => {
      const step = () => {
        if (o.signal?.aborted) return no(new DOMException('취소했어요.', 'AbortError'));
        pt.renderSample();
        const done = Math.min(1, Math.max(pt.samples / target, (performance.now() - t0) / maxMs));
        o.onProgress?.(done);
        if (done >= 1) return ok();
        requestAnimationFrame(step);
      };
      step();
    });
    return await fin.blob();
  } finally {
    fin.dispose();
    pt.dispose();
    cubeRt.dispose();
    stage.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  }
}
