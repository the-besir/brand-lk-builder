'use client';

import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { DESIGN_PATTERNS, labelPoint, roomOpenings, snapItem, type DesignData, type DesignFinish } from '@the-besir/shared';
import { patternImage } from './design-tex';
import { furnitureObject } from './design-furniture';

export interface Design3DHandle {
  /** 지금 보이는 화면을 jpeg 로 */
  capture: () => Promise<Blob>;
  /** 카메라를 집 전체가 보이게 (위에서 / 비스듬히), 또는 방 안 눈높이(eye: 고른 방, 없으면 거실) */
  view: (mode: 'top' | 'angle' | 'eye', roomId?: string | null) => void;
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
    height?: number | string;
  }
>(function Design3D({ data, photos, selected, lowWalls, onPick, onItemMove, height = 520 }, ref) {
  const host = useRef<HTMLDivElement>(null);
  const st = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    group: THREE.Group;
    raf: number;
    fitted: boolean;
    items: Map<string, THREE.Object3D>;
  } | null>(null);
  const pickRef = useRef(onPick);
  pickRef.current = onPick;
  const moveRef = useRef(onItemMove);
  moveRef.current = onItemMove;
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
      camera.updateProjectionMatrix();
      if (st.current && st.current.fitted && !touched.current) fit(st.current, 'angle', dataRef.current);
    };
    controls.addEventListener('start', () => (touched.current = true));
    const ro = new ResizeObserver(resize);
    ro.observe(el);

    const s = { renderer, scene, camera, controls, group, raf: 0, fitted: false, items: new Map<string, THREE.Object3D>() };
    st.current = s;
    resize();
    const loop = () => {
      controls.update();
      renderer.render(scene, camera);
      s.raf = requestAnimationFrame(loop);
    };
    loop();

    // 누르기(끌지 않은 짧은 누름)로 고르기. 가구를 누른 채 끌면 바닥 위로 옮긴다 (벽 가까이면 붙는다)
    let down: { x: number; y: number } | null = null;
    let drag: { id: string; obj: THREE.Object3D; off: THREE.Vector3; fw: number; fd: number; x: number; y: number; moved: boolean } | null = null;
    const ray = new THREE.Raycaster();
    const floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const aim = (e: PointerEvent) => {
      const r = renderer.domElement.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
    };
    const onDown = (e: PointerEvent) => {
      down = { x: e.clientX, y: e.clientY };
      if (!moveRef.current || e.button !== 0) return;
      aim(e);
      const hit = ray.intersectObjects(group.children, true).find((h) => h.object.userData.pick);
      const id = hit?.object.userData.pick as string | undefined;
      const it = id ? dataRef.current.items.find((i) => i.id === id) : undefined;
      const obj = id ? s.items.get(id) : undefined;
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
      renderer.domElement.style.cursor = 'grabbing';
    };
    const onUp = (e: PointerEvent) => {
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
      aim(e);
      const hit = ray.intersectObjects(group.children, true).find((h) => h.object.userData.pick);
      pickRef.current((hit?.object.userData.pick as string) ?? null);
    };
    renderer.domElement.addEventListener('pointerdown', onDown);
    renderer.domElement.addEventListener('pointermove', onMove);
    renderer.domElement.addEventListener('pointerup', onUp);

    return () => {
      cancelAnimationFrame(s.raf);
      ro.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onDown);
      renderer.domElement.removeEventListener('pointermove', onMove);
      renderer.domElement.removeEventListener('pointerup', onUp);
      controls.dispose();
      disposeGroup(group);
      pmrem.dispose();
      renderer.dispose();
      el.removeChild(renderer.domElement);
      st.current = null;
    };
  }, []);

  // 평면이 바뀔 때마다 다시 짓기
  useEffect(() => {
    const s = st.current;
    if (!s) return;
    let alive = true;
    disposeGroup(s.group);

    /** 면 재질: 면의 가로 · 세로(m) 를 알면 무늬를 실제 크기로 반복 */
    const mat = (f: DesignFinish, sizeM: [number, number], sel = false, side: THREE.Side = THREE.FrontSide) => {
      const m = new THREE.MeshStandardMaterial({ color: f.color, roughness: 0.85, side });
      if (sel) {
        m.emissive = new THREE.Color('#3b82f6');
        m.emissiveIntensity = 0.22;
      }
      const pat = patternImage(f.pattern, f.color, f.tile);
      if (pat) {
        const t = canvasTex(pat.canvas).clone();
        t.needsUpdate = true;
        t.repeat.set(sizeM[0] / M(pat.mmX), sizeM[1] / M(pat.mmY));
        m.map = t;
        m.color = new THREE.Color('#ffffff');
        m.roughness = pat.roughness;
      }
      const url = f.materialId ? photos[f.materialId] : null;
      if (url)
        void loadPhoto(url).then((p) => {
          if (!alive || !p) return;
          const t = p.clone();
          t.needsUpdate = true;
          t.repeat.set(sizeM[0] / M(f.tile), sizeM[1] / M(f.tile));
          m.map = t;
          m.color = new THREE.Color('#ffffff');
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
    const doorDone = new Set<string>();

    for (const r of data.rooms) {
      const sel = selected === r.id;
      // 바닥 · 천장: (x, −y) 로 그린 모양을 눕힌다 → 평면 y 가 3D z. uv 는 좌표(m) 그대로라 무늬 반복은 1m 기준
      const shape = new THREE.Shape(r.pts.map(([x, y]) => new THREE.Vector2(M(x), -M(y))));
      const fg = new THREE.ShapeGeometry(shape);
      const floor = new THREE.Mesh(fg, mat(r.floor, [1, 1], sel));
      floor.rotation.x = -Math.PI / 2;
      floor.position.y = 0.002;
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
          const osel = selected === c.o.id;
          if (c.o.kind === 'window' || c.o.kind === 'slide') {
            box(s0, c.t1, sill, top, { pick: c.o.id, glass: true, thick: 24 });
            box(s0, c.t1, sill, Math.min(top, sill + 40), { pick: c.o.id, color: osel ? '#3b82f6' : '#f4f4f2', thick: WALL_T + 10 });
          } else if (c.o.kind === 'door' && !doorDone.has(c.o.id)) {
            doorDone.add(c.o.id);
            box(s0 + 20, c.t1 - 20, 0, top, { pick: c.o.id, color: osel ? '#3b82f6' : '#a8865f', thick: 40 });
          }
          at = Math.max(at, c.t1);
        }
        if (at < L) box(at, L, 0, H, { f: r.wall, pick: r.id });
      });
    }
    s.items.clear();
    for (const it of data.items) {
      // 몸통: 색 + 무늬(원목 등). 가구 면마다 크기가 달라 무늬는 1m 기준으로 반복
      const body = mat({ materialId: null, color: it.color, pattern: it.pattern, tile: DESIGN_PATTERNS[it.pattern].tile }, [0.6, 0.6]);
      body.roughness = Math.min(body.roughness, 0.7);
      const obj = furnitureObject(it, body, selected === it.id);
      s.group.add(obj);
      s.items.set(it.id, obj);
    }
    if (!s.fitted && data.rooms.length) {
      s.fitted = true;
      fit(s, 'angle', data);
    }
    return () => {
      alive = false;
    };
  }, [data, photos, selected, lowWalls]);

  useImperativeHandle(ref, () => ({
    capture: () =>
      new Promise<Blob>((ok, no) => {
        const s = st.current;
        if (!s) return no(new Error('3D 화면이 아직 없어요.'));
        s.renderer.render(s.scene, s.camera);
        try {
          s.renderer.domElement.toBlob((b) => (b ? ok(b) : no(new Error('캡처하지 못했어요.'))), 'image/jpeg', 0.9);
        } catch {
          no(new Error('캡처하지 못했어요. 마감재 사진을 읽지 못하는 브라우저 설정일 수 있어요.'));
        }
      }),
    view: (mode, roomId) => {
      touched.current = mode !== 'angle';
      if (!st.current) return;
      if (mode === 'eye') eye(st.current, data, roomId);
      else fit(st.current, mode, data);
    },
  }));

  return <div ref={host} style={{ width: '100%', height, borderRadius: 12, overflow: 'hidden', background: '#eef0f2' }} />;
});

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
  const keep = new Set<THREE.Texture>(canvasCache.values());
  for (const o of [...g.children]) {
    g.remove(o);
    o.traverse((x) => {
      if (!(x instanceof THREE.Mesh)) return;
      x.geometry.dispose();
      for (const m of Array.isArray(x.material) ? x.material : [x.material]) {
        // 캐시한 원본은 두고, 면마다 만든 복제 무늬만 버린다
        if (m instanceof THREE.MeshStandardMaterial && m.map && !keep.has(m.map)) m.map.dispose();
        m.dispose();
      }
    });
  }
}
