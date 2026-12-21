'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ESTIMATE_SPACES, ESTIMATE_UNITS, EXPENSE_STATUS, FINISH_STATUS, MATERIAL_CATEGORIES } from '@the-besir/shared';
import { Card, Empty, toast } from '@the-besir/ui';
import { api, useMe } from '@the-besir/web/client';
import { FINISH_TONE, full, num, useVendorOptions, type Finish, type Material } from './interior';

/**
 * 현장 마감재 탭: 공간마다 마감재를 후보로 올리고 → 손님이 고르면 '고객 확정' → 발주 요청(지출)으로 넘긴다.
 * 라이브러리 품목을 고르면 이름 · 사양 · 단위 · 사진이 따라온다(이름 · 사양은 고를 때 값을 남긴다).
 * 확인서를 인쇄해 손님 서명을 받는다.
 */
export function FinishTab({ projectId, canWrite }: { projectId: string; canWrite: boolean }) {
  const { me } = useMe();
  const canOrder = me?.access.exp === 'WRITE';
  const [rows, setRows] = useState<Finish[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [ordering, setOrdering] = useState<Finish | null>(null);

  const reload = useCallback(() => {
    api<Finish[]>(`projects/${projectId}/finishes`)
      .then(setRows)
      .catch((e: Error) => toast(e.message));
  }, [projectId]);
  useEffect(reload, [reload]);

  const run = async (path: string, method: string, body: Record<string, unknown> | undefined, msg: string) => {
    try {
      setRows(await api<Finish[]>(`projects/${projectId}/finishes${path}`, { method, body }));
      toast(msg);
      return true;
    } catch (e) {
      toast((e as Error).message);
      return false;
    }
  };

  const spaces = useMemo(() => {
    const out: string[] = [];
    for (const s of [...ESTIMATE_SPACES, ...(rows ?? []).map((r) => r.space)]) if (rows?.some((r) => r.space === s) && !out.includes(s)) out.push(s);
    return out;
  }, [rows]);
  const n = (k: Finish['status']) => (rows ?? []).filter((r) => r.status === k).length;

  if (!rows) {
    return (
      <Card>
        <Empty>불러오는 중…</Empty>
      </Card>
    );
  }

  return (
    <div className="col" style={{ gap: 12 }}>
      <div className="row wrap" style={{ gap: 8 }}>
        <span className="tag yel">후보 {n('CANDIDATE')}</span>
        <span className="tag grn">고객 확정 {n('CONFIRMED')}</span>
        <span className="tag blu">발주 {n('ORDERED')}</span>
        <span className="grow" />
        {canWrite && (
          <button
            className="btn sm ghost"
            onClick={async () => {
              try {
                const r = await api<{ added: number; list: Finish[] }>(`projects/${projectId}/finishes/import`, { method: 'POST' });
                setRows(r.list);
                toast(r.added ? `계약 견적에서 ${r.added}개를 후보로 올렸어요.` : '새로 불러올 마감재가 없어요. 견적에 라이브러리로 넣은 줄만 불러와요.');
              } catch (e) {
                toast((e as Error).message);
              }
            }}
          >
            계약 견적에서 불러오기
          </button>
        )}
        {rows.length > 0 && (
          <a className="btn sm ghost" href={`/print/finish/${projectId}`} target="_blank" rel="noreferrer">
            확인서 인쇄
          </a>
        )}
        {canWrite && (
          <button className="btn sm acc" onClick={() => setAdding(!adding)}>
            {adding ? '닫기' : '+ 마감재'}
          </button>
        )}
      </div>
      {adding && (
        <FinishForm
          onCancel={() => setAdding(false)}
          onSave={async (b) => {
            if (await run('', 'POST', b, '마감재를 올렸어요.')) setAdding(false);
          }}
        />
      )}

      {rows.length === 0 ? (
        <Card>
          <Empty>아직 고른 마감재가 없어요. 공간마다 바닥 · 벽지 · 타일 · 조명 후보를 올리고, 손님이 고르면 &lsquo;확정&rsquo;을 눌러요.</Empty>
        </Card>
      ) : (
        spaces.map((sp) => (
          <Card key={sp} title={sp}>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ minWidth: 720 }}>
                <tbody>
                  {rows
                    .filter((r) => r.space === sp)
                    .map((r) =>
                      editing === r.id ? (
                        <tr key={r.id}>
                          <td colSpan={6}>
                            <FinishForm
                              f={r}
                              onCancel={() => setEditing(null)}
                              onSave={async (b) => {
                                if (await run(`/${r.id}`, 'PATCH', b, '고쳤어요.')) setEditing(null);
                              }}
                            />
                          </td>
                        </tr>
                      ) : (
                        <tr key={r.id}>
                          <td style={{ width: 64 }}>
                            <div style={{ width: 56, height: 42, borderRadius: 6, overflow: 'hidden', background: 'var(--bg3)' }}>
                              {r.photoUrl && (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img src={r.photoUrl} alt="" loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                              )}
                            </div>
                          </td>
                          <td style={{ width: 90 }} className="sm mut">
                            {r.category}
                          </td>
                          <td>
                            <div className="b">
                              {r.material?.brand && <span className="mut">{r.material.brand} </span>}
                              {r.name}
                            </div>
                            {r.spec && <div className="sm mut">{r.spec}</div>}
                            {r.note && <div className="xs">{r.note}</div>}
                          </td>
                          <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{r.qty != null ? `${r.qty.toLocaleString('ko-KR')} ${r.unit ?? ''}` : <span className="mut">–</span>}</td>
                          <td style={{ whiteSpace: 'nowrap' }}>
                            <span className={`tag ${FINISH_TONE[r.status]}`}>{FINISH_STATUS[r.status]}</span>
                            {r.expense && <div className="xs mut">{EXPENSE_STATUS[r.expense.status]}</div>}
                            {r.status === 'ORDERED' && !r.expense && <div className="xs red">지출이 지워짐</div>}
                          </td>
                          <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                            {canWrite && r.status === 'CANDIDATE' && (
                              <button className="btn sm" onClick={() => run(`/${r.id}`, 'PATCH', { status: 'CONFIRMED' }, '고객 확정으로 바꿨어요.')}>
                                ✓ 확정
                              </button>
                            )}
                            {canWrite && r.status === 'CONFIRMED' && (
                              <button className="btn sm ghost" onClick={() => run(`/${r.id}`, 'PATCH', { status: 'CANDIDATE' }, '후보로 되돌렸어요.')}>
                                후보로
                              </button>
                            )}
                            {canWrite && canOrder && (r.status === 'CONFIRMED' || (r.status === 'ORDERED' && !r.expense)) && (
                              <button className="btn sm" onClick={() => setOrdering(r)}>
                                → 발주
                              </button>
                            )}
                            {canWrite && (
                              <button className="btn sm ghost" onClick={() => setEditing(r.id)}>
                                고치기
                              </button>
                            )}
                            {canWrite && !r.expense && (
                              <button
                                className="btn sm ghost"
                                onClick={() => confirm(`'${r.name}'을(를) 지울까요?`) && run(`/${r.id}`, 'DELETE', undefined, '지웠어요.')}
                              >
                                지우기
                              </button>
                            )}
                          </td>
                        </tr>
                      ),
                    )}
                </tbody>
              </table>
            </div>
          </Card>
        ))
      )}
      <div className="xs mut">
        확정한 마감재의 &lsquo;→ 발주&rsquo;를 누르면 발주 · 지출에 발주 요청으로 올라가요(발주 · 지출 쓰기 권한 필요). 확인서를 인쇄해 손님 서명을 받아 두세요.
      </div>
      {ordering && (
        <OrderDialog
          f={ordering}
          onClose={() => setOrdering(null)}
          onOrder={async (b) => {
            if (await run(`/${ordering.id}/order`, 'POST', b, '발주 요청으로 올렸어요.')) setOrdering(null);
          }}
        />
      )}
    </div>
  );
}

/** 올리기 · 고치기. 라이브러리에서 고르거나 직접 적는다 */
function FinishForm({ f, onSave, onCancel }: { f?: Finish; onSave: (b: Record<string, unknown>) => void; onCancel: () => void }) {
  const [lib, setLib] = useState<Material[]>([]);
  const [x, setX] = useState({
    space: f?.space ?? '거실',
    category: f?.category ?? (MATERIAL_CATEGORIES[0] as string),
    materialId: f?.materialId ?? '',
    name: f?.name ?? '',
    spec: f?.spec ?? '',
    qty: f?.qty != null ? String(f.qty) : '',
    unit: f?.unit ?? '',
    note: f?.note ?? '',
  });
  const [q, setQ] = useState('');
  useEffect(() => {
    api<Material[]>(`materials/options?category=${encodeURIComponent(x.category)}`)
      .then(setLib)
      .catch(() => setLib([]));
  }, [x.category]);
  const shown = lib.filter((m) => !q.trim() || [m.name, m.brand ?? '', m.spec ?? ''].some((s) => s.includes(q.trim())));

  const choose = (m: Material | null) =>
    setX(m ? { ...x, materialId: m.id, name: m.name, spec: m.spec ?? '', unit: m.unit } : { ...x, materialId: '' });

  const submit = () => {
    if (!x.name.trim()) return toast('품명을 적거나 라이브러리에서 골라 주세요.');
    const qty = x.qty.trim() === '' ? null : Number(x.qty);
    if (qty != null && Number.isNaN(qty)) return toast('수량은 숫자로 넣어 주세요.');
    const b: Record<string, unknown> = {
      space: x.space,
      category: x.category,
      name: x.name,
      spec: x.spec || (f ? null : undefined),
      qty: qty ?? (f ? null : undefined),
      unit: x.unit || (f ? null : undefined),
      note: x.note || (f ? null : undefined),
    };
    if (f) {
      if ((x.materialId || null) !== f.materialId) b.materialId = x.materialId || null;
    } else if (x.materialId) b.materialId = x.materialId;
    onSave(b);
  };

  return (
    <div className="note col" style={{ gap: 10 }}>
      <div className="fg fg2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
        <div>
          <label>공간</label>
          <input value={x.space} list="finish-spaces" onChange={(e) => setX({ ...x, space: e.target.value })} />
          <datalist id="finish-spaces">
            {ESTIMATE_SPACES.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </div>
        <div>
          <label>분류</label>
          <select value={x.category} onChange={(e) => setX({ ...x, category: e.target.value, materialId: '' })}>
            {MATERIAL_CATEGORIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </div>
      </div>
      <div className="col" style={{ gap: 6 }}>
        <div className="row" style={{ gap: 8 }}>
          <span className="sm b">라이브러리에서 고르기</span>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="찾기" style={{ maxWidth: 160 }} />
          <span className="grow" />
          {x.materialId && (
            <button className="btn sm ghost" onClick={() => choose(null)}>
              선택 풀기
            </button>
          )}
        </div>
        {shown.length === 0 ? (
          <div className="xs mut">{lib.length ? '찾는 품목이 없어요.' : `라이브러리에 ${x.category} 품목이 없어요. 아래에 직접 적어도 돼요.`}</div>
        ) : (
          <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 4 }}>
            {shown.map((m) => (
              <button
                key={m.id}
                onClick={() => choose(m)}
                className="card"
                style={{
                  padding: 0,
                  width: 128,
                  flex: 'none',
                  textAlign: 'left',
                  overflow: 'hidden',
                  cursor: 'pointer',
                  outline: x.materialId === m.id ? '2px solid var(--acc)' : 'none',
                }}
              >
                <div style={{ height: 80, background: 'var(--bg3)' }}>
                  {m.photoUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={m.photoUrl} alt="" loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  )}
                </div>
                <div style={{ padding: '6px 8px' }}>
                  <div className="xs b" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {m.brand ? `${m.brand} ` : ''}
                    {m.name}
                  </div>
                  <div className="xs mut" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {m.spec ?? ''}
                  </div>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="fg fg2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
        <div>
          <label>품명</label>
          <input value={x.name} onChange={(e) => setX({ ...x, name: e.target.value })} placeholder="예: 강마루" />
        </div>
        <div>
          <label>모델 · 색상 · 규격</label>
          <input value={x.spec} onChange={(e) => setX({ ...x, spec: e.target.value })} placeholder="예: 내추럴 오크" />
        </div>
        <div>
          <label>수량</label>
          <input value={x.qty} inputMode="decimal" onChange={(e) => setX({ ...x, qty: e.target.value.replace(/[^\d.]/g, '') })} />
        </div>
        <div>
          <label>단위</label>
          <input value={x.unit} list="finish-units" onChange={(e) => setX({ ...x, unit: e.target.value })} />
          <datalist id="finish-units">
            {ESTIMATE_UNITS.map((u) => (
              <option key={u} value={u} />
            ))}
          </datalist>
        </div>
        <div style={{ gridColumn: '1 / -1' }}>
          <label>메모 (손님 요청 · 시공 위치)</label>
          <input value={x.note} onChange={(e) => setX({ ...x, note: e.target.value })} placeholder="예: 걸레받이 화이트, 거실 · 복도 같은 자재" />
        </div>
      </div>
      <div className="row">
        <span className="grow" />
        <button className="btn sm ghost" onClick={onCancel}>
          취소
        </button>
        <button className="btn sm acc" onClick={submit}>
          {f ? '고치기' : '올리기'}
        </button>
      </div>
    </div>
  );
}

function OrderDialog({ f, onClose, onOrder }: { f: Finish; onClose: () => void; onOrder: (b: Record<string, unknown>) => void }) {
  const vendors = useVendorOptions();
  // 원가를 볼 수 있으면 원가 × 수량으로 미리 채운다
  const guess = f.material?.cost != null && f.qty != null ? Math.round(f.material.cost * f.qty) : null;
  const [x, setX] = useState({ amount: guess != null ? String(guess) : '', vendorId: f.material?.vendorId ?? '', needBy: '', memo: '' });
  const submit = () => {
    const amount = num(x.amount);
    if (amount == null) return toast('발주 금액을 넣어 주세요.');
    onOrder({ amount, vendorId: x.vendorId || undefined, needBy: x.needBy || undefined, memo: x.memo || undefined });
  };
  return (
    <div className="modal show" onMouseDown={(ev) => ev.target === ev.currentTarget && onClose()}>
      <div className="box col" style={{ gap: 10 }}>
        <h2 style={{ margin: 0 }}>발주 요청</h2>
        <div className="sm">
          {f.space} · {f.name}
          {f.spec ? ` ${f.spec}` : ''}
          {f.qty != null ? ` · ${f.qty}${f.unit ?? ''}` : ''}
        </div>
        <div className="fg fg2">
          <div>
            <label>금액 (원, VAT 포함)</label>
            <input inputMode="numeric" value={x.amount ? full(num(x.amount)) : ''} onChange={(e) => setX({ ...x, amount: e.target.value })} />
          </div>
          <div>
            <label>업체</label>
            <select value={x.vendorId} onChange={(e) => setX({ ...x, vendorId: e.target.value })}>
              <option value="">–</option>
              {vendors.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name} · {v.trade}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label>필요한 날</label>
            <input type="date" value={x.needBy} onChange={(e) => setX({ ...x, needBy: e.target.value })} />
          </div>
          <div>
            <label>메모</label>
            <input value={x.memo} onChange={(e) => setX({ ...x, memo: e.target.value })} placeholder={`마감재 (${f.space})`} />
          </div>
        </div>
        {guess != null && <div className="xs mut">원가 {full(f.material?.cost)}원 × {f.qty}로 채웠어요.</div>}
        <div className="row">
          <span className="grow" />
          <button className="btn ghost" onClick={onClose}>
            취소
          </button>
          <button className="btn acc" onClick={submit}>
            발주 요청으로
          </button>
        </div>
      </div>
    </div>
  );
}
