'use client';

import { useCallback, useEffect, useState } from 'react';
import { CHANGE_PAY_MODE, CHANGE_STATUS, DUE_RULE, ESTIMATE_UNITS, changeTotals, type ChangeLine, type ChangePayMode, type ChangeStatusKey, type DueRuleKey } from '@the-besir/shared';
import { Icon, toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { full, num } from './interior';

export interface ChangeOrder {
  id: string;
  seq: number;
  title: string;
  reason: string | null;
  items: ChangeLine[];
  supply: number;
  vat: number;
  total: number;
  cost: number | null;
  payMode: ChangePayMode;
  dueRule: DueRuleKey | null;
  status: ChangeStatusKey;
  hash: string | null;
  byName: string | null;
  createdAt: string;
  requestedAt: string | null;
  approvedVia: 'CUSTOMER' | 'STAFF' | null;
  approvedAt: string | null;
  approvedByName: string | null;
  approveNote: string | null;
  signerName: string | null;
  signImage: string | null;
  signIp: string | null;
  signUa: string | null;
  prevAmount: number | null;
  nextAmount: number | null;
  applied: { milestoneId: string; label: string; from: number | null; to: number }[] | null;
}
export interface ChangeList {
  contractAmount: number;
  baseAmount: number;
  added: number;
  pending: number;
  shareOn: boolean;
  canSeeCost: boolean;
  orders: ChangeOrder[];
}

const TONE: Record<ChangeStatusKey, string> = { DRAFT: '', REQUESTED: 'yel', APPROVED: 'grn', CANCELED: 'mut' };
const RULES = Object.keys(DUE_RULE) as DueRuleKey[];
export const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${full(Math.abs(n))}`;
const dt = (iso: string) => new Date(iso).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

/**
 * 수금 탭 위 '변경 · 추가 공사': 공사 중 생긴 추가 · 감액 공사를 적고, 손님 동의(고객 페이지 서명 또는 담당자 기록)를 받으면
 * 계약 금액 · 수금 회차에 반영된다. 반영된 건 고칠 수 없고, 되돌리려면 감액 건을 새로 만든다.
 */
export function ChangeOrders({
  projectId,
  canWrite,
  onApplied,
  milestones = [],
  hidden,
  onHide,
}: {
  projectId: string;
  canWrite: boolean;
  onApplied: () => void;
  /** 추가비를 같이 받을 회차 */
  milestones?: { id: string; label: string; state: string }[];
  /** 고객 페이지에서 내린 변경 공사 */
  hidden?: string[];
  onHide?: (id: string, hidden: boolean) => void;
}) {
  const [mid, setMid] = useState('');
  const [l, setL] = useState<ChangeList | null>(null);
  const [form, setForm] = useState<ChangeOrder | 'new' | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [approving, setApproving] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    api<ChangeList>(`projects/${projectId}/changes`)
      .then(setL)
      .catch((e: Error) => toast(e.message));
  }, [projectId]);
  useEffect(load, [load]);

  const run = async (path: string, method: string, body: object | undefined, msg: string, applied = false) => {
    setBusy(true);
    try {
      setL(await api<ChangeList>(`projects/${projectId}/changes${path}`, { method, body }));
      toast(msg);
      if (applied) onApplied();
      return true;
    } catch (e) {
      toast((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  if (!l) return null;
  const live = l.orders.filter((o) => o.status !== 'CANCELED');
  const canceled = l.orders.filter((o) => o.status === 'CANCELED');
  if (!live.length && !canceled.length && !canWrite) return null;

  return (
    <div className="card col" style={{ gap: 10 }}>
      <div className="row wrap" style={{ gap: 8 }}>
        <span className="b">변경 · 추가 공사</span>
        {l.added !== 0 && (
          <span className="sm mut">
            처음 계약 {full(l.baseAmount)}원 · 변경 {signed(l.added)}원 → 지금 <b style={{ color: 'var(--ink)' }}>{full(l.contractAmount)}원</b>
          </span>
        )}
        {l.pending !== 0 && <span className="tag yel">동의 대기 {signed(l.pending)}원</span>}
        <span className="grow" />
        {canWrite && !form && (
          <button className="btn sm" onClick={() => setForm('new')}>
            + 변경 공사
          </button>
        )}
      </div>

      {form && (
        <ChangeForm
          o={form === 'new' ? null : form}
          canSeeCost={l.canSeeCost}
          busy={busy}
          onCancel={() => setForm(null)}
          onSubmit={async (body) => {
            const ok = form === 'new' ? await run('', 'POST', body, '변경 공사를 적어 뒀어요.') : await run(`/${form.id}`, 'PUT', body, '고쳤어요.');
            if (ok) setForm(null);
          }}
        />
      )}

      {!live.length && !form && (
        <div className="sm mut">
          공사 중 손님 요청으로 늘거나 빠지는 공사를 적어요. 손님이 고객 페이지에서 동의 · 서명하면(또는 받은 동의를 기록하면) 계약 금액과 수금 일정에 바로 반영돼요.
        </div>
      )}

      {live.map((o) => (
        <div key={o.id} className="col" style={{ gap: 6, borderTop: '1px solid var(--line)', paddingTop: 8 }}>
          <div className="row" style={{ gap: 8, flexWrap: 'nowrap', cursor: 'pointer' }} onClick={() => setOpen(open === o.id ? null : o.id)}>
            <span className="xs mut" style={{ whiteSpace: 'nowrap' }}>
              변경 {o.seq}
            </span>
            <span className="b" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {o.title}
            </span>
            <span className={`tag ${TONE[o.status]}`} style={{ whiteSpace: 'nowrap' }}>
              {CHANGE_STATUS[o.status]}
            </span>
            <span className="grow" />
            <a className="xs mut" href={`/print/change/${projectId}/${o.id}`} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} style={{ whiteSpace: 'nowrap', textDecoration: 'underline' }}>
              인쇄 · PDF
            </a>
            <span className="b" style={{ whiteSpace: 'nowrap', color: o.total < 0 ? 'var(--red)' : undefined }}>
              {signed(o.total)}원
            </span>
          </div>
          {o.status === 'APPROVED' && (
            <div className="xs mut">
              {o.approvedVia === 'CUSTOMER' ? `${o.signerName}님 고객 페이지 서명` : `${o.approvedByName ?? ''} 기록 · ${o.approveNote}`} · {o.approvedAt ? dt(o.approvedAt) : ''} · 계약 {full(o.prevAmount)} → {full(o.nextAmount)}원
            </div>
          )}
          {o.status === 'APPROVED' && canWrite && onHide && hidden && (
            <div className="row">
              <button className="btn sm ghost" aria-pressed={!hidden.includes(o.id)} onClick={() => onHide(o.id, !hidden.includes(o.id))}>
                <Icon name={hidden.includes(o.id) ? 'eyeOff' : 'eye'} size={16} />
                {hidden.includes(o.id) ? '고객 페이지에 안 보여요' : '고객 페이지에 보여요'}
              </button>
            </div>
          )}
          {o.status === 'REQUESTED' && <div className="xs mut">{o.requestedAt ? dt(o.requestedAt) : ''}에 동의를 요청했어요. 손님이 고객 페이지에서 서명하면 알려 드려요.</div>}

          {open === o.id && <ChangeDetail o={o} />}

          {approving === o.id && (
            <div className="note row wrap" style={{ gap: 8 }}>
              {o.total > 0 && milestones.some((x) => x.state !== 'PAID') && (
                <select aria-label="받는 회차" value={mid} onChange={(e) => setMid(e.target.value)} style={{ width: 'auto' }}>
                  <option value="">{CHANGE_PAY_MODE[o.payMode]}</option>
                  {milestones
                    .filter((x) => x.state !== 'PAID')
                    .map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.label}에 더해 받기
                      </option>
                    ))}
                </select>
              )}
              <input className="grow" autoFocus value={note} onChange={(e) => setNote(e.target.value)} placeholder="어떻게 동의받았나요? 예: 12/22 통화로 동의" maxLength={200} />
              <button
                className="btn sm acc"
                disabled={busy || note.trim().length < 2}
                onClick={async () => {
                  if (await run(`/${o.id}/approve`, 'POST', { note, ...(mid && o.total > 0 ? { milestoneId: mid } : {}) }, '동의를 기록하고 계약 금액 · 수금에 반영했어요.', true)) setApproving(null);
                }}
                style={{ whiteSpace: 'nowrap' }}
              >
                기록하고 반영
              </button>
              <button className="btn sm ghost" onClick={() => setApproving(null)}>
                취소
              </button>
            </div>
          )}

          {canWrite && approving !== o.id && (o.status === 'DRAFT' || o.status === 'REQUESTED') && (
            <div className="row wrap" style={{ gap: 6 }}>
              {o.status === 'DRAFT' && (
                <>
                  <button className="btn sm ghost" onClick={() => setForm(o)}>
                    고치기
                  </button>
                  <button className="btn sm acc" disabled={busy || !l.shareOn || !o.total} onClick={() => run(`/${o.id}/request`, 'POST', undefined, '고객 페이지에 동의 요청을 올렸어요.')}>
                    손님 동의 요청
                  </button>
                </>
              )}
              {o.status === 'REQUESTED' && (
                <button className="btn sm ghost" disabled={busy} onClick={() => run(`/${o.id}/withdraw`, 'POST', undefined, '요청을 거뒀어요. 고칠 수 있어요.')}>
                  요청 거두기
                </button>
              )}
              {(o.status === 'DRAFT' || o.status === 'REQUESTED') && (
                <>
                  <button
                    className="btn sm ghost"
                    disabled={busy || !o.total}
                    onClick={() => {
                      setNote('');
                      setMid('');
                      setApproving(o.id);
                    }}
                  >
                    동의받음 기록
                  </button>
                  <button
                    className="btn sm ghost dan"
                    disabled={busy}
                    onClick={() => confirm(o.status === 'DRAFT' ? '이 변경 공사를 지울까요?' : '동의 요청을 취소할까요? 고객 페이지에서 사라지고 취소로 남아요.') && run(`/${o.id}`, 'DELETE', undefined, o.status === 'DRAFT' ? '지웠어요.' : '취소했어요.')}
                  >
                    {o.status === 'DRAFT' ? '지우기' : '취소'}
                  </button>
                </>
              )}
              <span className="grow" />
            </div>
          )}
          {canWrite && o.status === 'DRAFT' && !l.shareOn && <div className="xs mut">손님 동의 요청은 고객 페이지 링크가 열려 있어야 해요. 통화 · 문자로 받았다면 &lsquo;동의받음 기록&rsquo;을 눌러요.</div>}
        </div>
      ))}

      {canceled.length > 0 && (
        <div className="xs mut" style={{ borderTop: '1px solid var(--line)', paddingTop: 6 }}>
          취소: {canceled.map((o) => `변경 ${o.seq} ${o.title} (${signed(o.total)}원)`).join(' · ')}
        </div>
      )}
    </div>
  );
}

function ChangeDetail({ o }: { o: ChangeOrder }) {
  return (
    <div className="col" style={{ gap: 8 }}>
      {o.reason && <div className="sm">사유: {o.reason}</div>}
      <div className="lk-dl-tbl" style={{ overflowX: 'auto' }}>
        <table>
          <thead>
            <tr>
              <th>항목</th>
              <th style={{ textAlign: 'right' }}>수량</th>
              <th style={{ textAlign: 'right' }}>단가</th>
              <th style={{ textAlign: 'right' }}>금액</th>
              {o.cost !== null && <th style={{ textAlign: 'right' }}>원가</th>}
            </tr>
          </thead>
          <tbody>
            {o.items.map((it, k) => (
              <tr key={k}>
                <td>
                  {it.name}
                  {it.spec && <span className="xs mut"> · {it.spec}</span>}
                </td>
                <td style={{ textAlign: 'right' }}>
                  {it.qty} {it.unit}
                </td>
                <td style={{ textAlign: 'right' }}>{signed(it.price)}</td>
                <td style={{ textAlign: 'right' }}>{signed(Math.round(it.qty * it.price))}</td>
                {o.cost !== null && <td style={{ textAlign: 'right' }}>{full(Math.round(it.qty * (it.cost ?? 0)))}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="sm" style={{ textAlign: 'right' }}>
        공급가 {signed(o.supply)} · 부가세 {signed(o.vat)} · <b>합계 {signed(o.total)}원</b>
        {o.cost !== null && o.cost > 0 && <span className="mut"> · 원가 {full(o.cost)} · 이익 {full(o.supply - o.cost)}</span>}
      </div>
      <div className="xs mut">
        {o.total > 0 ? `받기: ${CHANGE_PAY_MODE[o.payMode]}${o.payMode === 'SEPARATE' && o.dueRule ? ` · ${DUE_RULE[o.dueRule]}` : ''}` : '감액: 뒤 회차부터 남은 금액에서 빼요'}
        {o.byName ? ` · 작성 ${o.byName}` : ''}
      </div>
      {o.applied && o.applied.length > 0 && (
        <div className="xs mut">반영: {o.applied.map((a) => (a.from === null ? `${a.label} 새로 ${full(a.to)}원` : `${a.label} ${full(a.from)} → ${full(a.to)}원`)).join(' · ')}</div>
      )}
      {o.approvedVia === 'CUSTOMER' && (
        <div className="row" style={{ gap: 10, flexWrap: 'nowrap', alignItems: 'center' }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {o.signImage && <img src={o.signImage} alt="서명" style={{ width: 120, border: '1px solid var(--line)', borderRadius: 8, background: '#fff' }} />}
          <div className="xs mut col" style={{ gap: 2 }}>
            <span>접속 {o.signIp ?? '–'}</span>
            <span style={{ wordBreak: 'break-all' }}>{o.signUa ?? ''}</span>
            {o.hash && <span>문서 지문 {o.hash.slice(0, 16)}</span>}
          </div>
        </div>
      )}
    </div>
  );
}

interface Row {
  name: string;
  spec: string;
  qty: string;
  unit: string;
  price: string;
  minus: boolean;
  cost: string;
}
const toRow = (l?: ChangeLine): Row => ({
  name: l?.name ?? '',
  spec: l?.spec ?? '',
  qty: l ? String(l.qty) : '1',
  unit: l?.unit ?? '식',
  price: l ? full(Math.abs(l.price)) : '',
  minus: !!l && l.price < 0,
  cost: l?.cost ? full(l.cost) : '',
});

/** 변경 공사 적기 · 고치기. 단가 · 원가는 VAT 별도, '빼기'를 누르면 감액 줄 */
function ChangeForm({
  o,
  canSeeCost,
  busy,
  onSubmit,
  onCancel,
}: {
  o: ChangeOrder | null;
  canSeeCost: boolean;
  busy: boolean;
  onSubmit: (body: object) => void;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState(o?.title ?? '');
  const [reason, setReason] = useState(o?.reason ?? '');
  const [payMode, setPayMode] = useState<ChangePayMode>(o?.payMode ?? 'SEPARATE');
  const [dueRule, setDueRule] = useState<DueRuleKey | ''>(o ? (o.dueRule ?? '') : 'END_PLUS_3');
  const [rows, setRows] = useState<Row[]>(o ? o.items.map(toRow) : [toRow()]);
  const set = (k: number, p: Partial<Row>) => setRows(rows.map((r, i) => (i === k ? { ...r, ...p } : r)));
  const lines = (): ChangeLine[] =>
    rows
      .filter((r) => r.name.trim())
      .map((r) => ({
        name: r.name.trim(),
        spec: r.spec.trim(),
        qty: Number(r.qty) || 0,
        unit: r.unit,
        price: (num(r.price) ?? 0) * (r.minus ? -1 : 1),
        ...(canSeeCost ? { cost: num(r.cost) ?? 0 } : {}),
      }));
  const t = changeTotals(lines());
  const submit = () => {
    if (!title.trim()) return toast('제목을 적어 주세요.');
    const items = lines();
    if (!items.length) return toast('항목을 하나 이상 적어 주세요.');
    if (items.some((x) => x.qty <= 0)) return toast('수량을 적어 주세요.');
    onSubmit({ title, reason: reason.trim() || null, items, payMode, dueRule: dueRule || null });
  };
  return (
    <div className="note col" style={{ gap: 8 }}>
      <div className="fg fg2">
        <div>
          <label>제목 (손님에게 보여요)</label>
          <input value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} placeholder="예: 베란다 확장 추가" />
        </div>
        <div>
          <label>사유 (손님에게 보여요)</label>
          <input value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} placeholder="예: 현장 확인 중 손님 요청" />
        </div>
      </div>
      <div className="lk-dl-tbl in" style={{ overflowX: 'auto' }}>
        <table className="chg-lines">
          <thead>
            <tr>
              <th style={{ minWidth: 150 }}>항목</th>
              <th style={{ minWidth: 100 }}>규격</th>
              <th style={{ width: 70 }}>수량</th>
              <th style={{ width: 70 }}>단위</th>
              <th style={{ width: 150 }}>단가 (VAT 별도)</th>
              {canSeeCost && <th style={{ width: 110 }}>원가 단가</th>}
              <th style={{ width: 110, textAlign: 'right' }}>금액</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((r, k) => (
              <tr key={k}>
                <td>
                  <input value={r.name} maxLength={100} onChange={(e) => set(k, { name: e.target.value })} placeholder="예: 매입등 추가" />
                </td>
                <td>
                  <input value={r.spec} maxLength={100} placeholder="규격" onChange={(e) => set(k, { spec: e.target.value })} />
                </td>
                <td>
                  <input value={r.qty} aria-label="수량" inputMode="decimal" onChange={(e) => set(k, { qty: e.target.value.replace(/[^\d.]/g, '') })} />
                </td>
                <td>
                  <select value={r.unit} onChange={(e) => set(k, { unit: e.target.value })}>
                    {ESTIMATE_UNITS.map((u) => (
                      <option key={u}>{u}</option>
                    ))}
                  </select>
                </td>
                <td>
                  <div className="row" style={{ gap: 4, flexWrap: 'nowrap' }}>
                    <button type="button" className={`btn sm ${r.minus ? 'dan' : 'ghost'}`} title="감액(빼는 공사)" onClick={() => set(k, { minus: !r.minus })} style={{ minWidth: 34 }}>
                      {r.minus ? '−' : '+'}
                    </button>
                    <input value={r.price} placeholder="단가 (부가세 별도)" inputMode="numeric" onChange={(e) => set(k, { price: full(num(e.target.value)) })} />
                  </div>
                </td>
                {canSeeCost && (
                  <td>
                    <input value={r.cost} placeholder="원가 단가" inputMode="numeric" onChange={(e) => set(k, { cost: full(num(e.target.value)) })} />
                  </td>
                )}
                <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{signed(Math.round((Number(r.qty) || 0) * (num(r.price) ?? 0) * (r.minus ? -1 : 1)))}</td>
                <td>
                  {rows.length > 1 && (
                    <button type="button" className="btn sm ghost" onClick={() => setRows(rows.filter((_, i) => i !== k))}>
                      ×
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="row wrap" style={{ gap: 8 }}>
        <button type="button" className="btn sm ghost" onClick={() => setRows([...rows, toRow()])}>
          + 줄 추가
        </button>
        <span className="grow" />
        <span className="sm">
          공급가 {signed(t.supply)} · 부가세 {signed(t.vat)} · <b>합계 {signed(t.total)}원</b>
          {canSeeCost && t.cost > 0 && <span className="mut"> · 원가 {full(t.cost)}</span>}
        </span>
      </div>
      {t.total > 0 && (
        <div className="row wrap" style={{ gap: 8, alignItems: 'center' }}>
          <span className="sm">추가 금액 받기</span>
          <select value={payMode} onChange={(e) => setPayMode(e.target.value as ChangePayMode)} style={{ width: 'auto' }}>
            {(Object.keys(CHANGE_PAY_MODE) as ChangePayMode[]).map((k) => (
              <option key={k} value={k}>
                {CHANGE_PAY_MODE[k]}
              </option>
            ))}
          </select>
          {payMode === 'SEPARATE' && (
            <select value={dueRule} onChange={(e) => setDueRule(e.target.value as DueRuleKey | '')} style={{ width: 'auto' }}>
              <option value="">예정일 나중에</option>
              {RULES.map((r) => (
                <option key={r} value={r}>
                  {DUE_RULE[r]}
                </option>
              ))}
            </select>
          )}
        </div>
      )}
      {t.total < 0 && <div className="xs mut">감액은 동의되면 뒤 회차부터 입금 안 된 금액에서 빼요.</div>}
      <div className="row">
        <span className="grow" />
        <button className="btn sm ghost" onClick={onCancel}>
          취소
        </button>
        <button className="btn sm acc" disabled={busy} onClick={submit}>
          {o ? '고치기' : '적어 두기'}
        </button>
      </div>
      <style>{`.chg-lines td{padding:3px 4px}.chg-lines input,.chg-lines select{min-width:0;width:100%}`}</style>
    </div>
  );
}
