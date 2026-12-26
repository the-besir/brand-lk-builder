'use client';
import { OrderBoard } from './projx-order';
import { Fold } from './projx-deal-kit';
import { OrderPreview } from './lk-spec';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  EXPENSE_FILE_KINDS,
  EXPENSE_STATUS,
  EXPENSE_STATUS_KEYS,
  PAYMENT_METHODS,
  TRADES,
  type ExpenseStatusKey,
} from '@the-besir/shared';
import { Empty, Kpi, toast } from '@the-besir/ui';
import { api, useMe } from '@the-besir/web/client';
import { TradeOptions } from '@/components/company-trades';
import {
  EXPENSE_TONE,
  dateInput,
  full,
  md,
  num,
  today,
  uploadDoc,
  useVendorOptions,
  won,
  type Expense,
  type Project,
} from './interior';
import { OrderPlan } from './order-plan';
import { BudgetCard, BudgetOverview } from './budget-card';
import { ReceiveDialog, ResolveDialog, receiptSummary } from './receipt-dialogs';
import { DateInput } from '@/components/date-field';

const NEXT: Partial<Record<ExpenseStatusKey, ExpenseStatusKey>> = {
  REQUESTED: 'ORDERED',
  ORDERED: 'RECEIVED',
  RECEIVED: 'PAID',
};

/**
 * 발주 · 지출 목록과 등록. projectId 가 있으면 그 현장만(현장 상세 탭), 없으면 전체(발주 · 지출 메뉴).
 * 상태: 발주 요청 → 발주 완료 → 입고 → 결제 완료. 결제 완료는 원가 열람 권한이 있어야 표시할 수 있다.
 * 금액은 원가 열람 권한이 없으면 자기가 요청한 건만 보인다(서버가 null 로 준다).
 */
export function ExpensePanel({ projectId }: { projectId?: string }) {
  const { me } = useMe();
  const canWrite = me?.access.exp === 'WRITE';
  const canSeeCost = me?.user.canSeeCost ?? false;
  const vendors = useVendorOptions();
  const [rows, setRows] = useState<Expense[] | null>(null);
  const [status, setStatus] = useState<ExpenseStatusKey | ''>('');
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [paying, setPaying] = useState<Expense | null>(null);
  const [planning, setPlanning] = useState(false);
  /** 견적으로 만든 발주가 위 발주 목록에도 바로 보이게 */
  const [planned, setPlanned] = useState(0);
  const [receiving, setReceiving] = useState<Expense | null>(null);
  const [resolving, setResolving] = useState<Expense | null>(null);
  /** 따로 보기: 입고 기다림(발주 완료) · 입고 문제 */
  const [special, setSpecial] = useState<'' | 'wait' | 'issue'>('');
  const [projects, setProjects] = useState<Project[]>([]);

  const reload = useCallback(() => {
    api<Expense[]>(`expenses${projectId ? `?projectId=${projectId}` : ''}`)
      .then(rs=>setRows(rs.filter(r=>!!r.projectId&&!!r.project)))
      .catch((e: Error) => toast(e.message));
  }, [projectId]);
  useEffect(reload, [reload]);
  useEffect(() => {
    if (projectId || !canWrite) return;
    api<Project[]>('projects')
      .then((ps) => setProjects(ps.filter((p) => p.status !== 'AFTER_SERVICE')))
      .catch(() => setProjects([]));
  }, [projectId, canWrite]);

  const shown = useMemo(() => {
    const s = q.trim();
    return (rows ?? []).filter(
      (r) =>
        (!status || r.status === status) &&
        (special !== 'wait' || r.status === 'ORDERED') &&
        (special !== 'issue' || r.receiptIssue) &&
        (!s || [r.item, r.trade, r.vendor?.name ?? '', r.project?.name??'',...(r.lines??[]).map(l=>l.name+' '+(l.spec??'')),r.memo ?? ''].some((x) => x.includes(s))),
    );
  }, [rows, status, q, special]);

  const patch = async (id: string, body: Record<string, unknown>, msg: string) => {
    try {
      const e = await api<Expense>(`expenses/${id}`, { method: 'PATCH', body });
      setRows((rs) => rs?.map((r) => (r.id === id ? e : r)) ?? null);
      toast(msg);
      return true;
    } catch (err) {
      toast((err as Error).message);
      return false;
    }
  };
  const advance = (e: Expense) => {
    const n = NEXT[e.status];
    if (!n) return;
    if (n === 'RECEIVED') return setReceiving(e);
    if (n === 'PAID') return setPaying(e);
    patch(e.id, { status: n }, `${EXPENSE_STATUS[n]}(으)로 바꿨어요.`);
  };
  const remove = async (e: Expense) => {
    if (!confirm(`${e.item} 지출을 지울까요? 첨부도 함께 지워져요.`)) return;
    try {
      await api(`expenses/${e.id}`, { method: 'DELETE' });
      setRows((rs) => rs?.filter((r) => r.id !== e.id) ?? null);
      toast('지웠어요.');
    } catch (err) {
      toast((err as Error).message);
    }
  };

  if (!rows) return <Empty>불러오는 중…</Empty>;

  const sum = (list: Expense[]) => list.reduce((a, r) => a + (r.amount ?? 0), 0);
  const counts = Object.fromEntries(EXPENSE_STATUS_KEYS.map((k) => [k, rows.filter((r) => r.status === k).length])) as Record<ExpenseStatusKey, number>;
  /** 공종별 지출 (발주 완료 이후, 원가 열람 권한) */
  const byTrade = canSeeCost
    ? TRADES.map((t) => ({ t, v: sum(rows.filter((r) => r.trade === t && r.status !== 'REQUESTED')) })).filter((x) => x.v > 0)
    : [];
  /** 입고 · 결제를 바꾸면 위 발주 목록도 다시 읽는다 */
  const ordersKey = planned + rows.reduce((a, r) => a + EXPENSE_STATUS_KEYS.indexOf(r.status) * 7 + (r.receipt ? 1 : 0) + (r.amount ?? 0), rows.length * 1000);
  const maxTrade = Math.max(1, ...byTrade.map((x) => x.v));
  const waiting = rows.filter((r) => r.status === 'ORDERED');
  const soonDay = new Date(Date.now() + 2 * 86_400_000 - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const soon = waiting.filter((r) => r.needBy && r.needBy.slice(0, 10) <= soonDay).length;
  const issueCount = rows.filter((r) => r.receiptIssue).length;
  /** 지출이 바뀌면 예산 막대를 다시 불러온다 */
  const budgetKey = rows.reduce((a, r) => a + (r.amount ?? 0) + r.trade.length, rows.length);

  const body = (
    <div className="col" style={{ gap: 12 }}>
      {!projectId && <OrderPreview rows={shown} />}
      <div className="grid g4">
        <Kpi label="발주 요청" value={`${counts.REQUESTED}건`} sub="처리 기다림" />
        <Kpi label="발주 완료 · 입고" value={`${counts.ORDERED + counts.RECEIVED}건`} sub="결제 전" />
        {canSeeCost ? (
          <>
            <Kpi label="지출 (발주 완료 이후)" value={`${full(sum(rows.filter((r) => r.status !== 'REQUESTED')))}원`} sub="VAT 포함" />
            <Kpi label="결제 완료" value={`${full(sum(rows.filter((r) => r.status === 'PAID')))}원`} sub={`${counts.PAID}건`} />
          </>
        ) : (
          <>
            <Kpi label="결제 완료" value={`${counts.PAID}건`} />
            <Kpi label="금액" value="–" sub="원가 열람 권한이 있어야 보여요" />
          </>
        )}
      </div>

      {canSeeCost && projectId && <BudgetCard projectId={projectId} version={budgetKey} />}
      {canSeeCost && !projectId && <BudgetOverview />}

      {(waiting.length > 0 || issueCount > 0) && (
        <div className="row wrap" style={{ gap: 8 }}>
          {issueCount > 0 && (
            <button className={`btn sm ${special === 'issue' ? 'on' : ''}`} onClick={() => setSpecial((x) => (x === 'issue' ? '' : 'issue'))}>
              <span className={special === 'issue' ? 'b' : 'red b'}>입고 문제 {issueCount}</span>&nbsp;처리 기다림
            </button>
          )}
          {waiting.length > 0 && (
            <button className={`btn sm ${special === 'wait' ? 'on' : ''}`} onClick={() => setSpecial((x) => (x === 'wait' ? '' : 'wait'))}>
              입고 기다림 {waiting.length}
              {soon > 0 && <span className={special === 'wait' ? '' : 'red'}>&nbsp;· 2일 안 {soon}</span>}
            </button>
          )}
        </div>
      )}

      <div className="row wrap" style={{ gap: 8 }}>
        <div className="seg">
          {[{ k: '' as const, l: '전체' }, ...EXPENSE_STATUS_KEYS.map((k) => ({ k, l: `${EXPENSE_STATUS[k]} ${counts[k]}` }))].map((f) => (
            <button key={f.l} className={status === f.k ? 'on' : ''} onClick={() => setStatus(f.k)}>
              {f.l}
            </button>
          ))}
        </div>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="품목 · 규격 · 업체 · 현장" style={{ maxWidth: 200 }} />
        <span className="grow" />
        {canWrite && (
          <button className={`btn sm ${projectId ? '' : 'acc'}`} onClick={() => setAdding((x) => !x)}>
            {adding ? '닫기' : projectId ? '+ 영수증 · 금액으로 적기' : '+ 발주 요청'}
          </button>
        )}
      </div>

      {adding && canWrite && (
        <ExpenseForm
          projectId={projectId}
          projects={projects}
          vendors={vendors}
          canSeeCost={canSeeCost}
          onCancel={() => setAdding(false)}
          onSaved={(e) => {
            setRows((rs) => [e, ...(rs ?? [])]);
            setAdding(false);
          }}
        />
      )}

      <div className="card lk-dl-tbl" style={{ overflowX: 'auto' }}>
        {shown.length === 0 ? (
          <Empty>{rows.length ? '조건에 맞는 지출이 없어요.' : '아직 발주 · 지출이 없어요. 자재 · 인력 발주를 요청하면 여기서 결제까지 따라가요.'}</Empty>
        ) : (
          <table className="lk-tight" style={{ minWidth: 820 }}>
            <thead>
              <tr>
                <th>날짜</th>
                {!projectId && <th style={{ minWidth: 104 }}>현장</th>}
                <th>공종</th>
                <th>품목</th>
                <th>업체</th>
                <th style={{ textAlign: 'right' }}>금액</th>
                <th>상태</th>
                <th>첨부</th>
                {canWrite && <th />}
              </tr>
            </thead>
            <tbody>
              {shown.map((e) =>
                editing === e.id ? (
                  <tr key={e.id}>
                    <td colSpan={projectId ? 8 : 9}>
                      <ExpenseForm
                        projectId={e.projectId}
                        projects={[]}
                        vendors={vendors}
                        canSeeCost={canSeeCost}
                        edit={e}
                        onCancel={() => setEditing(null)}
                        onSaved={(x) => {
                          setRows((rs) => rs?.map((r) => (r.id === x.id ? x : r)) ?? null);
                          setEditing(null);
                        }}
                      />
                    </td>
                  </tr>
                ) : (
                  <tr key={e.id}>
                    <td>
                      {md(e.date)}
                      {e.needBy && e.status === 'REQUESTED' && <div className="xs mut">필요 {md(e.needBy)}</div>}
                    </td>
                    {!projectId && (
                      <td>
                        <Link href={`/proj/${e.projectId}`}>{e.project.name}</Link>
                      </td>
                    )}
                    <td style={{ whiteSpace: 'nowrap' }}>{e.trade}</td>
                    <td style={{ whiteSpace: 'normal' }}>
                      <span className="b">{e.item}</span>
                      {e.lines && e.lines.length > 0 && (
                        <div className="xs">
                          <span className="mut">
                            {e.lines.length}줄 · {e.lines.slice(0, 3).map((l) => l.name).join(', ')}
                            {e.lines.length > 3 ? ' …' : ''}
                          </span>{' '}
                          <a href={`/print/order/${e.id}`} target="_blank" rel="noreferrer" className="acc">
                            발주서
                          </a>
                        </div>
                      )}
                      {e.memo && <div className="xs mut">{e.memo}</div>}
                      {e.requestedByName && <div className="xs mut">요청 {e.requestedByName}</div>}
                    </td>
                    <td>{e.vendor?.name ?? <span className="mut">–</span>}</td>
                    <td style={{ textAlign: 'right' }} className="b">
                      {e.amount == null ? <span className="mut">–</span> : full(e.amount)}
                    </td>
                    <td>
                      <span className={`tag ${EXPENSE_TONE[e.status]}`}>{EXPENSE_STATUS[e.status]}</span>
                      {e.receiptIssue ? (
                        <div className="xs red" style={{ whiteSpace: 'normal', maxWidth: 220 }}>
                          입고 문제 · {receiptSummary(e)}
                        </div>
                      ) : e.receipt ? (
                        <div className="xs mut">
                          입고 확인 {md(e.receipt.at)} {e.receipt.byName}
                          {e.receipt.resolved ? ' · 문제 처리됨' : ''}
                        </div>
                      ) : null}
                      {e.paidAt && (
                        <div className="xs mut">
                          {md(e.paidAt)} {e.method ?? ''}
                        </div>
                      )}
                    </td>
                    <td>
                      <Files e={e} canWrite={canWrite} onChanged={(x) => setRows((rs) => rs?.map((r) => (r.id === x.id ? x : r)) ?? null)} />
                    </td>
                    {canWrite && (
                      <td style={{ whiteSpace: 'nowrap', textAlign: 'right' }}>
                        {e.receiptIssue && (
                          <button className="btn sm acc" onClick={() => setResolving(e)}>
                            문제 처리
                          </button>
                        )}
                        {e.status === 'ORDERED' ? (
                          <button className="btn sm" onClick={() => setReceiving(e)}>
                            입고 확인
                          </button>
                        ) : (
                          NEXT[e.status] &&
                          (NEXT[e.status] !== 'PAID' || canSeeCost) && (
                            <button className="btn sm" onClick={() => advance(e)}>
                              → {EXPENSE_STATUS[NEXT[e.status]!]}
                            </button>
                          )
                        )}
                        {e.status === 'RECEIVED' && !e.receiptIssue && (
                          <button className="btn sm ghost" onClick={() => setReceiving(e)}>
                            {e.receipt ? '입고 다시' : '입고 기록'}
                          </button>
                        )}
                        {(e.status !== 'PAID' || canSeeCost) && (
                          <button className="btn sm ghost" onClick={() => setEditing(e.id)}>
                            고치기
                          </button>
                        )}
                        {(canSeeCost || (e.status !== 'PAID' && e.requestedBy === me?.user.id)) && (
                          <button className="btn sm ghost dan" onClick={() => remove(e)}>
                            지우기
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                ),
              )}
            </tbody>
          </table>
        )}
      </div>

      {receiving && (
        <ReceiveDialog
          e={receiving}
          onClose={() => setReceiving(null)}
          onDone={() => {
            setReceiving(null);
            reload();
          }}
        />
      )}
      {resolving && (
        <ResolveDialog
          e={resolving}
          onClose={() => setResolving(null)}
          onDone={() => {
            setResolving(null);
            reload();
          }}
        />
      )}

      {paying && (
        <PayDialog
          e={paying}
          onClose={() => setPaying(null)}
          onPay={async (b) => (await patch(paying.id, { status: 'PAID', ...b }, '결제 완료로 바꿨어요.')) && setPaying(null)}
        />
      )}

      {/* 자세히: 할 일 목록 다음에 둔다 */}
      {!projectId && byTrade.length > 0 && (
        <div className="card col" style={{ gap: 6 }}>
          <span className="b sm">공종별 지출</span>
          {byTrade.map((x) => (
            <div key={x.t} className="row sm" style={{ gap: 8 }}>
              <span style={{ width: 80 }} className="mut">
                {x.t}
              </span>
              <div className="grow" style={{ height: 10, borderRadius: 5, background: 'var(--line)' }}>
                <div style={{ width: `${(x.v / maxTrade) * 100}%`, height: 10, borderRadius: 5, background: 'var(--acc2)' }} />
              </div>
              <span style={{ width: 70, textAlign: 'right' }}>{won(x.v)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
  if (!projectId) return body;
  return (
    <div className="col" style={{ gap: 24 }}>
      <OrderBoard projectId={projectId} version={ordersKey} onChanged={reload} onPlan={canWrite ? () => setPlanning(true) : undefined} />
      <Fold title="입고 · 결제 내역" side={<span className="sm mut">{rows.length}건</span>}>
        {body}
      </Fold>
      {planning && projectId && (
        <OrderPlan
          projectId={projectId}
          canSeeCost={canSeeCost}
          onClose={() => setPlanning(false)}
          onMade={() => {
            setPlanning(false);
            reload();
            setPlanned((x) => x + 1);
          }}
        />
      )}
    </div>
  );
}

function ExpenseForm({
  projectId,
  projects,
  vendors,
  canSeeCost,
  edit,
  onSaved,
  onCancel,
}: {
  projectId?: string;
  projects: Project[];
  vendors: { id: string; name: string; trade: string }[];
  canSeeCost: boolean;
  edit?: Expense;
  onSaved: (e: Expense) => void;
  onCancel: () => void;
}) {
  const [f, setF] = useState({
    projectId: projectId ?? '',
    date: edit ? dateInput(edit.date) : today(),
    trade: edit?.trade ?? (TRADES[0] as string),
    vendorId: edit?.vendorId ?? '',
    item: edit?.item ?? '',
    amount: edit?.amount != null ? full(edit.amount) : '',
    needBy: dateInput(edit?.needBy),
    memo: edit?.memo ?? '',
  });
  const [files, setFiles] = useState<{ file: File; kind: string }[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const tradeVendors = vendors.filter((v) => v.trade === f.trade);
  const otherVendors = vendors.filter((v) => v.trade !== f.trade);
  const amountHidden = !!edit && edit.amount == null;

  const save = async () => {
    if (!f.projectId) return toast('현장을 골라 주세요.');
    if (!f.item.trim()) return toast('품목을 적어 주세요.');
    const amount = num(f.amount);
    if (!amountHidden && amount == null) return toast('금액을 넣어 주세요. 모르면 0 으로 두고 나중에 고쳐요.');
    try {
      setBusy('저장 중…');
      const up: { fileId: string; kind: string }[] = [];
      for (const x of files) {
        setBusy(`첨부 올리는 중 ${up.length + 1}/${files.length}`);
        up.push({ fileId: await uploadDoc(x.file), kind: x.kind });
      }
      let e: Expense;
      if (edit) {
        e = await api<Expense>(`expenses/${edit.id}`, {
          method: 'PATCH',
          body: {
            date: f.date,
            trade: f.trade,
            vendorId: f.vendorId || null,
            item: f.item,
            ...(amountHidden ? {} : { amount: amount ?? 0 }),
            needBy: f.needBy || null,
            memo: f.memo || null,
          },
        });
        if (up.length) e = await api<Expense>(`expenses/${edit.id}/files`, { body: { files: up } });
      } else {
        e = await api<Expense>('expenses', {
          body: {
            projectId: f.projectId,
            date: f.date,
            trade: f.trade,
            vendorId: f.vendorId || undefined,
            item: f.item,
            amount: amount ?? 0,
            needBy: f.needBy || undefined,
            memo: f.memo || undefined,
            files: up,
          },
        });
      }
      toast(edit ? '고쳤어요.' : '발주를 요청했어요.');
      onSaved(e);
    } catch (err) {
      toast((err as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="note col" style={{ gap: 8 }}>
      <div className="fg fg2">
        {!projectId && (
          <div style={{ gridColumn: '1 / -1' }}>
            <label>현장</label>
            <select value={f.projectId} onChange={(e) => setF({ ...f, projectId: e.target.value })}>
              <option value="">현장 고르기</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
        )}
        <div>
          <label>공종</label>
          <select value={f.trade} onChange={(e) => setF({ ...f, trade: e.target.value })}>
            <TradeOptions />
          </select>
        </div>
        <div>
          <label>업체</label>
          <select value={f.vendorId} onChange={(e) => setF({ ...f, vendorId: e.target.value })}>
            <option value="">–</option>
            {tradeVendors.length > 0 && (
              <optgroup label={f.trade}>
                {tradeVendors.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </optgroup>
            )}
            {otherVendors.length > 0 && (
              <optgroup label="다른 공종">
                {otherVendors.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} ({v.trade})
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </div>
        <div style={{ gridColumn: '1 / -1' }}>
          <label>품목 · 내용</label>
          <input value={f.item} onChange={(e) => setF({ ...f, item: e.target.value })} placeholder="예: 강마루 20평 · 동화 진 / 목공 인건비 3일" />
        </div>
        <div>
          <label>금액 (원, VAT 포함)</label>
          {amountHidden ? (
            <input value="원가 열람 권한이 있어야 보여요" disabled />
          ) : (
            <input value={f.amount} inputMode="numeric" onChange={(e) => setF({ ...f, amount: full(num(e.target.value)) })} placeholder="0" />
          )}
        </div>
        <div>
          <label>{edit ? '날짜' : '요청일'}</label>
          <DateInput value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
        </div>
        <div>
          <label>필요한 날 (현장 투입)</label>
          <DateInput value={f.needBy} onChange={(e) => setF({ ...f, needBy: e.target.value })} />
        </div>
        <div>
          <label>메모</label>
          <input value={f.memo} onChange={(e) => setF({ ...f, memo: e.target.value })} />
        </div>
      </div>
      <div className="row wrap" style={{ gap: 8 }}>
        <input
          ref={input}
          type="file"
          accept="image/*,application/pdf"
          multiple
          hidden
          onChange={(e) => {
            const fs = [...(e.target.files ?? [])];
            setFiles((x) => [...x, ...fs.map((file) => ({ file, kind: file.type === 'application/pdf' ? '세금계산서' : '영수증' }))]);
            e.target.value = '';
          }}
        />
        <button className="btn sm" onClick={() => input.current?.click()} disabled={!!busy}>
          영수증 · 세금계산서 첨부
        </button>
        {files.map((x, i) => (
          <span key={i} className="tag row" style={{ gap: 4 }}>
            <select
              value={x.kind}
              onChange={(e) => setFiles((fs) => fs.map((y, j) => (j === i ? { ...y, kind: e.target.value } : y)))}
              style={{ width: 'auto', padding: '0 4px', fontSize: 12 }}
            >
              {EXPENSE_FILE_KINDS.map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
            {x.file.name.slice(0, 18)}
            <button className="btn sm ghost" style={{ padding: '0 4px' }} onClick={() => setFiles((fs) => fs.filter((_, j) => j !== i))}>
              ×
            </button>
          </span>
        ))}
        <span className="grow" />
        {busy && <span className="sm mut">{busy}</span>}
        <button className="btn sm ghost" onClick={onCancel}>
          취소
        </button>
        <button className="btn sm acc" onClick={save} disabled={!!busy}>
          {edit ? '고치기' : '발주 요청'}
        </button>
      </div>
      {!canSeeCost && !edit && <div className="xs mut">결제 완료 표시는 원가 열람 권한이 있는 사람이 해요.</div>}
    </div>
  );
}

function Files({ e, canWrite, onChanged }: { e: Expense; canWrite: boolean; onChanged: (e: Expense) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const add = async (list: FileList | null) => {
    if (!list?.length) return;
    try {
      setBusy(true);
      const up: { fileId: string; kind: string }[] = [];
      for (const f of [...list]) up.push({ fileId: await uploadDoc(f), kind: f.type === 'application/pdf' ? '세금계산서' : '영수증' });
      onChanged(await api<Expense>(`expenses/${e.id}/files`, { body: { files: up } }));
      toast('첨부했어요.');
    } catch (err) {
      toast((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const del = async (fid: string) => {
    if (!confirm('이 첨부를 지울까요?')) return;
    try {
      onChanged(await api<Expense>(`expenses/${e.id}/files/${fid}`, { method: 'DELETE' }));
    } catch (err) {
      toast((err as Error).message);
    }
  };
  return (
    <div className="col" style={{ gap: 2 }}>
      {e.files.map((f) => (
        <span key={f.id} className="xs row" style={{ gap: 4 }}>
          {f.url ? (
            <a href={f.url} target="_blank" rel="noreferrer" className="acc">
              {f.kind}
            </a>
          ) : (
            <span className="mut">{f.kind}</span>
          )}
          {canWrite && (
            <button className="btn sm ghost" style={{ padding: '0 4px' }} onClick={() => del(f.id)} title="첨부 지우기">
              ×
            </button>
          )}
        </span>
      ))}
      {canWrite && (
        <>
          <input ref={input} type="file" accept="image/*,application/pdf" multiple hidden onChange={(ev) => (add(ev.target.files), (ev.target.value = ''))} />
          <button className="btn sm ghost xs" style={{ padding: '0 4px', alignSelf: 'flex-start' }} disabled={busy} onClick={() => input.current?.click()}>
            {busy ? '올리는 중…' : '+ 첨부'}
          </button>
        </>
      )}
    </div>
  );
}

function PayDialog({ e, onClose, onPay }: { e: Expense; onClose: () => void; onPay: (b: Record<string, unknown>) => void }) {
  const [f, setF] = useState({ paidAt: today(), method: '계좌이체' as string });
  return (
    <div className="modal show" onMouseDown={(ev) => ev.target === ev.currentTarget && onClose()}>
      <div className="box col" style={{ gap: 10 }}>
        <h2 style={{ margin: 0 }}>결제 완료</h2>
        <div className="sm">
          {e.project.name} · {e.item} · {e.vendor?.name ?? '업체 없음'} · <b>{full(e.amount)}원</b>
        </div>
        <div className="fg fg2">
          <div>
            <label>결제일</label>
            <DateInput value={f.paidAt} onChange={(ev) => setF({ ...f, paidAt: ev.target.value })} />
          </div>
          <div>
            <label>방법</label>
            <select value={f.method} onChange={(ev) => setF({ ...f, method: ev.target.value })}>
              {PAYMENT_METHODS.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          </div>
        </div>
        <div className="row">
          <span className="grow" />
          <button className="btn ghost" onClick={onClose}>
            취소
          </button>
          <button className="btn acc" onClick={() => onPay({ paidAt: f.paidAt, method: f.method })}>
            결제 완료로
          </button>
        </div>
      </div>
    </div>
  );
}
