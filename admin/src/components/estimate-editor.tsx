'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ESTIMATE_SPACES,
  ESTIMATE_STATUS,
  ESTIMATE_UNITS,
  FEE_PRESETS,
  FEE_SPACE,
  FEE_TRADE,
  TRADES,
  DEAL_ESTIMATE_STATES,
  estimateExtra,
  estimateTotals,
  lineAmount,
  type EstimateExtra,
  type EstimateFee,
  type EstimateStatusKey,
} from '@the-besir/shared';
import { Empty, Icon, toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { TradeOptions } from './company-trades';
import { MaterialPicker } from './material-picker';
import { TemplatePicker, type PickedLine } from './template-picker';
import { ESTIMATE_TONE, full, md, num, won, type Estimate, type EstimateItem, type EstimateSummary } from './interior';
import { EstimateLinkButton } from './estimate-link';
import { DateInput } from '@/components/date-field';
import { useOutside } from './board-lib';
import { useCompanyTrades } from './company-trades';
import { AskName, EstimateToFinish, quoteName, useQuotes } from './projx-deal-kit';
import { CompareQuotes, ConfirmQuote, GuideDrawer, PastQuotes, QuoteState, diffText, quoteXlsx } from './projx-quote';
import { MoneyInput } from './spend-lib';
import { EstimatePlan, useEstimatePlan } from './estimate-plan';

/**
 * 손님 상담 창 '견적서' 탭: 버전 목록 + 공간별 견적 편집.
 * 공간(거실 · 주방 · 욕실1 …)마다 공종 · 품명 · 규격 · 단위 · 수량 · 단가를 넣으면 합계 · 할인 · VAT 가 바로 계산된다.
 * 원가 · 이익은 원가 열람 권한(canSeeCost)이 있을 때만 보이고, 서버도 그때만 준다.
 */
export function EstimateTab({
  leadId,
  projectId,
  contract,
  onMoved,
  canWrite,
  canSeeCost,
  initialId,
  onSel,
  onDirty,
  onChanged,
}: {
  /** 상담에서 넘어오지 않은 현장은 비어 있다. 첫 견적을 만들면 손님 카드가 생긴다 */
  leadId: string | null;
  /** 현장 상세에서 열면 차수 상태 · 비교 · 마감재 보내기 · 가이드가 함께 보인다 */
  projectId?: string;
  /** 계약서 버튼 (현장 상세에서만) */
  contract?: ReactNode;
  /** 마감재로 보낸 뒤 그 탭으로 */
  onMoved?: () => void;
  canWrite: boolean;
  canSeeCost: boolean;
  initialId?: string;
  /** 보고 있는 차수가 바뀔 때. 견적 화면이 주소를 맞춘다 */
  onSel?: (id: string | null) => void;
  onDirty?: (dirty: boolean) => void;
  onChanged: () => void;
}) {
  const [list, setList] = useState<EstimateSummary[] | null>(null);
  const [sel, setSel] = useState<string | null>(initialId ?? null);
  const dirtyRef = useRef(false);
  const markDirty = useCallback(
    (d: boolean) => {
      dirtyRef.current = d;
      onDirty?.(d);
    },
    [onDirty],
  );
  useEffect(() => {
    if (list) onSel?.(sel);
  }, [list, sel, onSel]);
  const [deal, setDeal, reloadDeal] = useQuotes(projectId ?? '', !!projectId);
  const [ask, setAsk] = useState<null | 'compare' | 'finish' | 'label' | { confirm: string }>(null);
  const [guide, setGuide] = useState(false);
  const [trade, setTrade] = useState<string | null>(null);

  const reload = useCallback(
    (pick?: string, lead = leadId) =>
      (lead ? api<EstimateSummary[]>(`estimates?leadId=${lead}`) : Promise.resolve([]))
        .then((l) => {
          setList(l);
          setSel((cur) => pick ?? (cur && l.some((e) => e.id === cur) ? cur : (l[0]?.id ?? null)));
        })
        .catch((e: Error) => toast(e.message)),
    [leadId],
  );
  useEffect(() => {
    reload();
  }, [reload]);

  const leave = () => !dirtyRef.current || confirm('저장하지 않은 내용이 있어요. 버리고 넘어갈까요?');

  const create = async (copyFrom?: string) => {
    if (!leave()) return;
    try {
      const e = projectId ? await api<Estimate>(`deal/${projectId}/quotes`, { method: 'POST', body: { copyFrom } }) : await api<Estimate>('estimates', { body: { leadId, copyFrom } });
      toast(copyFrom ? `${e.version}차로 복사했어요.` : `새 견적 ${e.version}차를 만들었어요.`);
      markDirty(false);
      reloadDeal();
      await reload(e.id, e.leadId);
      onChanged();
    } catch (err) {
      toast((err as Error).message);
    }
  };

  if (!list || (projectId && !deal)) return <Empty>불러오는 중…</Empty>;
  const quotes = deal?.quotes ?? [];
  const cur = quotes.find((q) => q.id === sel);
  const prev = cur && quotes.find((q) => q.version < cur.version);
  const setState = async (id: string, state: string, applyAmount?: boolean) => {
    if (dirtyRef.current) return toast('먼저 견적을 저장해 주세요.'), false;
    try {
      setDeal(await api(`deal/${projectId}/quotes/${id}/state`, { method: 'PATCH', body: { state, applyAmount } }));
      toast(state === 'CONTRACTED' ? '수주를 확정했어요.' : '견적 상태를 바꿨어요.');
      await reload();
      onChanged();
      return true;
    } catch (e) {
      toast((e as Error).message);
      return false;
    }
  };

  const send = () => (dirtyRef.current ? toast('먼저 견적을 저장해 주세요.') : setAsk('finish'));
  const kit: QuoteKit | undefined =
    projectId && cur
      ? {
          contract,
          state: (
            <>
              <QuoteState state={cur.state} disabled={!canWrite} onPick={(s) => (s === 'CONTRACTED' ? setAsk({ confirm: cur.id }) : void setState(cur.id, s))} />
              {canWrite && cur.state !== 'CONTRACTED' && (
                <button className="btn sm" onClick={() => setAsk({ confirm: cur.id })}>
                  수주 확정
                </button>
              )}
            </>
          ),
          diff: prev ? `${quoteName(prev)}보다 ${diffText(cur.total - prev.total)}` : null,
          round: [
            { label: '차수 비교', off: quotes.length < 2, run: () => setAsk('compare') },
            ...(canWrite
              ? [
                  { label: '이 차수 복사', run: () => void create(cur.id) },
                  { label: '이름 바꾸기', run: () => setAsk('label') },
                ]
              : []),
          ],
          next: [...(canWrite ? [{ label: '마감재로 보내기', run: send }] : []), { label: '가이드', on: guide, run: () => setGuide(!guide) }],
        }
      : undefined;

  return (
    <div className="col" style={{ gap: projectId ? 20 : 12 }}>
      {projectId && (
        <>
          <div className="lk-dl-vers">
            {quotes.map((q) => (
              <button key={q.id} className={sel === q.id ? 'on' : ''} aria-pressed={sel === q.id} onClick={() => sel !== q.id && leave() && (markDirty(false), setSel(q.id))}>
                <b>{quoteName(q)}</b>
                <span>{DEAL_ESTIMATE_STATES[q.state]}</span>
                <small>{full(q.total)}원</small>
              </button>
            ))}
            {canWrite && (
              <button className="add" onClick={() => create()}>
                <Icon name="plus" size={18} />새 견적
              </button>
            )}
          </div>
          {!cur && contract && <div className="lk-bar">{contract}</div>}
        </>
      )}
      {!projectId && (
      <div className="row wrap" style={{ gap: 6 }}>
        {list.map((e) => (
          <button
            key={e.id}
            className={`btn sm ${sel === e.id ? 'on' : 'ghost'}`}
            onClick={() => sel !== e.id && leave() && (markDirty(false), setSel(e.id))}
          >
            v{e.version} · {ESTIMATE_STATUS[e.status]} · {won(e.totals.total) || '0'}
          </button>
        ))}
        <span className="grow" />
        {canWrite && (
          <>
            {sel && (
              <button className="btn sm" onClick={() => create(sel)}>
                이 차수 복사
              </button>
            )}
            <button className="btn sm acc" onClick={() => create()}>
              + 새 견적
            </button>
          </>
        )}
      </div>
      )}
      {list.length === 0 ? (
        <Empty>
          아직 견적이 없어요.
          {canWrite ? ' “새 견적”으로 공간별 견적을 시작하세요.' : ''}
        </Empty>
      ) : (
        sel && (
          <EstimateEditor
            key={sel}
            id={sel}
            canWrite={canWrite}
            canSeeCost={canSeeCost}
            projectId={projectId}
            kit={kit}
            onTrade={setTrade}
            onDirty={markDirty}
            onChanged={() => {
              reload();
              reloadDeal();
              onChanged();
            }}
          />
        )
      )}
      {projectId && guide && <GuideDrawer pid={projectId} trade={trade} onClose={() => setGuide(false)} />}
      {ask === 'compare' && <CompareQuotes quotes={quotes} first={sel ?? undefined} onClose={() => setAsk(null)} />}
      {ask === 'finish' && projectId && <EstimateToFinish pid={projectId} quotes={quotes} first={sel ?? undefined} onDone={(n) => n && onMoved?.()} onClose={() => setAsk(null)} />}
      {ask === 'label' && cur && (
        <AskName
          title="차수 이름 바꾸기"
          label="이름"
          value={quoteName(cur)}
          max={30}
          yes="바꾸기"
          hint="예: 1차 · 욕실 제외안"
          onClose={() => setAsk(null)}
          onYes={async (label) => {
            try {
              setDeal(await api(`deal/${projectId}/quotes/${cur.id}/label`, { method: 'PATCH', body: { label } }));
            } catch (e) {
              toast((e as Error).message);
              return false;
            }
          }}
        />
      )}
      {ask && typeof ask === 'object' && deal && quotes.some((q) => q.id === ask.confirm) && (
        <ConfirmQuote q={quotes.find((q) => q.id === ask.confirm)!} data={deal} onYes={(apply) => setState(ask.confirm, 'CONTRACTED', apply)} onClose={() => setAsk(null)} />
      )}
    </div>
  );
}

/** 견적 하나에 하는 일들. 자주 쓰는 셋만 밖에 두고 나머지는 더보기에 넣는다 */
interface QuoteAct {
  label: string;
  off?: boolean;
  on?: boolean;
  dan?: boolean;
  run: () => void;
}
interface QuoteKit {
  contract?: ReactNode;
  state: ReactNode;
  diff: string | null;
  /** 이 차수를 다루는 일 */
  round: QuoteAct[];
  /** 다음 단계 */
  next: QuoteAct[];
}
function MoreActs({ acts }: { acts: QuoteAct[] }) {
  const [on, set] = useState(false);
  const box = useOutside(on, () => set(false));
  return (
    <div className="lk-dl-menu" ref={box}>
      <button type="button" className="btn sm" aria-label="견적 메뉴 더보기" aria-expanded={on} onClick={() => set(!on)}>
        <Icon name="more" size={18} />
      </button>
      {on && (
        <div className="pop" role="menu">
          {acts.map((a) => (
            <button key={a.label} type="button" role="menuitem" className={a.dan ? 'dan' : ''} disabled={a.off} onClick={() => (set(false), a.run())}>
              {a.label}
              {a.on && <Icon name="check" size={16} />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** _q: 수량 입력 중인 글자 ("1." 처럼 소수점을 치는 중에도 지워지지 않게) */
type Row = EstimateItem & { _k: number; _q?: string };
let seq = 0;
const blank = (space: string): Row => ({ _k: ++seq, space, trade: TRADES[0], name: '', spec: null, unit: '식', qty: 1, price: 0, cost: 0 });

export function EstimateEditor({
  id,
  projectId,
  kit,
  onTrade,
  canWrite,
  canSeeCost,
  onDirty,
  onChanged,
}: {
  id: string;
  projectId?: string;
  kit?: QuoteKit;
  /** 지금 고치는 줄의 공정. 가이드 서랍이 그 공정 메모를 먼저 보여 준다 */
  onTrade?: (trade: string | null) => void;
  canWrite: boolean;
  canSeeCost: boolean;
  onDirty?: (dirty: boolean) => void;
  onChanged: () => void;
}) {
  const [est, setEst] = useState<Estimate | null>(null);
  const [head, setHead] = useState({ title: '', date: '', discountPct: '0', memo: '' });
  const [rows, setRows] = useState<Row[]>([]);
  const [extraSpaces, setExtraSpaces] = useState<string[]>([]);
  const [dirty, setDirtyState] = useState(false);
  const [newSpace, setNewSpace] = useState('');
  const [picking, setPicking] = useState<string | null>(null);
  const [tpl, setTpl] = useState(false);
  /** 지금 고치는 줄. 나머지는 글자로 읽는다 */
  const [openK, setOpenK] = useState<number | null>(null);
  /** 순서 · 이름 · 삭제 도구를 펼친 공간 */
  const [tools, setTools] = useState<string | null>(null);
  const [extra, setExtraState] = useState<EstimateExtra>({});
  /** 묶어 보기: 공간별(기본) · 공정별 */
  const [by, setBy] = useState<'space' | 'trade'>('space');
  /** 평면도로 보기 (3D 시안이 있을 때): 고른 방(공간)만 아래에 보인다 */
  const [plan, setPlan] = useState(false);
  const [pickSpace, setPickSpace] = useState<string | null>(null);
  const [past, setPast] = useState(false);
  /** 내가 여는 동안 다른 사람이 저장했으면 그 사람 이름 */
  const [stale, setStale] = useState<string | null>(null);
  const company = useCompanyTrades();

  const setDirty = useCallback(
    (d: boolean) => {
      setDirtyState(d);
      onDirty?.(d);
    },
    [onDirty],
  );

  const load = useCallback(
    (e: Estimate) => {
      setEst(e);
      setHead({ title: e.title, date: e.date.slice(0, 10), discountPct: String(e.discountPct), memo: e.memo ?? '' });
      const x = estimateExtra(e.externalRef);
      setExtraState(x);
      // 요율 줄은 저장된 금액 대신 지금 줄 합계로 다시 계산한다
      setRows(e.items.filter((it) => !(x.fees?.length && it.space === FEE_SPACE)).map((it) => ({ ...it, _k: ++seq })));
      setStale(null);
      setExtraSpaces([]);
      setDirty(false);
    },
    [setDirty],
  );

  useEffect(() => {
    api<Estimate>(`estimates/${id}`)
      .then(load)
      .catch((e: Error) => toast(e.message));
  }, [id, load]);

  const rev = estimateExtra(est?.externalRef).rev ?? 0;
  useEffect(() => {
    if (!est || !canWrite) return;
    const look = () => {
      if (document.hidden) return;
      api<Estimate>(`estimates/${id}`)
        .then((e) => setStale((estimateExtra(e.externalRef).rev ?? 0) !== rev ? (e.byName ?? '다른 사람') : null))
        .catch(() => undefined);
    };
    const t = setInterval(look, 30_000);
    window.addEventListener('focus', look);
    return () => {
      clearInterval(t);
      window.removeEventListener('focus', look);
    };
  }, [id, est, rev, canWrite]);

  const openTrade = rows.find((r) => r._k === openK)?.trade ?? null;
  useEffect(() => onTrade?.(openTrade), [openTrade, onTrade]);
  const setExtra = (p: Partial<EstimateExtra>) => {
    setExtraState((x) => ({ ...x, ...p }));
    setDirty(true);
  };

  const locked = !canWrite || est?.status === 'CONTRACTED';
  const discount = Math.min(100, Math.max(0, Number(head.discountPct) || 0));
  /** 경비 · 요율 줄: 직접 적은 줄 합계 × 요율 */
  const feeRows = useMemo<EstimateItem[]>(() => {
    const base = rows.filter((r) => r.space !== FEE_SPACE).reduce((a, r) => a + lineAmount(r), 0);
    return (extra.fees ?? []).map((f) => ({ space: FEE_SPACE, trade: FEE_TRADE, name: f.name, spec: `공사비의 ${f.rate}%`, unit: '식', qty: 1, price: Math.round((base * f.rate) / 100), cost: 0 }));
  }, [rows, extra.fees]);
  const totals = useMemo(
    () => estimateTotals([...rows, ...feeRows].map((r) => ({ qty: r.qty, price: r.price, ...(canSeeCost ? { cost: r.cost ?? 0 } : {}) })), discount, extra),
    [rows, feeRows, discount, canSeeCost, extra],
  );

  /** 공간 순서: 줄에 나온 순서 + 방금 추가한 빈 공간 */
  const spaces = useMemo(() => {
    const s: string[] = [];
    if (by === 'trade') {
      for (const r of rows) if (!s.includes(r.trade)) s.push(r.trade);
      const at = (t: string) => (company.includes(t) ? company.indexOf(t) : 999);
      return s.sort((a, b) => at(a) - at(b));
    }
    for (const r of rows) if (!s.includes(r.space)) s.push(r.space);
    for (const x of extraSpaces) if (!s.includes(x)) s.push(x);
    return s;
  }, [rows, extraSpaces, by, company]);

  const fp = useEstimatePlan(est?.lead.id, id, est?.no);
  const planOn = plan && by === 'space' && !!fp.design;
  const spaceSums = useMemo<[string, number][]>(
    () => (planOn ? spaces.filter((s) => s !== FEE_SPACE).map((s) => [s, rows.filter((r) => r.space === s).reduce((a, r) => a + lineAmount(r), 0)]) : []),
    [planOn, spaces, rows],
  );
  const shown = planOn && pickSpace ? spaces.filter((s) => s === pickSpace) : spaces;

  const edit = (k: number, p: Partial<Row>) => {
    setRows((rs) => rs.map((r) => (r._k === k ? { ...r, ...p } : r)));
    setDirty(true);
  };
  const addRow = (space: string) => {
    const prev = rows.filter((r) => r.space === space).pop();
    const row = { ...blank(space), trade: prev?.trade ?? TRADES[0] };
    setOpenK(row._k);
    setRows((rs) => {
      // 그 공간의 마지막 줄 바로 뒤에 넣는다
      const last = rs.map((r) => r.space).lastIndexOf(space);
      return last < 0 ? [...rs, row] : [...rs.slice(0, last + 1), row, ...rs.slice(last + 1)];
    });
    setDirty(true);
  };
  /** 라이브러리에서 고른 줄을 그 공간 끝에 넣는다 */
  const addRows = (space: string, items: Omit<EstimateItem, 'id'>[]) => {
    setRows((rs) => {
      const add = items.map((it) => ({ ...it, _k: ++seq }));
      // 그 공간에 빈 줄 하나만 있으면(공간만 막 만든 상태) 그 줄을 바꾼다
      const only = rs.filter((r) => r.space === space);
      const base = only.length === 1 && !only[0]!.name.trim() ? rs.filter((r) => r !== only[0]) : rs;
      const at = base.map((r) => r.space).lastIndexOf(space);
      return at < 0 ? [...base, ...add] : [...base.slice(0, at + 1), ...add, ...base.slice(at + 1)];
    });
    setPicking(null);
    setDirty(true);
    toast(`${items.length}줄 넣었어요. 저장을 눌러 주세요.`);
  };
  /** 템플릿 · 단가표 줄: 공간마다 그 공간 끝에 넣는다 (replace 면 지금 줄을 모두 바꾼다) */
  const applyLines = (lines: PickedLine[], replace: boolean) => {
    setRows((rs) => {
      let out = replace ? [] : rs.filter((r) => r.name.trim() || r.price > 0);
      for (const l of lines) {
        const row: Row = { ...l, _k: ++seq };
        const at = out.map((r) => r.space).lastIndexOf(l.space);
        out = at < 0 ? [...out, row] : [...out.slice(0, at + 1), row, ...out.slice(at + 1)];
      }
      return out;
    });
    if (replace) setExtraSpaces([]);
    setTpl(false);
    setDirty(true);
    toast(`${lines.length}줄 넣었어요. 수량 · 단가를 확인하고 저장을 눌러 주세요.`);
  };
  const removeRow = (k: number) => {
    setRows((rs) => rs.filter((r) => r._k !== k));
    setDirty(true);
  };
  const addSpace = (name: string) => {
    const s = name.trim();
    if (!s) return;
    if (spaces.includes(s)) return toast('이미 있는 공간이에요.');
    setExtraSpaces((x) => [...x, s]);
    const row = blank(s);
    setOpenK(row._k);
    setRows((rs) => [...rs, row]);
    setNewSpace('');
    setDirty(true);
  };
  const renameSpace = (from: string) => {
    const to = prompt('공간 이름', from)?.trim();
    if (!to || to === from) return;
    if (spaces.includes(to)) return toast('이미 있는 공간이에요.');
    setRows((rs) => rs.map((r) => (r.space === from ? { ...r, space: to } : r)));
    setExtraSpaces((x) => x.map((s) => (s === from ? to : s)));
    setDirty(true);
  };
  const removeSpace = (space: string) => {
    const n = rows.filter((r) => r.space === space && r.name.trim()).length;
    if (n && !confirm(`${space}의 ${n}줄을 모두 지울까요?`)) return;
    setRows((rs) => rs.filter((r) => r.space !== space));
    setExtraSpaces((x) => x.filter((s) => s !== space));
    setDirty(true);
  };
  const moveSpace = (space: string, dir: -1 | 1) => {
    const i = spaces.indexOf(space);
    const j = i + dir;
    if (j < 0 || j >= spaces.length) return;
    const order = [...spaces];
    [order[i], order[j]] = [order[j]!, order[i]!];
    setRows((rs) => order.flatMap((s) => rs.filter((r) => r.space === s)));
    setDirty(true);
  };

  const save = async () => {
    if (!est) return;
    if (!head.title.trim()) return toast('견적 제목을 넣어 주세요.');
    const filled = rows.filter((r) => r.name.trim());
    const nameless = rows.filter((r) => !r.name.trim() && (r.price > 0 || (r.cost ?? 0) > 0));
    if (nameless.length) return toast('품명이 빈 줄이 있어요. 품명을 넣거나 줄을 지워 주세요.');
    try {
      const e = await api<Estimate>(`estimates/${est.id}`, {
        method: 'PUT',
        body: {
          title: head.title,
          date: head.date,
          discountPct: discount,
          memo: head.memo || null,
          extra: { vatIn: !!extra.vatIn, cut: extra.cut ?? 0, fees: extra.fees ?? [] },
          base: rev,
          items: [...filled, ...feeRows.filter((f) => f.price > 0).map((f) => ({ ...f, _k: 0, _q: undefined }))].map(({ _k, _q, cost, ...r }) => ({ ...r, ...(canSeeCost ? { cost: cost ?? 0 } : {}) })),
        },
      });
      load(e);
      toast('견적을 저장했어요.');
      onChanged();
    } catch (err) {
      toast((err as Error).message);
    }
  };

  const setStatus = async (status: EstimateStatusKey) => {
    if (!est) return;
    if (dirty) return toast('먼저 저장해 주세요.');
    try {
      load(await api<Estimate>(`estimates/${est.id}/status`, { method: 'PATCH', body: { status } }));
      toast(status === 'SENT' ? '발송으로 바꿨어요. 문의 상태도 견적 발송이 돼요.' : '작성중으로 바꿨어요.');
      onChanged();
    } catch (err) {
      toast((err as Error).message);
    }
  };

  const remove = async () => {
    if (!est || !confirm(`v${est.version} 견적(${est.no})을 지울까요?`)) return;
    try {
      await api(`estimates/${est.id}`, { method: 'DELETE' });
      setDirty(false);
      toast('지웠어요.');
      onChanged();
    } catch (err) {
      toast((err as Error).message);
    }
  };

  if (!est) return <Empty>불러오는 중…</Empty>;

  const xlsx = () => quoteXlsx(`견적 ${est.no} ${head.title}`.replace(/[\\/:*?"<>|]/g, ' '), [...rows.filter((x) => x.name.trim()), ...feeRows], totals);
  const view = (
    <a className="btn sm" href={`/print/estimate/${est.id}`} target="_blank" rel="noreferrer">
      손님이 볼 화면
    </a>
  );
  const link = <EstimateLinkButton estimateId={est.id} canWrite={canWrite} dirty={dirty} />;
  const del: QuoteAct[] = canWrite && est.status !== 'CONTRACTED' ? [{ label: '지우기', dan: true, run: () => void remove() }] : [];
  const unusedSpaces = ESTIMATE_SPACES.filter((s) => !spaces.includes(s));

  return (
    <div className="lk-est">
      <div className="col" style={{ gap: 16 }}>
      {/* 머리 */}
      {kit && (
        <div className="lk-qk">
          {kit.state}
          <div className="t">
            <b>{est.no} v{est.version}</b>
            <span>{[`수정 ${md(est.updatedAt)}`, est.byName, kit.diff].filter(Boolean).join(' · ')}</span>
          </div>
          <div className="r">
              {view}
              {link}
              {kit.contract}
              <MoreActs acts={[...kit.round, ...kit.next, { label: '엑셀로 받기', run: xlsx }, ...del]} />
          </div>
        </div>
      )}
      {!kit && <div className="row wrap" style={{ gap: 8 }}>
        <span className="b">{est.no} v{est.version}</span>
        {!projectId && <span className={`tag ${ESTIMATE_TONE[est.status]}`}>{ESTIMATE_STATUS[est.status]}</span>}
        {est.projects.length > 0 && <span className="xs mut">현장: {est.projects.map((p) => p.name).join(', ')}</span>}
        <span className="xs mut">
          {est.byName ? `${est.byName} · ` : ''}수정 {md(est.updatedAt)}
        </span>
        <span className="grow" />
        {!projectId && canWrite && est.status !== 'CONTRACTED' && (
          <button className="btn sm ghost" onClick={() => setStatus(est.status === 'SENT' ? 'DRAFT' : 'SENT')}>
            {est.status === 'SENT' ? '작성중으로 되돌리기' : '발송함으로 표시'}
          </button>
        )}
        <a className="btn sm" href={`/print/estimate/${est.id}`} target="_blank" rel="noreferrer">
          손님이 볼 화면
        </a>
        <button className="btn sm" onClick={() => quoteXlsx(`견적 ${est.no} ${head.title}`.replace(/[\\/:*?"<>|]/g, ' '), [...rows.filter((x) => x.name.trim()), ...feeRows], totals)}>
          엑셀
        </button>
        <EstimateLinkButton estimateId={est.id} canWrite={canWrite} dirty={dirty} />
        {canWrite && est.status !== 'CONTRACTED' && (
          <button className="btn sm ghost dan" onClick={remove}>
            지우기
          </button>
        )}
      </div>}
      {est.status === 'CONTRACTED' && <div className="note xs">계약된 견적이라 고칠 수 없어요. 바꿀 일이 있으면 &lsquo;이 차수 복사&rsquo;로 새 차수를 만들어 고쳐 주세요.</div>}

      {stale && (
        <div className="lk-dl-note">
          <span>{stale}님이 이 견적을 방금 저장했어요. 새로 불러와야 이어서 저장할 수 있어요.</span>
          <button className="btn sm" onClick={() => (!dirty || confirm('내가 고치던 내용은 사라져요. 새로 불러올까요?')) && api<Estimate>(`estimates/${id}`).then(load).catch((e: Error) => toast(e.message))}>
            새로 불러오기
          </button>
        </div>
      )}

      <div className="fg lk-esthead">
        <div>
          <label>공사명</label>
          <input value={head.title} disabled={locked} onChange={(e) => (setHead({ ...head, title: e.target.value }), setDirty(true))} />
        </div>
        <div>
          <label>견적일</label>
          <DateInput value={head.date} disabled={locked} onChange={(e) => (setHead({ ...head, date: e.target.value }), setDirty(true))} />
        </div>
        <div>
          <label>할인 (%)</label>
          <input
            value={head.discountPct}
            disabled={locked}
            inputMode="decimal"
            onChange={(e) => (setHead({ ...head, discountPct: e.target.value.replace(/[^\d.]/g, '') }), setDirty(true))}
          />
        </div>
      </div>

      {/* 공간별 줄 */}
      <div className="row wrap" style={{ gap: 8 }}>
        {!locked && (
          <button className="btn sm" onClick={() => setTpl(true)}>
            템플릿 · 단가표에서 넣기
          </button>
        )}
        {!locked && projectId && (
          <button className="btn sm" onClick={() => setPast(true)}>
            지난 견적에서 가져오기
          </button>
        )}
        <span className="grow" />
        {fp.list.length > 0 && (
          <button className={`btn sm${planOn ? ' acc' : ''}`} aria-pressed={planOn} onClick={() => (by === 'space' && plan ? setPlan(false) : (setPlan(true), setBy('space')), setPickSpace(null))}>
            평면도로 보기
          </button>
        )}
        <div className="seg">
          <button className={by === 'space' ? 'on' : ''} aria-pressed={by === 'space'} onClick={() => setBy('space')}>
            공간별
          </button>
          <button className={by === 'trade' ? 'on' : ''} aria-pressed={by === 'trade'} onClick={() => (setBy('trade'), setTools(null))}>
            공정별
          </button>
        </div>
      </div>
      {planOn && fp.design && <EstimatePlan design={fp.design} list={fp.list} onDesign={fp.pick} sums={spaceSums} pick={pickSpace} onPick={setPickSpace} />}
      {spaces.length === 0 && <Empty>아래에서 공간을 추가하고 항목을 넣어 주세요.</Empty>}
      {planOn && pickSpace && shown.length === 0 && <Empty>{pickSpace}에는 아직 견적 줄이 없어요.</Empty>}
      {shown.map((space) => {
        const si = spaces.indexOf(space);
        const rs = rows.filter((r) => r[by] === space);
        const sub = rs.reduce((a, r) => a + lineAmount(r), 0);
        return (
          <section key={space} className="lk-grp">
            <header>
              <h3>{space}</h3>
              <span className="sm mut">{rs.filter((r) => r.name.trim()).length}개</span>
              {!locked && by === 'space' && (
                <button className="btn xs ghost" aria-expanded={tools === space} onClick={() => setTools(tools === space ? null : space)} aria-label={`${space} 순서 · 이름 바꾸기`}>
                  <Icon name="more" size={18} />
                </button>
              )}
              <span className="grow" />
              <b>{full(sub)}원</b>
            </header>
            {!locked && tools === space && (
              <div className="row wrap" style={{ gap: 4, padding: '0 12px 8px' }}>
                <button className="btn sm ghost" disabled={si === 0} onClick={() => moveSpace(space, -1)}>
                  위로
                </button>
                <button className="btn sm ghost" disabled={si === spaces.length - 1} onClick={() => moveSpace(space, 1)}>
                  아래로
                </button>
                <button className="btn sm ghost" onClick={() => renameSpace(space)}>
                  이름 바꾸기
                </button>
                <button className="btn sm ghost dan" onClick={() => removeSpace(space)}>
                  공간 삭제
                </button>
              </div>
            )}
            {rs.map((r) =>
              !locked && openK === r._k ? (
                <div key={r._k} className="ed" onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT' && setOpenK(null)}>
                  <label className="w2">
                    품명
                    <input autoFocus={!r.name} value={r.name} onChange={(e) => edit(r._k, { name: e.target.value })} placeholder="예: 강마루 시공" />
                  </label>
                  <label>
                    공종
                    <select value={r.trade} onChange={(e) => edit(r._k, { trade: e.target.value })}>
                      <TradeOptions keep={r.trade} />
                    </select>
                  </label>
                  <label>
                    규격 · 자재
                    <input value={r.spec ?? ''} onChange={(e) => edit(r._k, { spec: e.target.value || null })} />
                  </label>
                  <label>
                    수량
                    <input
                      value={r._q ?? String(r.qty)}
                      inputMode="decimal"
                      onChange={(e) => {
                        const v = e.target.value.replace(/[^\d.]/g, '');
                        edit(r._k, { _q: v, qty: Number(v) || 0 });
                      }}
                    />
                  </label>
                  <label>
                    단위
                    <input value={r.unit} list="est-units" onChange={(e) => edit(r._k, { unit: e.target.value })} />
                  </label>
                  <label>
                    단가
                    <MoneyInput calc ariaLabel="단가" value={full(r.price)} onChange={(v) => edit(r._k, { price: num(v) ?? 0 })} />
                  </label>
                  {canSeeCost && (
                    <label>
                      원가 · 회사만
                      <input value={full(r.cost ?? 0)} inputMode="numeric" onChange={(e) => edit(r._k, { cost: num(e.target.value) ?? 0 })} />
                    </label>
                  )}
                  <div className="foot">
                    <button className="btn sm ghost dan" onClick={() => removeRow(r._k)}>
                      줄 지우기
                    </button>
                    <span className="grow" />
                    <b>{full(lineAmount(r))}원</b>
                    <button className="btn sm on" onClick={() => setOpenK(null)}>
                      확인
                    </button>
                  </div>
                </div>
              ) : (
                <button key={r._k} className="el" disabled={locked} onClick={() => setOpenK(r._k)}>
                  <span className="grow">
                    <b>{r.name || '품명을 넣어 주세요'}</b>
                    <span className="sm mut">{[by === 'space' ? r.trade : r.space, r.spec, r.qty !== 1 ? `${r.qty}${r.unit} × ${full(r.price)}` : ''].filter(Boolean).join(' · ')}</span>
                  </span>
                  <b className="amt">{full(lineAmount(r))}</b>
                  {!locked && <Icon name="pen" size={16} />}
                </button>
              ),
            )}
            {!locked && by === 'space' && (
              <div className="row wrap" style={{ gap: 4 }}>
                <button className="btn sm ghost add" onClick={() => addRow(space)}>
                  <Icon name="plus" size={18} />
                  {space}에 항목 추가
                </button>
                <button className="btn sm ghost" onClick={() => setPicking(space)}>
                  마감재에서 고르기
                </button>
              </div>
            )}
          </section>
        );
      })}
      <Fees fees={extra.fees ?? []} rows={feeRows} locked={locked} onChange={(fees) => setExtra({ fees })} />
      {past && projectId && (
        <PastQuotes
          pid={projectId}
          current={id}
          onClose={() => setPast(false)}
          onApply={(lines) => {
            applyLines(lines, false);
            setPast(false);
          }}
        />
      )}
      {tpl && (
        <TemplatePicker
          pyeong={est.lead.areaPyeong}
          canSeeCost={canSeeCost}
          hasRows={rows.some((r) => r.name.trim())}
          onClose={() => setTpl(false)}
          onApply={applyLines}
        />
      )}
      {picking && <MaterialPicker space={picking} canSeeCost={canSeeCost} onClose={() => setPicking(null)} onPick={(items) => addRows(picking, items)} />}
      <datalist id="est-units">
        {ESTIMATE_UNITS.map((u) => (
          <option key={u} value={u} />
        ))}
      </datalist>

      {!locked && by === 'space' && (
        <div className="row wrap" style={{ gap: 6 }}>
          <span className="sm mut">공간 추가</span>
          {unusedSpaces.map((s) => (
            <button key={s} className="btn sm ghost" onClick={() => addSpace(s)}>
              + {s}
            </button>
          ))}
          <input
            value={newSpace}
            onChange={(e) => setNewSpace(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && addSpace(newSpace)}
            placeholder="직접 입력 후 Enter"
            style={{ width: 150 }}
          />
        </div>
      )}

      <div>
        <label>비고 (견적서 아래에 손님에게 보여요)</label>
        <textarea
          rows={4}
          value={head.memo}
          disabled={locked}
          onChange={(e) => (setHead({ ...head, memo: e.target.value }), setDirty(true))}
          placeholder="예: 가전 · 조명기구 별도, 엘리베이터 보양비 포함"
          style={{ marginTop: 8 }}
        />
      </div>
      </div>

      {/* 합계: 늘 보인다. 휴대폰에서는 아래에 붙는다 */}
      <aside className="lk-sum">
        <div className="tot">
          <span className="sm mut">손님이 낼 금액</span>
          <b>{full(totals.total)}원</b>
        </div>
        <div className="more">
          {(totals.discount > 0 || totals.cut > 0) && <Line label="공사금액" v={totals.sale} />}
          {totals.discount > 0 && <Line label={`할인 (${discount}%)`} v={-totals.discount} />}
          {totals.cut > 0 && <Line label="단수 조정" v={-totals.cut} />}
          <Line label="공급가" v={totals.supply} />
          <Line label="부가세 (10%)" v={totals.vat} />
          {!locked && (
            <>
              <label>
                단가의 부가세
                <select value={extra.vatIn ? 'in' : 'out'} onChange={(e) => setExtra({ vatIn: e.target.value === 'in' })}>
                  <option value="out">별도 (합계에 더하기)</option>
                  <option value="in">포함</option>
                </select>
              </label>
              <label>
                단수 조정
                <select
                  value={totals.cut ? 'on' : '0'}
                  onChange={(e) => {
                    const unit = Number(e.target.value);
                    if (e.target.value !== 'on') setExtra({ cut: unit ? (totals.sale - totals.discount) % unit : 0 });
                  }}
                >
                  <option value="0">안 함</option>
                  {totals.cut > 0 && <option value="on">{full(totals.cut)}원 깎음</option>}
                  <option value="1000">천 원 밑 버리기</option>
                  <option value="10000">만 원 밑 버리기</option>
                  <option value="100000">10만 원 밑 버리기</option>
                </select>
              </label>
            </>
          )}
        </div>
        {canSeeCost && totals.cost !== null && (
          <div className="own">
            <div className="lab">
              <Icon name="lock" size={16} />
              회사만 봐요
            </div>
            <div className="row">
              <b>이익{totals.margin !== null ? ` ${Math.round(totals.margin * 1000) / 10}%` : ''}</b>
              <span className="grow" />
              <span>{won(totals.profit ?? 0)}</span>
            </div>
            <div className="row sm lab">
              원가
              <span className="grow" />
              {full(totals.cost)}
            </div>
          </div>
        )}
        {!locked && (
          <button className="btn acc" onClick={save} disabled={!dirty}>
            {dirty ? '견적 저장' : '저장됐어요'}
          </button>
        )}
      </aside>
    </div>
  );
}

/** 경비 · 요율: 공사비의 몇 % 로 붙는 줄 */
/** 요율 칸: 적는 대로 금액에 반영한다. "5." 처럼 적는 중인 글자는 그대로 두고, 0~100 이 아니면 칸을 떠날 때 되돌린다 */
function FeeRate({ name, rate, locked, onRate }: { name: string; rate: number; locked: boolean; onRate: (rate: number) => void }) {
  const [text, setText] = useState(String(rate));
  const parse = (t: string) => (t.trim() === '' ? NaN : Math.round(Number(t) * 100) / 100);
  // 바깥에서 바뀐 요율(새로 불러오기 등)은 칸에도
  useEffect(() => setText((t) => (parse(t) === rate ? t : String(rate))), [rate]);
  return (
    <input
      value={text}
      inputMode="decimal"
      aria-label={`${name} 요율`}
      disabled={locked}
      onChange={(e) => {
        const t = e.target.value.replace(/[^\d.]/g, '');
        setText(t);
        const v = parse(t);
        if (v >= 0 && v <= 100 && v !== rate) onRate(v);
      }}
      onBlur={() => {
        const v = parse(text);
        if (!(v >= 0 && v <= 100)) {
          if (text.trim()) toast('요율은 0~100 사이로 적어 주세요.');
          setText(String(rate));
        } else setText(String(v));
      }}
    />
  );
}

function Fees({ fees, rows, locked, onChange }: { fees: EstimateFee[]; rows: EstimateItem[]; locked: boolean; onChange: (f: EstimateFee[]) => void }) {
  if (locked && !fees.length) return null;
  const left = FEE_PRESETS.filter((p) => !fees.some((f) => f.name === p.name));
  return (
    <section className="lk-grp">
      <header>
        <h3>{FEE_SPACE}</h3>
        <span className="grow" />
        {rows.length > 0 && <b>{full(rows.reduce((a, r) => a + r.price, 0))}원</b>}
      </header>
      {fees.map((f, i) => (
        <div key={f.name} className="lk-dl-fee">
          <span className="grow">{f.name}</span>
          <label>
            <span className="sm mut">공사비의</span>
            <FeeRate name={f.name} rate={f.rate} locked={locked} onRate={(rate) => onChange(fees.map((x, k) => (k === i ? { ...x, rate } : x)))} />
            <span className="sm mut">%</span>
          </label>
          <b>{full(rows[i]?.price ?? 0)}</b>
          {!locked && (
            <button className="btn sm ghost" aria-label={`${f.name} 빼기`} onClick={() => onChange(fees.filter((_, k) => k !== i))}>
              <Icon name="x" size={16} />
            </button>
          )}
        </div>
      ))}
      {!locked && left.length > 0 && (
        <div className="row" style={{ padding: '4px 12px' }}>
          <select
            aria-label="경비 · 요율 더하기"
            value=""
            style={{ width: 'auto' }}
            onChange={(e) => {
              const p = left.find((x) => x.name === e.target.value);
              if (p) onChange([...fees, { ...p }]);
            }}
          >
            <option value="">경비 · 요율 더하기</option>
            {left.map((p) => (
              <option key={p.name} value={p.name}>
                {p.name} {p.rate}%
              </option>
            ))}
          </select>
        </div>
      )}
    </section>
  );
}

function Line({ label, v }: { label: string; v: number }) {
  return (
    <div className="row sm">
      <span className="mut">{label}</span>
      <span className="grow" />
      <span>{full(v)}</span>
    </div>
  );
}
