'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EXPENSE_KINDS, PAY_TYPES, SPEND_DEDUCT, SPEND_METHODS, SPEND_ROUNDS, SPEND_VAT, SPEND_VAT_KEYS, spendDeduct, type SpendDeductKey } from '@the-besir/shared';
import { Icon, toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { useCompany } from './company-trades';
import { TradeManager } from './board-dialogs';
import {PurchasePicker} from './staff-requests';
import { DateInput } from './date-field';
import { SidePanel } from './side-panel';
import { full, readDoc, uploadDoc } from './interior';
import { Check, Dlg, MoneyInput, W, amountOf, isDone, kindLabel, payTypeLabel, pickFiles, useOutside, type Boot, type BootProject, type BootVendor, type SpendLineV, type SpendRow, type SpendWorkerV } from './spend-lib';

export type SpendTool = 'recurring' | 'excel' | 'cards' | 'paySchedule' | 'invoice';
type Receipt = { example: boolean; source: string; date: string; amount: number; payee: string; account: string; kind: string; trade: string; item: string; vatType: string; method: string; lines: { name: string; spec?: string | null; qty: number; unit: string; cost: number }[] };
interface Multi {
  key: number;
  projectId: string;
  trade: string;
  amount: string;
  item: string;
  isPrivate: boolean;
}
interface Round {
  key: number;
  label: string;
  date: string;
  amount: string;
  memo: string;
}

let seq = 1;
const OFFICE = '__office';

/** 거래처의 지급 형태에서 공제 방식을 읽는다 */
export const deductOf = (payType: string | null | undefined): SpendDeductKey | null =>
  !payType ? null : payType === 'FREELANCE' ? 'tax33' : payType === 'DAILY' ? 'employ09' : payType in PAY_TYPES ? null : /3\.3|사업소득|프리/.test(payType) ? 'tax33' : /일용|고용|0\.9/.test(payType) ? 'employ09' : null;
/** 지급 형태에 맞는 부가세 구분. 사업자는 포함, 현금거래는 부가세 별도가, 사람에게 주는 인건비는 없음 */
const vatOf = (payType: string | null | undefined) => (payType === 'BIZ' ? '포함' : payType === 'CASH' ? '현금거래' : deductOf(payType) || payType === 'STAFF' ? '없음' : '');
/** 등록해 둔 단가에서 숫자만 */
const priceOf = (v: BootVendor) => Number((v.unitPrice ?? '').replace(/[^\d]/g, '')) || 0;
/** 업체를 고르면 지출에 그대로 옮길 값 (공제 · 부가세 · 결제수단). 새로 적는 카드와 고치는 창이 같이 쓴다 */
export function vendorFill(v: BootVendor, cards: Boot['cards']) {
  const d = deductOf(v.payType);
  const def = cards.find((c) => c.active && c.isDefault);
  return { deductType: d, bear: !!d && v.taxOnUs, vatType: vatOf(v.payType), method: v.payMethod === '카드' && def ? `card:${def.label}` : v.payMethod, price: priceOf(v) };
}

/**
 * 지출 추가. 목록 옆 패널에서 연다. 자주 쓰는 칸만 먼저 보이고 나머지는 '더 적기'에 접어 둔다.
 * 영수증을 올리면 AI 로 읽어서 칸을 채우고, 나눠서 등록으로 여러 줄 · 회차를 한 번에 넣는다.
 */
export function SpendForm({
  boot,
  fixedProjectId,
  quick,
  onSaved,
  hidden,
  onOpen,
  onClose,
  onBoot,
}: {
  boot: Boot;
  /** 현장 상세 안이면 그 현장으로 고정해 시작한다 */
  fixedProjectId?: string;
  /** 빠른추가로 고른 영수증 */
  quick?: File[];
  onSaved: (rows: SpendRow[]) => void;
  /** 방금 넣은 지출이 지금 목록 조건에 안 맞아 보이지 않는다 */
  hidden?: boolean;
  /** 방금 넣은 지출 열기 */
  onOpen: (id: string) => void;
  onClose: () => void;
  onBoot: (b: Boot) => void;
}) {
  const active = useMemo(() => boot.projects.filter((p) => !isDone(p.status)), [boot.projects]);
  // 현장 화면에서 열었거나 진행 현장이 하나뿐일 때만 미리 고른다. 여럿이면 엉뚱한 현장에 붙지 않게 직접 고른다
  const firstProject = fixedProjectId ?? (active.length === 1 ? active[0].id : '');
  const defCard = boot.cards.find((c) => c.active && c.isDefault);
  const blank = useCallback(
    () => ({
      kind: '',
      company: false,
      date: boot.today,
      usedOn: '',
      projectId: firstProject,
      trade: '',
      amount: '',
      item: '',
      payeeKind: 'PARTNER' as 'PARTNER' | 'SUPPLIER',
      payee: '',
      vendorId: null as string | null,
      register: false,
      account: '',
      method: '',
      vatType: '',
      memo: '',
      refund: false,
      points: '',
      invoiceOn: false,
      isPrivate: false,
      paid: false,
      deduct: false,
      deductType: 'tax33' as SpendDeductKey,
      bear: false,
      remember: false,
    }),
    [boot.today, firstProject],
  );
  const [f, setF] = useState(blank);
  const [more, setMore] = useState(false);
  /** 방금 넣은 지출. 어디로 갔는지 알려 주고 바로 열 수 있게 */
  const [made, setMade] = useState<SpendRow[]>([]);
  const [showDone, setShowDone] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [lines, setLines] = useState<SpendLineV[]>([]);
  const [linesOpen, setLinesOpen] = useState(false);
  const [workers, setWorkers] = useState<SpendWorkerV[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const [newSite, setNewSite] = useState(false);
  const [attend, setAttend] = useState(false);
  // 나눠서 등록
  const [mode, setMode] = useState<'one' | 'rows' | 'rounds'>('one');
  const [total, setTotal] = useState('');
  const [rows, setRows] = useState<Multi[]>([]);
  const [rounds, setRounds] = useState<Round[]>([]);
  const card = useRef<HTMLDivElement>(null);
  const fileIn = useRef<HTMLInputElement>(null);
  const attachIn = useRef<HTMLInputElement>(null);

  const set = <K extends keyof ReturnType<typeof blank>>(k: K, v: ReturnType<typeof blank>[K]) => setF((x) => ({ ...x, [k]: v }));
  const noTrade = f.company || f.kind === '경비';
  const project = boot.projects.find((p) => p.id === f.projectId) ?? null;
  const vendor = boot.vendors.find((v) => v.id === f.vendorId) ?? null;

  /** 영수증을 읽어 칸을 채운다 */
  const read = useCallback(
    async (list: File[]) => {
      const ok = pickFiles(list);
      if (!ok.length) return;
      setFiles((x) => [...x, ...ok]);
      try {
        setBusy('영수증을 읽고 있어요');
        const r = await readDoc<Receipt>(ok[0], 'spend/receipt/read');
        setReceipt(r);
        const known = boot.vendors.find((v) => v.name === r.payee);
        const mem = boot.memory[known?.id ?? r.payee];
        setF((x) => ({
          ...x,
          kind: x.kind || mem?.kind || r.kind,
          date: r.date,
          amount: full(r.amount),
          item: x.item || r.item,
          trade: x.trade || mem?.trade || r.trade,
          payee: r.payee,
          payeeKind: 'SUPPLIER',
          vendorId: known?.id ?? null,
          account: r.account,
          vatType: r.vatType,
          method: r.method,
        }));
        setMore(true);
        // 읽어서 채운 것도 적은 것으로 본다. 저장하지 않고 나가면 묻는다
        card.current?.dispatchEvent(new Event('change', { bubbles: true }));
        // 내역 칸에 규격 칸이 없어 품명 뒤에 붙인다 (석고보드 9.5T). 자재 가격 추적도 규격까지 갈라 본다
        setLines(r.lines.map((l, i) => ({ ref: `m:${i}`, name: l.spec ? `${l.name} ${l.spec}` : l.name, spec: null, unit: l.unit, qty: l.qty, cost: l.cost })));
      } catch (e) {
        toast((e as Error).message);
      } finally {
        setBusy(null);
      }
    },
    [boot.vendors, boot.memory],
  );
  useEffect(() => {
    if (quick?.length) void read(quick);
    // 빠른추가로 받은 파일은 처음 한 번만 읽는다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // 붙여넣기(Ctrl+V): 다른 창이 떠 있지 않고 글자 칸에 글을 붙이는 중이 아닐 때
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const fs = [...(e.clipboardData?.files ?? [])];
      if (!fs.length) return;
      const top = [...document.querySelectorAll('.modal.show')].pop();
      if (top && !top.contains(card.current)) return;
      e.preventDefault();
      void read(fs);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [read]);

  const pickVendor = (v: BootVendor) => {
    const auto = vendorFill(v, boot.cards);
    const mem = boot.memory[v.id];
    const labor = (kind: string) => kind === '인건';
    setF((x) => ({
      ...x,
      payee: v.name,
      vendorId: v.id,
      register: false,
      account: v.account ?? x.account,
      trade: x.trade || mem?.trade || (noTrade ? '' : v.trade),
      kind: x.kind || mem?.kind || (v.kind === 'PARTNER' ? '인건' : '자재'),
      // 공제는 고른 사람을 따른다. 앞 사람의 공제가 남지 않게 끄는 것도 함께 한다
      deduct: !!auto.deductType,
      deductType: auto.deductType ?? x.deductType,
      bear: auto.bear,
      vatType: auto.vatType || x.vatType,
      method: auto.method || x.method,
      // 등록해 둔 일당 · 단가를 금액에 먼저 넣는다 (적어 둔 금액은 건드리지 않는다)
      amount: x.amount || (auto.price && labor(x.kind || mem?.kind || (v.kind === 'PARTNER' ? '인건' : '자재')) ? full(auto.price) : ''),
    }));
  };
  const typePayee = (name: string) => {
    const mem = boot.memory[name.trim()];
    setF((x) => ({ ...x, payee: name, vendorId: null, ...(mem ? { trade: x.trade || mem.trade, kind: x.kind || mem.kind } : {}) }));
  };

  const amount = amountOf(f.amount);
  const ded = f.kind === '인건' && f.deduct && amount > 0 ? spendDeduct(amount, f.deductType, f.bear) : null;
  const rowsSum = rows.reduce((a, r) => a + amountOf(r.amount), 0);
  const roundsSum = rounds.reduce((a, r) => a + amountOf(r.amount), 0);
  const totalN = amountOf(total);

  const startMulti = () => {
    setMode('rows');
    setRows([{ key: seq++, projectId: f.company ? OFFICE : f.projectId, trade: f.trade, amount: f.amount, item: '', isPrivate: f.isPrivate }]);
    setTotal('');
  };
  const startRounds = () => {
    setMode('rounds');
    const t = amountOf(total) || amount;
    const parts = [0.3, 0.4, 0.3].map((r) => Math.floor((t * r) / 1000) * 1000);
    if (t) parts[2] += t - parts.reduce((a, b) => a + b, 0);
    setRounds(SPEND_ROUNDS.map((label, i) => ({ key: seq++, label, date: f.date, amount: t ? full(parts[i]) : '', memo: '' })));
    if (!total && amount) setTotal(full(amount));
  };

  const common = () => ({
    kind: f.kind,
    company: f.company,
    projectId: f.company ? null : f.projectId || null,
    date: f.date || boot.today,
    usedOn: boot.opts.paySchedule ? f.usedOn || null : undefined,
    trade: noTrade ? '' : f.trade,
    vendorId: f.vendorId,
    payeeName: f.vendorId ? null : f.payee.trim() || null,
    registerAs: !f.vendorId && f.payee.trim() && f.register ? f.payeeKind : undefined,
    account: f.account.trim() || null,
    item: f.item.trim(),
    method: f.method.startsWith('card:') ? '카드' : f.method || null,
    cardAlias: f.method.startsWith('card:') ? f.method.slice(5) : null,
    vatType: f.vatType || null,
    memo: f.memo.trim() || null,
    refund: f.refund,
    points: amountOf(f.points) || null,
    invoiceOn: f.invoiceOn,
    isPrivate: f.isPrivate,
    paid: f.paid,
    deduct: f.kind === '인건' && f.deduct ? f.deductType : null,
    bear: f.kind === '인건' && f.deduct ? f.bear : false,
    remember: f.remember,
    src: receipt ? 'receipt' : 'manual',
  });

  const save = async () => {
    if (!f.kind) return toast('종류를 선택하세요.');
    if (!f.company && !f.projectId && mode === 'one') return toast('현장을 골라 주세요.');
    try {
      let out: SpendRow[];
      if (mode === 'one') {
        if (!amount) return toast('금액을 넣어 주세요.');
        setBusy('저장 중…');
        const up: { fileId: string; kind: string }[] = [];
        for (const x of files) {
          setBusy(`첨부 올리는 중 ${up.length + 1}/${files.length}`);
          up.push({ fileId: await uploadDoc(x), kind: x.type === 'application/pdf' ? '세금계산서' : '영수증' });
        }
        const e = await api<SpendRow>('spend', {
          body: {
            ...common(),
            amount,
            lines: lines.length ? lines.map((l) => ({ name: l.name, qty: l.qty, unit: l.unit, cost: l.cost ?? 0 })) : undefined,
            workers: workers.length ? workers.map((w) => ({ ...w, account: w.account ?? undefined })) : undefined,
            files: up,
          },
        });
        out = [e];
      } else {
        const list = mode === 'rows' ? rows.filter((r) => amountOf(r.amount) > 0) : [];
        const rs = mode === 'rounds' ? rounds.filter((r) => amountOf(r.amount) > 0) : [];
        if (mode === 'rows' && !list.length) return toast('금액을 넣은 줄이 없어요.');
        if (mode === 'rounds' && rs.length < 2) return toast('회차는 둘 이상으로 나눠요.');
        if (mode === 'rows' && list.some((r) => !r.projectId)) return toast('현장을 고르지 않은 줄이 있어요.');
        const sum = mode === 'rows' ? rowsSum : roundsSum;
        if (totalN && totalN !== sum && !confirm(`명세서 총액 ${W(totalN)}과 아래 합계 ${W(sum)}이 달라요. 그대로 등록할까요?`)) return;
        setBusy('저장 중…');
        out = await api<SpendRow[]>('spend/bulk', {
          body: {
            common: { ...common(), amount: undefined },
            rows: list.length ? list.map((r) => ({ projectId: r.projectId === OFFICE ? null : r.projectId, company: r.projectId === OFFICE, trade: r.trade, amount: amountOf(r.amount), item: r.item.trim() || undefined, isPrivate: r.isPrivate })) : undefined,
            rounds: rs.length ? rs.map((r) => ({ label: r.label.trim() || '회차', date: r.date || boot.today, amount: amountOf(r.amount), memo: r.memo.trim() || undefined })) : undefined,
          },
        });
        if (files.length && out[0]) {
          const up: { fileId: string; kind: string }[] = [];
          for (const x of files) up.push({ fileId: await uploadDoc(x), kind: x.type === 'application/pdf' ? '세금계산서' : '영수증' });
          await api(`expenses/${out[0].id}/files`, { body: { files: up } });
        }
      }
      // 다음 입력이 빠르게: 날짜 · 현장 · 종류는 남긴다
      setF((x) => ({ ...blank(), kind: x.kind, company: x.company, date: x.date, projectId: x.projectId, payeeKind: x.payeeKind, paid: x.paid }));
      setFiles([]);
      setReceipt(null);
      setLines([]);
      setWorkers([]);
      setMode('one');
      setRows([]);
      setRounds([]);
      setTotal('');
      setMore(false);
      setMade(out);
      card.current?.closest('.bd')?.scrollTo({ top: 0 });
      onSaved(out);
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const siteOptions = (value: string, onChange: (v: string) => void, withOffice: boolean, label = '현장') => (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => {
        const v = e.target.value;
        if (v === '__done') return setShowDone((x) => !x);
        if (v === '__new') return setNewSite(true);
        onChange(v);
      }}
    >
      {!value && <option value="">현장 선택</option>}
      {withOffice && <option value={OFFICE}>사무실 (공용경비)</option>}
      {(showDone ? boot.projects : boot.projects.filter((p) => !isDone(p.status) || p.id === value)).map((p) => (
        <option key={p.id} value={p.id}>
          {p.name}
          {isDone(p.status) ? ' · 완료' : ''}
        </option>
      ))}
      <option value="__done">{showDone ? '− 완료 현장 숨기기' : '+ 완료 현장 보기'}</option>
      {boot.canAddProject && <option value="__new">+ 새 현장 등록</option>}
    </select>
  );

  const payeeBlock = (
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
            <button key={k} type="button" className={f.payeeKind === k ? 'on' : ''} onClick={() => setF((x) => ({ ...x, payeeKind: k, vendorId: x.vendorId && boot.vendors.find((v) => v.id === x.vendorId)?.kind === k ? x.vendorId : null }))}>
              {l}
            </button>
          ))}
        </div>
        <PayeeInput vendors={boot.vendors} kind={f.payeeKind} value={f.payee} vendorId={f.vendorId} onType={typePayee} onPick={pickVendor} />
      </div>
      {f.payee.trim() && !f.vendorId && (
        <Check checked={f.register} onChange={(v) => set('register', v)}>
          등록 안 된 이름이에요. {f.payeeKind === 'PARTNER' ? '협력팀으로' : '거래처로'} 같이 등록
        </Check>
      )}
      {vendor && (vendor.unitPrice || vendor.payType) && (
        <span className="xs mut">
          {priceOf(vendor) ? `단가 ${W(priceOf(vendor))} / ${vendor.unit}` : ''}
          {vendor.unitPrice && vendor.payType ? ' · ' : ''}
          {vendor.payType ? payTypeLabel(vendor.payType) : ''}
        </span>
      )}
    </div>
  );
  const methodBlock = (
    <>
      <div className="lk-sp-f grow3">
        <label>계좌</label>
        <input value={f.account} placeholder="은행 계좌번호 예금주" onChange={(e) => set('account', e.target.value)} />
      </div>
      <div className="lk-sp-f">
        <label>결제수단</label>
        <select value={f.method} onChange={(e) => set('method', e.target.value === '카드' && defCard && !f.method.startsWith('card:') ? `card:${defCard.label}` : e.target.value)}>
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
      <div className="lk-sp-f grow2">
        <label>메모 (선택)</label>
        <input value={f.memo} onChange={(e) => set('memo', e.target.value)} />
      </div>
    </>
  );

  // 접어 둔 칸에 채워진 것이 있으면 이름으로 알려 준다
  const filled = [f.account && '계좌', f.method && f.method.replace('card:', '카드 '), f.vatType && `부가세 ${f.vatType}`, f.memo && '메모', f.refund && '환불', amountOf(f.points) > 0 && '포인트', f.invoiceOn && '계산서 받음', mode === 'one' && f.isPrivate && '비공개'].filter(Boolean).join(' · ');

  return (
    <SidePanel
      label="지출 추가"
      onClose={onClose}
      footer={
        <div className="lk-sp-ftadd">
          <span className="seg" role="group" aria-label="결제 상태" title="이미 나간 돈이면 [완료]로 두세요. 저장 뒤에도 바꿀 수 있어요">
            <button type="button" className={!f.paid ? 'on' : ''} onClick={() => set('paid', false)}>
              결제 대기
            </button>
            <button type="button" className={f.paid ? 'on' : ''} disabled={!boot.canSeeCost} onClick={() => set('paid', true)}>
              완료
            </button>
          </span>
          <button type="button" className="btn acc" disabled={!!busy} onClick={save}>
            {busy ?? (mode === 'rows' ? `${rows.filter((r) => amountOf(r.amount) > 0).length}건 추가` : mode === 'rounds' ? `${rounds.filter((r) => amountOf(r.amount) > 0).length}회차 추가` : '추가')}
          </button>
        </div>
      }
    >
    <div className={`lk-sp-form ${mode !== 'one' ? 'multi' : ''}`} ref={card}>
      <h2>지출 추가</h2>
      {made.length > 0 && (
        <div className="now ok" role="status">
          <b>
            <Icon name="check" size={16} />
            {made.length > 1 ? `${made.length}건을 추가했어요` : `${made[0].item} ${W(made[0].amount)}을 추가했어요`}
          </b>
          <p>{made[0].paid ? '결제 완료' : '결제 대기'}로 넣었어요. {hidden ? '지금 목록 조건에는 맞지 않아 안 보여요.' : '이어서 다음 지출을 적을 수 있어요.'}</p>
          <div className="row">
            <button type="button" className="btn sm" data-leave onClick={() => onOpen(made[0].id)}>
              넣은 지출 보기
            </button>
          </div>
        </div>
      )}
      {mode==='one'&&<PurchasePicker onPick={p=>{if((f.item||f.amount)&&!confirm('작성 중인 내역과 금액을 승인받은 구매로 바꿀까요?'))return;setF(x=>({...x,item:p.item,amount:full(p.amount),date:p.date}))}}/>}
      {/* 1. 영수증 올리는 자리 */}
      <div
        className={`lk-sp-drop ${drag ? 'over' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          void read([...e.dataTransfer.files]);
        }}
      >
        <Icon name="camera" size={20} />
        <span className="grow">
          <b>영수증을 올리면 읽어서 채워요</b>
          <small>붙여넣기(Ctrl+V)하거나 끌어다 놓아도 돼요</small>
        </span>
        <button type="button" className="btn sm" onClick={() => fileIn.current?.click()}>
          앨범 · 파일
        </button>
        <input ref={fileIn} type="file" accept="image/*,application/pdf" multiple hidden onChange={(e) => (void read([...(e.target.files ?? [])]), (e.target.value = ''))} />
      </div>
      {receipt && (
        <div className="lk-sp-read">
          <div className="row wrap">
            <span className="tag acc">AI 읽기</span>
            <b className="sm">읽은 값으로 채웠어요. 맞는지 보고 고쳐 주세요.</b>
            <span className="grow" />
            <button type="button" className="btn xs ghost" onClick={() => setReceipt(null)}>
              알림 접기
            </button>
          </div>
          <p className="xs mut">AI 가 읽은 값이라 틀릴 수 있어요. 올린 파일({receipt.source})은 이 지출에 영수증으로 붙어요.</p>
          <div className="row wrap">
            {lines.length > 0 && (
              <button type="button" className="btn xs" onClick={() => setLinesOpen((x) => !x)}>
                자재 품목 {lines.length}건 인식 · {linesOpen ? '접기' : '펼쳐서 고치기'}
              </button>
            )}
            {f.account && !f.vendorId && <span className="xs mut">읽은 계좌는 새 거래처로 등록할 때 함께 저장돼요.</span>}
            <Check checked={f.remember} onChange={(v) => set('remember', v)}>
              이 양식을 기억 (다음부터 공정 · 종류 자동 입력)
            </Check>
          </div>
          {linesOpen && <LineEditor lines={lines} onChange={setLines} />}
          {lines.length > 0 && <p className="xs mut">품목은 저장하면 자재 가격 추적에 쌓여요.</p>}
        </div>
      )}

      {/* 2. 종류 */}
      <div className="lk-sp-kinds">
        <div className="lk-sp-kindseg" role="radiogroup" aria-label="종류">
          {EXPENSE_KINDS.map((k) => (
            <button key={k} type="button" role="radio" aria-checked={!f.company && f.kind === k} className={!f.company && f.kind === k ? 'on' : ''} onClick={() => setF((x) => ({ ...x, kind: k, company: false }))}>
              {kindLabel(k)}
            </button>
          ))}
          {boot.canWrite && (
          <button type="button" role="radio" aria-checked={f.company} className={`co ${f.company ? 'on' : ''}`} onClick={() => setF((x) => ({ ...x, company: true, kind: '경비' }))}>
            회사 경비
            <small>현장 없이</small>
          </button>
          )}
        </div>
        {mode !== 'one' && (
          <span className="row">
            <span className="tag acc">나눠서 등록 중</span>
            <button type="button" className="btn sm ghost" onClick={() => setMode('one')}>
              한 건으로 돌아가기
            </button>
          </span>
        )}
      </div>
      {f.company && <p className="lk-sp-hint">사무실 월세 · 통신비 · 식대처럼 현장에 붙지 않는 돈이에요. 현장은 사무실(공용경비), 공정은 없음으로 들어가요.</p>}

      {f.kind === '인건' && mode === 'one' && (
        <div className="lk-sp-labor">
          <Check checked={f.deduct} onChange={(v) => set('deduct', v)}>
            인건비 공제
          </Check>
          {f.deduct && (
            <>
              <select aria-label="공제 방식" value={f.deductType} onChange={(e) => set('deductType', e.target.value as SpendDeductKey)}>
                {(Object.keys(SPEND_DEDUCT) as SpendDeductKey[]).map((k) => (
                  <option key={k} value={k}>
                    {SPEND_DEDUCT[k].label}
                  </option>
                ))}
              </select>
              <Check checked={f.bear} onChange={(v) => set('bear', v)}>
                세금 우리 부담 (공제분만큼 올려 지급)
              </Check>
            </>
          )}
          <span className="grow" />
          {boot.canSeeCost && !f.company && f.projectId && (
            <button type="button" className="btn sm" onClick={() => setAttend(true)}>
              현장 출근부에서 가져오기
            </button>
          )}
          {ded && (
            <p className="xs mut w100">
              지급총액 {W(ded.gross)} · {SPEND_DEDUCT[f.deductType].label} {W(ded.tax)} · 실지급 <b>{W(ded.net)}</b>
            </p>
          )}
          {workers.length > 0 && (
            <div className="lk-sp-workers w100">
              {workers.map((w, i) => (
                <span key={i} className="chip">
                  {w.name} {w.days}일 × {full(w.rate)}
                  <button type="button" aria-label={`${w.name} 빼기`} onClick={() => setWorkers((x) => x.filter((_, j) => j !== i))}>
                    <Icon name="x" size={12} />
                  </button>
                </span>
              ))}
              <span className="xs mut">작업자 {workers.length}명을 한 건으로 정산해요.</span>
            </div>
          )}
        </div>
      )}

      {/* 3. 한 건 */}
      {mode === 'one' ? (
        <>
          <div className="lk-sp-fields">
            <div className="lk-sp-f">
              <label>날짜</label>
              <DateInput aria-label="날짜" value={f.date} onChange={(e) => set('date', e.target.value)} />
            </div>
            {boot.opts.paySchedule && (
              <div className="lk-sp-f">
                <label>사용일</label>
                <DateInput aria-label="사용일" value={f.usedOn} onChange={(e) => set('usedOn', e.target.value)} />
              </div>
            )}
            <div className="lk-sp-f grow2">
              <label>현장</label>
              {f.company ? <input value="사무실 (공용경비)" disabled /> : siteOptions(f.projectId, (v) => set('projectId', v), false)}
            </div>
            <div className="lk-sp-f">
              <label>공정</label>
              {noTrade ? <input value="공정 없음" disabled /> : <TradePick boot={boot} project={project} value={f.trade} onChange={(v) => set('trade', v)} onBoot={onBoot} />}
            </div>
            <div className="lk-sp-f">
              <label>
                금액{f.refund ? ' (환불 · 양수로)' : ''}
                {f.kind === '인건' && f.deduct ? (f.bear ? ' · 실지급' : ' · 지급총액') : ''}
              </label>
              <MoneyInput value={f.amount} onChange={(v) => set('amount', v)} ariaLabel="금액" calc />
            </div>
            <div className="lk-sp-f grow3">
              <label>내역</label>
              <input value={f.item} placeholder={f.company ? '예: 사무실 월세 · 통신비 · 식대' : '예: 강마루 20평 · 목공 3일'} onChange={(e) => set('item', e.target.value)} />
            </div>
          </div>
          <div className="lk-sp-fields">
            {payeeBlock}
          </div>
        </>
      ) : (
        <>
          <div className="lk-sp-fields">
            <div className="lk-sp-f">
              <label>날짜</label>
              <DateInput aria-label="날짜" value={f.date} onChange={(e) => set('date', e.target.value)} />
            </div>
            <div className="lk-sp-f">
              <label>명세서 총액 (비워도 돼요)</label>
              <MoneyInput value={total} onChange={setTotal} ariaLabel="명세서 총액" calc />
            </div>
            <div className="lk-sp-f grow3">
              <label>내역 (공통)</label>
              <input value={f.item} placeholder="예: 12월 2주 자재 일괄" onChange={(e) => set('item', e.target.value)} />
            </div>
            {payeeBlock}
          </div>
          {boot.opts.paySchedule && (
            <div className="seg lk-sp-modeseg" role="group" aria-label="나누는 방법">
              <button type="button" className={mode === 'rows' ? 'on' : ''} onClick={() => (mode === 'rows' ? null : startMulti())}>
                여러 줄로
              </button>
              <button type="button" className={mode === 'rounds' ? 'on' : ''} onClick={() => (mode === 'rounds' ? null : startRounds())}>
                회차로 (선금 · 중도금 · 잔금)
              </button>
            </div>
          )}
          {mode === 'rows' ? (
            <div className="lk-sp-multi">
              <p className="lk-sp-hint">한 줄이 지출 1건이에요. 같은 현장도 여러 줄 등록할 수 있고, 비슷한 줄은 복제해서 고치세요.</p>
              {rows.map((r, i) => {
                const office = r.projectId === OFFICE;
                const up = (p: Partial<Multi>) => setRows((x) => x.map((y) => (y.key === r.key ? { ...y, ...p } : y)));
                return (
                  <div key={r.key} className="lk-sp-mrow">
                    <span className="n">{i + 1}</span>
                    {siteOptions(r.projectId, (v) => up({ projectId: v }), true, `${i + 1}번째 줄 현장`)}
                    {office || f.kind === '경비' ? <input value="공정 없음" disabled aria-label="공정" /> : <TradePick boot={boot} project={boot.projects.find((p) => p.id === r.projectId) ?? null} value={r.trade} onChange={(v) => up({ trade: v })} onBoot={onBoot} />}
                    <MoneyInput value={r.amount} onChange={(v) => up({ amount: v })} ariaLabel={`${i + 1}번째 줄 금액`} placeholder="금액" />
                    <input value={r.item} aria-label={`${i + 1}번째 줄 내역 · 메모`} placeholder="내역 · 메모" onChange={(e) => up({ item: e.target.value })} />
                    <button type="button" className={`btn sm ${r.isPrivate ? 'on' : 'ghost'}`} aria-pressed={r.isPrivate} title="비공개" onClick={() => up({ isPrivate: !r.isPrivate })}>
                      <Icon name="lock" size={16} />
                    </button>
                    <button type="button" className="btn sm ghost" onClick={() => setRows((x) => [...x.slice(0, i + 1), { ...r, key: seq++ }, ...x.slice(i + 1)])}>
                      복제
                    </button>
                    <button type="button" className="btn sm ghost" aria-label="줄 지우기" disabled={rows.length < 2} onClick={() => setRows((x) => x.filter((y) => y.key !== r.key))}>
                      <Icon name="x" size={16} />
                    </button>
                  </div>
                );
              })}
              <div className="row wrap">
                <button type="button" className="btn sm" onClick={() => setRows((x) => [...x, { key: seq++, projectId: x[x.length - 1]?.projectId ?? f.projectId, trade: '', amount: '', item: '', isPrivate: f.isPrivate }])}>
                  <Icon name="plus" size={16} />줄 추가
                </button>
                <Check checked={rows.length > 0 && rows.every((r) => r.isPrivate)} onChange={(v) => setRows((x) => x.map((y) => ({ ...y, isPrivate: v })))}>
                  비공개 전체 적용
                </Check>
                <span className="grow" />
                <span className="sm">
                  합계 · {rows.filter((r) => amountOf(r.amount) > 0).length}건 · <b>{W(rowsSum)}</b>
                </span>
                {totalN > 0 && <span className={`tag ${totalN === rowsSum ? 'grn' : 'red'}`}>{totalN === rowsSum ? '총액과 맞아요' : `총액과 ${W(Math.abs(totalN - rowsSum))} 차이`}</span>}
              </div>
            </div>
          ) : (
            <div className="lk-sp-multi">
              <div className="lk-sp-fields">
                <div className="lk-sp-f grow2">
                  <label>현장</label>
                  {f.company ? <input value="사무실 (공용경비)" disabled /> : siteOptions(f.projectId, (v) => set('projectId', v), false)}
                </div>
                <div className="lk-sp-f">
                  <label>공정</label>
                  {noTrade ? <input value="공정 없음" disabled /> : <TradePick boot={boot} project={project} value={f.trade} onChange={(v) => set('trade', v)} onBoot={onBoot} />}
                </div>
              </div>
              <p className="lk-sp-hint">회차마다 지급일이 다른 지출로 들어가요. 첫 회차만 아래 결제 상태를 따르고 나머지는 대기로 등록돼요.</p>
              {rounds.map((r, i) => {
                const up = (p: Partial<Round>) => setRounds((x) => x.map((y) => (y.key === r.key ? { ...y, ...p } : y)));
                return (
                  <div key={r.key} className="lk-sp-mrow round">
                    <span className="n">{i + 1}</span>
                    <input value={r.label} aria-label={`${i + 1}회차 이름`} placeholder="회차 이름" onChange={(e) => up({ label: e.target.value })} />
                    <DateInput aria-label={`${i + 1}회차 지급일`} value={r.date} onChange={(e) => up({ date: e.target.value })} />
                    <MoneyInput value={r.amount} onChange={(v) => up({ amount: v })} ariaLabel={`${i + 1}회차 금액`} placeholder="금액" />
                    <input value={r.memo} aria-label={`${i + 1}회차 메모`} placeholder="메모" onChange={(e) => up({ memo: e.target.value })} />
                    <button type="button" className="btn sm ghost" aria-label="회차 지우기" disabled={rounds.length < 3} onClick={() => setRounds((x) => x.filter((y) => y.key !== r.key))}>
                      <Icon name="x" size={16} />
                    </button>
                  </div>
                );
              })}
              <div className="row wrap">
                <button type="button" className="btn sm" onClick={() => setRounds((x) => [...x, { key: seq++, label: `${x.length + 1}회차`, date: f.date, amount: '', memo: '' }])}>
                  <Icon name="plus" size={16} />
                  회차 추가
                </button>
                <span className="grow" />
                <span className="sm">
                  회차 합계 · <b>{W(roundsSum)}</b>
                </span>
                {totalN > 0 && <span className={`tag ${totalN === roundsSum ? 'grn' : 'red'}`}>{totalN === roundsSum ? '총액과 맞아요' : `총액과 ${W(Math.abs(totalN - roundsSum))} 차이`}</span>}
              </div>
            </div>
          )}
        </>
      )}

      <div className="lk-sp-foot">
        <button type="button" className="btn sm" title="읽지 않고 그대로 붙여요 (견적서 · 이체확인증 등)" onClick={() => attachIn.current?.click()}>
          <Icon name="clip" size={16} />
          파일 첨부
        </button>
        <input ref={attachIn} type="file" accept="image/*,application/pdf" multiple hidden onChange={(e) => (setFiles((x) => [...x, ...pickFiles(e.target.files)]), (e.target.value = ''))} />
        {files.map((x, i) => (
          <span key={i} className="chip lk-sp-filechip">
            {x.name.length > 16 ? `${x.name.slice(0, 14)}…` : x.name}
            <button type="button" aria-label="첨부 빼기" onClick={() => setFiles((fs) => fs.filter((_, j) => j !== i))}>
              <Icon name="x" size={12} />
            </button>
          </span>
        ))}
        {mode === 'one' && boot.canWrite && (
          <button type="button" className="btn sm" onClick={startMulti} title="비슷한 지출을 여러 줄로 등록하거나, 선금 · 중도금 · 잔금으로 나눠 지급">
            <Icon name="copy" size={16} />
            나눠서 등록
          </button>
        )}
        <span className="grow" />
      </div>

      {/* 가끔 쓰는 칸 */}
      <button type="button" className="lk-sp-morebar" aria-expanded={more} onClick={() => setMore((x) => !x)}>
        <b>더 적기</b>
        <span className="grow">{filled || '계좌 · 결제수단 · 부가세 · 메모'}</span>
        <Icon name="chevD" size={16} className={more ? 'flip' : ''} />
      </button>
      {more && (
        <>
          <div className="lk-sp-fields">{methodBlock}</div>
          <div className="lk-sp-more">
            <Check checked={f.refund} onChange={(v) => set('refund', v)}>
              환불 (금액은 양수로 적어요)
            </Check>
            <Check checked={f.invoiceOn} onChange={(v) => set('invoiceOn', v)}>
              계산서 받음
            </Check>
            {mode === 'one' && (
              <Check checked={f.isPrivate} onChange={(v) => set('isPrivate', v)}>
                <Icon name="lock" size={14} /> 비공개
              </Check>
            )}
            <label className="lk-sp-inline">
              포인트 사용액
              <MoneyInput value={f.points} onChange={(v) => set('points', v)} ariaLabel="포인트 사용액" />
            </label>
          </div>
        </>
      )}

      {newSite && (
        <NewSite
          onClose={() => setNewSite(false)}
          onMade={(p) => {
            onBoot({ ...boot, projects: [p, ...boot.projects] });
            setF((x) => ({ ...x, projectId: p.id, company: false }));
            setNewSite(false);
          }}
        />
      )}
      {attend && f.projectId && (
        <AttendPick
          projectId={f.projectId}
          today={boot.today}
          onClose={() => setAttend(false)}
          onUse={(ws) => {
            setWorkers(ws);
            const gross = ws.reduce((a, w) => a + Math.round(w.days * w.rate) + Math.round((w.meal + w.fare) * w.days), 0);
            setF((x) => ({ ...x, amount: full(gross), item: x.item || `인건비 정산 ${ws.length}명`, bear: false }));
            setAttend(false);
          }}
        />
      )}
    </div>
    </SidePanel>
  );
}

/** 품목(상세 내역) 고치기: 품명 · 수량 · 단위 · 단가 */
export function LineEditor({ lines, onChange, readOnly }: { lines: SpendLineV[]; onChange: (l: SpendLineV[]) => void; readOnly?: boolean }) {
  const up = (i: number, p: Partial<SpendLineV>) => onChange(lines.map((l, j) => (j === i ? { ...l, ...p } : l)));
  const sum = lines.reduce((a, l) => a + Math.round(l.qty * (l.cost ?? 0)), 0);
  return (
    <div className="lk-sp-lines">
      {lines.length === 0 && <p className="sm mut">내역이 없어요. [내역 추가]로 직접 적을 수 있어요.</p>}
      {lines.map((l, i) => (
        <div key={i} className="ln">
          <input value={l.name} disabled={readOnly} aria-label="품명" placeholder="품명" onChange={(e) => up(i, { name: e.target.value })} />
          <input value={String(l.qty)} disabled={readOnly} aria-label="수량" inputMode="decimal" placeholder="수량" onChange={(e) => up(i, { qty: Number(e.target.value.replace(/[^\d.]/g, '')) || 0 })} />
          <input value={l.unit} disabled={readOnly} aria-label="단위" placeholder="단위" onChange={(e) => up(i, { unit: e.target.value })} />
          <input value={l.cost == null ? '' : full(l.cost)} disabled={readOnly || l.cost == null} aria-label="단가" inputMode="numeric" placeholder="단가" onChange={(e) => up(i, { cost: amountOf(e.target.value) })} />
          <span className="amt">{l.cost == null ? '–' : full(Math.round(l.qty * l.cost))}</span>
          {!readOnly && (
            <button type="button" className="btn sm ghost" aria-label="내역 지우기" onClick={() => onChange(lines.filter((_, j) => j !== i))}>
              <Icon name="x" size={16} />
            </button>
          )}
        </div>
      ))}
      <div className="row">
        {!readOnly && (
          <button type="button" className="btn sm" onClick={() => onChange([...lines, { ref: `m:${lines.length}`, name: '', spec: null, unit: '개', qty: 1, cost: 0 }])}>
            <Icon name="plus" size={16} />
            내역 추가
          </button>
        )}
        <span className="grow" />
        {lines.length > 0 && (
          <span className="sm">
            내역 합계 <b>{W(sum)}</b>
          </span>
        )}
      </div>
    </div>
  );
}

/** 거래처 이름 칸: 등록된 곳은 골라 넣고, 없는 이름도 그대로 적을 수 있다 */
export function PayeeInput({ vendors, kind, value, vendorId, onType, onPick }: { vendors: BootVendor[]; kind: string; value: string; vendorId: string | null; onType: (v: string) => void; onPick: (v: BootVendor) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useOutside(ref, () => setOpen(false), open);
  const s = value.trim().toLowerCase();
  const list = vendors.filter((v) => v.kind === kind && (!s || vendorId || v.name.toLowerCase().includes(s))).slice(0, 30);
  return (
    <div className="lk-sp-ac" ref={ref}>
      <input
        value={value}
        aria-label="거래처 이름"
        placeholder={kind === 'PARTNER' ? '협력팀 사람' : '거래처 자재상'}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          onType(e.target.value);
          setOpen(true);
        }}
      />
      {vendorId ? <span className="st tag grn">등록됨</span> : s ? <span className="st tag">미등록</span> : null}
      {open && list.length > 0 && (
        <div className="lk-sp-pop lk-sp-aclist" role="listbox">
          {list.map((v) => (
            <button
              key={v.id}
              type="button"
              role="option"
              aria-selected={v.id === vendorId}
              onClick={() => {
                onPick(v);
                setOpen(false);
              }}
            >
              <b>{v.name}</b>
              <span className="xs mut">
                {v.trade}
                {v.payType ? ` · ${payTypeLabel(v.payType)}` : ''}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** 공정 고르기: 이 현장 공정(견적) → 전체 공정(시공 순), 목록에 없으면 적어서 추가 */
export function TradePick({ boot, project, value, onChange, onBoot }: { boot: Boot; project: BootProject | null; value: string; onChange: (v: string) => void; onBoot: (b: Boot) => void }) {
  const company = useCompany();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [manage, setManage] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useOutside(ref, () => setOpen(false), open && !manage);
  const s = q.trim();
  const match = (t: string) => !s || t.includes(s);
  const mine = (project?.trades ?? []).filter(match);
  const all = boot.trades.filter(match);
  const pick = (t: string) => {
    onChange(t);
    setOpen(false);
    setQ('');
  };
  const add = async () => {
    try {
      const next = await api<string[]>('spend/trades', { method: 'PUT', body: { trades: [...boot.customTrades, s] } });
      onBoot({ ...boot, customTrades: next, trades: [...boot.trades.filter((t) => !boot.customTrades.includes(t)), ...next] });
      pick(s);
    } catch (e) {
      toast((e as Error).message);
    }
  };
  return (
    <div className="lk-sp-trade" ref={ref}>
      <button type="button" className="lk-sp-select" data-placeholder={!value} aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((x) => !x)}>
        <span>{value || '공정 선택 · 입력'}</span>
        <Icon name="chevD" size={16} />
      </button>
      {open && (
        <div className="lk-sp-pop lk-sp-tradepop" data-guard-skip>
          <div className="row">
            <input value={q} autoFocus aria-label="공정 찾기" placeholder="공정 찾기 · 새 이름 적기" onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && s && (all.includes(s) ? pick(s) : void add())} />
            <button type="button" className="btn xs ghost" onClick={() => setManage(true)}>
              공정 관리
            </button>
          </div>
          {mine.length > 0 && (
            <>
              <span className="xs mut">이 현장 공정</span>
              <div className="opts">
                {mine.map((t) => (
                  <button key={t} type="button" className={`chip ${value === t ? 'on' : ''}`} onClick={() => pick(t)}>
                    {t}
                    <small>견적</small>
                  </button>
                ))}
              </div>
            </>
          )}
          <span className="xs mut">전체 공정 · 시공 순</span>
          <div className="opts">
            {all.map((t) => (
              <button key={t} type="button" className={`chip ${value === t ? 'on' : ''}`} onClick={() => pick(t)}>
                {t}
              </button>
            ))}
            {s && !boot.trades.includes(s) && (
              <button type="button" className="chip add" onClick={add}>
                <Icon name="plus" size={14} />‘{s}’ 추가
              </button>
            )}
          </div>
          <p className="xs mut">목록에 없으면 찾기 칸에 적어 추가해요. 고르지 않으면 ‘기타’로 들어가요.</p>
          {value && (
            <button type="button" className="btn xs ghost" onClick={() => pick('')}>
              고른 공정 지우기
            </button>
          )}
        </div>
      )}
      {manage && (
        <TradeManager
          meta={{ trades: company.all, colors: company.colors }}
          onClose={() => setManage(false)}
          onSaved={(ts) => onBoot({ ...boot, trades: ts.filter((t) => !t.off).map((t) => t.name), customTrades: ts.filter((t) => t.custom).map((t) => t.name) })}
        />
      )}
    </div>
  );
}

function NewSite({ onClose, onMade }: { onClose: () => void; onMade: (p: BootProject) => void }) {
  const [name, setName] = useState('');
  const [customer, setCustomer] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!name.trim()) return toast('현장명을 적어 주세요.');
    try {
      setBusy(true);
      onMade(await api<BootProject>('spend/project', { body: { name, customerName: customer || undefined } }));
      toast('현장을 등록했어요.');
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dlg
      title="새 현장 등록"
      sub="주소 · 계약금액 · 담당자는 나중에 프로젝트 화면에서 채우면 돼요."
      onClose={onClose}
      foot={
        <>
          <span className="grow" />
          <button className="btn ghost" onClick={onClose}>
            취소
          </button>
          <button className="btn acc" disabled={busy} onClick={save}>
            등록하고 이 현장으로
          </button>
        </>
      }
    >
      <div className="fg">
        <div>
          <label>현장명</label>
          <input value={name} autoFocus placeholder="예: 한빛마을 1203호" onChange={(e) => setName(e.target.value)} />
        </div>
        <div>
          <label>고객명 (선택)</label>
          <input value={customer} onChange={(e) => setCustomer(e.target.value)} />
        </div>
      </div>
    </Dlg>
  );
}

interface AttendRow {
  name: string;
  trade: string | null;
  account: string | null;
  taxMode: string;
  days: number;
  pay: number;
  rate: number;
  from: string;
  to: string;
}
/** 현장 출근부(출역 기록)에서 작업자를 골라 인건비 정산으로 가져온다 */
function AttendPick({ projectId, today, onClose, onUse }: { projectId: string; today: string; onClose: () => void; onUse: (ws: SpendWorkerV[]) => void }) {
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`);
  const [to, setTo] = useState(today);
  const [rows, setRows] = useState<AttendRow[] | null>(null);
  const [on, setOn] = useState<Set<string>>(new Set());
  useEffect(() => {
    setRows(null);
    api<AttendRow[]>(`spend/attendance?projectId=${projectId}&from=${from}&to=${to}`)
      .then((r) => {
        setRows(r);
        setOn(new Set(r.map((x) => x.name)));
      })
      .catch((e: Error) => {
        toast(e.message);
        setRows([]);
      });
  }, [projectId, from, to]);
  const picked = (rows ?? []).filter((r) => on.has(r.name));
  return (
    <Dlg
      title="현장 출근부에서 가져오기"
      sub="이 현장에 기록된 출역을 작업자별로 모았어요. 고른 사람을 한 건의 인건비 정산으로 넣어요."
      onClose={onClose}
      foot={
        <>
          <span className="sm grow">
            {picked.length}명 · <b>{W(picked.reduce((a, r) => a + r.pay, 0))}</b>
          </span>
          <button className="btn ghost" onClick={onClose}>
            취소
          </button>
          <button className="btn acc" disabled={!picked.length} onClick={() => onUse(picked.map((r) => ({ name: r.name, account: r.account, days: r.days, rate: r.rate, meal: 0, fare: 0 })))}>
            가져오기
          </button>
        </>
      }
    >
      <div className="lk-sp-range" data-guard-skip>
        <DateInput aria-label="시작일" value={from} onChange={(e) => setFrom(e.target.value)} />
        <span className="mut">~</span>
        <DateInput aria-label="종료일" value={to} onChange={(e) => setTo(e.target.value)} />
      </div>
      {!rows ? (
        <p className="empty">불러오는 중…</p>
      ) : rows.length === 0 ? (
        <p className="empty">이 기간에 이 현장으로 기록된 출역이 없어요. 급여 관리에서 출역을 적으면 여기로 가져올 수 있어요.</p>
      ) : (
        <div className="lk-sp-rows">
          {rows.map((r) => (
            <label key={r.name} className="lk-sp-pickrow">
              <input
                type="checkbox"
                checked={on.has(r.name)}
                onChange={(e) =>
                  setOn((x) => {
                    const n = new Set(x);
                    if (e.target.checked) n.add(r.name);
                    else n.delete(r.name);
                    return n;
                  })
                }
              />
              <span className="grow">
                <b>{r.name}</b>
                <small>
                  {r.trade ?? '공종 없음'} · {r.days}일 × {full(r.rate)}원 · {r.from.slice(5)} ~ {r.to.slice(5)}
                </small>
              </span>
              <b>{W(r.pay)}</b>
            </label>
          ))}
        </div>
      )}
    </Dlg>
  );
}
