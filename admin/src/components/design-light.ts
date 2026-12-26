'use client';

import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { BVHShaderGLSL, FloatVertexAttributeTexture, MeshBVH, MeshBVHUniformStruct, SAH } from 'three-mesh-bvh';
import type { DesignData } from '@the-besir/shared';
import { downlightSpots, sunDir } from './design-hq';

/**
 * 빛 굽기 (라이트맵): 집 전체의 빛(햇빛 · 매입등 · 하늘 · 벽에 튕긴 빛)을 바닥 · 벽 · 천장 · 가구 표면에 한 번 구워 둔다.
 * 빛이 바닥에 떨어지는 모양은 어디서 보든 같아서, 한 번 구우면 어디로 걸어가도 계산 없이 바로 보인다 (360° 처럼 자리마다 굽지 않는다).
 *
 * - 면이 적은 것(벽 · 바닥 · 천장 · 상자 모양 가구)은 표면을 펼친 큰 그림(아틀라스)에, 면이 많은 실제 가구 모델은 꼭짓점마다 굽는다.
 * - 굽기는 GPU 경로 추적: 표면 한 점에서 반구로 빛을 쏘아 튕기며(3번) 햇빛 · 매입등 · 하늘 · 바깥 경치 빛을 모은다.
 * - 구운 값은 그 점에 닿는 빛의 양(조도)이라 무늬 · 재질 사진은 그대로 위에 곱해진다. 반짝임(반사)은 평소처럼 실시간.
 */

const PI = Math.PI;
/** 아틀라스 크기 (px). 32평이면 면 1칸이 3~4cm */
const ATLAS = 2048;
/** 차트 둘레 여백 (px): 겹쳐 번지지 않게 */
const PAD = 2;
/** 이보다 면이 많은 메쉬는 꼭짓점마다 굽는다 (실제 가구 모델) */
const VERT_TRIS = 800;
/** 구운 조도 → 화면 밝기 (실사 계산 360° 와 밝기를 맞춘 값) */
const LIGHT_SCALE = 0.45;

type Part = {
  mesh: THREE.Mesh;
  mode: 'map' | 'vert' | 'occ';
  /** 월드 좌표 삼각형 (비인덱스) */
  pos: Float32Array;
  nor: Float32Array;
  albedo: THREE.Color;
  emit: THREE.Color;
  back: boolean;
};

export interface LightBakeOptions {
  /** 경로 추적 횟수 (점마다) */
  samples?: number;
  signal?: AbortSignal;
  onProgress?: (pct: number) => void;
}

/** 구운 빛. apply 로 장면 메쉬에 달고, dispose 로 치운다 */
export interface LightBake {
  ms: number;
  /** 장면(같은 모양)에 구운 빛을 단다. 모양이 달라 맞지 않으면 아무것도 안 하고 false (다시 구워야 한다) */
  applyTo: (root: THREE.Object3D) => boolean;
  /** 단 것을 떼어 원래 재질 · 기하로 (장면을 치우기 전에) */
  detach: () => void;
  dispose: () => void;
}

/** 메쉬 서명: 굽는 방식 · 꼭짓점 수 · 첫 · 끝 꼭짓점 자리(mm) */
function sig(pt: Part) {
  const p = pt.pos;
  const n = p.length;
  const r = (v: number) => Math.round(v * 1000);
  return `${pt.mode}|${n}|${r(p[0])},${r(p[1])},${r(p[2])}|${r(p[n - 3])},${r(p[n - 2])},${r(p[n - 1])}`;
}

// ───────── 재질 평균색 (텍스처는 작게 줄여 평균) ─────────
const avgCache = new WeakMap<object, THREE.Color>();
function texAverage(t: THREE.Texture | null): THREE.Color | null {
  const img = t?.image as (CanvasImageSource & { width: number; height: number }) | undefined;
  if (!t || !img || !img.width) return null;
  const hit = avgCache.get(img);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = c.height = 16;
  const g = c.getContext('2d', { willReadFrequently: true });
  if (!g) return null;
  try {
    g.drawImage(img, 0, 0, 16, 16);
    const d = g.getImageData(0, 0, 16, 16).data;
    let r = 0;
    let gg = 0;
    let b = 0;
    for (let i = 0; i < d.length; i += 4) (r += d[i]), (gg += d[i + 1]), (b += d[i + 2]);
    const n = d.length / 4;
    const col = new THREE.Color().setRGB(r / n / 255, gg / n / 255, b / n / 255, THREE.SRGBColorSpace);
    avgCache.set(img, col);
    return col;
  } catch {
    return null;
  }
}
function matColors(m: THREE.Material): { albedo: THREE.Color; emit: THREE.Color } {
  const s = m as THREE.MeshStandardMaterial;
  const albedo = s.color ? s.color.clone() : new THREE.Color(0.7, 0.7, 0.7);
  const ta = texAverage(s.map ?? null);
  if (ta) albedo.multiply(ta);
  albedo.r = Math.min(0.88, albedo.r);
  albedo.g = Math.min(0.88, albedo.g);
  albedo.b = Math.min(0.88, albedo.b);
  const emit = new THREE.Color(0, 0, 0);
  if (s.emissive && (s.emissiveIntensity ?? 0) > 0) {
    emit.copy(s.emissive).multiplyScalar(s.emissiveIntensity);
    const te = texAverage(s.emissiveMap ?? null);
    if (te) emit.multiply(te);
  }
  return { albedo, emit };
}

/** 굽기에 넣을 메쉬 모으기 (보이는 것만, 손잡이 · 유리 · 글자 · 매입등 원판은 빼고) */
function collect(root: THREE.Object3D): Part[] {
  root.updateMatrixWorld(true);
  const out: Part[] = [];
  const nm = new THREE.Matrix3();
  const v = new THREE.Vector3();
  root.traverseVisible((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || (o as THREE.InstancedMesh).isInstancedMesh) return;
    if (o.userData.handle || o.userData.noBake) return;
    const m = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    if (!m || !(m as THREE.MeshStandardMaterial).isMeshStandardMaterial) return;
    // 유리 · 투명한 것: 빛이 지나간다
    if (m.transparent && m.opacity < 0.6) return;
    const src = mesh.geometry;
    if (!src.attributes.position) return;
    const g = src.index ? src.toNonIndexed() : src;
    if (!g.attributes.normal) g.computeVertexNormals();
    const P = g.attributes.position;
    const N = g.attributes.normal;
    const pos = new Float32Array(P.count * 3);
    const nor = new Float32Array(P.count * 3);
    nm.getNormalMatrix(mesh.matrixWorld);
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i).applyMatrix4(mesh.matrixWorld);
      pos.set([v.x, v.y, v.z], i * 3);
      v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize();
      nor.set([v.x, v.y, v.z], i * 3);
    }
    if (g !== src) g.dispose();
    const { albedo, emit } = matColors(m);
    const tris = P.count / 3;
    const scenery = !!o.userData.scenery || !!o.userData.isOutdoor;
    out.push({ mesh, mode: scenery ? 'occ' : tris > VERT_TRIS ? 'vert' : 'map', pos, nor, albedo, emit, back: m.side === THREE.BackSide });
  });
  return out;
}

// ───────── 아틀라스: 삼각형을 주된 방향(±x ±y ±z)으로 나눠 이어진 것끼리 한 장으로 펼친다 ─────────
type Chart = { part: number; tris: number[]; axis: number; u0: number; v0: number; w: number; h: number; x: number; y: number };
function triNormal(p: Float32Array, t: number, back: boolean) {
  const a = t * 9;
  const ux = p[a + 3] - p[a];
  const uy = p[a + 4] - p[a + 1];
  const uz = p[a + 5] - p[a + 2];
  const vx = p[a + 6] - p[a];
  const vy = p[a + 7] - p[a + 1];
  const vz = p[a + 8] - p[a + 2];
  const n = new THREE.Vector3(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
  const l = n.length();
  if (l < 1e-12) return null;
  n.divideScalar(l);
  if (back) n.negate();
  return n;
}
function axisOf(n: THREE.Vector3) {
  const ax = Math.abs(n.x);
  const ay = Math.abs(n.y);
  const az = Math.abs(n.z);
  if (ax >= ay && ax >= az) return n.x > 0 ? 0 : 1;
  if (ay >= az) return n.y > 0 ? 2 : 3;
  return n.z > 0 ? 4 : 5;
}
/** 주된 방향 평면으로 내린 2D 좌표 (m) */
function proj(axis: number, x: number, y: number, z: number): [number, number] {
  if (axis < 2) return [z, y];
  if (axis < 4) return [x, z];
  return [x, y];
}
function buildCharts(parts: Part[]) {
  const charts: Chart[] = [];
  parts.forEach((pt, pi) => {
    if (pt.mode !== 'map') return;
    const nTri = pt.pos.length / 9;
    const axis = new Int8Array(nTri).fill(-1);
    for (let t = 0; t < nTri; t++) {
      const n = triNormal(pt.pos, t, pt.back);
      if (n) axis[t] = axisOf(n);
    }
    // 같은 방향이면서 꼭짓점(1mm)을 나누는 삼각형끼리 한 차트
    const parent = Array.from({ length: nTri }, (_, i) => i);
    const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    const seen = new Map<string, number>();
    for (let t = 0; t < nTri; t++) {
      if (axis[t] < 0) continue;
      for (let k = 0; k < 3; k++) {
        const a = (t * 3 + k) * 3;
        const key = `${axis[t]}|${Math.round(pt.pos[a] * 1000)},${Math.round(pt.pos[a + 1] * 1000)},${Math.round(pt.pos[a + 2] * 1000)}`;
        const o = seen.get(key);
        if (o === undefined) seen.set(key, t);
        else parent[find(t)] = find(o);
      }
    }
    const groups = new Map<number, number[]>();
    for (let t = 0; t < nTri; t++) {
      if (axis[t] < 0) continue;
      const r = find(t);
      let l = groups.get(r);
      if (!l) groups.set(r, (l = []));
      l.push(t);
    }
    for (const tris of groups.values()) {
      const ax = axis[tris[0]];
      let u0 = Infinity;
      let v0 = Infinity;
      let u1 = -Infinity;
      let v1 = -Infinity;
      for (const t of tris)
        for (let k = 0; k < 3; k++) {
          const a = (t * 3 + k) * 3;
          const [u, v] = proj(ax, pt.pos[a], pt.pos[a + 1], pt.pos[a + 2]);
          u0 = Math.min(u0, u);
          v0 = Math.min(v0, v);
          u1 = Math.max(u1, u);
          v1 = Math.max(v1, v);
        }
      charts.push({ part: pi, tris, axis: ax, u0, v0, w: u1 - u0, h: v1 - v0, x: 0, y: 0 });
    }
  });
  return charts;
}
/** 선반 쌓기. 다 들어가면 true */
function pack(charts: Chart[], texel: number) {
  const order = [...charts].sort((a, b) => b.h - a.h);
  let x = 0;
  let y = 0;
  let row = 0;
  for (const c of order) {
    const w = Math.ceil(c.w / texel) + PAD * 2 + 1;
    const h = Math.ceil(c.h / texel) + PAD * 2 + 1;
    if (w > ATLAS) return false;
    if (x + w > ATLAS) {
      x = 0;
      y += row;
      row = 0;
    }
    if (y + h > ATLAS) return false;
    c.x = x;
    c.y = y;
    x += w;
    row = Math.max(row, h);
  }
  return true;
}

// ───────── GPU 경로 추적 ─────────
const KERNEL = /* glsl */ `
precision highp float;
precision highp int;
precision highp usampler2D;
#define PI 3.14159265359
${BVHShaderGLSL.bvh_struct_definitions}
${BVHShaderGLSL.common_functions}
${BVHShaderGLSL.bvh_ray_functions}
uniform BVH bvh;
uniform sampler2D albedoTex;
uniform sampler2D emitTex;
uniform sampler2D gPos;
uniform sampler2D gNor;
uniform sampler2D prevTex;
uniform sampler2D lightTex;
uniform int nLights;
uniform float spotCos;
uniform vec3 lightCol;
uniform vec3 sunDir;
uniform vec3 sunCol;
uniform vec3 skyTop;
uniform vec3 skyBot;
uniform float skyExp;
uniform float skyI;
uniform uint seed;
uniform int spp;
in vec2 vUv; out vec4 outColor;
uint rs;
uint pcg() { rs = rs * 747796405u + 2891336453u; uint w = ((rs >> ((rs >> 28u) + 4u)) ^ rs) * 277803737u; return (w >> 22u) ^ w; }
float rnd() { return float(pcg()) / 4294967295.0; }
vec3 cosDir(vec3 n) {
  float u = rnd(); float v = rnd();
  float r = sqrt(u); float ph = 6.28318530718 * v;
  vec3 t = normalize(abs(n.y) < 0.99 ? cross(n, vec3(0.0, 1.0, 0.0)) : cross(n, vec3(1.0, 0.0, 0.0)));
  vec3 b = cross(n, t);
  return normalize(t * (r * cos(ph)) + b * (r * sin(ph)) + n * sqrt(max(0.0, 1.0 - u)));
}
bool blocked(vec3 o, vec3 d, float maxD) {
  uvec4 fi; vec3 fn; vec3 bc; float side; float dist;
  bool hit = bvhIntersectFirstHit(bvh, o, d, fi, fn, bc, side, dist);
  if (!hit || dist >= maxD) return false;
  // 바깥 경치(빛나는 원통)는 그림자를 만들지 않는다
  return dot(texelFetch1D(emitTex, fi.x).rgb, vec3(1.0)) <= 0.0;
}
vec3 sky(vec3 d) { return mix(skyBot, skyTop, pow(clamp(d.y * 0.5 + 0.5, 0.0, 1.0), skyExp)) * skyI; }
/** 점 p(법선 n)에 햇빛 · 매입등이 바로 닿는 조도 */
vec3 direct(vec3 p, vec3 n) {
  vec3 E = vec3(0.0);
  float c = dot(n, sunDir);
  if (c > 0.0 && !blocked(p, sunDir, 1e4)) E += sunCol * c;
  if (nLights > 0) {
    // 등이 많아 하나만 고른다: 가려짐을 빼고 센 밝기에 비례해서 (합 W 를 곱하면 평균이 맞다)
    float W = 0.0;
    for (int i = 0; i < nLights; i++) {
      vec4 L = texelFetch(lightTex, ivec2(i, 0), 0);
      vec3 d = L.xyz - p; float d2 = max(dot(d, d), 0.01); vec3 l = d * inversesqrt(d2);
      W += L.w * max(dot(n, l), 0.0) * smoothstep(spotCos, 1.0, l.y) / d2;
    }
    if (W > 0.0) {
      float r = rnd() * W;
      for (int i = 0; i < nLights; i++) {
        vec4 L = texelFetch(lightTex, ivec2(i, 0), 0);
        vec3 d = L.xyz - p; float d2 = max(dot(d, d), 0.01); vec3 l = d * inversesqrt(d2);
        float w = L.w * max(dot(n, l), 0.0) * smoothstep(spotCos, 1.0, l.y) / d2;
        r -= w;
        if (r <= 0.0 && w > 0.0) {
          if (!blocked(p, l, sqrt(d2) - 0.03)) E += lightCol * W;
          break;
        }
      }
    }
  }
  return E;
}
void main() {
  ivec2 px = ivec2(gl_FragCoord.xy);
  vec4 prev = texelFetch(prevTex, px, 0);
  vec4 gn = texelFetch(gNor, px, 0);
  if (gn.w < 0.5) { outColor = prev; return; }
  vec3 n0 = normalize(gn.xyz);
  vec3 p0 = texelFetch(gPos, px, 0).xyz + n0 * 0.004;
  rs = uint(px.x) * 1973u + uint(px.y) * 9277u + seed * 26699u;
  pcg();
  vec3 sum = vec3(0.0);
  for (int s = 0; s < spp; s++) {
    vec3 E = direct(p0, n0);
    vec3 o = p0;
    vec3 d = cosDir(n0);
    vec3 thr = vec3(PI);
    for (int b = 0; b < 3; b++) {
      uvec4 fi; vec3 fn; vec3 bc; float side; float dist;
      bool hit = bvhIntersectFirstHit(bvh, o, d, fi, fn, bc, side, dist);
      if (!hit) { E += thr * sky(d); break; }
      vec3 em = texelFetch1D(emitTex, fi.x).rgb;
      if (dot(em, vec3(1.0)) > 0.0) { E += thr * em; break; }
      vec3 alb = texelFetch1D(albedoTex, fi.x).rgb;
      vec3 hn = normalize(fn);
      if (dot(hn, d) > 0.0) hn = -hn;
      vec3 hp = o + d * dist + hn * 0.004;
      E += thr * alb / PI * direct(hp, hn);
      thr *= alb;
      if (b == 2) break;
      o = hp;
      d = cosDir(hn);
    }
    sum += E;
  }
  outColor = prev + vec4(sum, float(spp));
}`;

/** 가장자리 살려 펴기 (아틀라스에서 같은 면 · 가까운 곳끼리만 섞는다) */
const FILTER = /* glsl */ `
precision highp float;
uniform sampler2D src;
uniform sampler2D gPos;
uniform sampler2D gNor;
uniform int step;
uniform float sigP;
in vec2 vUv; out vec4 outColor;
void main() {
  ivec2 px = ivec2(gl_FragCoord.xy);
  vec4 gn = texelFetch(gNor, px, 0);
  vec4 c0 = texelFetch(src, px, 0);
  if (gn.w < 0.5) { outColor = c0; return; }
  vec3 p = texelFetch(gPos, px, 0).xyz;
  ivec2 sz = textureSize(src, 0);
  vec3 sum = vec3(0.0); float ws = 0.0;
  for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
    ivec2 q = clamp(px + ivec2(x, y) * step, ivec2(0), sz - 1);
    vec4 qn = texelFetch(gNor, q, 0);
    if (qn.w < 0.5) continue;
    vec3 qp = texelFetch(gPos, q, 0).xyz;
    float wn = pow(max(dot(qn.xyz, gn.xyz), 0.0), 32.0);
    float dp = distance(qp, p);
    float w = wn * exp(-dp * dp / (2.0 * sigP * sigP)) * exp(-float(x * x + y * y) / 4.5);
    sum += texelFetch(src, q, 0).rgb * w; ws += w;
  }
  outColor = vec4(ws > 0.0 ? sum / ws : c0.rgb, 1.0);
}`;

/** 빈 칸(차트 밖 여백)을 옆 칸 값으로 채운다 (선형 보간 때 검은 테두리 안 생기게) */
const DILATE = /* glsl */ `
precision highp float;
uniform sampler2D src;
in vec2 vUv; out vec4 outColor;
void main() {
  ivec2 px = ivec2(gl_FragCoord.xy);
  vec4 c = texelFetch(src, px, 0);
  if (c.a > 0.5) { outColor = c; return; }
  ivec2 sz = textureSize(src, 0);
  vec3 s = vec3(0.0); float n = 0.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec4 q = texelFetch(src, clamp(px + ivec2(x, y), ivec2(0), sz - 1), 0);
    if (q.a > 0.5) { s += q.rgb; n += 1.0; }
  }
  outColor = n > 0.0 ? vec4(s / n, 1.0) : vec4(0.0);
}`;

/** 누적 → 평균 (a 칸은 '값 있음' 표시) */
const RESOLVE = /* glsl */ `
precision highp float;
uniform sampler2D src;
uniform sampler2D gNor;
in vec2 vUv; out vec4 outColor;
void main() {
  ivec2 px = ivec2(gl_FragCoord.xy);
  vec4 c = texelFetch(src, px, 0);
  float ok = texelFetch(gNor, px, 0).w;
  outColor = ok > 0.5 && c.a > 0.0 ? vec4(c.rgb / c.a, 1.0) : vec4(0.0);
}`;

const VERT = 'out vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

function rt(w: number, h: number) {
  return new THREE.WebGLRenderTarget(w, h, { type: THREE.FloatType, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false });
}
function quad(frag: string, uniforms: Record<string, THREE.IUniform>) {
  return new FullScreenQuad(new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms, vertexShader: VERT, fragmentShader: frag, depthTest: false, depthWrite: false, blending: THREE.NoBlending }));
}
const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

/** 조도를 꼭짓점 · 아틀라스 칸마다 계산하는 한 묶음 */
class Job {
  a: THREE.WebGLRenderTarget;
  b: THREE.WebGLRenderTarget;
  constructor(
    public w: number,
    public h: number,
    public gPos: THREE.Texture,
    public gNor: THREE.Texture,
  ) {
    this.a = rt(w, h);
    this.b = rt(w, h);
  }
  dispose() {
    this.a.dispose();
    this.b.dispose();
  }
}

/**
 * 집 전체 빛 굽기. root(3D 집 그룹)를 읽어 굽고, apply() 하면 그 메쉬들이 구운 빛으로 보인다.
 * 그동안 화면은 계속 쓸 수 있게 몇 줄씩 나눠 계산한다
 */
export async function bakeLight(renderer: THREE.WebGLRenderer, root: THREE.Object3D, data: DesignData, o: LightBakeOptions = {}): Promise<LightBake> {
  const t0 = performance.now();
  const samples = o.samples ?? 96;
  const parts = collect(root);
  // ─ 아틀라스 펼치기 (다 들어갈 때까지 칸을 키운다)
  const charts = buildCharts(parts);
  let area = 0;
  for (const c of charts) area += (c.w + 0.02) * (c.h + 0.02);
  // 3cm 칸이면 바닥 · 벽 빛은 충분히 곱다 (더 잘게 하면 굽는 시간만 는다)
  let texel = Math.max(0.03, Math.sqrt(area / (ATLAS * ATLAS * 0.55)));
  for (let i = 0; i < 40 && !pack(charts, texel); i++) texel *= 1.06;
  // 차트마다 uv1 (아틀라스 0~1) · 칸마다 위치 · 법선을 그리는 기하
  const uvOf = new Map<number, Float32Array>();
  for (const pt of parts.keys()) if (parts[pt].mode === 'map') uvOf.set(pt, new Float32Array((parts[pt].pos.length / 3) * 2));
  let gCount = 0;
  for (const c of charts) gCount += c.tris.length * 3;
  const gp = new Float32Array(gCount * 3);
  const gn = new Float32Array(gCount * 3);
  const guv = new Float32Array(gCount * 2);
  let gi = 0;
  for (const c of charts) {
    const pt = parts[c.part];
    const uv = uvOf.get(c.part)!;
    for (const t of c.tris)
      for (let k = 0; k < 3; k++) {
        const vi = t * 3 + k;
        const a = vi * 3;
        const [u, v] = proj(c.axis, pt.pos[a], pt.pos[a + 1], pt.pos[a + 2]);
        const x = (c.x + PAD + 0.5 + (u - c.u0) / texel) / ATLAS;
        const y = (c.y + PAD + 0.5 + (v - c.v0) / texel) / ATLAS;
        uv[vi * 2] = x;
        uv[vi * 2 + 1] = y;
        gp.set([pt.pos[a], pt.pos[a + 1], pt.pos[a + 2]], gi * 3);
        const n = triNormal(pt.pos, t, pt.back)!;
        gn.set([n.x, n.y, n.z], gi * 3);
        guv.set([x, y], gi * 2);
        gi++;
      }
  }
  // ─ 아틀라스 칸마다 위치 · 법선 (uv 자리에 삼각형을 그린다)
  const gTarget = new THREE.WebGLRenderTarget(ATLAS, ATLAS, { count: 2, type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false });
  {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(gp, 3));
    geo.setAttribute('wnor', new THREE.BufferAttribute(gn, 3));
    geo.setAttribute('auv', new THREE.BufferAttribute(guv, 2));
    const mat = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      side: THREE.DoubleSide,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending,
      vertexShader: `precision highp float; in vec3 position; in vec3 wnor; in vec2 auv; out vec3 vp; out vec3 vn;
        void main() { vp = position; vn = wnor; gl_Position = vec4(auv * 2.0 - 1.0, 0.0, 1.0); }`,
      fragmentShader: `precision highp float; in vec3 vp; in vec3 vn; layout(location = 0) out vec4 oP; layout(location = 1) out vec4 oN;
        void main() { oP = vec4(vp, 1.0); oN = vec4(normalize(vn), 1.0); }`,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    const sc = new THREE.Scene();
    sc.add(mesh);
    const prev = renderer.getRenderTarget();
    const cc = renderer.getClearColor(new THREE.Color());
    const ca = renderer.getClearAlpha();
    renderer.setRenderTarget(gTarget);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(sc, new THREE.Camera());
    renderer.setRenderTarget(prev);
    renderer.setClearColor(cc, ca);
    geo.dispose();
    mat.dispose();
  }
  // ─ 꼭짓점 굽기용 위치 · 법선 표
  const vparts = [...parts.keys()].filter((i) => parts[i].mode === 'vert');
  let vCount = 0;
  for (const i of vparts) vCount += parts[i].pos.length / 3;
  // 같은 자리 · 같은 법선 꼭짓점은 한 번만 굽는다 (모델은 삼각형마다 꼭짓점을 따로 가져 3배쯤 겹친다)
  const vmap = new Int32Array(vCount);
  const uniq = new Map<string, number>();
  const up: number[] = [];
  const un: number[] = [];
  {
    let k = 0;
    for (const i of vparts) {
      const pt = parts[i];
      const sg = pt.back ? -1 : 1;
      for (let j = 0; j < pt.pos.length / 3; j++, k++) {
        const x = pt.pos[j * 3];
        const y = pt.pos[j * 3 + 1];
        const z = pt.pos[j * 3 + 2];
        const nx = pt.nor[j * 3] * sg;
        const ny = pt.nor[j * 3 + 1] * sg;
        const nz = pt.nor[j * 3 + 2] * sg;
        const key = `${Math.round(x * 500)},${Math.round(y * 500)},${Math.round(z * 500)},${Math.round(nx * 20)},${Math.round(ny * 20)},${Math.round(nz * 20)}`;
        let u = uniq.get(key);
        if (u === undefined) {
          u = up.length / 3;
          uniq.set(key, u);
          up.push(x, y, z);
          un.push(nx, ny, nz);
        }
        vmap[k] = u;
      }
    }
  }
  const uCount = up.length / 3;
  const VW = 1024;
  const VH = Math.max(1, Math.ceil(uCount / VW));
  const vp = new Float32Array(VW * VH * 4);
  const vn = new Float32Array(VW * VH * 4);
  for (let u = 0; u < uCount; u++) {
    vp.set([up[u * 3], up[u * 3 + 1], up[u * 3 + 2], 1], u * 4);
    vn.set([un[u * 3], un[u * 3 + 1], un[u * 3 + 2], 1], u * 4);
  }
  const vPosTex = new THREE.DataTexture(vp, VW, VH, THREE.RGBAFormat, THREE.FloatType);
  const vNorTex = new THREE.DataTexture(vn, VW, VH, THREE.RGBAFormat, THREE.FloatType);
  vPosTex.needsUpdate = vNorTex.needsUpdate = true;

  // ─ 빛이 부딪히는 장면 (모두 합친 삼각형 + 꼭짓점마다 반사색 · 빛남)
  let tCount = 0;
  for (const p of parts) tCount += p.pos.length / 3;
  const bp = new Float32Array(tCount * 3);
  const ba = new Float32Array(tCount * 4);
  const be = new Float32Array(tCount * 4);
  {
    let k = 0;
    for (const p of parts) {
      bp.set(p.pos, k * 3);
      for (let j = 0; j < p.pos.length / 3; j++) {
        ba.set([p.albedo.r, p.albedo.g, p.albedo.b, 1], (k + j) * 4);
        be.set([p.emit.r, p.emit.g, p.emit.b, 1], (k + j) * 4);
      }
      k += p.pos.length / 3;
    }
  }
  const bgeo = new THREE.BufferGeometry();
  bgeo.setAttribute('position', new THREE.BufferAttribute(bp, 3));
  const bvh = new MeshBVH(bgeo, { strategy: SAH, maxLeafTris: 6 });
  const bvhU = new MeshBVHUniformStruct();
  bvhU.updateFrom(bvh);
  const albedoTex = new FloatVertexAttributeTexture();
  albedoTex.updateFrom(new THREE.BufferAttribute(ba, 4));
  const emitTex = new FloatVertexAttributeTexture();
  emitTex.updateFrom(new THREE.BufferAttribute(be, 4));

  // ─ 빛: 매입등 전부 (천장 있을 때) · 햇빛 · 하늘
  const ceilings = true;
  const lamps = ceilings ? downlightSpots(data) : [];
  const ld = new Float32Array(Math.max(1, lamps.length) * 4);
  lamps.forEach((p, i) => ld.set([p.x, p.y - 0.02, p.z, 16], i * 4));
  const lightTex = new THREE.DataTexture(ld, Math.max(1, lamps.length), 1, THREE.RGBAFormat, THREE.FloatType);
  lightTex.needsUpdate = true;
  const sd = sunDir(data);
  const lin = (hex: string, k: number) => new THREE.Color(hex).multiplyScalar(k);
  const uniforms: Record<string, THREE.IUniform> = {
    bvh: { value: bvhU },
    albedoTex: { value: albedoTex },
    emitTex: { value: emitTex },
    gPos: { value: null },
    gNor: { value: null },
    prevTex: { value: null },
    lightTex: { value: lightTex },
    nLights: { value: lamps.length },
    spotCos: { value: Math.cos(PI / 2.6) },
    lightCol: { value: lin('#fff2e0', 1) },
    sunDir: { value: sd ?? new THREE.Vector3(0, 1, 0) },
    sunCol: { value: sd ? lin('#fff1dc', 2.6) : new THREE.Color(0, 0, 0) },
    skyTop: { value: lin('#cfe0f5', 1) },
    skyBot: { value: lin('#b9ad9c', 1) },
    skyExp: { value: 1.5 },
    skyI: { value: ceilings ? 0.35 : 0.8 },
    seed: { value: 0 },
    spp: { value: 1 },
  };
  const kq = quad(KERNEL, uniforms);
  const atlasJob = new Job(ATLAS, ATLAS, gTarget.textures[0], gTarget.textures[1]);
  const vertJob = vCount ? new Job(VW, VH, vPosTex, vNorTex) : null;
  const jobs = [atlasJob, ...(vertJob ? [vertJob] : [])];
  const prevRt = renderer.getRenderTarget();
  for (const j of jobs) {
    for (const t of [j.a, j.b]) {
      renderer.setRenderTarget(t);
      renderer.setClearColor(0x000000, 0);
      renderer.clear();
    }
  }
  renderer.setRenderTarget(prevRt);
  // 줄 단위로 나눠 한 번에 GPU 를 오래 붙잡지 않는다
  const ROWS = 128;
  const work = samples * (ATLAS / ROWS) + (vertJob ? samples : 0);
  let done = 0;
  try {
    for (let s = 0; s < samples; s++) {
      for (const j of jobs) {
        uniforms.gPos.value = j.gPos;
        uniforms.gNor.value = j.gNor;
        const rows = j === atlasJob ? ROWS : j.h;
        for (let y = 0; y < j.h; y += rows) {
          if (o.signal?.aborted) throw new DOMException('aborted', 'AbortError');
          uniforms.prevTex.value = j.a.texture;
          uniforms.seed.value = s * 7919 + y;
          const prev = renderer.getRenderTarget();
          // 같은 줄을 b 에 쓰고 a 와 맞바꾸면 다른 줄이 옛 값이 된다 → 이번 줄만 b 에 쓰고 a 로 되복사
          j.b.scissor.set(0, y, j.w, Math.min(rows, j.h - y));
          j.b.scissorTest = true;
          renderer.setRenderTarget(j.b);
          kq.render(renderer);
          j.b.scissorTest = false;
          copyRows(renderer, j.b, j.a, y, Math.min(rows, j.h - y));
          renderer.setRenderTarget(prev);
          done++;
          if (done % 2 === 0) {
            o.onProgress?.(Math.min(0.97, done / work));
            await frame();
          }
        }
      }
    }
    // ─ 평균 → 펴기 → 여백 채우기
    const out = finishAtlas(renderer, atlasJob);
    const uVals = vertJob ? readVerts(renderer, vertJob, uCount) : null;
    const vertVals = uVals ? new Float32Array(vCount * 3) : null;
    if (uVals && vertVals)
      for (let k = 0; k < vCount; k++) {
        const u = vmap[k] * 3;
        vertVals[k * 3] = uVals[u];
        vertVals[k * 3 + 1] = uVals[u + 1];
        vertVals[k * 3 + 2] = uVals[u + 2];
      }
    o.onProgress?.(1);
    const ms = performance.now() - t0;
    // ─ 장면에 달 값 (메쉬마다 서명으로 찾아 단다: 고르기만 바뀌어 다시 지은 같은 장면에도 다시 달 수 있게)
    const outRt = (out as THREE.Texture & { __rt?: THREE.WebGLRenderTarget }).__rt!;
    const store = new Map<string, { mode: 'map' | 'vert'; data: Float32Array }[]>();
    {
      let vk = 0;
      parts.forEach((pt, i) => {
        if (pt.mode === 'occ') return;
        const n = pt.pos.length / 3;
        const data = pt.mode === 'map' ? uvOf.get(i)! : vertVals!.slice(vk * 3, (vk + n) * 3);
        if (pt.mode === 'vert') vk += n;
        const k = sig(pt);
        let l = store.get(k);
        if (!l) store.set(k, (l = []));
        l.push({ mode: pt.mode, data });
      });
    }
    let applied: { mesh: THREE.Mesh; geo: THREE.BufferGeometry; mat: THREE.Material | THREE.Material[] }[] = [];
    const detach = () => {
      for (const a of applied) {
        (a.mesh.material as THREE.Material).dispose();
        a.mesh.geometry.dispose();
        a.mesh.geometry = a.geo;
        a.mesh.material = a.mat;
      }
      applied = [];
    };
    const bake: LightBake = {
      ms,
      applyTo: (root) => {
        detach();
        const now = collect(root);
        const used = new Map<string, number>();
        const plan: { pt: Part; mode: 'map' | 'vert'; data: Float32Array }[] = [];
        for (const pt of now) {
          if (pt.mode === 'occ') continue;
          const k = sig(pt);
          const at = used.get(k) ?? 0;
          const hit = store.get(k)?.[at];
          if (!hit || hit.mode !== pt.mode) return false;
          used.set(k, at + 1);
          plan.push({ pt, mode: hit.mode, data: hit.data });
        }
        for (const { pt, mode, data } of plan) {
          const mesh = pt.mesh;
          const src = mesh.geometry;
          const geo = src.index ? src.toNonIndexed() : src.clone();
          geo.setAttribute(mode === 'map' ? 'uv1' : 'lmc', new THREE.BufferAttribute(data, mode === 'map' ? 2 : 3));
          const m0 = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial;
          const m = m0.clone();
          if (mode === 'map') {
            m.lightMap = out;
            m.lightMapIntensity = LIGHT_SCALE;
          }
          bakedShader(m, mode === 'vert');
          applied.push({ mesh, geo: src, mat: mesh.material });
          mesh.geometry = geo;
          mesh.material = m;
        }
        return true;
      },
      detach,
      dispose: () => {
        detach();
        outRt.dispose();
      },
    };
    return bake;
  } finally {
    kq.dispose();
    (kq.material as THREE.Material).dispose();
    for (const j of jobs) j.dispose();
    gTarget.dispose();
    vPosTex.dispose();
    vNorTex.dispose();
    lightTex.dispose();
    albedoTex.dispose();
    emitTex.dispose();
    bvhU.dispose();
    bgeo.dispose();
  }
}

const copyQuad = { q: null as FullScreenQuad | null };
function copyRows(renderer: THREE.WebGLRenderer, from: THREE.WebGLRenderTarget, to: THREE.WebGLRenderTarget, y: number, h: number) {
  if (!copyQuad.q) copyQuad.q = quad('precision highp float; uniform sampler2D src; in vec2 vUv; out vec4 outColor; void main() { outColor = texelFetch(src, ivec2(gl_FragCoord.xy), 0); }', { src: { value: null } });
  (copyQuad.q.material as THREE.ShaderMaterial).uniforms.src.value = from.texture;
  to.scissor.set(0, y, to.width, h);
  to.scissorTest = true;
  renderer.setRenderTarget(to);
  copyQuad.q.render(renderer);
  to.scissorTest = false;
}

/** 누적 → 평균 → 가장자리 살려 세 번 펴기 → 여백 채우기. 결과는 라이트맵(선형 보간) 텍스처 */
function finishAtlas(renderer: THREE.WebGLRenderer, j: Job): THREE.Texture {
  const prev = renderer.getRenderTarget();
  const r = quad(RESOLVE, { src: { value: j.a.texture }, gNor: { value: j.gNor } });
  renderer.setRenderTarget(j.b);
  r.render(renderer);
  let src = j.b;
  let dst = j.a;
  const f = quad(FILTER, { src: { value: null }, gPos: { value: j.gPos }, gNor: { value: j.gNor }, step: { value: 1 }, sigP: { value: 0.12 } });
  const fu = (f.material as THREE.ShaderMaterial).uniforms;
  for (const st of [1, 2, 4]) {
    fu.src.value = src.texture;
    fu.step.value = st;
    renderer.setRenderTarget(dst);
    f.render(renderer);
    [src, dst] = [dst, src];
  }
  // 펴기는 a 칸을 1 로 채우니 다시 '값 있음' 표시를 법선에서
  const mark = quad('precision highp float; uniform sampler2D src; uniform sampler2D gNor; in vec2 vUv; out vec4 outColor; void main() { ivec2 p = ivec2(gl_FragCoord.xy); outColor = vec4(texelFetch(src, p, 0).rgb, texelFetch(gNor, p, 0).w); }', { src: { value: src.texture }, gNor: { value: j.gNor } });
  renderer.setRenderTarget(dst);
  mark.render(renderer);
  [src, dst] = [dst, src];
  const d = quad(DILATE, { src: { value: null } });
  const du = (d.material as THREE.ShaderMaterial).uniforms;
  for (let i = 0; i < PAD + 2; i++) {
    du.src.value = src.texture;
    renderer.setRenderTarget(dst);
    d.render(renderer);
    [src, dst] = [dst, src];
  }
  // 결과를 반정밀 · 선형 보간 텍스처로 옮긴다 (j 는 굽기 끝나면 치운다)
  const out = new THREE.WebGLRenderTarget(j.w, j.h, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, generateMipmaps: false });
  const c = quad('precision highp float; uniform sampler2D src; in vec2 vUv; out vec4 outColor; void main() { outColor = vec4(texelFetch(src, ivec2(gl_FragCoord.xy), 0).rgb, 1.0); }', { src: { value: src.texture } });
  renderer.setRenderTarget(out);
  c.render(renderer);
  renderer.setRenderTarget(prev);
  for (const q of [r, f, mark, d, c]) {
    q.dispose();
    (q.material as THREE.Material).dispose();
  }
  const tex = out.texture as THREE.Texture & { __rt?: THREE.WebGLRenderTarget };
  tex.channel = 1;
  tex.__rt = out;
  return tex;
}

/** 꼭짓점 굽기 결과를 CPU 로 (꼭짓점마다 rgb) */
function readVerts(renderer: THREE.WebGLRenderer, j: Job, n: number) {
  const buf = new Float32Array(j.w * j.h * 4);
  renderer.readRenderTargetPixels(j.a, 0, 0, j.w, j.h, buf);
  const out = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const a = buf[i * 4 + 3] || 1;
    out[i * 3] = buf[i * 4] / a;
    out[i * 3 + 1] = buf[i * 4 + 1] / a;
    out[i * 3 + 2] = buf[i * 4 + 2] / a;
  }
  return out;
}

/**
 * 구운 빛으로만 밝히기: 실시간 등(햇빛 · 반구광)과 환경광의 퍼지는 빛은 빼고, 구운 조도(라이트맵 또는 꼭짓점 값) + 환경 반사만
 */
function bakedShader(m: THREE.MeshStandardMaterial, vert: boolean) {
  m.envMapIntensity = 0.6;
  m.onBeforeCompile = (sh) => {
    if (vert) {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 lmc;\nvarying vec3 vLmc;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLmc = lmc;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vLmc;');
    }
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <lights_fragment_begin>',
        `vec3 geometryPosition = - vViewPosition;
vec3 geometryNormal = normal;
vec3 geometryViewDir = ( isOrthographic ) ? vec3( 0, 0, 1 ) : normalize( vViewPosition );
vec3 geometryClearcoatNormal = vec3( 0.0 );
vec3 iblIrradiance = vec3( 0.0 );
vec3 irradiance = vec3( 0.0 );
vec3 radiance = vec3( 0.0 );
vec3 clearcoatRadiance = vec3( 0.0 );`,
      )
      .replace(
        '#include <lights_fragment_maps>',
        `#ifdef USE_LIGHTMAP
irradiance += texture2D( lightMap, vLightMapUv ).rgb * lightMapIntensity;
#endif
${vert ? `irradiance += vLmc * ${LIGHT_SCALE.toFixed(3)};` : ''}
#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );
#endif`,
      );
  };
  m.customProgramCacheKey = () => (vert ? 'baked-v' : 'baked-m');
  m.needsUpdate = true;
}
