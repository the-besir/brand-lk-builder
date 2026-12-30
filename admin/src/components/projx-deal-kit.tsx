'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { DEAL_ESTIMATE_STATES, FEE_SPACE, type DealEstimateState, type OrderCopyConfig } from '@the-besir/shared';
import { Empty, Icon, toast } from '@the-besir/ui';
import { api, writeClipboard } from '@the-besir/web/client';
import { full, md } from './interior';
import { Modal } from './projx-kit';

/** 거래 탭(견적 · 계약 · 마감재 · 발주)이 같이 쓰는 작은 부품 */

export interface QuoteLine {
  id: string;
  space: string;
  trade: string;
  name: string;
  spec: string | null;
  unit: string;
  qty: number;
  price: number;
}
export interface Quote {
  id: string;
  no: string;
  version: number;
  label: string | null;
  title: string;
  date: string;
  state: DealEstimateState;
  byName: string | null;
  total: number;
  items: QuoteLine[];
}
export interface Quotes {
  leadId: string | null;
  contractEstimateId: string | null;
  contractAmount: number;
  changes: number;
  quotes: Quote[];
}
export interface DealConfig {
  order: OrderCopyConfig;
  pay: OrderCopyConfig;
  warehouseSort: string[];
}
export const quoteName = (q: Pick<Quote, 'label' | 'version'>) => q.label || `${q.version}차`;
export const QUOTE_TONE: Record<DealEstimateState, string> = { DRAFT: 'yel', SENT: 'blu', CONTRACTED: 'grn', REPLACED: '' };

export function useQuotes(pid: string, on = true) {
  const [data, set] = useState<Quotes | null>(null);
  const reload = useCallback(() => {
    if (on)
      api<Quotes>(`deal/${pid}/quotes`)
        .then(set)
        .catch((e: Error) => toast(e.message));
  }, [pid, on]);
  useEffect(reload, [reload]);
  return [data, set, reload] as const;
}

/** 접고 펴는 칸. 브라우저 기본 세모 대신 우리 화살표를 쓴다 */
export function Fold({ title, side, children, open: first = false, plain }: { title: ReactNode; side?: ReactNode; children: ReactNode; open?: boolean; plain?: boolean }) {
  const [open, set] = useState(first);
  return (
    <section className={`lk-dl-fold ${plain ? 'plain' : ''}`}>
      <button type="button" className="hd" aria-expanded={open} onClick={() => set(!open)}>
        <Icon name={open ? 'chevD' : 'chevR'} size={18} />
        <b>{title}</b>
        <span className="grow" />
        {side}
      </button>
      {open && <div className="bd">{children}</div>}
    </section>
  );
}

/** 칸을 벗어나면 저장되는 입력칸. Enter 저장 · Esc 되돌리기 */
export function Cell({
  value,
  label,
  onSave,
  number,
  disabled,
  max = 120,
  cls,
  hint,
  bare,
}: {
  value: string | number | null | undefined;
  label: string;
  /** false 면 원래 값으로 되돌린다 */
  onSave: (v: string) => Promise<boolean> | boolean;
  number?: boolean;
  disabled?: boolean;
  max?: number;
  cls?: string;
  hint?: string;
  bare?: boolean;
}) {
  const old = value == null ? '' : String(value);
  const input = (
    <input
      key={old}
      defaultValue={old}
      aria-label={label}
      placeholder={bare ? label : hint}
      inputMode={number ? 'decimal' : undefined}
      maxLength={max}
      disabled={disabled}
      data-guard-skip
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) e.currentTarget.blur();
        if (e.key === 'Escape') {
          e.stopPropagation();
          e.currentTarget.value = old;
          e.currentTarget.blur();
        }
      }}
      onBlur={async (e) => {
        const el = e.currentTarget;
        const v = el.value.trim();
        if (v === old) return;
        if (number && v && !Number.isFinite(Number(v.replace(/,/g, '')))) {
          toast('숫자로 적어 주세요.');
          el.value = old;
          return;
        }
        if (!(await onSave(number ? v.replace(/,/g, '') : v))) el.value = old;
      }}
    />
  );
  return bare ? input : (
    <label className={cls}>
      {label}
      {input}
    </label>
  );
}

/** "5박스" 처럼 적으면 수량과 단위로 나눈다 */
export function splitUnit(v: string) {
  const m = v.trim().match(/^(\d+(?:\.\d+)?)\s*([^\d.\s].*)$/);
  return m ? { qty: Number(m[1]), unit: m[2]!.trim().slice(0, 10) } : null;
}

/** 창 안에서 글을 적어 이름 하나를 받는다 */
export function AskName({ title, label, value = '', yes, max = 20, hint, onYes, onClose }: { title: string; label: string; value?: string; yes: string; max?: number; hint?: string; onYes: (v: string) => Promise<boolean | void> | boolean | void; onClose: () => void }) {
  const [v, set] = useState(value);
  const go = async () => {
    if (!v.trim()) return toast(`${label}을(를) 적어 주세요.`);
    if ((await onYes(v.trim())) !== false) onClose();
  };
  return (
    <Modal
      title={title}
      onClose={onClose}
      className="lk-dl-ask"
      foot={
        <button className="btn acc" onClick={go}>
          {yes}
        </button>
      }
    >
      <label>
        {label}
        <input value={v} autoFocus maxLength={max} onChange={(e) => set(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && void go()} />
      </label>
      {hint && <p className="sm mut">{hint}</p>}
    </Modal>
  );
}

/** 문구 설정: 인사말 · 맺음말 · 보일 항목 */
export function CopySettings({ kind, value, items, onSaved, onClose }: { kind: 'order' | 'pay'; value: OrderCopyConfig; items: readonly (readonly [string, string])[]; onSaved: (c: DealConfig) => void; onClose: () => void }) {
  const [f, set] = useState(value);
  const [busy, lock] = useState(false);
  return (
    <Modal
      title={kind === 'order' ? '발주서 문구 설정' : '결제 문구 설정'}
      onClose={onClose}
      foot={
        <button
          className="btn acc"
          disabled={busy}
          onClick={async () => {
            lock(true);
            try {
              onSaved(await api<DealConfig>(`deal/copy/${kind}`, { method: 'PUT', body: f as unknown as Record<string, unknown> }));
              toast('문구를 저장했어요.');
              onClose();
            } catch (e) {
              toast((e as Error).message);
              lock(false);
            }
          }}
        >
          저장
        </button>
      }
    >
      <p className="sm mut">회사 모두가 같이 써요. {'{회사}'}와 {'{현장}'}은 복사할 때 실제 이름으로 바뀌어요.</p>
      <label className="lk-dl-f">
        인사말
        <textarea rows={3} maxLength={500} value={f.hello} onChange={(e) => set({ ...f, hello: e.target.value })} />
      </label>
      <label className="lk-dl-f">
        맺음말
        <textarea rows={3} maxLength={500} value={f.bye} onChange={(e) => set({ ...f, bye: e.target.value })} />
      </label>
      <div className="lk-dl-f">
        <span>글에 넣을 항목</span>
        <div className="lk-chips">
          {items.map(([k, l]) => {
            const on = f.show.includes(k);
            return (
              <button key={k} type="button" className={`chip ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => set({ ...f, show: on ? f.show.filter((x) => x !== k) : [...f.show, k] })}>
                {l}
              </button>
            );
          })}
        </div>
      </div>
    </Modal>
  );
}
export const fillCopy = (s: string, company: string, project: string) => s.replaceAll('{회사}', company).replaceAll('{현장}', project);

/** 복사하기 전에 고쳐 볼 수 있는 글 */
export function TextPreview({ title, text, lead, head, onClose }: { title: string; text: string; lead?: ReactNode; head?: ReactNode; onClose: () => void }) {
  const [v, set] = useState(text);
  useEffect(() => set(text), [text]);
  return (
    <Modal
      title={title}
      head={head}
      onClose={onClose}
      foot={
        <button
          className="btn acc"
          onClick={async () => {
            try {
              await writeClipboard(v);
              toast('복사했어요. 카카오톡이나 문자에 붙여 넣으세요.');
            } catch {
              toast('복사하지 못했어요. 브라우저 권한을 확인해 주세요.');
            }
          }}
        >
          <Icon name="copy" size={18} />
          글 복사
        </button>
      }
    >
      {lead}
      <textarea className="lk-dl-text" data-guard-skip rows={14} value={v} onChange={(e) => set(e.target.value)} aria-label="복사할 글" />
    </Modal>
  );
}

/** 견적 차수를 고르고, 마감재로 옮길 공간(공정)과 줄을 고른다 */
export function EstimateToFinish({ pid, quotes, first, onDone, onClose }: { pid: string; quotes: Quote[]; first?: string; onDone: (added: number) => void; onClose: () => void }) {
  const [id, setId] = useState(first ?? quotes.find((q) => q.state === 'CONTRACTED')?.id ?? quotes[0]?.id ?? '');
  const [by, setBy] = useState<'space' | 'trade'>('space');
  const q = quotes.find((x) => x.id === id);
  const lines = (q?.items ?? []).filter((i) => i.space !== FEE_SPACE);
  const [off, setOff] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<string[]>([]);
  const [busy, lock] = useState(false);
  const groups = [...new Set(lines.map((l) => l[by]))];
  const picked = lines.filter((l) => !off.has(l.id));
  const flip = (ids: string[], on: boolean) =>
    setOff((s) => {
      const n = new Set(s);
      for (const i of ids) if (on) n.delete(i);
        else n.add(i);
      return n;
    });
  return (
    <Modal
      title="견적을 마감재로 가져오기"
      onClose={onClose}
      foot={
        <button
          className="btn acc"
          disabled={busy || !picked.length}
          onClick={async () => {
            lock(true);
            try {
              const r = await api<{ added: number; skipped: number }>(`deal/${pid}/finish/from-estimate`, { method: 'POST', body: { estimateId: id, itemIds: picked.map((l) => l.id), by } });
              toast(r.added ? `${r.added}개를 마감재로 넣었어요.${r.skipped ? ` 이미 있는 ${r.skipped}개는 건너뛰었어요.` : ''}` : '모두 이미 마감재에 있어요.');
              onDone(r.added);
              onClose();
            } catch (e) {
              toast((e as Error).message);
              lock(false);
            }
          }}
        >
          {picked.length}개 가져오기
        </button>
      }
    >
      {!quotes.length ? (
        <Empty>이 현장에 쓴 견적이 없어요.</Empty>
      ) : (
        <>
          <div className="lk-dl-f">
            <span>견적 차수</span>
            <div className="lk-dl-vers">
              {quotes.map((x) => (
                <button key={x.id} type="button" className={x.id === id ? 'on' : ''} aria-pressed={x.id === id} onClick={() => (setId(x.id), setOff(new Set()), setOpen([]))}>
                  <b>{quoteName(x)}</b>
                  <span>{DEAL_ESTIMATE_STATES[x.state]}</span>
                  <small>
                    {md(x.date)} · {full(x.total)}원
                  </small>
                </button>
              ))}
            </div>
          </div>
          <div className="row wrap" style={{ gap: 8 }}>
            <div className="seg" data-guard-skip>
              <button className={by === 'space' ? 'on' : ''} onClick={() => setBy('space')}>
                공간별 그룹
              </button>
              <button className={by === 'trade' ? 'on' : ''} onClick={() => setBy('trade')}>
                공정별 그룹
              </button>
            </div>
            <span className="grow" />
            <button className="btn sm ghost" onClick={() => flip(lines.map((l) => l.id), !picked.length)}>
              {picked.length ? '모두 해제' : '모두 선택'}
            </button>
          </div>
          {!lines.length && <Empty>이 차수에는 항목이 없어요.</Empty>}
          <div className="lk-dl-picks">
            {groups.map((g) => {
              const ls = lines.filter((l) => l[by] === g);
              const n = ls.filter((l) => !off.has(l.id)).length;
              return (
                <div key={g} className="g">
                  <div className="hd">
                    <label>
                      <input type="checkbox" checked={n === ls.length} ref={(el) => void (el && (el.indeterminate = n > 0 && n < ls.length))} onChange={(e) => flip(ls.map((l) => l.id), e.target.checked)} />
                      <b>{g}</b>
                    </label>
                    <span className="grow" />
                    <button type="button" className="btn sm ghost" aria-expanded={open.includes(g)} onClick={() => setOpen((o) => (o.includes(g) ? o.filter((x) => x !== g) : [...o, g]))}>
                      {n}/{ls.length}개
                      <Icon name={open.includes(g) ? 'chevD' : 'chevR'} size={16} />
                    </button>
                  </div>
                  {open.includes(g) &&
                    ls.map((l) => (
                      <label key={l.id} className="it">
                        <input type="checkbox" checked={!off.has(l.id)} onChange={(e) => flip([l.id], e.target.checked)} />
                        <span>
                          {l.name}
                          <small>{[by === 'space' ? l.trade : l.space, l.spec, `${l.qty}${l.unit}`].filter(Boolean).join(' · ')}</small>
                        </span>
                      </label>
                    ))}
                </div>
              );
            })}
          </div>
        </>
      )}
    </Modal>
  );
}
