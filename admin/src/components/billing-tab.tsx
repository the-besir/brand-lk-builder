'use client';

import { useCallback, useEffect, useState } from 'react';
import { DUE_RULE, PAYMENT_METHODS, SALES_EVIDENCE, SALES_EVIDENCE_KEYS, salesEvidenceOf, type DueRuleKey, type SalesEvidence } from '@the-besir/shared';
import { Empty, Kpi, toast } from '@the-besir/ui';
import { api, useMe } from '@the-besir/web/client';
import { dateInput, full, md, num, today, type Billing, type Milestone } from './interior';
import { ChangeOrders } from './change-orders';
import { ProjectClose } from './close-panel';
import { DateInput } from '@/components/date-field';
import { AmountCard, DealMemos, MoneyHistory, PayCopy, QuickExtra, RoundCards, useMoney } from './projx-money';
import { Confirm } from './projx-kit';

const RULES = Object.keys(DUE_RULE) as DueRuleKey[];

/**
 * 현장 상세 '수금' 탭: 회차(계약금 · 착공금 · 중도금 · 잔금 · 추가 공사)와 입금 기록.
 * 금액은 모두 VAT 포함. 예정일 규칙이 있는 회차는 현장 날짜를 바꾸면 따라 움직인다.
 */
export function BillingTab({ projectId, projectName = '', canWrite, onChanged }: { projectId: string; projectName?: string; canWrite: boolean; onChanged: () => void }) {
  const [b, setB] = useState<Billing | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const { me } = useMe();
  const [m, runMoney] = useMoney(projectId, b);
  const [ask, setAsk] = useState<null | 'copy' | 'extra' | { del: Milestone }>(null);
  /** '나눠 받기'로 고른 회차 */
  const [split, setSplit] = useState<string | null>(null);
  const [changes, setChanges] = useState(0);
  // 마감 정산은 수금 · 손익 메뉴 + 원가 권한
  const fin = me?.user.canSeeCost ? (me.access.fin ?? 'NONE') : 'NONE';

  const reload = useCallback(() => {
    api<Billing>(`projects/${projectId}/billing`)
      .then(setB)
      .catch((e: Error) => toast(e.message));
  }, [projectId]);
  useEffect(reload, [reload]);

  /** 수금 API 는 바뀐 현황을 그대로 돌려준다 */
  const run = async (path: string, body?: Record<string, unknown>, method = 'POST', msg = '저장했어요.') => {
    try {
      setB(await api<Billing>(`projects/${projectId}/${path}`, { method, body }));
      toast(msg);
      onChanged();
      return true;
    } catch (e) {
      toast((e as Error).message);
      return false;
    }
  };

  if (!b) return <Empty>불러오는 중…</Empty>;
  const t = b.totals;
  const rate = t.contract ? Math.round((t.paid / t.contract) * 100) : 0;

  return (
    <div className="col" style={{ gap: 14 }}>
      <div className="row wrap" style={{ gap: 8 }}>
        {m && (
          <button className="btn" onClick={() => setAsk('copy')}>
            결제 문구 복사
          </button>
        )}
        <a className="btn" href={`/print/receipt/${projectId}`} target="_blank" rel="noreferrer">
          영수증
        </a>
        <span className="grow" />
        {canWrite && (
          <button className="btn" onClick={() => setAsk('extra')}>
            추가비 적기
          </button>
        )}
      </div>
      {m && (
        <AmountCard
          pid={projectId}
          m={m}
          canWrite={canWrite}
          onRun={runMoney}
          onChanged={() => {
            reload();
            onChanged();
          }}
        />
      )}
      <div className={`grid ${m ? 'g3' : 'g4'}`}>
        {!m && <Kpi label="계약 금액" value={`${full(t.contract)}원`} sub="VAT 포함" />}
        <Kpi label="입금" value={`${full(t.paid)}원`} sub={`수금률 ${rate}%`} />
        <Kpi label="미수" value={`${full(t.outstanding)}원`} />
        <Kpi label="연체" value={`${full(t.overdue)}원`} sub={t.overdue ? '예정일이 지난 미입금' : '없음'} />
      </div>

      {fin !== 'NONE' && <ProjectClose key={b.totals.paid} projectId={projectId} canWrite={fin === 'WRITE'} />}

      <ChangeOrders
        key={`c${changes}`}
        projectId={projectId}
        canWrite={canWrite}
        milestones={b.milestones}
        hidden={m?.hiddenChanges}
        onHide={m ? (cid, hidden) => runMoney(`changes/${cid}`, 'PUT', { hidden }, hidden ? '고객 페이지에서 내렸어요.' : '고객 페이지에 보여요.') : undefined}
        onApplied={() => {
          reload();
          onChanged();
        }}
      />

      {b.milestones.length === 0 ? (
        <div className="card col" style={{ gap: 10 }}>
          <Empty>
            수금 일정이 없어요.
            {canWrite ? ' 기본 일정(계약금 10% · 착공금 30% · 중도금 30% · 잔금 30%)으로 만들 수 있어요.' : ''}
          </Empty>
          {canWrite && (
            <div className="row" style={{ justifyContent: 'center' }}>
              <button className="btn acc" onClick={() => run('milestones/default', undefined, 'POST', '수금 일정을 만들었어요.')}>
                기본 수금 일정 만들기
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="card col" style={{ gap: 10 }}>
          <div className="row">
            <span className="b">수금 일정</span>
            <span className="grow" />
            {canWrite && (
              <button className="btn sm" onClick={() => setAdding((x) => !x)}>
                {adding ? '닫기' : '+ 회차 추가'}
              </button>
            )}
          </div>
          {t.gap !== 0 && (
            <div className="note row wrap" style={{ gap: 8 }}>
              <span className="sm">
                회차 합계({full(t.scheduled)}원)가 계약 금액과 <b>{full(Math.abs(t.gap))}원</b> {t.gap > 0 ? '모자라요' : '넘쳐요'}.
              </span>
              <span className="grow" />
              {canWrite && (
                <button className="btn sm" onClick={() => run('milestones/redistribute', undefined, 'POST', '비율대로 다시 나눴어요.')}>
                  비율대로 다시 나누기
                </button>
              )}
            </div>
          )}
          {adding && canWrite && (
            <MilestoneForm
              onSubmit={async (body) => {
                if (await run('milestones', body, 'POST', '회차를 더했어요.')) setAdding(false);
              }}
            />
          )}
          <RoundCards
            b={b}
            m={m}
            canWrite={canWrite}
            editing={editing}
            form={(x) => (
              <MilestoneForm
                m={x}
                onCancel={() => setEditing(null)}
                onSubmit={async (body) => {
                  if (await run(`milestones/${x.id}`, body, 'PATCH', '회차를 고쳤어요.')) setEditing(null);
                }}
              />
            )}
            onRun={runMoney}
            onChanged={() => {
              reload();
              onChanged();
            }}
            onEdit={setEditing}
            onSplit={(id) => {
              setSplit(id);
              document.getElementById('pay-form')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }}
            onDelete={(x) => setAsk({ del: x })}
          />
        </div>
      )}

      {canWrite && (b.milestones.length > 0 || b.contractAmount > 0) && (
        <PaymentForm b={b} pick={split} onSubmit={(body) => run('payments', body, 'POST', '입금을 기록했어요.')} />
      )}

      <div className="card col lk-dl-tbl" style={{ gap: 6 }}>
        <span className="b">입금 기록</span>
        {b.payments.length === 0 ? (
          <Empty>아직 입금 기록이 없어요.</Empty>
        ) : (
          <table>
            <thead>
              <tr>
                <th>입금일</th>
                <th>회차</th>
                <th style={{ textAlign: 'right' }}>금액</th>
                <th>방법</th>
                <th>메모</th>
                {canWrite && <th />}
              </tr>
            </thead>
            <tbody>
              {b.payments.map((x) => (
                <tr key={x.id}>
                  <td>{md(x.paidAt)}</td>
                  <td>{b.milestones.find((m) => m.id === x.milestoneId)?.label ?? <span className="mut">회차 없음</span>}</td>
                  <td style={{ textAlign: 'right' }} className="b">
                    {full(x.amount)}
                  </td>
                  <td>
                    {x.method}{' '}
                    {(() => {
                      const ev = salesEvidenceOf(x.evidence, x.method);
                      return ev ? <span className="tag w">{SALES_EVIDENCE[ev as SalesEvidence]}</span> : <span className="tag yel">증빙 발행 필요</span>;
                    })()}
                  </td>
                  <td style={{ whiteSpace: 'normal' }}>
                    {x.memo}
                    {x.byName && <span className="xs mut"> · {x.byName}</span>}
                  </td>
                  {canWrite && (
                    <td style={{ textAlign: 'right' }}>
                      <button
                        className="btn sm ghost dan"
                        onClick={() =>
                          confirm(`${md(x.paidAt)} ${full(x.amount)}원 입금 기록을 지울까요?`) &&
                          run(`payments/${x.id}`, undefined, 'DELETE', '입금 기록을 지웠어요.')
                        }
                      >
                        지우기
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {m && <DealMemos m={m} canWrite={canWrite} onRun={runMoney} />}
      {m && <MoneyHistory m={m} />}
      {ask === 'copy' && m && <PayCopy name={projectName} b={b} m={m} onClose={() => setAsk(null)} />}
      {ask === 'extra' && (
        <QuickExtra
          pid={projectId}
          b={b}
          onClose={() => setAsk(null)}
          onDone={() => {
            setChanges((x) => x + 1);
            reload();
            onChanged();
          }}
        />
      )}
      {ask && typeof ask === 'object' && (
        <Confirm
          title={`${ask.del.label} 회차를 지울까요?`}
          body={ask.del.paid ? '회차만 지워지고 입금 기록은 남아요.' : '지운 회차는 되돌릴 수 없어요.'}
          yes="지우기"
          danger
          onClose={() => setAsk(null)}
          onYes={async () => void (await run(`milestones/${ask.del.id}`, undefined, 'DELETE', '회차를 지웠어요.'))}
        />
      )}
    </div>
  );
}

/** 회차 추가 · 고치기. 비율을 넣으면 계약 금액 × 비율로 금액이 정해지고, 금액을 직접 넣으면 비율과 끊긴다 */
function MilestoneForm({
  m,
  onSubmit,
  onCancel,
}: {
  m?: Milestone;
  onSubmit: (body: Record<string, unknown>) => void;
  onCancel?: () => void;
}) {
  const [f, setF] = useState({
    label: m?.label ?? '추가 공사',
    ratio: m?.ratio != null ? String(m.ratio) : '',
    amount: m ? full(m.amount) : '',
    dueDate: dateInput(m?.dueDate),
    dueRule: (m?.dueRule ?? '') as DueRuleKey | '',
    memo: m?.memo ?? '',
  });
  const submit = () => {
    if (!f.label.trim()) return toast('회차 이름을 넣어 주세요.');
    const amount = num(f.amount);
    const ratio = f.ratio.trim() === '' ? null : Number(f.ratio);
    const body: Record<string, unknown> = { label: f.label, memo: f.memo || (m ? null : undefined) };
    if (!m) {
      if (amount == null && ratio == null) return toast('금액이나 비율을 넣어 주세요.');
      if (amount != null) body.amount = amount;
      if (ratio != null) body.ratio = ratio;
      if (f.dueRule) body.dueRule = f.dueRule;
      else if (f.dueDate) body.dueDate = f.dueDate;
    } else {
      // 바뀐 것만 보낸다 (비율 · 금액 · 날짜 · 규칙은 서로 영향을 준다)
      if (ratio !== m.ratio) body.ratio = ratio;
      if (amount != null && amount !== m.amount && (ratio === m.ratio || ratio === null)) body.amount = amount;
      if ((f.dueRule || null) !== m.dueRule) body.dueRule = f.dueRule || null;
      if (!f.dueRule && f.dueDate !== dateInput(m.dueDate)) body.dueDate = f.dueDate || null;
    }
    onSubmit(body);
  };
  return (
    <div className="note col" style={{ gap: 8 }}>
      <div className="fg fg2">
        <div>
          <label>회차 이름</label>
          <input value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} />
        </div>
        <div>
          <label>비율 (%) · 비우면 금액 고정</label>
          <input value={f.ratio} inputMode="decimal" onChange={(e) => setF({ ...f, ratio: e.target.value.replace(/[^\d.]/g, '') })} />
        </div>
        <div>
          <label>금액 (원, VAT 포함)</label>
          <input value={f.amount} inputMode="numeric" onChange={(e) => setF({ ...f, amount: full(num(e.target.value)) })} placeholder="비율을 넣으면 자동" />
        </div>
        <div>
          <label>예정일</label>
          <div className="row" style={{ gap: 6 }}>
            <select value={f.dueRule} onChange={(e) => setF({ ...f, dueRule: e.target.value as DueRuleKey | '' })} style={{ width: 'auto' }}>
              <option value="">날짜 직접</option>
              {RULES.map((r) => (
                <option key={r} value={r}>
                  {DUE_RULE[r]}
                </option>
              ))}
            </select>
            {!f.dueRule && <DateInput value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} />}
          </div>
        </div>
        <div style={{ gridColumn: '1 / -1' }}>
          <label>메모</label>
          <input value={f.memo} onChange={(e) => setF({ ...f, memo: e.target.value })} placeholder="예: 주방 상판 변경 추가분" />
        </div>
      </div>
      <div className="row">
        <span className="grow" />
        {onCancel && (
          <button className="btn sm ghost" onClick={onCancel}>
            취소
          </button>
        )}
        <button className="btn sm acc" onClick={submit}>
          {m ? '고치기' : '회차 더하기'}
        </button>
      </div>
    </div>
  );
}

/** 입금 기록. 회차를 고르면 남은 금액을 채운다 */
function PaymentForm({ b, pick, onSubmit }: { b: Billing; pick: string | null; onSubmit: (body: Record<string, unknown>) => Promise<boolean> }) {
  const firstOpen = b.milestones.find((m) => m.state !== 'PAID');
  const remain = (mid: string) => {
    const m = b.milestones.find((x) => x.id === mid);
    return m ? Math.max(0, m.amount - m.paid) : 0;
  };
  const init = () => ({
    milestoneId: firstOpen?.id ?? '',
    amount: firstOpen ? full(remain(firstOpen.id)) : '',
    paidAt: today(),
    method: '계좌이체',
    evidence: '',
    memo: '',
  });
  const [f, setF] = useState(init);
  useEffect(() => setF(init()), [b]); // eslint-disable-line react-hooks/exhaustive-deps
  // '나눠 받기': 그 회차를 고르고 금액은 비워 받은 만큼만 적게 한다
  useEffect(() => {
    if (pick) setF((x) => ({ ...x, milestoneId: pick, amount: '' }));
  }, [pick]);
  const submit = async () => {
    const amount = num(f.amount);
    if (!amount) return toast('입금 금액을 넣어 주세요.');
    if (!f.paidAt) return toast('입금일을 골라 주세요.');
    await onSubmit({ milestoneId: f.milestoneId || undefined, amount, paidAt: f.paidAt, method: f.method, memo: f.memo || undefined, evidence: f.evidence || undefined });
  };
  return (
    <div className="card col" id="pay-form" style={{ gap: 8 }}>
      <span className="b">입금 기록하기</span>
      <span className="sm mut">한 회차를 여러 번 나눠 받으면 받은 만큼만 적어 주세요. 남은 금액은 회차에 보여요.</span>
      <div className="row wrap" style={{ gap: 8, alignItems: 'flex-end' }}>
        <div style={{ minWidth: 150 }}>
          <label>회차</label>
          <select
            value={f.milestoneId}
            onChange={(e) => setF({ ...f, milestoneId: e.target.value, amount: e.target.value ? full(remain(e.target.value)) : f.amount })}
          >
            <option value="">회차 없음</option>
            {b.milestones.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label} {m.state === 'PAID' ? '(완납)' : `(남은 ${full(remain(m.id))})`}
              </option>
            ))}
          </select>
        </div>
        <div style={{ width: 150 }}>
          <label>금액 (원)</label>
          <input value={f.amount} placeholder={f.milestoneId ? `남은 ${full(remain(f.milestoneId))}` : ''} inputMode="numeric" onChange={(e) => setF({ ...f, amount: full(num(e.target.value)) })} />
        </div>
        <div style={{ width: 150 }}>
          <label>입금일</label>
          <DateInput value={f.paidAt} onChange={(e) => setF({ ...f, paidAt: e.target.value })} />
        </div>
        <div style={{ width: 110 }}>
          <label>방법</label>
          <select value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}>
            {PAYMENT_METHODS.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </div>
        <div style={{ width: 140 }}>
          <label title="인테리어는 현금영수증 의무 발행 업종: 10만 원 이상 현금 · 계좌이체 입금은 세금계산서나 현금영수증을 발행해요">증빙</label>
          <select value={f.evidence} onChange={(e) => setF({ ...f, evidence: e.target.value })}>
            <option value="">{f.method === '카드' ? '카드 결제' : '발행 필요'}</option>
            {SALES_EVIDENCE_KEYS.map((k) => (
              <option key={k} value={k}>
                {SALES_EVIDENCE[k]}
              </option>
            ))}
          </select>
        </div>
        <div className="grow" style={{ minWidth: 140 }}>
          <label>메모</label>
          <input value={f.memo} onChange={(e) => setF({ ...f, memo: e.target.value })} placeholder="입금자명 등" />
        </div>
        <button className="btn acc" onClick={submit}>
          입금 기록
        </button>
      </div>
    </div>
  );
}
