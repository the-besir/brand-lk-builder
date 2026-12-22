'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ESTIMATE_SPACES, ESTIMATE_UNITS, PRICE_BASIS, PRICE_BASIS_KEYS, TRADES } from '@the-besir/shared';
import { Card, Empty, toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { full, num, type EstimateSummary } from './interior';
import type { PriceItemRow, TemplateRow } from './template-picker';

const order = (t: string) => {
  const i = (TRADES as readonly string[]).indexOf(t);
  return i < 0 ? 99 : i;
};

/** 마감재 라이브러리 '견적 단가표' 탭: 공종별 품목 · 판매 단가 · 원가 · 수량 기준, 최근 견적 평균과 비교 */
export function PricePanel({ canWrite, canSeeCost }: { canWrite: boolean; canSeeCost: boolean }) {
  const [rows, setRows] = useState<PriceItemRow[] | null>(null);
  const [trade, setTrade] = useState('');
  const [q, setQ] = useState('');
  const [all, setAll] = useState(false);
  const [editing, setEditing] = useState<PriceItemRow | 'new' | null>(null);

  const reload = useCallback(() => {
    api<PriceItemRow[]>(`price/items${all ? '?all=1' : ''}`)
      .then(setRows)
      .catch((e: Error) => toast(e.message));
  }, [all]);
  useEffect(reload, [reload]);

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (rows ?? []).filter((r) => (!trade || r.trade === trade) && (!s || [r.name, r.spec ?? '', r.memo ?? ''].some((x) => x.toLowerCase().includes(s))));
  }, [rows, trade, q]);

  const save = async (id: string | null, body: Record<string, unknown>) => {
    try {
      await api(id ? `price/items/${id}` : 'price/items', { method: id ? 'PATCH' : 'POST', body });
      toast(id ? '고쳤어요.' : '단가표에 넣었어요.');
      setEditing(null);
      reload();
    } catch (e) {
      toast((e as Error).message);
    }
  };
  const importEst = async () => {
    if (!confirm('지난 1년 견적에 쓴 항목을 단가표로 가져올까요? 같은 공종 · 품명 · 규격 · 단위끼리 묶어 가운데 단가로 넣고, 이미 있는 항목은 건너뛰어요.')) return;
    try {
      const r = await api<{ created: number; scanned: number }>('price/items/import', { method: 'POST' });
      toast(r.created ? `견적 줄 ${r.scanned}개에서 ${r.created}개 항목을 가져왔어요.` : '새로 가져올 항목이 없어요.');
      reload();
    } catch (e) {
      toast((e as Error).message);
    }
  };

  if (!rows)
    return (
      <Card>
        <Empty>불러오는 중…</Empty>
      </Card>
    );
  const trades = [...new Set(rows.map((r) => r.trade))].sort((a, b) => order(a) - order(b));

  return (
    <div className="col" style={{ gap: 12 }}>
      <div className="row wrap" style={{ gap: 8 }}>
        <select value={trade} onChange={(e) => setTrade(e.target.value)} style={{ width: 'auto' }}>
          <option value="">전체 공종 {rows.length}</option>
          {trades.map((t) => (
            <option key={t} value={t}>
              {t} {rows.filter((r) => r.trade === t).length}
            </option>
          ))}
        </select>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="품명 · 규격 찾기" style={{ maxWidth: 240 }} />
        <label className="row sm" style={{ gap: 4 }}>
          <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} style={{ width: 'auto' }} />
          안 쓰는 항목도 보기
        </label>
        <span className="grow" />
        {canWrite && (
          <>
            <button className="btn sm" onClick={importEst}>
              지난 견적에서 가져오기
            </button>
            <button className="btn sm acc" onClick={() => setEditing('new')}>
              + 항목
            </button>
          </>
        )}
      </div>
      {editing === 'new' && <PriceForm canSeeCost={canSeeCost} onCancel={() => setEditing(null)} onSave={(b) => save(null, b)} />}
      <Card>
        {shown.length === 0 ? (
          <Empty>{rows.length ? '찾는 항목이 없어요.' : '단가표가 비어 있어요. “지난 견적에서 가져오기”로 시작하거나 “+ 항목”으로 넣어 주세요.'}</Empty>
        ) : (
          <table>
            <thead>
              <tr>
                <th>공종</th>
                <th>품명 · 규격</th>
                <th>기본 공간</th>
                <th>수량 기준</th>
                <th style={{ textAlign: 'right' }}>판매 단가</th>
                {canSeeCost && <th style={{ textAlign: 'right' }}>원가</th>}
                <th style={{ textAlign: 'right' }} title="최근 180일 견적에서 같은 항목에 쓴 평균 단가">최근 견적 평균</th>
                {canWrite && <th />}
              </tr>
            </thead>
            <tbody>
              {shown.map((r) =>
                editing !== 'new' && editing?.id === r.id ? (
                  <tr key={r.id}>
                    <td colSpan={canSeeCost ? 8 : 7}>
                      <PriceForm p={r} canSeeCost={canSeeCost} onCancel={() => setEditing(null)} onSave={(b) => save(r.id, b)} />
                    </td>
                  </tr>
                ) : (
                  <tr key={r.id} style={{ opacity: r.active ? 1 : 0.5 }}>
                    <td className="sm">{r.trade}</td>
                    <td>
                      <span className="b">{r.name}</span>
                      {r.spec && <span className="xs mut"> {r.spec}</span>}
                      {r.memo && <div className="xs mut">{r.memo}</div>}
                    </td>
                    <td className="sm">{r.space}</td>
                    <td className="sm">
                      {r.basis === 'PYEONG' ? `평형 × ${r.qty}` : r.qty} {r.unit}
                    </td>
                    <td style={{ textAlign: 'right' }} className="b">
                      {full(r.price)}
                    </td>
                    {canSeeCost && (
                      <td style={{ textAlign: 'right' }} className="mut">
                        {full(r.cost ?? 0)}
                        {r.price > 0 && (r.cost ? <div className="xs">이익 {Math.round(((r.price - r.cost) / r.price) * 100)}%</div> : <div className="xs red">원가 없음</div>)}
                      </td>
                    )}
                    <td style={{ textAlign: 'right' }} className="sm">
                      {r.recent ? (
                        <>
                          {full(r.recent.avg)}
                          <div className={`xs ${Math.abs(r.recent.avg - r.price) / Math.max(1, r.price) > 0.1 ? 'red' : 'mut'}`}>
                            {r.recent.count}건 ·{' '}
                            {r.recent.avg === r.price ? '같음' : `단가표보다 ${r.recent.avg > r.price ? '+' : '−'}${Math.round((Math.abs(r.recent.avg - r.price) / Math.max(1, r.price)) * 100)}%`}
                          </div>
                        </>
                      ) : (
                        <span className="mut">–</span>
                      )}
                    </td>
                    {canWrite && (
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <button className="btn sm ghost" onClick={() => setEditing(r)}>
                          고치기
                        </button>
                        <button
                          className="btn sm ghost dan"
                          onClick={async () => {
                            if (!confirm(`'${r.name}'을 지울까요?${r.templateCount ? ` 템플릿 ${r.templateCount}곳에서도 빠져요.` : ''} 잠깐 안 쓰려면 고치기에서 '안 씀'을 고르세요.`)) return;
                            try {
                              await api(`price/items/${r.id}`, { method: 'DELETE' });
                              toast('지웠어요.');
                              reload();
                            } catch (e) {
                              toast((e as Error).message);
                            }
                          }}
                        >
                          지우기
                        </button>
                      </td>
                    )}
                  </tr>
                ),
              )}
            </tbody>
          </table>
        )}
      </Card>
      <div className="xs mut">
        단가 · 원가는 공급가(VAT 별도). &lsquo;평형 × 수량&rsquo; 항목은 견적에 넣을 때 평형을 곱해 수량을 정해요 (예: 도배 평형 × 2.5평). 최근 견적 평균이 단가표와 10% 넘게 다르면 빨간색이에요.
      </div>
    </div>
  );
}

function PriceForm({ p, canSeeCost, onSave, onCancel }: { p?: PriceItemRow; canSeeCost: boolean; onSave: (b: Record<string, unknown>) => void; onCancel: () => void }) {
  const [f, setF] = useState({
    trade: p?.trade ?? (TRADES[0] as string),
    space: p?.space ?? '공통',
    name: p?.name ?? '',
    spec: p?.spec ?? '',
    unit: p?.unit ?? '식',
    price: p ? full(p.price) : '',
    cost: p?.cost != null ? full(p.cost) : '',
    basis: p?.basis ?? 'EA',
    qty: String(p?.qty ?? 1),
    memo: p?.memo ?? '',
    active: p?.active ?? true,
  });
  const submit = () => {
    if (!f.name.trim()) return toast('품명을 넣어 주세요.');
    const qty = Number(f.qty);
    if (!(qty >= 0)) return toast('수량을 숫자로 넣어 주세요.');
    const b: Record<string, unknown> = {
      trade: f.trade,
      space: f.space.trim() || '공통',
      name: f.name,
      spec: f.spec.trim() || null,
      unit: f.unit,
      price: num(f.price) ?? 0,
      basis: f.basis,
      qty,
      memo: f.memo.trim() || null,
    };
    if (canSeeCost) b.cost = num(f.cost) ?? 0;
    if (p) b.active = f.active;
    onSave(b);
  };
  return (
    <div className="note col" style={{ gap: 8 }}>
      <div className="fg" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
        <div>
          <label>공종</label>
          <select value={f.trade} onChange={(e) => setF({ ...f, trade: e.target.value })}>
            {TRADES.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </div>
        <div style={{ gridColumn: 'span 2' }}>
          <label>품명</label>
          <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="예: 실크 벽지 도배" />
        </div>
        <div>
          <label>규격</label>
          <input value={f.spec} onChange={(e) => setF({ ...f, spec: e.target.value })} placeholder="예: LG 베스띠" />
        </div>
        <div>
          <label>기본 공간</label>
          <input value={f.space} list="price-spaces" onChange={(e) => setF({ ...f, space: e.target.value })} />
          <datalist id="price-spaces">
            {ESTIMATE_SPACES.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </div>
        <div>
          <label>단위</label>
          <input value={f.unit} list="price-units" onChange={(e) => setF({ ...f, unit: e.target.value })} />
          <datalist id="price-units">
            {ESTIMATE_UNITS.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </div>
        <div>
          <label>수량 기준</label>
          <select value={f.basis} onChange={(e) => setF({ ...f, basis: e.target.value })}>
            {PRICE_BASIS_KEYS.map((k) => (
              <option key={k} value={k}>
                {PRICE_BASIS[k]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label>{f.basis === 'PYEONG' ? '평당 수량' : '기본 수량'}</label>
          <input value={f.qty} inputMode="decimal" onChange={(e) => setF({ ...f, qty: e.target.value.replace(/[^\d.]/g, '') })} />
        </div>
        <div>
          <label>판매 단가 (원)</label>
          <input value={f.price} inputMode="numeric" onChange={(e) => setF({ ...f, price: full(num(e.target.value)) })} />
        </div>
        {canSeeCost && (
          <div>
            <label>원가 단가 (원)</label>
            <input value={f.cost} inputMode="numeric" onChange={(e) => setF({ ...f, cost: full(num(e.target.value)) })} />
          </div>
        )}
        <div style={{ gridColumn: 'span 2' }}>
          <label>메모</label>
          <input value={f.memo} onChange={(e) => setF({ ...f, memo: e.target.value })} />
        </div>
      </div>
      <div className="row" style={{ gap: 8 }}>
        {p && (
          <label className="row sm" style={{ gap: 4 }}>
            <input type="checkbox" checked={!f.active} onChange={(e) => setF({ ...f, active: !e.target.checked })} style={{ width: 'auto' }} />안 씀 (견적에서 숨김)
          </label>
        )}
        <span className="grow" />
        <button className="btn ghost" onClick={onCancel}>
          취소
        </button>
        <button className="btn acc" onClick={submit}>
          {p ? '고치기' : '넣기'}
        </button>
      </div>
    </div>
  );
}

/** 마감재 라이브러리 '견적 템플릿' 탭: 단가표 항목 묶음 만들기 · 고치기, 계약 견적으로 만들기 */
export function TemplatePanel({ canWrite, canSeeCost }: { canWrite: boolean; canSeeCost: boolean }) {
  const [ts, setTs] = useState<TemplateRow[] | null>(null);
  const [items, setItems] = useState<PriceItemRow[]>([]);
  const [editing, setEditing] = useState<TemplateRow | 'new' | null>(null);
  const [fromOpen, setFromOpen] = useState(false);

  const reload = useCallback(() => {
    Promise.all([api<TemplateRow[]>('price/templates?all=1'), api<PriceItemRow[]>('price/items')])
      .then(([t, i]) => {
        setTs(t);
        setItems(i);
      })
      .catch((e: Error) => toast(e.message));
  }, []);
  useEffect(reload, [reload]);

  if (!ts)
    return (
      <Card>
        <Empty>불러오는 중…</Empty>
      </Card>
    );
  return (
    <div className="col" style={{ gap: 12 }}>
      {canWrite && !editing && (
        <div className="row" style={{ gap: 8 }}>
          <span className="grow" />
          <button className="btn sm" onClick={() => setFromOpen(true)}>
            견적으로 템플릿 만들기
          </button>
          <button className="btn sm acc" onClick={() => setEditing('new')} disabled={!items.length} title={items.length ? '' : '단가표에 항목을 먼저 넣어 주세요'}>
            + 템플릿
          </button>
        </div>
      )}
      {editing ? (
        <TemplateForm
          t={editing === 'new' ? undefined : editing}
          items={items}
          canSeeCost={canSeeCost}
          onCancel={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            reload();
          }}
        />
      ) : ts.length === 0 ? (
        <Card>
          <Empty>템플릿이 없어요. 잘 나온 계약 견적으로 바로 만들거나, 단가표 항목을 골라 만들어 주세요.</Empty>
        </Card>
      ) : (
        ts.map((t) => {
          const supply30 = t.lines.reduce((a, l) => a + Math.round((l.basis === 'PYEONG' ? l.qty * 30 : l.qty) * l.price), 0);
          const trades = [...new Set(t.lines.map((l) => l.trade))].sort((a, b) => order(a) - order(b));
          return (
            <div key={t.id} className="card col" style={{ gap: 6, opacity: t.active ? 1 : 0.55 }}>
              <div className="row wrap" style={{ gap: 8 }}>
                <b>{t.name}</b>
                {!t.active && <span className="tag">안 씀</span>}
                <span className="sm mut">
                  {t.lines.length}줄 · 30평 기준 공급가 약 {full(supply30)}원
                </span>
                <span className="grow" />
                {canWrite && (
                  <>
                    <button className="btn sm ghost" onClick={() => setEditing(t)}>
                      고치기
                    </button>
                    <button
                      className="btn sm ghost dan"
                      onClick={async () => {
                        if (!confirm(`'${t.name}' 템플릿을 지울까요? 단가표 항목은 그대로 남아요.`)) return;
                        try {
                          await api(`price/templates/${t.id}`, { method: 'DELETE' });
                          toast('지웠어요.');
                          reload();
                        } catch (e) {
                          toast((e as Error).message);
                        }
                      }}
                    >
                      지우기
                    </button>
                  </>
                )}
              </div>
              {t.desc && <div className="xs mut">{t.desc}</div>}
              <div className="row wrap" style={{ gap: 4 }}>
                {trades.map((tr) => (
                  <span key={tr} className="tag w">
                    {tr} {t.lines.filter((l) => l.trade === tr).length}
                  </span>
                ))}
              </div>
            </div>
          );
        })
      )}
      {fromOpen && (
        <FromEstimate
          onClose={() => setFromOpen(false)}
          onDone={() => {
            setFromOpen(false);
            reload();
          }}
        />
      )}
    </div>
  );
}

interface Line {
  _k: number;
  priceItemId: string;
  space: string;
  basis: string;
  qty: string;
}
let lk = 0;

function TemplateForm({ t, items, canSeeCost, onCancel, onSaved }: { t?: TemplateRow; items: PriceItemRow[]; canSeeCost: boolean; onCancel: () => void; onSaved: () => void }) {
  const [name, setName] = useState(t?.name ?? '');
  const [desc, setDesc] = useState(t?.desc ?? '');
  const [active, setActive] = useState(t?.active ?? true);
  const [lines, setLines] = useState<Line[]>(() => (t?.lines ?? []).map((l) => ({ _k: ++lk, priceItemId: l.priceItemId, space: l.space, basis: l.basis, qty: String(l.qty) })));
  const [add, setAdd] = useState('');
  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const [busy, setBusy] = useState(false);

  const addItem = (id: string) => {
    const i = byId.get(id);
    if (!i) return;
    setLines((ls) => [...ls, { _k: ++lk, priceItemId: i.id, space: i.space, basis: i.basis, qty: String(i.qty) }]);
    setAdd('');
  };
  const set = (k: number, p: Partial<Line>) => setLines((ls) => ls.map((l) => (l._k === k ? { ...l, ...p } : l)));
  const supply30 = lines.reduce((a, l) => {
    const i = byId.get(l.priceItemId);
    const q = Number(l.qty) || 0;
    return a + (i ? Math.round((l.basis === 'PYEONG' ? q * 30 : q) * i.price) : 0);
  }, 0);

  const save = async () => {
    if (!name.trim()) return toast('템플릿 이름을 넣어 주세요.');
    if (!lines.length) return toast('항목을 하나 이상 넣어 주세요.');
    setBusy(true);
    try {
      const body = { name, desc: desc.trim() || null, active, items: lines.map((l) => ({ priceItemId: l.priceItemId, space: l.space.trim() || '공통', basis: l.basis, qty: Number(l.qty) || 0 })) };
      await api(t ? `price/templates/${t.id}` : 'price/templates', { method: t ? 'PUT' : 'POST', body });
      toast(t ? '템플릿을 고쳤어요.' : '템플릿을 만들었어요.');
      onSaved();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const grouped = [...items].sort((a, b) => order(a.trade) - order(b.trade));
  return (
    <div className="card col" style={{ gap: 10 }}>
      <div className="fg fg2">
        <div>
          <label>템플릿 이름</label>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="예: 아파트 전체 리모델링 (30평대)" />
        </div>
        <div>
          <label>설명</label>
          <input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="예: 철거 · 설비 · 도배 · 바닥 · 욕실 2개 포함" />
        </div>
      </div>
      <table>
        <thead>
          <tr>
            <th>공종 · 품명</th>
            <th style={{ width: 120 }}>공간</th>
            <th style={{ width: 140 }}>수량 기준</th>
            <th style={{ width: 90 }}>수량</th>
            <th style={{ textAlign: 'right' }}>단가</th>
            {canSeeCost && <th style={{ textAlign: 'right' }}>원가</th>}
            <th />
          </tr>
        </thead>
        <tbody>
          {lines.map((l, idx) => {
            const i = byId.get(l.priceItemId);
            return (
              <tr key={l._k}>
                <td>
                  <span className="xs mut">{i?.trade ?? '?'} · </span>
                  {i?.name ?? <span className="red">단가표에서 빠진 항목</span>}
                  {i?.spec && <span className="xs mut"> {i.spec}</span>}
                </td>
                <td>
                  <input value={l.space} list="tpl-spaces" onChange={(e) => set(l._k, { space: e.target.value })} />
                </td>
                <td>
                  <select value={l.basis} onChange={(e) => set(l._k, { basis: e.target.value })}>
                    {PRICE_BASIS_KEYS.map((k) => (
                      <option key={k} value={k}>
                        {PRICE_BASIS[k]}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <input value={l.qty} inputMode="decimal" onChange={(e) => set(l._k, { qty: e.target.value.replace(/[^\d.]/g, '') })} />
                </td>
                <td style={{ textAlign: 'right' }}>
                  {full(i?.price ?? 0)}
                  <span className="xs mut"> /{i?.unit}</span>
                </td>
                {canSeeCost && (
                  <td style={{ textAlign: 'right' }} className="mut">
                    {full(i?.cost ?? 0)}
                  </td>
                )}
                <td style={{ whiteSpace: 'nowrap' }}>
                  <button className="btn sm ghost" disabled={idx === 0} onClick={() => setLines((ls) => [...ls.slice(0, idx - 1), ls[idx]!, ls[idx - 1]!, ...ls.slice(idx + 1)])}>
                    ↑
                  </button>
                  <button className="btn sm ghost dan" onClick={() => setLines((ls) => ls.filter((x) => x._k !== l._k))}>
                    ✕
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <datalist id="tpl-spaces">
        {ESTIMATE_SPACES.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
      <div className="row wrap" style={{ gap: 8 }}>
        <select value={add} onChange={(e) => addItem(e.target.value)} style={{ maxWidth: 420 }}>
          <option value="">+ 단가표에서 항목 넣기</option>
          {grouped.map((i) => (
            <option key={i.id} value={i.id}>
              {i.trade} · {i.name}
              {i.spec ? ` ${i.spec}` : ''} ({full(i.price)}원/{i.unit})
            </option>
          ))}
        </select>
        <span className="sm mut">30평 기준 공급가 약 {full(supply30)}원</span>
        <span className="grow" />
        {t && (
          <label className="row sm" style={{ gap: 4 }}>
            <input type="checkbox" checked={!active} onChange={(e) => setActive(!e.target.checked)} style={{ width: 'auto' }} />안 씀
          </label>
        )}
        <button className="btn ghost" onClick={onCancel}>
          취소
        </button>
        <button className="btn acc" disabled={busy} onClick={save}>
          {t ? '고치기' : '만들기'}
        </button>
      </div>
    </div>
  );
}

function FromEstimate({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [list, setList] = useState<EstimateSummary[] | null>(null);
  const [id, setId] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api<EstimateSummary[]>('estimates')
      .then((l) => {
        const s = [...l].sort((a, b) => (a.status === 'CONTRACTED' ? -1 : 0) - (b.status === 'CONTRACTED' ? -1 : 0));
        setList(s);
        if (s[0]) setId(s[0].id);
      })
      .catch((e: Error) => toast(e.message));
  }, []);
  const go = async () => {
    if (!id) return toast('견적을 골라 주세요.');
    setBusy(true);
    try {
      const r = await api<{ created: number; template: TemplateRow }>('price/templates/from-estimate', { body: { estimateId: id, name } });
      toast(`'${r.template.name}' 템플릿을 만들었어요.${r.created ? ` 단가표에 없던 항목 ${r.created}개도 넣었어요.` : ''}`);
      onDone();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="modal show" style={{ zIndex: 150, paddingTop: 72 }} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="box col" style={{ gap: 12, width: 'min(520px, 94vw)' }}>
        <h2 style={{ margin: 0 }}>견적으로 템플릿 만들기</h2>
        <div className="sm">잘 나온 견적의 줄을 그대로 템플릿으로 만들어요. 단가표에 없는 항목은 그 견적 단가 · 원가로 단가표에 같이 넣어요. 단위가 &lsquo;평&rsquo;인 줄은 평형 비례로 바꿔요.</div>
        {!list ? (
          <Empty>불러오는 중…</Empty>
        ) : (
          <div className="fg">
            <div>
              <label>견적</label>
              <select value={id} onChange={(e) => setId(e.target.value)}>
                {list.slice(0, 100).map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.status === 'CONTRACTED' ? '[계약] ' : ''}
                    {e.no} v{e.version} · {e.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label>템플릿 이름 (비우면 견적 제목)</label>
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="예: 아파트 34평 전체 리모델링" maxLength={60} />
            </div>
          </div>
        )}
        <div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
          <button className="btn ghost" onClick={onClose}>
            닫기
          </button>
          <button className="btn acc" disabled={busy || !id} onClick={go}>
            만들기
          </button>
        </div>
      </div>
    </div>
  );
}
