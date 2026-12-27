'use client';

import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { DESIGN_FURNITURE, DESIGN_PATTERNS, inPoly, itemCenter, isDoorKind, ITEM_H_MAX, ITEM_H_MIN, ITEM_MAX, ITEM_MIN, itemFoot, labelPoint, roomOpenings, snapItem, type DesignData, type DesignFinish, type DesignItem } from '@the-besir/shared';
import { RELIEF, patternImage, plasterRelief, reliefOf, weaveRelief } from './design-tex';
import { disposeObject, furnitureModelsReady, furnitureObject, loadFurnitureModels } from './design-furniture';
import { bakeLight, type LightBake, type LightBakeOptions } from './design-light';
import { applyPbr, loadPbr, PATTERN_PBR, pbrReady, pbrSize } from './design-pbr';
import { downlightSpots, LiveHq } from './design-hq';
import { bakePano, panoSpot, panoSpotList, type BakeOptions } from './design-pano';
import { buildDoor } from './design-door';
import { setViewPose } from './design-view';
import { DesignMiniMap } from './design-minimap';
import { buildScenery, buildWindow } from './design-window';

export interface Design3DHandle {
  /** 지금 보이는 화면을 jpeg 로 */
  capture: () => Promise<Blob>;
  /** 카메라를 집 전체가 보이게 (위에서 / 비스듬히), 또는 방 안 눈높이(eye: 고른 방, 없으면 거실) */
  /** iso: 아이소메트릭(위에서 비스듬히, 1.2m 위를 잘라 집 안이 보이게). 방을 주면 그 방, 없으면 집 전체 */
  view: (mode: 'top' | 'angle' | 'eye' | 'walk' | 'iso', roomId?: string | null) => void;
  /** 걷기 보기(방 안에 서서 둘러보기) 중인지 */
  walking: () => boolean;
  /** 실사로 보기 켜기 · 끄기 (멈춰 있으면 그 자리에서 실사 계산이 점점 쌓인다) */
  live: (on: boolean) => void;
  /** 실사로 보기에서 지금까지 쌓인 계산 횟수 (꺼져 있거나 움직이는 중이면 0) */
  liveSamples: () => number;
  /** 방 하나의 360° 실사 굽기 (보이지 않는 캔버스에서, 화면은 그대로 쓸 수 있다). 자리(mm)와 그림 */
  /** at: 굽는 자리(mm, 없으면 그 방 첫 자리) */
  bake: (roomId: string, o?: BakeOptions, at?: { x: number; y: number }) => Promise<{ x: number; y: number; blob: Blob }>;
  /** 집 전체 빛 굽기 (라이트맵). 다 되면 바로 구운 빛으로 보이고, 걸린 시간(ms)을 돌려준다. 시안이 바뀌면 풀린다 */
  bakeLight: (o?: LightBakeOptions) => Promise<number>;
  /** 구운 빛 보이기 · 숨기기. 숨겨도 버리지 않아 다시 켜면 바로 보인다 */
  showLight: (on: boolean) => void;
  /** 지금 장면에 구운 빛이 달려 있나 */
  lightReady: () => boolean;
}

/** 미리 구운 360° 실사 (지금 시안과 지문이 같은 것만 넘긴다) */
export interface DesignPanoView {
  roomId: string;
  x: number;
  y: number;
  url: string;
}

const M = (mm: number) => mm / 1000;
const WALL_T = 80;
const LOW_WALL = 900;

/** 마감재 사진 캐시. 못 읽으면(CORS 등) null 로 남겨 무늬 · 색으로 그린다 */
const photoCache = new Map<string, THREE.Texture | null | Promise<THREE.Texture | null>>();
function loadPhoto(url: string): Promise<THREE.Texture | null> {
  const hit = photoCache.get(url);
  if (hit !== undefined) return Promise.resolve(hit);
  const loader = new THREE.TextureLoader();
  loader.setCrossOrigin('anonymous');
  const p = new Promise<THREE.Texture | null>((ok) =>
    loader.load(
      url,
      (t) => {
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.colorSpace = THREE.SRGBColorSpace;
        photoCache.set(url, t);
        ok(t);
      },
      undefined,
      () => {
        photoCache.set(url, null);
        ok(null);
      },
    ),
  );
  photoCache.set(url, p);
  return p;
}
/** 마감재 사진을 미리 다 받아 둔다 (맥미니 굽기 페이지: 사진이 다 붙은 장면으로 굽게) */
export function preloadPhotos(urls: string[]) {
  return Promise.all(urls.map(loadPhoto));
}
const canvasCache = new Map<HTMLCanvasElement, THREE.CanvasTexture>();
function canvasTex(c: HTMLCanvasElement) {
  let t = canvasCache.get(c);
  if (!t) {
    t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    canvasCache.set(c, t);
  }
  return t;
}
/** 요철(노멀 맵) 캔버스 → 텍스처 (색이 아니라 방향이라 색 공간 변환 없이) */
const normalCache = new Map<HTMLCanvasElement, THREE.CanvasTexture>();
function normalTex(c: HTMLCanvasElement) {
  let t = normalCache.get(c);
  if (!t) {
    t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.NoColorSpace;
    t.anisotropy = 4;
    normalCache.set(c, t);
  }
  return t;
}
/** 재질에 요철을 단다. repeat 는 색 무늬와 같게 (k: 세기) */
function setRelief(m: THREE.MeshStandardMaterial, c: HTMLCanvasElement | null, repeat: [number, number], k: number) {
  if (!c || k <= 0) return;
  const t = normalTex(c).clone();
  t.needsUpdate = true;
  t.repeat.set(repeat[0], repeat[1]);
  m.normalMap = t;
  m.normalScale.set(k, k);
  m.needsUpdate = true;
}
/** 천 씌운 가구 (몸통이 무늬 없는 색이면 패브릭 짜임) */
const FABRIC = new Set(['sofa', 'lsofa', 'bed', 'bedk', 'beds', 'curtain']);
/** 나무 가구 (몸통이 무늬 없는 색이면 오크 결) */
const WOODY = new Set(['table', 'roundtable', 'bench', 'stool', 'desk', 'tv', 'nightstand', 'wallshelf', 'coffee', 'sidetable']);

/**
 * 3D 보기: 방(다각형)마다 바닥 · 천장(아래에서만 보임) · 벽(변마다 방 안쪽으로 얇게, 문 · 창 자리는 비우고 위아래만),
 * 창에는 유리, 문에는 문짝, 가구 상자. 무늬는 마감재 사진 → 없으면 그린 무늬(나무 · 타일 · 대리석 …) → 색.
 * 낮은 벽(lowWalls)이면 벽을 90cm 로 잘라 집 안이 위에서 보이게. 방 · 문 · 가구를 누르면 onPick.
 */
export const Design3D = forwardRef<
  Design3DHandle,
  {
    data: DesignData;
    photos: Record<string, string | null>;
    selected: string | null;
    lowWalls: boolean;
    onPick: (id: string | null) => void;
    /** 주면 가구를 3D 에서 끌어 옮길 수 있다 (x · y 는 돌린 뒤 사각형의 왼쪽 위, mm) */
    onItemMove?: (id: string, x: number, y: number) => void;
    /** 주면 고른 가구에 손잡이(폭 · 깊이 · 높이)가 생겨 3D 에서 바로 크기를 바꾼다 */
    onItemResize?: (it: DesignItem) => void;
    height?: number | string;
    /** 방마다 미리 구운 360° 실사: 그 자리에 서면 계산 없이 바로 보인다 */
    panos?: DesignPanoView[];
    /** 걷기 중 멈춰 선 자리(mm)가 바뀔 때 (걷기가 아니거나 옮기는 중이면 null). 그 자리부터 먼저 굽게 */
    onStand?: (p: { x: number; y: number } | null) => void;
    /** 구운 빛이 장면과 맞지 않아 버려졌을 때 (다시 구워야 한다) */
    onLightLost?: () => void;
  }
>(function Design3D({ data, photos, selected, lowWalls, onPick, onItemMove, onItemResize, height = 520, panos = [], onStand, onLightLost }, ref) {
  const host = useRef<HTMLDivElement>(null);
  const st = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    group: THREE.Group;
    raf: number;
    fitted: boolean;
    items: Map<string, { obj: THREE.Object3D; body: THREE.Material }>;
    label: THREE.Object3D | null;
    paused: boolean;
    walk: Walk | null;
    live: LiveHq | null;
    /** 방마다 360° 자리 (m) */
    spots: { roomId: string; x: number; z: number }[];
    /** 지금 보여 주는 360° (없으면 null) */
    pano: THREE.Texture | null;
    /** 문 경첩 축 (열고 닫기) */
    doors: Map<string, { set: (e: number) => void }>;
    /** 아이소메트릭 보기 중 (그릴 때만 보이는 것을 바꾼다 — 360° 굽기는 따로 그려서 영향 없음) */
    iso: boolean;
    /** 아이소메트릭으로 보는 방 (null 이면 집 전체) */
    isoRoom: string | null;
    /** 바깥 경치 · 360° 자리 원 (아이소메트릭에서 숨김) */
    outdoor: THREE.Object3D[];
    /** 구운 빛 (없으면 평소 실시간 빛) */
    lightBake?: LightBake | null;
    /** 구운 빛이 지금 장면에 달려 있나 (모양을 고치면 떼어 두고, 되돌려 같은 모양이 되면 다시 단다) */
    lightOn?: boolean;
    /** 사람이 '일반'으로 보는 중 (구운 빛은 그대로 두고 떼어만 둔다) */
    lightHide?: boolean;
    /** 구울 때의 모양 */
    lightKey?: string;
  } | null>(null);
  /** 문마다 열림 (open: 목표, a: 0 닫힘 ~ 1 열림). 다시 지어도 그대로 */
  const doorState = useRef(new Map<string, { open: boolean; a: number }>());
  const panosRef = useRef(panos);
  panosRef.current = panos;
  const onStandRef = useRef(onStand);
  onStandRef.current = onStand;
  const lightLostRef = useRef(onLightLost);
  lightLostRef.current = onLightLost;
  const [atPano, setAtPano] = useState(false);
  // 로드뷰 화살표 틀 · 누르면 그 이웃 자리로 (장면 쪽에서 채운다)
  const navRef = useRef<HTMLDivElement>(null);
  /** '위에서 보기'에서 가리킨 방 · 가구 이름 */
  const tipRef = useRef<HTMLDivElement>(null);
  const navGo = useRef<((i: number) => void) | null>(null);
  const [liveN, setLiveN] = useState<number | null>(null);
  const [walking, setWalking] = useState(false);
  // 실제 가구 모델 · 재질 사진을 받으면 다시 짓는다. 360° 굽기는 그걸로 지은 장면을 기다린다
  const [modelsOn, setModelsOn] = useState(furnitureModelsReady() && pbrReady());
  const builtModels = useRef(false);
  useEffect(() => {
    let alive = true;
    void Promise.all([loadFurnitureModels(), loadPbr()]).then(() => alive && setModelsOn(true));
    return () => {
      alive = false;
    };
  }, []);
  const pickRef = useRef(onPick);
  pickRef.current = onPick;
  const moveRef = useRef(onItemMove);
  moveRef.current = onItemMove;
  const resizeRef = useRef(onItemResize);
  resizeRef.current = onItemResize;
  const dataRef = useRef(data);
  dataRef.current = data;
  // 사람이 카메라를 아직 안 움직였으면, 화면 크기가 바뀔 때 다시 맞춘다
  const touched = useRef(false);

  // 장면 한 번 만들기
  useEffect(() => {
    const el = host.current!;
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    el.appendChild(renderer.domElement);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.touchAction = 'none';

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#eef0f2');
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    const camera = new THREE.PerspectiveCamera(45, 1, 0.05, 500);
    camera.position.set(8, 12, 14);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.maxPolarAngle = Math.PI / 2 - 0.02;

    scene.add(new THREE.HemisphereLight('#ffffff', '#b9b4aa', 0.6));
    const sun = new THREE.DirectionalLight('#fff6e8', 1.6);
    sun.position.set(6, 14, -8);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0004;
    sun.shadow.camera.left = sun.shadow.camera.bottom = -20;
    sun.shadow.camera.right = sun.shadow.camera.top = 20;
    scene.add(sun);
    scene.add(sun.target);

    const group = new THREE.Group();
    scene.add(group);

    const resize = () => {
      const w = el.clientWidth || 1;
      const h = el.clientHeight || 1;
      renderer.setSize(w, h, false);
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      camera.aspect = w / h;
      if (st.current?.walk) camera.fov = walkFov(camera.aspect);
      camera.updateProjectionMatrix();
      if (st.current && st.current.fitted && !touched.current) fit(st.current, 'angle', dataRef.current);
    };
    controls.addEventListener('start', () => (touched.current = true));
    const ro = new ResizeObserver(resize);
    ro.observe(el);

    const s = { renderer, scene, camera, controls, group, raf: 0, fitted: false, items: new Map<string, { obj: THREE.Object3D; body: THREE.Material }>(), label: null as THREE.Object3D | null, paused: false, walk: null as Walk | null, live: null as LiveHq | null, spots: [] as { roomId: string; x: number; z: number }[], pano: null as THREE.Texture | null, doors: new Map<string, { set: (e: number) => void }>(), iso: false, isoRoom: null as string | null, outdoor: [] as THREE.Object3D[] };
    st.current = s;
    resize();
    // 360° 보기: 구운 그림을 배경으로만 그리는 장면
    const panoScene = new THREE.Scene();
    let lastAt = false;
    let lastStand = '';
    /** 걷기 중 지금 서 있는 곳이 구운 360° 자리면 그 그림 (불러오는 중이면 null) */
    const panoHere = (w: Walk | null) => {
      if (!w || w.anim) return null;
      // 구운 그림은 문이 닫힌 모습이라 연 문이 있으면 실사 계산으로
      for (const d of doorState.current.values()) if (d.a > 0) return null;
      const p = panosRef.current.find((q) => Math.hypot(w.x - M(q.x), w.z - M(q.y)) < 0.03);
      if (!p) return null;
      const t = photoCache.get(p.url);
      if (t === undefined) void loadPhoto(p.url);
      if (!t || t instanceof Promise) return null;
      t.mapping = THREE.EquirectangularReflectionMapping;
      t.wrapS = THREE.RepeatWrapping;
      t.wrapT = THREE.ClampToEdgeWrapping;
      return t;
    };
    const toggleDoor = (id: string) => {
      const d = doorState.current.get(id) ?? { open: false, a: 0 };
      d.open = !d.open;
      doorState.current.set(id, d);
    };
    /** 로드뷰식: 자리에서 자리로 미끄러지듯 옮긴다 (가는 동안만 평소 3D, 닿으면 구운 360°) */
    const goTo = (q: { x: number; z: number }) => {
      const w = s.walk;
      if (!w) return;
      const dist = Math.hypot(q.x - w.x, q.z - w.z);
      if (dist < 0.03) return;
      w.anim = { fx: w.x, fz: w.z, tx: q.x, tz: q.z, t0: performance.now(), ms: Math.min(900, 250 + dist * 180) };
    };
    /** 점 가까운 자리 (벽 너머는 벽을 지나지 않는 자리를 먼저) */
    const nearestSpot = (x: number, z: number) => {
      const w = s.walk;
      const list = [...s.spots].sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z));
      return (w && list.find((q) => passable(w.x, w.z, q.x, q.z, dataRef.current) || roomIdx(q.x, q.z, dataRef.current) === roomIdx(x, z, dataRef.current))) ?? list[0];
    };
    /**
     * 지금 자리에서 갈 수 있는 이웃 자리 (화살표): 가까운 순서로, 이미 고른 쪽과 40° 이상 벌어진 것만 (최대 8개 · 3.5m 까지).
     * 벽을 지나는 자리는 빼고, 자리가 바뀔 때만 다시 센다
     */
    let navAt = '';
    let nav: { x: number; z: number; a: number }[] = [];
    const neighbors = (w: Walk) => {
      const key = `${w.x.toFixed(3)},${w.z.toFixed(3)},${s.spots.length}`;
      if (key === navAt) return nav;
      navAt = key;
      const list = s.spots
        .map((q) => ({ x: q.x, z: q.z, d: Math.hypot(q.x - w.x, q.z - w.z), a: Math.atan2(q.x - w.x, q.z - w.z) }))
        .filter((q) => q.d > 0.3 && q.d < 3.5)
        .sort((p, q) => p.d - q.d);
      const out: { x: number; z: number; a: number }[] = [];
      for (const q of list) {
        if (out.length >= 8) break;
        if (out.some((o) => Math.abs(Math.atan2(Math.sin(o.a - q.a), Math.cos(o.a - q.a))) < (40 * Math.PI) / 180)) continue;
        if (!passable(w.x, w.z, q.x, q.z, dataRef.current)) continue;
        out.push(q);
      }
      return (nav = out);
    };
    /** 화살표 그리기: 바라보는 쪽 기준 각도로 돌려 놓는다 (DOM 을 직접, 매 장면마다 상태를 바꾸지 않게) */
    const drawNav = (w: Walk | null) => {
      const box = navRef.current;
      if (!box) return;
      const show = !!w && !w.anim;
      box.style.display = show ? '' : 'none';
      if (!w || !show) return;
      const list = neighbors(w);
      const btns = box.querySelectorAll<HTMLButtonElement>('button');
      btns.forEach((b, i) => {
        const q = list[i];
        b.style.display = q ? '' : 'none';
        if (!q) return;
        // 앞 = (−sin yaw, −cos yaw). 화면에서 위가 앞, 시계 방향 각
        const rel = Math.atan2(Math.sin(q.a - (w.yaw + Math.PI)), Math.cos(q.a - (w.yaw + Math.PI)));
        b.style.transform = `translate(-50%, -50%) rotate(${-rel}rad) translateY(-62px)`;
      });
    };
    navGo.current = (i: number) => {
      const q = nav[i];
      if (q) goTo(q);
    };
    const keys = new Set<string>();
    const look3 = new THREE.Vector3();
    let last = performance.now();
    const loop = () => {
      const now = performance.now();
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      // 고화질 렌더 중에는 그 그림이 화면에 남아 있게 평소 그리기를 멈춘다
      if (!s.paused) {
        const w = s.walk;
        if (w) {
          // ← → 로 돌기. 옮겨 가기는 화살표 · 바닥 누르기로만 (로드뷰처럼 자리에서 자리로)
          const turn = (keys.has('arrowleft') ? 1 : 0) - (keys.has('arrowright') ? 1 : 0);
          w.yaw += turn * 1.6 * dt;
          if (w.anim) {
            const t = Math.min(1, (now - w.anim.t0) / w.anim.ms);
            const e = t * (2 - t);
            w.x = w.anim.fx + (w.anim.tx - w.anim.fx) * e;
            w.z = w.anim.fz + (w.anim.tz - w.anim.fz) * e;
            if (t >= 1) w.anim = null;
          }
          camera.position.set(w.x, EYE, w.z);
          camera.rotation.set(w.pitch, w.yaw, 0, 'YXZ');
        } else controls.update();
        // 문 열고 닫기 (0.6초)
        let swung = false;
        for (const [id, d] of doorState.current) {
          const goal = d.open ? 1 : 0;
          if (d.a === goal) continue;
          d.a = goal > d.a ? Math.min(1, d.a + dt / 0.6) : Math.max(0, d.a - dt / 0.6);
          const dd = s.doors.get(id);
          if (dd) dd.set(d.a * d.a * (3 - 2 * d.a));
          swung = true;
          // 다 열리거나 닫히면 실사 계산이 바뀐 장면을 다시 읽게
          if (d.a === goal) s.live?.update(dataRef.current, true);
        }
        if (swung && s.live) s.live.update(dataRef.current, true);
        const pano = panoHere(w);
        s.pano = pano;
        if (pano) {
          // 구운 360°: 계산 없이 그대로 (이미 색 보정된 그림이라 톤 매핑은 끈다)
          panoScene.background = pano;
          const tm = renderer.toneMapping;
          renderer.toneMapping = THREE.NoToneMapping;
          renderer.render(panoScene, camera);
          renderer.toneMapping = tm;
        } else if (s.live) s.live.frame(now);
        else if (s.iso) isoFrame(s, dataRef.current, renderer, scene, camera, controls.target);
        else renderer.render(scene, camera);
        if (!!pano !== lastAt) setAtPano((lastAt = !!pano));
        const stand = w && !w.anim ? `${Math.round(w.x * 1000)},${Math.round(w.z * 1000)}` : '';
        if (stand !== lastStand) {
          lastStand = stand;
          onStandRef.current?.(w && !w.anim ? { x: Math.round(w.x * 1000), y: Math.round(w.z * 1000) } : null);
        }
        drawNav(w);
        // 평면도 부채꼴: 카메라 자리 · 바라보는 쪽 · 가로 화각 (3D x · z = 평면 x · y)
        camera.getWorldDirection(look3);
        const hl = Math.hypot(look3.x, look3.z);
        setViewPose({
          x: Math.round(camera.position.x * 1000),
          y: Math.round(camera.position.z * 1000),
          dx: hl > 0.12 ? look3.x / hl : 0,
          dy: hl > 0.12 ? look3.z / hl : 0,
          fov: 2 * Math.atan(Math.tan((camera.fov * Math.PI) / 360) * camera.aspect),
          walking: !!w,
        });
      }
      s.raf = requestAnimationFrame(loop);
    };
    loop();

    // 누르기(끌지 않은 짧은 누름)로 고르기. 가구를 누른 채 끌면 바닥 위로 옮긴다 (벽 가까이면 붙는다)
    let down: { x: number; y: number } | null = null;
    let drag: { id: string; obj: THREE.Object3D; off: THREE.Vector3; fw: number; fd: number; x: number; y: number; moved: boolean } | null = null;
    // 손잡이로 크기 바꾸기: 반대쪽 변(fixed)은 그대로, 끄는 동안 그 가구만 다시 짓는다
    let size: { axis: 'w' | 'd' | 'h'; orig: DesignItem; cur: DesignItem; fixed: THREE.Vector3; dir: THREE.Vector3; plane: THREE.Plane; lift: number; moved: boolean } | null = null;
    const ray = new THREE.Raycaster();
    const floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const aim = (e: PointerEvent) => {
      const r = renderer.domElement.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
    };
    /**
     * '위에서 보기'에서 가리킨 것. 눈에 보이는 것만 친다 (1.2m 위로 자른 벽 · 숨긴 방은 안 눌린다).
     * 집 전체: 그 자리의 방. 방 하나: 그 방 안 가구.
     */
    const isoTarget = (e: PointerEvent): { id: string; tip: string } | null => {
      aim(e);
      const d = dataRef.current;
      const roomOf = (it: DesignItem) => d.rooms.find((x) => inPoly(itemCenter(it), x.pts));
      for (const h of ray.intersectObjects(group.children, true)) {
        const id = h.object.userData.pick as string | undefined;
        if (!id) continue;
        const it = d.items.find((i) => i.id === id);
        if (s.isoRoom) {
          if (it && roomOf(it)?.id === s.isoRoom) return { id, tip: DESIGN_FURNITURE[it.kind].label };
          continue;
        }
        if (!it && h.point.y > 1.2) continue;
        const room = it ? roomOf(it) : (d.rooms.find((x) => x.id === id) ?? d.rooms.find((x) => roomOpenings(x, d.openings).some((o) => o.o.id === id)));
        if (room) return { id: room.id, tip: `${room.name}만 보기` };
      }
      return null;
    };
    const setTip = (e: PointerEvent | null, text = '') => {
      const el = tipRef.current;
      if (!el) return;
      el.style.display = e && text ? 'block' : 'none';
      if (!e || !text) return;
      const r = renderer.domElement.getBoundingClientRect();
      el.textContent = text;
      el.style.left = `${e.clientX - r.left + 14}px`;
      el.style.top = `${e.clientY - r.top + 14}px`;
    };
    const onLeave = () => setTip(null);
    let look: { x: number; y: number; yaw: number; pitch: number } | null = null;
    const onDown = (e: PointerEvent) => {
      down = { x: e.clientX, y: e.clientY };
      if (e.button !== 0) return;
      if (s.walk) {
        // 걷기 보기: 끌면 둘러보기 (로드뷰처럼 화면을 잡아 끄는 방향)
        look = { x: e.clientX, y: e.clientY, yaw: s.walk.yaw, pitch: s.walk.pitch };
        renderer.domElement.setPointerCapture(e.pointerId);
        return;
      }
      aim(e);
      const hits = ray.intersectObjects(group.children, true);
      // 손잡이가 가구 뒤에 있어도 먼저 잡힌다
      const hh = resizeRef.current ? hits.find((h) => h.object.userData.handle) : undefined;
      if (hh) {
        const axis = hh.object.userData.handle as 'w' | 'd' | 'h';
        const it = dataRef.current.items.find((i) => i.id === hh.object.userData.item);
        const ent = it ? s.items.get(it.id) : undefined;
        if (!it || !ent) return;
        const { ex, ez } = itemAxes(it.rot);
        const c = ent.obj.position.clone();
        const lift = DESIGN_FURNITURE[it.kind].lift / 1000;
        const hy = hh.object.getWorldPosition(new THREE.Vector3()).y;
        let plane: THREE.Plane;
        let dir = ex;
        let fixed = c.clone();
        if (axis === 'h') {
          const n = new THREE.Vector3(camera.position.x - c.x, 0, camera.position.z - c.z).normalize();
          plane = new THREE.Plane().setFromNormalAndCoplanarPoint(n, c);
        } else {
          dir = axis === 'w' ? ex : ez;
          fixed = c.clone().addScaledVector(dir, -M(axis === 'w' ? it.w : it.d) / 2);
          fixed.y = hy;
          plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -hy);
        }
        size = { axis, orig: it, cur: it, fixed, dir, plane, lift, moved: false };
        for (const o of group.children) if (o.userData.handle) o.visible = false;
        controls.enabled = false;
        renderer.domElement.setPointerCapture(e.pointerId);
        return;
      }
      if (!moveRef.current) return;
      const hit = hits.find((h) => h.object.userData.pick);
      const id = hit?.object.userData.pick as string | undefined;
      const it = id ? dataRef.current.items.find((i) => i.id === id) : undefined;
      const obj = id ? s.items.get(id)?.obj : undefined;
      const p = new THREE.Vector3();
      // 잡은 높이의 수평면 위로 움직인다 (높은 곳을 잡아도 커서를 따라오게)
      floor.constant = -(hit?.point.y ?? 0);
      if (!it || !obj || !ray.ray.intersectPlane(floor, p)) return;
      const fw = it.rot === 90 || it.rot === 270 ? it.d : it.w;
      const fd = it.rot === 90 || it.rot === 270 ? it.w : it.d;
      drag = { id: it.id, obj, off: new THREE.Vector3(obj.position.x - p.x, 0, obj.position.z - p.z), fw, fd, x: it.x, y: it.y, moved: false };
      controls.enabled = false;
      renderer.domElement.setPointerCapture(e.pointerId);
    };
    const onMove = (e: PointerEvent) => {
      if (s.walk) {
        if (look) {
          s.walk.yaw = look.yaw + (e.clientX - look.x) * 0.0032;
          s.walk.pitch = Math.max(-1.2, Math.min(1.2, look.pitch + (e.clientY - look.y) * 0.0032));
          renderer.domElement.style.cursor = 'grabbing';
          return;
        }
        // 바닥 위면 손가락 (누르면 가까운 자리로)
        aim(e);
        const p = new THREE.Vector3();
        floor.constant = 0;
        const hit = ray.intersectObjects(group.children, true).find((h) => h.object.userData.pick);
        // 문 위면 손가락 (누르면 열고 닫기)
        renderer.domElement.style.cursor = hit?.object.userData.door ? 'pointer' : 'grab';
        const onItem = hit && (hit.object.userData.door || dataRef.current.items.some((i) => i.id === hit.object.userData.pick));
        const onFloor = !onItem && ray.ray.intersectPlane(floor, p) && (!hit || hit.distance >= p.distanceTo(ray.ray.origin) - 0.05);
        const tgt = onFloor && s.spots.length ? nearestSpot(p.x, p.z) : null;
        const ok = !!tgt && Math.hypot(tgt.x - s.walk.x, tgt.z - s.walk.z) > 0.03;
        renderer.domElement.style.cursor = onItem ? 'pointer' : ok ? 'pointer' : 'grab';
        return;
      }
      if (s.iso) {
        // 가리킨 것의 이름을 보여 주고, 누를 수 있는 곳만 손가락
        const t = e.buttons ? null : isoTarget(e);
        setTip(t ? e : null, t?.tip);
        renderer.domElement.style.cursor = e.buttons ? 'grabbing' : t ? 'pointer' : 'grab';
        return;
      }
      if (size && down) {
        aim(e);
        const p = new THREE.Vector3();
        if (!ray.ray.intersectPlane(size.plane, p)) return;
        size.moved = true;
        const o = size.orig;
        let next: DesignItem;
        if (size.axis === 'h') next = { ...o, h: Math.min(ITEM_H_MAX, Math.max(ITEM_H_MIN, Math.round(((p.y - size.lift) * 1000) / 10) * 10)) };
        else {
          const mm = Math.min(ITEM_MAX, Math.max(ITEM_MIN, Math.round((p.clone().sub(size.fixed).dot(size.dir) * 1000) / 10) * 10));
          const c = size.fixed.clone().addScaledVector(size.dir, M(mm) / 2);
          const n = { ...o, [size.axis]: mm };
          const { fw, fd } = itemFoot(n);
          next = { ...n, x: Math.round(c.x * 1000 - fw / 2), y: Math.round(c.z * 1000 - fd / 2) };
        }
        if (next.w === size.cur.w && next.d === size.cur.d && next.h === size.cur.h) return;
        size.cur = next;
        const ent = s.items.get(o.id);
        if (ent) {
          group.remove(ent.obj);
          disposeObject(ent.obj, new Set([ent.body]));
          ent.obj = furnitureObject(next, ent.body, true);
          group.add(ent.obj);
        }
        setLabel(s, next);
        renderer.domElement.style.cursor = size.axis === 'h' ? 'ns-resize' : 'ew-resize';
        return;
      }
      if (!drag || !down) return;
      if (!drag.moved && Math.hypot(e.clientX - down.x, e.clientY - down.y) <= 5) return;
      drag.moved = true;
      aim(e);
      const p = new THREE.Vector3();
      if (!ray.ray.intersectPlane(floor, p)) return;
      const it = dataRef.current.items.find((i) => i.id === drag!.id);
      if (!it) return;
      const cx = (p.x + drag.off.x) * 1000;
      const cz = (p.z + drag.off.z) * 1000;
      const q = snapItem({ ...it, x: Math.round((cx - drag.fw / 2) / 10) * 10, y: Math.round((cz - drag.fd / 2) / 10) * 10 }, dataRef.current.rooms);
      drag.x = q.x;
      drag.y = q.y;
      drag.obj.position.x = M(q.x + drag.fw / 2);
      drag.obj.position.z = M(q.y + drag.fd / 2);
      // 치수 글자는 따라오고, 손잡이는 놓을 때 다시 그린다
      if (s.label?.userData.item === drag.id) s.label.position.set(drag.obj.position.x, s.label.position.y, drag.obj.position.z);
      for (const o of group.children) if (o.userData.handle) o.visible = false;
      renderer.domElement.style.cursor = 'grabbing';
    };
    const onUp = (e: PointerEvent) => {
      if (s.walk) {
        const l = look;
        look = null;
        renderer.domElement.style.cursor = 'grab';
        if (!l || Math.hypot(e.clientX - l.x, e.clientY - l.y) > 5) return;
        // 짧게 누름: 가구면 고르기, 바닥이면 그 자리로 걸어가기
        aim(e);
        const hit = ray.intersectObjects(group.children, true).find((h) => h.object.userData.pick);
        const id = hit?.object.userData.pick as string | undefined;
        // 문(손잡이 · 문짝)을 누르면 열고 닫기
        const door = hit?.object.userData.door as string | undefined;
        if (door) return toggleDoor(door);
        if (id && dataRef.current.items.some((i) => i.id === id)) return pickRef.current(id);
        const p = new THREE.Vector3();
        floor.constant = 0;
        const onFloor = ray.ray.intersectPlane(floor, p) && (!hit || hit.distance >= p.distanceTo(ray.ray.origin) - 0.05);
        // 로드뷰식: 누른 곳에서 가장 가까운 360° 자리로 간다 (자리 밖에는 서지 않는다)
        if (onFloor && s.spots.length) goTo(nearestSpot(p.x, p.z));
        return;
      }
      if (size) {
        const z = size;
        size = null;
        controls.enabled = true;
        renderer.domElement.style.cursor = '';
        for (const o of group.children) if (o.userData.handle) o.visible = true;
        if (z.moved) resizeRef.current?.(z.cur);
        return;
      }
      const d = drag;
      drag = null;
      controls.enabled = true;
      renderer.domElement.style.cursor = '';
      if (d?.moved) {
        moveRef.current?.(d.id, d.x, d.y);
        pickRef.current(d.id);
        return;
      }
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return;
      if (s.iso) {
        // 빈 곳은 아무 일도 없다 (집 전체로는 '집 전체' 단추 · Esc)
        const t = e.button === 0 ? isoTarget(e) : null;
        setTip(null);
        if (t) pickRef.current(t.id);
        return;
      }
      aim(e);
      const hit = ray.intersectObjects(group.children, true).find((h) => h.object.userData.pick);
      // 문 손잡이를 누르면 열고 닫기
      if (hit?.object.userData.doorHandle) return toggleDoor(hit.object.userData.door as string);
      pickRef.current((hit?.object.userData.pick as string) ?? null);
    };
    const typing = (e: KeyboardEvent) => {
      const t = (e.target as HTMLElement | null)?.tagName;
      return t === 'INPUT' || t === 'TEXTAREA' || t === 'SELECT';
    };
    const onKey = (e: KeyboardEvent) => {
      if (!s.walk || typing(e) || e.metaKey || e.ctrlKey) return;
      const k = keyName(e);
      if (!k) return;
      e.preventDefault();
      keys.add(k);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      const k = keyName(e);
      if (k) keys.delete(k);
    };
    const onBlur = () => keys.clear();
    renderer.domElement.addEventListener('pointerdown', onDown);
    renderer.domElement.addEventListener('pointermove', onMove);
    renderer.domElement.addEventListener('pointerup', onUp);
    renderer.domElement.addEventListener('pointerleave', onLeave);
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);

    // 실사로 보기: 계산 횟수 표시 (0.4초마다)
    const liveTick = setInterval(() => setLiveN(s.live ? Math.floor(s.live.samples) : null), 400);

    return () => {
      cancelAnimationFrame(s.raf);
      clearInterval(liveTick);
      s.live?.dispose();
      s.live = null;
      setViewPose(null);
      ro.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onDown);
      renderer.domElement.removeEventListener('pointermove', onMove);
      renderer.domElement.removeEventListener('pointerup', onUp);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      navGo.current = null;
      controls.dispose();
      disposeGroup(group);
      pmrem.dispose();
      renderer.dispose();
      el.removeChild(renderer.domElement);
      st.current = null;
    };
  }, []);

  // 구운 360° 는 미리 불러 둔다 (그 자리에 서자마자 보이게)
  useEffect(() => {
    for (const p of panos) void loadPhoto(p.url);
  }, [panos]);

  // 평면이 바뀔 때마다 다시 짓기
  useEffect(() => {
    const s = st.current;
    if (!s) return;
    let alive = true;
    // 구운 빛은 떼어 두고 다시 지은 뒤 다시 단다 (고르기만 바뀌면 모양이 같아 그대로 맞는다)
    s.lightBake?.detach();
    disposeGroup(s.group);

    /** 면 재질: 면의 가로 · 세로(m) 를 알면 무늬를 실제 크기로 반복 */
    const mat = (f: DesignFinish, sizeM: [number, number], _sel = false, side: THREE.Side = THREE.FrontSide) => {
      const m = new THREE.MeshStandardMaterial({ color: f.color, roughness: 0.85, side });
      // 고른 방이라고 벽 · 바닥에 색을 입히지 않는다 (마감 색이 달라 보인다). 고른 방은 작은 평면도가 알려 준다
      const pat = patternImage(f.pattern, f.color, f.tile);
      // 실제 재질 사진이 있는 무늬(마루 · 헤링본 · 콘크리트 · 벽지)는 사진 결 + 고른 색
      const pk = PATTERN_PBR[f.pattern];
      if (pk && pbrReady() && applyPbr(m, pk, f.color, [sizeM[0] / pbrSize(pk, f.tile), sizeM[1] / pbrSize(pk, f.tile)])) {
        // 다 달았다
      } else if (pat) {
        const t = canvasTex(pat.canvas).clone();
        t.needsUpdate = true;
        t.repeat.set(sizeM[0] / M(pat.mmX), sizeM[1] / M(pat.mmY));
        m.map = t;
        m.color = new THREE.Color('#ffffff');
        m.roughness = pat.roughness;
        setRelief(m, reliefOf(pat.canvas), [t.repeat.x, t.repeat.y], RELIEF[f.pattern]);
      } else setRelief(m, plasterRelief(), [sizeM[0] / 0.4, sizeM[1] / 0.4], RELIEF.plain);
      const url = f.materialId ? photos[f.materialId] : null;
      if (url)
        void loadPhoto(url).then((p) => {
          if (!alive || !p) return;
          const t = p.clone();
          t.needsUpdate = true;
          t.repeat.set(sizeM[0] / M(f.tile), sizeM[1] / M(f.tile));
          m.map = t;
          m.color = new THREE.Color('#ffffff');
          m.roughnessMap = null;
          m.roughness = 0.85;
          // 사진 밝기로 요철 (줄눈 · 결). 사진은 무늬보다 약하게
          const rel = p.image ? reliefOf(p.image as HTMLImageElement, 256) : null;
          if (rel) setRelief(m, rel, [t.repeat.x, t.repeat.y], Math.min(0.8, RELIEF[f.pattern] * 0.7 + 0.2));
          m.needsUpdate = true;
        });
      return m;
    };
    const add = (o: THREE.Mesh, pick?: string, shadow = true) => {
      o.castShadow = shadow;
      o.receiveShadow = true;
      if (pick) o.userData.pick = pick;
      s.group.add(o);
    };

    for (const r of data.rooms) {
      const sel = selected === r.id;
      // 바닥 · 천장: (x, −y) 로 그린 모양을 눕힌다 → 평면 y 가 3D z. uv 는 좌표(m) 그대로라 무늬 반복은 1m 기준
      const shape = new THREE.Shape(r.pts.map(([x, y]) => new THREE.Vector2(M(x), -M(y))));
      const fg = new THREE.ShapeGeometry(shape);
      const floor = new THREE.Mesh(fg, mat(r.floor, [1, 1], sel));
      floor.rotation.x = -Math.PI / 2;
      floor.position.y = 0.002;
      floor.userData.floorRoom = r.id;
      add(floor, r.id, false);
      if (!lowWalls) {
        const ceil = new THREE.Mesh(fg.clone(), mat(r.ceiling, [1, 1], false, THREE.BackSide));
        ceil.rotation.x = -Math.PI / 2;
        ceil.position.y = M(r.h);
        s.group.add(ceil);
      }
      // 벽: 변마다
      const H = lowWalls ? Math.min(r.h, LOW_WALL) : r.h;
      const ops = roomOpenings(r, data.openings);
      r.pts.forEach((a, i) => {
        const b = r.pts[(i + 1) % r.pts.length];
        const dx = b[0] - a[0];
        const dy = b[1] - a[1];
        const L = Math.hypot(dx, dy);
        if (L < 1) return;
        const ux = dx / L;
        const uy = dy / L;
        // 안쪽 법선 (넓이 양수 = 화면 시계 방향)
        const nx = -uy;
        const ny = ux;
        const box = (t0: number, t1: number, z0: number, z1: number, o: { f?: DesignFinish; pick: string; color?: string; thick?: number; glass?: boolean }) => {
          if (t1 - t0 < 5 || z1 - z0 < 5) return;
          const thick = o.thick ?? WALL_T;
          const len = t1 - t0;
          const mid = (t0 + t1) / 2;
          const geo = new THREE.BoxGeometry(M(len), M(z1 - z0), M(thick));
          const m = o.glass
            ? new THREE.MeshPhysicalMaterial({ color: '#cfe6f2', transparent: true, opacity: 0.28, roughness: 0.05, metalness: 0 })
            : o.f
              ? mat(o.f, [M(len), M(z1 - z0)], sel)
              : new THREE.MeshStandardMaterial({ color: o.color ?? '#ffffff', roughness: 0.6 });
          const mesh = new THREE.Mesh(geo, m);
          mesh.position.set(M(a[0] + ux * mid + nx * (thick / 2)), M((z0 + z1) / 2), M(a[1] + uy * mid + ny * (thick / 2)));
          mesh.rotation.y = Math.atan2(-uy, ux);
          // 아이소메트릭: 어느 방 벽인지 · 방 안쪽을 보는 방향 (안쪽 두 벽만 세우고 앞쪽 벽은 숨긴다)
          mesh.userData.wallRoom = r.id;
          mesh.userData.nIn = [nx, ny];
          add(mesh, o.pick, !o.glass);
        };
        // 이 변의 문 · 창 구간
        const cuts = ops
          .filter((x) => x.edge === i)
          .map((x) => ({ o: x.o, t0: Math.max(0, x.t - x.o.w / 2), t1: Math.min(L, x.t + x.o.w / 2) }))
          .sort((p, q) => p.t0 - q.t0);
        let at = 0;
        for (const c of cuts) {
          if (c.t0 > at) box(at, c.t0, 0, H, { f: r.wall, pick: r.id });
          const s0 = Math.max(at, c.t0);
          const sill = Math.min(H, c.o.sill);
          const top = Math.min(H, c.o.kind === 'opening' ? c.o.h : c.o.sill + c.o.h);
          box(s0, c.t1, 0, sill, { f: r.wall, pick: r.id });
          box(s0, c.t1, top, H, { f: r.wall, pick: r.id });
          // 창(창틀 · 두 겹 창짝 · 유리)은 벽마다가 아니라 창마다 한 번 아래에서 짓는다
          at = Math.max(at, c.t1);
        }
        if (at < L) box(at, L, 0, H, { f: r.wall, pick: r.id });
      });
    }
    // 문: 문틀 · 문선 · 패널 문짝 · 손잡이 · 경첩. 문짝은 경첩 축에 달려 열고 닫힌다 (열림 상태는 다시 지어도 그대로)
    s.doors.clear();
    for (const o of data.openings) {
      if (!isDoorKind(o.kind)) continue;
      const rh = Math.max(...data.rooms.map((r) => r.h), 2300);
      const top = Math.min(rh, o.sill + o.h);
      const d = buildDoor(o, data.rooms, { color: '#f2eee7', selected: selected === o.id, top });
      const st0 = doorState.current.get(o.id);
      if (st0) d.set(st0.a * st0.a * (3 - 2 * st0.a));
      for (const x of d.objs) x.userData.openingId = o.id;
      s.group.add(...d.objs);
      s.doors.set(o.id, { set: d.set });
    }
    // 창: 흰 PVC 창틀 + 안 · 밖 두 겹 미서기 창짝 + 유리 (+ 창대). 높이는 그 창이 있는 방들 중 낮은 천장에 맞춘다
    for (const o of data.openings) {
      if (o.kind !== 'window' && o.kind !== 'slide') continue;
      const H = Math.min(...data.rooms.filter((r) => roomOpenings(r, [o]).length).map((r) => r.h), 6000);
      for (const obj of buildWindow(o, data.rooms, { selected: selected === o.id, sill: Math.min(H, o.sill), top: Math.min(H, o.sill + o.h) })) {
        obj.userData.openingId = o.id;
        s.group.add(obj);
      }
    }
    // 바깥 경치 (하늘 · 산 · 아파트 단지 · 나무): 창 너머로 보이고, 실사에서는 바깥빛이 된다. 위에서 보는 낮은 벽 보기에는 안 둔다
    s.outdoor = lowWalls ? [] : buildScenery(data);
    for (const obj of s.outdoor) (obj.userData.isOutdoor = true), s.group.add(obj);
    // 천장 매입등 (천장이 있을 때). 아래를 보는 원판이라 위에서 내려다보면 안 보인다
    if (!lowWalls) {
      const glow = new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: new THREE.Color('#fff4e2'), emissiveIntensity: 2.5, side: THREE.FrontSide });
      const rimM = new THREE.MeshStandardMaterial({ color: '#efefef', roughness: 0.4 });
      for (const p of downlightSpots(data)) {
        const disc = new THREE.Mesh(new THREE.CircleGeometry(0.05, 28), glow);
        disc.rotation.x = Math.PI / 2;
        disc.position.set(p.x, p.y - 0.006, p.z);
        const rim = new THREE.Mesh(new THREE.RingGeometry(0.05, 0.068, 28), rimM);
        rim.rotation.x = Math.PI / 2;
        rim.position.set(p.x, p.y - 0.005, p.z);
        disc.userData.noBake = true;
        s.group.add(disc, rim);
      }
    }
    s.items.clear();
    for (const it of data.items) {
      // 몸통: 색 + 무늬(원목 등). 가구 면마다 크기가 달라 무늬는 1m 기준으로 반복
      const body = mat({ materialId: null, color: it.color, pattern: it.pattern, tile: DESIGN_PATTERNS[it.pattern].tile }, [0.6, 0.6]);
      body.roughness = Math.min(body.roughness, 0.7);
      if (FABRIC.has(it.kind) && it.pattern === 'plain') {
        // 천: 실제 마 짜임 사진 (없으면 그린 짜임 요철)
        body.roughness = 0.95;
        if (!applyPbr(body, 'fabric', it.color, [6, 6])) setRelief(body, weaveRelief(), [30, 30], 0.6);
      } else if (WOODY.has(it.kind) && it.pattern === 'plain') {
        // 원목 가구: 오크 무늬목 결 + 고른 색
        if (applyPbr(body, 'oak', it.color, [0.6 / pbrSize('oak', 0), 0.6 / pbrSize('oak', 0)])) body.roughness = 0.75;
      }
      const obj = furnitureObject(it, body, selected === it.id);
      obj.userData.itemId = it.id;
      s.group.add(obj);
      s.items.set(it.id, { obj, body });
    }
    // 고른 가구: 위에 치수 글자, 고칠 수 있으면 손잡이 (폭: 오른쪽 변 · 깊이: 앞면 · 높이: 위)
    s.label = null;
    const si = data.items.find((i) => i.id === selected);
    if (si) {
      setLabel(s, si);
      if (onItemResize) {
        const { ex, ez } = itemAxes(si.rot);
        const c = s.items.get(si.id)!.obj.position;
        const y = c.y + M(si.h) / 2;
        const spots: ['w' | 'd' | 'h', THREE.Vector3][] = [
          ['w', new THREE.Vector3(c.x, y, c.z).addScaledVector(ex, M(si.w) / 2)],
          ['d', new THREE.Vector3(c.x, y, c.z).addScaledVector(ez, M(si.d) / 2)],
          ['h', new THREE.Vector3(c.x, c.y + M(si.h) + 0.03, c.z)],
        ];
        for (const [axis, at] of spots) {
          const hm = new THREE.Mesh(
            new THREE.SphereGeometry(0.09, 20, 14),
            new THREE.MeshBasicMaterial({ color: axis === 'h' ? '#10b981' : '#47803e', depthTest: false, transparent: true, opacity: 0.95 }),
          );
          hm.position.copy(at);
          hm.renderOrder = 1000;
          hm.userData.handle = axis;
          hm.userData.item = si.id;
          // 손가락 · 마우스로 잡기 쉽게 보이지 않는 큰 공을 겹친다
          const grab = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 8), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
          grab.userData.handle = axis;
          grab.userData.item = si.id;
          hm.add(grab);
          s.group.add(hm);
        }
      }
    }
    if (!s.fitted && data.rooms.length) {
      s.fitted = true;
      fit(s, 'angle', data);
    }
    // 방마다 360° 자리 (1m 간격). 바닥에 표시는 없고, 걷기 보기 화살표가 이웃 자리를 가리킨다
    s.spots = panoSpotList(data).map((p) => ({ roomId: p.roomId, x: M(p.x), z: M(p.y) }));
    // 실사로 보기 중이면 바뀐 장면을 다음에 멈출 때 다시 읽는다
    s.live?.update(data, !lowWalls);
    builtModels.current = furnitureModelsReady() && pbrReady();
    // 구운 빛 다시 달기. 모양이 바뀌었으면(가구 · 방 · 문창을 고침) 떼어 두고 알린다.
    // 버리지는 않는다: 되돌리기로 구울 때와 같은 모양이 되면 다시 굽지 않고 그대로 단다
    if (s.lightBake) {
      const was = !!s.lightOn;
      const bake = s.lightBake;
      s.lightOn = (was || s.lightKey === shapeKey(data)) && doorsShut(s.doors, doorState.current, () => bake.applyTo(s.group));
      if (s.lightHide) bake.detach();
      s.renderer.toneMappingExposure = s.lightOn && !s.lightHide ? 0.78 : 1.05;
      if (was !== s.lightOn) lightLostRef.current?.();
    }
    return () => {
      alive = false;
    };
  }, [data, photos, selected, lowWalls, !!onItemResize, modelsOn]);

  useImperativeHandle(ref, () => ({
    capture: () =>
      new Promise<Blob>((ok, no) => {
        const s = st.current;
        if (!s) return no(new Error('3D 화면이 아직 없어요.'));
        // 보이는 그대로: 위에서 보기면 자른 모습으로
        if (s.iso) isoFrame(s, dataRef.current, s.renderer, s.scene, s.camera, s.controls.target);
        else s.renderer.render(s.scene, s.camera);
        try {
          s.renderer.domElement.toBlob((b) => (b ? ok(b) : no(new Error('캡처하지 못했어요.'))), 'image/jpeg', 0.9);
        } catch {
          no(new Error('캡처하지 못했어요. 마감재 사진을 읽지 못하는 브라우저 설정일 수 있어요.'));
        }
      }),
    walking: () => !!st.current?.walk,
    live: (on) => {
      const s = st.current;
      if (!s || s.paused) return;
      if (on && !s.live) s.live = new LiveHq(s, dataRef.current, !lowWalls);
      if (!on && s.live) {
        s.live.dispose();
        s.live = null;
      }
      setLiveN(s.live ? 0 : null);
    },
    liveSamples: () => (st.current?.live ? st.current.live.samples : 0),
    lightReady: () => !!st.current?.lightBake && !!st.current.lightOn,
    showLight: (on) => {
      const s = st.current;
      if (!s) return;
      s.lightHide = !on;
      const bake = s.lightBake;
      if (!bake || !s.lightOn) return;
      if (on) doorsShut(s.doors, doorState.current, () => bake.applyTo(s.group));
      else bake.detach();
      s.renderer.toneMappingExposure = on ? 0.78 : 1.05;
    },
    bakeLight: async (o) => {
      const s = st.current;
      if (!s) throw new Error('3D 가 아직 준비되지 않았어요.');
      if (s.lightBake) {
        s.lightBake.dispose();
        s.lightBake = null;
        s.lightOn = false;
      }
      // 가구 모델 · 재질 사진을 다 불러 장면을 다시 지은 뒤에 굽는다 (먼저 구우면 모델이 들어오며 버려진다)
      await Promise.all([loadFurnitureModels(), loadPbr()]);
      while (!builtModels.current) {
        if (o?.signal?.aborted) throw new DOMException('aborted', 'AbortError');
        await new Promise((r) => setTimeout(r, 100));
      }
      // 손잡이 · 글자는 빼고 굽는다 (collect 가 거른다)
      // 문은 닫힌 모습으로 굽는다 (모양은 부르자마자 읽으므로 바로 연 만큼 되돌린다)
      const key = shapeKey(dataRef.current);
      const b = await doorsShut(s.doors, doorState.current, () => bakeLight(s.renderer, s.group, dataRef.current, o));
      // 마지막 단계에서 멈췄으면 다 구워졌어도 달지 않는다
      if (o?.signal?.aborted) {
        b.dispose();
        throw new DOMException('aborted', 'AbortError');
      }
      // 굽는 동안 장면이 다시 지어졌으면 맞지 않는다 → 버리고 다시
      if (st.current !== s || !doorsShut(s.doors, doorState.current, () => b.applyTo(s.group))) {
        b.dispose();
        throw new Error('굽는 동안 장면이 바뀌었어요.');
      }
      s.lightBake = b;
      s.lightOn = true;
      s.lightHide = false;
      s.lightKey = key;
      // 구운 빛은 실사 계산과 같은 노출로
      s.renderer.toneMappingExposure = 0.78;
      return b.ms;
    },
    bake: async (roomId, o, at) => {
      const s = st.current;
      if (!s) throw new Error('3D 화면이 아직 없어요.');
      const d = dataRef.current;
      const r = d.rooms.find((x) => x.id === roomId);
      if (!r) throw new Error('방을 찾지 못했어요.');
      const spot = at ?? panoSpot(d, r);
      // 실제 가구 모델로 다시 지은 뒤에 굽는다 (안 그러면 조립 가구로 구운 그림이 지문은 같아 그대로 남는다)
      await loadFurnitureModels();
      for (let i = 0; i < 100 && !builtModels.current; i++) await new Promise((ok) => setTimeout(ok, 100));
      const blob = await bakePano(s.scene, d, spot, s.renderer, o);
      return { ...spot, blob };
    },
    view: (mode, roomId) => {
      touched.current = mode !== 'angle';
      if (!st.current) return;
      const s = st.current;
      s.iso = mode === 'iso';
      s.isoRoom = mode === 'iso' ? (roomId ?? null) : null;
      if (tipRef.current) tipRef.current.style.display = 'none';
      if (mode === 'walk') {
        s.walk = enterWalk(s.camera, data, roomId);
        s.controls.enabled = false;
        s.renderer.domElement.style.cursor = 'grab';
        setWalking(!!s.walk);
        return;
      }
      if (s.walk) {
        s.walk = null;
        s.controls.enabled = true;
        s.renderer.domElement.style.cursor = '';
        setWalking(false);
      }
      if (mode === 'eye') eye(st.current, data, roomId);
      else if (mode === 'iso') isoView(st.current, data, roomId);
      else fit(st.current, mode, data);
    },
  }));

  return (
    // height 가 '100%' 같은 글자면 바깥 틀도 그 높이를 받는다 (전체화면 스튜디오)
    <div style={{ position: 'relative', height: typeof height === 'string' ? height : undefined }}>
      <div ref={host} style={{ width: '100%', height, borderRadius: 12, overflow: 'hidden', background: '#eef0f2' }} />
      {atPano && (
        <div className="xs" style={{ position: 'absolute', right: 10, bottom: 10, padding: '6px 10px', borderRadius: 8, background: 'rgba(17, 24, 39, 0.7)', color: '#fff', pointerEvents: 'none' }}>
          360° 실사 · 끌어서 둘러보기
        </div>
      )}
      {!atPano && liveN !== null && (
        <div className="xs" style={{ position: 'absolute', right: 10, bottom: 10, padding: '6px 10px', borderRadius: 8, background: 'rgba(17, 24, 39, 0.7)', color: '#fff', pointerEvents: 'none' }}>
          {liveN > 0 ? `실사 계산 ${liveN}번${liveN >= 60 ? ' · 저장해도 좋아요' : ''}` : '멈추면 그 자리부터 실사로 그려요'}
        </div>
      )}
      <div ref={tipRef} style={{ display: 'none', position: 'absolute', zIndex: 5, padding: '4px 10px', borderRadius: 8, background: 'var(--cool-900)', color: 'var(--white)', font: 'var(--tb-label)', whiteSpace: 'nowrap', pointerEvents: 'none' }} />
      {walking && <DesignMiniMap data={data} />}
      {walking && (
        <div className="xs" style={{ position: 'absolute', left: 10, bottom: 10, padding: '6px 10px', borderRadius: 8, background: 'rgba(17, 24, 39, 0.7)', color: '#fff', pointerEvents: 'none', lineHeight: 1.5 }}>
          끌어서 둘러보기 · 화살표 누르면 그쪽으로 한 걸음
        </div>
      )}
      {walking && (
        // 로드뷰 화살표: 아래 가운데 눕힌 원판 위, 이웃 자리 쪽을 가리킨다 (각도는 그리기 고리에서 직접)
        <div ref={navRef} style={{ position: 'absolute', left: '50%', bottom: 18, width: 200, height: 200, marginLeft: -100, perspective: 420, pointerEvents: 'none' }}>
          <div style={{ position: 'absolute', inset: 0, transform: 'rotateX(58deg)', transformStyle: 'preserve-3d' }}>
            <div style={{ position: 'absolute', left: '50%', top: '50%', width: 84, height: 84, margin: -42, borderRadius: '50%', border: '2px solid rgba(255,255,255,0.55)', boxShadow: '0 0 0 1px rgba(0,0,0,0.15)' }} />
            {Array.from({ length: 8 }, (_, i) => (
              <button
                key={i}
                type="button"
                aria-label="그쪽으로 가기"
                onClick={() => navGo.current?.(i)}
                style={{ display: 'none', position: 'absolute', left: '50%', top: '50%', width: 58, height: 58, padding: 0, border: 0, background: 'transparent', cursor: 'pointer', pointerEvents: 'auto' }}
              >
                <svg viewBox="0 0 46 46" width="58" height="58" style={{ display: 'block', filter: 'drop-shadow(0 2px 3px rgba(0,0,0,0.45))' }}>
                  <path d="M23 6 L40 30 L30 30 L30 40 L16 40 L16 30 L6 30 Z" fill="#fff" stroke="rgba(17,24,39,0.35)" strokeWidth="1.5" strokeLinejoin="round" />
                </svg>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
});

/**
 * 걷기 키: ← → 로 돌기만 (옮겨 가기는 화살표 · 바닥 누르기). e.code 가 없는 옛 브라우저면 글자로
 */
const KEY_BY_CODE: Record<string, string> = { ArrowLeft: 'arrowleft', ArrowRight: 'arrowright' };
const KEY_BY_CHAR: Record<string, string> = { arrowleft: 'arrowleft', arrowright: 'arrowright' };
function keyName(e: KeyboardEvent) {
  return KEY_BY_CODE[e.code] ?? KEY_BY_CHAR[e.key.toLowerCase()] ?? null;
}

/** 구운 빛이 맞는지 가르는 모양 (이름 · 색 · 마감은 빼고 방 · 문창 · 가구의 자리와 크기) */
function shapeKey(d: DesignData) {
  return JSON.stringify([
    d.rooms.map((r) => [r.id, r.pts, r.h]),
    d.openings,
    d.items.map((i) => [i.id, i.kind, i.x, i.y, i.w, i.d, i.h, i.rot]),
  ]);
}
/** 문을 모두 닫은 모습에서 f 를 하고 연 만큼 되돌린다 (문을 열어 둔 것은 모양이 바뀐 것으로 치지 않는다) */
function doorsShut<T>(doors: Map<string, { set: (e: number) => void }>, state: Map<string, { a: number }>, f: () => T): T {
  for (const d of doors.values()) d.set(0);
  try {
    return f();
  } finally {
    for (const [id, d] of doors) {
      const a = state.get(id)?.a ?? 0;
      if (a > 0) d.set(a * a * (3 - 2 * a));
    }
  }
}

/** 걷기 보기 눈높이 m */
const EYE = 1.55;
interface Walk {
  x: number;
  z: number;
  yaw: number;
  pitch: number;
  anim: { fx: number; fz: number; tx: number; tz: number; t0: number; ms: number } | null;
}
/** 서 있을 수 있는 곳: 몸 둘레(30cm) 다섯 점이 모두 어느 방 안 */
function walkable(x: number, z: number, data: DesignData) {
  const r = 0.3;
  return [
    [x, z],
    [x + r, z],
    [x - r, z],
    [x, z + r],
    [x, z - r],
  ].every(([a, b]) => data.rooms.some((room) => inPoly([a * 1000, b * 1000], room.pts)));
}
/** 점이 든 방 번호 (없으면 -1) */
const roomIdx = (x: number, z: number, data: DesignData) => data.rooms.findIndex((r) => inPoly([x * 1000, z * 1000], r.pts));
/**
 * a → b 로 걸어갈 수 있나: 서 있을 수 있는 곳이어야 하고, 방이 바뀌는 곳은 문 · 큰 창(발코니 문) · 뚫린 곳 앞이어야 한다 (벽은 못 지나간다)
 */
function passable(ax: number, az: number, bx: number, bz: number, data: DesignData) {
  if (!walkable(bx, bz, data)) return false;
  const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.08));
  let cur = roomIdx(ax, az, data);
  for (let i = 1; i <= n; i++) {
    const x = ax + ((bx - ax) * i) / n;
    const z = az + ((bz - az) * i) / n;
    const k = roomIdx(x, z, data);
    if (k === cur || k < 0) continue;
    const door = data.openings.some((o) => o.kind !== 'window' && Math.hypot(o.x / 1000 - x, o.y / 1000 - z) < o.w / 2000 + 0.1);
    if (!door) return false;
    cur = k;
  }
  return true;
}
/**
 * 걷기 보기 세로 화각(도): 화면 비율과 상관없이 가로로 110° 남짓 보이게 (방이 넓게 · 실제 로드뷰처럼).
 * 세로가 너무 넓으면 가장자리가 늘어나 보여서 75° ~ 95° 사이로
 */
function walkFov(aspect: number) {
  const v = (2 * Math.atan(Math.tan((110 * Math.PI) / 360) / Math.max(0.5, aspect)) * 180) / Math.PI;
  return Math.max(75, Math.min(95, v));
}

/** 걷기 보기 시작: 고른 방(없으면 거실) 구석 쪽에 서서 방 가운데를 본다 */
function enterWalk(camera: THREE.PerspectiveCamera, data: DesignData, roomId?: string | null): Walk | null {
  const r = data.rooms.find((x) => x.id === roomId) ?? data.rooms.find((x) => x.kind === 'living') ?? data.rooms[0];
  if (!r) return null;
  // 그 방의 360° 자리(가운데 쪽, 가구에 안 걸리는 곳)에 서서 가장 먼 모서리 쪽을 본다 (방이 넓게 보이게)
  const sp = panoSpot(data, r);
  const far = r.pts.reduce((a, b) => (Math.hypot(b[0] - sp.x, b[1] - sp.y) > Math.hypot(a[0] - sp.x, a[1] - sp.y) ? b : a), r.pts[0]!);
  const x = M(sp.x);
  const z = M(sp.y);
  const yaw = Math.atan2(-(M(far[0]) - x), -(M(far[1]) - z));
  camera.fov = walkFov(camera.aspect);
  camera.updateProjectionMatrix();
  return { x, z, yaw, pitch: 0.02, anim: null };
}

/** 돌린 가구의 폭 방향(ex) · 앞 방향(ez) (평면 x → X, y → Z, 그룹 rotation.y = -rot) */
function itemAxes(rot: number) {
  const r = (rot * Math.PI) / 180;
  return { ex: new THREE.Vector3(Math.cos(r), 0, Math.sin(r)), ez: new THREE.Vector3(-Math.sin(r), 0, Math.cos(r)) };
}

/** 고른 가구 위 치수 글자 (폭 × 깊이 × 높이 cm). 늘 앞에 보이게 */
function setLabel(s: { group: THREE.Group; label: THREE.Object3D | null; items: Map<string, { obj: THREE.Object3D }> }, it: DesignItem) {
  if (s.label) {
    s.group.remove(s.label);
    const m = (s.label as THREE.Sprite).material;
    m.map?.dispose();
    m.dispose();
    s.label = null;
  }
  const pos = s.items.get(it.id)?.obj.position;
  if (!pos || typeof document === 'undefined') return;
  const text = `${Math.round(it.w / 10)} × ${Math.round(it.d / 10)} × ${Math.round(it.h / 10)} cm`;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 112;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(37, 99, 235, 0.95)';
  g.beginPath();
  g.roundRect(4, 8, 504, 96, 30);
  g.fill();
  g.fillStyle = '#ffffff';
  g.font = '700 52px Pretendard, system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 256, 58);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true }));
  sp.scale.set(1.25, 0.27, 1);
  sp.position.set(pos.x, pos.y + M(it.h) + 0.35, pos.z);
  sp.renderOrder = 1001;
  sp.userData.item = it.id;
  s.group.add(sp);
  s.label = sp;
}

/** 방 안 눈높이(1.5m): 방 가운데에서 가장 먼 모서리 쪽에 서서 방 가운데를 본다 (AI 렌더링용 장면) */
function eye(s: { camera: THREE.PerspectiveCamera; controls: OrbitControls }, data: DesignData, roomId?: string | null) {
  const r = data.rooms.find((x) => x.id === roomId) ?? data.rooms.find((x) => x.kind === 'living') ?? data.rooms[0];
  if (!r) return;
  const [cx, cy] = labelPoint(r.pts);
  const far = r.pts.reduce((a, p) => (Math.hypot(p[0] - cx, p[1] - cy) > Math.hypot(a[0] - cx, a[1] - cy) ? p : a), r.pts[0]);
  const px = cx + (far[0] - cx) * 0.78;
  const py = cy + (far[1] - cy) * 0.78;
  s.camera.fov = 68;
  s.camera.position.set(M(px), 1.5, M(py));
  s.controls.target.set(M(cx - (far[0] - cx) * 0.3), 1.15, M(cy - (far[1] - cy) * 0.3));
  s.camera.updateProjectionMatrix();
  s.controls.update();
}

/** 집 전체 아이소메트릭에서 자르는 높이: 1.2m 위의 벽 · 천장 · 등은 안 그려 방 안이 보이게 (가구 · 가전은 자르지 않는다) */
const ISO_CUT = [new THREE.Plane(new THREE.Vector3(0, -1, 0), 1.2)];

/**
 * 아이소메트릭 한 장 그리기 (그릴 때만 보이는 것을 바꾸고 되돌린다).
 * 방 하나: 그 방 바닥 · 안쪽 두 벽(카메라 반대편, 천장 높이 그대로) · 그 벽의 문 · 창 · 방 안 가구만 — 앞쪽 벽 · 천장 · 다른 방은 없다 (육각형 모양).
 * 집 전체: 벽 · 문 · 창은 1.2m 에서 자르고, 가구 · 가전은 자르지 않고 그 위에 한 번 더 그린다.
 */
function isoFrame(s: { group: THREE.Group; isoRoom: string | null }, data: DesignData, renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, target: THREE.Vector3) {
  const kids = s.group.children;
  const was = kids.map((k) => k.visible);
  const restore = () => kids.forEach((k, i) => (k.visible = was[i]!));
  const room = s.isoRoom ? data.rooms.find((r) => r.id === s.isoRoom) : null;
  if (room) {
    // 카메라가 보는 쪽 (평면 x · y = 3D x · z). 방 안쪽을 보는 법선이 카메라 쪽을 향하는 벽 = 안쪽(뒤) 벽
    const dx = target.x - camera.position.x;
    const dz = target.z - camera.position.z;
    const back = (n: [number, number]) => n[0] * dx + n[1] * dz < -1e-6;
    // 뒤 벽에 난 문 · 창만
    const ops = new Set<string>();
    for (const x of roomOpenings(room, data.openings)) {
      const a = room.pts[x.edge]!;
      const b = room.pts[(x.edge + 1) % room.pts.length]!;
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      if (back([-(b[1] - a[1]) / L, (b[0] - a[0]) / L])) ops.add(x.o.id);
    }
    const items = new Set(data.items.filter((it) => inPoly(itemCenter(it), room.pts)).map((it) => it.id));
    for (const k of kids) {
      const u = k.userData;
      // 꼭 true / false 로 (undefined 를 넣으면 three 가 숨김으로 보지 않는다)
      k.visible =
        k.visible &&
        !!(u.floorRoom === room.id || (u.wallRoom === room.id && back(u.nIn)) || (u.openingId && ops.has(u.openingId)) || (u.itemId && items.has(u.itemId)));
    }
    renderer.render(scene, camera);
    restore();
    return;
  }
  // 집 전체: ① 가구 빼고 1.2m 에서 잘라서 ② 가구 · 가전만 자르지 않고 그 위에 (깊이는 이어 써서 가려질 건 가려진다)
  for (const k of kids) if (k.userData.itemId || k.userData.handle === 'spot' || k.userData.isOutdoor) k.visible = false;
  renderer.clippingPlanes = ISO_CUT;
  renderer.render(scene, camera);
  renderer.clippingPlanes = [];
  for (let i = 0; i < kids.length; i++) kids[i]!.visible = was[i]! && !!kids[i]!.userData.itemId;
  // 배경색이 있으면 three 가 다시 지워 버려서 이 한 번은 배경 없이
  const ac = renderer.autoClear;
  const bg = scene.background;
  renderer.autoClear = false;
  scene.background = null;
  renderer.render(scene, camera);
  scene.background = bg;
  renderer.autoClear = ac;
  restore();
}

/** 아이소메트릭: 남동쪽 위(높이각 35°)에서. 방 하나면 그 방(벽 높이까지)이, 없으면 집 전체가 꽉 차게. 좁은 화각이라 평행 투영처럼 보인다. 끌면 돌리기 · 휠 확대 */
function isoView(s: { camera: THREE.PerspectiveCamera; controls: OrbitControls }, data: DesignData, roomId?: string | null) {
  const rs = data.rooms.filter((r) => !roomId || r.id === roomId);
  if (!rs.length) return;
  const x0 = Math.min(...rs.map((r) => r.x));
  const y0 = Math.min(...rs.map((r) => r.y));
  const x1 = Math.max(...rs.map((r) => r.x + r.w));
  const y1 = Math.max(...rs.map((r) => r.y + r.d));
  const h = roomId ? M(Math.max(...rs.map((r) => r.h))) : 1.2;
  s.camera.fov = 20;
  const c = new THREE.Vector3(M((x0 + x1) / 2), h * 0.4, M((y0 + y1) / 2));
  // 보이는 크기: 바닥 대각선의 반 · 벽 높이. 가로 · 세로 화각 중 좁은 쪽으로 맞춘다
  const rad = Math.max(Math.hypot(M(x1 - x0), M(y1 - y0)) / 2, h * 0.8) + (roomId ? 0.4 : 0.6);
  const vt = Math.tan((s.camera.fov * Math.PI) / 360);
  const t = Math.min(vt, vt * s.camera.aspect);
  // 비스듬히 보면 앞뒤가 줄어 보여서 대각선만큼 다 물러날 필요는 없다
  const d = (rad * (roomId ? 0.95 : 0.78)) / t;
  const el = (35 * Math.PI) / 180;
  const az = Math.PI / 4;
  s.controls.target.copy(c);
  s.camera.position.set(c.x + d * Math.cos(el) * Math.sin(az), c.y + d * Math.sin(el), c.z + d * Math.cos(el) * Math.cos(az));
  s.camera.updateProjectionMatrix();
  s.controls.update();
}

function fit(s: { camera: THREE.PerspectiveCamera; controls: OrbitControls }, mode: 'top' | 'angle', data: DesignData) {
  if (!data.rooms.length) return;
  s.camera.fov = 45;
  const x0 = Math.min(...data.rooms.map((r) => r.x));
  const y0 = Math.min(...data.rooms.map((r) => r.y));
  const x1 = Math.max(...data.rooms.map((r) => r.x + r.w));
  const y1 = Math.max(...data.rooms.map((r) => r.y + r.d));
  const c = new THREE.Vector3(M((x0 + x1) / 2), 0, M((y0 + y1) / 2));
  // 세로 · 가로 화각 둘 다 맞춰서(넓은 화면 · 좁은 휴대폰 모두 집 전체가 들어오게)
  const vt = Math.tan((s.camera.fov * Math.PI) / 360);
  const ht = vt * s.camera.aspect;
  const sx = M(x1 - x0);
  const sz = M(y1 - y0);
  s.controls.target.copy(c);
  if (mode === 'top') s.camera.position.set(c.x, Math.max(sz / (2 * vt), sx / (2 * ht)) * 1.04 + 1.2, c.z + 0.01);
  else {
    // 비스듬히(약 55°)는 앞뒤가 짧아 보이니 가로 기준으로 조금 더 물러난다
    const d = Math.max((sz * 0.75) / (2 * vt), sx / (2 * ht)) * 1.1 + 1.2;
    s.camera.position.set(c.x, d * 0.82, c.z + d * 0.6);
  }
  s.camera.updateProjectionMatrix();
  s.controls.update();
}

function disposeGroup(g: THREE.Group) {
  const keep = new Set<THREE.Texture>([...canvasCache.values(), ...normalCache.values()]);
  for (const o of [...g.children]) {
    g.remove(o);
    o.traverse((x) => {
      if (x instanceof THREE.Sprite) {
        x.material.map?.dispose();
        x.material.dispose();
        return;
      }
      if (!(x instanceof THREE.Mesh)) return;
      // 실제 가구 모델의 원본 모양 · 재질 · 무늬는 같이 쓰니 두고 간다
      if (!x.geometry.userData.keep) x.geometry.dispose();
      for (const m of Array.isArray(x.material) ? x.material : [x.material]) {
        if (m.userData.keep) continue;
        // 캐시한 원본은 두고, 면마다 만든 복제 무늬만 버린다
        if (m instanceof THREE.MeshStandardMaterial) for (const t of [m.map, m.normalMap]) if (t && !keep.has(t) && !t.userData.keep) t.dispose();
        m.dispose();
      }
    });
  }
}
