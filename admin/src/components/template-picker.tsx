'use client';

import { useEffect, useMemo, useState } from 'react';
import { PRICE_BASIS, TRADES, templateLines, templateQty, type TemplateLine } from '@the-besir/shared';
import { Empty, toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { full } from './interior';

export interface PriceItemRow {
  id: string;
  trade: string;
  space: string;
  name: string;
  spec: string | null;
  unit: string;
  price: number;
  cost?: number;
  basis: string;
  qty: number;
  memo: string | null;
  active: boolean;
  templateCount?: number;
  recent?: { count: number; avg: number } | null;
}
export interface TemplateRow {
  id: string;
  name: string;
  desc: string | null;
  active: boolean;
  lines: (TemplateLine & { id: string; active: boolean })[];
}
export interface PickedLine {
  space: string;
  trade: string;
  name: string;
  spec: string | null;
  unit: string;
  qty: number;
  price: number;
  cost?: number;
  priceItemId: string;
}

const order = (t: string) => {
  const i = (TRADES as readonly string[]).indexOf(t);
  return i < 0 ? 99 : i;
};

/**
 * 견적 편집 '템플릿 · 단가표에서 넣기' 창.
 * 템플릿: 평형을 넣고 뺄 공종을 끄면 줄이 한 번에 들어간다(뒤에 더하기 또는 모두 바꾸기). 단가표: 항목을 골라 넣는다.
 * 원가는 원가 권한이 있을 때만 보이고, 없으면 저장할 때 서버가 단가표 원가로 채운다.
 */
export function TemplatePicker({
  pyeong: initPyeong,
  canSeeCost,
  hasRows,
  onClose,
  onApply,
}: {
  pyeong: number | null;
  canSeeCost: boolean;
  hasRows: boolean;
  onClose: () => void;
  onApply: (lines: PickedLine[], replace: boolean) => void;
}) {
  const [cat, setCat] = useState<{ items: PriceItemRow[]; templates: TemplateRow[] } | null>(null);
  const [mode, setMode] = useState<'tpl' | 'item'>('tpl');
  const [tid, setTid] = useState('');
  const [pyeong, setPyeong] = useState(initPyeong ? String(initPyeong) : '');
  const [off, setOff] = useState<string[]>([]);
  const [replace, setReplace] = useState(false);
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());

  useEffect(() => {
    api<{ items: PriceItemRow[]; templates: TemplateRow[] }>('price/catalog')
      .then((c) => {
        setCat(c);
        if (c.templates[0]) setTid(c.templates[0].id);
        else setMode('item');
      })
      .catch((e: Error) => toast(e.message));
  }, []);

  const py = Number(pyeong) || null;
  const t = cat?.templates.find((x) => x.id === tid);
  const trades = useMemo(() => [...new Set((t?.lines ?? []).map((l) => l.trade))].sort((a, b) => order(a) - order(b)), [t]);
  const lines = useMemo(() => (t ? templateLines(t.lines, py, off) : []), [t, py, off]);
  const supply = lines.reduce((a, l) => a + Math.round(l.qty * l.price), 0);
  const needPy = !!t?.lines.some((l) => l.basis === 'PYEONG');

  const items = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (cat?.items ?? []).filter((i) => !s || [i.name, i.trade, i.spec ?? ''].some((x) => x.toLowerCase().includes(s)));
  }, [cat, q]);

  const apply = () => {
    if (mode === 'tpl') {
      if (!lines.length) return toast('넣을 줄이 없어요.');
      if (needPy && !py) return toast('평형을 넣어 주세요. 평형에 따라 수량이 정해지는 항목이 있어요.');
      onApply(lines, replace);
    } else {
      const chosen = (cat?.items ?? []).filter((i) => picked.has(i.id));
      if (!chosen.length) return toast('넣을 항목을 골라 주세요.');
      onApply(
        chosen.map((i) => ({
          space: i.space,
          trade: i.trade,
          name: i.name,
          spec: i.spec,
          unit: i.unit,
          qty: templateQty(i.basis, i.qty, py),
          price: i.price,
          cost: i.cost,
          priceItemId: i.id,
        })),
        false,
      );
    }
  };

  return (
    <div className="modal show" style={{ zIndex: 150, paddingTop: 72 }} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="box col" style={{ gap: 12, width: 'min(760px, 96vw)', maxHeight: 'calc(100vh - 110px)', overflow: 'auto' }}>
        <div className="row" style={{ gap: 8 }}>
          <h2 style={{ margin: 0 }}>템플릿 · 단가표에서 넣기</h2>
          <span className="grow" />
          <button className="btn sm ghost" onClick={onClose}>
            닫기
          </button>
        </div>
        <div className="row wrap" style={{ gap: 8 }}>
          <div className="seg">
            <button className={mode === 'tpl' ? 'on' : ''} onClick={() => setMode('tpl')}>
              표준 템플릿 {cat ? cat.templates.length : ''}
            </button>
            <button className={mode === 'item' ? 'on' : ''} onClick={() => setMode('item')}>
              단가표 항목 {cat ? cat.items.length : ''}
            </button>
          </div>
          <span className="grow" />
          <label className="row sm" style={{ gap: 6 }}>
            평형
            <input value={pyeong} inputMode="decimal" onChange={(e) => setPyeong(e.target.value.replace(/[^\d.]/g, ''))} style={{ width: 80 }} placeholder="예: 34" />
          </label>
        </div>

        {!cat ? (
          <Empty>불러오는 중…</Empty>
        ) : mode === 'tpl' ? (
          cat.templates.length === 0 ? (
            <Empty>템플릿이 없어요. 마감재 라이브러리 → &lsquo;견적 템플릿&rsquo;에서 만들거나, 계약한 견적으로 바로 만들 수 있어요.</Empty>
          ) : (
            <>
              <select value={tid} onChange={(e) => (setTid(e.target.value), setOff([]))}>
                {cat.templates.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name} ({x.lines.length}줄)
                  </option>
                ))}
              </select>
              {t?.desc && <div className="xs mut">{t.desc}</div>}
              <div className="col" style={{ gap: 4 }}>
                <span className="sm b">넣을 공종 (공사 범위)</span>
                <div className="row wrap" style={{ gap: 6 }}>
                  {trades.map((tr) => {
                    const on = !off.includes(tr);
                    return (
                      <button key={tr} className={`btn sm ${on ? 'acc' : 'ghost'}`} onClick={() => setOff(on ? [...off, tr] : off.filter((x) => x !== tr))}>
                        {on ? '✓ ' : ''}
                        {tr}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div style={{ overflowX: 'auto', maxHeight: 300 }}>
                <table>
                  <thead>
                    <tr>
                      <th>공간</th>
                      <th>공종 · 품명</th>
                      <th style={{ textAlign: 'right' }}>수량</th>
                      <th style={{ textAlign: 'right' }}>단가</th>
                      <th style={{ textAlign: 'right' }}>금액</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lines.map((l, i) => (
                      <tr key={i}>
                        <td className="sm">{l.space}</td>
                        <td>
                          <span className="xs mut">{l.trade} · </span>
                          {l.name}
                          {l.spec && <span className="xs mut"> {l.spec}</span>}
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          {l.qty} {l.unit}
                        </td>
                        <td style={{ textAlign: 'right' }}>{full(l.price)}</td>
                        <td style={{ textAlign: 'right' }}>{full(Math.round(l.qty * l.price))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="row wrap" style={{ gap: 10 }}>
                <span className="sm">
                  {lines.length}줄 · 공급가 <b>{full(supply)}원</b>
                  {needPy && !py && <span className="red"> · 평형을 넣어 주세요</span>}
                </span>
                <span className="grow" />
                {hasRows && (
                  <label className="row sm" style={{ gap: 4, cursor: 'pointer' }}>
                    <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} style={{ width: 'auto' }} />
                    지금 줄을 모두 지우고 바꾸기
                  </label>
                )}
              </div>
            </>
          )
        ) : (
          <>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="품명 · 공종 · 규격 찾기" />
            {items.length === 0 ? (
              <Empty>단가표가 비어 있어요. 마감재 라이브러리 → &lsquo;견적 단가표&rsquo;에서 넣거나 지난 견적에서 가져올 수 있어요.</Empty>
            ) : (
              <div style={{ overflowX: 'auto', maxHeight: 360 }}>
                <table>
                  <thead>
                    <tr>
                      <th style={{ width: 28 }} />
                      <th>공종 · 품명</th>
                      <th>공간</th>
                      <th style={{ textAlign: 'right' }}>수량</th>
                      <th style={{ textAlign: 'right' }}>단가</th>
                      {canSeeCost && <th style={{ textAlign: 'right' }}>원가</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((i) => (
                      <tr key={i.id} onClick={() => setPicked((s) => (s.has(i.id) ? new Set([...s].filter((x) => x !== i.id)) : new Set([...s, i.id])))} style={{ cursor: 'pointer' }}>
                        <td>
                          <input type="checkbox" readOnly checked={picked.has(i.id)} style={{ width: 'auto' }} />
                        </td>
                        <td>
                          <span className="xs mut">{i.trade} · </span>
                          {i.name}
                          {i.spec && <span className="xs mut"> {i.spec}</span>}
                        </td>
                        <td className="sm">{i.space}</td>
                        <td style={{ textAlign: 'right' }} className="sm">
                          {templateQty(i.basis, i.qty, py)} {i.unit}
                          {i.basis === 'PYEONG' && <div className="xs mut">{PRICE_BASIS.PYEONG}</div>}
                        </td>
                        <td style={{ textAlign: 'right' }}>{full(i.price)}</td>
                        {canSeeCost && (
                          <td style={{ textAlign: 'right' }} className="mut">
                            {full(i.cost ?? 0)}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <span className="sm">{picked.size}개 골랐어요. 각 항목의 기본 공간에 들어가요.</span>
          </>
        )}
        <div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
          <button className="btn ghost" onClick={onClose}>
            닫기
          </button>
          <button className="btn acc" onClick={apply}>
            견적에 넣기
          </button>
        </div>
      </div>
    </div>
  );
}
