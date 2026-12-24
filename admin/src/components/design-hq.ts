'use client';

import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { DenoiseMaterial, GradientEquirectTexture, WebGLPathTracer } from 'three-gpu-pathtracer';
import { inPoly, openingOnRoom, type DesignData } from '@the-besir/shared';

/**
 * 고화질 렌더: 지금 3D 장면을 그대로 빛 계산(경로 추적, three-gpu-pathtracer)으로 한 장 그린다.
 * 빛이 벽 · 천장에 튕겨 퍼지고 구석이 부드럽게 어두워져 사진처럼 보인다. 브라우저 GPU 로 1분 안쪽 (중간에 '여기까지 저장' 가능).
 * 그리는 동안만: 천장 매입등(천장이 있을 때, 방마다 1.2~1.5m 간격) · 하늘빛(창으로 들어오는 빛) · 큰 해상도. 끝나면 원래대로.
 */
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

/**
 * 햇빛 방향: 창(미닫이 포함)이 바깥을 보는 쪽을 폭만큼 더해, 창이 가장 많은 쪽에서 들어오게.
 * 높이 32° · 옆으로 25° 비스듬히 → 바닥에 창 모양 햇살이 길게 떨어진다. 창이 없으면 null
 */
export function sunDir(data: DesignData): THREE.Vector3 | null {
  let sx = 0;
  let sz = 0;
  const inside = (x: number, y: number) => data.rooms.some((r) => inPoly([x, y], r.pts));
  for (const o of data.openings) {
    if (o.kind !== 'window' && o.kind !== 'slide') continue;
    for (const r of data.rooms) {
      const e = openingOnRoom(o, r);
      if (!e) continue;
      const a = r.pts[e.edge];
      const b = r.pts[(e.edge + 1) % r.pts.length];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      // 변의 두 법선 중 방 밖(어느 방에도 안 든 쪽)
      const nx = -(b[1] - a[1]) / L;
      const ny = (b[0] - a[0]) / L;
      const out = !inside(o.x + nx * 300, o.y + ny * 300) ? 1 : !inside(o.x - nx * 300, o.y - ny * 300) ? -1 : 0;
      sx += nx * out * o.w;
      sz += ny * out * o.w;
      break;
    }
  }
  const l = Math.hypot(sx, sz);
  if (l < 1) return null;
  const az = Math.atan2(sz, sx) + (25 * Math.PI) / 180;
  const el = (32 * Math.PI) / 180;
  // 해가 있는 쪽 (빛은 이 방향에서 원점 쪽으로)
  return new THREE.Vector3(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el));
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

type Ctx = { renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.Camera };

/** 카메라 가까이(앞쪽 먼저) 매입등을 골라 extra 에 SpotLight 로 넣는다. 위에서 내려다보면 방마다 고르게 */
function placeLights(extra: THREE.Group, camera: THREE.Camera, data: DesignData, ceilings: boolean, around = false) {
  for (const x of [...extra.children]) {
    extra.remove(x);
    if (x instanceof THREE.SpotLight) x.dispose();
  }
  if (!ceilings) return;
  // 등이 많으면 빛마다 계산이 나뉘어 자글자글해지고 느려진다 → 8개만 (먼 방은 어차피 거의 안 보인다)
  const cp = camera.position;
  const look = camera.getWorldDirection(new THREE.Vector3());
  const score = (p: { x: number; z: number }) => {
    const dx = p.x - cp.x;
    const dz = p.z - cp.z;
    const ahead = around || dx * look.x + dz * look.z > -0.5;
    return Math.hypot(dx, dz) + (ahead ? 0 : 8);
  };
  const ceilingY = Math.max(0, ...data.rooms.map((r) => M(r.h)));
  const all = downlightSpots(data);
  const spots = cp.y > ceilingY ? evenly(all, data, 10) : all.sort((a, b) => score(a) - score(b)).slice(0, 8);
  for (const p of spots) {
    const l = new THREE.SpotLight('#fff2e0', 16, 0, Math.PI / 2.6, 1, 2);
    l.position.set(p.x, p.y - 0.02, p.z);
    l.target.position.set(p.x, 0, p.z);
    // 등 원판은 3D 화면이 천장에 이미 그려 둔다
    extra.add(l, l.target);
  }
}

/**
 * 실사 계산용 무대: 손잡이 · 치수 글자 · 반구광 숨기기, 매입등 · 하늘빛 · 노출.
 * on() / off() 로 켜고 끈다 (실사로 보기는 움직이는 동안 off 로 평소 3D 를 그린다)
 */
export function makeStage(s: Ctx, data: DesignData, ceilings: boolean, around = false) {
  const { renderer, scene, camera } = s;
  const prev = { env: scene.environment, envI: scene.environmentIntensity, bg: scene.background, exposure: renderer.toneMappingExposure };
  const extra = new THREE.Group();
  extra.userData.stageExtra = true;
  extra.visible = false;
  scene.add(extra);
  // 하늘빛: 위는 밝은 하늘, 아래는 따뜻한 땅. 창 · 열린 벽으로 들어온다
  const sky = new GradientEquirectTexture(128);
  sky.topColor.set('#cfe0f5');
  sky.bottomColor.set('#b9ad9c');
  sky.exponent = 1.5;
  sky.update();
  // 햇빛: 창이 많은 쪽에서 비스듬히. 집 가운데를 비추고, 그림자는 경로 추적이 알아서 (창틀 · 창살 모양 햇살)
  const sun = new THREE.DirectionalLight('#fff1dc', 2.6);
  sun.userData.stageSun = true;
  const placeSun = () => {
    const d = sunDir(stage.data);
    sun.visible = !!d;
    if (!d) return;
    const xs = stage.data.rooms.flatMap((r) => r.pts.map((p) => p[0]));
    const ys = stage.data.rooms.flatMap((r) => r.pts.map((p) => p[1]));
    const cx = M((Math.min(...xs) + Math.max(...xs)) / 2);
    const cz = M((Math.min(...ys) + Math.max(...ys)) / 2);
    sun.target.position.set(cx, 0, cz);
    sun.position.set(cx + d.x * 30, d.y * 30, cz + d.z * 30);
  };
  extra.add(sun, sun.target);
  let hidden: THREE.Object3D[] = [];
  let on = false;
  const stage = {
    data,
    ceilings,
    get isOn() {
      return on;
    },
    relight: () => {
      placeLights(extra, camera, stage.data, stage.ceilings, around);
      extra.add(sun, sun.target);
      placeSun();
    },
    on: () => {
      if (on) return;
      on = true;
      hidden = [];
      scene.traverse((x) => {
        if (x.visible && (x.userData.handle || x instanceof THREE.Sprite || x instanceof THREE.HemisphereLight)) {
          x.visible = false;
          hidden.push(x);
        }
      });
      extra.visible = true;
      scene.environment = sky;
      scene.environmentIntensity = stage.ceilings ? 0.35 : 0.8;
      scene.background = new THREE.Color('#eef0f2');
      renderer.toneMappingExposure = 0.78;
    },
    off: () => {
      if (!on) return;
      on = false;
      for (const x of hidden) x.visible = true;
      hidden = [];
      extra.visible = false;
      scene.environment = prev.env;
      scene.environmentIntensity = prev.envI;
      scene.background = prev.bg;
      renderer.toneMappingExposure = prev.exposure;
    },
    dispose: () => {
      stage.off();
      placeLights(extra, camera, stage.data, false);
      scene.remove(extra);
      sky.dispose();
    },
  };
  return stage;
}

export function newTracer(renderer: THREE.WebGLRenderer, tiles: number) {
  const pt = new WebGLPathTracer(renderer);
  // 한 프레임에 화면 일부(tiles x tiles 조각 하나)씩만 계산 → GPU 를 한 번에 오래 붙잡지 않아 브라우저가 안 버벅인다
  pt.tiles.set(tiles, tiles);
  // 실내 빛 튕김은 3번이면 거의 다 담긴다
  pt.bounces = 3;
  pt.filterGlossyFactor = 0.5;
  pt.renderDelay = 0;
  pt.fadeDuration = 0;
  pt.minSamples = 1;
  pt.dynamicLowRes = false;
  pt.rasterizeScene = false;
  return pt;
}

/**
 * 안내 그림(같은 시점의 평소 3D) 경계를 따라 펴기: 평소 3D 에서 색이 비슷한 이웃끼리만 섞어
 * 가구 · 벽 모서리는 살리고 면 안의 자글자글함은 고르게 편다. step 이 클수록 넓게 (계산이 적을 때)
 */
function guidedMaterial(map: THREE.Texture, guide: THREE.Texture) {
  return new THREE.ShaderMaterial({
    uniforms: { map: { value: map }, guide: { value: guide }, px: { value: new THREE.Vector2() }, step: { value: 1 }, sig: { value: 3 } },
    blending: THREE.NoBlending,
    depthTest: false,
    depthWrite: false,
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `
      uniform sampler2D map; uniform sampler2D guide; uniform vec2 px; uniform float step; uniform float sig; varying vec2 vUv;
      void main() {
        vec3 gp = texture2D(guide, vUv).rgb;
        float gl = dot(gp, vec3(0.333)) + 0.03;
        vec3 sum = vec3(0.0);
        float wsum = 0.0;
        for (int x = -6; x <= 6; x++) for (int y = -6; y <= 6; y++) {
          vec2 o = vec2(float(x), float(y)) * step;
          vec2 uv = vUv + o * px;
          vec3 gq = texture2D(guide, uv).rgb;
          float d = length(gq - gp) / gl;
          float w = exp(-dot(o, o) / (2.0 * sig * sig)) * exp(-d * d / 0.02);
          sum += texture2D(map, uv).rgb * w;
          wsum += w;
        }
        gl_FragColor = vec4(sum / wsum, 1.0);
      }`,
  });
}

/** 계산한 그림 마무리: 튀는 흰 점 누르기 → 가장자리는 살리고 자글자글한 점 지우기 → 캔버스에 */
export class Finisher {
  private rt: THREE.WebGLRenderTarget | null = null;
  private rt2: THREE.WebGLRenderTarget | null = null;
  private guideRt: THREE.WebGLRenderTarget | null = null;
  private clamp: FullScreenQuad | null = null;
  private guided: FullScreenQuad | null = null;
  private quad: FullScreenQuad | null = null;
  /** 안내 그림이 지금 시점 것인가 */
  hasGuide = false;
  /** 넓게 펴기 (360° 굽기: 계산을 적게 하고 경계를 살린 채 세 번 넓혀 가며 편다) */
  wide = false;
  /** 펴지 않고 그대로 (튀는 점만 누른다): 뒤에서 AI 노이즈 지우기가 맡을 때 */
  raw = false;
  constructor(private renderer: THREE.WebGLRenderer, private pt: WebGLPathTracer) {}
  /** 계산이 적을수록 더 넓게 지운다 */
  draw() {
    const prev = this.renderer.getRenderTarget();
    for (const p of this.passes()) this.pass(p, 0, 1);
    this.renderer.setRenderTarget(prev);
  }
  /**
   * draw 와 같지만 화면을 가로 띠(strips 개)로 나눠 한 프레임에 띠 하나씩 그린다.
   * 넓게 펴기는 그림 전체를 한 번에 하면 1초 가까이 화면이 멈춰서 (360° 굽기 마무리용). 띠 사이마다 wait() 를 기다린다
   */
  async drawAsync(wait: () => Promise<void>, strips = 8) {
    for (const p of this.passes())
      for (let i = 0; i < strips; i++) {
        await wait();
        const prev = this.renderer.getRenderTarget();
        this.pass(p, i / strips, (i + 1) / strips);
        this.renderer.setRenderTarget(prev);
      }
  }
  /** 한 단계를 그림 세로 a~b(0~1) 부분만 그린다 */
  private pass(p: { quad: FullScreenQuad; target: THREE.WebGLRenderTarget | null; setup: () => void }, a: number, b: number) {
    const { renderer } = this;
    const w = this.pt.target.width;
    const h = this.pt.target.height;
    const y0 = Math.floor(h * a);
    const hh = Math.floor(h * b) - y0;
    const part = hh < h;
    p.setup();
    if (p.target) {
      p.target.scissor.set(0, y0, w, hh);
      p.target.scissorTest = part;
      renderer.setRenderTarget(p.target);
    } else {
      renderer.setRenderTarget(null);
      renderer.setScissor(0, y0, w, hh);
      renderer.setScissorTest(part);
    }
    p.quad.render(renderer);
    if (p.target) p.target.scissorTest = false;
    else renderer.setScissorTest(false);
  }
  /** 마무리 단계들: 튀는 점 누르기 → (안내 그림이 있으면) 경계 살려 펴기 → 가볍게 지우며 캔버스에 */
  private passes() {
    const { pt } = this;
    const w = pt.target.width;
    const h = pt.target.height;
    this.ensure(w, h);
    const n = pt.samples;
    const list: { quad: FullScreenQuad; target: THREE.WebGLRenderTarget | null; setup: () => void }[] = [{ quad: this.clamp!, target: this.rt, setup: () => undefined }];
    const dm = this.quad!.material as DenoiseMaterial;
    let last = this.rt!;
    if (this.hasGuide && !this.raw) {
      // 계산이 적을수록 넓게 편다 (1번 ≈ 반경 12칸, 100번 이상 ≈ 2칸)
      const sig = Math.max(1.2, 7 / Math.sqrt(Math.max(1, n / 2)));
      const gm = this.guided!.material as THREE.ShaderMaterial;
      // 넓게: 1 · 2 · 4 칸 간격으로 세 번 (반경 24칸 남짓까지, 경계는 안내 그림이 막는다)
      const steps = this.wide ? [1, 2, 4] : [sig > 3 ? 2 : 1];
      let src = this.rt!;
      let dst = this.rt2!;
      for (const st of steps) {
        const from = src;
        list.push({
          quad: this.guided!,
          target: dst,
          setup: () => {
            gm.uniforms.px.value.set(1 / w, 1 / h);
            gm.uniforms.map.value = from.texture;
            gm.uniforms.step.value = st;
            gm.uniforms.sig.value = this.wide ? 3 * st : sig;
          },
        });
        last = dst;
        [src, dst] = [dst, src];
      }
    }
    const fin = last;
    const guided = this.hasGuide;
    const raw = this.raw;
    list.push({
      quad: this.quad!,
      target: null,
      setup: () => {
        dm.map = fin.texture;
        // raw: 반경 0 (그대로 통과, 색 보정만)
        dm.sigma = raw ? 0.4 : guided ? 2 : 5;
        dm.threshold = guided ? 0.08 : 0.1;
        dm.kSigma = 1;
      },
    });
    return list;
  }
  private ensure(w: number, h: number) {
    if (this.rt && this.rt.width === w && this.rt.height === h) return;
    this.dispose();
    this.rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType });
    this.rt2 = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType });
    this.guideRt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType });
    this.clamp = new FullScreenQuad(fireflyMaterial(this.pt.target.texture));
    this.guided = new FullScreenQuad(guidedMaterial(this.rt.texture, this.guideRt.texture));
    this.quad = new FullScreenQuad(new DenoiseMaterial({ map: this.rt.texture, blending: THREE.NoBlending, premultipliedAlpha: this.renderer.getContextAttributes().premultipliedAlpha }));
  }
  /** 360° 안내 그림: 큐브 카메라로 찍은 평소 3D 를 경로 추적 360° 와 같은 펼침으로 */
  setGuideCube(cube: THREE.Texture) {
    this.ensure(this.pt.target.width, this.pt.target.height);
    const q = new FullScreenQuad(
      new THREE.ShaderMaterial({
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
            gl_FragColor = vec4(textureCube(cube, d).rgb, 1.0);
          }`,
      }),
    );
    const prev = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(this.guideRt);
    q.render(this.renderer);
    this.renderer.setRenderTarget(prev);
    q.dispose();
    (q.material as THREE.Material).dispose();
    this.hasGuide = true;
  }
  /** 지금 시점을 평소 3D 로 안내 그림에 그려 둔다 (경계 찾기용) */
  makeGuide(scene: THREE.Scene, camera: THREE.Camera) {
    this.ensure(this.pt.target.width, this.pt.target.height);
    const prev = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(this.guideRt);
    this.renderer.render(scene, camera);
    this.renderer.setRenderTarget(prev);
    this.hasGuide = true;
  }
  /** 지금 그림을 JPEG 로. wait 를 주면 마무리를 띠로 나눠 화면이 안 멈추게 */
  async blob(wait?: () => Promise<void>): Promise<Blob> {
    if (wait) await this.drawAsync(wait);
    else this.draw();
    return await new Promise<Blob>((ok, no) => this.renderer.domElement.toBlob((b) => (b ? ok(b) : no(new Error('그림을 저장하지 못했어요.'))), 'image/jpeg', 0.92));
  }
  dispose() {
    for (const t of [this.rt, this.rt2, this.guideRt]) t?.dispose();
    for (const q of [this.clamp, this.guided, this.quad]) {
      q?.dispose();
      (q?.material as THREE.Material | undefined)?.dispose();
    }
    this.rt = this.rt2 = this.guideRt = null;
    this.clamp = this.guided = this.quad = null;
    this.hasGuide = false;
  }
}

/**
 * 실사로 보기: 3D 화면에서 그대로. 움직이는 동안은 평소 3D, 멈추고 0.3초 뒤부터 그 자리에서 실사 계산이 쌓여
 * 점점 깨끗해진다. 다시 움직이면 처음부터. 장면(가구 · 마감)이 바뀌면 다음에 멈출 때 다시 읽는다.
 */
export class LiveHq {
  private stage: ReturnType<typeof makeStage>;
  private pt: WebGLPathTracer;
  private still = 0;
  private dirty = true;
  private lightAt = new THREE.Vector3(1e9, 0, 0);
  private lastCam = new THREE.Matrix4();
  private fin: Finisher;
  private shown = 0;
  constructor(private s: Ctx, data: DesignData, ceilings: boolean) {
    this.stage = makeStage(s, data, ceilings);
    this.pt = newTracer(s.renderer, 3);
    // 레티나 화면이면 계산은 반 해상도로 (4배 빠르다)
    this.pt.renderScale = 1 / s.renderer.getPixelRatio();
    // 캔버스에는 0.25초마다 노이즈를 지운 그림만 그린다 (그 사이는 캔버스가 그대로 남아 있다)
    this.pt.renderToCanvas = false;
    this.fin = new Finisher(s.renderer, this.pt);
  }
  /** 실사 계산 횟수 (0 이면 아직 평소 3D) */
  get samples() {
    return this.stage.isOn ? this.pt.samples : 0;
  }
  /** 장면이 바뀜 (가구 · 마감 · 방) */
  update(data: DesignData, ceilings: boolean) {
    // 새로 지은 손잡이 · 글자도 다음에 켤 때 숨기도록 일단 끈다
    this.stage.off();
    this.stage.data = data;
    this.stage.ceilings = ceilings;
    this.dirty = true;
    this.still = performance.now();
    this.lightAt.set(1e9, 0, 0);
  }
  /** 한 프레임. 카메라를 이미 옮긴 뒤 부른다 */
  frame(now: number) {
    const { renderer, scene, camera } = this.s;
    camera.updateMatrixWorld();
    const moved = !this.lastCam.equals(camera.matrixWorld);
    this.lastCam.copy(camera.matrixWorld);
    if (moved) this.still = now;
    // 움직이는 중 · 막 멈춤: 평소 3D
    if (moved || now - this.still < 300) {
      this.stage.off();
      renderer.render(scene, camera);
      this.shown = 0;
      this.fin.hasGuide = false;
      if (moved && !this.dirty) this.pt.reset();
      return;
    }
    this.stage.on();
    if (this.dirty) {
      this.stage.relight();
      this.lightAt.copy(camera.position);
      this.pt.setScene(scene, camera);
      this.dirty = false;
      this.shown = 0;
    } else if (this.lightAt.distanceTo(camera.position) > 0.8 || this.pt.samples === 0) {
      if (this.lightAt.distanceTo(camera.position) > 0.8) {
        this.stage.relight();
        this.lightAt.copy(camera.position);
        this.pt.updateLights();
      }
      if (this.pt.samples === 0) this.pt.updateCamera();
    }
    this.pt.renderSample();
    if (!this.fin.hasGuide) this.fin.makeGuide(scene, camera);
    // 첫 장(조각 다 돈 뒤)부터 보여 주고, 그 뒤로는 0.25초마다
    if (this.pt.samples >= 1 && (this.shown < 1 || now - this.shownAt > 250)) {
      this.fin.draw();
      this.shown = this.pt.samples;
      this.shownAt = now;
    }
  }
  private shownAt = 0;
  /** 지금까지 쌓인 실사를 바로 저장 */
  async shot(): Promise<Blob> {
    this.stage.on();
    return this.fin.blob();
  }
  dispose() {
    this.fin.dispose();
    this.pt.dispose();
    this.stage.dispose();
  }
}
