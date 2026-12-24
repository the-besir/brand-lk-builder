'use client';

import * as THREE from 'three';
import { EquirectCamera } from 'three-gpu-pathtracer';
import type { DesignData } from '@the-besir/shared';
import { Finisher, makeStage, newTracer } from './design-hq';
import { auxImages, grade, oidnDenoise, oidnReady } from './design-oidn';

/**
 * 방마다 360° 실사(로드뷰 한 지점)를 미리 구워 두고, 그 자리에 서면 계산 없이 바로 보여 준다.
 * 구운 그림은 서버에 저장(캡처 표 kind 'pano')되고, 방 · 그 방 가구 · 마감 · 문창이 바뀌면 그 방만 다시 굽는다.
 */

/** 눈높이 m (걷기 보기와 같다) */
export const PANO_EYE = 1.55;
/** 360° 그림 가로 픽셀 (세로는 반). 화면 72° 에 500px 남짓 */
export const PANO_W = 2048;

const M = (mm: number) => mm / 1000;

// 자리 · 지문 계산은 서버 · 맥미니 굽기 페이지와 같이 쓰려고 shared 로 옮겼다
export { panoHash, panoSpot, panoSpotList, panoSpots } from '@the-besir/shared';

export interface BakeOptions {
  samples?: number;
  maxMs?: number;
  signal?: AbortSignal;
  onProgress?: (done: number) => void;
  /** 참이면 이번 프레임은 계산을 쉰다 (사람이 마우스 · 키보드를 쓰는 중이면 화면이 안 버벅이게) */
  paused?: () => boolean;
  /** 화면 새로 고침(requestAnimationFrame) 대신 타이머로 돌린다 (맥미니 굽기 페이지: 창이 가려져도 멈추지 않게) */
  timer?: boolean;
}

/**
 * 360° 실사 한 장 굽기. 화면 렌더러와 따로(보이지 않는 캔버스) 굽고, 장면은 복사본을 쓴다 (화면은 그대로 쓸 수 있다).
 * 2048×1024 · 24번 · 빛 튕김 2번 · 3x3 조각 하나씩(그래픽카드가 앞 조각을 끝내야 다음), 마지막에 경계를 살려 넓게 펴기(띠 8개로 나눠).
 * paused() 가 참(마우스 · 키보드 쓰는 중)이면 쉰다 → 화면은 늘 부드럽고(가장 긴 멈춤 50ms 안쪽), 가만히 있으면 방 하나 13~16초.
 */
export async function bakePano(scene: THREE.Scene, data: DesignData, spot: { x: number; y: number }, base: THREE.WebGLRenderer, o: BakeOptions = {}): Promise<Blob> {
  // 장면 준비(복사 · 빛 계산 구조 만들기)가 한 번에 무거우니 손을 놓고 있을 때 시작한다
  while (o.paused?.()) {
    if (o.signal?.aborted) throw new DOMException('취소했어요.', 'AbortError');
    await new Promise((ok) => setTimeout(ok, 200));
  }
  const next = (f: () => void) => (o.timer ? setTimeout(f, 0) : requestAnimationFrame(f));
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

  // 사람이 보는 화면이면 3x3 조각(부드럽게), 맥미니 굽기 페이지면 2x2(더 빨리)
  const pt = newTracer(renderer, o.timer ? 2 : 3);
  // 방 안은 빛 튕김 2번이면 충분히 밝다 (3번보다 20% 빠름)
  pt.bounces = 2;
  pt.renderToCanvas = false;
  const fin = new Finisher(renderer, pt);
  // AI 노이즈 지우기(WebGPU)가 되면 그쪽에 맡기고, 안 되면 평소 3D 경계를 따라 넓게 펴서 지운다
  const unet = await oidnReady();
  // AI 노이즈 지우기가 있으면 적게 계산해도 깨끗하다
  // (거실 기준 24번 22초 → 12번 12초, 화질은 거의 같음. 8번부터는 어두운 벽에 얼룩)
  const target = o.samples ?? (unet ? 12 : 24);
  const maxMs = o.maxMs ?? (unet ? 20_000 : 40_000);
  fin.raw = !!unet;
  fin.wide = !unet;
  // AI 쪽은 끝에 방마다 밝기를 맞추니, 하얗게 날아가지 않게 조금 어둡게 굽는다
  if (unet) renderer.toneMappingExposure = 0.6;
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
    // 그래픽카드가 앞 조각을 다 끝냈는지 (울타리). 끝나기 전에 또 맡기면 일이 밀려 쌓여서,
    // 손을 대는 순간 밀린 일이 끝날 때까지 화면이 1초 넘게 멈춘다. 그래서 한 번에 한 조각만 맡긴다
    const gl = renderer.getContext() as WebGL2RenderingContext;
    let fence: WebGLSync | null = null;
    const mark = () => {
      if (fence) gl.deleteSync(fence);
      fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
    };
    const gpuBusy = () => {
      if (!fence) return false;
      if (gl.getSyncParameter(fence, gl.SYNC_STATUS) !== gl.SIGNALED) return true;
      gl.deleteSync(fence);
      fence = null;
      return false;
    };
    // 최대 시간은 실제로 계산한 시간만 센다 (쉰 시간은 빼고)
    let spent = 0;
    let prev = 0;
    await new Promise<void>((ok, no) => {
      const step = () => {
        if (o.signal?.aborted) return no(new DOMException('취소했어요.', 'AbortError'));
        const now = performance.now();
        if (o.paused?.()) {
          prev = 0;
          return void next(step);
        }
        // 앞 프레임도 계산했으면 그 사이 시간을 센다 (GPU 는 따로 돌아서 부른 시간만 재면 적게 나온다)
        if (prev) spent += Math.min(500, now - prev);
        prev = now;
        if (gpuBusy()) return void next(step);
        pt.renderSample();
        mark();
        const done = Math.min(1, Math.max(pt.samples / target, spent / maxMs));
        o.onProgress?.(done);
        if (done >= 1) return ok();
        next(step);
      };
      step();
    });
    const idle = async () => {
      mark();
      do {
        if (o.signal?.aborted) throw new DOMException('취소했어요.', 'AbortError');
        await new Promise<void>((ok) => next(ok));
      } while (o.paused?.() || gpuBusy());
    };
    if (unet) {
      try {
        // 튀는 점만 누른 그림 + 같은 자리의 재질 색 · 면 방향 → AI 가 얼룩을 지운다
        await idle();
        fin.draw();
        const W = PANO_W;
        const H = PANO_W / 2;
        const c2 = document.createElement('canvas');
        c2.width = W;
        c2.height = H;
        const g = c2.getContext('2d', { willReadFrequently: true })!;
        g.drawImage(renderer.domElement, 0, 0, W, H);
        const color = g.getImageData(0, 0, W, H);
        await idle();
        const { albedo, normal } = auxImages(renderer, sc, cam.position, W, H);
        await idle();
        const out = await oidnDenoise(unet, color, albedo, normal, o.signal);
        g.putImageData(grade(out), 0, 0);
        return await new Promise<Blob>((ok, no) => c2.toBlob((b) => (b ? ok(b) : no(new Error('그림을 저장하지 못했어요.'))), 'image/jpeg', 0.92));
      } catch (e) {
        if ((e as Error).name === 'AbortError') throw e;
        console.warn('AI 노이즈 지우기 실패 → 예전 방식으로 펴요', e);
        fin.raw = false;
        fin.wide = true;
      }
    }
    // 마무리(넓게 펴기)도 띠로 나눠 한 프레임에 하나씩, 손을 놓고 있을 때만
    return await fin.blob(idle);
  } finally {
    fin.dispose();
    pt.dispose();
    cubeRt.dispose();
    stage.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  }
}
