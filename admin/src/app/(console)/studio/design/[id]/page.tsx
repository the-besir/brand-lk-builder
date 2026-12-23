'use client';

import Link from 'next/link';
import { use, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DESIGN_FURNITURE,
  DESIGN_FURNITURE_KEYS,
  DESIGN_MAX_ITEMS,
  DESIGN_MAX_ROOMS,
  DESIGN_MAX_SHOTS,
  DESIGN_ROOM_KINDS,
  DESIGN_ROOM_KIND_KEYS,
  DESIGN_SURFACES,
  DESIGN_SURFACE_KEYS,
  DESIGN_DEFAULT_H,
  designQty,
  roomQty,
  type DesignData,
  type DesignFinish,
  type DesignFurnitureKind,
  type DesignRoomKind,
  type DesignSurface,
} from '@the-besir/shared';
import { Card, Empty, toast } from '@the-besir/ui';
import { api, useMe } from '@the-besir/web/client';
import { Design3D, type Design3DHandle } from '@/components/design-3d';
import { DesignPlan } from '@/components/design-plan';
import { uploadDesignShot } from '@/components/interior';

export interface DesignMat {
  id: string;
  category: string;
  brand: string | null;
  name: string;
  spec: string | null;
  unit: string;
  price: number;
  photoUrl: string | null;
}
interface DesignView {
  id: string;
  name: string;
  shared: boolean;
  lead: { id: string; name: string; areaPyeong: number | null; siteName: string | null };
  data: DesignData;
  materials: DesignMat[];
  shots: { id: string; caption: string | null; url: string | null; createdAt: string }[];
  updatedAt: string;
}

const uid = (p: string) => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const n = (v: number) => v.toLocaleString('ko-KR');
const matLabel = (m: DesignMat) => [m.brand, m.name].filter(Boolean).join(' ');
/** 면마다 먼저 보여 줄 마감재 분류 */
const SURFACE_CATS: Record<DesignSurface, string[]> = { floor: ['바닥', '타일'], wall: ['벽 · 도배', '타일'], ceiling: ['벽 · 도배', '조명'] };
const SWATCH = ['#ffffff', '#f2efe9', '#e8e2d6', '#d9d4cc', '#c49a6c', '#b98b5e', '#8b6a4a', '#bdbab4', '#9f9b94', '#6b6f75', '#3f4449', '#dfe8e3', '#d8e2ec', '#efe2d9'];

/** 3D 상담 스튜디오 편집 화면: 왼쪽 평면 · 3D, 오른쪽 고른 방 · 가구 속성, 아래 물량 · 캡처 */
export default function DesignPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { me } = useMe();
  const canWrite = me?.access.studio === 'WRITE';
  const [v, setV] = useState<DesignView | null>(null);
  const [data, setData] = useState<DesignData | null>(null);
  const [name, setName] = useState('');
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [mode, setMode] = useState<'both' | 'plan' | '3d'>('both');
  const [low, setLow] = useState(true);
  const [mats, setMats] = useState<DesignMat[]>([]);
  const [pick, setPick] = useState<DesignSurface | null>(null);
  const [toEst, setToEst] = useState(false);
  const view3d = useRef<Design3DHandle>(null);

  const load = useCallback(() => {
    api<DesignView>(`designs/${id}`)
      .then((r) => {
        setV(r);
        setData(r.data);
        setName(r.name);
        setMats((m) => merge(m, r.materials));
        setDirty(false);
      })
      .catch((e: Error) => toast(e.message));
  }, [id]);
  useEffect(load, [load]);
  useEffect(() => {
    if (window.innerWidth < 1100) setMode('3d');
  }, []);
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);

  const change = (d: DesignData) => {
    setData(d);
    setDirty(true);
  };
  const save = useCallback(async () => {
    if (!data) return;
    setBusy('저장 중…');
    try {
      const r = await api<DesignView>(`designs/${id}`, { method: 'PUT', body: { name: name.trim() || v?.name, data } });
      setV(r);
      setData(r.data);
      setDirty(false);
      toast('저장했어요.');
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(null);
    }
  }, [data, id, name, v?.name]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 's') {
        e.preventDefault();
        if (canWrite) void save();
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [save, canWrite]);

  const photos = useMemo(() => Object.fromEntries(mats.map((m) => [m.id, m.photoUrl])), [mats]);
  if (!v || !data) {
    return (
      <Card>
        <Empty>불러오는 중…</Empty>
      </Card>
    );
  }
  const room = data.rooms.find((r) => r.id === sel) ?? null;
  const item = data.items.find((i) => i.id === sel) ?? null;
  const q = designQty(data);
  const setRoom = (patch: Partial<(typeof data.rooms)[number]>) => room && change({ ...data, rooms: data.rooms.map((r) => (r.id === room.id ? { ...r, ...patch } : r)) });
  const setItem = (patch: Partial<(typeof data.items)[number]>) => item && change({ ...data, items: data.items.map((i) => (i.id === item.id ? { ...i, ...patch } : i)) });

  const addRoom = () => {
    if (data.rooms.length >= DESIGN_MAX_ROOMS) return toast(`방은 ${DESIGN_MAX_ROOMS}개까지예요.`);
    const x1 = data.rooms.length ? Math.max(...data.rooms.map((r) => r.x + r.w)) : 0;
    const y0 = data.rooms.length ? Math.min(...data.rooms.map((r) => r.y)) : 0;
    const k = DESIGN_ROOM_KINDS.bed;
    const r = { id: uid('r'), name: `방${data.rooms.length + 1}`, kind: 'bed' as DesignRoomKind, x: x1 + 500, y: Math.max(0, y0), w: 3000, d: 3000, h: DESIGN_DEFAULT_H, floor: { materialId: null, color: k.floor }, wall: { materialId: null, color: k.wall }, ceiling: { materialId: null, color: '#ffffff' } };
    change({ ...data, rooms: [...data.rooms, r] });
    setSel(r.id);
  };
  const addItem = (kind: DesignFurnitureKind) => {
    if (data.items.length >= DESIGN_MAX_ITEMS) return toast(`가구는 ${DESIGN_MAX_ITEMS}개까지예요.`);
    const f = DESIGN_FURNITURE[kind];
    const host = room ?? data.rooms.find((r) => r.kind === 'living') ?? data.rooms[0];
    const x = host ? host.x + Math.max(0, Math.round((host.w - f.w) / 2 / 50) * 50) : 0;
    const y = host ? host.y + Math.max(0, Math.round((host.d - f.d) / 2 / 50) * 50) : 0;
    const it = { id: uid('f'), kind, x, y, w: f.w, d: f.d, h: f.h, rot: 0, color: f.color };
    change({ ...data, items: [...data.items, it] });
    setSel(it.id);
  };
  const remove = () => {
    if (room) change({ ...data, rooms: data.rooms.filter((r) => r.id !== room.id) });
    if (item) change({ ...data, items: data.items.filter((i) => i.id !== item.id) });
    setSel(null);
  };
  const capture = async () => {
    if (v.shots.length >= DESIGN_MAX_SHOTS) return toast(`캡처는 ${DESIGN_MAX_SHOTS}장까지예요. 안 쓰는 캡처를 지워 주세요.`);
    if (!view3d.current) return toast('3D 화면에서 찍어요. 보기를 3D 로 바꿔 주세요.');
    setBusy('캡처 올리는 중…');
    const keep = sel;
    try {
      // 고른 표시(파란 빛)가 사진에 찍히지 않게 잠깐 풀고 찍는다
      setSel(null);
      await new Promise((ok) => setTimeout(ok, 150));
      const blob = await view3d.current.capture();
      const fileId = await uploadDesignShot(blob);
      const r = await api<DesignView>(`designs/${id}/shots`, { body: { fileId, caption: room?.name ?? null } });
      setV({ ...r, data, name: v.name });
      toast('캡처를 저장했어요.');
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setSel(keep);
      setBusy(null);
    }
  };
  const share = async (on: boolean) => {
    try {
      const r = await api<DesignView>(`designs/${id}`, { method: 'PUT', body: { shared: on } });
      setV({ ...v, shared: r.shared });
      toast(on ? '손님 견적 링크에 이 시안 캡처를 보여 줘요.' : '견적 링크에서 뺐어요.');
    } catch (e) {
      toast((e as Error).message);
    }
  };
  const delShot = async (sid: string) => {
    if (!confirm('이 캡처를 지울까요?')) return;
    try {
      const r = await api<DesignView>(`designs/${id}/shots/${sid}`, { method: 'DELETE' });
      setV({ ...v, shots: r.shots });
    } catch (e) {
      toast((e as Error).message);
    }
  };
  const setFinish = (s: DesignSurface, f: DesignFinish, m?: DesignMat) => {
    if (m) setMats((ms) => merge(ms, [m]));
    setRoom({ [s]: f });
  };

  const showPlan = mode !== '3d';
  const show3d = mode !== 'plan';
  const vh = mode === 'both' ? 460 : 600;

  return (
    <div className="col" style={{ gap: 12 }}>
      <div className="row wrap" style={{ gap: 8 }}>
        <Link className="btn sm ghost" href={`/lead?open=${v.lead.id}&tab=3d`}>
          ← {v.lead.name}님
        </Link>
        <input value={name} disabled={!canWrite} onChange={(e) => (setName(e.target.value), setDirty(true))} style={{ maxWidth: 220, fontWeight: 700 }} aria-label="시안 이름" />
        <span className="sm mut">
          집 {q.innerM2}㎡ ({q.innerPyeong}평) · 방 {data.rooms.length} · 가구 {data.items.length}
        </span>
        <span className="grow" />
        <div className="seg">
          {(
            [
              ['both', '나란히'],
              ['plan', '평면'],
              ['3d', '3D'],
            ] as const
          ).map(([k, l]) => (
            <button key={k} className={mode === k ? 'on' : ''} onClick={() => setMode(k)}>
              {l}
            </button>
          ))}
        </div>
        {canWrite && (
          <>
            <button className="btn sm" disabled={!!busy || !show3d} onClick={capture}>
              3D 캡처
            </button>
            <button className="btn sm" disabled={!!busy} onClick={() => (dirty ? toast('먼저 저장해 주세요.') : setToEst(true))}>
              견적에 넣기
            </button>
            <button className={`btn sm ${dirty ? 'acc' : 'ghost'}`} disabled={!!busy || !dirty} onClick={save}>
              {busy ?? (dirty ? '저장' : '저장됨')}
            </button>
          </>
        )}
      </div>

      <div className="design-grid" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 320px', gap: 12, alignItems: 'start' }}>
        <div className="col" style={{ gap: 10, minWidth: 0 }}>
          <div style={{ display: 'grid', gridTemplateColumns: showPlan && show3d ? 'repeat(auto-fit, minmax(340px, 1fr))' : '1fr', gap: 10 }}>
            {showPlan && <DesignPlan data={data} selected={sel} onSelect={setSel} onChange={change} readOnly={!canWrite} height={vh} />}
            {show3d && (
              <div className="col" style={{ gap: 6 }}>
                <Design3D ref={view3d} data={data} photos={photos} selected={sel} lowWalls={low} onPick={setSel} height={vh} />
                <div className="row wrap" style={{ gap: 6 }}>
                  <button className="btn xs ghost" onClick={() => view3d.current?.view('angle')}>
                    비스듬히
                  </button>
                  <button className="btn xs ghost" onClick={() => view3d.current?.view('top')}>
                    위에서
                  </button>
                  <label className="row xs" style={{ gap: 4, width: 'auto', margin: 0 }}>
                    <input type="checkbox" checked={low} onChange={(e) => setLow(e.target.checked)} style={{ width: 'auto' }} />
                    벽 낮추기
                  </label>
                  <span className="xs mut">끌어서 돌리기 · 두 손가락/휠로 확대 · 방이나 가구를 누르면 골라져요</span>
                </div>
              </div>
            )}
          </div>

          <Card title="물량 (문 · 창 면적은 빼지 않은 값)">
            <div style={{ overflowX: 'auto' }}>
              <table className="tbl sm" style={{ width: '100%' }}>
                <thead>
                  <tr>
                    <th style={{ textAlign: 'left' }}>공간</th>
                    <th style={{ textAlign: 'right' }}>바닥 ㎡</th>
                    <th style={{ textAlign: 'right' }}>평</th>
                    <th style={{ textAlign: 'right' }}>벽 ㎡</th>
                    <th style={{ textAlign: 'right' }}>둘레 m</th>
                    <th style={{ textAlign: 'left' }}>마감</th>
                  </tr>
                </thead>
                <tbody>
                  {data.rooms.map((r) => {
                    const rq = roomQty(r);
                    return (
                      <tr key={r.id} onClick={() => setSel(r.id)} style={{ cursor: 'pointer', background: sel === r.id ? 'var(--hover, #f3f4f6)' : undefined }}>
                        <td>{r.name}</td>
                        <td style={{ textAlign: 'right' }}>{rq.floorM2}</td>
                        <td style={{ textAlign: 'right' }}>{rq.pyeong}</td>
                        <td style={{ textAlign: 'right' }}>{rq.wallM2}</td>
                        <td style={{ textAlign: 'right' }}>{rq.perimeterM}</td>
                        <td className="xs mut">
                          {DESIGN_SURFACE_KEYS.flatMap((s) => {
                            const m = mats.find((x) => x.id === r[s].materialId);
                            return m ? [`${DESIGN_SURFACES[s]} ${matLabel(m)}`] : [];
                          }).join(' · ') || '색만'}
                        </td>
                      </tr>
                    );
                  })}
                  <tr style={{ fontWeight: 700 }}>
                    <td>합계</td>
                    <td style={{ textAlign: 'right' }}>{q.floorM2}</td>
                    <td style={{ textAlign: 'right' }}>{Math.round((q.floorM2 / 3.3058) * 100) / 100}</td>
                    <td style={{ textAlign: 'right' }}>{q.wallM2}</td>
                    <td style={{ textAlign: 'right' }}>{q.perimeterM}</td>
                    <td className="xs mut">발코니 빼고 {q.innerM2}㎡</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </Card>

          <Card
            title={`캡처 ${v.shots.length}/${DESIGN_MAX_SHOTS}`}
            right={
              canWrite ? (
                <label className="row sm" style={{ gap: 6, width: 'auto', margin: 0 }}>
                  <input type="checkbox" checked={v.shared} onChange={(e) => share(e.target.checked)} style={{ width: 'auto' }} />
                  손님 견적 링크에 보이기
                </label>
              ) : undefined
            }
          >
            {v.shots.length === 0 ? (
              <div className="sm mut">3D 화면을 보기 좋게 돌린 뒤 &lsquo;3D 캡처&rsquo;를 누르면 여기에 모여요. 손님 견적 링크에 &lsquo;3D 시안&rsquo;으로 보여 줄 수 있어요.</div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', gap: 8 }}>
                {v.shots.map((s) => (
                  <div key={s.id} className="col" style={{ gap: 4 }}>
                    {s.url ? (
                      <a href={s.url} target="_blank" rel="noreferrer">
                        <img src={s.url} alt={s.caption ?? '3D 캡처'} style={{ width: '100%', aspectRatio: '4 / 3', objectFit: 'cover', borderRadius: 8, border: '1px solid var(--line)' }} />
                      </a>
                    ) : (
                      <div className="xs mut">사진을 못 불러왔어요</div>
                    )}
                    <div className="row" style={{ gap: 4 }}>
                      <span className="xs mut grow">{s.caption ?? ''}</span>
                      {canWrite && (
                        <button className="btn xs ghost" onClick={() => delShot(s.id)}>
                          지우기
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>

        <div className="col" style={{ gap: 10 }}>
          {room ? (
            <Card title="방" right={canWrite ? <button className="btn xs ghost" onClick={remove}>지우기</button> : undefined}>
              <div className="col" style={{ gap: 8 }}>
                <div className="row" style={{ gap: 6 }}>
                  <input value={room.name} disabled={!canWrite} maxLength={20} onChange={(e) => setRoom({ name: e.target.value })} aria-label="방 이름" />
                  <select
                    value={room.kind}
                    disabled={!canWrite}
                    onChange={(e) => {
                      const k = e.target.value as DesignRoomKind;
                      setRoom({ kind: k, floor: room.floor.materialId ? room.floor : { materialId: null, color: DESIGN_ROOM_KINDS[k].floor }, wall: room.wall.materialId ? room.wall : { materialId: null, color: DESIGN_ROOM_KINDS[k].wall } });
                    }}
                    style={{ width: 110 }}
                  >
                    {DESIGN_ROOM_KIND_KEYS.map((k) => (
                      <option key={k} value={k}>
                        {DESIGN_ROOM_KINDS[k].label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="row" style={{ gap: 6 }}>
                  {(
                    [
                      ['w', '가로'],
                      ['d', '세로'],
                      ['h', '높이'],
                    ] as const
                  ).map(([k, l]) => (
                    <MmInput key={k} label={l} value={room[k]} disabled={!canWrite} min={k === 'h' ? 1800 : 300} max={k === 'h' ? 6000 : 30000} onChange={(x) => setRoom({ [k]: x })} />
                  ))}
                </div>
                <div className="xs mut">
                  바닥 {roomQty(room).floorM2}㎡ ({roomQty(room).pyeong}평) · 벽 {roomQty(room).wallM2}㎡ · 둘레 {roomQty(room).perimeterM}m
                </div>
                {DESIGN_SURFACE_KEYS.map((s) => {
                  const f = room[s];
                  const m = mats.find((x) => x.id === f.materialId);
                  return (
                    <button key={s} className="row" disabled={!canWrite} onClick={() => setPick(s)} style={{ gap: 8, padding: 8, border: '1px solid var(--line)', borderRadius: 10, background: 'none', textAlign: 'left', cursor: canWrite ? 'pointer' : 'default', width: '100%' }}>
                      <span style={{ width: 34, height: 34, borderRadius: 8, flex: 'none', background: m?.photoUrl ? `center / cover url("${m.photoUrl}")` : f.color, border: '1px solid var(--line)' }} />
                      <span className="col grow" style={{ gap: 0, minWidth: 0 }}>
                        <b className="sm">{DESIGN_SURFACES[s]}</b>
                        <span className="xs mut" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {m ? `${matLabel(m)} · ${n(m.price)}원/${m.unit}` : `색만 ${f.color}`}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </Card>
          ) : item ? (
            <Card title={DESIGN_FURNITURE[item.kind].label} right={canWrite ? <button className="btn xs ghost" onClick={remove}>지우기</button> : undefined}>
              <div className="col" style={{ gap: 8 }}>
                <div className="row" style={{ gap: 6 }}>
                  {(
                    [
                      ['w', '폭'],
                      ['d', '깊이'],
                      ['h', '높이'],
                    ] as const
                  ).map(([k, l]) => (
                    <MmInput key={k} label={l} value={item[k]} disabled={!canWrite} min={k === 'h' ? 50 : 100} max={k === 'h' ? 4000 : 10000} onChange={(x) => setItem({ [k]: x })} />
                  ))}
                </div>
                <div className="row wrap" style={{ gap: 6 }}>
                  <button className="btn sm" disabled={!canWrite} onClick={() => setItem({ rot: item.rot === 90 ? 0 : 90 })}>
                    90° 돌리기
                  </button>
                  <input type="color" value={item.color} disabled={!canWrite} onChange={(e) => setItem({ color: e.target.value })} style={{ width: 44, height: 32, padding: 2 }} aria-label="색" />
                </div>
              </div>
            </Card>
          ) : (
            <Card title="방 · 가구">
              <div className="col" style={{ gap: 2 }}>
                {data.rooms.map((r) => (
                  <button key={r.id} className="row" onClick={() => setSel(r.id)} style={{ gap: 8, background: 'none', border: 0, padding: '5px 0', textAlign: 'left', cursor: 'pointer' }}>
                    <span style={{ width: 12, height: 12, borderRadius: 3, background: r.floor.color }} />
                    <span className="sm grow">{r.name}</span>
                    <span className="xs mut">{roomQty(r).floorM2}㎡</span>
                  </button>
                ))}
                {!data.rooms.length && <div className="sm mut">아래 &lsquo;방 더하기&rsquo;로 시작해요.</div>}
                <div className="xs mut" style={{ marginTop: 6 }}>
                  평면에서 방을 끌어 옮기고, 고른 방의 파란 손잡이로 크기를 바꿔요(5cm 단위).
                </div>
              </div>
            </Card>
          )}
          {canWrite && (
            <Card title="더하기">
              <div className="col" style={{ gap: 8 }}>
                <button className="btn sm" onClick={addRoom}>
                  + 방 더하기
                </button>
                <div className="row wrap" style={{ gap: 4 }}>
                  {DESIGN_FURNITURE_KEYS.map((k) => (
                    <button key={k} className="btn xs ghost" onClick={() => addItem(k)}>
                      {DESIGN_FURNITURE[k].label}
                    </button>
                  ))}
                </div>
                <div className="xs mut">가구는 고른 방(없으면 거실) 가운데에 놓여요.</div>
              </div>
            </Card>
          )}
        </div>
      </div>

      {pick && room && (
        <FinishPicker
          surface={pick}
          current={room[pick]}
          known={mats}
          onClose={() => setPick(null)}
          onLoaded={(ms) => setMats((m) => merge(m, ms))}
          onPick={(f, m) => {
            setFinish(pick, f, m);
            setPick(null);
          }}
        />
      )}
      {toEst && <EstimateDialog designId={id} leadId={v.lead.id} onClose={() => setToEst(false)} />}
      <style>{`@media (max-width: 1100px) { .design-grid { grid-template-columns: 1fr !important; } }`}</style>
    </div>
  );
}

function merge(a: DesignMat[], b: DesignMat[]) {
  const m = new Map(a.map((x) => [x.id, x]));
  for (const x of b) m.set(x.id, x);
  return [...m.values()];
}

/** mm 를 cm 로 보여 주고 받는다 */
function MmInput({ label, value, onChange, disabled, min, max }: { label: string; value: number; onChange: (v: number) => void; disabled?: boolean; min: number; max: number }) {
  const [t, setT] = useState(String(value / 10));
  useEffect(() => setT(String(value / 10)), [value]);
  const commit = () => {
    const x = Math.round(Number(t) * 10);
    if (!Number.isFinite(x) || !t.trim()) return setT(String(value / 10));
    onChange(Math.min(max, Math.max(min, x)));
  };
  return (
    <label className="col xs" style={{ gap: 2, flex: 1, margin: 0 }}>
      <span className="mut">{label} cm</span>
      <input value={t} disabled={disabled} inputMode="decimal" onChange={(e) => setT(e.target.value.replace(/[^\d.]/g, ''))} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && commit()} />
    </label>
  );
}

function FinishPicker({
  surface,
  current,
  known,
  onClose,
  onLoaded,
  onPick,
}: {
  surface: DesignSurface;
  current: DesignFinish;
  known: DesignMat[];
  onClose: () => void;
  onLoaded: (m: DesignMat[]) => void;
  onPick: (f: DesignFinish, m?: DesignMat) => void;
}) {
  const [all, setAll] = useState<DesignMat[] | null>(null);
  const [cat, setCat] = useState<string>(SURFACE_CATS[surface][0]);
  const [q, setQ] = useState('');
  useEffect(() => {
    api<DesignMat[]>('designs/materials')
      .then((ms) => {
        setAll(ms);
        onLoaded(ms);
      })
      .catch((e: Error) => toast(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const cats = [...new Set([...SURFACE_CATS[surface], ...(all ?? known).map((m) => m.category)])];
  const list = (all ?? []).filter((m) => (q.trim() ? `${m.brand ?? ''} ${m.name} ${m.spec ?? ''}`.includes(q.trim()) : m.category === cat));
  return (
    <div className="modal show" style={{ zIndex: 150, paddingTop: 72 }} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="box col" style={{ gap: 12, width: 'min(760px, 96vw)', maxHeight: 'calc(100vh - 110px)', overflow: 'auto' }}>
        <div className="row" style={{ gap: 8 }}>
          <h2 style={{ margin: 0 }}>{DESIGN_SURFACES[surface]} 마감</h2>
          <span className="grow" />
          <button className="btn sm ghost" onClick={onClose}>
            닫기
          </button>
        </div>
        <div>
          <div className="xs mut" style={{ marginBottom: 6 }}>색만 (견적에는 안 들어가요)</div>
          <div className="row wrap" style={{ gap: 6 }}>
            {SWATCH.map((c) => (
              <button key={c} aria-label={c} onClick={() => onPick({ materialId: null, color: c })} style={{ width: 30, height: 30, borderRadius: 8, background: c, border: current.color === c && !current.materialId ? '2px solid #3b82f6' : '1px solid var(--line)', cursor: 'pointer' }} />
            ))}
            <input type="color" defaultValue={current.color} onChange={(e) => onPick({ materialId: null, color: e.target.value })} style={{ width: 44, height: 30, padding: 2 }} aria-label="다른 색" />
          </div>
        </div>
        <div className="row wrap" style={{ gap: 8 }}>
          <div className="seg">
            {cats.map((c) => (
              <button key={c} className={cat === c && !q ? 'on' : ''} onClick={() => (setCat(c), setQ(''))}>
                {c}
              </button>
            ))}
          </div>
          <input placeholder="이름 · 브랜드 찾기" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 200 }} />
        </div>
        {!all ? (
          <Empty>불러오는 중…</Empty>
        ) : list.length === 0 ? (
          <Empty>
            이 분류에 마감재가 없어요. <Link href="/mat">마감재 라이브러리</Link>에서 사진과 단가를 넣으면 여기서 고를 수 있어요.
          </Empty>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 8 }}>
            {list.map((m) => (
              <button
                key={m.id}
                onClick={() => onPick({ materialId: m.id, color: current.color }, m)}
                className="col"
                style={{ gap: 4, padding: 6, borderRadius: 10, border: current.materialId === m.id ? '2px solid #3b82f6' : '1px solid var(--line)', background: 'none', textAlign: 'left', cursor: 'pointer' }}
              >
                <span style={{ display: 'block', width: '100%', aspectRatio: '4 / 3', borderRadius: 6, background: m.photoUrl ? `center / cover url("${m.photoUrl}")` : '#eceae6' }} />
                <b className="sm">{matLabel(m)}</b>
                <span className="xs mut">
                  {m.spec ? `${m.spec} · ` : ''}
                  {n(m.price)}원/{m.unit}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

interface LinesView {
  lines: { space: string; trade: string; name: string; spec: string | null; unit: string; qty: number; price: number; guess: boolean }[];
  noMaterial: number;
  estimates: { id: string; no: string; version: number; title: string; status: string }[];
}

function EstimateDialog({ designId, leadId, onClose }: { designId: string; leadId: string; onClose: () => void }) {
  const [r, setR] = useState<LinesView | null>(null);
  const [target, setTarget] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ estimateId: string; no: string; added: number; guess: number } | null>(null);
  useEffect(() => {
    api<LinesView>(`designs/${designId}/lines`)
      .then(setR)
      .catch((e: Error) => toast(e.message));
  }, [designId]);
  const open = (r?.estimates ?? []).filter((e) => e.status !== 'CONTRACTED');
  const go = async () => {
    setBusy(true);
    try {
      setDone(await api(`designs/${designId}/estimate`, { body: target ? { estimateId: target } : {} }));
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const total = (r?.lines ?? []).reduce((a, l) => a + Math.round(l.qty * l.price), 0);
  return (
    <div className="modal show" style={{ zIndex: 150, paddingTop: 72 }} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="box col" style={{ gap: 12, width: 'min(760px, 96vw)', maxHeight: 'calc(100vh - 110px)', overflow: 'auto' }}>
        <div className="row" style={{ gap: 8 }}>
          <h2 style={{ margin: 0 }}>견적에 넣기</h2>
          <span className="grow" />
          <button className="btn sm ghost" onClick={onClose}>
            닫기
          </button>
        </div>
        {done ? (
          <div className="col" style={{ gap: 10 }}>
            <div className="note">
              {done.no} 견적에 {done.added}줄을 넣었어요.
              {done.guess ? ` 단위가 개 · 박스처럼 면적으로 셀 수 없는 ${done.guess}줄은 수량을 1로 넣었으니 견적에서 고쳐 주세요.` : ''}
            </div>
            <Link className="btn sm acc" href={`/lead?open=${leadId}&tab=est&est=${done.estimateId}`} style={{ alignSelf: 'flex-start' }}>
              견적서 열기
            </Link>
          </div>
        ) : !r ? (
          <Empty>불러오는 중…</Empty>
        ) : r.lines.length === 0 ? (
          <Empty>마감재를 고른 면이 없어요. 방을 누르고 바닥 · 벽 · 천장에 마감재 라이브러리 품목을 골라 주세요(색만 고른 면은 견적에 안 들어가요).</Empty>
        ) : (
          <>
            <div style={{ overflowX: 'auto' }}>
              <table className="tbl sm" style={{ width: '100%' }}>
                <thead>
                  <tr>
                    <th style={{ textAlign: 'left' }}>공간</th>
                    <th style={{ textAlign: 'left' }}>공종 · 품명</th>
                    <th style={{ textAlign: 'right' }}>수량</th>
                    <th style={{ textAlign: 'right' }}>단가</th>
                    <th style={{ textAlign: 'right' }}>금액</th>
                  </tr>
                </thead>
                <tbody>
                  {r.lines.map((l, i) => (
                    <tr key={i}>
                      <td>{l.space}</td>
                      <td>
                        <span className="xs mut">{l.trade}</span> {l.name}
                        {l.spec && <div className="xs mut">{l.spec}</div>}
                      </td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        {l.qty} {l.unit}
                        {l.guess && <span className="tag yel" style={{ marginLeft: 4 }}>확인</span>}
                      </td>
                      <td style={{ textAlign: 'right' }}>{n(l.price)}</td>
                      <td style={{ textAlign: 'right' }}>{n(Math.round(l.qty * l.price))}</td>
                    </tr>
                  ))}
                  <tr style={{ fontWeight: 700 }}>
                    <td colSpan={4}>합계 (VAT 별도 · 원가는 라이브러리 원가로 채워져요)</td>
                    <td style={{ textAlign: 'right' }}>{n(total)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div className="xs mut">면적은 문 · 창을 빼지 않은 값이에요. 로스(여유분)는 견적에서 더해 주세요. 마감재를 안 고른 면 {r.noMaterial}곳은 빠져요.</div>
            <div className="row wrap" style={{ gap: 8 }}>
              <select value={target} onChange={(e) => setTarget(e.target.value)} style={{ maxWidth: 360 }}>
                <option value="">새 견적 버전으로</option>
                {open.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.no} v{e.version} {e.title} 뒤에 더하기
                  </option>
                ))}
              </select>
              <span className="grow" />
              <button className="btn sm acc" disabled={busy} onClick={go}>
                {busy ? '넣는 중…' : `${r.lines.length}줄 넣기`}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
