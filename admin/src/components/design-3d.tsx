'use client';

import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { DesignData, DesignFinish } from '@the-besir/shared';

export interface Design3DHandle {
  /** 지금 보이는 화면을 jpeg 로 */
  capture: () => Promise<Blob>;
  /** 카메라를 집 전체가 보이게 (위에서 / 비스듬히) */
  view: (mode: 'top' | 'angle') => void;
}

const M = (mm: number) => mm / 1000;
const WALL_T = 80;
const LOW_WALL = 900;

/** 마감재 사진 무늬 캐시. 못 읽으면(CORS 등) null 로 남겨 색만 쓴다 */
const texCache = new Map<string, THREE.Texture | null | Promise<THREE.Texture | null>>();
function loadTex(url: string): Promise<THREE.Texture | null> {
  const hit = texCache.get(url);
  if (hit !== undefined) return Promise.resolve(hit);
  const loader = new THREE.TextureLoader();
  loader.setCrossOrigin('anonymous');
  const p = new Promise<THREE.Texture | null>((ok) =>
    loader.load(
      url,
      (t) => {
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.colorSpace = THREE.SRGBColorSpace;
        texCache.set(url, t);
        ok(t);
      },
      undefined,
      () => {
        texCache.set(url, null);
        ok(null);
      },
    ),
  );
  texCache.set(url, p);
  return p;
}

/**
 * 3D 보기: 방마다 바닥 · 벽(방 안쪽으로 얇게, 붙은 방끼리 겹치지 않게) · 천장(아래에서만 보임) · 가구 상자.
 * 낮은 벽(lowWalls)이면 벽을 90cm 로 잘라 집 안이 위에서 보이게. 방 · 가구를 누르면 onPick.
 */
export const Design3D = forwardRef<
  Design3DHandle,
  {
    data: DesignData;
    photos: Record<string, string | null>;
    selected: string | null;
    lowWalls: boolean;
    onPick: (id: string | null) => void;
    height?: number | string;
  }
>(function Design3D({ data, photos, selected, lowWalls, onPick, height = 520 }, ref) {
  const host = useRef<HTMLDivElement>(null);
  const st = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    group: THREE.Group;
    raf: number;
    fitted: boolean;
  } | null>(null);
  const pickRef = useRef(onPick);
  pickRef.current = onPick;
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
    el.appendChild(renderer.domElement);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.touchAction = 'none';

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#eef0f2');
    const camera = new THREE.PerspectiveCamera(45, 1, 0.05, 500);
    camera.position.set(8, 12, 14);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.maxPolarAngle = Math.PI / 2 - 0.02;

    scene.add(new THREE.HemisphereLight('#ffffff', '#b9b4aa', 1.6));
    const sun = new THREE.DirectionalLight('#ffffff', 1.4);
    sun.position.set(6, 14, 8);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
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
    resize();

    const s = { renderer, scene, camera, controls, group, raf: 0, fitted: false };
    st.current = s;
    const loop = () => {
      controls.update();
      renderer.render(scene, camera);
      s.raf = requestAnimationFrame(loop);
    };
    loop();

    // 누르기(끌지 않은 짧은 누름)로 고르기
    let down: { x: number; y: number } | null = null;
    const ray = new THREE.Raycaster();
    const onDown = (e: PointerEvent) => (down = { x: e.clientX, y: e.clientY });
    const onUp = (e: PointerEvent) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return;
      const r = renderer.domElement.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
      const hit = ray.intersectObjects(group.children, true).find((h) => h.object.userData.pick);
      pickRef.current((hit?.object.userData.pick as string) ?? null);
    };
    renderer.domElement.addEventListener('pointerdown', onDown);
    renderer.domElement.addEventListener('pointerup', onUp);

    return () => {
      cancelAnimationFrame(s.raf);
      ro.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onDown);
      renderer.domElement.removeEventListener('pointerup', onUp);
      controls.dispose();
      disposeGroup(group);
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
    const mat = (f: DesignFinish, repeat: [number, number], tile: number, sel = false, side: THREE.Side = THREE.FrontSide) => {
      const m = new THREE.MeshStandardMaterial({ color: f.color, roughness: 0.85, side });
      if (sel) {
        m.emissive = new THREE.Color('#3b82f6');
        m.emissiveIntensity = 0.25;
      }
      const url = f.materialId ? photos[f.materialId] : null;
      if (url)
        void loadTex(url).then((t) => {
          if (!alive || !t) return;
          const c = t.clone();
          c.needsUpdate = true;
          c.repeat.set(repeat[0] / tile, repeat[1] / tile);
          m.map = c;
          m.color = new THREE.Color('#ffffff');
          m.needsUpdate = true;
        });
      return m;
    };
    for (const r of data.rooms) {
      const sel = selected === r.id;
      const cx = M(r.x + r.w / 2);
      const cz = M(r.y + r.d / 2);
      // 바닥
      const floor = new THREE.Mesh(new THREE.PlaneGeometry(M(r.w), M(r.d)), mat(r.floor, [M(r.w), M(r.d)], 1.2, sel));
      floor.rotation.x = -Math.PI / 2;
      floor.position.set(cx, 0.002, cz);
      floor.receiveShadow = true;
      floor.userData.pick = r.id;
      s.group.add(floor);
      // 천장 (아래에서만)
      if (!lowWalls) {
        const ceil = new THREE.Mesh(new THREE.PlaneGeometry(M(r.w), M(r.d)), mat(r.ceiling, [M(r.w), M(r.d)], 1.2, false, THREE.BackSide));
        ceil.rotation.x = -Math.PI / 2;
        ceil.position.set(cx, M(r.h), cz);
        s.group.add(ceil);
      }
      // 벽 네 면 (방 안쪽)
      const h = lowWalls ? Math.min(r.h, LOW_WALL) : r.h;
      const t = WALL_T;
      const walls: [number, number, number, number][] = [
        [r.x + r.w / 2, r.y + t / 2, r.w, t],
        [r.x + r.w / 2, r.y + r.d - t / 2, r.w, t],
        [r.x + t / 2, r.y + r.d / 2, t, r.d - 2 * t],
        [r.x + r.w - t / 2, r.y + r.d / 2, t, r.d - 2 * t],
      ];
      for (const [x, y, w, d] of walls) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(M(w), M(h), M(d)), mat(r.wall, [M(Math.max(w, d)), M(h)], 1.0, sel));
        m.position.set(M(x), M(h) / 2, M(y));
        m.castShadow = true;
        m.receiveShadow = true;
        m.userData.pick = r.id;
        s.group.add(m);
      }
    }
    for (const it of data.items) {
      const w = it.rot === 90 ? it.d : it.w;
      const d = it.rot === 90 ? it.w : it.d;
      const sel = selected === it.id;
      const m = new THREE.Mesh(
        new THREE.BoxGeometry(M(w), M(it.h), M(d)),
        new THREE.MeshStandardMaterial({ color: it.color, roughness: 0.7, emissive: sel ? new THREE.Color('#3b82f6') : undefined, emissiveIntensity: sel ? 0.35 : 0 }),
      );
      m.position.set(M(it.x + w / 2), M(it.h) / 2 + 0.003, M(it.y + d / 2));
      m.castShadow = true;
      m.receiveShadow = true;
      m.userData.pick = it.id;
      s.group.add(m);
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
    view: (mode) => {
      touched.current = mode === 'top';
      if (st.current) fit(st.current, mode, data);
    },
  }));

  return <div ref={host} style={{ width: '100%', height, borderRadius: 12, overflow: 'hidden', background: '#eef0f2' }} />;
});

function fit(s: { camera: THREE.PerspectiveCamera; controls: OrbitControls }, mode: 'top' | 'angle', data: DesignData) {
  if (!data.rooms.length) return;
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
  const top = Math.max(sz / (2 * vt), sx / (2 * ht)) * 1.04 + 1.2;
  s.controls.target.copy(c);
  if (mode === 'top') s.camera.position.set(c.x, top, c.z + 0.01);
  else {
    // 비스듬히(약 55°)는 앞뒤가 짧아 보이니 가로 기준으로 조금 더 물러난다
    const d = Math.max((sz * 0.75) / (2 * vt), sx / (2 * ht)) * 1.1 + 1.2;
    s.camera.position.set(c.x, d * 0.82, c.z + d * 0.6);
  }
  s.camera.updateProjectionMatrix();
  s.controls.update();
}

function disposeGroup(g: THREE.Group) {
  for (const o of [...g.children]) {
    g.remove(o);
    if (o instanceof THREE.Mesh) {
      o.geometry.dispose();
      const ms = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of ms) {
        if (m instanceof THREE.MeshStandardMaterial && m.map) m.map.dispose();
        m.dispose();
      }
    }
  }
}
