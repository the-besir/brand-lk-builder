'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AS_BEARERS, AS_FAULTS, AS_SOURCES, AS_STATUS, AS_STATUS_KEYS, type AsStatusKey } from '@the-besir/shared';
import { Empty, Icon, toast } from '@the-besir/ui';
import { api, useMe } from '@the-besir/web/client';
import { TradeManager } from './board-dialogs';
import { TradePicker, useBoardMeta } from './board-lib';
import { DateField } from './date-field';
import { AS_TONE, full, num, tel, today, uploadAsPhoto, useVendorOptions, type AsTicket } from './interior';
import { FindSelect, TimeText } from './lk-form';
import { MessageButton } from './message';
import { ProjectPick } from './projx-consult';
import { Confirm, Lightbox, Modal, Thumb, ago, dday, hit, usePxConfig, warranty, ymd, type Px, type PxDetail, type Staff } from './projx-kit';

/** A/S: 현장 탭(보증 요약 + 접수 목록) · 모아 보기 · 접수 창. 기존 as API 에 없는 칸은 projx/as/* 덧붙임으로 둔다 */

interface Extra {
  space?: string | null;
  fault?: string | null;
  faultMemo?: string | null;
  bearer?: string | null;
  receivedOn?: string | null;
  visitTime?: string | null;
  memo?: string | null;
  notes?: { id: string; at: string; by: string; text: string }[];
}
type Extras = Record<string, Extra>;
type Who = { id: string; name: string; completedOn?: string | null; asMonths?: number };
const STATES = AS_STATUS_KEYS as AsStatusKey[];
const kst = (iso: string) => new Date(Date.parse(iso) + 9 * 3600_000).toISOString();
const received = (t: AsTicket, x?: Extra) => x?.receivedOn?.slice(0, 10) ?? kst(t.createdAt).slice(0, 10);

function useTickets(projectId?: string) {
  const [rows, setRows] = useState<AsTicket[] | null>(null);
  const [extras, setExtras] = useState<Extras>({});
  const reload = useCallback(async () => {
    try {
      const list = await api<AsTicket[]>(`as${projectId ? `?projectId=${projectId}` : ''}`);
      setRows(list);
      if (list.length) setExtras(await api<Extras>('projx/as/extras', { body: { ids: list.map((r) => r.id) } }));
    } catch (e) {
      toast((e as Error).message);
      setRows((r) => r ?? []);
    }
  }, [projectId]);
  useEffect(() => void reload(), [reload]);
  return { rows, extras, reload };
}

function useAccess() {
  const { me } = useMe();
  const lv = me?.access.as ?? 'NONE';
  return { me, none: !!me && lv === 'NONE', write: lv === 'WRITE' };
}

const NoAccess = () => <Empty>A/S 는 &lsquo;A/S&rsquo; 메뉴 권한이 있어야 볼 수 있어요.</Empty>;

/** 상태 알약: 전체 + 네 가지 */
function StateChips({ rows, value, onChange }: { rows: AsTicket[]; value: AsStatusKey | ''; onChange: (v: AsStatusKey | '') => void }) {
  return (
    <div className="lk-chips" role="group" aria-label="상태">
      <button className={`chip ${value === '' ? 'on' : ''}`} aria-pressed={value === ''} onClick={() => onChange('')}>
        전체 {rows.length}
      </button>
      {STATES.map((k) => (
        <button key={k} className={`chip ${value === k ? 'on' : ''}`} aria-pressed={value === k} onClick={() => onChange(k)}>
          {AS_STATUS[k]} {rows.filter((r) => r.status === k).length}
        </button>
      ))}
    </div>
  );
}

function TicketCard({ t, x, showProject, onOpen }: { t: AsTicket; x?: Extra; showProject?: boolean; onOpen: () => void }) {
  // 여기서 접수하면 제목이 증상 첫 줄이라 증상만, A/S 관리에서 제목을 따로 적었으면 제목과 증상을 둘 다
  const own = !!t.content && !t.content.startsWith(t.title);
  const symptom = own ? t.title : t.content || t.title;
  return (
    <button type="button" className="lk-asx-card" onClick={onOpen}>
      <span className="row top">
        <span className={`tag ${AS_TONE[t.status]}`}>{AS_STATUS[t.status]}</span>
        <span className={`tag ${t.charged ? 'yel' : ''}`}>{t.charged ? '유상' : '무상'}</span>
        {t.warranty.inWarranty === false && <span className="tag red">보증 지남</span>}
        <span className="grow" />
        <span className="sm mut">
          {t.no} · {ymd(received(t, x))} 접수
        </span>
      </span>
      {showProject && <span className="sm mut">{t.project.name}</span>}
      <b className="ttl">{symptom}</b>
      {own && <span className="sm mut">{t.content}</span>}
      <span className="lk-asx-facts">
        {[x?.space, t.trade, x?.fault].filter(Boolean).map((v) => (
          <span key={v as string}>{v}</span>
        ))}
        {t.visitAt && (
          <span>
            <Icon name="cal" size={14} />
            방문 {ymd(kst(t.visitAt))}
            {x?.visitTime ? ` ${x.visitTime}` : ''}
          </span>
        )}
        {t.assigneeName && (
          <span>
            <Icon name="user" size={14} />
            {t.assigneeName}
          </span>
        )}
        {t.vendor && <span>{t.vendor.name}</span>}
        {t.photos.length > 0 && (
          <span>
            <Icon name="image" size={14} />
            {t.photos.length}장
          </span>
        )}
        {(x?.notes?.length ?? 0) > 0 && <span>진행 메모 {x!.notes!.length}</span>}
      </span>
    </button>
  );
}

/* ───────── 현장 탭 ───────── */

export function AsTab({ p, canWrite }: { p: PxDetail; canWrite: boolean; onChanged?: () => void }) {
  const acc = useAccess();
  const write = canWrite && acc.write;
  const { rows, extras, reload } = useTickets(acc.none ? '-' : p.id);
  const [state, setState] = useState<AsStatusKey | ''>('');
  const [open, setOpen] = useState<AsTicket | 'new' | null>(null);
  const [months, setMonths] = useState(p.asMonths);
  const [menu, setMenu] = useState(false);
  const [cfg, setCfg] = usePxConfig();
  const base = cfg.asMonths ?? 12;
  const [corp, setCorp] = useState(false);
  const menuRef = useRef<HTMLSpanElement>(null);
  useEffect(() => setMonths(p.asMonths), [p.asMonths]);
  useEffect(() => {
    if (!menu) return;
    const off = (e: MouseEvent) => !menuRef.current?.contains(e.target as Node) && setMenu(false);
    document.addEventListener('mousedown', off);
    return () => document.removeEventListener('mousedown', off);
  }, [menu]);
  if (acc.none) return <NoAccess />;

  const w = warranty({ ...p, asMonths: months });
  const todo = (rows ?? []).filter((r) => r.status === 'RECEIVED' || r.status === 'SCHEDULED').length;
  const setM = async (m: number) => {
    setMenu(false);
    try {
      await api(`projx/${p.id}`, { method: 'PATCH', body: { asMonths: m } });
      setMonths(m);
      toast(`이 현장의 A/S 기간을 ${m}개월로 바꿨어요.`);
    } catch (e) {
      toast((e as Error).message);
    }
  };
  const shown = (rows ?? []).filter((r) => !state || r.status === state);

  return (
    <div className="col lk-asx">
      <section className="lk-asx-warr">
        {w ? (
          <div className="nums">
            <div>
              <span className="sm mut">A/S 기간</span>
              <b className={w.left < 0 ? 'over' : ''}>{w.left < 0 ? '끝났어요' : dday(w.left)}</b>
            </div>
            <div>
              <span className="sm mut">준공일</span>
              <b>{ymd(w.base)}</b>
            </div>
            <div>
              <span className="sm mut">끝나는 날</span>
              <b>{ymd(w.end)}</b>
            </div>
            <div>
              <span className="sm mut">처리할 접수</span>
              <b>{todo}건</b>
            </div>
          </div>
        ) : (
          <p>
            준공일을 넣으면 A/S 기간({months}개월)을 계산해 드려요. 현장을 완료로 바꿀 때 준공일을 적어요. 준공 전에도 접수는 남길 수 있어요.
          </p>
        )}
        <div className="row foot">
          <span className="sm mut">
            A/S 기간 <b>{months}개월</b>
            {months === base ? ' · 회사 기본값' : ' · 이 현장만'}
          </span>
          {canWrite && (
            <span className="lk-state" ref={menuRef}>
              <button className="btn sm" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((v) => !v)}>
                이 현장만 바꾸기
              </button>
              {menu && (
                <span className="lk-menu left" role="menu">
                  <span className="cap">이 현장의 A/S 기간</span>
                  {[...new Set([base, 12, 24, 36])].sort((a, b) => a - b).map((m) => (
                    <button key={m} role="menuitemradio" aria-checked={months === m} onClick={() => setM(m)}>
                      {m}개월{m === base ? ' (회사 기본값)' : ''}
                      {months === m && <Icon name="check" size={16} />}
                    </button>
                  ))}
                </span>
              )}
            </span>
          )}
          {canWrite && (
            <button className="btn sm" onClick={() => setCorp(true)}>
              회사 기본값 바꾸기
            </button>
          )}
        </div>
      </section>
      {corp && (
        <CorpMonths
          value={base}
          onClose={() => setCorp(false)}
          onDone={(m) => {
            setCfg({ ...cfg, asMonths: m });
            setCorp(false);
          }}
        />
      )}

      <div className="lk-bar">
        <StateChips rows={rows ?? []} value={state} onChange={setState} />
        <span className="grow" />
        {write && (
          <button className="btn acc" onClick={() => setOpen('new')}>
            <Icon name="plus" size={16} />
            A/S 접수
          </button>
        )}
      </div>

      {!rows ? (
        <Empty>불러오는 중</Empty>
      ) : shown.length === 0 ? (
        <Empty>{rows.length ? '이 상태의 접수가 없어요.' : '아직 A/S 접수가 없어요. 고객 연락을 받으면 접수로 남겨 보세요.'}</Empty>
      ) : (
        <div className="lk-asx-list">
          {shown.map((t) => (
            <TicketCard key={t.id} t={t} x={extras[t.id]} onOpen={() => setOpen(t)} />
          ))}
        </div>
      )}
      {open && <TicketDialog project={p} ticket={open === 'new' ? null : open} extra={open === 'new' ? undefined : extras[open.id]} canWrite={write} onClose={() => setOpen(null)} onSaved={reload} />}
    </div>
  );
}

function CorpMonths({ value, onClose, onDone }: { value: number; onClose: () => void; onDone: (m: number) => void }) {
  const [v, setV] = useState(String(value));
  const n = Number(v);
  const ok = Number.isInteger(n) && n >= 1 && n <= 120;
  return (
    <Modal
      title="회사 기본 A/S 기간"
      onClose={onClose}
      foot={
        <button
          className="btn acc"
          disabled={!ok || n === value}
          onClick={async () => {
            try {
              await api('projx/config/as', { method: 'PUT', body: { months: n } });
              toast(`앞으로 만드는 현장은 A/S 기간이 ${n}개월이에요.`);
              onDone(n);
            } catch (e) {
              toast((e as Error).message);
            }
          }}
        >
          저장
        </button>
      }
    >
      <div className="lk-chips">
        {[12, 24, 36].map((m) => (
          <button key={m} type="button" className={`chip ${n === m ? 'on' : ''}`} aria-pressed={n === m} onClick={() => setV(String(m))}>
            {m}개월
          </button>
        ))}
      </div>
      <label htmlFor="asx-corp" style={{ marginTop: 12 }}>
        직접 적기 (개월)
      </label>
      <input id="asx-corp" inputMode="numeric" value={v} onChange={(e) => setV(e.target.value.replace(/\D/g, '').slice(0, 3))} />
      <p className="sm mut">이미 만든 현장은 바뀌지 않아요. 한 현장만 다르게 하려면 &lsquo;이 현장만 바꾸기&rsquo;를 써 주세요.</p>
    </Modal>
  );
}

/* ───────── 모아 보기 (/proj?tab=as) ───────── */

export function AsBoard() {
  const acc = useAccess();
  const { rows, extras, reload } = useTickets(acc.none ? '-' : undefined);
  const [state, setState] = useState<AsStatusKey | ''>('');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<AsTicket | null>(null);
  const [recv, setRecv] = useState(false);
  if (acc.none) return <NoAccess />;
  const found = (rows ?? []).filter((r) => [r.no, r.title, r.content, r.project.name, r.trade, r.vendor?.name, r.assigneeName, extras[r.id]?.space].some((v) => v && hit(v, q)));
  const shown = found.filter((r) => !state || r.status === state);
  const groups = STATES.map((k) => ({ k, list: shown.filter((r) => r.status === k) })).filter((g) => g.list.length);
  return (
    <div className="col lk-asx">
      <div className="lk-bar">
        <StateChips rows={found} value={state} onChange={setState} />
        <label className="lk-find">
          <Icon name="search" size={16} />
          <input data-guard-skip value={q} onChange={(e) => setQ(e.target.value)} placeholder="증상 · 현장 · 담당 · 업체" aria-label="A/S 찾기" />
        </label>
        <span className="grow" />
        {acc.write && (
          <button className="btn acc" onClick={() => setRecv(true)}>
            <Icon name="plus" size={16} />
            A/S 접수
          </button>
        )}
      </div>
      {!rows ? (
        <Empty>불러오는 중</Empty>
      ) : groups.length === 0 ? (
        <Empty>{rows.length ? '조건에 맞는 접수가 없어요.' : '아직 A/S 접수가 없어요. 준공한 현장의 고객 연락을 받으면 여기서 바로 접수해요.'}</Empty>
      ) : (
        groups.map((g) => (
          <section key={g.k} className="col">
            <h3 className="lk-sec">
              {AS_STATUS[g.k]} <span className="n">{g.list.length}건</span>
            </h3>
            <div className="lk-asx-list">
              {g.list.map((t) => (
                <TicketCard key={t.id} t={t} x={extras[t.id]} showProject onOpen={() => setOpen(t)} />
              ))}
            </div>
          </section>
        ))
      )}
      {open && <TicketDialog project={{ id: open.project.id, name: open.project.name }} ticket={open} extra={extras[open.id]} canWrite={acc.write} showLink onClose={() => setOpen(null)} onSaved={reload} />}
      {recv && <AsReceiveDialog onClose={() => setRecv(false)} onSaved={reload} />}
    </div>
  );
}

/* ───────── 접수 · 고치기 창 ───────── */

interface Form {
  symptom: string;
  receivedOn: string;
  source: string;
  space: string;
  trade: string;
  fault: string;
  charged: boolean;
  faultMemo: string;
  cost: string;
  bearer: string;
  vendorId: string;
  assigneeId: string;
  visitDate: string;
  visitTime: string;
  status: AsStatusKey;
  memo: string;
  resolution: string;
}

function TicketDialog({ project, ticket, extra, canWrite, showLink, onBack, onClose, onSaved }: { project: Who; ticket: AsTicket | null; extra?: Extra; canWrite: boolean; showLink?: boolean; onBack?: () => void; onClose: () => void; onSaved: () => void }) {
  const { me } = useMe();
  const vendors = useVendorOptions();
  const [staff, setStaff] = useState<Staff[]>([]);
  const [t, setT] = useState(ticket);
  const [x, setX] = useState<Extra>(extra ?? {});
  const init = (): Form => ({
    symptom: t ? t.content || t.title : '',
    receivedOn: t ? received(t, x) : today(),
    source: t?.source ?? AS_SOURCES[0],
    space: x.space ?? '',
    trade: t?.trade ?? '',
    fault: x.fault ?? '',
    charged: t?.charged ?? false,
    faultMemo: x.faultMemo ?? '',
    cost: t?.cost ? full(t.cost) : '',
    bearer: x.bearer ?? '',
    vendorId: t?.vendorId ?? '',
    assigneeId: t?.assigneeId ?? '',
    visitDate: t?.visitAt ? kst(t.visitAt).slice(0, 10) : '',
    visitTime: x.visitTime ?? '',
    status: t?.status ?? 'RECEIVED',
    memo: x.memo ?? '',
    resolution: t?.resolution ?? '',
  });
  const [f, setF] = useState<Form>(init);
  const [badTime, setBadTime] = useState(false);
  const [trades, setTrades] = useState<'pick' | 'manage' | null>(null);
  const board = useBoardMeta();
  const [pending, setPending] = useState<{ fileId: string; url: string }[]>([]);
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState('');
  const [del, setDel] = useState(false);
  const [light, setLight] = useState<number | null>(null);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => {
    api<{ staff: Staff[] }>('projx/config')
      .then((c) => setStaff(c.staff))
      .catch(() => undefined);
  }, []);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((o) => ({ ...o, [k]: v }));
  const ro = !canWrite;
  const w = project.completedOn ? warranty({ completedOn: project.completedOn, endDate: null, asMonths: project.asMonths ?? 12, state: 'COMPLETED' }) : null;

  const save = async () => {
    const symptom = f.symptom.trim();
    if (!symptom) return toast('증상을 적어 주세요.');
    if (f.status === 'SCHEDULED' && !f.visitDate) return toast('방문 예정으로 두려면 방문 예정일을 넣어 주세요.');
    if (badTime && f.visitDate) return toast('방문 시간을 읽지 못했어요. 1013, 2시반처럼 적어 주세요.');
    setBusy('저장하는 중');
    try {
      const title = symptom.split('\n')[0].slice(0, 100);
      const time = /^\d{1,2}:\d{2}$/.test(f.visitTime) ? f.visitTime.padStart(5, '0') : '09:00';
      const visitAt = f.visitDate ? new Date(`${f.visitDate}T${time}:00+09:00`).toISOString() : null;
      let cur = t;
      if (!cur) {
        cur = await api<AsTicket>('as', {
          body: { projectId: project.id, title, content: symptom, source: f.source.trim() || AS_SOURCES[0], ...(f.trade ? { trade: f.trade } : {}), ...(f.vendorId ? { vendorId: f.vendorId } : {}), ...(f.assigneeId ? { assigneeId: f.assigneeId } : {}), photos: pending.map((p) => ({ fileId: p.fileId, kind: '접수' })) },
        });
        setPending([]);
      }
      cur = await api<AsTicket>(`as/${cur.id}`, {
        method: 'PATCH',
        body: {
          title,
          content: symptom,
          source: f.source.trim() || AS_SOURCES[0],
          trade: f.trade || null,
          vendorId: f.vendorId || null,
          assigneeId: f.assigneeId || null,
          visitAt,
          status: f.status,
          charged: f.charged,
          resolution: f.resolution.trim() || null,
          ...(me?.user.canSeeCost ? { cost: num(f.cost) } : {}),
        },
      });
      const nx = await api<Extra>(`projx/as/${cur.id}/extra`, {
        method: 'PUT',
        body: {
          space: f.space.trim() || null,
          fault: f.fault || null,
          faultMemo: f.faultMemo.trim() || null,
          bearer: f.bearer || null,
          receivedOn: f.receivedOn || null,
          visitTime: f.visitTime.trim() || null,
          memo: f.memo.trim() || null,
          visitDate: f.visitDate || null,
        },
      });
      toast(t ? '저장했어요.' : f.visitDate ? '접수했어요. 방문일을 사무실 달력에 올렸어요.' : '접수했어요.');
      onSaved();
      if (!t) return onClose();
      setT(cur);
      setX(nx);
    } catch (e) {
      toast((e as Error).message);
    }
    setBusy('');
  };

  const addPhotos = async (files: File[]) => {
    const list = files.filter((x) => x.type.startsWith('image/'));
    try {
      for (const [i, fl] of list.entries()) {
        setBusy(`사진 올리는 중 ${i + 1}/${list.length}`);
        if (fl.size > 15 * 1024 * 1024) throw new Error('사진 한 장은 15MB 까지 올릴 수 있어요.');
        const fileId = await uploadAsPhoto(fl);
        if (t) setT(await api<AsTicket>(`as/${t.id}/photos`, { body: { photos: [{ fileId, kind: t.status === 'DONE' ? '처리 후' : '접수' }] } }));
        else setPending((ps) => [...ps, { fileId, url: URL.createObjectURL(fl) }]);
      }
      if (t && list.length) onSaved();
    } catch (e) {
      toast((e as Error).message);
    }
    setBusy('');
  };
  const addNote = async () => {
    if (!t || !note.trim()) return;
    try {
      setX(await api<Extra>(`projx/as/${t.id}/notes`, { body: { text: note.trim() } }));
      setNote('');
      onSaved();
    } catch (e) {
      toast((e as Error).message);
    }
  };
  const photos = t ? t.photos.map((ph) => ({ id: ph.id, url: ph.url, kind: ph.kind })) : pending.map((ph) => ({ id: ph.fileId, url: ph.url, kind: '접수' }));

  return (
    <Modal
      wide
      title={t ? `A/S ${t.no}` : 'A/S 접수'}
      onClose={onClose}
      head={
        <>
          {onBack && !t && (
            <button className="btn sm ghost" onClick={onBack} data-guard-skip>
              현장 바꾸기
            </button>
          )}
          {t && canWrite && (
            <button className="btn sm ghost" onClick={() => setDel(true)} data-guard-skip aria-label="접수 지우기">
              <Icon name="trash" size={16} />
            </button>
          )}
        </>
      }
      foot={
        canWrite && (
          <>
            {busy && <span className="sm mut">{busy}</span>}
            <button className="btn acc" disabled={!!busy || !f.symptom.trim()} onClick={save}>
              {t ? '저장' : '접수하기'}
            </button>
          </>
        )
      }
    >
      <div className="lk-asx-who">
        <b>{project.name}</b>
        {w && <span className={`tag ${w.left < 0 ? 'red' : 'acc'}`}>{w.left < 0 ? 'A/S 기간 끝남' : `A/S 기간 ${dday(w.left)}`}</span>}
        {t?.reporterName && (
          <span className="sm mut">
            접수한 분 {t.reporterName} {tel(t.reporterPhone)}
          </span>
        )}
        <span className="grow" />
        {t && canWrite && t.status === 'RECEIVED' && (
          <span data-guard-skip>
            <MessageButton kind="as.received" refId={t.id} label="접수 안내 보내기" className="btn sm" />
          </span>
        )}
        {t && canWrite && t.visitAt && t.status === 'SCHEDULED' && (
          <span data-guard-skip>
            <MessageButton kind="as.visit" refId={t.id} label="방문 안내 보내기" className="btn sm" />
          </span>
        )}
        {t && canWrite && t.status === 'DONE' && (
          <span data-guard-skip>
            <MessageButton kind="as.done" refId={t.id} label="완료 안내 보내기" className="btn sm" />
          </span>
        )}
        {showLink && (
          <Link href={`/proj/${project.id}?tab=care`} className="btn sm" data-guard-skip>
            현장으로 가기
          </Link>
        )}
      </div>
      <div className="fg fg3">
        <div style={{ gridColumn: '1 / -1' }}>
          <label htmlFor="asx-sym">증상</label>
          <textarea id="asx-sym" rows={3} value={f.symptom} disabled={ro} onChange={(e) => set('symptom', e.target.value)} placeholder="예: 욕실 실리콘이 들떠서 물이 새요" />
        </div>
        <div>
          <label>접수일</label>
          <span className="tb lk-df">
            <DateField value={f.receivedOn} onChange={(v) => set('receivedOn', v || today())} ariaLabel="접수일" disabled={ro} />
          </span>
        </div>
        <div>
          <label htmlFor="asx-src">접수 경로</label>
          <input id="asx-src" list="asx-srcs" value={f.source} maxLength={30} disabled={ro} onChange={(e) => set('source', e.target.value)} placeholder="고르거나 직접 적기" />
          <datalist id="asx-srcs">
            {AS_SOURCES.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </div>
        <div>
          <label htmlFor="asx-space">공간</label>
          <input id="asx-space" value={f.space} disabled={ro} onChange={(e) => set('space', e.target.value)} placeholder="욕실 · 주방 · 거실 등" maxLength={40} />
        </div>
        <div>
          <label htmlFor="asx-trade">공정</label>
          <button id="asx-trade" type="button" className="lk-pickbtn" disabled={ro || !board} onClick={() => setTrades('pick')}>
            <span>{f.trade || '고르지 않음'}</span>
            <Icon name="chevD" size={16} />
          </button>
        </div>
        <div>
          <label htmlFor="asx-fault">누구 책임인지</label>
          <select id="asx-fault" value={f.fault} disabled={ro} onChange={(e) => set('fault', e.target.value)}>
            <option value="">고르지 않음</option>
            {AS_FAULTS.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </div>
        <div>
          <label>무상 · 유상</label>
          <div className="seg" role="group" aria-label="무상 유상">
            <button type="button" className={!f.charged ? 'on' : ''} disabled={ro} onClick={() => set('charged', false)}>
              무상
            </button>
            <button type="button" className={f.charged ? 'on' : ''} disabled={ro} onClick={() => set('charged', true)}>
              유상
            </button>
          </div>
        </div>
        <div style={{ gridColumn: '1 / -1' }}>
          <label htmlFor="asx-fm">책임 판단 메모</label>
          <textarea id="asx-fm" rows={2} value={f.faultMemo} disabled={ro} onChange={(e) => set('faultMemo', e.target.value)} placeholder="무상 · 유상으로 본 까닭을 적어 두면 나중에 설명하기 쉬워요" />
        </div>
        {me?.user.canSeeCost && (
          <div>
            <label htmlFor="asx-cost">처리 비용 (원)</label>
            <input id="asx-cost" value={f.cost} disabled={ro} inputMode="numeric" onChange={(e) => set('cost', full(num(e.target.value)))} placeholder="0" />
          </div>
        )}
        <div>
          <label htmlFor="asx-bear">비용 내는 곳</label>
          <select id="asx-bear" value={f.bearer} disabled={ro} onChange={(e) => set('bearer', e.target.value)}>
            <option value="">고르지 않음</option>
            {AS_BEARERS.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="asx-ven">다시 시공할 협력업체</label>
          <FindSelect id="asx-ven" label="협력업체" value={f.vendorId} disabled={ro} onChange={(v) => set('vendorId', v)} options={vendors.map((v) => ({ id: v.id, name: v.name }))} />
        </div>
        <div>
          <label htmlFor="asx-asg">사내 담당자</label>
          <select id="asx-asg" value={f.assigneeId} disabled={ro} onChange={(e) => set('assigneeId', e.target.value)}>
            <option value="">고르지 않음</option>
            {staff.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label>방문 예정일</label>
          <span className="tb lk-df">
            <DateField value={f.visitDate} onChange={(v) => setF((o) => ({ ...o, visitDate: v, status: v && o.status === 'RECEIVED' ? 'SCHEDULED' : !v && o.status === 'SCHEDULED' ? 'RECEIVED' : o.status }))} clearable ariaLabel="방문 예정일" disabled={ro} />
          </span>
        </div>
        <div>
          <label htmlFor="asx-time">방문 시간 (선택)</label>
          <TimeText id="asx-time" label="방문 시간" value={f.visitTime} onChange={(v) => set('visitTime', v)} onBad={setBadTime} disabled={ro || !f.visitDate} hint="비워 두면 고객 안내에는 오전 9시로 나가요." />
        </div>
        <p className="sm mut" style={{ gridColumn: '1 / -1' }}>
          방문일을 잡으면 사무실 달력에 [A/S] 일정이 올라가고, 날짜를 바꾸면 같이 옮겨져요.
        </p>
        <div style={{ gridColumn: '1 / -1' }}>
          <label>상태</label>
          <div className="seg" role="group" aria-label="상태">
            {STATES.map((k) => (
              <button type="button" key={k} className={f.status === k ? 'on' : ''} disabled={ro} aria-pressed={f.status === k} onClick={() => set('status', k)}>
                {k === 'DONE' && <Icon name="check" size={14} />}
                {AS_STATUS[k]}
              </button>
            ))}
          </div>
        </div>
        {f.status === 'DONE' && (
          <div style={{ gridColumn: '1 / -1' }}>
            <label htmlFor="asx-res">처리한 내용</label>
            <textarea id="asx-res" rows={2} value={f.resolution} disabled={ro} onChange={(e) => set('resolution', e.target.value)} placeholder="어떻게 고쳤는지 적어 주세요. 고객 페이지에도 보여요." />
          </div>
        )}
        <div style={{ gridColumn: '1 / -1' }}>
          <label htmlFor="asx-memo">메모</label>
          <textarea id="asx-memo" rows={2} value={f.memo} disabled={ro} onChange={(e) => set('memo', e.target.value)} placeholder="접수한 사정 · 고객과 나눈 이야기 (처리 경과는 아래 진행 메모에)" />
        </div>
        <div style={{ gridColumn: '1 / -1' }}>
          <label>사진 ({photos.length}장)</label>
          <div className="lk-asx-photos" data-guard-skip>
            {photos.map((ph, i) => (
              <Thumb key={ph.id} url={ph.url} alt={`${ph.kind} 사진`} onClick={() => setLight(i)}>
                <span className="k">{ph.kind}</span>
              </Thumb>
            ))}
            {canWrite && (
              <button type="button" className="add" disabled={!!busy} onClick={() => file.current?.click()}>
                <Icon name="plus" size={18} />
                사진 추가
              </button>
            )}
            <input
              ref={file}
              type="file"
              accept="image/*"
              multiple
              hidden
              onChange={(e) => {
                void addPhotos([...(e.target.files ?? [])]);
                e.target.value = '';
              }}
            />
          </div>
          <p className="sm mut">한 장에 15MB 까지 올릴 수 있어요.</p>
        </div>
      </div>

      {t && (
        <section className="lk-asx-notes">
          <h3 className="lk-sec">
            진행 메모 <span className="n">{x.notes?.length ?? 0}개</span>
          </h3>
          {(x.notes ?? []).map((n) => (
            <div key={n.id} className="it">
              <p>{n.text}</p>
              <span className="sm mut">
                {n.by} · {ago(n.at)}
              </span>
            </div>
          ))}
          {!x.notes?.length && <p className="sm mut">처리한 경과를 한 줄씩 쌓아 두세요.</p>}
          {canWrite && (
            <form
              className="lk-cs-add"
              onSubmit={(e) => {
                e.preventDefault();
                void addNote();
              }}
            >
              <input data-guard-skip value={note} onChange={(e) => setNote(e.target.value)} placeholder="예: 업체와 통화, 목요일 오전 방문하기로 함" aria-label="진행 메모" maxLength={1000} />
              <button className="btn" disabled={!note.trim()}>
                남기기
              </button>
            </form>
          )}
        </section>
      )}

      {trades === 'pick' && board && (
        <TradePicker
          trades={board.trades}
          value={f.trade || null}
          onClose={() => setTrades(null)}
          onPick={(v) => {
            set('trade', v ?? '');
            setTrades(null);
          }}
          onManage={() => setTrades('manage')}
        />
      )}
      {trades === 'manage' && board && <TradeManager meta={board} onClose={() => setTrades('pick')} />}
      {del && t && (
        <Confirm
          title="이 접수를 지울까요?"
          body="지우면 되돌릴 수 없어요. 붙인 사진도 같이 지워져요."
          yes="지우기"
          danger
          onClose={() => setDel(false)}
          onYes={async () => {
            await api(`projx/as/${t.id}/extra`, { method: 'PUT', body: { visitDate: null } }).catch(() => undefined);
            await api(`as/${t.id}`, { method: 'DELETE' });
            toast('지웠어요.');
            onSaved();
            onClose();
          }}
        />
      )}
      {light != null && <Lightbox items={photos.map((ph) => ({ url: ph.url, caption: ph.kind }))} index={light} onIndex={setLight} onClose={() => setLight(null)} />}
    </Modal>
  );
}

/** 다른 화면이 부르는 A/S 접수: 현장 고르기 → (목록에 없으면) 지난 현장 간단 등록 → 접수 */
export function AsReceiveDialog({ projectId, onClose, onSaved }: { projectId?: string; onClose: () => void; onSaved?: () => void }) {
  const acc = useAccess();
  const [p, setP] = useState<Who | null>(null);
  const [quick, setQuick] = useState(false);
  const [q, setQ] = useState({ name: '', customerName: '', customerPhone: '', completedOn: '', notifyOn: false });
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (projectId)
      api<Px>(`projx/${projectId}`)
        .then(setP)
        .catch((e: Error) => toast(e.message));
  }, [projectId]);
  const make = async () => {
    if (!q.name.trim()) return toast('현장 이름을 적어 주세요.');
    if (!q.completedOn) return toast('준공일을 골라 주세요. A/S 기간을 계산하는 데 써요.');
    setBusy(true);
    try {
      setP(await api<Px>('projx/quick', { body: { name: q.name.trim(), notifyOn: q.notifyOn, ...(q.customerName.trim() ? { customerName: q.customerName.trim() } : {}), ...(q.customerPhone.trim() ? { customerPhone: q.customerPhone.trim() } : {}), completedOn: q.completedOn } }));
      toast('현장을 등록했어요. 이어서 접수해 주세요.');
    } catch (e) {
      toast((e as Error).message);
    }
    setBusy(false);
  };
  if (p)
    return (
      <TicketDialog
        project={p}
        ticket={null}
        canWrite={acc.write}
        onBack={projectId ? undefined : () => setP(null)}
        onClose={onClose}
        onSaved={() => onSaved?.()}
      />
    );
  return (
    <Modal
      title={quick ? '지난 현장 간단 등록' : 'A/S 접수'}
      onClose={onClose}
      head={
        quick && (
          <button className="btn sm ghost" onClick={() => setQuick(false)} data-guard-skip>
            현장 고르기로
          </button>
        )
      }
      foot={
        quick && (
          <button className="btn acc" disabled={busy || !q.name.trim() || !q.completedOn} onClick={make}>
            등록하고 접수하기
          </button>
        )
      }
    >
      {acc.none ? (
        <NoAccess />
      ) : !acc.write && acc.me ? (
        <p className="sm mut">A/S 를 접수하려면 &lsquo;A/S&rsquo; 메뉴의 쓰기 권한이 있어야 해요.</p>
      ) : projectId ? (
        <p className="sm mut">불러오는 중</p>
      ) : quick ? (
        <div className="fg fg2">
          <p className="sm mut" style={{ gridColumn: '1 / -1' }}>
            이 프로그램을 쓰기 전에 끝낸 현장이에요. 이름과 준공일을 적으면 A/S 기간을 계산해요.
          </p>
          <div style={{ gridColumn: '1 / -1' }}>
            <label htmlFor="asx-qn">현장 이름</label>
            <input id="asx-qn" value={q.name} onChange={(e) => setQ({ ...q, name: e.target.value })} placeholder="예: 한빛마을 32평" maxLength={80} autoFocus />
          </div>
          <div>
            <label htmlFor="asx-qc">고객 이름</label>
            <input id="asx-qc" value={q.customerName} onChange={(e) => setQ({ ...q, customerName: e.target.value })} maxLength={40} />
          </div>
          <div>
            <label htmlFor="asx-qp">고객 연락처</label>
            <input id="asx-qp" value={q.customerPhone} onChange={(e) => setQ({ ...q, customerPhone: e.target.value })} inputMode="tel" placeholder="010-0000-0000" maxLength={20} />
          </div>
          <div>
            <label>준공일</label>
            <span className="tb lk-df">
              <DateField value={q.completedOn} onChange={(v) => setQ({ ...q, completedOn: v })} max={today()} clearable ariaLabel="준공일" />
            </span>
          </div>
          <label className="lk-ck" style={{ gridColumn: '1 / -1' }}>
            <input type="checkbox" checked={q.notifyOn} onChange={(e) => setQ({ ...q, notifyOn: e.target.checked })} />
            고객 알림톡 사용
          </label>
        </div>
      ) : (
        <>
          <p className="sm mut">어느 현장의 A/S 인지 먼저 골라 주세요.</p>
          <ProjectPick
            first="COMPLETED"
            onPick={setP}
            foot={
              <button type="button" className="btn lk-asx-quick" onClick={() => setQuick(true)} data-guard-skip>
                <Icon name="plus" size={16} />
                목록에 없는 지난 현장 간단 등록
              </button>
            }
          />
        </>
      )}
    </Modal>
  );
}
