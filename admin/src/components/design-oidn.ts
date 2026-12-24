'use client';

import * as THREE from 'three';

/**
 * AI 노이즈 지우기 (Open Image Denoise, 영화 · 건축 렌더러가 쓰는 것을 WebGPU 로).
 * 경로 추적은 적게 계산하면 자글자글한데, 같은 자리의 재질 색(albedo) · 면 방향(normal) 그림을 같이 주면
 * 결 · 줄눈 · 햇살 경계는 살리고 얼룩만 지운다. WebGPU 가 없는 브라우저면 null (예전 방식으로 편다).
 * 가중치: RenderKit/oidn-weights rt_ldr_alb_nrm (Apache-2.0), public/oidn/ 에 둔다.
 */
type UNet = Awaited<ReturnType<typeof import('oidn-web').initUNetFromURL>>;
let unetP: Promise<UNet | null> | null = null;

export function oidnReady(): Promise<UNet | null> {
  if (unetP) return unetP;
  unetP = (async () => {
    try {
      if (typeof navigator === 'undefined' || !('gpu' in navigator)) return null;
      const { initUNetFromURL } = await import('oidn-web');
      return await initUNetFromURL('/oidn/rt_ldr_alb_nrm.tza', undefined, { aux: true });
    } catch (e) {
      console.warn('AI 노이즈 지우기를 못 켰어요 (예전 방식으로 펴요)', e);
      return null;
    }
  })();
  return unetP;
}

/** 색 · 재질 색 · 면 방향 그림(같은 크기, 위가 위) → 노이즈 지운 그림 */
export function oidnDenoise(unet: UNet, color: ImageData, albedo: ImageData, normal: ImageData, signal?: AbortSignal): Promise<ImageData> {
  return new Promise((ok, no) => {
    const stop = unet.tileExecute({
      color,
      albedo,
      normal,
      scheduling: 'animation-frame',
      done: (out) => ok(out as ImageData),
      error: (e) => no(e instanceof Error ? e : new Error(String(e))),
    });
    signal?.addEventListener('abort', () => {
      stop();
      no(new DOMException('취소했어요.', 'AbortError'));
    });
  });
}

/** 큐브 그림 → 360° 펼침(경로 추적 360° 와 같은 펼침), 8비트 그림으로 읽기 (위가 위) */
export function cubeToImage(renderer: THREE.WebGLRenderer, cube: THREE.Texture, w: number, h: number): ImageData {
  const rt = new THREE.WebGLRenderTarget(w, h);
  const mat = new THREE.ShaderMaterial({
    uniforms: { cube: { value: cube } },
    depthTest: false,
    depthWrite: false,
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `
      uniform samplerCube cube; varying vec2 vUv;
      void main() {
        float th = (vUv.x - 0.5) * 6.28318530718;
        float ph = (1.0 - vUv.y) * 3.14159265359;
        vec3 d = vec3(sin(ph) * cos(th), cos(ph), sin(ph) * sin(th));
        gl_FragColor = vec4(clamp(textureCube(cube, d).rgb, 0.0, 1.0), 1.0);
      }`,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const prev = renderer.getRenderTarget();
  const tm = renderer.toneMapping;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.setRenderTarget(rt);
  renderer.render(quad, cam);
  const buf = new Uint8Array(w * h * 4);
  renderer.readRenderTargetPixels(rt, 0, 0, w, h, buf);
  renderer.setRenderTarget(prev);
  renderer.toneMapping = tm;
  rt.dispose();
  mat.dispose();
  quad.geometry.dispose();
  // WebGL 은 아래 줄부터 → 위아래 뒤집기
  const out = new ImageData(w, h);
  const row = w * 4;
  for (let y = 0; y < h; y++) out.data.set(buf.subarray((h - 1 - y) * row, (h - y) * row), y * row);
  return out;
}

const normalMat = new THREE.ShaderMaterial({
  side: THREE.DoubleSide,
  vertexShader: `
    varying vec3 vN;
    void main() {
      vN = normalize(transpose(inverse(mat3(modelMatrix))) * normal);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: `
    varying vec3 vN;
    void main() {
      vec3 n = normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0);
      gl_FragColor = vec4(n * 0.5 + 0.5, 1.0);
    }`,
});

/**
 * 같은 자리에서 재질 색 · 면 방향을 사방으로 찍어 360° 그림으로. 유리(거의 투명)는 빼고 그 너머를 찍는다.
 * 장면의 재질은 잠깐 바꿨다가 그대로 돌려 둔다.
 */
export function auxImages(renderer: THREE.WebGLRenderer, scene: THREE.Scene, at: THREE.Vector3, w: number, h: number) {
  const rt = new THREE.WebGLCubeRenderTarget(512);
  const cc = new THREE.CubeCamera(0.05, 200, rt);
  cc.position.copy(at);
  const meshes: { m: THREE.Mesh; mat: THREE.Material | THREE.Material[]; vis: boolean }[] = [];
  scene.traverse((x) => {
    if (x instanceof THREE.Mesh) meshes.push({ m: x, mat: x.material, vis: x.visible });
  });
  const bg = scene.background;
  const basics: THREE.Material[] = [];
  const basic = (src: THREE.Material) => {
    const s = src as THREE.MeshStandardMaterial;
    const b = new THREE.MeshBasicMaterial({ color: s.color ?? new THREE.Color('#ffffff'), map: s.map ?? null, side: s.side });
    // 빛을 내는 면(매입등 원판 · 바깥 하늘)은 밝게
    if (s.emissive && s.emissiveIntensity > 0.5) b.color = new THREE.Color('#ffffff');
    basics.push(b);
    return b;
  };
  const glass = (mat: THREE.Material) => mat.transparent && mat.opacity < 0.35;
  try {
    for (const e of meshes) {
      const one = Array.isArray(e.mat) ? e.mat[0] : e.mat;
      if (glass(one)) e.m.visible = false;
      else e.m.material = Array.isArray(e.mat) ? e.mat.map(basic) : basic(e.mat);
    }
    cc.update(renderer, scene);
    const albedo = cubeToImage(renderer, rt.texture, w, h);
    for (const e of meshes) if (e.m.visible) e.m.material = normalMat;
    scene.background = new THREE.Color('#8080ff');
    cc.update(renderer, scene);
    const normal = cubeToImage(renderer, rt.texture, w, h);
    return { albedo, normal };
  } finally {
    for (const e of meshes) {
      e.m.material = e.mat;
      e.m.visible = e.vis;
    }
    scene.background = bg;
    for (const b of basics) b.dispose();
    rt.dispose();
  }
}

/**
 * 사진처럼 밝기 · 대비 맞추기: 방마다 매입등 수 · 크기가 달라 작은 방은 하얗게 날아가고 큰 방은 어둡다.
 * 위아래(천장 한가운데 · 바닥 한가운데)를 뺀 평균 밝기를 0.56 으로 맞추고(0.75~1.6배), 밝은 쪽은 부드럽게 눌러
 * 하얗게 뭉개지지 않게, 살짝 S 곡선 대비. 그림을 그 자리에서 고친다
 */
export function grade(img: ImageData) {
  const { data, width: w, height: h } = img;
  const lin = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    const c = i / 255;
    lin[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }
  let sum = 0;
  let n = 0;
  for (let y = Math.floor(h * 0.2); y < h * 0.8; y += 2)
    for (let x = 0; x < w; x += 2) {
      const i = (y * w + x) * 4;
      sum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
      n++;
    }
  const mean = sum / n / 255;
  const gain = Math.max(0.75, Math.min(1.6, 0.56 / Math.max(0.05, mean)));
  // 표: 화면 값(0~255) → 고친 값. 선형으로 바꿔 gain 을 곱하고, 밝은 쪽은 어깨로 누르고, 다시 화면 값 + S 곡선
  const lut = new Uint8ClampedArray(256);
  for (let i = 0; i < 256; i++) {
    let v = lin[i] * gain;
    // 0.7 위는 부드럽게 1 로 다가가게
    if (v > 0.7) v = 0.7 + 0.3 * (1 - Math.exp(-(v - 0.7) / 0.3));
    let s = v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
    // 살짝 대비 (가운데 0.5 고정)
    s = s + 0.12 * (s - 0.5) * (1 - Math.abs(2 * s - 1));
    lut[i] = Math.round(Math.max(0, Math.min(1, s)) * 255);
  }
  for (let i = 0; i < data.length; i += 4) {
    data[i] = lut[data[i]];
    data[i + 1] = lut[data[i + 1]];
    data[i + 2] = lut[data[i + 2]];
  }
  return img;
}
