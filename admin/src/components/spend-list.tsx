'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EXPENSE_KINDS, SPEND_METHODS, spendDeduct } from '@the-besir/shared';
import { Empty, Icon, toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { full } from './interior';
import { CardsDlg, DetailDlg, ExcelDlg, ExportDlg, OptDlg, PricesDlg, PrintPickDlg, RecurringDlg, exportSpend } from './spend-dialogs';
import { SpendForm, type SpendTool } from './spend-form';
import { Dlg, KindTag, PayPill, PeriodPick, SiteDot, W, copyText, isDone, kindLabel, man, mdw, methodLabel, periodInit, periodLabel, periodRange, pickFiles, siteName, useOutside, usePhone, vatLabel, type Boot, type Period, type SpendList, type SpendRow } from './spend-lib';

type Filter = { kind: string; method: string; vendor: string; sort: 'new' | 'old' };
const NO_FILTER: Filter = { kind: '', method: '', vendor: '', sort: 'new' };
type Only = '' | 'auto' | 'invoice' | 'issue' | 'order';
type View = 'date' | 'trade' | 'payee';
const PAGE = 50;
/** 자재 · 인건 · 외주 · 경비에 들지 않는 옛 기록까지 */
const KINDS = [...EXPENSE_KINDS, '기타'];

/**
 * 지출 목록. 위에 거래 추가 카드(휴대폰은 떠 있는 버튼), 아래에 날짜별 거래 줄.
 * fixedProjectId 가 있으면 그 현장 것만 보여 주고 보기 방식(전체 · 공정별 · 거래처별)을 고를 수 있다.
 */
export function SpendPanel({ boot, onBoot, fixedProjectId, onChanged }: { boot: Boot; onBoot: (b: Boot) => void; fixedProjectId?: string; onChanged?: () => void }) {
  const phone = usePhone();
  const [scope, setScope] = useState('all');
  const [period, setPeriod] = useState<Period>(() => periodInit(boot.today));
  const [q, setQ] = useState('');
  const [pay, setPay] = useState<'' | 'wait' | 'done'>('');
  const [filter, setFilter] = useState<Filter>(NO_FILTER);
  const [only, setOnly] = useState<Only>('');
  const [view, setView] = useState<View>('date');
  const [limit, setLimit] = useState(PAGE);
  const [data, setData] = useState<SpendList | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<string | null>(null);
  const [tool, setTool] = useState<SpendTool | 'filter' | 'prices' | 'print' | 'export' | null>(null);
  const [menu, setMenu] = useState(false);
  const [sheet, setSheet] = useState<{ quick?: File[] } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const quickIn = useRef<HTMLInputElement>(null);
  useOutside(menuRef, () => setMenu(false), menu);
  const fabOff = useScrollDown(phone);

  const qs = useMemo(() => {
    const p = new URLSearchParams();
    if (fixedProjectId) p.set('projectId', fixedProjectId);
    else if (['active', 'done', 'office'].includes(scope)) p.set('scope', scope);
    else if (scope !== 'all') p.set('projectId', scope);
    const r = periodRange(period, boot.today);
    if (r.from) p.set('from', r.from);
    if (r.to) p.set('to', r.to);
    if (q.trim()) p.set('q', q.trim());
    if (pay) p.set('pay', pay);
    if (filter.kind) p.set('kind', filter.kind);
    if (filter.method) p.set('method', filter.method);
    if (filter.vendor.startsWith('v:')) p.set('vendorId', filter.vendor.slice(2));
    if (filter.sort === 'old') p.set('sort', 'old');
    if (only) p.set('only', only);
    return p;
  }, [fixedProjectId, scope, period, boot.today, q, pay, filter, only]);
  const grouped = view !== 'date';

  const load = useCallback(() => {
    const p = new URLSearchParams(qs);
    p.set('limit', String(grouped ? 5000 : limit));
    api<SpendList>(`spend/list?${p}`)
      .then(setData)
      .catch((e: Error) => toast(e.message));
  }, [qs, limit, grouped]);
  useEffect(() => {
    const t = setTimeout(load, q ? 250 : 0);
    return () => clearTimeout(t);
  }, [load, q]);
  const changed = () => {
    load();
    onChanged?.();
  };

  const rows = useMemo(() => data?.rows ?? [], [data]);
  const filterCount = (filter.kind ? 1 : 0) + (filter.method ? 1 : 0) + (filter.vendor ? 1 : 0) + (filter.sort === 'old' ? 1 : 0);
  const picked = rows.filter((r) => sel.has(r.id));
  const pickedSum = picked.reduce((a, r) => a + (r.signed ?? 0), 0);

  const toggle = async (ids: string[], paid: boolean) => {
    try {
      const out = await api<SpendRow[]>('spend/paid', { body: { ids, paid } });
      setData((d) => (d ? { ...d, rows: d.rows.map((r) => out.find((o) => o.id === r.id) ?? r) } : d));
      toast(paid ? (ids.length > 1 ? `${ids.length}건을 결제 확인으로 바꿨어요.` : '결제 확인으로 바꿨어요.') : '결제 대기로 되돌렸어요.');
      changed();
    } catch (e) {
      toast((e as Error).message);
    }
  };
  const remove = async (r: SpendRow) => {
    if (!confirm(`‘${r.item}’ ${r.amount != null ? W(r.amount) : ''} 지출을 지울까요? 되돌릴 수 없어요.`)) return;
    try {
      await api(`spend/${r.id}`, { method: 'DELETE' });
      toast('지웠어요.');
      changed();
    } catch (e) {
      toast((e as Error).message);
    }
  };
  const fetchAll = async () => {
    const p = new URLSearchParams(qs);
    p.set('limit', '5000');
    return (await api<SpendList>(`spend/list?${p}`)).rows;
  };
  const title = `${fixedProjectId ? (boot.projects.find((p) => p.id === fixedProjectId)?.name ?? '현장') : scope === 'all' ? '전체 현장' : scope === 'active' ? '진행 현장' : scope === 'done' ? '완료 현장' : scope === 'office' ? '사무실' : (boot.projects.find((p) => p.id === scope)?.name ?? '')} · ${periodLabel(period, boot.today)}`;

  /* 묶어 보기 */
  const groups = useMemo(() => {
    const m = new Map<string, SpendRow[]>();
    // 나눠 낸 회차는 날짜가 달라도 가장 먼저 나온 날짜에 한 묶음으로 둔다
    const at = new Map<string, string>();
    for (const r of rows) if (r.splitGroup && r.splitLabel && !at.has(r.splitGroup)) at.set(r.splitGroup, r.date.slice(0, 10));
    for (const r of rows) {
      const k = view === 'date' ? ((r.splitGroup && at.get(r.splitGroup)) ?? r.date.slice(0, 10)) : view === 'trade' ? r.trade || '공정 없음' : r.payee || '거래처 없음';
      m.set(k, [...(m.get(k) ?? []), r]);
    }
    const list = [...m.entries()].map(([key, items]) => ({ key, items, sum: items.reduce((a, r) => a + (r.signed ?? 0), 0) }));
    return view === 'date' ? list : list.sort((a, b) => b.sum - a.sum);
  }, [rows, view]);

  const form = boot.canAdd ? (
    <SpendForm
      boot={boot}
      fixedProjectId={fixedProjectId}
      quick={sheet?.quick}
      onBoot={onBoot}
      onTool={setTool}
      onSaved={() => {
        setSheet(null);
        changed();
      }}
    />
  ) : null;

  return (
    <div className="lk-sp">
      {!phone && form}

      {/* 요약 */}
      {data && (
        <div className="lk-sp-sum">
          <div className="main">
            <span className="l">{title}</span>
            <b className="v">{boot.canSeeCost || data.sum ? W(data.sum) : '금액은 내가 적은 것만 보여요'}</b>
            <span className="s">
              {data.total}건{data.waitCount > 0 ? ` · 결제 대기 ${data.waitCount}건${boot.canSeeCost || data.waitSum ? ` ${W(data.waitSum)}` : ''}` : ' · 모두 결제 확인'}
            </span>
          </div>
          <div className="kinds">
            {KINDS.filter((k) => k !== '기타' || data.byKind[k] || filter.kind === k).map((k) => (
              <button key={k} type="button" className={`lk-sp-kindsum ${filter.kind === k ? 'on' : ''}`} aria-pressed={filter.kind === k} onClick={() => setFilter((f) => ({ ...f, kind: f.kind === k ? '' : k }))}>
                <span>{kindLabel(k)}</span>
                <b>{boot.canSeeCost || data.byKind[k] ? man(data.byKind[k] ?? 0) : '비공개'}</b>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* 조건 */}
      <div className="lk-sp-bar">
        {!fixedProjectId && (
          <select className="lk-sp-scope" aria-label="현장 범위" value={scope} onChange={(e) => (setScope(e.target.value), setLimit(PAGE))}>
            <option value="all">전체 현장</option>
            <option value="active">진행 현장만</option>
            <option value="done">완료 현장만</option>
            <option value="office">사무실 (회사 경비)</option>
            {boot.projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {isDone(p.status) ? ' · 완료' : ''}
              </option>
            ))}
          </select>
        )}
        <PeriodPick value={period} onChange={(p) => (setPeriod(p), setLimit(PAGE))} today={boot.today} />
        <div className="lk-find lk-sp-search" data-guard-skip>
          <Icon name="search" size={16} />
          <input value={q} aria-label="지출 찾기" placeholder="내역 · 거래처 · 메모 찾기" onChange={(e) => setQ(e.target.value)} />
          {q && (
            <button type="button" aria-label="찾는 말 지우기" onClick={() => setQ('')}>
              <Icon name="x" size={14} />
            </button>
          )}
        </div>
        <div className="seg" role="group" aria-label="결제 상태">
          {(
            [
              ['', '전체'],
              ['wait', '대기'],
              ['done', '확인'],
            ] as const
          ).map(([k, l]) => (
            <button key={k} type="button" className={pay === k ? 'on' : ''} onClick={() => setPay(k)}>
              {l}
            </button>
          ))}
        </div>
        <span className="grow" />
        {fixedProjectId && (
          <div className="seg" role="group" aria-label="보기 방식">
            {(
              [
                ['date', '전체'],
                ['trade', '공정별'],
                ['payee', '거래처별'],
              ] as const
            ).map(([k, l]) => (
              <button key={k} type="button" className={view === k ? 'on' : ''} onClick={() => setView(k)}>
                {l}
              </button>
            ))}
          </div>
        )}
        <button type="button" className={`btn sm ${filterCount ? 'on' : ''}`} onClick={() => setTool('filter')}>
          <Icon name="filter" size={16} />
          필터{filterCount ? ` ${filterCount}` : ''}
        </button>
        <div className="lk-sp-menuwrap pc" ref={menuRef}>
          <button type="button" className="btn sm" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((x) => !x)}>
            <Icon name="printer" size={16} />
            인쇄 · 엑셀
            <Icon name="chevD" size={14} />
          </button>
          {menu && (
            <div className="lk-sp-pop lk-sp-menu" role="menu">
              <button role="menuitem" onClick={() => (setMenu(false), setTool('print'))}>
                <Icon name="printer" size={16} />
                지출 내역서 인쇄
                <small>{selecting && sel.size ? `고른 ${sel.size}건만` : '지금 조건 전체'}</small>
              </button>
              <button
                role="menuitem"
                onClick={() => {
                  setMenu(false);
                  if (selecting && sel.size) exportSpend(picked, title);
                  else setTool('export');
                }}
              >
                <Icon name="download" size={16} />
                엑셀로 받기
                <small>{selecting && sel.size ? `고른 ${sel.size}건만` : '현장 · 기간을 고르고 건수를 확인해요'}</small>
              </button>
              <button role="menuitem" onClick={() => (setMenu(false), setSelecting(true))}>
                <Icon name="checkbox" size={16} />
                골라서 합계 보기
                <small>고른 것만 인쇄 · 한 번에 결제 확인</small>
              </button>
              <button role="menuitem" onClick={() => (setMenu(false), setTool('prices'))}>
                <Icon name="coin" size={16} />
                자재 가격 추적
                <small>품목별 단가 · 자재상 비교</small>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* 챙길 것 */}
      {data && (data.autoCount > 0 || data.issueCount > 0 || data.orderCount > 0 || (boot.opts.invoice && data.invoiceMissing > 0) || only) && (
        <div className="lk-sp-flags">
          {(data.orderCount > 0 || only === 'order') && (
            <button type="button" className={`chip ${only === 'order' ? 'on' : ''}`} onClick={() => setOnly(only === 'order' ? '' : 'order')}>
              발주 진행 {data.orderCount}건
            </button>
          )}
          {(data.issueCount > 0 || only === 'issue') && (
            <button type="button" className={`chip warn ${only === 'issue' ? 'on' : ''}`} onClick={() => setOnly(only === 'issue' ? '' : 'issue')}>
              <Icon name="alert" size={14} />
              입고 문제 {data.issueCount}건
            </button>
          )}
          {(data.autoCount > 0 || only === 'auto') && (
            <button type="button" className={`chip ${only === 'auto' ? 'on' : ''}`} title="공정을 고르지 않아 ‘기타’로 들어간 지출이에요" onClick={() => setOnly(only === 'auto' ? '' : 'auto')}>
              공정 없이 ‘기타’로 들어간 {data.autoCount}건 모아 보기
            </button>
          )}
          {boot.opts.invoice && (data.invoiceMissing > 0 || only === 'invoice') && (
            <button type="button" className={`chip ${only === 'invoice' ? 'on' : ''}`} onClick={() => setOnly(only === 'invoice' ? '' : 'invoice')}>
              계산서 미확인 {data.invoiceMissing}건
            </button>
          )}
          {only && (
            <button type="button" className="btn xs ghost" onClick={() => setOnly('')}>
              모아 보기 끝내기
            </button>
          )}
        </div>
      )}

      {/* 목록 */}
      {!data ? (
        <p className="empty">불러오는 중…</p>
      ) : rows.length === 0 ? (
        <Empty>조건에 맞는 지출이 없어요. {q || pay || filterCount || only || period.mode !== 'all' ? '기간이나 필터를 바꿔 보세요.' : '위 카드에서 첫 지출을 추가해 보세요. 영수증을 올리면 읽어서 채워 줘요.'}</Empty>
      ) : (
        <div className="lk-sp-feed">
          {groups.map((g) => (
            <section key={g.key} className="lk-sp-day">
              <header>
                <b>{view === 'date' ? mdw(g.key) : g.key}</b>
                <span>
                  {g.items.length}건{g.items.some((r) => r.signed != null) ? ` · ${W(g.sum)}` : ''}
                </span>
                {view !== 'date' && data.sum > 0 && <span className="share">{Math.round((g.sum / data.sum) * 100)}%</span>}
              </header>
              <Bundles
                items={g.items}
                view={view}
                render={(r) => (
                  <Row
                    key={r.id}
                    r={r}
                    boot={boot}
                    showDate={view !== 'date' || !!r.splitLabel}
                    hideSite={!!fixedProjectId}
                    selecting={selecting}
                    checked={sel.has(r.id)}
                    onCheck={(v) =>
                      setSel((s) => {
                        const n = new Set(s);
                        if (v) n.add(r.id);
                        else n.delete(r.id);
                        return n;
                      })
                    }
                    onOpen={() => setOpen(r.id)}
                    onPay={() => toggle([r.id], !r.paid)}
                    onInvoice={async () => {
                      try {
                        const o = await api<SpendRow>(`spend/${r.id}/invoice`, { body: {} });
                        setData((d) => (d ? { ...d, rows: d.rows.map((x) => (x.id === o.id ? o : x)) } : d));
                        toast(o.invoiceOn ? '계산서 받음으로 표시했어요.' : '계산서 미확인으로 되돌렸어요.');
                        load();
                      } catch (e) {
                        toast((e as Error).message);
                      }
                    }}
                    onRemove={() => remove(r)}
                  />
                )}
                onPayAll={(ids, paid) => toggle(ids, paid)}
                canPay={boot.canSeeCost && boot.canWrite}
              />
            </section>
          ))}
          {!grouped && data.total > rows.length && (
            <button type="button" className="btn lk-sp-morebtn" onClick={() => setLimit((n) => n + PAGE)}>
              {Math.min(PAGE, data.total - rows.length)}건 더 보기 · 남은 {data.total - rows.length}건
            </button>
          )}
        </div>
      )}

      {/* 골라서 합계 */}
      {selecting && (
        <SelectBox
          count={picked.length}
          sum={pickedSum}
          onAll={() => setSel(new Set(rows.map((r) => r.id)))}
          onNone={() => setSel(new Set())}
          onPrint={() => setTool('print')}
          onPaid={
            boot.canSeeCost && boot.canWrite && picked.some((r) => !r.paid)
              ? () =>
                  toggle(
                    picked.filter((r) => !r.paid).map((r) => r.id),
                    true,
                  )
              : undefined
          }
          onEnd={() => (setSelecting(false), setSel(new Set()))}
        />
      )}

      {/* 휴대폰: 떠 있는 추가 버튼 */}
      {phone && boot.canAdd && !sheet && !open && !tool && (
        <div className={`lk-sp-fab ${fabOff ? 'off' : ''}`}>
          <button type="button" className="btn" onClick={() => quickIn.current?.click()}>
            <Icon name="camera" size={18} />
            빠른추가
          </button>
          <button type="button" className="btn acc" onClick={() => setSheet({})}>
            <Icon name="plus" size={18} />
            거래추가
          </button>
          <input
            ref={quickIn}
            type="file"
            accept="image/*,application/pdf"
            multiple
            hidden
            onChange={(e) => {
              const fs = pickFiles(e.target.files);
              e.target.value = '';
              if (fs.length) setSheet({ quick: fs });
            }}
          />
        </div>
      )}
      {phone && sheet && (
        <Dlg title="거래 추가" sub="영수증을 올리면 읽어서 채워요." onClose={() => setSheet(null)} wide>
          {form}
        </Dlg>
      )}

      {open && <DetailDlg id={open} boot={boot} onBoot={onBoot} siblings={rows} onClose={() => setOpen(null)} onChanged={changed} onOpen={setOpen} />}
      {tool === 'filter' && <FilterDlg boot={boot} value={filter} onChange={setFilter} onClose={() => setTool(null)} />}
      {tool === 'recurring' && <RecurringDlg boot={boot} onClose={() => setTool(null)} onChanged={changed} />}
      {tool === 'excel' && <ExcelDlg boot={boot} onClose={() => setTool(null)} onDone={changed} />}
      {tool === 'cards' && <CardsDlg boot={boot} onBoot={onBoot} onClose={() => setTool(null)} />}
      {(tool === 'paySchedule' || tool === 'invoice') && <OptDlg which={tool} boot={boot} onBoot={onBoot} onClose={() => (setTool(null), load())} />}
      {tool === 'prices' && <PricesDlg canWrite={boot.canWrite} onClose={() => setTool(null)} />}
      {tool === 'print' && <PrintPickDlg title={title} picked={selecting && sel.size ? picked : null} fetchAll={fetchAll} fetchBase={async () => (await api<SpendList>(`spend/list?limit=5000${fixedProjectId ? `&projectId=${fixedProjectId}` : ''}`)).rows} today={boot.today} onClose={() => setTool(null)} />}
      {tool === 'export' && <ExportDlg boot={boot} fixedProjectId={fixedProjectId} scope={fixedProjectId ?? scope} period={period} onClose={() => setTool(null)} />}
    </div>
  );
}

/** 아래로 읽어 내려가는 동안 참. 떠 있는 단추가 목록 글을 덮지 않게 치운다 */
function useScrollDown(on: boolean) {
  const [down, setDown] = useState(false);
  useEffect(() => {
    if (!on) return;
    let last = window.scrollY;
    const f = () => {
      const y = window.scrollY;
      if (Math.abs(y - last) < 8) return;
      setDown(y > last && y > 80);
      last = y;
    };
    window.addEventListener('scroll', f, { passive: true });
    return () => window.removeEventListener('scroll', f);
  }, [on]);
  return on && down;
}

/** 같은 묶음(한 번에 입금 · 분할 지급)은 한 덩어리로 묶어 보여 준다 */
function Bundles({ items, view, render, onPayAll, canPay }: { items: SpendRow[]; view: View; render: (r: SpendRow) => React.ReactNode; onPayAll: (ids: string[], paid: boolean) => void; canPay: boolean }) {
  const out: React.ReactNode[] = [];
  const done = new Set<string>();
  for (const r of items) {
    if (done.has(r.id)) continue;
    const mates = r.splitGroup && view === 'date' ? items.filter((x) => x.splitGroup === r.splitGroup) : [r];
    mates.forEach((m) => done.add(m.id));
    if (mates.length < 2) {
      out.push(render(r));
      continue;
    }
    const allPaid = mates.every((m) => m.paid);
    const sum = mates.reduce((a, m) => a + (m.signed ?? 0), 0);
    out.push(
      <div key={`g-${r.splitGroup}`} className="lk-sp-bundle">
        <div className="head">
          <Icon name="link" size={16} />
          <b>{r.splitLabel ? '분할 지급' : '한 번에 입금 묶음'}</b>
          <span>
            {mates.length}건{mates.some((x) => x.signed != null) ? ` · ${W(sum)}` : ''}
            {r.payee ? ` · ${r.payee}` : ''}
          </span>
          <span className="grow" />
          {canPay && (
            <button
              type="button"
              className="btn xs"
              onClick={() =>
                onPayAll(
                  mates.map((m) => m.id),
                  !allPaid,
                )
              }
            >
              묶음 전체 {allPaid ? '대기로' : '확인으로'}
            </button>
          )}
        </div>
        {mates.map(render)}
      </div>,
    );
  }
  return <>{out}</>;
}

function Row({ r, boot, showDate, hideSite, selecting, checked, onCheck, onOpen, onPay, onInvoice, onRemove }: { r: SpendRow; boot: Boot; showDate: boolean; hideSite: boolean; selecting: boolean; checked: boolean; onCheck: (v: boolean) => void; onOpen: () => void; onPay: () => void; onInvoice: () => void; onRemove: () => void }) {
  const [all, setAll] = useState(false);
  const [wk, setWk] = useState(false);
  const mine = boot.canSeeCost || r.amount != null;
  // 계산서는 부가세를 넣어 계좌이체한 돈에만 챙긴다 (서버의 '계산서 미확인'과 같은 기준)
  const invoice = boot.opts.invoice && !r.company && (r.invoiceOn || (r.method === '계좌이체' && (r.vatType ?? '포함') === '포함'));
  const sub = [r.payee, methodLabel(r), r.vatType ? vatLabel(r.vatType) : '', r.requestedByName ? `${r.requestedByName} 적음` : ''].filter(Boolean).join(' · ');
  const stageTag = r.status === 'REQUESTED' ? '발주 요청' : r.status === 'ORDERED' ? '발주 완료 · 입고 전' : null;
  return (
    <>
      <article className={`lk-sp-row ${checked ? 'sel' : ''} ${r.refund ? 'refund' : ''}`}>
        {selecting && (
          <label className="pick">
            <input type="checkbox" checked={checked} aria-label={`${r.item} 고르기`} onChange={(e) => onCheck(e.target.checked)} />
          </label>
        )}
        <button type="button" className="body" onClick={selecting ? () => onCheck(!checked) : onOpen}>
          <span className="where">
            {!hideSite && (
              <span className="site">
                <SiteDot p={r.project} />
                {siteName(r)}
                {r.project && isDone(r.project.status) && <span className="tag">완료 현장</span>}
              </span>
            )}
            <span className="meta">
              {showDate && <span>{r.date.slice(5).replace('-', '/')}</span>}
              <KindTag kind={r.kind} />
              {r.trade && (
                <span className={r.auto ? 'auto' : ''} title={r.auto ? '공정을 고르지 않아 자동으로 들어갔어요' : undefined}>
                  {r.trade}
                </span>
              )}
            </span>
          </span>
          <span className="what">
            <b className={all ? 'all' : ''}>
              {r.splitLabel && <span className="tag pre">{r.splitLabel}</span>}
              {r.item}
            </b>
            <span className="sub">
              {sub}
              {r.memo ? ` · ${r.memo}` : ''}
            </span>
            <span className="marks">
              {r.refund && <span className="tag blu">환불</span>}
              {r.isPrivate && (
                <span className="tag" title="원가 열람 권한이 있는 사람과 적은 사람만 봐요">
                  <Icon name="lock" size={12} />
                  비공개
                </span>
              )}
              {r.deduct && <span className="tag">{r.deduct === 'tax33' ? '3.3% 공제' : '고용보험 0.9%'}</span>}
              {r.recurringId && (
                <span className="tag">
                  <Icon name="repeat" size={12} />
                  반복
                </span>
              )}
              {r.src === 'receipt' && <span className="tag">영수증 읽기</span>}
              {r.src === 'excel' && <span className="tag">엑셀</span>}
              {r.points ? <span className="tag">포인트 {full(r.points)}</span> : null}
              {r.lines.length > 0 && <span className="tag">품목 {r.lines.length}</span>}
              {r.files.length > 0 && (
                <span className="tag">
                  <Icon name="clip" size={12} />
                  {r.files.length}
                </span>
              )}
              {stageTag && <span className="tag yel">{stageTag}</span>}
              {r.receiptIssue && <span className="tag red">입고 문제</span>}
              {r.finish && <span className="tag acc">마감재 · {r.finish.name}</span>}
              {r.usedOn && r.usedOn.slice(0, 10) !== r.date.slice(0, 10) && (
                <span className="tag">
                  {stageTag ? '필요한 날' : '사용일'} {r.usedOn.slice(5, 10).replace('-', '/')}
                </span>
              )}
              {r.due && !r.paid && <span className="tag">지급 예정 {r.due.slice(5).replace('-', '/')}</span>}
            </span>
          </span>
          <span className="amt">
            {mine ? (
              <>
                <b>
                  {r.refund ? '−' : ''}
                  {full(r.amount)}
                  <small>원</small>
                </b>
                {r.deduct && r.net != null && <span>실지급 {full(r.net)}</span>}
              </>
            ) : (
              <span className="mut">금액 비공개</span>
            )}
          </span>
        </button>
        <div className="acts">
          {invoice && (
            <button type="button" className={`lk-sp-inv ${r.invoiceOn ? 'on' : ''}`} disabled={!boot.canWrite} aria-pressed={r.invoiceOn} title="계산서 받음 표시" onClick={onInvoice}>
              {r.invoiceOn && <Icon name="check" size={12} />}
              계산서
            </button>
          )}
          <PayPill paid={r.paid} disabled={!boot.canSeeCost || !boot.canWrite} onToggle={onPay} />
          <RowMenu items={[...(r.item.length > 24 ? [{ label: all ? '내역 한 줄로' : '내역 전체 보기', run: () => setAll((x) => !x) }] : []), { label: '자세히 · 고치기', run: onOpen }, ...(boot.canWrite ? [{ label: '지우기', run: onRemove, danger: true }] : [])]} />
        </div>
        {(r.account || r.workers.length > 0) && (
          <div className="xtra">
            {r.workers.length > 0 && (
              <button type="button" className="btn xs" aria-expanded={wk} onClick={() => setWk((x) => !x)}>
                작업자 {r.workers.length}명
                <Icon name="chevD" size={14} className={wk ? 'flip' : ''} />
              </button>
            )}
            {r.account && (
              <button type="button" className="btn xs lk-sp-acct" title={`${r.account} 복사`} onClick={() => void copyText(r.account!, '계좌를 복사했어요.')}>
                <Icon name="copy" size={14} />
                <span>{r.account}</span>
              </button>
            )}
          </div>
        )}
      </article>
      {wk && (
        <div className="lk-sp-mini lk-sp-wks">
          {r.workers.map((w, i) => {
            const gross = Math.round(w.days * w.rate) + Math.round((w.meal + w.fare) * w.days);
            // 세금을 우리가 내기로 했으면 작업자는 적은 일당을 그대로 받는다
              const net = r.deduct && !r.bear ? spendDeduct(gross, r.deduct).net : gross;
            return (
              <div key={i} className="it">
                <span className="grow">
                  <b>{w.name}</b>
                  <small>
                    {w.days}일 × {full(w.rate)}원{w.meal ? ` · 식대 ${full(w.meal)}` : ''}
                    {w.fare ? ` · 교통비 ${full(w.fare)}` : ''}
                  </small>
                </span>
                <span className="amt">
                  <b>{W(net)}</b>
                  <small>실지급</small>
                </span>
                {w.account ? (
                  <button type="button" className="btn xs lk-sp-acct" title={`${w.account} 복사`} onClick={() => void copyText(w.account!, `${w.name} 계좌를 복사했어요.`)}>
                    <Icon name="copy" size={14} />
                    <span>{w.account}</span>
                  </button>
                ) : (
                  <span className="xs mut">계좌 없음</span>
                )}
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}

function RowMenu({ items }: { items: { label: string; run: () => void; danger?: boolean }[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useOutside(ref, () => setOpen(false), open);
  return (
    <div className="lk-sp-menuwrap" ref={ref}>
      <button type="button" className="btn sm ghost lk-sp-dots" aria-label="더 보기" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((x) => !x)}>
        <Icon name="more" size={18} />
      </button>
      {open && (
        <div className="lk-sp-pop lk-sp-menu right" role="menu">
          {items.map((it) => (
            <button
              key={it.label}
              role="menuitem"
              className={it.danger ? 'danger' : ''}
              onClick={() => {
                setOpen(false);
                it.run();
              }}
            >
              {it.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** 고른 것의 합계. 손잡이를 끌어 옮길 수 있다 */
function SelectBox({ count, sum, onAll, onNone, onPrint, onPaid, onEnd }: { count: number; sum: number; onAll: () => void; onNone: () => void; onPrint: () => void; onPaid?: () => void; onEnd: () => void }) {
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const start = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  return (
    <div ref={box} className="lk-sp-selbox" role="region" aria-label="선택 합계" style={pos ? { left: pos.x, top: pos.y, right: 'auto', bottom: 'auto', transform: 'none' } : undefined}>
      <span
        className="grip"
        title="끌어서 옮기기"
        onPointerDown={(e) => {
          const r = box.current!.getBoundingClientRect();
          start.current = { x: e.clientX, y: e.clientY, px: r.left, py: r.top };
          (e.target as HTMLElement).setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (!start.current) return;
          const r = box.current!.getBoundingClientRect();
          setPos({
            x: Math.min(window.innerWidth - r.width - 8, Math.max(8, start.current.px + e.clientX - start.current.x)),
            y: Math.min(window.innerHeight - r.height - 8, Math.max(8, start.current.py + e.clientY - start.current.y)),
          });
        }}
        onPointerUp={() => (start.current = null)}
      >
        <Icon name="grip" size={16} />
      </span>
      <span className="txt">
        <small>선택 {count}건</small>
        <b>{W(sum)}</b>
      </span>
      <button type="button" className="btn xs" onClick={onAll}>
        전체 선택
      </button>
      <button type="button" className="btn xs" onClick={onNone} disabled={!count}>
        해제
      </button>
      <button type="button" className="btn xs" onClick={onPrint} disabled={!count}>
        고른 것 인쇄
      </button>
      {onPaid && (
        <button type="button" className="btn xs" onClick={onPaid}>
          결제 확인으로
        </button>
      )}
      <button type="button" className="btn xs ghost" onClick={onEnd}>
        끝내기
      </button>
    </div>
  );
}

function FilterDlg({ boot, value, onChange, onClose }: { boot: Boot; value: Filter; onChange: (f: Filter) => void; onClose: () => void }) {
  const [f, setF] = useState(value);
  const apply = (n: Filter) => (setF(n), onChange(n));
  return (
    <Dlg
      title="필터"
      sub="고르는 대로 목록에 바로 반영돼요."
      onClose={onClose}
      foot={
        <>
          <button className="btn ghost" onClick={() => apply(NO_FILTER)}>
            초기화
          </button>
          <span className="grow" />
          <button className="btn on" onClick={onClose}>
            닫기
          </button>
        </>
      }
    >
      <div className="lk-sp-fgroup" data-guard-skip>
        <span className="lbl">종류</span>
        <div className="lk-sp-chips">
          {['', ...KINDS].map((k) => (
            <button key={k} type="button" className={`chip ${f.kind === k ? 'on' : ''}`} onClick={() => apply({ ...f, kind: k })}>
              {k ? kindLabel(k) : '전체'}
            </button>
          ))}
        </div>
        <span className="lbl">결제수단</span>
        <div className="lk-sp-chips">
          {['', ...SPEND_METHODS, ...boot.cards.map((c) => c.label)].map((k) => (
            <button key={k} type="button" className={`chip ${f.method === k ? 'on' : ''}`} onClick={() => apply({ ...f, method: k })}>
              {k || '전체'}
            </button>
          ))}
        </div>
        <span className="lbl">거래처</span>
        <select aria-label="거래처" value={f.vendor} onChange={(e) => apply({ ...f, vendor: e.target.value })}>
          <option value="">전체 거래처</option>
          <optgroup label="협력팀">
            {boot.vendors
              .filter((v) => v.kind === 'PARTNER')
              .map((v) => (
                <option key={v.id} value={`v:${v.id}`}>
                  {v.name}
                </option>
              ))}
          </optgroup>
          <optgroup label="거래처">
            {boot.vendors
              .filter((v) => v.kind !== 'PARTNER')
              .map((v) => (
                <option key={v.id} value={`v:${v.id}`}>
                  {v.name}
                </option>
              ))}
          </optgroup>
        </select>
        <span className="lbl">정렬</span>
        <div className="lk-sp-chips">
          <button type="button" className={`chip ${f.sort === 'new' ? 'on' : ''}`} onClick={() => apply({ ...f, sort: 'new' })}>
            최신순
          </button>
          <button type="button" className={`chip ${f.sort === 'old' ? 'on' : ''}`} onClick={() => apply({ ...f, sort: 'old' })}>
            오래된순
          </button>
        </div>
      </div>
      <p className="xs mut">등록 안 된 거래처는 찾기 칸에 이름을 적어 찾아요.</p>
    </Dlg>
  );
}
