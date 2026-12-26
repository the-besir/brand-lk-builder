'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ESTIMATE_UNITS, MATERIAL_CATEGORIES } from '@the-besir/shared';
import { Card, Empty, toast } from '@the-besir/ui';
import { api, useCan, useMe } from '@the-besir/web/client';
import { PricePanel, TemplatePanel } from '@/components/price-panel';
import { full, num, uploadMaterialPhoto, useVendorOptions, type Material } from '@/components/interior';

/**
 * 마감재 라이브러리: 바닥 · 벽 · 타일 · 주방 · 욕실 · 조명 · 도어 품목과 단가, 사진.
 * 현장 상세 '마감재' 탭에서 여기 품목을 골라 손님 확정 → 발주로 넘긴다.
 * 원가는 원가 열람 권한이 있을 때만 보이고 고칠 수 있다. 지우지 않고 '사용 안 함'으로 숨긴다.
 */
export default function MaterialsPage() {
  const { me } = useMe();
  const canWrite = me?.access.mat === 'WRITE';
  const can = useCan();
  const canSeeCost = me?.user.canSeeCost ?? false;
  const [tab, setTab] = useState<'mat' | 'price' | 'tpl'>('mat');
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get('tab');
    if (t === 'price' || t === 'tpl') setTab(t);
  }, []);
  const go = (t: 'mat' | 'price' | 'tpl') => {
    setTab(t);
    window.history.replaceState(null, '', t === 'mat' ? window.location.pathname : `?tab=${t}`);
  };
  return (
    <div className="col" style={{ gap: 14 }}>
      <div className="tabs">
        <button className={`tab ${tab === 'mat' ? 'on' : ''}`} onClick={() => go('mat')}>
          마감재
        </button>
        <button className={`tab ${tab === 'price' ? 'on' : ''}`} onClick={() => go('price')}>
          견적 단가표
        </button>
        <button className={`tab ${tab === 'tpl' ? 'on' : ''}`} onClick={() => go('tpl')}>
          견적 템플릿
        </button>
      </div>
      {tab === 'mat' ? <MaterialsLibrary /> : tab === 'price' ? <PricePanel canWrite={canWrite && can('set.guide')} canSeeCost={canSeeCost} /> : <TemplatePanel canWrite={canWrite && can('set.template')} canSeeCost={canSeeCost} />}
    </div>
  );
}

function MaterialsLibrary() {
  const { me } = useMe();
  const can = useCan();
  const canWrite = me?.access.mat === 'WRITE' && can('set.catalog');
  const canSeeCost = me?.user.canSeeCost ?? false;
  const [rows, setRows] = useState<Material[] | null>(null);
  const [cat, setCat] = useState('');
  const [q, setQ] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [editing, setEditing] = useState<Material | 'new' | null>(null);

  const reload = useCallback(() => {
    api<Material[]>(`materials${showAll ? '?all=1' : ''}`)
      .then(setRows)
      .catch((e: Error) => toast(e.message));
  }, [showAll]);
  useEffect(reload, [reload]);

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (rows ?? []).filter(
      (m) => (!cat || m.category === cat) && (!s || [m.name, m.brand ?? '', m.spec ?? '', m.vendor?.name ?? ''].some((x) => x.toLowerCase().includes(s))),
    );
  }, [rows, cat, q]);
  const count = (c: string) => (rows ?? []).filter((m) => m.category === c).length;

  const save = async (id: string | null, body: Record<string, unknown>) => {
    try {
      const m = await api<Material>(id ? `materials/${id}` : 'materials', { method: id ? 'PATCH' : 'POST', body });
      setRows((rs) => (id ? (rs?.map((r) => (r.id === id ? m : r)) ?? null) : [m, ...(rs ?? [])]));
      setEditing(null);
      toast(id ? '고쳤어요.' : '마감재를 더했어요.');
    } catch (e) {
      toast((e as Error).message);
    }
  };

  return (
    <div className="col" style={{ gap: 14 }}>
      <div className="row wrap" style={{ gap: 8 }}>
        <div className="seg" style={{ overflowX: 'auto', maxWidth: '100%' }}>
          <button className={cat === '' ? 'on' : ''} onClick={() => setCat('')}>
            전체 {rows?.length ?? ''}
          </button>
          {MATERIAL_CATEGORIES.map((c) => (
            <button key={c} className={cat === c ? 'on' : ''} onClick={() => setCat(c)}>
              {c} {count(c) || ''}
            </button>
          ))}
        </div>
      </div>
      <div className="row wrap" style={{ gap: 8 }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="품명 · 브랜드 · 색상 · 업체" style={{ maxWidth: 220 }} />
        <label className="row sm" style={{ gap: 4, width: 'auto', margin: 0 }}>
          <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} style={{ width: 'auto' }} />
          사용 안 함도 보기
        </label>
        <span className="grow" />
        {canWrite && (
          <button className="btn sm acc" onClick={() => setEditing('new')}>
            + 마감재
          </button>
        )}
      </div>

      {!rows ? (
        <Card>
          <Empty>불러오는 중…</Empty>
        </Card>
      ) : shown.length === 0 ? (
        <Card>
          <Empty>{rows.length ? '조건에 맞는 마감재가 없어요.' : '마감재가 없어요. 자주 쓰는 바닥재 · 벽지 · 타일 · 수전 · 조명을 사진과 함께 넣어 두면 현장에서 손님과 고를 때 바로 꺼내 써요.'}</Empty>
        </Card>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: 12 }}>
          {shown.map((m) => (
            <div key={m.id} className="card" style={{ padding: 0, overflow: 'hidden', opacity: m.active ? 1 : 0.5, display: 'flex', flexDirection: 'column' }}>
              <div style={{ aspectRatio: '4 / 3', background: 'var(--bg3)', display: 'grid', placeItems: 'center' }}>
                {m.photoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={m.photoUrl} alt={m.name} loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                ) : (
                  <span className="xs mut">사진 없음</span>
                )}
              </div>
              <div className="col" style={{ gap: 3, padding: '10px 12px 12px', flex: 1 }}>
                <div className="row" style={{ gap: 6 }}>
                  <span className="tag">{m.category}</span>
                  {!m.active && <span className="tag red">사용 안 함</span>}
                  <span className="grow" />
                  {m.used > 0 && <span className="xs mut">현장 {m.used}회</span>}
                </div>
                <div className="b" style={{ marginTop: 4 }}>
                  {m.brand && <span className="mut">{m.brand} </span>}
                  {m.name}
                </div>
                {m.spec && <div className="sm mut">{m.spec}</div>}
                <div className="row" style={{ marginTop: 'auto', paddingTop: 6, alignItems: 'baseline' }}>
                  <span className="b">{m.price ? `${full(m.price)}원` : <span className="mut">단가 미정</span>}</span>
                  <span className="xs mut">/{m.unit}</span>
                  <span className="grow" />
                  {canSeeCost && m.cost != null && <span className="xs mut">원가 {full(m.cost)}</span>}
                </div>
                {m.vendor && <div className="xs mut">{m.vendor.name}</div>}
                {canWrite && (
                  <button className="btn sm ghost" style={{ marginTop: 6 }} onClick={() => setEditing(m)}>
                    고치기
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      <div className="xs mut">단가는 VAT 포함 판매 단가예요. 원가는 원가 열람 권한이 있는 사람만 봐요. 현장에 쓰인 품목은 지우는 대신 &lsquo;사용 안 함&rsquo;으로 숨겨요.</div>

      {editing && (
        <MaterialDialog
          m={editing === 'new' ? undefined : editing}
          defaultCategory={cat || MATERIAL_CATEGORIES[0]}
          canSeeCost={canSeeCost}
          onClose={() => setEditing(null)}
          onSave={(b) => save(editing === 'new' ? null : editing.id, b)}
        />
      )}
    </div>
  );
}

function MaterialDialog({
  m,
  defaultCategory,
  canSeeCost,
  onSave,
  onClose,
}: {
  m?: Material;
  defaultCategory: string;
  canSeeCost: boolean;
  onSave: (b: Record<string, unknown>) => void;
  onClose: () => void;
}) {
  const vendors = useVendorOptions();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [photo, setPhoto] = useState<{ id: string | null; url: string | null }>({ id: m?.photoId ?? null, url: m?.photoUrl ?? null });
  const [f, setF] = useState({
    category: m?.category ?? defaultCategory,
    brand: m?.brand ?? '',
    name: m?.name ?? '',
    spec: m?.spec ?? '',
    unit: m?.unit ?? '개',
    price: m?.price ? String(m.price) : '',
    cost: m?.cost != null ? String(m.cost) : '',
    vendorId: m?.vendorId ?? '',
    memo: m?.memo ?? '',
    active: m?.active ?? true,
  });

  const pick = async (file?: File) => {
    if (!file) return;
    setBusy(true);
    try {
      const id = await uploadMaterialPhoto(file);
      setPhoto({ id, url: URL.createObjectURL(file) });
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const submit = () => {
    if (!f.name.trim()) return toast('품명을 넣어 주세요.');
    const b: Record<string, unknown> = {
      category: f.category,
      brand: f.brand || (m ? null : undefined),
      name: f.name,
      spec: f.spec || (m ? null : undefined),
      unit: f.unit || '개',
      price: num(f.price) ?? 0,
      vendorId: f.vendorId || (m ? null : undefined),
      memo: f.memo || (m ? null : undefined),
    };
    if (canSeeCost) b.cost = num(f.cost) ?? (m ? null : undefined);
    if (!m || photo.id !== m.photoId) b.photoId = photo.id ?? (m ? null : undefined);
    if (m) b.active = f.active;
    onSave(b);
  };

  return (
    <div className="modal show" onMouseDown={(ev) => ev.target === ev.currentTarget && onClose()}>
      <div className="box wide col" style={{ gap: 10 }}>
        <h2 style={{ margin: 0 }}>{m ? '마감재 고치기' : '마감재 더하기'}</h2>
        <div className="row" style={{ gap: 14, alignItems: 'flex-start' }}>
          <div className="col" style={{ gap: 6, width: 160, flex: 'none' }}>
            <div
              onClick={() => fileRef.current?.click()}
              style={{ width: 160, height: 120, borderRadius: 10, background: 'var(--bg3)', display: 'grid', placeItems: 'center', cursor: 'pointer', overflow: 'hidden' }}
            >
              {photo.url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={photo.url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              ) : (
                <span className="xs mut">{busy ? '올리는 중…' : '+ 사진'}</span>
              )}
            </div>
            <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => pick(e.target.files?.[0])} />
            {photo.url && (
              <button className="btn sm ghost" onClick={() => setPhoto({ id: null, url: null })}>
                사진 빼기
              </button>
            )}
          </div>
          <div className="fg fg2" style={{ flex: 1 }}>
            <div>
              <label>분류</label>
              <select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>
                {MATERIAL_CATEGORIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </div>
            <div>
              <label>브랜드</label>
              <input value={f.brand} onChange={(e) => setF({ ...f, brand: e.target.value })} placeholder="예: 동화, LX, 한샘" />
            </div>
            <div>
              <label>품명</label>
              <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="예: 진그란데 강마루" />
            </div>
            <div>
              <label>모델 · 색상 · 규격</label>
              <input value={f.spec} onChange={(e) => setF({ ...f, spec: e.target.value })} placeholder="예: 내추럴 오크 / 600×600" />
            </div>
            <div>
              <label>단위</label>
              <input value={f.unit} list="mat-units" onChange={(e) => setF({ ...f, unit: e.target.value })} />
              <datalist id="mat-units">
                {ESTIMATE_UNITS.map((u) => (
                  <option key={u} value={u} />
                ))}
              </datalist>
            </div>
            <div>
              <label>판매 단가 (원, VAT 포함)</label>
              <input inputMode="numeric" value={f.price ? full(num(f.price)) : ''} onChange={(e) => setF({ ...f, price: e.target.value })} />
            </div>
            {canSeeCost && (
              <div>
                <label>원가 (원)</label>
                <input inputMode="numeric" value={f.cost ? full(num(f.cost)) : ''} onChange={(e) => setF({ ...f, cost: e.target.value })} />
              </div>
            )}
            <div>
              <label>거래 업체</label>
              <select value={f.vendorId} onChange={(e) => setF({ ...f, vendorId: e.target.value })}>
                <option value="">–</option>
                {vendors.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} · {v.trade}
                  </option>
                ))}
              </select>
            </div>
            <div style={{ gridColumn: '1 / -1' }}>
              <label>메모</label>
              <input value={f.memo} onChange={(e) => setF({ ...f, memo: e.target.value })} placeholder="예: 납기 1주, 샘플 사무실 보관" />
            </div>
          </div>
        </div>
        <div className="row">
          {m && (
            <label className="row sm" style={{ gap: 4, width: 'auto', margin: 0 }}>
              <input type="checkbox" checked={!f.active} onChange={(e) => setF({ ...f, active: !e.target.checked })} style={{ width: 'auto' }} />
              사용 안 함
            </label>
          )}
          <span className="grow" />
          <button className="btn ghost" onClick={onClose}>
            취소
          </button>
          <button className="btn acc" disabled={busy} onClick={submit}>
            {m ? '고치기' : '더하기'}
          </button>
        </div>
      </div>
    </div>
  );
}
