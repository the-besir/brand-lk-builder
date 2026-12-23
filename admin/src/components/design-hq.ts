'use client';

import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { DenoiseMaterial, GradientEquirectTexture, WebGLPathTracer } from 'three-gpu-pathtracer';
import { inPoly, type DesignData } from '@the-besir/shared';

/**
 * 고화질 렌더: 지금 3D 장면을 그대로 빛 계산(경로 추적, three-gpu-pathtracer)으로 한 장 그린다.
 * 빛이 벽 · 천장에 튕겨 퍼지고 구석이 부드럽게 어두워져 사진처럼 보인다. 브라우저 GPU 로 1분 안쪽 (중간에 '여기까지 저장' 가능).
 * 그리는 동안만: 천장 매입등(천장이 있을 때, 방마다 1.2~1.5m 간격) · 하늘빛(창으로 들어오는 빛) · 큰 해상도. 끝나면 원래대로.
 */
export interface HqOptions {
  /** 목표 샘플 수 (많을수록 깨끗하고 오래 걸린다) */
  samples?: number;
  /** 이 시간이 지나면 거기까지로 끝낸다 ms */
  maxMs?: number;
  /** 가로 픽셀 */
  width?: number;
  onProgress?: (done: number, samples: number) => void;
  /** true 를 돌려주면 지금까지 계산한 것으로 끝내고 저장한다 ('여기까지 저장') */
  enough?: () => boolean;
  signal?: AbortSignal;
}

const M = (mm: number) => mm / 1000;

/** 방마다 천장 매입등 자리 (방 다각형 안, 벽에서 60cm 띄워 고르게) */
export function downlightSpots(data: DesignData) {
  const out: { x: number; y: number; z: number }[] = [];
  for (const r of data.rooms) {
    const area = (r.w * r.d) / 1e6;
    const step = area > 12 ? 1500 : 1200;
    const nx = Math.max(1, Math.round((r.w - 1200) / step) + 1);
    const ny = Math.max(1, Math.round((r.d - 1200) / step) + 1);
    const pts: [number, number][] = [];
    for (let i = 0; i < nx; i++)
      for (let j = 0; j < ny; j++) {
        const x = nx === 1 ? r.x + r.w / 2 : r.x + 600 + ((r.w - 1200) * i) / (nx - 1);
        const y = ny === 1 ? r.y + r.d / 2 : r.y + 600 + ((r.d - 1200) * j) / (ny - 1);
        if (inPoly([x, y], r.pts)) pts.push([x, y]);
      }
    // 다각형이 좁아 하나도 안 들어가면 가운데 하나
    if (!pts.length) pts.push([r.x + r.w / 2, r.y + r.d / 2]);
    for (const [x, y] of pts.slice(0, 9)) out.push({ x: M(x), y: M(r.h) - 0.01, z: M(y) });
  }
  return out.slice(0, 120);
}

/** 방마다 가운데에 가까운 등부터 돌아가며 골라 n 개 */
function evenly(all: { x: number; y: number; z: number }[], data: DesignData, n: number) {
  const per = data.rooms.map((r) => {
    const cx = M(r.x + r.w / 2);
    const cz = M(r.y + r.d / 2);
    return all
      .filter((p) => inPoly([p.x * 1000, p.z * 1000], r.pts))
      .sort((a, b) => Math.hypot(a.x - cx, a.z - cz) - Math.hypot(b.x - cx, b.z - cz));
  });
  const out: typeof all = [];
  for (let i = 0; out.length < n && per.some((l) => l.length > i); i++) for (const l of per) if (l[i] && out.length < n) out.push(l[i]);
  return out;
}

/** 주변 8칸 중 가장 밝은 값의 1.3배를 넘는 점은 그만큼으로 누른다 (빛 계산이 덜 된 반짝이 점 지우기) */
function fireflyMaterial(map: THREE.Texture) {
  return new THREE.ShaderMaterial({
    uniforms: { map: { value: map }, px: { value: new THREE.Vector2(1 / map.image.width, 1 / map.image.height) } },
    blending: THREE.NoBlending,
    depthTest: false,
    depthWrite: false,
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `
      uniform sampler2D map; uniform vec2 px; varying vec2 vUv;
      float lum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
      void main() {
        vec4 c = texture2D(map, vUv);
        float m = 0.0;
        for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) {
          if (x == 0 && y == 0) continue;
          m = max(m, lum(texture2D(map, vUv + vec2(float(x), float(y)) * px).rgb));
        }
        float l = lum(c.rgb);
        float lim = m * 1.3 + 1e-4;
        if (l > lim) c.rgb *= lim / l;
        gl_FragColor = c;
      }`,
  });
}

export async function renderHq(
  s: { renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera },
  data: DesignData,
  ceilings: boolean,
  o: HqOptions = {},
): Promise<Blob> {
  const { renderer, scene, camera } = s;
  const target = o.samples ?? 200;
  const maxMs = o.maxMs ?? 60_000;

  // 그리는 동안 바꿀 것들 (끝나면 되돌린다)
  const prev = {
    env: scene.environment,
    envI: scene.environmentIntensity,
    bg: scene.background,
    ratio: renderer.getPixelRatio(),
    size: renderer.getSize(new THREE.Vector2()),
    exposure: renderer.toneMappingExposure,
  };
  const hidden: THREE.Object3D[] = [];
  scene.traverse((x) => {
    // 손잡이 · 치수 글자 · 반구광(경로 추적이 못 쓰는 빛)은 숨긴다
    if (x.visible && (x.userData.handle || x instanceof THREE.Sprite || x instanceof THREE.HemisphereLight)) {
      x.visible = false;
      hidden.push(x);
    }
  });

  const extra = new THREE.Group();
  if (ceilings) {
    // 등이 많으면 빛마다 계산이 나뉘어 자글자글해지고 느려진다 → 카메라에서 가까운 8개만 켠다 (먼 방은 어차피 거의 안 보인다)
    // 카메라 앞쪽(보이는 쪽)을 먼저, 뒤쪽은 멀리 있는 셈 친다
    const cp = camera.position;
    const look = camera.getWorldDirection(new THREE.Vector3());
    const score = (p: { x: number; z: number }) => {
      const dx = p.x - cp.x;
      const dz = p.z - cp.z;
      const ahead = dx * look.x + dz * look.z > -0.5;
      return Math.hypot(dx, dz) + (ahead ? 0 : 8);
    };
    // 천장보다 위에서 내려다보면(인형의 집 보기) 방마다 고르게 1~2개, 방 안이면 앞쪽 가까운 12개
    const ceilingY = Math.max(0, ...data.rooms.map((r) => M(r.h)));
    const above = cp.y > ceilingY;
    const all = downlightSpots(data);
    const spots = above ? evenly(all, data, 10) : all.sort((a, b) => score(a) - score(b)).slice(0, 8);
    for (const p of spots) {
      const l = new THREE.SpotLight('#fff2e0', 16, 0, Math.PI / 2.6, 1, 2);
      l.position.set(p.x, p.y - 0.02, p.z);
      l.target.position.set(p.x, 0, p.z);
      extra.add(l, l.target);
      // 등 원판은 3D 화면이 천장에 이미 그려 둔다 (아래를 보는 원판이라 위에서는 안 보인다)
    }
  }
  scene.add(extra);

  // 하늘빛: 위는 밝은 하늘, 아래는 따뜻한 땅. 창 · 열린 벽으로 들어온다
  const sky = new GradientEquirectTexture(128);
  sky.topColor.set('#dde8f4');
  sky.bottomColor.set('#b9ad9c');
  sky.exponent = 1.5;
  sky.update();
  scene.environment = sky;
  scene.environmentIntensity = ceilings ? 0.35 : 0.8;
  scene.background = new THREE.Color('#eef0f2');

  // 큰 해상도로 (화면 비율 그대로). 화면에는 줄여서 보인다
  const W = o.width ?? 1280;
  const H = Math.round(W / camera.aspect);
  renderer.setPixelRatio(1);
  renderer.setSize(W, H, false);
  renderer.toneMappingExposure = 0.78;

  const pt = new WebGLPathTracer(renderer);
  // 한 프레임에 화면 1/25 씩만 계산 → GPU 를 한 번에 오래 붙잡지 않아 브라우저가 덜 버벅인다
  pt.tiles.set(5, 5);
  // 실내 빛 튕김은 3번이면 거의 다 담긴다 (6번보다 샘플 하나가 훨씬 빠르다)
  pt.bounces = 3;
  pt.filterGlossyFactor = 0.5;
  pt.renderDelay = 0;
  pt.fadeDuration = 0;
  pt.minSamples = 1;
  pt.dynamicLowRes = false;
  pt.rasterizeScene = false;

  const restore = () => {
    scene.remove(extra);
    extra.traverse((x) => {
      if (x instanceof THREE.Mesh) {
        x.geometry.dispose();
        (x.material as THREE.Material).dispose();
      }
      if (x instanceof THREE.SpotLight) x.dispose();
    });
    for (const x of hidden) x.visible = true;
    scene.environment = prev.env;
    scene.environmentIntensity = prev.envI;
    scene.background = prev.bg;
    sky.dispose();
    pt.dispose();
    renderer.setPixelRatio(prev.ratio);
    renderer.setSize(prev.size.x, prev.size.y, false);
    renderer.toneMappingExposure = prev.exposure;
  };

  try {
    // 장면 준비(BVH)는 한 번에 한다. 그 전에 한 프레임 쉬어 '준비 중' 표시가 먼저 보이게
    o.onProgress?.(0, 0);
    await new Promise((ok) => requestAnimationFrame(() => ok(null)));
    pt.setScene(scene, camera);
    const t0 = performance.now();
    await new Promise<void>((ok, no) => {
      const step = () => {
        if (o.signal?.aborted) return no(new DOMException('취소했어요.', 'AbortError'));
        pt.renderSample();
        const done = Math.min(1, Math.max(pt.samples / target, (performance.now() - t0) / maxMs));
        o.onProgress?.(done, pt.samples);
        if (done >= 1 || (pt.samples >= 8 && o.enough?.())) return ok();
        requestAnimationFrame(step);
      };
      step();
    });
    // 마무리 1: 튀는 흰 점(주변 8칸보다 훨씬 밝은 한 점)을 주변 밝기로 누른다
    const rt = new THREE.WebGLRenderTarget(pt.target.width, pt.target.height, { type: THREE.HalfFloatType });
    const clampQuad = new FullScreenQuad(fireflyMaterial(pt.target.texture));
    renderer.setRenderTarget(rt);
    clampQuad.render(renderer);
    clampQuad.dispose();
    (clampQuad.material as THREE.Material).dispose();
    // 마무리 2: 남은 자글자글한 점을 가장자리는 살리고 지운다
    const quad = new FullScreenQuad(new DenoiseMaterial({ map: rt.texture, blending: THREE.NoBlending, premultipliedAlpha: renderer.getContextAttributes().premultipliedAlpha }));
    const dm = quad.material as DenoiseMaterial;
    dm.sigma = 5;
    dm.threshold = 0.1;
    dm.kSigma = 1;
    renderer.setRenderTarget(null);
    quad.render(renderer);
    quad.dispose();
    dm.dispose();
    rt.dispose();
    return await new Promise<Blob>((ok, no) => renderer.domElement.toBlob((b) => (b ? ok(b) : no(new Error('그림을 저장하지 못했어요.'))), 'image/jpeg', 0.92));
  } finally {
    restore();
  }
}
