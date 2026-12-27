'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EXPENSE_FILE_KINDS, EXPENSE_KINDS, SPEND_DEDUCT, SPEND_EVERY, SPEND_EVERY_KEYS, SPEND_METHODS, SPEND_ROUNDS, SPEND_SHEET_COLS, SPEND_VAT, SPEND_VAT_KEYS, spendDeduct, spendNextOn, spendVat, type SpendDeductKey, type SpendEveryKey } from '@the-besir/shared';
import { Icon, toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { DateInput } from './date-field';
import { full, uploadDoc, type Expense } from './interior';
import { PayablesPanel } from './payables-panel';
import { ReceiveDialog, ResolveDialog, receiptSummary } from './receipt-dialogs';
import { Confirm, Lightbox } from './projx-kit';
import { SidePanel } from './side-panel';
import { LineEditor, PayeeInput, TradePick, vendorFill } from './spend-form';
import { Check, Dlg, KindTag, MoneyInput, PayTag, PeriodPick, SiteDot, W, amountOf, copyText, isDone, kindLabel, mdw, methodLabel, openPrint, periodInit, periodLabel, periodRange, pickFiles, siteName, vatLabel, type Boot, type BootCard, type Period, type PrintDoc, type PrintSection, type SpendLineV, type SpendList, type SpendRow, type SpendWorkerV, dueOf } from './spend-lib';
import { download, readSheet, serialDate, writeXlsx } from './spend-xlsx';

/* ───────── 거래 상세 · 수정 ───────── */
/** 목록 옆 패널. 먼저 보여 주고, '고치기'를 누르면 같은 자리에서 칸이 열린다 */
export function SpendDetail({
  id,
  boot,
  onBoot,
  siblings,
  onPay,
  onClose,
  onChanged,
  onOpen,
}: {
  id: string;
  boot: Boot;
  onBoot: (b: Boot) => void;
  /** 지금 목록. 앞뒤로 넘기고 같은 묶음을 찾는 데 쓴다 */
  siblings: SpendRow[];
  /** 결제 확인 ↔ 대기. 바뀐 지출을 돌려준다 */
  onPay: (id: string, paid: boolean) => Promise<SpendRow | undefined>;
  onClose: () => void;
  /** 고친 지출을 넘긴다. 지웠으면 비워서 부른다 */
  onChanged: (row?: SpendRow) => void;
  onOpen: (id: string) => void;
}) {
  const [edit, setEdit] = useState(false);
  const [del, setDel] = useState(false);
  /** 이번에 결제 확인한 지출. 다음 대기 건으로 넘어가는 버튼을 보인다 */
  const [just, setJust] = useState(false);
  const [r, setR] = useState<SpendRow | null>(null);
  const [f, setF] = useState<ReturnType<typeof toForm> | null>(null);
  const [lines, setLines] = useState<SpendLineV[]>([]);
  const [workers, setWorkers] = useState<SpendWorkerV[]>([]);
  const [busy, setBusy] = useState(false);
  const [fileKind, setFileKind] = useState<string>('영수증');
  const [split, setSplit] = useState<{ label: string; date: string; amount: string; memo: string }[] | null>(null);
  const [recv, setRecv] = useState<'receive' | 'resolve' | null>(null);
  const fileIn = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const [shot, setShot] = useState<number | null>(null);
  const pasteRef = useRef<(l: File[]) => void>(() => {});
  // 붙여넣기(Ctrl+V)로 첨부하기. 이 창이 맨 위일 때만
  useEffect(() => {
    const f = (e: ClipboardEvent) => {
      const fs = [...(e.clipboardData?.files ?? [])];
      if (!fs.length || document.querySelector('.modal.show')) return;
      e.preventDefault();
      pasteRef.current(fs);
    };
    window.addEventListener('paste', f);
    return () => window.removeEventListener('paste', f);
  }, []);

  const apply = useCallback((x: SpendRow) => {
    setR(x);
    setF(toForm(x));
    setLines(x.lines);
    setWorkers(x.workers);
  }, []);
  const load = useCallback(() => {
    api<SpendRow>(`spend/${id}`)
      .then(apply)
      .catch((e: Error) => {
        toast(e.message);
        onClose();
      });
  }, [id, apply, onClose]);
  useEffect(load, [load]);
  // 다른 지출로 넘기면 목록에 있던 값부터 보여 주고, 하던 것은 처음으로 돌린다
  const list = useRef(siblings);
  list.current = siblings;
  useEffect(() => {
    const x = list.current.find((s) => s.id === id);
    if (x) apply(x);
    setEdit(false);
    setJust(false);
    setSplit(null);
    setRecv(null);
    setShot(null);
  }, [id, apply]);

  if (!r || !f) return null;
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => (x ? { ...x, [k]: v } : x));
  const canEdit = boot.canWrite && r.amount != null;
  const noTrade = f.company || f.kind === '경비';
  const project = boot.projects.find((p) => p.id === f.projectId) ?? null;
  const amount = amountOf(f.amount);
  const ded = f.kind === '인건' && f.deduct && amount ? spendDeduct(amount, f.deductType, false) : null;
  const vat = spendVat(amount, f.vatType || null);
  const mates = r.splitGroup ? siblings.filter((s) => s.splitGroup === r.splitGroup && s.id !== r.id) : [];
  const workerSum = workers.reduce((a, w) => a + Math.round(w.days * w.rate) + Math.round((w.meal + w.fare) * w.days), 0);

  const workerNet = (w: SpendWorkerV) => {
    const gross = Math.round(w.days * w.rate) + Math.round((w.meal + w.fare) * w.days);
    // 세금을 우리가 내기로 했으면 작업자는 적은 일당을 그대로 받는다
    return f.deduct && !f.bear ? spendDeduct(gross, f.deductType).net : gross;
  };
  const lump = workers.length > 1 && !!workers[0].account && workers.every((w) => w.account === workers[0].account);

  const save = async () => {
    if (!amount) return toast('금액을 넣어 주세요.');
    if (!f.company && !f.projectId) return toast('현장을 골라 주세요.');
    try {
      setBusy(true);
      const x = await api<SpendRow>(`spend/${id}`, {
        method: 'PATCH',
        body: {
          kind: f.kind,
          company: f.company,
          projectId: f.company ? null : f.projectId,
          date: f.date,
          usedOn: f.usedOn || null,
          trade: noTrade ? '' : f.trade,
          vendorId: f.vendorId,
          payeeName: f.vendorId ? null : f.payee.trim() || null,
          registerAs: !f.vendorId && f.payee.trim() && f.register ? f.payeeKind : undefined,
          account: f.account.trim() || null,
          item: f.item.trim(),
          amount,
          method: f.method.startsWith('card:') ? '카드' : f.method || null,
          cardAlias: f.method.startsWith('card:') ? f.method.slice(5) : null,
          vatType: f.vatType || null,
          memo: f.memo.trim() || null,
          refund: f.refund,
          points: amountOf(f.points) || null,
          invoiceOn: f.invoiceOn,
          isPrivate: f.isPrivate,
          ...(boot.canSeeCost ? { paid: f.paid } : {}),
          payDue: f.payDue || null,
          deduct: f.kind === '인건' && f.deduct ? f.deductType : null,
          bear: f.kind === '인건' && f.deduct ? f.bear : false,
          ...(r.isOrder ? {} : { lines: lines.filter((l) => l.name.trim()).map((l) => ({ name: l.name.trim(), qty: l.qty, unit: l.unit, cost: l.cost ?? 0 })) }),
          workers: workers.filter((w) => w.name.trim()).map((w) => ({ name: w.name.trim(), account: w.account ?? undefined, days: w.days, rate: w.rate, meal: w.meal, fare: w.fare })),
        },
      });
      toast('저장했어요.');
      apply(x);
      setEdit(false);
      onChanged(x);
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    await api(`spend/${id}`, { method: 'DELETE' });
    toast('지웠어요.');
    onChanged();
    onClose();
  };
  const pay = async (paid: boolean) => {
    if (busy) return;
    setBusy(true);
    const x = await onPay(id, paid);
    setBusy(false);
    if (!x) return;
    apply(x);
    setJust(paid);
  };
  const addFiles = async (list: File[]) => {
    const ok = pickFiles(list);
    if (!ok.length) return;
    try {
      setBusy(true);
      const up: { fileId: string; kind: string }[] = [];
      for (const x of ok) up.push({ fileId: await uploadDoc(x), kind: fileKind });
      await api(`expenses/${id}/files`, { body: { files: up } });
      toast(`${ok.length}개를 붙였어요.`);
      const x = await api<SpendRow>(`spend/${id}`);
      setR(x);
      onChanged();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  pasteRef.current = (l) => boot.canWrite && !busy && void addFiles(l);
  const shots = r.files.filter((x) => x.url && x.mime.startsWith('image/'));
  const removeFile = async (fid: string) => {
    if (!confirm('이 첨부를 지울까요?')) return;
    try {
      await api(`expenses/${id}/files/${fid}`, { method: 'DELETE' });
      setR(await api<SpendRow>(`spend/${id}`));
      onChanged();
    } catch (e) {
      toast((e as Error).message);
    }
  };
  const doSplit = async () => {
    if (!split) return;
    const rounds = split.filter((s) => amountOf(s.amount) > 0);
    if (rounds.length < 2) return toast('회차는 둘 이상으로 나눠요.');
    const sum = rounds.reduce((a, s) => a + amountOf(s.amount), 0);
    if (sum !== (r.amount ?? 0) && !confirm(`회차 합계 ${W(sum)}이 지금 금액 ${W(r.amount)}과 달라요. 그대로 나눌까요?`)) return;
    try {
      setBusy(true);
      await api(`spend/${id}/split`, { body: { rounds: rounds.map((s) => ({ label: s.label.trim() || '회차', date: s.date, amount: amountOf(s.amount), memo: s.memo.trim() || undefined })) } });
      toast(`${rounds.length}회차로 나눴어요.`);
      setSplit(null);
      load();
      onChanged();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const setStatus = async (status: string) => {
    try {
      await api(`expenses/${id}`, { method: 'PATCH', body: { status } });
      toast('바꿨어요.');
      load();
      onChanged();
    } catch (e) {
      toast((e as Error).message);
    }
  };

  const at = siblings.findIndex((x) => x.id === id);
  const next = at < 0 ? undefined : (siblings.slice(at + 1).find((x) => !x.paid) ?? siblings.slice(0, at).find((x) => !x.paid));
  const canPay = boot.canSeeCost && boot.canWrite;
  const facts: [string, React.ReactNode][] = [
    ['거래처', r.payee],
    ['결제수단', methodLabel(r)],
    ['부가세', r.vatType ? vatLabel(r.vatType) : ''],
    ['공제', r.deduct && r.net != null ? `${SPEND_DEDUCT[r.deduct].label} · 실지급 ${W(r.net)}` : ''],
    ['사용일', r.usedOn && r.usedOn.slice(0, 10) !== r.date.slice(0, 10) ? mdw(r.usedOn) : ''],
    ['지급 예정일', dueOf(r) ? mdw(dueOf(r)!) : ''],
    ['포인트', r.points ? W(r.points) : ''],
    ['계산서', r.invoiceOn ? '받음' : ''],
    ['메모', r.memo],
    ['적은 사람', [r.requestedByName, r.createdAt.slice(0, 10)].filter(Boolean).join(' · ')],
  ];

  return (
    <>
    <SidePanel
      label="거래 상세"
      nav={at >= 0 && !edit ? { group: '지출', at, total: siblings.length, onGo: (s) => onOpen(siblings[at + s].id) } : undefined}
      onClose={onClose}
      actions={
        canEdit && !edit ? (
          <button className="btn sm ghost" onClick={() => setDel(true)}>
            <Icon name="trash" size={16} />
            지우기
          </button>
        ) : null
      }
      footer={
        split ? undefined : edit ? (
          <div className="two">
            <button
              className="btn"
              onClick={() => {
                apply(r);
                setEdit(false);
              }}
            >
              취소
            </button>
            <button className="btn acc" disabled={busy} onClick={save}>
              고친 내용 저장
            </button>
          </div>
        ) : canEdit ? (
          !r.paid && canPay ? (
            <div className="two">
              <button className="btn" onClick={() => setEdit(true)}>
                고치기
              </button>
              <button className="btn acc" disabled={busy} onClick={() => void pay(true)}>
                결제 확인
              </button>
            </div>
          ) : just && next ? (
            <div className="two">
              <button className="btn" onClick={() => setEdit(true)}>
                고치기
              </button>
              <button className="btn acc" onClick={() => onOpen(next.id)}>
                <span className="cut">다음 대기: {next.item}</span>
              </button>
            </div>
          ) : (
            <button className="btn" onClick={() => setEdit(true)}>
              고치기
            </button>
          )
        ) : (
          <span className="sm mut">{boot.canWrite ? '다른 사람이 적은 지출은 금액을 볼 수 없어 고칠 수 없어요.' : '보기 권한이라 고칠 수 없어요.'}</span>
        )
      }
    >
      <div>
        <div className="nm">
          <h2>{r.item}</h2>
          <PayTag paid={r.paid} />
          {r.splitLabel && <span className="tag">{r.splitLabel}</span>}
          {r.refund && <span className="tag blu">환불</span>}
          {r.isPrivate && <span className="tag">비공개</span>}
          {r.recurringId && <span className="tag">반복</span>}
        </div>
        <p className="big">{r.amount == null ? '금액 비공개' : `${r.refund ? '−' : ''}${W(r.amount)}`}</p>
        <p className="sub">
          <SiteDot p={r.project} /> {[siteName(r), mdw(r.date), kindLabel(r.kind), r.company ? '' : r.trade].filter(Boolean).join(' · ')}
        </p>
      </div>

      {!edit && r.paid && (
        <div className={`now ${just ? 'ok' : ''}`} role="status">
          <b>
            <Icon name="check" size={16} />
            {just ? '결제 완료로 바꿨어요' : `${r.paidAt ? `${mdw(r.paidAt)}에 ` : ''}결제했어요`}
          </b>
          {canPay && (
            <div className="row">
              <button className="btn sm" disabled={busy} onClick={() => void pay(false)}>
                대기로 되돌리기
              </button>
            </div>
          )}
        </div>
      )}

      {!edit && (
        <dl className="facts">
          {facts
            .filter(([, v]) => v)
            .map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          {r.account && (
            <div>
              <dt>계좌</dt>
              <dd>
                {r.account}
                <button type="button" className="btn sm" aria-label="계좌 복사" onClick={() => void copyText(r.account!, '계좌를 복사했어요.')}>
                  <Icon name="copy" size={14} />
                  복사
                </button>
              </dd>
            </div>
          )}
        </dl>
      )}

      {!edit && r.workers.length > 0 && (
        <section>
          <div className="st">
            <h3>작업자 {r.workers.length}명</h3>
          </div>
          {r.workers.map((w, i) => (
            <div key={i} className="log row">
              <div className="grow">
                <p>
                  <b>{w.name}</b> {w.days}일 × {full(w.rate)}원
                </p>
                {w.account && <span className="sm mut">{w.account}</span>}
              </div>
              <b>{W(workerNet(w))}</b>
              {w.account && (
                <button type="button" className="btn sm ghost" aria-label={`${w.name} 계좌 복사`} onClick={() => void copyText(w.account!, `${w.name} 계좌를 복사했어요.`)}>
                  <Icon name="copy" size={16} />
                </button>
              )}
            </div>
          ))}
        </section>
      )}

      {!edit && r.lines.length > 0 && (
        <section>
          <div className="st">
            <h3>품목 {r.lines.length}</h3>
          </div>
          {r.lines.map((l) => (
            <div key={l.ref} className="log row">
              <div className="grow">
                <p>{l.name}</p>
                <span className="sm mut">{[l.spec, `${full(l.qty)}${l.unit}`, l.cost == null ? '' : `단가 ${full(l.cost)}`].filter(Boolean).join(' · ')}</span>
              </div>
              {l.cost != null && <b>{W(Math.round(l.qty * l.cost))}</b>}
            </div>
          ))}
        </section>
      )}

      {edit && (
      <fieldset className="lk-sp-detail" disabled={!canEdit}>
        <div className="lk-sp-kinds">
          <div className="lk-sp-kindseg" role="radiogroup" aria-label="종류">
            {EXPENSE_KINDS.map((k) => (
              <button key={k} type="button" role="radio" aria-checked={!f.company && f.kind === k} className={!f.company && f.kind === k ? 'on' : ''} onClick={() => setF({ ...f, kind: k, company: false })}>
                {kindLabel(k)}
              </button>
            ))}
            <button type="button" role="radio" aria-checked={f.company} className={`co ${f.company ? 'on' : ''}`} onClick={() => setF({ ...f, company: true, kind: '경비' })}>
              회사 경비
              <small>현장 없이</small>
            </button>
          </div>
          <span className="grow" />
          <span className="lk-sp-paysel">
            <span className="xs mut">결제</span>
            <span className="seg" role="group" aria-label="결제 상태">
              <button type="button" className={!f.paid ? 'on' : ''} disabled={!boot.canSeeCost || !canEdit} onClick={() => set('paid', false)}>
                대기
              </button>
              <button type="button" className={f.paid ? 'on' : ''} disabled={!boot.canSeeCost || !canEdit} onClick={() => set('paid', true)}>
                완료
              </button>
            </span>
          </span>
        </div>
        <div className="lk-sp-fields">
          <div className="lk-sp-f">
            <label>날짜</label>
            <DateInput aria-label="날짜" value={f.date} onChange={(e) => set('date', e.target.value)} disabled={!canEdit} />
          </div>
          {boot.opts.paySchedule && (
            <>
              <div className="lk-sp-f">
                <label>사용일</label>
                <DateInput aria-label="사용일" value={f.usedOn} onChange={(e) => set('usedOn', e.target.value)} disabled={!canEdit} />
              </div>
              <div className="lk-sp-f">
                <label>지급 예정일</label>
                <DateInput aria-label="지급 예정일" value={f.payDue} onChange={(e) => set('payDue', e.target.value)} disabled={!canEdit} />
              </div>
            </>
          )}
          <div className="lk-sp-f grow2">
            <label>현장</label>
            {f.company ? (
              <input value="사무실 (공용경비)" disabled />
            ) : (
              <select aria-label="현장" value={f.projectId ?? ''} onChange={(e) => set('projectId', e.target.value)}>
                {!f.projectId && <option value="">현장 선택</option>}
                {boot.projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                    {isDone(p.status) ? ' · 완료' : ''}
                  </option>
                ))}
              </select>
            )}
          </div>
          <div className="lk-sp-f">
            <label>공정{r.auto ? ' (자동으로 들어감)' : ''}</label>
            {noTrade ? <input value="공정 없음" disabled /> : canEdit ? <TradePick boot={boot} project={project} value={f.trade} onChange={(v) => set('trade', v)} onBoot={onBoot} /> : <input value={f.trade} disabled />}
          </div>
          <div className="lk-sp-f">
            <label>
              금액{f.refund ? ' (환불)' : ''}
              {f.kind === '인건' && f.deduct ? ' · 지급총액' : ''}
            </label>
            {r.amount == null ? <input value="금액 비공개" disabled /> : <MoneyInput value={f.amount} onChange={(v) => set('amount', v)} ariaLabel="금액" calc disabled={!canEdit} />}
          </div>
          <div className="lk-sp-f grow3">
            <label>내역</label>
            <input value={f.item} onChange={(e) => set('item', e.target.value)} />
          </div>
          <div className="lk-sp-f payee">
            <label>거래처</label>
            <div className="lk-sp-payee">
              <div className="seg" role="group" aria-label="거래처 종류">
                {(
                  [
                    ['PARTNER', '협력팀'],
                    ['SUPPLIER', '거래처'],
                  ] as const
                ).map(([k, l]) => (
                  <button key={k} type="button" className={f.payeeKind === k ? 'on' : ''} onClick={() => set('payeeKind', k)}>
                    {l}
                  </button>
                ))}
              </div>
              <PayeeInput
                vendors={boot.vendors}
                kind={f.payeeKind}
                value={f.payee}
                vendorId={f.vendorId}
                onType={(v) => setF({ ...f, payee: v, vendorId: null })}
                onPick={(v) => {
                  // 빈 칸만 업체 정보로 채운다. 이미 적은 값은 두고, 공제는 인건비일 때 업체의 지급 형태를 따른다
                  const p = vendorFill(v, boot.cards);
                  setF({
                    ...f,
                    payee: v.name,
                    vendorId: v.id,
                    register: false,
                    account: f.account || v.account || '',
                    method: f.method || p.method,
                    vatType: f.vatType || p.vatType,
                    ...(f.kind === '인건' && p.deductType && !f.deduct ? { deduct: true, deductType: p.deductType, bear: p.bear } : {}),
                  });
                }}
              />
            </div>
            {f.payee.trim() && !f.vendorId && (
              <Check checked={f.register} onChange={(v) => set('register', v)}>
                {f.payeeKind === 'PARTNER' ? '협력팀으로' : '거래처로'} 같이 등록
              </Check>
            )}
          </div>
          <div className="lk-sp-f grow3">
            <label>계좌</label>
            <span className="lk-sp-money">
              <input value={f.account} placeholder="은행 계좌번호 예금주" onChange={(e) => set('account', e.target.value)} />
              {f.account && (
                <button type="button" className="lk-sp-calcbtn" aria-label="계좌 복사" title="계좌 복사" onClick={() => void copyText(f.account, '계좌를 복사했어요.')}>
                  <Icon name="copy" size={16} />
                </button>
              )}
            </span>
          </div>
          <div className="lk-sp-f">
            <label>결제수단</label>
            <select value={f.method} onChange={(e) => set('method', e.target.value)}>
              <option value="">고르지 않음</option>
              {SPEND_METHODS.map((m) => (
                <option key={m}>{m}</option>
              ))}
              {boot.cards
                .filter((c) => c.active || `card:${c.label}` === f.method)
                .map((c) => (
                  <option key={c.id} value={`card:${c.label}`}>
                    카드 · {c.label}
                  </option>
                ))}
              {f.method.startsWith('card:') && !boot.cards.some((c) => `card:${c.label}` === f.method) && <option value={f.method}>카드 · {f.method.slice(5)}</option>}
            </select>
          </div>
          <div className="lk-sp-f">
            <label>부가세 구분</label>
            <select value={f.vatType} onChange={(e) => set('vatType', e.target.value)}>
              <option value="">고르지 않음</option>
              {SPEND_VAT_KEYS.map((k) => (
                <option key={k} value={k}>
                  {SPEND_VAT[k]}
                </option>
              ))}
            </select>
          </div>
          <div className="lk-sp-f grow3">
            <label>메모</label>
            <input value={f.memo} onChange={(e) => set('memo', e.target.value)} />
          </div>
        </div>
        <div className="lk-sp-more">
          <Check checked={f.refund} onChange={(v) => set('refund', v)}>
            환불
          </Check>
          <Check checked={f.invoiceOn} onChange={(v) => set('invoiceOn', v)}>
            계산서 받음
          </Check>
          <Check checked={f.isPrivate} onChange={(v) => set('isPrivate', v)}>
            <Icon name="lock" size={14} /> 비공개
          </Check>
          <label className="lk-sp-inline">
            포인트 사용액
            <MoneyInput value={f.points} onChange={(v) => set('points', v)} ariaLabel="포인트 사용액" disabled={!canEdit} />
          </label>
          {r.amount != null && amount > 0 && (
            <span className="xs mut">
              공급가 {W(vat.supply)} · 부가세 {W(vat.vat)}
            </span>
          )}
        </div>

        {f.kind === '인건' && (
          <section className="lk-sp-sec">
            <h3>인건비</h3>
            <div className="lk-sp-labor">
              <Check checked={f.deduct} onChange={(v) => set('deduct', v)}>
                인건비 공제
              </Check>
              {f.deduct && (
                <select aria-label="공제 방식" value={f.deductType} onChange={(e) => set('deductType', e.target.value as SpendDeductKey)}>
                  {(Object.keys(SPEND_DEDUCT) as SpendDeductKey[]).map((k) => (
                    <option key={k} value={k}>
                      {SPEND_DEDUCT[k].label}
                    </option>
                  ))}
                </select>
              )}
              {f.deduct && f.bear && <span className="tag">세금 우리 부담</span>}
              {ded && (
                <p className="xs mut w100">
                  지급총액 {W(ded.gross)} · {SPEND_DEDUCT[f.deductType].label} {W(ded.tax)} · 실지급 <b>{W(ded.net)}</b>
                </p>
              )}
            </div>
            {(workers.length > 0 || canEdit) && (
              <div className="lk-sp-lines">
                {workers.map((w, i) => {
                  const up = (p: Partial<SpendWorkerV>) => setWorkers((x) => x.map((y, j) => (j === i ? { ...y, ...p } : y)));
                  return (
                    <div key={i} className="ln wk">
                      <input value={w.name} aria-label="작업자" placeholder="작업자" onChange={(e) => up({ name: e.target.value })} />
                      <input value={String(w.days)} aria-label="일수" inputMode="decimal" placeholder="일수" onChange={(e) => up({ days: Number(e.target.value.replace(/[^\d.]/g, '')) || 0 })} />
                      <input value={full(w.rate)} aria-label="일당" inputMode="numeric" placeholder="일당" onChange={(e) => up({ rate: amountOf(e.target.value) })} />
                      <input value={w.meal ? full(w.meal) : ''} aria-label="식대(하루)" inputMode="numeric" placeholder="식대" onChange={(e) => up({ meal: amountOf(e.target.value) })} />
                      <input value={w.fare ? full(w.fare) : ''} aria-label="교통비(하루)" inputMode="numeric" placeholder="교통비" onChange={(e) => up({ fare: amountOf(e.target.value) })} />
                      <input className="ac" value={w.account ?? ''} aria-label="작업자 계좌" placeholder="은행 계좌번호 예금주" onChange={(e) => up({ account: e.target.value || null })} />
                      <span className="amt">
                        <small>실지급</small>
                        {full(workerNet(w)) || '0'}
                      </span>
                      <button type="button" className="btn sm ghost" aria-label="작업자 빼기" onClick={() => setWorkers((x) => x.filter((_, j) => j !== i))}>
                        <Icon name="x" size={16} />
                      </button>
                    </div>
                  );
                })}
                <div className="row">
                  <button type="button" className="btn sm" onClick={() => setWorkers((x) => [...x, { name: '', account: null, days: 1, rate: 0, meal: 0, fare: 0 }])}>
                    <Icon name="plus" size={16} />
                    작업자 추가
                  </button>
                  {workers.length > 1 && (
                    <Check checked={lump} onChange={(v) => setWorkers((x) => x.map((w, i) => (i ? { ...w, account: v ? x[0].account : null } : w)))} disabled={!workers[0].account}>
                      반장({workers[0].name || '첫 줄'}) 계좌로 한 번에 받기
                    </Check>
                  )}
                  <span className="grow" />
                  {workers.length > 0 && (
                    <>
                      <span className="sm">
                        작업자 합계 <b>{W(workerSum)}</b>
                      </span>
                      {workerSum !== amount && (
                        <button type="button" className="btn xs" onClick={() => set('amount', full(workerSum))}>
                          금액에 넣기
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            )}
          </section>
        )}

        <section className="lk-sp-sec">
          <h3>
            상세 내역 (품목){r.isOrder && <span className="tag">견적으로 만든 발주 줄</span>}
          </h3>
          <LineEditor lines={lines} onChange={setLines} readOnly={!canEdit || r.isOrder} />
        </section>
      </fieldset>
      )}

      {!edit && (r.isOrder || r.status === 'REQUESTED' || r.status === 'ORDERED' || r.receiptIssue || r.receipt || r.finish) && (
        <section className="lk-sp-sec">
          <h3>발주 · 입고</h3>
          <div className="row wrap">
            <span className="tag yel">{r.status === 'REQUESTED' ? '발주 요청' : r.status === 'ORDERED' ? '발주 완료 · 입고 전' : r.status === 'RECEIVED' ? '입고 확인' : '결제 확인'}</span>
            {r.finish && (
              <span className="tag acc">
                마감재 · {r.finish.space} {r.finish.name}
              </span>
            )}
            {r.receiptIssue && <span className="tag red">입고 문제 · {receiptSummary(r as unknown as Expense) || '확인 필요'}</span>}
            <span className="grow" />
            <a className="btn sm" href={`/print/order/${r.id}`} target="_blank" rel="noreferrer">
              발주서 보기
            </a>
            {boot.canWrite && r.status === 'REQUESTED' && (
              <button className="btn sm" onClick={() => setStatus('ORDERED')}>
                발주 완료로
              </button>
            )}
            {boot.canWrite && r.status === 'ORDERED' && (
              <button className="btn sm" onClick={() => setRecv('receive')}>
                입고 확인
              </button>
            )}
            {boot.canWrite && r.receiptIssue && (
              <button className="btn sm" onClick={() => setRecv('resolve')}>
                문제 처리
              </button>
            )}
          </div>
        </section>
      )}

      {!edit && (
      <section className="lk-sp-sec">
        <h3>첨부 {r.files.length > 0 && <span className="mut">{r.files.length}</span>}</h3>
        <div className="lk-sp-files">
          {r.files.map((x) => (
            <span key={x.id} className="lk-sp-file">
              {x.url && x.mime.startsWith('image/') ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={x.url} alt="" role="button" onClick={() => setShot(shots.indexOf(x))} />
              ) : (
                <Icon name="file" size={20} />
              )}
              <span className="grow">
                <b>{x.kind === '기타' ? '도면 · 기타' : x.kind}</b>
                {x.url && x.mime.startsWith('image/') ? (
                  <button type="button" className="lk-sp-link" onClick={() => setShot(shots.indexOf(x))}>
                    {x.name}
                  </button>
                ) : x.url ? (
                  <a href={x.url} target="_blank" rel="noreferrer">
                    {x.name}
                  </a>
                ) : (
                  <small>{x.name}</small>
                )}
              </span>
              {canEdit && (
                <button type="button" className="btn sm ghost" aria-label="첨부 지우기" onClick={() => removeFile(x.id)}>
                  <Icon name="x" size={16} />
                </button>
              )}
            </span>
          ))}
          {r.files.length === 0 && <span className="sm mut">붙인 파일이 없어요.</span>}
        </div>
        {boot.canWrite && (
          <div
            className={`lk-sp-drop ${drag ? 'over' : ''}`}
            data-guard-skip
            onDragOver={(e) => {
              e.preventDefault();
              setDrag(true);
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDrag(false);
              if (!busy) void addFiles([...e.dataTransfer.files]);
            }}
          >
            <small className="grow mut">붙여넣기(Ctrl+V)하거나 끌어다 놓아도 돼요</small>
            <select aria-label="첨부 종류" value={fileKind} onChange={(e) => setFileKind(e.target.value)} style={{ width: 'auto' }}>
              {EXPENSE_FILE_KINDS.map((k) => (
                <option key={k} value={k}>
                  {k === '기타' ? '도면 · 기타' : k}
                </option>
              ))}
            </select>
            <button type="button" className="btn sm" disabled={busy} onClick={() => fileIn.current?.click()}>
              <Icon name="clip" size={16} />
              사진 · PDF 붙이기
            </button>
            <input ref={fileIn} type="file" accept="image/*,application/pdf" multiple hidden onChange={(e) => (void addFiles([...(e.target.files ?? [])]), (e.target.value = ''))} />
          </div>
        )}
      </section>
      )}

      {!edit && mates.length > 0 && (
        <section className="lk-sp-sec">
          <h3>{r.splitLabel ? '같이 나눈 회차' : '한 번에 입금한 묶음'}</h3>
          <div className="lk-sp-rows">
            {mates.map((m) => (
              <button key={m.id} type="button" className="lk-sp-pickrow" data-leave onClick={() => onOpen(m.id)}>
                <span className="grow">
                  <b>
                    {m.splitLabel ? `${m.splitLabel} · ` : ''}
                    {m.item}
                  </b>
                  <small>
                    {m.date.slice(0, 10)} · {siteName(m)}
                  </small>
                </span>
                <b>{W(m.amount)}</b>
                <PayTag paid={m.paid} />
              </button>
            ))}
          </div>
        </section>
      )}

      {!edit && canEdit && !r.splitLabel && !r.isOrder && (
        <section className="lk-sp-sec">
          <h3>분할로 나누기</h3>
          {!split ? (
            <div className="row wrap">
              <span className="sm mut grow">선금 · 중도금 · 잔금처럼 지급일이 다른 회차로 나눠요. 이 건이 1회차가 되고 나머지는 결제 대기로 새로 생겨요.</span>
              <button
                type="button"
                className="btn sm"
                onClick={() => {
                  const t = r.amount ?? 0;
                  const parts = [0.3, 0.4, 0.3].map((x) => Math.floor((t * x) / 1000) * 1000);
                  parts[2] += t - parts.reduce((a, b) => a + b, 0);
                  setSplit(SPEND_ROUNDS.map((label, i) => ({ label, date: f.date, amount: full(parts[i]), memo: '' })));
                }}
              >
                회차로 나누기
              </button>
            </div>
          ) : (
            <div className="lk-sp-multi">
              {split.map((s, i) => {
                const up = (p: Partial<(typeof split)[number]>) => setSplit((x) => (x ? x.map((y, j) => (j === i ? { ...y, ...p } : y)) : x));
                return (
                  <div key={i} className="lk-sp-mrow round">
                    <span className="n">{i + 1}</span>
                    <input value={s.label} aria-label={`${i + 1}회차 이름`} onChange={(e) => up({ label: e.target.value })} />
                    <DateInput aria-label={`${i + 1}회차 지급일`} value={s.date} onChange={(e) => up({ date: e.target.value })} />
                    <MoneyInput value={s.amount} onChange={(v) => up({ amount: v })} ariaLabel={`${i + 1}회차 금액`} />
                    <input value={s.memo} aria-label={`${i + 1}회차 메모`} placeholder="메모" onChange={(e) => up({ memo: e.target.value })} />
                    <button type="button" className="btn sm ghost" aria-label="회차 지우기" disabled={split.length < 3} onClick={() => setSplit((x) => (x ? x.filter((_, j) => j !== i) : x))}>
                      <Icon name="x" size={16} />
                    </button>
                  </div>
                );
              })}
              <div className="row wrap">
                <button type="button" className="btn sm" onClick={() => setSplit((x) => (x ? [...x, { label: `${x.length + 1}회차`, date: f.date, amount: '', memo: '' }] : x))}>
                  <Icon name="plus" size={16} />
                  회차 추가
                </button>
                <span className="grow" />
                <span className="sm">
                  회차 합계 <b>{W(split.reduce((a, s) => a + amountOf(s.amount), 0))}</b> / {W(r.amount)}
                </span>
                <button type="button" className="btn sm ghost" onClick={() => setSplit(null)}>
                  그만두기
                </button>
                <button type="button" className="btn sm on" disabled={busy} onClick={doSplit}>
                  이대로 나누기
                </button>
              </div>
            </div>
          )}
        </section>
      )}

    </SidePanel>
      {del && <Confirm title="이 지출을 지울까요?" body={`${r.item} ${r.amount == null ? '' : W(r.amount)} · 붙여 둔 파일도 함께 지워지고 되돌릴 수 없어요.`} yes="지우기" danger onClose={() => setDel(false)} onYes={remove} />}
      {shot != null && shots[shot] && <Lightbox items={shots.map((x) => ({ url: x.url, name: x.name, mime: x.mime }))} index={shot} onIndex={setShot} onClose={() => setShot(null)} />}
      {recv === 'receive' && <ReceiveDialog e={r as unknown as Expense} onClose={() => setRecv(null)} onDone={() => (setRecv(null), load(), onChanged())} />}
      {recv === 'resolve' && <ResolveDialog e={r as unknown as Expense} onClose={() => setRecv(null)} onDone={() => (setRecv(null), load(), onChanged())} />}
    </>
  );
}

function toForm(r: SpendRow) {
  return {
    kind: r.kind,
    company: r.company,
    date: r.date.slice(0, 10),
    usedOn: r.usedOn?.slice(0, 10) ?? '',
    payDue: r.payDue?.slice(0, 10) ?? '',
    projectId: r.projectId,
    trade: r.auto ? '' : r.trade,
    amount: r.amount == null ? '' : full(r.amount),
    item: r.item,
    payeeKind: (r.vendor?.kind === 'SUPPLIER' ? 'SUPPLIER' : r.vendor ? 'PARTNER' : r.kind === '인건' ? 'PARTNER' : 'SUPPLIER') as 'PARTNER' | 'SUPPLIER',
    payee: r.vendor?.name ?? r.payeeName ?? '',
    vendorId: r.vendorId,
    register: false,
    account: r.account ?? '',
    method: r.cardAlias ? `card:${r.cardAlias}` : (r.method ?? ''),
    vatType: r.vatType ?? '',
    memo: r.memo ?? '',
    refund: r.refund,
    points: r.points ? full(r.points) : '',
    invoiceOn: r.invoiceOn,
    isPrivate: r.isPrivate,
    paid: r.paid,
    deduct: !!r.deduct,
    deductType: (r.deduct ?? 'tax33') as SpendDeductKey,
    bear: r.bear,
  };
}

/* ───────── 반복 지출 ───────── */
interface Recur {
  id: string;
  every: SpendEveryKey;
  months: number;
  day: number;
  nextOn: string;
  endOn: string | null;
  active: boolean;
  item: string;
  amount: number;
  method: string | null;
  cardAlias: string | null;
  vendorId: string | null;
  payeeName: string | null;
  payee: string;
}
/** 밀린 회차를 넣고 난 뒤 처음 돌아오는 날 */
function nextRecur(f: { startOn: string; every: string; months: string; endOn: string }, today: string) {
  let d = f.startOn;
  const day = Number(d.slice(8, 10));
  for (let i = 0; d < today && i < 600; i++) d = spendNextOn(d, f.every, Math.max(1, Number(f.months) || 2), day);
  return f.endOn && d > f.endOn ? null : d;
}
export function RecurringDlg({ boot, onClose, onChanged }: { boot: Boot; onClose: () => void; onChanged: () => void }) {
  const [list, setList] = useState<Recur[] | null>(null);
  const [edit, setEdit] = useState<string | null>(null);
  const blank = { item: '', amount: '', method: '', payee: '', startOn: boot.today, every: 'MONTHLY' as SpendEveryKey, months: '2', endOn: '', active: true };
  const [f, setF] = useState(blank);
  useEffect(() => {
    api<Recur[]>('spend/recurring')
      .then(setList)
      .catch((e: Error) => toast(e.message));
  }, []);
  const save = async () => {
    if (!f.item.trim()) return toast('내역을 적어 주세요.');
    if (!amountOf(f.amount)) return toast('금액을 넣어 주세요.');
    const vendor = boot.vendors.find((v) => v.name === f.payee.trim());
    const body = {
      item: f.item.trim(),
      amount: amountOf(f.amount),
      method: f.method.startsWith('card:') ? '카드' : f.method || null,
      cardAlias: f.method.startsWith('card:') ? f.method.slice(5) : null,
      vendorId: vendor?.id ?? null,
      payeeName: vendor ? null : f.payee.trim() || null,
      startOn: f.startOn,
      every: f.every,
      months: f.every === 'N_MONTHS' ? Math.max(1, Number(f.months) || 2) : undefined,
      endOn: f.endOn || null,
      active: f.active,
    };
    try {
      const out = await api<{ list: Recur[]; made: number }>(edit ? `spend/recurring/${edit}` : 'spend/recurring', { method: edit ? 'PATCH' : 'POST', body });
      setList(out.list);
      toast(out.made ? `저장했어요. 밀린 ${out.made}회차를 회사 경비로 등록했어요.` : '저장했어요.');
      setEdit(null);
      setF(blank);
      onChanged();
    } catch (e) {
      toast((e as Error).message);
    }
  };
  const remove = async (x: Recur) => {
    if (!confirm(`‘${x.item}’ 반복 지출을 지울까요? 이미 등록된 지출은 그대로 남아요.`)) return;
    try {
      const out = await api<{ list: Recur[] }>(`spend/recurring/${x.id}`, { method: 'DELETE' });
      setList(out.list);
      toast('지웠어요.');
    } catch (e) {
      toast((e as Error).message);
    }
  };
  const pause = async (x: Recur) => {
    try {
      const out = await api<{ list: Recur[] }>(`spend/recurring/${x.id}`, {
        method: 'PATCH',
        body: { item: x.item, amount: x.amount, method: x.method, cardAlias: x.cardAlias, vendorId: x.vendorId, payeeName: x.payeeName, startOn: x.nextOn, every: x.every, months: x.months, endOn: x.endOn, active: !x.active },
      });
      setList(out.list);
      onChanged();
    } catch (e) {
      toast((e as Error).message);
    }
  };
  return (
    <Dlg wide title="반복 지출" sub="월세 · 통신비 · 구독료처럼 정해진 날마다 나가는 돈이에요. 날이 되면 회사 경비 · 결제 대기로 자동 등록돼요." onClose={onClose}>
      <div className="lk-sp-rows">
        {!list ? (
          <p className="empty">불러오는 중…</p>
        ) : list.length === 0 ? (
          <p className="sm mut">아직 등록한 반복 지출이 없어요. 아래에서 첫 항목을 만들어 보세요.</p>
        ) : (
          list.map((x) => (
            <div key={x.id} className={`lk-sp-pickrow ${x.active ? '' : 'off'}`}>
              <Icon name="repeat" size={18} />
              <span className="grow">
                <b>{x.item}</b>
                <small>
                  {x.every === 'N_MONTHS' ? `${x.months}개월마다` : SPEND_EVERY[x.every]} {x.every === 'YEARLY' ? `${Number(x.nextOn.slice(5, 7))}월 ` : ''}
                  {x.day}일 · {[x.payee, x.cardAlias ?? x.method].filter(Boolean).join(' · ') || '거래처 없음'} · {x.active ? `다음 ${x.nextOn}` : '쉬는 중'}
                  {x.endOn ? ` · ${x.endOn} 까지` : ''}
                </small>
              </span>
              <b>{W(x.amount)}</b>
              {boot.canWrite && (
                <>
                  <button type="button" className="btn xs" onClick={() => pause(x)}>
                    {x.active ? '쉬기' : '다시 켜기'}
                  </button>
                  <button
                    type="button"
                    className="btn xs"
                    onClick={() => {
                      setEdit(x.id);
                      setF({ item: x.item, amount: full(x.amount), method: x.cardAlias ? `card:${x.cardAlias}` : (x.method ?? ''), payee: x.payee, startOn: x.nextOn, every: x.every, months: String(x.months), endOn: x.endOn ?? '', active: x.active });
                    }}
                  >
                    고치기
                  </button>
                  <button type="button" className="btn xs ghost" aria-label="지우기" onClick={() => remove(x)}>
                    <Icon name="trash" size={14} />
                  </button>
                </>
              )}
            </div>
          ))
        )}
      </div>
      {boot.canWrite && (
        <section className="lk-sp-sec">
          <h3>{edit ? '반복 지출 고치기' : '새 반복 지출'}</h3>
          <div className="lk-sp-fields">
            <div className="lk-sp-f grow3">
              <label>내역</label>
              <input value={f.item} placeholder="예: 사무실 월세" onChange={(e) => setF({ ...f, item: e.target.value })} />
            </div>
            <div className="lk-sp-f">
              <label>금액</label>
              <MoneyInput value={f.amount} onChange={(v) => setF({ ...f, amount: v })} ariaLabel="금액" />
            </div>
            <div className="lk-sp-f">
              <label>결제수단</label>
              <select value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}>
                <option value="">고르지 않음</option>
                {SPEND_METHODS.map((m) => (
                  <option key={m}>{m}</option>
                ))}
                {boot.cards
                  .filter((c) => c.active)
                  .map((c) => (
                    <option key={c.id} value={`card:${c.label}`}>
                      카드 · {c.label}
                    </option>
                  ))}
              </select>
            </div>
            <div className="lk-sp-f grow2">
              <label>거래처</label>
              <input value={f.payee} list="lk-sp-recur-payee" placeholder="예: 건물 관리실" onChange={(e) => setF({ ...f, payee: e.target.value })} />
              <datalist id="lk-sp-recur-payee">
                {boot.vendors.map((v) => (
                  <option key={v.id} value={v.name} />
                ))}
              </datalist>
            </div>
            <div className="lk-sp-f">
              <label>{edit ? '다음 나갈 날' : '첫 회차 날짜'}</label>
              <DateInput aria-label="첫 회차 날짜" value={f.startOn} onChange={(e) => setF({ ...f, startOn: e.target.value })} />
            </div>
            <div className="lk-sp-f">
              <label>주기</label>
              <select value={f.every} onChange={(e) => setF({ ...f, every: e.target.value as SpendEveryKey })}>
                {SPEND_EVERY_KEYS.map((k) => (
                  <option key={k} value={k}>
                    {SPEND_EVERY[k]}
                  </option>
                ))}
              </select>
            </div>
            {f.every === 'N_MONTHS' && (
              <div className="lk-sp-f">
                <label>몇 개월마다</label>
                <input value={f.months} inputMode="numeric" onChange={(e) => setF({ ...f, months: e.target.value.replace(/\D/g, '') })} />
              </div>
            )}
            <div className="lk-sp-f">
              <label>종료일 (선택)</label>
              <DateInput aria-label="종료일" value={f.endOn} onChange={(e) => setF({ ...f, endOn: e.target.value })} />
            </div>
          </div>
          {f.startOn && (
            <p className="sm">
              {f.every === 'N_MONTHS' ? `${Math.max(1, Number(f.months) || 2)}개월마다` : f.every === 'YEARLY' ? `매년 ${Number(f.startOn.slice(5, 7))}월` : '매월'} {Number(f.startOn.slice(8, 10))}일 · 다음 나갈 날 <b>{nextRecur(f, boot.today) ?? '없음 (종료일이 지나요)'}</b>
            </p>
          )}
          <p className="xs mut">그 달에 그 날이 없으면 말일에 등록돼요. 첫 회차 날짜가 지났으면 저장할 때 밀린 회차를 한꺼번에 넣어요.</p>
          <div className="row">
            <span className="grow" />
            {edit && (
              <button
                className="btn ghost"
                onClick={() => {
                  setEdit(null);
                  setF(blank);
                }}
              >
                그만두기
              </button>
            )}
            <button className="btn acc" onClick={save}>
              {edit ? '저장' : '반복 지출 추가'}
            </button>
          </div>
        </section>
      )}
    </Dlg>
  );
}

/* ───────── 카드 관리 ───────── */
type CardRow = Omit<BootCard, 'id'> & { id?: string };
/** 기본 카드는 쓰는 카드 가운데 늘 한 장. 기본이던 카드를 쓰지 않거나 지우면 맨 위의 쓰는 카드가 이어받는다 */
const settleCards = (list: CardRow[]): CardRow[] => {
  const main = list.find((c) => c.active && c.isDefault) ?? list.find((c) => c.active);
  return list.map((c) => ({ ...c, isDefault: c === main }));
};
export function CardsDlg({ boot, onBoot, onClose }: { boot: Boot; onBoot: (b: Boot) => void; onClose: () => void }) {
  const [cards, setCards] = useState<CardRow[]>(() => settleCards(boot.cards));
  /** 쓰지 않기 · 지우기 뒤에 기본 카드가 옮겨 갔으면 알린다 */
  const change = (list: CardRow[]) => {
    const next = settleCards(list);
    const was = cards.find((c) => c.isDefault);
    const now = next.find((c) => c.isDefault);
    setCards(next);
    if (was && now && was.label !== now.label) toast(`이제 ‘${now.label}’ 카드가 기본이에요.`);
  };
  const [label, setLabel] = useState('');
  const move = (i: number, d: number) =>
    setCards((x) => {
      const n = [...x];
      const [c] = n.splice(i, 1);
      n.splice(i + d, 0, c);
      return n;
    });
  /** 적어 둔 새 카드를 붙인 목록. 붙일 수 없으면 null */
  const withNew = () => {
    const t = label.trim();
    if (!t) return cards;
    if (cards.some((c) => c.label.trim() === t)) {
      toast('같은 별명이 이미 있어요.');
      return null;
    }
    return settleCards([...cards, { label: t, active: true, isDefault: false, count: 0 }]);
  };
  const add = () => {
    const list = withNew();
    if (!list) return;
    setCards(list);
    setLabel('');
  };
  const save = async () => {
    // 새 카드 칸에 적어만 두고 저장을 눌러도 함께 넣는다
    const cards = withNew();
    if (!cards) return;
    const names = cards.map((c) => c.label.trim());
    if (names.some((n) => !n)) return toast('별명이 빈 카드가 있어요.');
    if (new Set(names).size !== names.length) return toast('같은 별명이 있어요.');
    try {
      const next = await api<BootCard[]>('spend/cards', { method: 'PUT', body: { cards: cards.map((c) => ({ id: c.id, label: c.label.trim(), active: c.active, isDefault: c.isDefault })) } });
      onBoot({ ...boot, cards: next });
      toast('카드 목록을 저장했어요.');
      onClose();
    } catch (e) {
      toast((e as Error).message);
    }
  };
  return (
    <Dlg
      title="카드 관리"
      sub="카드에 별명을 붙여 두면 결제수단에서 바로 골라요. 카드 번호는 받지 않아요. 구분할 끝 네 자리 정도만 별명에 넣으세요."
      onClose={onClose}
      foot={
        <>
          <span className="grow" />
          <button className="btn ghost" onClick={onClose}>
            취소
          </button>
          <button className="btn acc" onClick={save}>
            저장
          </button>
        </>
      }
    >
      <div className="lk-sp-rows lk-sp-cards">
        {cards.length > 0 && <h3>등록한 카드 {cards.length}장</h3>}
        {cards.length === 0 && <p className="sm mut">등록한 카드가 없어요.</p>}
        {cards.map((c, i) => (
          <div key={c.id ?? `n${i}`} className={`lk-sp-card ${c.active ? '' : 'off'}`}>
            {cards.length > 1 && (
              <span className="ord">
                <button type="button" className="btn sm ghost ic" aria-label={`${c.label} 위로`} disabled={i === 0} onClick={() => move(i, -1)}>
                  <Icon name="chevD" size={16} className="flip" />
                </button>
                <button type="button" className="btn sm ghost ic" aria-label={`${c.label} 아래로`} disabled={i === cards.length - 1} onClick={() => move(i, 1)}>
                  <Icon name="chevD" size={16} />
                </button>
              </span>
            )}
            <span className="grow">
              <input value={c.label} maxLength={20} aria-label={`${i + 1}번째 카드 별명`} onChange={(e) => setCards((x) => x.map((y, j) => (j === i ? { ...y, label: e.target.value } : y)))} />
              <small>
                지출 {c.count}건
                {c.active ? '' : ' · 쓰지 않는 카드라 결제수단에 안 보여요'}
              </small>
            </span>
            <button type="button" className={`btn sm def ${c.isDefault ? 'on' : ''}`} aria-pressed={c.isDefault} disabled={!c.active} onClick={() => setCards((x) => x.map((y, j) => ({ ...y, isDefault: j === i })))}>
              {c.isDefault ? '기본 카드' : '기본으로'}
            </button>
            <button type="button" className="btn sm use" onClick={() => change(cards.map((y, j) => (j === i ? { ...y, active: !y.active } : y)))}>
              {c.active ? '쓰지 않기' : '다시 쓰기'}
            </button>
            <button
              type="button"
              className="btn sm ghost ic del"
              aria-label="카드 지우기"
              onClick={() => {
                if (c.count > 0 && !confirm(`이 카드로 적은 지출이 ${c.count}건 있어요. 목록에서 지워도 지출 기록의 별명은 그대로 남아요. 지울까요?`)) return;
                change(cards.filter((_, j) => j !== i));
              }}
            >
              <Icon name="trash" size={16} />
            </button>
          </div>
        ))}
      </div>
      <section className="lk-sp-cardnew">
        <h3>새 카드</h3>
        <div>
          <input value={label} maxLength={20} placeholder="카드 별명 (예: 법인 1234)" aria-label="새 카드 별명" onChange={(e) => setLabel(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && add()} />
          <button type="button" className="btn" disabled={!label.trim()} onClick={add}>
            <Icon name="plus" size={16} />
            목록에 추가
          </button>
        </div>
      </section>
    </Dlg>
  );
}

/* ───────── 지급 일정 관리 · 계산서 관리 (켜고 끄기) ───────── */
export function OptDlg({ which, boot, onBoot, onClose }: { which: 'paySchedule' | 'invoice'; boot: Boot; onBoot: (b: Boot) => void; onClose: () => void }) {
  const on = boot.opts[which];
  const toggle = async () => {
    try {
      const opts = await api<Boot['opts']>('spend/opts', { method: 'PUT', body: { [which]: !on } });
      onBoot({ ...boot, opts });
      toast(!on ? '켰어요.' : '껐어요.');
    } catch (e) {
      toast((e as Error).message);
    }
  };
  const pay = which === 'paySchedule';
  return (
    <Dlg wide={pay} title={pay ? '지급 일정 관리' : '계산서 관리'} sub={pay ? '쓴 날과 돈 나가는 날이 다를 때 켜요.' : '세금계산서를 받았는지 지출마다 표시해요.'} onClose={onClose}>
      <div className="lk-sp-opt">
        <span className="grow">
          <b>{pay ? '지급 일정 관리' : '계산서 관리'} 쓰기</b>
          <small>
            {pay
              ? '켜면 입력 칸에 사용일 · 지급 예정일이 생기고, 한 건을 선금 · 중도금 · 잔금 회차로 나눠 적을 수 있어요. 결제 대기 건은 사무실 캘린더에 지급 예정으로 보여요.'
              : '켜면 목록 줄마다 [계산서] 버튼이 생겨 한 번 눌러 받음으로 표시하고, 미확인 건만 모아 볼 수 있어요. 회사 경비는 빼고 세요.'}
          </small>
        </span>
        <button type="button" role="switch" aria-checked={on} aria-label={`${pay ? '지급 일정 관리' : '계산서 관리'} 쓰기`} className="lk-switch" disabled={!boot.canWrite} onClick={toggle}>
          <i />
        </button>
      </div>
      {pay && boot.canSeeCost && (
        <section className="lk-sp-sec">
          <h3>협력팀 · 거래처별 줄 돈</h3>
          <PayablesPanel canWrite={boot.canWrite} />
        </section>
      )}
    </Dlg>
  );
}

/* ───────── 엑셀로 한 번에 등록 ───────── */
/** 파일에 적힌 그대로의 값 */
interface RawRow {
  n: number;
  date: string;
  site: string;
  trade: string;
  kind: string;
  payee: string;
  item: string;
  amount: number;
  vat: string;
  pay: string;
  account: string;
  memo: string;
}
/** 적힌 값을 지금 목록과 견줘 등록할 모양으로 바꾼다. 확인 화면에서 값을 고르면 다시 부른다 */
function readRow(boot: Boot, raw: RawRow): ImportRow {
  const warn: string[] = [];
  const bad: string[] = [];
  if (!raw.date) bad.push('날짜');
  const company = !raw.site || /^사무실/.test(raw.site);
  const p = company ? null : boot.projects.find((x) => x.name === raw.site);
  if (!company && !p) bad.push('현장');
  const kind = company && !raw.kind ? '경비' : raw.kind;
  if (!(EXPENSE_KINDS as readonly string[]).includes(kind)) bad.push('종류');
  const trade = company || kind === '경비' ? '' : raw.trade;
  if (trade && !boot.trades.includes(trade)) warn.push('공정');
  const v = boot.vendors.find((x) => x.name === raw.payee);
  if (raw.payee && !v) warn.push('거래처');
  const vatOk = (SPEND_VAT_KEYS as readonly string[]).includes(raw.vat);
  if (raw.vat && !vatOk) warn.push('부가세 구분');
  const card = boot.cards.find((c) => c.label === raw.pay);
  const payOk = (SPEND_METHODS as readonly string[]).includes(raw.pay);
  if (raw.pay && !card && !payOk) warn.push('결제수단');
  if (raw.amount <= 0) bad.push('금액');
  return {
    raw,
    n: raw.n,
    date: raw.date,
    site: company ? '사무실' : raw.site,
    projectId: p?.id ?? null,
    company,
    trade,
    kind,
    payee: raw.payee,
    vendorId: v?.id ?? null,
    item: raw.item || '(내역 없음)',
    amount: raw.amount,
    vatType: vatOk ? raw.vat : '',
    method: card ? '카드' : payOk ? raw.pay : '',
    cardAlias: card?.label ?? null,
    account: raw.account,
    memo: raw.memo,
    warn,
    bad,
  };
}
interface ImportRow {
  raw: RawRow;
  n: number;
  date: string;
  site: string;
  projectId: string | null;
  company: boolean;
  trade: string;
  kind: string;
  payee: string;
  vendorId: string | null;
  item: string;
  amount: number;
  vatType: string;
  method: string;
  cardAlias: string | null;
  account: string;
  memo: string;
  warn: string[];
  bad: string[];
}
export function ExcelDlg({ boot, onClose, onDone }: { boot: Boot; onClose: () => void; onDone: () => void }) {
  const [rows, setRows] = useState<ImportRow[] | null>(null);
  const [dups, setDups] = useState<Set<number>>(new Set());
  /** 줄마다 처음에 걸린 칸. 고른 뒤에도 다시 바꿀 수 있게 남겨 둔다 */
  const [fixes, setFixes] = useState<Map<number, string[]>>(new Map());
  const [skipDup, setSkipDup] = useState(true);
  const [paid, setPaid] = useState(false);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const fileIn = useRef<HTMLInputElement>(null);

  const template = () => {
    const site = boot.projects.find((p) => !isDone(p.status))?.name ?? '현장 이름';
    const sites = ['사무실', ...boot.projects.map((p) => p.name)];
    const n = Math.max(sites.length, boot.trades.length, boot.vendors.length);
    download(
      writeXlsx([
        {
          name: '지출',
          widths: [12, 26, 14, 8, 18, 28, 12, 14, 12, 26, 24],
          rows: [
            [...SPEND_SHEET_COLS],
            [boot.today, site, boot.trades[0] ?? '', '자재', '', '(예시) 이 줄은 지우고 쓰세요', 100000, '포함', '계좌이체', '', ''],
            [boot.today, '사무실', '', '경비', '', '(예시) 사무실 소모품', 30000, '포함', '카드', '', ''],
          ],
          lists: [
            { col: 1, ref: `목록!$A$2:$A$${sites.length + 1}` },
            { col: 2, ref: `목록!$B$2:$B$${boot.trades.length + 1}` },
            { col: 3, values: [...EXPENSE_KINDS] },
            { col: 7, values: [...SPEND_VAT_KEYS] },
            { col: 8, values: [...SPEND_METHODS] },
          ],
        },
        {
          name: '목록',
          widths: [28, 16, 20],
          rows: [['현장', '공정', '거래처'], ...Array.from({ length: n }, (_, i) => [sites[i] ?? '', boot.trades[i] ?? '', boot.vendors[i]?.name ?? ''])],
        },
      ]),
      '지출-등록-양식.xlsx',
    );
  };

  const parse = async (file: File) => {
    try {
      setBusy(true);
      const sheet = await readSheet(file);
      const head = sheet[0] ?? [];
      const col = (label: string) => head.findIndex((h) => h.replace(/\s/g, '') === label.replace(/\s/g, ''));
      const idx = Object.fromEntries(SPEND_SHEET_COLS.map((c) => [c, col(c)])) as Record<(typeof SPEND_SHEET_COLS)[number], number>;
      if (idx['날짜'] < 0 || idx['금액'] < 0 || idx['내역'] < 0) throw new Error('양식의 첫 줄(날짜 · 내역 · 금액 …)을 찾지 못했어요. 양식을 받아서 채워 주세요.');
      const out: ImportRow[] = [];
      sheet.slice(1).forEach((r, i) => {
        const g = (c: (typeof SPEND_SHEET_COLS)[number]) => (idx[c] >= 0 ? (r[idx[c]] ?? '').trim() : '');
        const item = g('내역');
        if (item.startsWith('(예시)')) return;
        const amount = Math.round(Number(g('금액').replace(/[^\d.-]/g, '')) || 0);
        if (!item && !amount) return;
        const rawDate = g('날짜');
        let date = '';
        if (/^\d{4,5}(\.\d+)?$/.test(rawDate)) date = serialDate(Number(rawDate));
        else {
          const m = rawDate.match(/(\d{4})\D+(\d{1,2})\D+(\d{1,2})/);
          if (m) date = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
        }
        out.push(readRow(boot, { n: i + 2, date, site: g('현장'), trade: g('공정'), kind: EXPENSE_KINDS.find((k) => k === g('종류') || kindLabel(k) === g('종류')) ?? g('종류'), payee: g('거래처'), item, amount, vat: g('부가세 구분'), pay: g('결제수단'), account: g('계좌'), memo: g('메모') }));
      });
      if (!out.length) throw new Error('등록할 줄이 없어요. 예시 줄은 건너뛰어요.');
      if (out.length > 500) throw new Error('한 번에 500줄까지 등록할 수 있어요.');
      setRows(out);
      setFixes(new Map(out.map((x) => [x.n, [...x.bad, ...x.warn]])));
      setName(file.name);
      await recheck(out);
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  /** 이미 있는 지출과 겹치는 줄을 서버에 물어본다 */
  const recheck = async (list: ImportRow[]) => {
    const ok = list.filter((x) => !x.bad.length);
    const chk = ok.length ? await api<{ duplicates: number[] }>('spend/import', { body: { rows: ok.map(toDto), check: true } }) : { duplicates: [] };
    setDups(new Set(chk.duplicates.map((i) => ok[i].n)));
  };
  const fix = (n: number, p: Partial<RawRow>) => {
    const next = (rows ?? []).map((x) => (x.n === n ? readRow(boot, { ...x.raw, ...p }) : x));
    setRows(next);
    recheck(next).catch((e: Error) => toast(e.message));
  };
  /** 목록에 없던 칸을 그 자리에서 고르는 칸 */
  const fixer = (x: ImportRow, what: string) => {
    const pick = (value: string, list: readonly string[], key: 'site' | 'trade' | 'kind' | 'payee' | 'vat' | 'pay', keep = true) => (
      <select aria-label={`${x.n}줄 ${what}`} value={value} onChange={(e) => fix(x.n, { [key]: e.target.value })}>
        {!list.includes(value) && <option value={value}>{value ? `${value} (${keep ? '적힌 그대로' : '목록에 없음'})` : '고르기'}</option>}
        {list.map((o) => (
          <option key={o}>{o}</option>
        ))}
      </select>
    );
    return (
      <span key={what} className="fx">
        <small>{what}</small>
        {what === '날짜' ? (
          <DateInput aria-label={`${x.n}줄 날짜`} value={x.raw.date} onChange={(e) => fix(x.n, { date: e.target.value })} />
        ) : what === '금액' ? (
          <MoneyInput value={full(Math.max(0, x.raw.amount))} onChange={(v) => fix(x.n, { amount: amountOf(v) })} ariaLabel={`${x.n}줄 금액`} />
        ) : what === '현장' ? (
          pick(x.raw.site, ['사무실', ...boot.projects.map((p) => p.name)], 'site', false)
        ) : what === '종류' ? (
          pick(x.raw.kind, EXPENSE_KINDS, 'kind', false)
        ) : what === '공정' ? (
          pick(x.raw.trade, boot.trades, 'trade')
        ) : what === '거래처' ? (
          pick(
            x.raw.payee,
            boot.vendors.map((v) => v.name),
            'payee',
          )
        ) : what === '부가세 구분' ? (
          pick(x.raw.vat, SPEND_VAT_KEYS, 'vat', false)
        ) : (
          pick(x.raw.pay, [...SPEND_METHODS, ...boot.cards.map((c) => c.label)], 'pay', false)
        )}
      </span>
    );
  };
  const toDto = (x: ImportRow) => ({
    projectId: x.projectId,
    company: x.company,
    date: x.date,
    kind: x.kind,
    trade: x.trade,
    vendorId: x.vendorId,
    payeeName: x.vendorId ? null : x.payee || null,
    account: x.account || null,
    item: x.item,
    amount: x.amount,
    method: x.method || null,
    cardAlias: x.cardAlias,
    vatType: x.vatType || null,
    memo: x.memo || null,
    paid,
    src: 'excel',
  });
  const good = (rows ?? []).filter((x) => !x.bad.length && !(skipDup && dups.has(x.n)));
  const run = async () => {
    if (!good.length) return toast('등록할 수 있는 줄이 없어요.');
    try {
      setBusy(true);
      const out = await api<{ created: number }>('spend/import', { body: { rows: good.map(toDto), keepDup: !skipDup } });
      toast(`${out.created}건을 등록했어요.`);
      onDone();
      onClose();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const badCount = (rows ?? []).filter((x) => x.bad.length).length;
  return (
    <Dlg
      wide
      title="엑셀로 한 번에 등록"
      sub="양식을 받아 채운 뒤 올리면, 등록하기 전에 줄마다 확인할 수 있어요."
      onClose={onClose}
      foot={
        rows ? (
          <>
            <span className="sm grow">
              등록할 {good.length}줄 · <b>{W(good.reduce((a, x) => a + x.amount, 0))}</b>
            </span>
            <button className="btn ghost" onClick={() => setRows(null)}>
              다른 파일
            </button>
            <button className="btn acc" disabled={busy || !good.length} onClick={run}>
              {good.length}건 등록
            </button>
          </>
        ) : undefined
      }
    >
      {!rows ? (
        <div className="lk-sp-steps">
          <div className="st">
            <span className="n">1</span>
            <span className="grow">
              <b>양식 받기</b>
              <small>현장 · 공정 · 종류 · 부가세 구분 · 결제수단은 칸에서 골라 넣게 돼 있어요. 둘째 장에 지금 현장 · 공정 · 거래처 목록이 들어 있어요.</small>
            </span>
            <button type="button" className="btn" onClick={template}>
              <Icon name="download" size={16} />
              양식 받기
            </button>
          </div>
          <div className="st">
            <span className="n">2</span>
            <span className="grow">
              <b>채운 파일 올리기</b>
              <small>.xlsx 또는 .csv · 한 번에 500줄까지 · 현장 칸을 비우거나 ‘사무실’이라 적으면 회사 경비로 들어가요.</small>
            </span>
            <button type="button" className="btn on" disabled={busy} onClick={() => fileIn.current?.click()}>
              <Icon name="upload" size={16} />
              {busy ? '읽는 중…' : '파일 고르기'}
            </button>
            <input ref={fileIn} type="file" accept=".xlsx,.csv" hidden onChange={(e) => (e.target.files?.[0] && void parse(e.target.files[0]), (e.target.value = ''))} />
          </div>
        </div>
      ) : (
        <>
          <div className="row wrap">
            <span className="tag">{name}</span>
            <span className="sm">전체 {rows.length}줄</span>
            {badCount > 0 && <span className="tag red">등록 못 하는 줄 {badCount}</span>}
            {dups.size > 0 && <span className="tag yel">이미 있는 것 같은 줄 {dups.size}</span>}
            <span className="grow" />
            {dups.size > 0 && (
              <Check checked={skipDup} onChange={setSkipDup}>
                겹치는 줄은 빼고 등록
              </Check>
            )}
            {boot.canSeeCost && (
              <Check checked={paid} onChange={setPaid}>
                모두 결제 완료로
              </Check>
            )}
          </div>
          <div className="lk-sp-imp">
            {rows.map((x) => {
              const dup = dups.has(x.n);
              return (
                <div key={x.n} className={`r ${x.bad.length ? 'bad' : x.warn.length || dup ? 'warn' : ''} ${dup && skipDup ? 'skip' : ''}`}>
                  <span className="n">{x.n}줄</span>
                  <span className="grow">
                    <b>{x.item}</b>
                    <small>
                      {x.date || '날짜 없음'} · {x.site || '현장 없음'}
                      {x.trade ? ` · ${x.trade}` : ''} · {x.kind || '종류 없음'}
                      {x.payee ? ` · ${x.payee}` : ''}
                      {x.cardAlias ?? x.method ? ` · ${x.cardAlias ?? x.method}` : ''}
                    </small>
                    {(x.bad.length > 0 || x.warn.length > 0 || dup) && (
                      <small className="why">
                        {x.bad.length > 0 && `고쳐야 등록돼요: ${x.bad.join(' · ')}. `}
                        {x.warn.length > 0 && `목록에 없는 값: ${x.warn.join(' · ')}. 공정 · 거래처는 적힌 그대로, 나머지는 비워서 들어가요. `}
                        {dup && '같은 날짜 · 금액 · 거래처의 지출이 이미 있어요.'}
                      </small>
                    )}
                    {!!fixes.get(x.n)?.length && <span className="fxs">{fixes.get(x.n)!.map((k) => fixer(x, k))}</span>}
                  </span>
                  <b>{W(x.amount)}</b>
                </div>
              );
            })}
          </div>
        </>
      )}
    </Dlg>
  );
}

/* ───────── 엑셀 받기 ───────── */
export function exportSpend(rows: SpendRow[], title: string) {
  if (!rows.length) return toast('받을 지출이 없어요.');
  const main: (string | number | null)[][] = [['날짜', '사용일', '현장', '공정', '종류', '거래처', '내역', '금액', '공급가', '부가세', '부가세 구분', '결제수단', '결제 상태', '결제일', '계산서', '공제', '공제액', '실지급', '계좌', '메모', '적은 사람']];
  const mats: (string | number | null)[][] = [['날짜', '현장', '거래처', '품명', '규격', '수량', '단위', '단가', '금액']];
  for (const r of rows) {
    const v = r.signed == null ? null : spendVat(r.signed, r.vatType);
    main.push([
      r.date.slice(0, 10),
      r.usedOn?.slice(0, 10) ?? '',
      siteName(r),
      r.trade,
      kindLabel(r.kind),
      r.payee,
      r.refund ? `(환불) ${r.item}` : r.item,
      r.signed,
      v?.supply ?? null,
      v?.vat ?? null,
      r.vatType ? vatLabel(r.vatType) : '',
      methodLabel(r),
      r.paid ? '완료' : '대기',
      r.paidAt?.slice(0, 10) ?? '',
      r.invoiceOn ? '받음' : '',
      r.deduct ? SPEND_DEDUCT[r.deduct].label : '',
      r.deduct ? r.tax : null,
      r.deduct ? r.net : null,
      r.account ?? '',
      r.memo ?? '',
      r.requestedByName ?? '',
    ]);
    for (const l of r.lines) mats.push([r.date.slice(0, 10), siteName(r), r.payee, l.name, l.spec ?? '', l.qty, l.unit, l.cost, l.cost == null ? null : Math.round(l.qty * l.cost)]);
  }
  const sum = rows.reduce((a, r) => a + (r.signed ?? 0), 0);
  main.push([], ['합계', '', '', '', '', '', `${rows.length}건`, sum]);
  download(
    writeXlsx([
      { name: '지출 내역', rows: main, widths: [12, 12, 24, 12, 8, 16, 30, 12, 12, 10, 12, 12, 10, 12, 8, 16, 10, 12, 24, 24, 10] },
      { name: '자재 내역', rows: mats, widths: [12, 24, 16, 28, 14, 8, 8, 12, 12] },
    ]),
    `지출-${title.replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, '-')}.xlsx`,
  );
  toast(`${rows.length}건을 엑셀로 받았어요.`);
}

/** 엑셀로 받기 전에 현장 · 기간을 고르고 건수와 합계를 본다 */
export function ExportDlg({ boot, fixedProjectId, scope: first, period: p0, onClose }: { boot: Boot; fixedProjectId?: string; scope: string; period: Period; onClose: () => void }) {
  const [scope, setScope] = useState(first);
  const [period, setPeriod] = useState(p0);
  const [sum, setSum] = useState<SpendList | null>(null);
  const [busy, setBusy] = useState(false);
  const qs = new URLSearchParams({
    ...(['active', 'done', 'office'].includes(scope) ? { scope } : scope !== 'all' ? { projectId: scope } : {}),
    ...Object.fromEntries(Object.entries(periodRange(period, boot.today)).filter(([, v]) => v)),
  }).toString();
  useEffect(() => {
    let live = true;
    setSum(null);
    api<SpendList>(`spend/list?${qs}&limit=1`)
      .then((r) => live && setSum(r))
      .catch((e: Error) => toast(e.message));
    return () => {
      live = false;
    };
  }, [qs]);
  const names: Record<string, string> = { all: '전체 현장', active: '진행 현장', done: '완료 현장', office: '사무실' };
  const run = async () => {
    setBusy(true);
    try {
      const { rows } = await api<SpendList>(`spend/list?${qs}&limit=5000`);
      exportSpend(rows, `${names[scope] ?? boot.projects.find((p) => p.id === scope)?.name ?? '현장'} · ${periodLabel(period, boot.today)}`);
      onClose();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dlg
      title="엑셀로 받기"
      sub="지출 내역과 자재 내역 두 장으로 받아요."
      onClose={onClose}
      foot={
        <>
          <span className="sm grow">{sum ? `${sum.total}건 · ${W(sum.sum)}` : '세는 중이에요…'}</span>
          <button className="btn acc" disabled={busy || !sum?.total} onClick={run}>
            <Icon name="download" size={16} />
            엑셀 받기
          </button>
        </>
      }
    >
      <div className="lk-sp-fgroup" data-guard-skip>
        <span className="lbl">현장</span>
        <select aria-label="현장" value={scope} disabled={!!fixedProjectId} onChange={(e) => setScope(e.target.value)}>
          <option value="all">전체 현장</option>
          <option value="active">진행 현장만</option>
          <option value="done">완료 현장만</option>
          <option value="office">사무실 (회사 경비)</option>
          {boot.projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <span className="lbl">기간</span>
        <PeriodPick value={period} onChange={setPeriod} today={boot.today} />
      </div>
    </Dlg>
  );
}

/* ───────── 지출 내역서 인쇄 ───────── */
export function spendDoc(rows: SpendRow[], title: string, opt: { byKind: boolean; hold: boolean; account: boolean }): PrintDoc {
  const line = (r: SpendRow) => [r.date.slice(0, 10), siteName(r), [kindLabel(r.kind), r.trade].filter(Boolean).join(' · '), r.payee, r.refund ? `(환불) ${r.item}` : r.item, methodLabel(r), ...(opt.account ? [r.account ?? ''] : []), r.paid ? '완료' : '대기', r.signed == null ? '–' : full(r.signed)];
  const head = ['날짜', '현장', '종류 · 공정', '거래처', '내역', '결제수단', ...(opt.account ? ['계좌'] : []), '결제', '금액'];
  const right = [head.length - 1];
  const sumOf = (list: SpendRow[]) => list.reduce((a, r) => a + (r.signed ?? 0), 0);
  const foot = (list: SpendRow[], label: string) => [label, ...Array(head.length - 3).fill(''), `${list.length}건`, full(sumOf(list))];
  const sections: PrintSection[] = opt.byKind
    ? EXPENSE_KINDS.map((k) => ({ k, list: rows.filter((r) => r.kind === k) }))
        .filter((x) => x.list.length)
        .map((x) => ({ heading: kindLabel(x.k), head, right, rows: x.list.map(line), foot: foot(x.list, '소계') }))
    : [{ heading: '지출 내역', head, right, rows: rows.map(line), foot: foot(rows, '합계') }];
  const etc = rows.filter((r) => !(EXPENSE_KINDS as readonly string[]).includes(r.kind));
  if (opt.byKind && etc.length) sections.push({ heading: '기타', head, right, rows: etc.map(line), foot: foot(etc, '소계') });
  if (opt.hold) {
    for (const key of ['tax33', 'employ09'] as const) {
      const list = rows.filter((r) => r.deduct === key);
      if (!list.length) continue;
      sections.push({
        heading: key === 'tax33' ? '원천징수(3.3%) 정리' : '일용직 고용보험(0.9%) 정리',
        note: key === 'tax33' ? '사업소득 지급분이에요. 다음 달 10일까지 신고 · 납부할 금액을 세무 담당과 확인하세요.' : '근로자 부담분만 계산했어요. 실제 신고 금액은 세무 담당과 확인하세요.',
        head: ['지급일', '받는 사람', '현장', '내역', '지급총액', '공제액', '실지급'],
        right: [4, 5, 6],
        rows: list.map((r) => [r.date.slice(0, 10), r.payee, siteName(r), r.item, full(r.amount), full(r.tax), full(r.net)]),
        foot: ['합계', '', '', `${list.length}건`, full(list.reduce((a, r) => a + (r.amount ?? 0), 0)), full(list.reduce((a, r) => a + (r.tax ?? 0), 0)), full(list.reduce((a, r) => a + (r.net ?? 0), 0))],
      });
    }
  }
  const wait = rows.filter((r) => !r.paid);
  return {
    title: '지출 내역서',
    sub: title,
    totals: [
      { label: '건수', value: `${rows.length}건` },
      { label: '합계', value: W(sumOf(rows)) },
      { label: '결제 완료', value: W(sumOf(rows.filter((r) => r.paid))) },
      { label: '결제 대기', value: `${W(sumOf(wait))} (${wait.length}건)` },
    ],
    sections,
    note: '금액은 부가세를 포함한 값이에요. 환불은 빼는 금액(−)으로 적었어요.',
  };
}
export function PrintPickDlg({ title, picked, fetchAll, fetchBase, today, onClose }: { title: string; picked: SpendRow[] | null; fetchAll: () => Promise<SpendRow[]>; fetchBase: () => Promise<SpendRow[]>; today: string; onClose: () => void }) {
  const [rows, setRows] = useState<SpendRow[] | null>(picked);
  /** 목록에서 걸어 둔 조건을 그대로 쓰는 중인지 */
  const [kept, setKept] = useState(true);
  const [period, setPeriod] = useState<Period>(() => periodInit(today));
  const [kinds, setKinds] = useState<string[]>([]);
  const [off, setOff] = useState<Set<string>>(new Set());
  const [byKind, setByKind] = useState(true);
  const [hold, setHold] = useState(true);
  const [account, setAccount] = useState(false);
  useEffect(() => {
    if (picked) return;
    fetchAll()
      .then(setRows)
      .catch((e: Error) => toast(e.message));
    // 창을 열 때 한 번만 가져온다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const clear = async () => {
    setPeriod(periodInit(today));
    setKinds([]);
    setOff(new Set());
    if (!kept) return;
    try {
      setRows(await fetchBase());
      setKept(false);
    } catch (e) {
      toast((e as Error).message);
    }
  };
  const kindOf = (r: SpendRow) => ((EXPENSE_KINDS as readonly string[]).includes(r.kind) ? r.kind : '기타');
  const { from, to } = periodRange(period, today);
  const shown = (rows ?? []).filter((r) => (!kinds.length || kinds.includes(kindOf(r))) && (!from || r.date.slice(0, 10) >= from) && (!to || r.date.slice(0, 10) <= to));
  const list = shown.filter((r) => !off.has(r.id));
  const holdCount = list.filter((r) => r.deduct).length;
  const name = [kept ? title : '모든 지출', period.mode === 'all' ? '' : periodLabel(period, today), kinds.map(kindLabel).join(' · ')].filter(Boolean).join(' · ');
  return (
    <Dlg
      wide
      title="지출 내역서 인쇄"
      sub={kept ? (picked ? `목록에서 고른 ${picked.length}건이에요.` : `${title} 조건에 맞는 지출이에요.`) : '목록에서 걸어 둔 조건을 풀고 모든 지출에서 골라요.'}
      onClose={onClose}
      foot={
        <>
          <span className="sm grow">{rows ? `${list.length}건 · ${W(list.reduce((a, r) => a + (r.signed ?? 0), 0))}` : '불러오는 중…'}</span>
          <button className="btn ghost" onClick={onClose}>
            취소
          </button>
          <button
            className="btn acc"
            disabled={!list.length}
            onClick={() => {
              openPrint(spendDoc(list, name, { byKind, hold, account }));
              onClose();
            }}
          >
            인쇄 화면 열기
          </button>
        </>
      }
    >
      <div className="lk-sp-bar" data-guard-skip>
        <PeriodPick value={period} onChange={setPeriod} today={today} />
        {[...EXPENSE_KINDS, '기타'].map((k) => (
          <button key={k} type="button" className={`chip ${kinds.includes(k) ? 'on' : ''}`} aria-pressed={kinds.includes(k)} onClick={() => setKinds((x) => (x.includes(k) ? x.filter((y) => y !== k) : [...x, k]))}>
            {kindLabel(k)}
          </button>
        ))}
        <span className="grow" />
        <button type="button" className="btn sm ghost" disabled={!kept && period.mode === 'all' && !kinds.length && !off.size} onClick={clear}>
          조건 모두 풀기
        </button>
      </div>
      <div className="lk-sp-fgroup" data-guard-skip>
        <Check checked={shown.length > 0 && list.length === shown.length} onChange={(v) => setOff(v ? new Set() : new Set(shown.map((r) => r.id)))}>
          보이는 {shown.length}건 모두 넣기
        </Check>
        <div className="lk-sp-mini lk-sp-scroll">
          {shown.map((r) => (
            <label key={r.id} className="it">
              <input
                type="checkbox"
                checked={!off.has(r.id)}
                onChange={() =>
                  setOff((s) => {
                    const n = new Set(s);
                    if (!n.delete(r.id)) n.add(r.id);
                    return n;
                  })
                }
              />
              <span className="d">{r.date.slice(5, 10).replace('-', '/')}</span>
              <span className="grow">
                <b>{r.item}</b>
                <small>{[siteName(r), kindLabel(r.kind), r.payee].filter(Boolean).join(' · ')}</small>
              </span>
              <b className="amt">{W(r.signed)}</b>
            </label>
          ))}
          {rows && !shown.length && <p className="empty">조건에 맞는 지출이 없어요.</p>}
        </div>
      </div>
      <div className="lk-sp-fgroup">
        <Check checked={byKind} onChange={setByKind}>
          종류별로 나눠 소계 넣기 (자재비 · 인건비 · 외주비 · 경비)
        </Check>
        <Check checked={hold} onChange={setHold}>
          원천징수(3.3%) · 고용보험(0.9%) 정리 붙이기{holdCount ? ` · ${holdCount}건` : ' · 해당 건 없음'}
        </Check>
        <Check checked={account} onChange={setAccount}>
          계좌 칸 넣기 (이체할 때 보려고)
        </Check>
      </div>
    </Dlg>
  );
}

/* ───────── 자재 가격 추적 ───────── */
interface PriceItem {
  name: string;
  unit: string;
  count: number;
  avg: number;
  min: number;
  max: number;
  last: { date: string; cost: number; qty: number; vendor: string };
  vendors: { vendor: string; last: number; lastDate: string; avg: number; min: number; count: number }[];
  trend: { date: string; cost: number; qty: number; vendor: string }[];
}
export function PricesDlg({ canWrite, onClose }: { canWrite: boolean; onClose: () => void }) {
  const [data, setData] = useState<{ alias: Record<string, string>; items: PriceItem[] } | null>(null);
  const [q, setQ] = useState('');
  const [pick, setPick] = useState<string | null>(null);
  const [merge, setMerge] = useState('');
  useEffect(() => {
    api<typeof data>('spend/prices')
      .then(setData)
      .catch((e: Error) => toast(e.message));
  }, []);
  const items = useMemo(() => (data?.items ?? []).filter((i) => !q.trim() || i.name.toLowerCase().includes(q.trim().toLowerCase())), [data, q]);
  const it = items.find((i) => i.name === pick) ?? null;
  const top = it ? Math.max(...it.trend.map((t) => t.cost)) : 0;
  const doMerge = async () => {
    if (!it || !merge) return;
    if (!confirm(`‘${it.name}’을 ‘${merge}’과 같은 자재로 합칠까요? 지출 기록은 그대로 두고 가격 추적에서만 한 이름으로 모아요.`)) return;
    try {
      setData(await api<typeof data>('spend/prices/alias', { method: 'PUT', body: { from: it.name, to: merge } }));
      setPick(merge);
      setMerge('');
      toast('합쳤어요.');
    } catch (e) {
      toast((e as Error).message);
    }
  };
  return (
    <Dlg wide title="자재 가격 추적" sub="지출에 적은 품목(영수증 읽기 · 상세 내역 · 견적 발주)의 단가를 모아 자재상별로 견줘요. 부가세 포함가 기준이에요." onClose={onClose}>
      <label className="lk-find lk-sp-search wide" data-guard-skip>
        <Icon name="search" size={16} />
        <input value={q} aria-label="자재 찾기" placeholder="자재 이름으로 찾기" onChange={(e) => setQ(e.target.value)} />
      </label>
      {!data ? (
        <p className="empty">불러오는 중…</p>
      ) : items.length === 0 ? (
        <p className="empty">{q ? '찾는 자재가 없어요.' : '아직 품목이 적힌 지출이 없어요. 영수증을 올리거나 상세 내역에 품목을 적으면 여기에 쌓여요.'}</p>
      ) : (
        <div className="lk-sp-price">
          <div className="lk-sp-rows list">
            {items.map((i) => (
              <button key={i.name} type="button" className={`lk-sp-pickrow ${pick === i.name ? 'on' : ''}`} onClick={() => (setPick(i.name), setMerge(''))}>
                <span className="grow">
                  <b>{i.name}</b>
                  <small>
                    {i.count}번 · 자재상 {i.vendors.length}곳 · 최근 {i.last.date.slice(5).replace('-', '/')}
                  </small>
                </span>
                <span className="amt">
                  <b>{full(i.last.cost)}</b>
                  <small>원 / {i.unit}</small>
                </span>
              </button>
            ))}
          </div>
          {it ? (
            <div className="det">
              <h3>{it.name}</h3>
              <div className="lk-sp-stats three">
                <div className="lk-sp-stat">
                  <span className="l">가장 쌌을 때</span>
                  <b className="v">{W(it.min)}</b>
                </div>
                <div className="lk-sp-stat">
                  <span className="l">평균</span>
                  <b className="v">{W(it.avg)}</b>
                </div>
                <div className="lk-sp-stat">
                  <span className="l">가장 비쌌을 때</span>
                  <b className="v">{W(it.max)}</b>
                </div>
              </div>
              <h4>자재상 비교</h4>
              <div className="lk-sp-rows">
                {it.vendors.map((v, i) => (
                  <div key={v.vendor} className="lk-sp-pickrow">
                    <span className="grow">
                      <b>
                        {v.vendor}
                        {i === 0 && it.vendors.length > 1 && <span className="tag grn">최근 가장 쌈</span>}
                      </b>
                      <small>
                        {v.count}번 · 평균 {full(v.avg)}원 · 최근 {v.lastDate.slice(5).replace('-', '/')}
                      </small>
                    </span>
                    <b>{W(v.last)}</b>
                  </div>
                ))}
              </div>
              <h4>단가 추이 · 최근 {it.trend.length}번</h4>
              <div className="lk-sp-trend" role="img" aria-label={`단가 추이 ${it.trend.map((t) => t.cost).join(', ')}`}>
                {it.trend.map((t, i) => (
                  <span key={i} title={`${t.date} · ${t.vendor} · ${full(t.cost)}원`}>
                    <i style={{ height: `${Math.max(8, Math.round((t.cost / top) * 100))}%` }} />
                    <small>{t.date.slice(5).replace('-', '/')}</small>
                  </span>
                ))}
              </div>
              {canWrite && items.length > 1 && (
                <div className="row" data-guard-skip>
                  <span className="sm mut">이름이 다르게 적힌 같은 자재라면</span>
                  <select aria-label="합칠 자재" value={merge} onChange={(e) => setMerge(e.target.value)} style={{ width: 'auto', flex: 1 }}>
                    <option value="">합칠 자재 고르기</option>
                    {(data?.items ?? [])
                      .filter((i) => i.name !== it.name)
                      .map((i) => (
                        <option key={i.name}>{i.name}</option>
                      ))}
                  </select>
                  <button type="button" className="btn sm" disabled={!merge} onClick={doMerge}>
                    이름 합치기
                  </button>
                </div>
              )}
            </div>
          ) : (
            <p className="det empty">왼쪽에서 자재를 고르면 자재상별 가격과 추이를 보여 줘요.</p>
          )}
        </div>
      )}
    </Dlg>
  );
}

export { KindTag };
