'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ESTIMATE_SPACES,
  ESTIMATE_STATUS,
  ESTIMATE_UNITS,
  TRADES,
  estimateTotals,
  lineAmount,
  type EstimateStatusKey,
} from '@the-besir/shared';
import { Empty, toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { MaterialPicker } from './material-picker';
import { TemplatePicker, type PickedLine } from './template-picker';
import { ESTIMATE_TONE, full, md, num, won, type Estimate, type EstimateItem, type EstimateSummary } from './interior';
import { EstimateLinkButton } from './estimate-link';

/**
 * 손님 상담 창 '견적서' 탭: 버전 목록 + 공간별 견적 편집.
 * 공간(거실 · 주방 · 욕실1 …)마다 공종 · 품명 · 규격 · 단위 · 수량 · 단가를 넣으면 합계 · 할인 · VAT 가 바로 계산된다.
 * 원가 · 이익은 원가 열람 권한(canSeeCost)이 있을 때만 보이고, 서버도 그때만 준다.
 */
export function EstimateTab({
  leadId,
  canWrite,
  canSeeCost,
  initialId,
  onChanged,
}: {
  leadId: string;
  canWrite: boolean;
  canSeeCost: boolean;
  initialId?: string;
  onChanged: () => void;
}) {
  const [list, setList] = useState<EstimateSummary[] | null>(null);
  const [sel, setSel] = useState<string | null>(initialId ?? null);
  const dirtyRef = useRef(false);

  const reload = useCallback(
    (pick?: string) =>
      api<EstimateSummary[]>(`estimates?leadId=${leadId}`)
        .then((l) => {
          setList(l);
          setSel((cur) => pick ?? (cur && l.some((e) => e.id === cur) ? cur : (l[0]?.id ?? null)));
        })
        .catch((e: Error) => toast(e.message)),
    [leadId],
  );
  useEffect(() => {
    reload();
  }, [reload]);

  const leave = () => !dirtyRef.current || confirm('저장하지 않은 내용이 있어요. 버리고 넘어갈까요?');

  const create = async (copyFrom?: string) => {
    if (!leave()) return;
    try {
      const e = await api<Estimate>('estimates', { body: { leadId, copyFrom } });
      toast(copyFrom ? `v${e.version}로 복사했어요.` : `새 견적 v${e.version}을 만들었어요.`);
      dirtyRef.current = false;
      await reload(e.id);
      onChanged();
    } catch (err) {
      toast((err as Error).message);
    }
  };

  if (!list) return <Empty>불러오는 중…</Empty>;

  return (
    <div className="col" style={{ gap: 12 }}>
      <div className="row wrap" style={{ gap: 6 }}>
        {list.map((e) => (
          <button
            key={e.id}
            className={`btn sm ${sel === e.id ? 'acc' : 'ghost'}`}
            onClick={() => sel !== e.id && leave() && ((dirtyRef.current = false), setSel(e.id))}
          >
            v{e.version} · {ESTIMATE_STATUS[e.status]} · {won(e.totals.total) || '0'}
          </button>
        ))}
        <span className="grow" />
        {canWrite && (
          <>
            {sel && (
              <button className="btn sm" onClick={() => create(sel)}>
                이 버전 복사
              </button>
            )}
            <button className="btn sm acc" onClick={() => create()}>
              + 새 견적
            </button>
          </>
        )}
      </div>
      {list.length === 0 ? (
        <Empty>
          아직 견적이 없어요.
          {canWrite ? ' “새 견적”으로 공간별 견적을 시작하세요.' : ''}
        </Empty>
      ) : (
        sel && (
          <EstimateEditor
            key={sel}
            id={sel}
            canWrite={canWrite}
            canSeeCost={canSeeCost}
            onDirty={(d) => (dirtyRef.current = d)}
            onChanged={() => {
              reload();
              onChanged();
            }}
          />
        )
      )}
    </div>
  );
}

/** _q: 수량 입력 중인 글자 ("1." 처럼 소수점을 치는 중에도 지워지지 않게) */
type Row = EstimateItem & { _k: number; _q?: string };
let seq = 0;
const blank = (space: string): Row => ({ _k: ++seq, space, trade: TRADES[0], name: '', spec: null, unit: '식', qty: 1, price: 0, cost: 0 });

export function EstimateEditor({
  id,
  canWrite,
  canSeeCost,
  onDirty,
  onChanged,
}: {
  id: string;
  canWrite: boolean;
  canSeeCost: boolean;
  onDirty?: (dirty: boolean) => void;
  onChanged: () => void;
}) {
  const [est, setEst] = useState<Estimate | null>(null);
  const [head, setHead] = useState({ title: '', date: '', discountPct: '0', memo: '' });
  const [rows, setRows] = useState<Row[]>([]);
  const [extraSpaces, setExtraSpaces] = useState<string[]>([]);
  const [dirty, setDirtyState] = useState(false);
  const [newSpace, setNewSpace] = useState('');
  const [picking, setPicking] = useState<string | null>(null);
  const [tpl, setTpl] = useState(false);

  const setDirty = useCallback(
    (d: boolean) => {
      setDirtyState(d);
      onDirty?.(d);
    },
    [onDirty],
  );

  const load = useCallback(
    (e: Estimate) => {
      setEst(e);
      setHead({ title: e.title, date: e.date.slice(0, 10), discountPct: String(e.discountPct), memo: e.memo ?? '' });
      setRows(e.items.map((it) => ({ ...it, _k: ++seq })));
      setExtraSpaces([]);
      setDirty(false);
    },
    [setDirty],
  );

  useEffect(() => {
    api<Estimate>(`estimates/${id}`)
      .then(load)
      .catch((e: Error) => toast(e.message));
  }, [id, load]);

  const locked = !canWrite || est?.status === 'CONTRACTED';
  const discount = Math.min(100, Math.max(0, Number(head.discountPct) || 0));
  const totals = useMemo(
    () => estimateTotals(rows.map((r) => ({ qty: r.qty, price: r.price, ...(canSeeCost ? { cost: r.cost ?? 0 } : {}) })), discount),
    [rows, discount, canSeeCost],
  );

  /** 공간 순서: 줄에 나온 순서 + 방금 추가한 빈 공간 */
  const spaces = useMemo(() => {
    const s: string[] = [];
    for (const r of rows) if (!s.includes(r.space)) s.push(r.space);
    for (const x of extraSpaces) if (!s.includes(x)) s.push(x);
    return s;
  }, [rows, extraSpaces]);

  const edit = (k: number, p: Partial<Row>) => {
    setRows((rs) => rs.map((r) => (r._k === k ? { ...r, ...p } : r)));
    setDirty(true);
  };
  const addRow = (space: string) => {
    setRows((rs) => {
      // 그 공간의 마지막 줄 바로 뒤에 넣는다
      const last = rs.map((r) => r.space).lastIndexOf(space);
      const prev = last >= 0 ? rs[last] : undefined;
      const row = { ...blank(space), trade: prev?.trade ?? TRADES[0] };
      return last < 0 ? [...rs, row] : [...rs.slice(0, last + 1), row, ...rs.slice(last + 1)];
    });
    setDirty(true);
  };
  /** 라이브러리에서 고른 줄을 그 공간 끝에 넣는다 */
  const addRows = (space: string, items: Omit<EstimateItem, 'id'>[]) => {
    setRows((rs) => {
      const add = items.map((it) => ({ ...it, _k: ++seq }));
      // 그 공간에 빈 줄 하나만 있으면(공간만 막 만든 상태) 그 줄을 바꾼다
      const only = rs.filter((r) => r.space === space);
      const base = only.length === 1 && !only[0]!.name.trim() ? rs.filter((r) => r !== only[0]) : rs;
      const at = base.map((r) => r.space).lastIndexOf(space);
      return at < 0 ? [...base, ...add] : [...base.slice(0, at + 1), ...add, ...base.slice(at + 1)];
    });
    setPicking(null);
    setDirty(true);
    toast(`${items.length}줄 넣었어요. 저장을 눌러 주세요.`);
  };
  /** 템플릿 · 단가표 줄: 공간마다 그 공간 끝에 넣는다 (replace 면 지금 줄을 모두 바꾼다) */
  const applyLines = (lines: PickedLine[], replace: boolean) => {
    setRows((rs) => {
      let out = replace ? [] : rs.filter((r) => r.name.trim() || r.price > 0);
      for (const l of lines) {
        const row: Row = { ...l, _k: ++seq };
        const at = out.map((r) => r.space).lastIndexOf(l.space);
        out = at < 0 ? [...out, row] : [...out.slice(0, at + 1), row, ...out.slice(at + 1)];
      }
      return out;
    });
    if (replace) setExtraSpaces([]);
    setTpl(false);
    setDirty(true);
    toast(`${lines.length}줄 넣었어요. 수량 · 단가를 확인하고 저장을 눌러 주세요.`);
  };
  const removeRow = (k: number) => {
    setRows((rs) => rs.filter((r) => r._k !== k));
    setDirty(true);
  };
  const addSpace = (name: string) => {
    const s = name.trim();
    if (!s) return;
    if (spaces.includes(s)) return toast('이미 있는 공간이에요.');
    setExtraSpaces((x) => [...x, s]);
    setRows((rs) => [...rs, blank(s)]);
    setNewSpace('');
    setDirty(true);
  };
  const renameSpace = (from: string) => {
    const to = prompt('공간 이름', from)?.trim();
    if (!to || to === from) return;
    if (spaces.includes(to)) return toast('이미 있는 공간이에요.');
    setRows((rs) => rs.map((r) => (r.space === from ? { ...r, space: to } : r)));
    setExtraSpaces((x) => x.map((s) => (s === from ? to : s)));
    setDirty(true);
  };
  const removeSpace = (space: string) => {
    const n = rows.filter((r) => r.space === space && r.name.trim()).length;
    if (n && !confirm(`${space}의 ${n}줄을 모두 지울까요?`)) return;
    setRows((rs) => rs.filter((r) => r.space !== space));
    setExtraSpaces((x) => x.filter((s) => s !== space));
    setDirty(true);
  };
  const moveSpace = (space: string, dir: -1 | 1) => {
    const i = spaces.indexOf(space);
    const j = i + dir;
    if (j < 0 || j >= spaces.length) return;
    const order = [...spaces];
    [order[i], order[j]] = [order[j]!, order[i]!];
    setRows((rs) => order.flatMap((s) => rs.filter((r) => r.space === s)));
    setDirty(true);
  };

  const save = async () => {
    if (!est) return;
    if (!head.title.trim()) return toast('견적 제목을 넣어 주세요.');
    const filled = rows.filter((r) => r.name.trim());
    const nameless = rows.filter((r) => !r.name.trim() && (r.price > 0 || (r.cost ?? 0) > 0));
    if (nameless.length) return toast('품명이 빈 줄이 있어요. 품명을 넣거나 줄을 지워 주세요.');
    try {
      const e = await api<Estimate>(`estimates/${est.id}`, {
        method: 'PUT',
        body: {
          title: head.title,
          date: head.date,
          discountPct: discount,
          memo: head.memo || null,
          items: filled.map(({ _k, _q, cost, ...r }) => ({ ...r, ...(canSeeCost ? { cost: cost ?? 0 } : {}) })),
        },
      });
      load(e);
      toast('견적을 저장했어요.');
      onChanged();
    } catch (err) {
      toast((err as Error).message);
    }
  };

  const setStatus = async (status: EstimateStatusKey) => {
    if (!est) return;
    if (dirty) return toast('먼저 저장해 주세요.');
    try {
      load(await api<Estimate>(`estimates/${est.id}/status`, { method: 'PATCH', body: { status } }));
      toast(status === 'SENT' ? '발송으로 바꿨어요. 문의 상태도 견적 발송이 돼요.' : '작성중으로 바꿨어요.');
      onChanged();
    } catch (err) {
      toast((err as Error).message);
    }
  };

  const remove = async () => {
    if (!est || !confirm(`v${est.version} 견적(${est.no})을 지울까요?`)) return;
    try {
      await api(`estimates/${est.id}`, { method: 'DELETE' });
      setDirty(false);
      toast('지웠어요.');
      onChanged();
    } catch (err) {
      toast((err as Error).message);
    }
  };

  if (!est) return <Empty>불러오는 중…</Empty>;

  const unusedSpaces = ESTIMATE_SPACES.filter((s) => !spaces.includes(s));
  const cell = { padding: '4px 4px' };

  return (
    <div className="col" style={{ gap: 12 }}>
      {/* 머리 */}
      <div className="row wrap" style={{ gap: 8 }}>
        <span className="b">{est.no}</span>
        <span className={`tag ${ESTIMATE_TONE[est.status]}`}>{ESTIMATE_STATUS[est.status]}</span>
        {est.projects.length > 0 && <span className="xs mut">현장: {est.projects.map((p) => p.name).join(', ')}</span>}
        <span className="xs mut">
          {est.byName ? `${est.byName} · ` : ''}수정 {md(est.updatedAt)}
        </span>
        <span className="grow" />
        {canWrite && est.status !== 'CONTRACTED' && (
          <button className="btn sm ghost" onClick={() => setStatus(est.status === 'SENT' ? 'DRAFT' : 'SENT')}>
            {est.status === 'SENT' ? '작성중으로 되돌리기' : '발송함으로 표시'}
          </button>
        )}
        <a className="btn sm" href={`/print/estimate/${est.id}`} target="_blank" rel="noreferrer">
          인쇄 · PDF
        </a>
        <EstimateLinkButton estimateId={est.id} canWrite={canWrite} dirty={dirty} />
        {canWrite && est.status !== 'CONTRACTED' && (
          <button className="btn sm ghost dan" onClick={remove}>
            지우기
          </button>
        )}
      </div>
      {est.status === 'CONTRACTED' && <div className="note xs">계약된 견적이라 고칠 수 없어요. 바꿀 일이 있으면 &lsquo;이 버전 복사&rsquo;로 새 버전을 만들어 고쳐 주세요.</div>}

      <div className="fg fg2">
        <div style={{ gridColumn: '1 / -1' }}>
          <label>공사명</label>
          <input value={head.title} disabled={locked} onChange={(e) => (setHead({ ...head, title: e.target.value }), setDirty(true))} />
        </div>
        <div>
          <label>견적일</label>
          <input type="date" value={head.date} disabled={locked} onChange={(e) => (setHead({ ...head, date: e.target.value }), setDirty(true))} />
        </div>
        <div>
          <label>할인 (%)</label>
          <input
            value={head.discountPct}
            disabled={locked}
            inputMode="decimal"
            onChange={(e) => (setHead({ ...head, discountPct: e.target.value.replace(/[^\d.]/g, '') }), setDirty(true))}
          />
        </div>
      </div>

      {/* 공간별 줄 */}
      {!locked && (
        <div className="row" style={{ gap: 8 }}>
          <button className="btn sm" onClick={() => setTpl(true)}>
            템플릿 · 단가표에서 넣기
          </button>
          <span className="xs mut">평형과 공사 범위(공종)만 고르면 표준 견적 줄이 채워져요.</span>
        </div>
      )}
      {spaces.length === 0 && <Empty>아래에서 공간을 추가하고 항목을 넣어 주세요.</Empty>}
      {spaces.map((space, si) => {
        const rs = rows.filter((r) => r.space === space);
        const sub = rs.reduce((a, r) => a + lineAmount(r), 0);
        return (
          <div key={space} className="note col" style={{ gap: 6, padding: 10 }}>
            <div className="row" style={{ gap: 6 }}>
              <span className="b">{space}</span>
              <span className="sm mut">{rs.filter((r) => r.name.trim()).length}개 항목</span>
              <span className="grow" />
              <span className="sm b">{full(sub)}원</span>
              {!locked && (
                <>
                  <button className="btn sm ghost" disabled={si === 0} onClick={() => moveSpace(space, -1)} title="위로">
                    ↑
                  </button>
                  <button className="btn sm ghost" disabled={si === spaces.length - 1} onClick={() => moveSpace(space, 1)} title="아래로">
                    ↓
                  </button>
                  <button className="btn sm ghost" onClick={() => renameSpace(space)}>
                    이름
                  </button>
                  <button className="btn sm ghost dan" onClick={() => removeSpace(space)}>
                    공간 삭제
                  </button>
                </>
              )}
            </div>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ minWidth: canSeeCost ? 860 : 760 }}>
                <thead>
                  <tr>
                    <th style={{ width: 108 }}>공종</th>
                    <th>품명</th>
                    <th style={{ width: 120 }}>규격 · 자재</th>
                    <th style={{ width: 64 }}>단위</th>
                    <th style={{ width: 64 }}>수량</th>
                    <th style={{ width: 96 }}>단가</th>
                    {canSeeCost && <th style={{ width: 96 }}>원가 단가</th>}
                    <th style={{ width: 104, textAlign: 'right' }}>금액</th>
                    {!locked && <th style={{ width: 28 }} />}
                  </tr>
                </thead>
                <tbody>
                  {rs.map((r) => (
                    <tr key={r._k}>
                      <td style={cell}>
                        <select value={r.trade} disabled={locked} onChange={(e) => edit(r._k, { trade: e.target.value })}>
                          {(TRADES as readonly string[]).includes(r.trade) ? null : <option>{r.trade}</option>}
                          {TRADES.map((t) => (
                            <option key={t}>{t}</option>
                          ))}
                        </select>
                      </td>
                      <td style={cell}>
                        <input value={r.name} disabled={locked} onChange={(e) => edit(r._k, { name: e.target.value })} placeholder="예: 강마루 시공" />
                      </td>
                      <td style={cell}>
                        <input value={r.spec ?? ''} disabled={locked} onChange={(e) => edit(r._k, { spec: e.target.value || null })} />
                      </td>
                      <td style={cell}>
                        <input value={r.unit} disabled={locked} list="est-units" onChange={(e) => edit(r._k, { unit: e.target.value })} />
                      </td>
                      <td style={cell}>
                        <input
                          value={r._q ?? String(r.qty)}
                          disabled={locked}
                          inputMode="decimal"
                          onChange={(e) => {
                            const v = e.target.value.replace(/[^\d.]/g, '');
                            edit(r._k, { _q: v, qty: Number(v) || 0 });
                          }}
                        />
                      </td>
                      <td style={cell}>
                        <input value={full(r.price)} disabled={locked} inputMode="numeric" onChange={(e) => edit(r._k, { price: num(e.target.value) ?? 0 })} />
                      </td>
                      {canSeeCost && (
                        <td style={cell}>
                          <input value={full(r.cost ?? 0)} disabled={locked} inputMode="numeric" onChange={(e) => edit(r._k, { cost: num(e.target.value) ?? 0 })} />
                        </td>
                      )}
                      <td style={{ ...cell, textAlign: 'right' }} className="b">
                        {full(lineAmount(r))}
                      </td>
                      {!locked && (
                        <td style={cell}>
                          <button className="btn sm ghost" onClick={() => removeRow(r._k)} title="줄 지우기">
                            ×
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!locked && (
              <div>
                <button className="btn sm ghost" onClick={() => addRow(space)}>
                  + 항목
                </button>
                <button className="btn sm ghost" onClick={() => setPicking(space)}>
                  + 마감재 라이브러리
                </button>
              </div>
            )}
          </div>
        );
      })}
      {tpl && (
        <TemplatePicker
          pyeong={est.lead.areaPyeong}
          canSeeCost={canSeeCost}
          hasRows={rows.some((r) => r.name.trim())}
          onClose={() => setTpl(false)}
          onApply={applyLines}
        />
      )}
      {picking && <MaterialPicker space={picking} canSeeCost={canSeeCost} onClose={() => setPicking(null)} onPick={(items) => addRows(picking, items)} />}
      <datalist id="est-units">
        {ESTIMATE_UNITS.map((u) => (
          <option key={u} value={u} />
        ))}
      </datalist>

      {!locked && (
        <div className="row wrap" style={{ gap: 6 }}>
          <span className="sm mut">공간 추가</span>
          {unusedSpaces.map((s) => (
            <button key={s} className="btn sm ghost" onClick={() => addSpace(s)}>
              + {s}
            </button>
          ))}
          <input
            value={newSpace}
            onChange={(e) => setNewSpace(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && addSpace(newSpace)}
            placeholder="직접 입력 후 Enter"
            style={{ width: 150 }}
          />
        </div>
      )}

      {/* 합계 */}
      <div className="grid g2" style={{ gap: 12, alignItems: 'start' }}>
        <div>
          <label>비고 (견적서 아래에 손님에게 보여요)</label>
          <textarea
            rows={4}
            value={head.memo}
            disabled={locked}
            onChange={(e) => (setHead({ ...head, memo: e.target.value }), setDirty(true))}
            placeholder="예: 가전 · 조명기구 별도, 엘리베이터 보양비 포함"
          />
        </div>
        <div className="note col" style={{ gap: 4 }}>
          <Line label="공사금액" v={totals.sale} />
          {totals.discount > 0 && <Line label={`할인 (${discount}%)`} v={-totals.discount} />}
          <Line label="공급가" v={totals.supply} />
          <Line label="부가세 (10%)" v={totals.vat} />
          <Line label="합계 (VAT 포함)" v={totals.total} strong />
          {canSeeCost && totals.cost !== null && (
            <>
              <div style={{ borderTop: '1px dashed var(--line)', margin: '4px 0' }} />
              <Line label="원가" v={totals.cost} muted />
              <Line
                label={`이익${totals.margin !== null ? ` (${Math.round(totals.margin * 1000) / 10}%)` : ''}`}
                v={totals.profit ?? 0}
                muted
              />
            </>
          )}
        </div>
      </div>

      {!locked && (
        <div className="row" style={{ position: 'sticky', bottom: 0, background: 'var(--bg2)', padding: '8px 0' }}>
          {dirty && <span className="sm red">저장하지 않은 변경이 있어요</span>}
          <span className="grow" />
          <button className="btn acc" onClick={save} disabled={!dirty}>
            견적 저장
          </button>
        </div>
      )}
    </div>
  );
}

function Line({ label, v, strong, muted }: { label: string; v: number; strong?: boolean; muted?: boolean }) {
  return (
    <div className={`row ${muted ? 'mut' : ''}`} style={{ fontSize: strong ? 16 : 13 }}>
      <span className={strong ? 'b' : ''}>{label}</span>
      <span className="grow" />
      <span className={strong ? 'b' : ''}>{full(v)}원</span>
    </div>
  );
}
