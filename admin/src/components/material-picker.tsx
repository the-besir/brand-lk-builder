'use client';

import { useEffect, useState } from 'react';
import { MATERIAL_CATEGORIES, MATERIAL_TRADE } from '@the-besir/shared';
import { Empty, toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { full, type EstimateItem, type Material } from './interior';

/**
 * 견적에 마감재 라이브러리 품목 넣기. 여러 개 골라 한 번에 넣는다.
 * 줄 이름은 '브랜드 품명', 공종은 분류에서, 단가 · 단위는 라이브러리 값(원가는 볼 수 있을 때만, 못 보면 서버가 채운다).
 */
export function MaterialPicker({
  space,
  canSeeCost,
  onPick,
  onClose,
}: {
  space: string;
  canSeeCost: boolean;
  onPick: (rows: Omit<EstimateItem, 'id'>[]) => void;
  onClose: () => void;
}) {
  const [cat, setCat] = useState('');
  const [q, setQ] = useState('');
  const [list, setList] = useState<Material[] | null>(null);
  const [sel, setSel] = useState<Map<string, string>>(new Map()); // id → 수량 입력값

  useEffect(() => {
    api<Material[]>(`materials/options${cat ? `?category=${encodeURIComponent(cat)}` : ''}`)
      .then(setList)
      .catch((e: Error) => {
        toast(e.message);
        setList([]);
      });
  }, [cat]);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);

  const s = q.trim().toLowerCase();
  const shown = (list ?? []).filter((m) => !s || [m.name, m.brand ?? '', m.spec ?? ''].some((x) => x.toLowerCase().includes(s)));
  const toggle = (m: Material) =>
    setSel((x) => {
      const n = new Map(x);
      if (n.has(m.id)) n.delete(m.id);
      else n.set(m.id, '1');
      return n;
    });

  const add = () => {
    const all = new Map((list ?? []).map((m) => [m.id, m]));
    const rows = [...sel.entries()]
      .map(([id, qty]) => {
        const m = all.get(id);
        if (!m) return null;
        return {
          space,
          trade: MATERIAL_TRADE[m.category] ?? '기타·관리',
          name: `${m.brand ? `${m.brand} ` : ''}${m.name}`.slice(0, 100),
          spec: m.spec,
          unit: m.unit,
          qty: Number(qty) || 1,
          price: m.price,
          ...(canSeeCost ? { cost: m.cost ?? 0 } : {}),
          materialId: m.id,
        };
      })
      .filter((x): x is NonNullable<typeof x> => !!x);
    if (!rows.length) return toast('넣을 품목을 골라 주세요.');
    onPick(rows);
  };

  return (
    <div className="modal show" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="box wide col" style={{ gap: 10, maxHeight: '88vh' }}>
        <div className="row" style={{ gap: 8 }}>
          <h2 style={{ margin: 0 }}>마감재 라이브러리에서 넣기</h2>
          <span className="tag">{space}</span>
        </div>
        <div className="row wrap" style={{ gap: 8 }}>
          <select value={cat} onChange={(e) => setCat(e.target.value)} style={{ width: 'auto' }}>
            <option value="">전체 분류</option>
            {MATERIAL_CATEGORIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
          <input data-guard-skip value={q} onChange={(e) => setQ(e.target.value)} placeholder="품명 · 브랜드 · 색상" style={{ maxWidth: 220 }} autoFocus />
          <span className="grow" />
          <span className="sm mut">{sel.size}개 고름</span>
        </div>
        <div style={{ overflowY: 'auto', flex: 1, minHeight: 200 }}>
          {!list ? (
            <Empty>불러오는 중…</Empty>
          ) : shown.length === 0 ? (
            <Empty>{list.length ? '찾는 품목이 없어요.' : '라이브러리에 품목이 없어요. 마감재 라이브러리 메뉴에서 먼저 넣어 주세요.'}</Empty>
          ) : (
            <table>
              <tbody>
                {shown.map((m) => {
                  const on = sel.has(m.id);
                  return (
                    <tr key={m.id} onClick={() => toggle(m)} style={{ cursor: 'pointer', background: on ? 'var(--bg3)' : undefined }}>
                      <td style={{ width: 28 }}>
                        <input type="checkbox" checked={on} readOnly style={{ width: 'auto' }} />
                      </td>
                      <td style={{ width: 60 }}>
                        <div style={{ width: 52, height: 40, borderRadius: 6, overflow: 'hidden', background: 'var(--bg3)' }}>
                          {m.photoUrl && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={m.photoUrl} alt="" loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                          )}
                        </div>
                      </td>
                      <td className="sm mut" style={{ width: 80 }}>
                        {m.category}
                      </td>
                      <td>
                        <b>
                          {m.brand ? `${m.brand} ` : ''}
                          {m.name}
                        </b>
                        {m.spec && <div className="xs mut">{m.spec}</div>}
                      </td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }} className="sm">
                        {full(m.price)}원/{m.unit}
                        {canSeeCost && m.cost != null && <div className="xs mut">원가 {full(m.cost)}</div>}
                      </td>
                      <td style={{ width: 90 }} onClick={(e) => e.stopPropagation()}>
                        {on && (
                          <input
                            value={sel.get(m.id)}
                            inputMode="decimal"
                            onChange={(e) => setSel((x) => new Map(x).set(m.id, e.target.value.replace(/[^\d.]/g, '')))}
                            title="수량"
                            style={{ width: 70 }}
                          />
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
        <div className="row">
          <span className="xs mut">넣은 줄은 계약 뒤 현장 &lsquo;마감재&rsquo; 탭에서 &lsquo;계약 견적에서 불러오기&rsquo;로 손님 확정 후보가 돼요.</span>
          <span className="grow" />
          <button className="btn ghost" onClick={onClose}>
            닫기
          </button>
          <button className="btn acc" onClick={add}>
            {sel.size ? `${sel.size}개 넣기` : '넣기'}
          </button>
        </div>
      </div>
    </div>
  );
}
