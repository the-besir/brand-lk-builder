'use client';

import { useEffect, useMemo, useState } from 'react';
import { Empty, Icon, toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { useTradeColor } from './company-trades';
import { readDoc, type Expense } from './interior';
import { Cell, splitUnit, type DealConfig } from './projx-deal-kit';
import { Confirm, Modal, hit } from './projx-kit';
import { download, readSheet, writeXlsx } from './spend-xlsx';

export interface OrderItem {
  name: string;
  brand: string;
  spec: string;
  unit: string;
  qty: number;
  note: string;
}
export interface Pack {
  id: string;
  title: string;
  trade: string;
  items: OrderItem[];
}
const LABELS = ['품명', '브랜드', '규격', '단위', '수량', '비고'];
type Tab = 'item' | 'set' | 'past';
const label = (l: OrderItem) => [l.brand, l.spec].filter(Boolean).join(' · ');

/** 첫 줄에 품명 · 브랜드 · 규격 · 단위 · 수량 · 비고가 있는 엑셀 · CSV 를 품목으로 읽는다 */
async function readItems(file: File): Promise<OrderItem[]> {
  const grid = await readSheet(file);
  const head = grid[0]?.map((x) => x.trim().replace(/^기본수량$/, '수량').replace(/^메모$/, '비고'));
  if (!head?.includes('품명')) throw Error('첫 줄에 품명 열이 필요해요. 빈 양식을 확인해 주세요.');
  const list = grid
    .slice(1)
    .filter((r) => r.some((x) => x.trim()))
    .map((r, i) => {
      const [name, brand, spec, unit, count, note] = LABELS.map((k) => r[head.indexOf(k)]?.trim() || '') as [string, string, string, string, string, string];
      const qty = Math.round(Number(count.replaceAll(',', '') || 1) * 1000) / 1000;
      if (!name || name.length > 80 || brand.length > 40 || spec.length > 120 || unit.length > 12 || note.length > 200 || !Number.isFinite(qty) || qty < 0.001 || qty > 1_000_000)
        throw Error(`${i + 2}행의 품명과 수량, 글자 수를 확인해 주세요.`);
      return { name, brand, spec, unit: unit || '개', qty, note };
    });
  if (!list.length || list.length > 100) throw Error('한 번에 1~100개 품목을 읽을 수 있어요.');
  return list;
}

/**
 * 회사 발주 창고. 자주 쓰는 품목과 묶음(세트), 지난 발주에서 골라 지금 공정에 담는다.
 * 창고의 품목은 여기서 바로 고치고, 기본 수량과 순서도 정한다.
 */
export function Warehouse({ trade, onPick, onClose }: { trade: string; onPick: (items: OrderItem[]) => Promise<boolean>; onClose: () => void }) {
  const dot = useTradeColor();
  const [packs, setPacks] = useState<Pack[] | null>(null);
  const [past, setPast] = useState<Pack[]>([]);
  const [sort, setSort] = useState<string[]>([]);
  const [tab, setTab] = useState<Tab>('item');
  const [group, setGroup] = useState(trade);
  const [q, setQ] = useState('');
  const [sel, setSel] = useState<string[]>([]);
  const [edit, setEdit] = useState<string | null>(null);
  const [del, setDel] = useState<Pack | null>(null);
  const [busy, lock] = useState(false);
  const [file, setFile] = useState<{ sample: boolean; items: OrderItem[] } | null>(null);

  useEffect(() => {
    Promise.all([api<Pack[]>('home/warehouse'), api<DealConfig>('deal/config'), api<Expense[]>('expenses')])
      .then(([p, c, es]) => {
        setPacks(p);
        setSort(c.warehouseSort);
        if (!p.some((x) => x.trade === trade)) setGroup('');
        setPast(
          es
            .filter((e) => e.projectId && e.lines?.length)
            .map((e) => ({
              id: e.id,
              title: [e.project?.name, e.item].filter(Boolean).join(' · '),
              trade: e.trade,
              items: e.lines!.map((l) => {
                const x = l as typeof l & { brand?: string; rawSpec?: string; note?: string };
                return { name: l.name.slice(0, 80), brand: x.brand ?? '', spec: (x.rawSpec ?? l.spec ?? '').slice(0, 120), qty: l.qty || 1, unit: (l.unit || '개').slice(0, 12), note: (x.note ?? '').slice(0, 200) };
              }),
            })),
        );
      })
      .catch((e: Error) => toast(e.message));
  }, [trade]);

  const go = async (fn: () => Promise<unknown>) => {
    lock(true);
    try {
      await fn();
      return true;
    } catch (e) {
      toast((e as Error).message);
      return false;
    } finally {
      lock(false);
    }
  };
  const at = (id: string) => (sort.includes(id) ? sort.indexOf(id) : 9999);
  const mine = useMemo(() => [...(packs ?? [])].sort((a, b) => at(a.id) - at(b.id)), [packs, sort]); // eslint-disable-line react-hooks/exhaustive-deps
  const src: { key: string; pack: Pack; items: OrderItem[]; i: number }[] =
    tab === 'item' ? mine.flatMap((p) => p.items.map((l, i) => ({ key: `${p.id}:${i}`, pack: p, items: [l], i }))) : (tab === 'set' ? mine.filter((p) => p.items.length > 1) : past).map((p) => ({ key: p.id, pack: p, items: p.items, i: -1 }));
  const found = src.filter((x) => !q.trim() || hit([x.pack.title, x.pack.trade, ...x.items.map((l) => `${l.name} ${label(l)}`)].join(' '), q));
  const counts = new Map<string, number>();
  for (const x of found) counts.set(x.pack.trade, (counts.get(x.pack.trade) ?? 0) + 1);
  const shown = found.filter((x) => !group || x.pack.trade === group);
  const picked = src.filter((x) => sel.includes(x.key)).flatMap((x) => x.items);

  const save = (p: Pack, items: OrderItem[]) => go(async () => setPacks(await api<Pack[]>(`deal/warehouse/${p.id}`, { method: 'PUT', body: { title: p.title, trade: p.trade, items } })));
  const patch = (p: Pack, i: number, v: Partial<OrderItem>) => save(p, p.items.map((l, k) => (k === i ? { ...l, ...v } : l)));
  /** 같은 공정 안에서 한 칸 위로 */
  const up = (p: Pack) => {
    const ids = mine.map((x) => x.id);
    const i = ids.indexOf(p.id);
    let j = i - 1;
    while (j >= 0 && mine[j]!.trade !== p.trade) j--;
    if (j < 0) return;
    ids.splice(i, 1);
    ids.splice(j, 0, p.id);
    setSort(ids);
    void go(() => api('deal/warehouse-sort', { method: 'PUT', body: { ids } }));
  };
  const load = (f: File | undefined) => {
    if (!f) return;
    void go(async () => {
      if (!f.size || f.size > 15 * 1024 * 1024) throw Error('파일은 15MB까지 읽을 수 있어요.');
      if (/\.(pdf|png|jpe?g|webp|heic)$/i.test(f.name)) {
        const items = await readDoc<OrderItem[]>(f, 'home/warehouse/read');
        if (!items.length) throw Error('읽을 품목을 찾지 못했어요. 품목이 잘 보이게 다시 찍어 주세요.');
        return setFile({ sample: true, items });
      }
      if (!/\.(csv|xlsx)$/i.test(f.name)) throw Error('엑셀, CSV, 사진, PDF 가운데 골라 주세요.');
      setFile({ sample: false, items: await readItems(f) });
    });
  };
  const put = async (items: OrderItem[]) => {
    lock(true);
    if (await onPick(items.map((l) => ({ ...l, qty: l.qty || 1, unit: l.unit || '개' })))) onClose();
    else lock(false);
  };

  return (
    <>
      <Modal
        title="발주 창고"
        wide
        onClose={onClose}
        foot={
          <button className="btn acc" disabled={busy || !picked.length} onClick={() => put(picked)}>
            {picked.length ? `${trade}에 ${picked.length}개 담기` : '품목을 골라 주세요'}
          </button>
        }
      >
        <div className="row wrap" style={{ gap: 8 }}>
          <div className="seg" data-guard-skip>
            {(
              [
                ['item', '품목'],
                ['set', '세트'],
                ['past', '지난 발주'],
              ] as const
            ).map(([k, l]) => (
              <button key={k} className={tab === k ? 'on' : ''} onClick={() => (setTab(k), setSel([]), setEdit(null), setGroup(''))}>
                {l}
              </button>
            ))}
          </div>
          <input type="search" data-guard-skip className="grow" value={q} onChange={(e) => setQ(e.target.value)} placeholder="품명 · 브랜드 · 규격 · 초성" aria-label="창고에서 찾기" />
          <label className="btn">
            <Icon name="upload" size={18} />
            파일로 넣기
            <input type="file" hidden disabled={busy} accept=".xlsx,.csv,.pdf,.png,.jpg,.jpeg,.webp,.heic" onChange={(e) => (load(e.target.files?.[0]), (e.target.value = ''))} />
          </label>
          <button className="btn ghost" onClick={() => download(writeXlsx([{ name: '발주 품목', rows: [LABELS] }]), '발주-양식.xlsx')}>
            빈 양식
          </button>
        </div>
        {file && (
          <div className="lk-dl-note col">
            <b>{`가져올 품목 ${file.items.length}개`}</b>
            {file.sample && <span className="sm">AI 가 사진 · PDF 에서 읽은 품목이에요. 담기 전에 이름 · 수량을 확인해 주세요.</span>}
            {file.items.map((l, i) => (
              <div key={i} className="row">
                <span className="grow">
                  {l.name} <span className="sm mut">{[label(l), `${l.qty}${l.unit}`, l.note].filter(Boolean).join(' · ')}</span>
                </span>
                <button className="btn sm ghost" aria-label={`${l.name} 빼기`} onClick={() => setFile({ ...file, items: file.items.filter((_, k) => k !== i) })}>
                  <Icon name="x" size={16} />
                </button>
              </div>
            ))}
            <div className="row">
              <span className="grow" />
              <button className="btn sm ghost" onClick={() => setFile(null)}>
                취소
              </button>
              <button className="btn sm on" disabled={busy || !file.items.length} onClick={() => put(file.items)}>
                {trade}에 담기
              </button>
            </div>
          </div>
        )}
        {counts.size > 0 && (
          <div className="lk-chips">
            <button className={`chip ${group ? '' : 'on'}`} aria-pressed={!group} onClick={() => setGroup('')}>
              전체 {found.length}
            </button>
            {[...counts].map(([t, n]) => (
              <button key={t} className={`chip ${group === t ? 'on' : ''}`} aria-pressed={group === t} onClick={() => setGroup(t)}>
                {t} {n}
              </button>
            ))}
          </div>
        )}
        {!packs ? (
          <Empty>불러오는 중…</Empty>
        ) : !shown.length ? (
          <Empty>{q ? '찾는 품목이 없어요.' : tab === 'past' ? '품목을 적은 지난 발주가 없어요.' : '아직 창고가 비어 있어요. 발주 품목 메뉴에서 ‘창고에 저장’으로 모아 두세요.'}</Empty>
        ) : (
          <>
            <div className="row">
              <span className="sm mut">{sel.length ? `${sel.length}개 골랐어요` : '담을 것을 눌러 고르세요'}</span>
              <span className="grow" />
              <button className="btn sm ghost" onClick={() => setSel(sel.length ? [] : shown.map((x) => x.key))}>
                {sel.length ? '모두 해제' : '보이는 것 모두 선택'}
              </button>
            </div>
            <div className="lk-dl-picks">
              <div className="g">
                {shown.map((x) => {
                  const l = x.items[0]!;
                  const on = sel.includes(x.key);
                  if (edit === x.key)
                    return (
                      <div key={x.key} className="lk-dl-ed">
                        <Cell cls="w2" label="품명" value={l.name} max={80} onSave={(v) => (v ? patch(x.pack, x.i, { name: v }) : (toast('품명은 비울 수 없어요.'), false))} />
                        <Cell label="브랜드" value={l.brand} max={40} onSave={(v) => patch(x.pack, x.i, { brand: v })} />
                        <Cell label="규격" value={l.spec} onSave={(v) => patch(x.pack, x.i, { spec: v })} />
                        <Cell label="기본 수량" number value={l.qty} max={10} onSave={(v) => (Number(v) > 0 ? patch(x.pack, x.i, { qty: Number(v) }) : (toast('수량은 0보다 커야 해요.'), false))} />
                        <Cell label="단위" value={l.unit} max={12} onSave={(v) => patch(x.pack, x.i, splitUnit(v) ?? { unit: v || '개' })} />
                        <Cell cls="w2" label="비고" value={l.note} max={200} onSave={(v) => patch(x.pack, x.i, { note: v })} />
                        <div className="foot">
                          <button className="btn sm ghost" disabled={busy} onClick={() => (setEdit(null), x.pack.items.length > 1 ? void save(x.pack, x.pack.items.filter((_, k) => k !== x.i)) : setDel(x.pack))}>
                            창고에서 빼기
                          </button>
                          <span className="grow" />
                          <button className="btn sm on" onClick={() => setEdit(null)}>
                            닫기
                          </button>
                        </div>
                      </div>
                    );
                  return (
                    <div key={x.key} className="it">
                      <label>
                        <input type="checkbox" checked={on} onChange={() => setSel(on ? sel.filter((k) => k !== x.key) : [...sel, x.key])} />
                        <i className="dot" style={{ background: dot(x.pack.trade) }} />
                        <span>
                          {tab === 'item' ? l.name : x.pack.title}
                          <small>{tab === 'item' ? [x.pack.trade, label(l), `${l.qty}${l.unit}`, l.note].filter(Boolean).join(' · ') : `${x.pack.trade} · ${x.items.map((i) => `${i.name} ${i.qty}${i.unit}`).join(', ')}`}</small>
                        </span>
                      </label>
                      {tab === 'item' && (
                        <button className="btn sm ghost" aria-label={`${l.name} 고치기`} onClick={() => setEdit(x.key)}>
                          <Icon name="pen" size={16} />
                        </button>
                      )}
                      {tab !== 'past' && x.i <= 0 && !q && (
                        <button className="btn sm ghost" disabled={busy} aria-label={`${x.pack.title} 위로`} onClick={() => up(x.pack)}>
                          <Icon name="up" size={16} />
                        </button>
                      )}
                      {tab === 'set' && (
                        <button className="btn sm ghost" disabled={busy} aria-label={`${x.pack.title} 지우기`} onClick={() => setDel(x.pack)}>
                          <Icon name="trash" size={16} />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </>
        )}
      </Modal>
      {del && (
        <Confirm
          title={`${del.title}을(를) 창고에서 지울까요?`}
          body="회사 모두의 창고에서 사라져요. 이미 발주한 품목은 그대로예요."
          yes="지우기"
          danger
          onClose={() => setDel(null)}
          onYes={async () => {
            setPacks(await api<Pack[]>(`home/warehouse/${del.id}`, { method: 'DELETE' }));
            setSel([]);
          }}
        />
      )}
    </>
  );
}
