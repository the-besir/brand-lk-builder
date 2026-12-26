'use client';

import { useCallback, useEffect, useState } from 'react';
import { DUE_RULE, MILESTONE_STATE, PAYMENT_METHODS, PAY_COPY_ITEMS, SALES_EVIDENCE, SALES_EVIDENCE_KEYS, changeTotals, companyAccountLine } from '@the-besir/shared';
import { Icon, toast } from '@the-besir/ui';
import { api, useMe } from '@the-besir/web/client';
import { useCompany as useCompanyInfo } from './company';
import { MILESTONE_TONE, full, md, num, type Billing, type Milestone } from './interior';
import { MessageButton } from './message';
import { CopySettings, Fold, TextPreview, fillCopy, quoteName, useQuotes, type DealConfig } from './projx-deal-kit';
import { Confirm, Modal } from './projx-kit';

export interface Money {
  total: number;
  supply: number;
  vat: number | null;
  custom: boolean;
  memos: { id: string; text: string; at: string; by: string }[];
  plan: Record<string, { method?: string; evidence?: string; issued?: boolean }>;
  checks: Record<string, string>;
  hiddenChanges: string[];
  history: { id: string; action: string; by: string | null; at: string; label: string | null; diff: unknown }[];
}
/** 계약 금액 화면이 더 쓰는 값. 수금 권한이 없으면 조용히 비워 둔다 */
export function useMoney(pid: string, version: unknown) {
  const [m, set] = useState<Money | null>(null);
  useEffect(() => {
    api<Money>(`deal/${pid}/money`)
      .then(set)
      .catch(() => set(null));
  }, [pid, version]);
  const run = useCallback(
    async (path: string, method: string, body?: Record<string, unknown>, msg?: string) => {
      try {
        set(await api<Money>(`deal/${pid}/money/${path}`, { method, body }));
        if (msg) toast(msg);
        return true;
      } catch (e) {
        toast((e as Error).message);
        return false;
      }
    },
    [pid],
  );
  return [m, run] as const;
}
type Run = (path: string, method: string, body?: Record<string, unknown>, msg?: string) => Promise<boolean>;

/** 계약 금액 · 공급가 · 부가세. 한 칸을 고치면 나머지가 맞춰진다 */
export function AmountCard({ pid, m, canWrite, onRun, onChanged }: { pid: string; m: Money; canWrite: boolean; onRun: Run; onChanged: () => void }) {
  const { me } = useMe();
  const canStudio = !!me?.access.studio && me.access.studio !== 'NONE';
  const [f, set] = useState<{ total: string; supply: string; vat: string; no: boolean } | null>(null);
  const [pick, setPick] = useState(false);
  const [quotes] = useQuotes(pid, canStudio && pick);
  const [busy, lock] = useState(false);
  const from = (total: number, no: boolean) => {
    const supply = no ? total : Math.round(total / 1.1);
    return { total: full(total), supply: full(supply), vat: no ? '' : full(total - supply), no };
  };
  const open = () => set({ total: full(m.total), supply: full(m.supply), vat: m.vat == null ? '' : full(m.vat), no: m.vat == null });
  const save = async () => {
    if (!f) return;
    lock(true);
    if (await onRun('amount', 'PUT', { total: num(f.total) ?? 0, vat: f.no ? null : (num(f.vat) ?? 0) }, '계약 금액을 바꿨어요.')) {
      set(null);
      onChanged();
    }
    lock(false);
  };
  return (
    <section className="lk-dl-grp lk-dl-amt">
      <header>
        <h3>계약 금액</h3>
        <span className="grow" />
        {canWrite && !f && (
          <>
            {canStudio && (
              <button className="btn sm ghost" onClick={() => setPick(true)}>
                견적서에서 가져오기
              </button>
            )}
            <button className="btn sm" onClick={open}>
              고치기
            </button>
          </>
        )}
      </header>
      {f ? (
        <div className="lk-dl-ed three">
          <label>
            합계
            <input autoFocus inputMode="numeric" value={f.total} onChange={(e) => set(from(num(e.target.value) ?? 0, f.no))} />
          </label>
          <label>
            공급가
            <input
              inputMode="numeric"
              value={f.supply}
              disabled={f.no}
              onChange={(e) => {
                const s = num(e.target.value) ?? 0;
                const v = Math.round(s * 0.1);
                set({ ...f, supply: full(s), vat: full(v), total: full(s + v) });
              }}
            />
          </label>
          <label>
            부가세
            <input
              inputMode="numeric"
              value={f.vat}
              disabled={f.no}
              onChange={(e) => {
                const v = num(e.target.value) ?? 0;
                set({ ...f, vat: full(v), supply: full(Math.max(0, (num(f.total) ?? 0) - v)) });
              }}
            />
          </label>
          <div className="foot">
            <label className="lk-dl-ck">
              <input type="checkbox" checked={f.no} onChange={(e) => set(from(num(f.total) ?? 0, e.target.checked))} />
              부가세 없는 계약
            </label>
            <span className="grow" />
            <button className="btn sm ghost" onClick={() => set(null)}>
              취소
            </button>
            <button className="btn sm acc" disabled={busy} onClick={save}>
              저장
            </button>
          </div>
        </div>
      ) : (
        <dl>
          <div className="big">
            <dt>합계</dt>
            <dd>{full(m.total)}원</dd>
          </div>
          <div>
            <dt>공급가</dt>
            <dd>{full(m.supply)}원</dd>
          </div>
          <div>
            <dt>부가세</dt>
            <dd>{m.vat == null ? '없음' : `${full(m.vat)}원`}</dd>
          </div>
        </dl>
      )}
      {pick && quotes && (
        <Modal title="견적서 금액 가져오기" onClose={() => setPick(false)}>
          {!quotes.quotes.length && <p>이 현장에 쓴 견적이 없어요.</p>}
          {quotes.changes !== 0 && <p className="sm mut">합의한 변경 공사 {full(quotes.changes)}원을 더한 금액이에요.</p>}
          <div className="lk-dl-picks">
            <div className="g">
              {quotes.quotes.map((q) => (
                <button key={q.id} className="it" onClick={() => (set(from(q.total + quotes.changes, false)), setPick(false))}>
                  <span>
                    {quoteName(q)}
                    <small>{q.title}</small>
                  </span>
                  <span className="amt">{full(q.total + quotes.changes)}원</span>
                </button>
              ))}
            </div>
          </div>
        </Modal>
      )}
    </section>
  );
}

/** 받을 돈 회차. 동그라미를 누르면 남은 금액을 오늘 받은 것으로 적는다 */
export function RoundCards({ b, m, canWrite, editing, form, onRun, onChanged, onEdit, onSplit, onDelete }: { b: Billing; m: Money | null; canWrite: boolean; editing: string | null; form: (x: Milestone) => React.ReactNode; onRun: Run; onChanged: () => void; onEdit: (id: string) => void; onSplit: (id: string) => void; onDelete: (x: Milestone) => void }) {
  const [drag, setDrag] = useState<string | null>(null);
  const [busy, lock] = useState(false);
  const [undo, setUndo] = useState<Milestone | null>(null);
  const toggle = async (x: Milestone) => {
    lock(true);
    if (await onRun(`toggle/${x.id}`, 'POST', { left: Math.max(0, x.amount - x.paid) }, x.state === 'PAID' ? '받기 전으로 되돌렸어요.' : `${x.label} ${full(x.amount - x.paid)}원을 받은 것으로 적었어요.`)) onChanged();
    lock(false);
  };
  const move = async (from: string, to: string) => {
    if (from === to) return;
    const ids = b.milestones.map((x) => x.id).filter((x) => x !== from);
    ids.splice(b.milestones.findIndex((x) => x.id === to), 0, from);
    if (await onRun('sort', 'PUT', { ids })) onChanged();
  };
  return (
    <div className="lk-dl-rounds">
      {b.milestones.map((x) => {
        const paid = x.state === 'PAID';
        const pl = m?.plan[x.id] ?? {};
        const canToggle = !!m && canWrite && !busy && (paid ? !!m.checks[x.id] : x.amount > x.paid);
        if (editing === x.id) return <div key={x.id}>{form(x)}</div>;
        return (
          <article key={x.id} className={drag === x.id ? 'drag' : ''} onDragOver={(e) => drag && e.preventDefault()} onDrop={() => (drag && void move(drag, x.id), setDrag(null))}>
            <button
              className={`ck ${paid ? 'on' : ''}`}
              disabled={!canToggle}
              aria-pressed={paid}
              aria-label={paid ? `${x.label} 받기 전으로 되돌리기` : `${x.label} 다 받음으로 적기`}
              title={paid ? (canToggle ? '누르면 받기 전으로 되돌려요.' : '직접 적은 입금이라 아래 입금 기록에서 지워 주세요.') : '누르면 남은 금액을 오늘 받은 것으로 적어요.'}
              onClick={() => (paid ? setUndo(x) : void toggle(x))}
            >
              {paid && <Icon name="check" size={18} />}
            </button>
            <div className="tx">
              <b>
                {x.label}
                {x.ratio !== null && <small>{x.ratio}%</small>}
              </b>
              <span>
                {x.dueDate ? `예정 ${md(x.dueDate)}` : '예정일 미정'}
                {x.dueRule ? ` · ${DUE_RULE[x.dueRule]}` : ''}
              </span>
              {x.memo && <span>{x.memo}</span>}
            </div>
            <div className="amt">
              <b>{full(x.amount)}원</b>
              {x.paid > 0 && !paid && (
                <span>
                  받음 {full(x.paid)} · 남음 {full(x.amount - x.paid)}
                </span>
              )}
            </div>
            <span className={`tag ${MILESTONE_TONE[x.state]}`}>
              {MILESTONE_STATE[x.state]}
            </span>
            <div className="opt">
              {m && (
                <>
                  <select aria-label={`${x.label} 받는 방식`} disabled={!canWrite} value={pl.method ?? ''} onChange={(e) => onRun(`plan/${x.id}`, 'PUT', { method: e.target.value })}>
                    <option value="">받는 방식</option>
                    {PAYMENT_METHODS.map((k) => (
                      <option key={k}>{k}</option>
                    ))}
                  </select>
                  <select aria-label={`${x.label} 증빙`} disabled={!canWrite} value={pl.evidence ?? ''} onChange={(e) => onRun(`plan/${x.id}`, 'PUT', { evidence: e.target.value })}>
                    <option value="">증빙</option>
                    {SALES_EVIDENCE_KEYS.map((k) => (
                      <option key={k} value={k}>
                        {SALES_EVIDENCE[k]}
                      </option>
                    ))}
                  </select>
                  {pl.evidence && pl.evidence !== 'NONE' && (
                    <button className={`chip ${pl.issued ? 'on' : ''}`} aria-pressed={!!pl.issued} disabled={!canWrite} onClick={() => onRun(`plan/${x.id}`, 'PUT', { issued: !pl.issued })}>
                      {pl.issued ? '발급했어요' : '발급 전'}
                    </button>
                  )}
                </>
              )}
              <span className="grow" />
              {canWrite && (
                <>
                  {!paid && <MessageButton kind="pay.notice" refId={x.id} label="안내 문자" />}
                  {!paid && (
                    <button className="btn sm ghost" onClick={() => onSplit(x.id)}>
                      나눠 받기
                    </button>
                  )}
                  <button className="btn sm ghost" onClick={() => onEdit(x.id)}>
                    고치기
                  </button>
                  <button className="btn sm ghost" aria-label={`${x.label} 지우기`} onClick={() => onDelete(x)}>
                    <Icon name="trash" size={16} />
                  </button>
                  {m && (
                    <span className="grip" draggable title="끌어서 순서 바꾸기" onDragStart={() => setDrag(x.id)} onDragEnd={() => setDrag(null)}>
                      <Icon name="grip" size={16} />
                    </span>
                  )}
                </>
              )}
            </div>
          </article>
        );
      })}
      {undo && <Confirm title={`${undo.label}을(를) 받기 전으로 되돌릴까요?`} body="동그라미로 적은 입금 기록만 지워져요." yes="되돌리기" onClose={() => setUndo(null)} onYes={async () => void (await toggle(undo))} />}
    </div>
  );
}

/** 결제 문구: 안내(다음 회차) · 현황(전체) 두 가지를 바로 만들어 복사한다 */
export function PayCopy({ name, b, m, onClose }: { name: string; b: Billing; m: Money; onClose: () => void }) {
  const co = useCompanyInfo();
  const [cfg, set] = useState<DealConfig | null>(null);
  const [kind, setKind] = useState<'next' | 'all'>('next');
  const [setting, setSetting] = useState(false);
  useEffect(() => {
    api<DealConfig>('deal/config')
      .then(set)
      .catch((e: Error) => toast(e.message));
  }, []);
  if (!cfg || !co) return null;
  if (setting) return <CopySettings kind="pay" value={cfg.pay} items={PAY_COPY_ITEMS} onSaved={set} onClose={() => setSetting(false)} />;
  const on = (k: string) => cfg.pay.show.includes(k);
  const next = b.milestones.find((x) => x.state !== 'PAID');
  const acc = companyAccountLine(co);
  const due = (x: Milestone) => (on('due') && x.dueDate ? ` (예정일 ${md(x.dueDate)})` : '');
  const sum = [
    on('contract') && `계약 금액 ${full(m.total)}원`,
    on('vat') && (m.vat == null ? '부가세 없는 계약' : `공급가 ${full(m.supply)}원 · 부가세 ${full(m.vat)}원`),
    on('paid') && `받은 금액 ${full(b.totals.paid)}원`,
    on('left') && `남은 금액 ${full(Math.max(0, m.total - b.totals.paid))}원`,
  ]
    .filter(Boolean)
    .join('\n');
  const text = [
    fillCopy(cfg.pay.hello, co.name, name),
    kind === 'next' ? (next ? `이번에 결제하실 금액\n${next.label} ${full(next.amount - next.paid)}원${due(next)}` : '모든 회차를 받았어요. 고맙습니다.') : b.milestones.map((x) => `${x.state === 'PAID' ? '완료' : '예정'} · ${x.label} ${full(x.amount)}원${x.state === 'PAID' ? '' : `${x.paid ? ` (받은 금액 ${full(x.paid)}원)` : ''}${due(x)}`}`).join('\n'),
    sum,
    on('account') && acc && `입금 계좌\n${acc}`,
    fillCopy(cfg.pay.bye, co.name, name),
  ]
    .filter(Boolean)
    .join('\n\n');
  return (
    <TextPreview
      title="결제 문구"
      text={text}
      onClose={onClose}
      lead={
        <div className="row">
          <div className="seg" data-guard-skip>
            <button className={kind === 'next' ? 'on' : ''} onClick={() => setKind('next')}>
              결제 안내
            </button>
            <button className={kind === 'all' ? 'on' : ''} onClick={() => setKind('all')}>
              결제 현황
            </button>
          </div>
          <span className="grow" />
          <button className="btn sm ghost" onClick={() => setSetting(true)}>
            문구 설정
          </button>
        </div>
      }
    />
  );
}

/** 통화로 합의한 추가비를 한 줄로 적는다. 적으면 변경 합의 기록과 계약 금액 · 회차에 함께 들어간다 */
export function QuickExtra({ pid, b, onDone, onClose }: { pid: string; b: Billing; onDone: () => void; onClose: () => void }) {
  const [f, set] = useState({ title: '', price: '', minus: false, mid: '', how: '통화로 확인' });
  const [busy, lock] = useState(false);
  const items = [{ name: f.title.trim(), qty: 1, unit: '식', price: (num(f.price) ?? 0) * (f.minus ? -1 : 1) }];
  const t = changeTotals(items);
  const open = b.milestones.filter((x) => x.state !== 'PAID');
  const save = async (agreed: boolean) => {
    if (!f.title.trim()) return toast('무엇이 추가됐는지 적어 주세요.');
    if (!items[0]!.price) return toast('금액을 적어 주세요.');
    if (agreed && f.how.trim().length < 2) return toast('어떻게 확인받았는지 적어 주세요.');
    lock(true);
    try {
      const l = await api<{ orders: { id: string; seq: number }[] }>(`projects/${pid}/changes`, { method: 'POST', body: { title: f.title.trim(), items, payMode: 'SEPARATE' } });
      const made = [...l.orders].sort((x, y) => y.seq - x.seq)[0]!;
      if (agreed) await api(`projects/${pid}/changes/${made.id}/approve`, { method: 'POST', body: { note: f.how.trim(), ...(f.mid ? { milestoneId: f.mid } : {}) } });
      toast(agreed ? '추가비를 계약 금액과 회차에 넣었어요.' : '추가비를 적어 뒀어요. 합의하면 계약 금액에 들어가요.');
      onDone();
      onClose();
    } catch (e) {
      toast((e as Error).message);
      onDone();
      lock(false);
    }
  };
  return (
    <Modal
      title="추가비 적기"
      onClose={onClose}
      foot={
        <>
          <button className="btn" disabled={busy} onClick={() => save(false)}>
            적어만 두기
          </button>
          <button className="btn acc" disabled={busy} onClick={() => save(true)}>
            합의됨으로 넣기
          </button>
        </>
      }
    >
      <label className="lk-dl-f">
        내용
        <input autoFocus maxLength={60} value={f.title} placeholder="예: 매입등 4개 추가" onChange={(e) => set({ ...f, title: e.target.value })} />
      </label>
      <div className="lk-dl-f">
        <span>금액 (부가세 별도)</span>
        <div className="row" style={{ flexWrap: 'nowrap' }}>
          <div className="seg">
            <button className={f.minus ? '' : 'on'} onClick={() => set({ ...f, minus: false })}>
              추가
            </button>
            <button className={f.minus ? 'on' : ''} onClick={() => set({ ...f, minus: true })}>
              감액
            </button>
          </div>
          <input className="grow" aria-label="금액" inputMode="numeric" value={f.price} onChange={(e) => set({ ...f, price: full(num(e.target.value)) })} />
        </div>
        {t.total !== 0 && (
          <span>
            부가세를 더하면 {t.total < 0 ? '−' : ''}
            {full(Math.abs(t.total))}원이에요.
          </span>
        )}
      </div>
      {!f.minus && (
        <label className="lk-dl-f">
          받는 회차
          <select value={f.mid} onChange={(e) => set({ ...f, mid: e.target.value })}>
            <option value="">새 회차로 따로 받기</option>
            {open.map((x) => (
              <option key={x.id} value={x.id}>
                {x.label}에 더하기 ({full(x.amount)}원)
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="lk-dl-f">
        고객 확인
        <input maxLength={200} value={f.how} onChange={(e) => set({ ...f, how: e.target.value })} />
      </label>
    </Modal>
  );
}

export function DealMemos({ m, canWrite, onRun }: { m: Money; canWrite: boolean; onRun: Run }) {
  const [text, set] = useState('');
  const [edit, setEdit] = useState<{ id: string; text: string } | null>(null);
  const [del, setDel] = useState<string | null>(null);
  if (!canWrite && !m.memos.length) return null;
  const add = async () => {
    if (text.trim() && (await onRun('memos', 'POST', { text: text.trim() }))) set('');
  };
  return (
    <section className="lk-dl-grp lk-dl-memos">
      <header>
        <h3>계약 메모</h3>
        <span className="sm mut">회사만 봐요</span>
      </header>
      {canWrite && (
        <div className="row" style={{ flexWrap: 'nowrap' }}>
          <input className="grow" value={text} maxLength={1000} placeholder="예: 잔금은 입주 청소 뒤에 받기로 함" aria-label="새 계약 메모" onChange={(e) => set(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && void add()} />
          <button className="btn" disabled={!text.trim()} onClick={add}>
            남기기
          </button>
        </div>
      )}
      {m.memos.map((x) =>
        edit?.id === x.id ? (
          <div key={x.id} className="ed1">
            <textarea rows={3} autoFocus maxLength={1000} value={edit.text} aria-label="메모 고치기" onChange={(e) => setEdit({ ...edit, text: e.target.value })} />
            <div className="row">
              <span className="grow" />
              <button className="btn sm ghost" onClick={() => setEdit(null)}>
                취소
              </button>
              <button className="btn sm on" disabled={!edit.text.trim()} onClick={async () => (await onRun('memos', 'POST', { id: x.id, text: edit.text.trim() })) && setEdit(null)}>
                저장
              </button>
            </div>
          </div>
        ) : (
          <article key={x.id}>
            <p>{x.text}</p>
            <small>
              {x.by} · {md(x.at)}
            </small>
            {canWrite && (
              <span className="ac">
                <button className="btn sm ghost" aria-label="메모 고치기" onClick={() => setEdit({ id: x.id, text: x.text })}>
                  <Icon name="pen" size={16} />
                </button>
                <button className="btn sm ghost" aria-label="메모 지우기" onClick={() => setDel(x.id)}>
                  <Icon name="trash" size={16} />
                </button>
              </span>
            )}
          </article>
        ),
      )}
      {del && <Confirm title="이 메모를 지울까요?" body="지운 메모는 되돌릴 수 없어요." yes="지우기" danger onClose={() => setDel(null)} onYes={async () => void (await onRun(`memos/${del}`, 'DELETE'))} />}
    </section>
  );
}

const ACT: Record<string, string> = {
  'project.update': '계약 금액을 바꿨어요',
  'deal.amount': '계약 금액을 바꿨어요',
  'deal.quote.state': '견적 상태를 바꿨어요',
  'billing.default': '기본 회차를 만들었어요',
  'billing.redistribute': '회차 금액을 다시 나눴어요',
  'billing.sort': '회차 순서를 바꿨어요',
  'billing.milestone.create': '회차를 더했어요',
  'billing.milestone.update': '회차를 고쳤어요',
  'billing.milestone.delete': '회차를 지웠어요',
  'billing.payment.create': '입금을 적었어요',
  'billing.payment.delete': '입금 기록을 지웠어요',
  'change.approve': '추가 공사를 합의했어요',
  'change.sign': '고객이 추가 공사에 서명했어요',
};
/** 이력 한 줄에 붙일 금액. 기록마다 모양이 달라 아는 것만 읽는다 */
function amountOf(diff: unknown) {
  const d = (diff ?? {}) as Record<string, unknown>;
  const n = (v: unknown): number | null => (typeof v === 'number' ? v : v && typeof v === 'object' && typeof (v as { total?: unknown }).total === 'number' ? (v as { total: number }).total : null);
  const pair = (v: unknown) => {
    const x = (v ?? {}) as { from?: unknown; to?: unknown };
    const a = n(x.from);
    const b = n(x.to);
    return a != null && b != null && a !== b ? `${full(a)}원 → ${full(b)}원` : '';
  };
  return pair(d) || pair(d.amount) || pair(d.contractAmount) || (n(d.amount) != null ? `${full(n(d.amount))}원` : '');
}
export function MoneyHistory({ m }: { m: Money }) {
  if (!m.history.length) return null;
  return (
    <Fold title="금액 이력" side={<span className="sm mut">{m.history.length}건</span>}>
      <ul className="lk-dl-hist">
        {m.history.map((h) => (
          <li key={h.id}>
            <span>
              {[h.label, ACT[h.action] ?? '금액 정보를 바꿨어요'].filter(Boolean).join(' · ')}
              {amountOf(h.diff) && <b>{amountOf(h.diff)}</b>}
            </span>
            <small>
              {h.by ?? '고객'} · {md(h.at)}
            </small>
          </li>
        ))}
      </ul>
    </Fold>
  );
}
