'use client';

import { useCallback, useEffect, useState } from 'react';
import { EXPENSE_STATUS, ORDER_COPY_ITEMS, type ExpenseStatusKey } from '@the-besir/shared';
import { Empty, Icon, toast } from '@the-besir/ui';
import { api, useMe } from '@the-besir/web/client';
import { TradeManager } from './board-dialogs';
import { TradePicker, useOutside } from './board-lib';
import { useCompany as useCompanyInfo } from './company';
import { useCompany, useTradeColor } from './company-trades';
import { DateInput } from './date-field';
import { full, md, num, useVendorOptions } from './interior';
import { LoadState } from './load-state';
import { AskName, Cell, CopySettings, TextPreview, fillCopy, splitUnit, type DealConfig } from './projx-deal-kit';
import { Confirm, Lightbox, Modal, type PxDetail } from './projx-kit';
import { Warehouse, type OrderItem } from './projx-warehouse';

interface Line {
  ref: string;
  name: string;
  brand: string;
  spec: string;
  unit: string;
  qty: number;
  note: string;
  state: 'WAIT' | 'DONE';
  sub: boolean;
  from: { id: string; space: string; photoUrl: string | null; changed: boolean; now: Partial<OrderItem> | null } | null;
}
interface Round {
  id: string;
  trade: string;
  round: number;
  item: string;
  vendorId: string | null;
  vendor: string | null;
  needBy: string | null;
  status: ExpenseStatusKey;
  amount: number | null;
  locked: boolean;
  lines: Line[];
}
interface Orders {
  rounds: Round[];
  tradeSort: string[];
  unordered: number;
}
type Ask = null | { t: 'text'; rounds: string[] } | { t: 'set' | 'add' | 'manage' | 'keys' } | { t: 'ware'; trade: string } | { t: 'store'; r: Round } | { t: 'clear'; trade: string } | { t: 'del'; r: Round; l: Line };

/**
 * 현장 발주. 공정 → 차수 → 품목 줄로 보고, 줄마다 대기 ↔ 발주완료를 바꾼다.
 * 마감재에서 확정한 것은 대기로 들어와 있고, 원본이 바뀌면 줄에 알려 준다.
 */
export function OrderBoard({ projectId: pid, version, onChanged, onPlan }: { projectId: string; version: number; onChanged: () => void; onPlan?: () => void }) {
  const { me } = useMe();
  const write = me?.access.proj === 'WRITE';
  const company = useCompany();
  const info = useCompanyInfo();
  const dot = useTradeColor();
  const vendors = useVendorOptions();
  const [d, set] = useState<Orders | null>(null);
  const [p, setP] = useState<PxDetail | null>(null);
  const [cfg, setCfg] = useState<DealConfig | null>(null);
  const [fold, setFold] = useState<string[]>([]);
  const [fresh, setFresh] = useState<string[]>([]);
  const [edit, setEdit] = useState<string | null>(null);
  const [only, setOnly] = useState(false);
  const [busy, lock] = useState(false);
  const [drag, setDrag] = useState<string | null>(null);
  const [shot, setShot] = useState<Line | null>(null);
  const [ask, setAsk] = useState<Ask>(null);
  const [failed, setFailed] = useState(false);

  const reload = useCallback(() => {
    setFailed(false);
    api<Orders>(`deal/${pid}/orders`)
      .then(set)
      .catch((e: Error) => (setFailed(true), toast(e.message)));
  }, [pid]);
  useEffect(reload, [reload, version]);
  useEffect(() => {
    api<PxDetail>(`projx/${pid}`)
      .then(setP)
      .catch(() => undefined);
    api<DealConfig>('deal/config')
      .then(setCfg)
      .catch(() => undefined);
  }, [pid]);

  const run = async (path: string, method: string, body?: Record<string, unknown>, msg?: string) => {
    lock(true);
    try {
      set(await api<Orders>(`deal/${pid}/orders${path}`, { method, body }));
      if (msg) toast(msg);
      onChanged();
      return true;
    } catch (e) {
      toast((e as Error).message);
      return false;
    } finally {
      lock(false);
    }
  };
  if (!d) return <LoadState failed={failed} onRetry={reload} />;

  const order = company.all.map((t) => t.name);
  const at = (n: string) => (d.tradeSort.includes(n) ? d.tradeSort.indexOf(n) : 1000 + (order.includes(n) ? order.indexOf(n) : 900));
  const trades = [...new Set([...d.rounds.map((r) => r.trade), ...fresh])].sort((a, b) => at(a) - at(b));
  const wait = (t: string) => d.rounds.filter((r) => r.trade === t).flatMap((r) => r.lines).filter((l) => l.state === 'WAIT').length;
  const total = trades.reduce((a, t) => a + wait(t), 0);
  const shown = only ? trades.filter((t) => wait(t) > 0) : trades;
  const move = async (from: string, to: string) => {
    if (from === to) return;
    const ids = trades.filter((t) => t !== from);
    ids.splice(trades.indexOf(to), 0, from);
    set({ ...d, tradeSort: ids });
    try {
      await api(`deal/${pid}/orders/sort`, { method: 'PUT', body: { ids } });
    } catch (e) {
      toast((e as Error).message);
      reload();
    }
  };
  const line = (r: Round, l: Line, body: Record<string, unknown>, msg?: string) => run(`/${r.id}/line`, 'PATCH', { ref: l.ref, ...body }, msg);

  /** 거래처에 보낼 글 */
  const text = (ids: string[]) => {
    if (!cfg || !p) return '';
    const on = (k: string) => cfg.order.show.includes(k);
    const rs = d.rounds.filter((r) => ids.includes(r.id));
    const co = info?.name ?? '';
    const head = [
      `현장: ${p.name}`,
      on('address') && p.address && `주소: ${p.address}`,
      on('door') && p.doorCode && `출입번호: ${p.doorCode}`,
      on('manager') && p.managers.length > 0 && `현장 담당: ${p.managers.map((m) => m.name).join(', ')}${info?.phone ? ` (${info.phone})` : ''}`,
    ].filter(Boolean);
    const body = rs.map((r) => {
      const wl = r.lines.filter((l) => l.state === 'WAIT');
      const ls = wl.length ? wl : r.lines;
      return [
        `[${r.trade}]${on('needBy') && r.needBy ? ` 도착 희망일 ${md(r.needBy)}` : ''}`,
        ...ls.map((l, i) => `${i + 1}. ${[on('brand') && l.brand, l.name, l.spec].filter(Boolean).join(' ')} ${l.qty}${l.unit}${on('note') && l.note ? ` (${l.note})` : ''}`),
      ].join('\n');
    });
    return [fillCopy(cfg.order.hello, co, p.name), head.join('\n'), ...body, fillCopy(cfg.order.bye, co, p.name)].filter(Boolean).join('\n\n');
  };
  const waiting = d.rounds.filter((r) => r.lines.some((l) => l.state === 'WAIT')).map((r) => r.id);
  const shots = d.rounds.flatMap((r) => r.lines).filter((l) => l.from?.photoUrl);

  return (
    <div className="lk-dl col">
      <div className="lk-dl-top">
        <div className="seg">
          <button className={only ? '' : 'on'} aria-pressed={!only} onClick={() => setOnly(false)}>
            전체
          </button>
          <button className={only ? 'on' : ''} aria-pressed={only} onClick={() => setOnly(true)}>
            대기 {total}
          </button>
        </div>
        <span className="grow" />
        {onPlan && (
          <button className="btn ghost" onClick={onPlan}>
            견적으로 발주 만들기
          </button>
        )}
        {write && (
          <button className="btn" onClick={() => setAsk({ t: 'add' })}>
            <Icon name="plus" size={18} />
            공정 추가
          </button>
        )}
        <button className="btn acc lk-dl-float" disabled={!d.rounds.some((r) => r.lines.length)} onClick={() => setAsk({ t: 'text', rounds: waiting.length ? waiting : d.rounds.filter((r) => !r.locked).map((r) => r.id) })}>
          <Icon name="copy" size={18} />
          발주서 글 만들기
        </button>
      </div>
      {write && d.unordered > 0 && (
        <div className="lk-dl-note">
          <span>확정한 마감재 {d.unordered}개가 아직 발주 목록에 없어요.</span>
          <button className="btn sm" disabled={busy} onClick={() => run('/collect', 'POST', undefined, '발주 대기로 넣었어요.')}>
            대기로 넣기
          </button>
        </div>
      )}
      {!shown.length ? (
        <div className="lk-dl-empty">
          <b>{only ? '기다리는 발주가 없어요' : '아직 발주할 품목이 없어요'}</b>
          {!only && (
            <>
              <p>마감재를 확정하면 여기에 대기로 들어와요. 부속이나 소모자재는 공정을 추가해 적어 주세요.</p>
              {write && (
                <div className="lk-dl-acts">
                  <button className="btn" onClick={() => setAsk({ t: 'add' })}>
                    <Icon name="plus" size={18} />
                    공정 추가
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      ) : (
        <div className="lk-dl-body">
          <nav className="lk-dl-toc" aria-label="공정 목차">
            {shown.map((t) => (
              <button
                key={t}
                draggable={write}
                className={drag === t ? 'drag' : ''}
                onDragStart={() => setDrag(t)}
                onDragOver={(e) => drag && e.preventDefault()}
                onDrop={() => (drag && void move(drag, t), setDrag(null))}
                onDragEnd={() => setDrag(null)}
                onClick={() => {
                  setFold((f) => f.filter((x) => x !== t));
                  document.getElementById(`ord-${t}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }}
              >
                <i className="dot" style={{ background: dot(t) }} />
                <span>{t}</span>
                <small className={wait(t) ? '' : 'ok'}>{wait(t) ? `대기 ${wait(t)}` : '완료'}</small>
              </button>
            ))}
            <div className="ft">
              <button className="btn sm ghost" onClick={() => setFold(fold.length ? [] : shown)}>
                {fold.length ? '모두 펼치기' : '모두 접기'}
              </button>
              {me?.access.sched === 'WRITE' && (
                <button className="btn sm ghost" onClick={() => setAsk({ t: 'manage' })}>
                  공정 관리
                </button>
              )}
              <button className="btn sm ghost keys" onClick={() => setAsk({ t: 'keys' })}>
                <Icon name="keyboard" size={16} />
                단축키
              </button>
            </div>
          </nav>
          <div className="lk-dl-main">
            {shown.map((t) => {
              const rs = d.rounds.filter((r) => r.trade === t);
              const closed = fold.includes(t);
              const open = rs.filter((r) => !r.locked);
              return (
                <section key={t} id={`ord-${t}`} className="lk-dl-grp">
                  <header>
                    <button className="nm" aria-expanded={!closed} onClick={() => setFold(closed ? fold.filter((x) => x !== t) : [...fold, t])}>
                      <Icon name={closed ? 'chevR' : 'chevD'} size={18} />
                      <i className="dot" style={{ background: dot(t) }} />
                      <h3>{t}</h3>
                      <span>{rs.flatMap((r) => r.lines).length}개</span>
                    </button>
                    <span className="grow" />
                    {write && (
                      <button className="btn sm ghost" onClick={() => setAsk({ t: 'ware', trade: t })}>
                        창고에서 담기
                      </button>
                    )}
                    {write && (
                      <TradeMenu
                        name={t}
                        items={[
                          ['이 공정 글 만들기', () => setAsk({ t: 'text', rounds: rs.map((r) => r.id) }), !rs.length],
                          ['대기 품목 모두 비우기', () => (rs.length ? setAsk({ t: 'clear', trade: t }) : setFresh(fresh.filter((x) => x !== t))), false],
                        ]}
                      />
                    )}
                  </header>
                  {!closed && (
                    <>
                      {rs.map((r) => (
                        <RoundBox key={r.id} r={r} many={rs.length > 1} write={write} busy={busy} vendors={vendors} onRun={run} onAsk={setAsk}>
                          {r.lines.map((l) =>
                            write && !r.locked && edit === `${r.id}:${l.ref}` ? (
                              <LineEditor key={l.ref} l={l} onSave={(b) => line(r, l, { op: 'patch', ...b })} onDelete={() => setAsk({ t: 'del', r, l })} onClose={() => setEdit(null)} />
                            ) : (
                              <div key={l.ref} className={`it ${l.state === 'DONE' ? 'done' : ''}`}>
                                {l.from ? (
                                  <button className="th" disabled={!l.from.photoUrl} aria-label={`${l.name} 사진 보기`} onClick={() => setShot(l)}>
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    {l.from.photoUrl ? <img src={l.from.photoUrl} alt="" loading="lazy" /> : <Icon name="image" size={20} />}
                                  </button>
                                ) : (
                                  <span className="th no" />
                                )}
                                <button className="tx" disabled={!write || r.locked} aria-label={`${l.name} 고치기`} onClick={() => setEdit(`${r.id}:${l.ref}`)}>
                                  <b>
                                    {l.name}
                                    {l.from && <span className="tag">마감재 · {l.from.space}</span>}
                                    {l.sub && <span className="tag">부속 · 소모</span>}
                                  </b>
                                  <span>{[l.brand, l.spec].filter(Boolean).join(' · ')}</span>
                                  {l.note && <small>{l.note}</small>}
                                </button>
                                <span className="qt">
                                  {l.qty.toLocaleString('ko-KR')}
                                  {l.unit}
                                </span>
                                <button
                                  className={`lk-dl-st ${l.state === 'DONE' ? 'on' : ''}`}
                                  disabled={!write || busy || r.locked}
                                  aria-pressed={l.state === 'DONE'}
                                  title={l.state === 'DONE' ? '누르면 대기로 돌아가요.' : '누르면 발주완료로 바뀌어요.'}
                                  onClick={() => line(r, l, { op: 'patch', state: l.state === 'DONE' ? 'WAIT' : 'DONE' })}
                                >
                                  {l.state === 'DONE' && <Icon name="check" size={16} />}
                                  {l.state === 'DONE' ? '발주완료' : '대기'}
                                </button>
                                {l.from?.changed && (
                                  <div className="chg">
                                    <span>마감재가 바뀌었어요. 지금은 {[l.from.now?.brand, l.from.now?.name, l.from.now?.spec, l.from.now?.qty != null && `${l.from.now.qty}${l.from.now.unit ?? ''}`].filter(Boolean).join(' ')}</span>
                                    {write && !r.locked && (
                                      <>
                                        <button className="btn sm" disabled={busy} onClick={() => line(r, l, { op: 'sync' }, '바뀐 내용으로 맞췄어요.')}>
                                          발주에 반영
                                        </button>
                                        <button className="btn sm ghost" disabled={busy} onClick={() => line(r, l, { op: 'ack' })}>
                                          그대로 두기
                                        </button>
                                      </>
                                    )}
                                  </div>
                                )}
                              </div>
                            ),
                          )}
                        </RoundBox>
                      ))}
                      {write && (
                        <AddLine
                          busy={busy}
                          canFresh={open.length > 0}
                          onAdd={async (l, isNew) => {
                            const ok = await run('/lines', 'POST', { trade: t, lines: [l], ...(isNew ? { fresh: true } : {}) });
                            if (ok) setFresh((f) => f.filter((x) => x !== t));
                            return ok;
                          }}
                        />
                      )}
                    </>
                  )}
                </section>
              );
            })}
          </div>
        </div>
      )}

      {ask?.t === 'text' && cfg && <OrderText d={d} first={ask.rounds} make={text} onSettings={() => setAsk({ t: 'set' })} onClose={() => setAsk(null)} />}
      {ask?.t === 'set' && cfg && <CopySettings kind="order" value={cfg.order} items={ORDER_COPY_ITEMS} onSaved={setCfg} onClose={() => setAsk(waiting.length ? { t: 'text', rounds: waiting } : null)} />}
      {ask?.t === 'add' && (
        <TradePicker
          trades={company.all}
          value={null}
          onClose={() => setAsk(null)}
          onManage={me?.access.sched === 'WRITE' ? () => setAsk({ t: 'manage' }) : undefined}
          onPick={(t) => {
            setAsk(null);
            if (!t) return;
            setOnly(false);
            if (!trades.includes(t)) setFresh([...fresh, t]);
            setTimeout(() => document.getElementById(`ord-${t}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 60);
          }}
        />
      )}
      {ask?.t === 'manage' && <TradeManager meta={{ trades: company.all, colors: company.colors }} onClose={() => setAsk(null)} />}
      {ask?.t === 'ware' && <Warehouse trade={ask.trade} onClose={() => setAsk(null)} onPick={(items) => run('/lines', 'POST', { trade: ask.trade, lines: items }, `${items.length}개를 담았어요.`)} />}
      {ask?.t === 'store' && <Store r={ask.r} onClose={() => setAsk(null)} />}
      {ask?.t === 'del' && (
        <Confirm
          title={`${ask.l.name}을(를) 뺄까요?`}
          body={ask.l.from ? '발주 목록에서 빠지고, 마감재는 미정으로 돌아가요.' : '발주 목록에서 지워져요.'}
          yes="빼기"
          danger
          onClose={() => setAsk(null)}
          onYes={async () => {
            setEdit(null);
            await line(ask.r, ask.l, { op: 'remove' });
          }}
        />
      )}
      {ask?.t === 'clear' && (
        <Confirm
          title={`${ask.trade}의 대기 품목을 비울까요?`}
          body="발주완료한 품목은 남고, 대기 품목만 지워져요. 마감재에서 온 것은 미정으로 돌아가요."
          yes="비우기"
          danger
          onClose={() => setAsk(null)}
          onYes={async () => void (await run(`/trade?trade=${encodeURIComponent(ask.trade)}`, 'DELETE', undefined, '비웠어요.'))}
        />
      )}
      {ask?.t === 'keys' && (
        <Modal title="단축키" onClose={() => setAsk(null)}>
          <dl className="lk-dl-keys">
            <dt>Enter</dt>
            <dd>적은 품목을 넣고 다음 품목을 적어요</dd>
            <dt>Ctrl · ⌘ + Enter</dt>
            <dd>새 차수로 넣어요</dd>
            <dt>Esc</dt>
            <dd>고치던 칸을 원래 값으로 되돌려요</dd>
            <dt>5박스</dt>
            <dd>단위 칸에 이렇게 적으면 수량과 단위로 나뉘어요</dd>
          </dl>
        </Modal>
      )}
      {shot && <Lightbox items={shots.map((l) => ({ url: l.from!.photoUrl, name: l.name, caption: l.name }))} index={Math.max(0, shots.findIndex((l) => l.ref === shot.ref))} onIndex={(i) => setShot(shots[i] ?? null)} onClose={() => setShot(null)} />}
    </div>
  );
}

function TradeMenu({ name, items }: { name: string; items: [string, () => void, boolean][] }) {
  const [on, set] = useState(false);
  const box = useOutside(on, () => set(false));
  return (
    <span className="lk-dl-menu" ref={box}>
      <button className="btn sm ghost" aria-label={`${name} 메뉴`} aria-expanded={on} onClick={() => set(!on)}>
        <Icon name="more" size={18} />
      </button>
      {on && (
        <div className="pop" role="menu">
          {items.map(([l, f, off]) => (
            <button key={l} disabled={off} onClick={() => (set(false), f())}>
              {l}
            </button>
          ))}
        </div>
      )}
    </span>
  );
}

/** 차수 하나: 거래처 · 도착 희망일 · 금액은 여기서 바로 정한다 */
function RoundBox({ r, many, write, busy, vendors, onRun, onAsk, children }: { r: Round; many: boolean; write: boolean; busy: boolean; vendors: { id: string; name: string; trade: string }[]; onRun: (path: string, method: string, body?: Record<string, unknown>, msg?: string) => Promise<boolean>; onAsk: (a: Ask) => void; children: React.ReactNode }) {
  const wait = r.lines.filter((l) => l.state === 'WAIT').length;
  const can = write && !r.locked;
  const save = (b: Record<string, unknown>, msg?: string) => onRun(`/${r.id}`, 'PATCH', b, msg);
  const sorted = [...vendors].sort((a, b) => Number(b.trade === r.trade) - Number(a.trade === r.trade));
  return (
    <div className="rd">
      <div className="hd">
        <b>{many ? `${r.round}차` : '1차'}</b>
        {can ? (
          <select aria-label="거래처" value={r.vendorId ?? ''} disabled={busy} onChange={(e) => save({ vendorId: e.target.value || null })}>
            <option value="">거래처 고르기</option>
            {sorted.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name} · {v.trade}
              </option>
            ))}
          </select>
        ) : (
          <span className="sm">{r.vendor ?? '거래처 없음'}</span>
        )}
        {can ? (
          <label className="day">
            <span className="sm mut">도착</span>
            <DateInput aria-label="도착 희망일" value={r.needBy ?? ''} onChange={(e) => void save({ needBy: e.target.value || null })} />
          </label>
        ) : (
          r.needBy && <span className="sm mut">도착 희망 {md(r.needBy)}</span>
        )}
        {can && r.amount != null ? (
          <label className="won">
            <Cell bare number label="금액" value={r.amount ? full(r.amount) : ''} max={14} onSave={(v) => save({ amount: num(v) ?? 0 })} />
            <span className="sm mut">원</span>
          </label>
        ) : (
          r.amount != null && r.amount > 0 && <span className="sm">{full(r.amount)}원</span>
        )}
        <span className="grow" />
        {r.locked && <span className="tag">{EXPENSE_STATUS[r.status]}</span>}
        {can && wait > 0 && r.lines.length > 1 && (
          <button className="btn sm" disabled={busy} onClick={() => save({ state: 'DONE' }, '모두 발주완료로 바꿨어요.')}>
            모두 발주완료
          </button>
        )}
        <TradeMenu
          name={`${r.trade} ${r.round}차`}
          items={[
            ['이 차수 글 만들기', () => onAsk({ t: 'text', rounds: [r.id] }), !r.lines.length],
            ['발주서 인쇄', () => void window.open(`/print/order/${r.id}`, '_blank', 'noopener'), false],
            ['창고에 저장', () => onAsk({ t: 'store', r }), !write || !r.lines.length],
            ['모두 대기로 되돌리기', () => void save({ state: 'WAIT' }), !can || wait === r.lines.length],
          ]}
        />
      </div>
      <div className="rows">{children}</div>
      {can && !wait && r.amount === 0 && <p className="sm mut hint">금액을 적으면 이 발주가 지출에 잡혀요. 영수증은 아래 &lsquo;입고 · 결제 내역&rsquo;에서 붙여요.</p>}
    </div>
  );
}

function LineEditor({ l, onSave, onDelete, onClose }: { l: Line; onSave: (b: Record<string, unknown>) => Promise<boolean>; onDelete: () => void; onClose: () => void }) {
  return (
    <div className="ed">
      <Cell cls="w2" label="품명" value={l.name} max={80} onSave={(v) => (v ? onSave({ name: v }) : (toast('품명은 비울 수 없어요.'), false))} />
      <Cell label="브랜드" value={l.brand} max={40} onSave={(v) => onSave({ brand: v })} />
      <Cell label="규격" value={l.spec} max={160} onSave={(v) => onSave({ spec: v })} />
      <Cell label="수량" number value={l.qty} max={10} onSave={(v) => (Number(v) > 0 ? onSave({ qty: Number(v) }) : (toast('수량은 0보다 커야 해요.'), false))} />
      <Cell label="단위" value={l.unit} max={12} onSave={(v) => onSave(splitUnit(v) ?? { unit: v || '개' })} />
      <Cell cls="w2" label="비고" value={l.note} max={200} onSave={(v) => onSave({ note: v })} />
      <div className="foot">
        <button className="btn sm ghost dan" onClick={onDelete}>
          목록에서 빼기
        </button>
        <span className="grow" />
        <button className="btn sm on" onClick={onClose}>
          닫기
        </button>
      </div>
    </div>
  );
}

/** 품목 적어 넣기. Enter 로 이어서 넣는다 */
function AddLine({ busy, canFresh, onAdd }: { busy: boolean; canFresh: boolean; onAdd: (l: Record<string, unknown>, fresh: boolean) => Promise<boolean> }) {
  const zero = { name: '', spec: '', qty: '', note: '', sub: false };
  const [on, open] = useState(!canFresh);
  const [f, set] = useState(zero);
  const add = async (fresh: boolean, el?: HTMLElement) => {
    if (!f.name.trim()) return toast('품명을 적어 주세요.');
    const m = splitUnit(f.qty);
    const n = m ? m.qty : f.qty.trim() ? Number(f.qty.replace(/,/g, '')) : 1;
    if (!(n > 0)) return toast('수량은 숫자로 적어 주세요. 예: 5박스');
    if (await onAdd({ name: f.name.trim(), spec: f.spec.trim(), qty: n, ...(m ? { unit: m.unit } : {}), note: f.note.trim(), sub: f.sub }, fresh)) {
      set({ ...zero, sub: f.sub });
      el?.closest('.new')?.querySelector('input')?.focus();
    }
  };
  if (!on)
    return (
      <div className="add">
        <button className="btn sm ghost" onClick={() => open(true)}>
          <Icon name="plus" size={18} />
          품목 추가
        </button>
      </div>
    );
  return (
    <div
      className="new"
      onKeyDown={(e) => {
        if (e.key !== 'Enter' || e.nativeEvent.isComposing || (e.target as HTMLElement).tagName !== 'INPUT') return;
        e.preventDefault();
        void add((e.ctrlKey || e.metaKey) && canFresh, e.target as HTMLElement);
      }}
    >
      <input className="w2" aria-label="품명" placeholder="품명" maxLength={80} value={f.name} onChange={(e) => set({ ...f, name: e.target.value })} />
      <input aria-label="규격" placeholder="규격" maxLength={160} value={f.spec} onChange={(e) => set({ ...f, spec: e.target.value })} />
      <input aria-label="수량" placeholder="수량 (5박스)" maxLength={16} value={f.qty} onChange={(e) => set({ ...f, qty: e.target.value })} />
      <input className="w2" aria-label="비고" placeholder="비고" maxLength={200} value={f.note} onChange={(e) => set({ ...f, note: e.target.value })} />
      <div className="foot">
        <button type="button" className={`chip ${f.sub ? 'on' : ''}`} aria-pressed={f.sub} onClick={() => set({ ...f, sub: !f.sub })}>
          부속 · 소모자재
        </button>
        <span className="grow" />
        {canFresh && (
          <button className="btn sm ghost" disabled={busy} onClick={(e) => add(true, e.currentTarget)}>
            새 차수로 넣기
          </button>
        )}
        <button className="btn sm on" disabled={busy} onClick={(e) => add(false, e.currentTarget)}>
          넣기
        </button>
      </div>
    </div>
  );
}

/** 보낼 차수를 골라 글로 만든다 */
function OrderText({ d, first, make, onSettings, onClose }: { d: Orders; first: string[]; make: (ids: string[]) => string; onSettings: () => void; onClose: () => void }) {
  const [ids, set] = useState(first);
  return (
    <TextPreview
      title="발주서 글"
      text={make(ids)}
      onClose={onClose}
      lead={
        <>
          <div className="row">
            <span className="sm mut">보낼 발주를 고르세요. 대기 품목이 있으면 대기만 들어가요.</span>
            <span className="grow" />
            <button className="btn sm ghost" onClick={onSettings}>
              문구 설정
            </button>
          </div>
          <div className="lk-chips">
            {d.rounds
              .filter((r) => r.lines.length)
              .map((r) => {
                const on = ids.includes(r.id);
                return (
                  <button key={r.id} className={`chip ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => set(on ? ids.filter((x) => x !== r.id) : [...ids, r.id])}>
                    {r.trade} {r.round}차{r.vendor ? ` · ${r.vendor}` : ''}
                  </button>
                );
              })}
          </div>
        </>
      }
    />
  );
}

/** 있는 줄을 골라 회사 창고에 저장 */
function Store({ r, onClose }: { r: Round; onClose: () => void }) {
  const [sel, set] = useState(r.lines.map((l) => l.ref));
  const [naming, name] = useState(false);
  const picked = r.lines.filter((l) => sel.includes(l.ref));
  if (naming)
    return (
      <AskName
        title="창고에 저장"
        label="이름"
        value={picked[0]?.name.slice(0, 40) ?? ''}
        max={40}
        yes={`${picked.length}개 저장`}
        hint="두 개 이상이면 세트로도 한 번에 꺼낼 수 있어요."
        onClose={onClose}
        onYes={async (title) => {
          try {
            await api('home/warehouse', { method: 'POST', body: { trade: r.trade, title, items: picked.map((l) => ({ name: l.name, brand: l.brand, spec: l.spec.slice(0, 120), unit: l.unit, qty: l.qty, note: l.note })) } });
            toast('회사 발주 창고에 저장했어요.');
          } catch (e) {
            toast((e as Error).message);
            return false;
          }
        }}
      />
    );
  return (
    <Modal
      title="창고에 저장할 품목"
      onClose={onClose}
      foot={
        <button className="btn acc" disabled={!picked.length} onClick={() => name(true)}>
          {picked.length}개 이름 정하기
        </button>
      }
    >
      <div className="lk-dl-picks">
        <div className="g">
          {r.lines.map((l) => (
            <label key={l.ref} className="it">
              <input type="checkbox" checked={sel.includes(l.ref)} onChange={(e) => set(e.target.checked ? [...sel, l.ref] : sel.filter((x) => x !== l.ref))} />
              <span>
                {l.name}
                <small>{[l.brand, l.spec, `${l.qty}${l.unit}`].filter(Boolean).join(' · ')}</small>
              </span>
            </label>
          ))}
        </div>
      </div>
    </Modal>
  );
}
