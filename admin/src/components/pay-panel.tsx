'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { MILESTONE_STATE, PAYMENT_METHODS, SALES_EVIDENCE, SALES_EVIDENCE_KEYS, salesEvidenceOf, type SalesEvidence } from '@the-besir/shared';
import { Empty, Icon, toast } from '@the-besir/ui';
import { api, useCan, useMe } from '@the-besir/web/client';
import { DateInput } from '@/components/date-field';
import { MILESTONE_TONE, dayDiff, full, md, num, today, type Billing, type PaymentRow } from './interior';
import { Confirm } from './projx-kit';
import { PayCopy, useMoney } from './projx-money';
import { SidePanel } from './side-panel';

const NONE = '';

interface PayForm {
  amount: string;
  paidAt: string;
  method: string;
  evidence: string;
  memo: string;
}

/** 입금일 · 방법 · 증빙 · 메모. 새로 적을 때와 고칠 때 같이 쓴다 */
function PayFields<T extends PayForm>({ f, set }: { f: T; set: (f: T) => void }) {
  return (
    <>
      <div>
        <label>입금일</label>
        <DateInput value={f.paidAt} onChange={(e) => set({ ...f, paidAt: e.target.value })} />
      </div>
      <div>
        <label htmlFor="pay-method">방법</label>
        <select id="pay-method" value={f.method} onChange={(e) => set({ ...f, method: e.target.value })}>
          {PAYMENT_METHODS.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor="pay-ev">증빙</label>
        <select id="pay-ev" value={f.evidence} onChange={(e) => set({ ...f, evidence: e.target.value })}>
          <option value={NONE}>{f.method === '카드' ? '카드 결제' : '발행 필요'}</option>
          {SALES_EVIDENCE_KEYS.map((k) => (
            <option key={k} value={k}>
              {SALES_EVIDENCE[k]}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor="pay-memo">메모</label>
        <input id="pay-memo" value={f.memo} maxLength={200} placeholder="입금자명 등" onChange={(e) => set({ ...f, memo: e.target.value })} />
      </div>
    </>
  );
}

/** 수금 화면 옆에서 받을 돈 한 회차를 보고 입금을 적는다. 회차 고치기 · 추가비는 현장의 수금 탭에서 한다 */
export function PayPanel({
  projectId,
  milestoneId,
  payId,
  name,
  customer,
  nav,
  next,
  onPick,
  onClose,
  onChanged,
}: {
  projectId: string;
  /** 없으면 아직 못 받은 첫 회차 */
  milestoneId: string | null;
  /** 받은 돈 목록에서 연 입금 */
  payId?: string;
  name: string;
  customer: string | null;
  nav?: { group: string; at: number; total: number; onGo: (step: 1 | -1) => void };
  /** 입금을 적은 뒤 이어서 볼 다음 받을 돈 */
  next?: { label: string; onGo: () => void };
  onPick: (milestoneId: string) => void;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { me } = useMe();
  const can = useCan();
  const canWrite = me?.access.proj === 'WRITE' && can('con.billing.edit');
  const [data, setData] = useState<Billing | null>(null);
  const [saved, setSaved] = useState<{ row: PaymentRow; label: string } | null>(null);
  const [del, setDel] = useState<PaymentRow | null>(null);
  /** 고치고 있는 입금 */
  const [ed, setEd] = useState<(PayForm & { id: string; milestoneId: string }) | null>(null);
  const [copy, setCopy] = useState(false);
  const [busy, setBusy] = useState(false);
  const b = data?.projectId === projectId ? data : null;
  const [money] = useMoney(projectId, b);
  /** 현장에서 열면 첫 미수 회차를 잡아 둔다. 입금을 적어 완납이 돼도 다음 회차로 넘어가지 않게 */
  const [pin, setPin] = useState<string | null>(null);
  const cur = b?.milestones.find((m) => m.id === (milestoneId ?? pin)) ?? b?.milestones.find((m) => m.state !== 'PAID') ?? b?.milestones[b.milestones.length - 1];
  const left = cur ? Math.max(0, cur.amount - cur.paid) : 0;

  const blank = { amount: '', paidAt: today(), method: '계좌이체', evidence: NONE, memo: '' };
  const [f, setF] = useState(blank);
  useEffect(() => {
    let off = false;
    api<Billing>(`projects/${projectId}/billing`)
      .then((x) => !off && setData(x))
      .catch((e: Error) => {
        if (off) return;
        toast(e.message);
        onClose();
      });
    return () => {
      off = true;
    };
  }, [projectId, onClose]);
  // 다른 회차를 열거나 남은 금액이 바뀌면 그 금액으로 채운다
  useEffect(() => setF({ ...blank, amount: left ? full(left) : '' }), [cur?.id, left]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    setSaved(null);
    setPin(null);
    setEd(null);
  }, [projectId, milestoneId, payId]);
  useEffect(() => {
    if (!milestoneId && !pin && cur) setPin(cur.id);
  }, [milestoneId, pin, cur]);

  const amount = num(f.amount) ?? 0;
  const submit = async () => {
    if (!b || !cur || busy) return;
    if (!amount) return toast('입금 금액을 넣어 주세요.');
    if (!f.paidAt) return toast('입금일을 골라 주세요.');
    setBusy(true);
    try {
      const had = new Set(b.payments.map((x) => x.id));
      const r = await api<Billing>(`projects/${projectId}/payments`, {
        body: { milestoneId: cur.id, amount, paidAt: f.paidAt, method: f.method, memo: f.memo || undefined, evidence: f.evidence || undefined },
      });
      setData(r);
      const row = r.payments.find((x) => !had.has(x.id));
      setSaved(row ? { row, label: cur.label } : null);
      if (!row) toast('입금을 기록했어요.');
      onChanged();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const remove = useCallback(
    async (pid: string) => {
      setData(await api<Billing>(`projects/${projectId}/payments/${pid}`, { method: 'DELETE' }));
      setSaved(null);
      setEd(null);
      toast('입금 기록을 지웠어요.');
      onChanged();
    },
    [projectId, onChanged],
  );

  const edit = (x: PaymentRow) =>
    setEd({ id: x.id, milestoneId: x.milestoneId ?? NONE, amount: full(x.amount), paidAt: x.paidAt.slice(0, 10), method: x.method, evidence: x.evidence ?? NONE, memo: x.memo ?? '' });
  const update = async () => {
    if (!ed || busy) return;
    const n = num(ed.amount);
    if (!n) return toast('입금 금액을 넣어 주세요.');
    if (!ed.paidAt) return toast('입금일을 골라 주세요.');
    setBusy(true);
    try {
      setData(
        await api<Billing>(`projects/${projectId}/payments/${ed.id}`, {
          method: 'PATCH',
          body: { milestoneId: ed.milestoneId || null, amount: n, paidAt: ed.paidAt, method: ed.method, memo: ed.memo || null, evidence: ed.evidence || null },
        }),
      );
      setEd(null);
      setSaved(null);
      toast('입금 기록을 고쳤어요.');
      onChanged();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const mine = b && cur ? b.payments.filter((x) => (payId && !milestoneId ? x.id === payId : x.milestoneId === cur.id)) : [];
  const rest = b ? b.payments.filter((x) => !mine.includes(x)) : [];
  const record = (x: PaymentRow) => {
    const ev = salesEvidenceOf(x.evidence, x.method);
    return (
      <div key={x.id} className="log row">
        <div className="grow">
          <p>
            <b>{full(x.amount)}원</b> {b?.milestones.find((m) => m.id === x.milestoneId)?.label ?? '회차 없음'}
          </p>
          <span className="sm mut">{[md(x.paidAt), x.method, ev ? SALES_EVIDENCE[ev as SalesEvidence] : '증빙 발행 필요', x.memo].filter(Boolean).join(' · ')}</span>
        </div>
        {canWrite && (
          <>
            <button className="btn sm" data-leave onClick={() => edit(x)}>
              고치기
            </button>
            <button className="btn sm ghost" onClick={() => setDel(x)}>
              지우기
            </button>
          </>
        )}
      </div>
    );
  };

  const late = cur?.state === 'OVERDUE' && cur.dueDate ? dayDiff(cur.dueDate, today()) : 0;
  const form = canWrite && !!cur && left > 0 && !saved && !ed && !(payId && !milestoneId);

  return (
    <>
      <SidePanel
        label="받을 돈"
        nav={nav}
        onClose={onClose}
        actions={
          <Link className="btn sm ghost" href={`/proj/${projectId}?tab=pay`}>
            <Icon name="ext" size={16} />
            현장 수금
          </Link>
        }
        footer={
          ed ? (
            <div className="two">
              <button className="btn" onClick={() => setEd(null)}>
                취소
              </button>
              <button className="btn acc" disabled={busy} onClick={() => void update()}>
                고친 내용 저장
              </button>
            </div>
          ) : form ? (
            <button className="btn acc" disabled={busy} onClick={() => void submit()}>
              입금 확인
            </button>
          ) : saved && next ? (
            <button className="btn acc" data-leave onClick={next.onGo}>
              다음 받을 돈: {next.label}
            </button>
          ) : null
        }
      >
        {!b ? (
          <Empty>불러오는 중…</Empty>
        ) : !cur ? (
          <>
            <h2>{name}</h2>
            <Empty>아직 수금 일정이 없어요. 현장 수금에서 만들 수 있어요.</Empty>
          </>
        ) : (
          <>
            <div>
              <div className="nm">
                <h2>
                  {cur.label} {full(left || cur.amount)}원
                </h2>
                <span className={`tag ${MILESTONE_TONE[cur.state]}`}>{late > 0 ? `연체 ${late}일` : MILESTONE_STATE[cur.state]}</span>
              </div>
              <p className="sub">{[name, customer && !name.includes(customer) ? customer : '', `예정 ${cur.dueDate ? md(cur.dueDate) : '미정'}`].filter(Boolean).join(' · ')}</p>
              {cur.paid > 0 && left > 0 && (
                <p className="sub">
                  {full(cur.amount)}원 중 {full(cur.paid)}원을 받았어요.
                </p>
              )}
            </div>

            {saved && !ed && (
              <div className="now ok" role="status">
                <b>
                  <Icon name="check" size={16} />
                  {saved.label} {full(saved.row.amount)}원을 기록했어요
                </b>
                <p>{left > 0 ? `이 회차에 ${full(left)}원이 남아 있어요.` : '이 회차는 모두 받았어요.'} 받은 돈 목록에서 언제든 고칠 수 있어요.</p>
                <div className="row">
                  <button
                    className="btn sm"
                    onClick={() => {
                      remove(saved.row.id).catch((e: Error) => toast(e.message));
                    }}
                  >
                    되돌리기
                  </button>
                  {left > 0 && (
                    <button className="btn sm" onClick={() => setSaved(null)}>
                      나머지도 적기
                    </button>
                  )}
                </div>
              </div>
            )}

            {ed && (
              <section>
                <div className="st">
                  <h3>입금 고치기</h3>
                </div>
                <div className="fg fg2">
                  <div>
                    <label htmlFor="pay-amount">받은 금액 (원)</label>
                    <input id="pay-amount" value={ed.amount} inputMode="numeric" onChange={(e) => setEd({ ...ed, amount: full(num(e.target.value)) })} />
                  </div>
                  <div>
                    <label htmlFor="pay-round">회차</label>
                    <select id="pay-round" value={ed.milestoneId} onChange={(e) => setEd({ ...ed, milestoneId: e.target.value })}>
                      {b.milestones.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label}
                        </option>
                      ))}
                      <option value={NONE}>회차 없음</option>
                    </select>
                  </div>
                  <PayFields f={ed} set={setEd} />
                </div>
              </section>
            )}

            {mine.length > 0 && !ed && (!form || payId) && (
              <section>
                <div className="st">
                  <h3>받은 입금</h3>
                </div>
                {mine.map(record)}
              </section>
            )}

            {form && (
              <section>
                <div className="st">
                  <h3>{payId ? '남은 금액 입금 확인' : '입금 확인'}</h3>
                </div>
                <div className="fg fg2">
                  <div style={{ gridColumn: '1 / -1' }}>
                    <label htmlFor="pay-amount">받은 금액 (원)</label>
                    <input id="pay-amount" value={f.amount} inputMode="numeric" onChange={(e) => setF({ ...f, amount: full(num(e.target.value)) })} />
                    {amount > 0 && amount !== left && (
                      <p className={`sm ${amount > left ? 'red' : 'mut'}`} style={{ marginTop: 4 }}>
                        {amount > left ? `남은 금액보다 ${full(amount - left)}원 많아요.` : `나머지 ${full(left - amount)}원은 이 회차에 남아요.`}
                      </p>
                    )}
                  </div>
                  <PayFields f={f} set={setF} />
                </div>
              </section>
            )}

            <section>
              <div className="st">
                <h3>이 현장 받을 돈</h3>
                {money && (
                  <button className="btn sm ghost" onClick={() => setCopy(true)}>
                    <Icon name="copy" size={16} />
                    결제 문구
                  </button>
                )}
              </div>
              <div className="rounds">
                {b.milestones.map((m) => (
                  <button key={m.id} data-leave className={m.id === cur.id ? 'cur' : ''} aria-current={m.id === cur.id || undefined} onClick={() => onPick(m.id)}>
                    <b>{m.label}</b>
                    <span className="sm mut grow">{m.dueDate ? md(m.dueDate) : '미정'}</span>
                    <span className="n">{full(m.amount)}</span>
                    <span className={`tag ${MILESTONE_TONE[m.state]}`}>{MILESTONE_STATE[m.state]}</span>
                  </button>
                ))}
              </div>
              <div className="sum">
                <span className="mut">계약 {full(b.totals.contract)}원</span>
                <span>
                  남은 돈 <b>{full(b.totals.outstanding)}원</b>
                </span>
              </div>
            </section>

            {form && !payId && mine.length > 0 && (
              <section>
                <div className="st">
                  <h3>이 회차에 받은 입금</h3>
                </div>
                {mine.map(record)}
              </section>
            )}

            {rest.length > 0 && (
              <section>
                <div className="st">
                  <h3>{mine.length > 0 ? '다른 회차 입금' : '입금 기록'}</h3>
                </div>
                {rest.map(record)}
              </section>
            )}
          </>
        )}
      </SidePanel>
      {del && (
        <Confirm
          title="입금 기록을 지울까요?"
          body={`${md(del.paidAt)}에 받은 ${full(del.amount)}원이에요. 지우면 그만큼 다시 받을 돈이 돼요.`}
          yes="지우기"
          danger
          onClose={() => setDel(null)}
          onYes={() => remove(del.id)}
        />
      )}
      {copy && b && money && <PayCopy name={name} b={b} m={money} onClose={() => setCopy(false)} />}
    </>
  );
}
