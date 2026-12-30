'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  PROJECT_STATES,
  PROJECT_STATE_KEYS,
  PROJX_COPY_DEFAULT,
  PROJX_TABS,
  projectColor,
  type ProjectStateKey,
  type ProjectStatusKey,
  type ProjxCopyConfig,
  type ProjxTabConfig,
} from '@the-besir/shared';
import { Icon, toast } from '@the-besir/ui';
import { api, writeClipboard } from '@the-besir/web/client';
import { useCompanyTrades } from './company-trades';
import { dayDiff, today, uploadPhoto } from './interior';

/** 프로젝트 목록 · 상세 틀이 같이 쓰는 타입 · 표시 함수 · 작은 부품. 서버 응답(server/src/work/projx.service.ts)과 같은 모양 */

export interface Staff {
  id: string;
  name: string;
  jobRole: string | null;
  orgRole: string;
}

export interface Px {
  id: string;
  leadId: string | null;
  name: string;
  alias: string | null;
  status: ProjectStatusKey;
  state: ProjectStateKey;
  colorKey: string | null;
  situationMemo: string | null;
  customerName: string | null;
  customerPhone: string | null;
  customerEmail: string | null;
  extraCustomers: { name: string; phone: string }[];
  managerIds: string[];
  managers: { id: string; name: string }[];
  doorCode: string | null;
  source: string | null;
  expectedAmount: number | null;
  siteInfo: string | null;
  asMonths: number;
  address: string;
  areaPyeong: number | null;
  areaText: string | null;
  contractAmount: number;
  contractDate: string | null;
  startDate: string | null;
  endDate: string | null;
  completedOn: string | null;
  notifyOn: boolean;
  estimate: { id: string; no: string; version: number } | null;
  lead: { id: string; name: string } | null;
  createdAt: string;
  deletedAt: string | null;
  deletedBy: string | null;
}

export interface PxDetail extends Px {
  paid: number;
  pinned: boolean;
  photoUrl: string | null;
  latestEstimate: { id: string; no: string; version: number; status: 'DRAFT' | 'SENT' | 'CONTRACTED'; total: number } | null;
}

export type Labels = Record<ProjectStateKey, string>;
export interface PxConfig {
  labels: Labels;
  tabs: ProjxTabConfig;
  copy: ProjxCopyConfig;
  staff: Staff[];
  /** 새 현장의 A/S 기간(개월) */
  asMonths?: number;
}

const DEFAULT_CONFIG: PxConfig = {
  labels: Object.fromEntries(PROJECT_STATE_KEYS.map((k) => [k, PROJECT_STATES[k].label])) as Labels,
  tabs: { order: PROJX_TABS.map((t) => t.key), off: [], sub: {} },
  copy: PROJX_COPY_DEFAULT,
  staff: [],
};

/** 회사 공통 설정(상태 이름 · 탭 · 복사 문구)과 직원 목록. 화면마다 한 번 부르고, 저장하면 set 으로 바꾼다 */
export function usePxConfig() {
  const [cfg, setCfg] = useState<PxConfig>(DEFAULT_CONFIG);
  useEffect(() => {
    let live = true;
    api<PxConfig>('projx/config')
      .then((c) => live && setCfg(c))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  return [cfg, setCfg] as const;
}

/** 상태마다 쓰는 이름표 색. 완료는 체크가 붙는 grn */
export const STATE_TONE: Record<ProjectStateKey, string> = { QUOTING: 'blu', PLANNED: 'yel', IN_PROGRESS: 'acc', HALTED: 'red', ON_HOLD: '', COMPLETED: 'grn' };

/** 2026-12-21 → 2026.12.21 */
export const ymd = (iso: string | null | undefined) => (iso ? iso.slice(0, 10).replace(/-/g, '.') : '');
/** 기간 글: 2026.12.01 ~ 2027.01.15 (7주) */
export function period(p: Pick<Px, 'startDate' | 'endDate'>) {
  if (!p.startDate) return '';
  if (!p.endDate) return `${ymd(p.startDate)} ~`;
  const w = Math.max(1, Math.round((dayDiff(p.startDate, p.endDate) + 1) / 7));
  return `${ymd(p.startDate)} ~ ${ymd(p.endDate)} (${w}주)`;
}
/** A/S 보증: 준공일 + asMonths. 준공일이 없으면 null */
export function warranty(p: Pick<Px, 'completedOn' | 'endDate' | 'asMonths' | 'state'>) {
  const base = p.completedOn ?? (p.state === 'COMPLETED' ? p.endDate : null);
  if (!base) return null;
  const d = new Date(`${base}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + p.asMonths);
  const end = d.toISOString().slice(0, 10);
  return { base, end, left: dayDiff(today(), end) };
}
export const dday = (n: number) => (n > 0 ? `D-${n}` : n === 0 ? 'D-day' : `D+${-n}`);
export const pxColor = (p: Pick<Px, 'id' | 'colorKey'>) => projectColor(p);
export const fileSize = (n: number) => (n >= 1_048_576 ? `${(n / 1_048_576).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1024))}KB`);
/** '6시간 전' · '3일 전' · 날짜 */
export function ago(iso: string) {
  const m = Math.floor((Date.now() - Date.parse(iso)) / 60000);
  if (m < 1) return '방금';
  if (m < 60) return `${m}분 전`;
  if (m < 1440) return `${Math.floor(m / 60)}시간 전`;
  if (m < 1440 * 7) return `${Math.floor(m / 1440)}일 전`;
  return ymd(new Date(Date.parse(iso) + 9 * 3600_000).toISOString());
}

const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
const cho = (s: string) => [...s].map((c) => (c >= '가' && c <= '힣' ? CHO[Math.floor((c.charCodeAt(0) - 0xac00) / 588)] : c)).join('');
/** 이름 · 초성으로 찾기 */
export const hit = (text: string | null | undefined, q: string) => {
  const s = q.trim().toLowerCase();
  if (!s) return true;
  const t = (text ?? '').toLowerCase();
  return t.includes(s) || cho(t).includes(s);
};

export async function copyText(text: string, msg = '복사했어요.') {
  try {
    await writeClipboard(text);
    toast(msg);
  } catch {
    toast('복사하지 못했어요. 브라우저 권한을 확인해 주세요.');
  }
}

/** 팝업 틀. 머리 줄(제목 + 닫기)과 아래 버튼 줄이 붙어 있고, 적은 것이 있으면 UnsavedGuard 가 닫기 전에 묻는다 */
export function Modal({ title, onClose, wide, head, foot, children, className = '' }: { title: ReactNode; onClose: () => void; wide?: boolean; head?: ReactNode; foot?: ReactNode; children: ReactNode; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // 맨 위 팝업만 닫는다
      const tops = document.querySelectorAll('.modal.show');
      if (e.key === 'Escape' && tops[tops.length - 1] === box.current?.parentElement) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="modal show" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} className={`box col ${wide ? 'wide' : ''} ${className}`} role="dialog" aria-modal="true">
        <div className="row lk-mhead">
          <h2>{title}</h2>
          <span className="grow" />
          {head}
          <button className="btn sm ghost" onClick={onClose}>
            닫기
          </button>
        </div>
        {children}
        {foot && (
          <div className="row">
            <span className="grow" />
            {foot}
          </div>
        )}
      </div>
    </div>
  );
}

/** 지우기 같은 되돌리기 어려운 일 앞에 한 번 묻는 창 */
export function Confirm({ title, body, yes, danger, onYes, onClose }: { title: string; body: ReactNode; yes: string; danger?: boolean; onYes: () => void | Promise<void>; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="lk-ask" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="box" role="alertdialog" aria-modal="true">
        <h2>{title}</h2>
        <p>{body}</p>
        <div className="row">
          <button className="btn" onClick={onClose}>
            그만두기
          </button>
          <button
            className={`btn ${danger ? 'lk-danger' : 'acc'}`}
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onYes();
                onClose();
              } catch (e) {
                toast((e as Error).message);
                setBusy(false);
              }
            }}
          >
            {yes}
          </button>
        </div>
      </div>
    </div>
  );
}

/** 직원 여러 명 고르기 (이름 · 초성 찾기, 50명까지) */
export function StaffPicker({ staff, value, title = '현장 담당자', max = 50, onDone, onClose }: { staff: Staff[]; value: string[]; title?: string; max?: number; onDone: (ids: string[]) => void; onClose: () => void }) {
  const [sel, setSel] = useState<string[]>(value);
  const [q, setQ] = useState('');
  const shown = staff.filter((s) => hit(s.name, q) || hit(s.jobRole, q));
  const toggle = (id: string) => setSel((v) => (v.includes(id) ? v.filter((x) => x !== id) : v.length >= max ? v : [...v, id]));
  return (
    <Modal
      title={title}
      onClose={onClose}
      foot={
        <>
          <span className="sm mut">
            {sel.length} / {max}
          </span>
          <button className="btn" onClick={() => setSel([])} data-guard-skip>
            모두 해제
          </button>
          <button className="btn on" onClick={() => onDone(sel)}>
            완료
          </button>
        </>
      }
    >
      <input data-guard-skip value={q} onChange={(e) => setQ(e.target.value)} placeholder="이름 · 초성으로 찾기" aria-label="직원 찾기" autoFocus />
      <div className="lk-picks" data-guard-skip>
        {shown.length === 0 && <p className="sm mut">찾는 직원이 없어요.</p>}
        {shown.map((s) => (
          <label key={s.id} className={sel.includes(s.id) ? 'on' : ''}>
            <input type="checkbox" checked={sel.includes(s.id)} onChange={() => toggle(s.id)} />
            <b>{s.name}</b>
            <span className="sm mut">{s.jobRole ?? ''}</span>
          </label>
        ))}
      </div>
    </Modal>
  );
}

/** 상태 배지 버튼. 누르면 여섯 상태가 뜨고, 고르면 바로 알려 준다 */
export function StateBadge({ state, labels, disabled, onPick, big }: { state: ProjectStateKey; labels: Labels; disabled?: boolean; onPick: (s: ProjectStateKey) => void; big?: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', off);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', off);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  return (
    <span className="lk-state" ref={ref}>
      <button
        type="button"
        className={`tag ${STATE_TONE[state]} ${big ? 'big' : ''}`}
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`상태 ${labels[state]}. 눌러서 바꾸기`}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen((v) => !v);
        }}
      >
        {labels[state]}
        {!disabled && <Icon name="chevD" size={12} />}
      </button>
      {open && (
        <span className="lk-menu" role="menu" onClick={(e) => (e.preventDefault(), e.stopPropagation())}>
          <span className="cap">상태 바꾸기</span>
          {PROJECT_STATE_KEYS.map((k) => (
            <button
              key={k}
              role="menuitemradio"
              aria-checked={k === state}
              onClick={() => {
                setOpen(false);
                if (k !== state) onPick(k);
              }}
            >
              <span className={`tag ${STATE_TONE[k]}`}>{labels[k]}</span>
              {k === state && <Icon name="check" size={16} />}
            </button>
          ))}
        </span>
      )}
    </span>
  );
}

/** 현장 색 점 */
export const Dot = ({ p, size = 10 }: { p: Pick<Px, 'id' | 'colorKey'>; size?: number }) => <i className="lk-dot" style={{ width: size, height: size, background: pxColor(p).fg }} aria-hidden="true" />;

/** 공정(공종) 여러 개 고르기 칩 */
export function TradeChips({ value, onChange, hint, single }: { value: string[]; onChange: (v: string[]) => void; hint?: string[]; single?: boolean }) {
  const all = useCompanyTrades();
  const order = [...new Set([...(hint ?? []), ...all])];
  return (
    <div className="lk-chips" role="group" aria-label="공정">
      {order.map((t) => {
        const on = value.includes(t);
        return (
          <button key={t} type="button" className={`chip ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => onChange(on ? value.filter((x) => x !== t) : single ? [t] : [...value, t])}>
            {t}
            {hint?.includes(t) && !on && <i className="lk-hintdot" aria-label="그날 일정" />}
          </button>
        );
      })}
    </div>
  );
}

export interface Picked {
  fileId: string;
  url: string;
}
/** 사진 고르기 + 올리기. 올린 사진은 아직 어디에도 안 붙은 fileId 로 돌려준다 */
export function PhotoAdd({ value, onChange, max = 30, label = '사진 추가' }: { value: Picked[]; onChange: (v: Picked[]) => void; max?: number; label?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState('');
  const add = async (files: File[]) => {
    const list = files.filter((f) => f.type.startsWith('image/')).slice(0, max - value.length);
    if (!list.length) return;
    const out = [...value];
    let failed = '';
    for (const [i, f] of list.entries()) {
      setBusy(`올리는 중 ${i + 1}/${list.length}`);
      try {
        if (f.size > 15 * 1024 * 1024) throw new Error('사진 한 장은 15MB 까지 올릴 수 있어요.');
        out.push({ fileId: await uploadPhoto(f), url: URL.createObjectURL(f) });
      } catch (e) {
        failed = (e as Error).message;
      }
    }
    setBusy('');
    onChange(out);
    if (failed) toast(failed);
  };
  return (
    <div
      className="lk-photoadd"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        void add([...e.dataTransfer.files]);
      }}
      onPaste={(e) => {
        const fs = [...e.clipboardData.files];
        if (fs.length) void add(fs);
      }}
    >
      {value.map((p) => (
        <span key={p.fileId} className="ph">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={p.url} alt="" />
          <button type="button" aria-label="사진 빼기" onClick={() => onChange(value.filter((x) => x.fileId !== p.fileId))}>
            <Icon name="x" size={14} />
          </button>
        </span>
      ))}
      <button type="button" className="add" disabled={!!busy || value.length >= max} onClick={() => input.current?.click()}>
        <Icon name="plus" size={18} />
        {busy || label}
      </button>
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          void add([...(e.target.files ?? [])]);
          e.target.value = '';
        }}
      />
    </div>
  );
}

export interface Shot {
  url: string | null;
  caption?: string | null;
  name?: string;
  mime?: string;
}
/** 사진 · 문서 크게 보기: 앞뒤 · 확대 · 전체화면 · 인쇄 · 공유 · 내려받기 */
export function Lightbox({ items, index, onIndex, onClose, extra }: { items: Shot[]; index: number; onIndex: (i: number) => void; onClose: () => void; extra?: ReactNode }) {
  const [zoom, setZoom] = useState(100);
  const wrap = useRef<HTMLDivElement>(null);
  const it = items[index];
  useEffect(() => setZoom(100), [index]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopImmediatePropagation();
        onClose();
      } else if (e.key === 'ArrowLeft' && index > 0) onIndex(index - 1);
      else if (e.key === 'ArrowRight' && index < items.length - 1) onIndex(index + 1);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [index, items.length, onClose, onIndex]);
  if (!it) return null;
  const isImg = !it.mime || it.mime.startsWith('image/');
  const print = () => {
    if (!it.url) return;
    const w = window.open('', '_blank');
    if (!w) return toast('팝업이 막혀 있어요. 브라우저에서 허용해 주세요.');
    w.document.write(`<title>${(it.caption ?? it.name ?? '인쇄').replace(/</g, '')}</title><img src="${it.url}" style="max-width:100%" onload="print()">`);
    w.document.close();
  };
  const share = async () => {
    if (!it.url) return;
    if (navigator.share) await navigator.share({ url: it.url, title: it.caption ?? it.name ?? '' }).catch(() => undefined);
    else await copyText(it.url, '주소를 복사했어요. 7일 동안 열려요.');
  };
  return (
    <div className="lk-light" ref={wrap} role="dialog" aria-modal="true" aria-label="크게 보기">
      <div className="bar">
        <button className="btn sm" onClick={onClose} aria-label="닫기">
          <Icon name="x" size={16} />
        </button>
        <span className="n">
          {index + 1} / {items.length}
        </span>
        <span className="cap">{it.caption ?? it.name ?? ''}</span>
        <span className="grow" />
        {extra}
        {isImg && (
          <>
            <button className="btn sm" onClick={() => setZoom((z) => Math.max(50, z - 25))} aria-label="작게">
              <Icon name="minus" size={16} />
            </button>
            <span className="n">{zoom}%</span>
            <button className="btn sm" onClick={() => setZoom((z) => Math.min(300, z + 25))} aria-label="크게">
              <Icon name="plus" size={16} />
            </button>
          </>
        )}
        <button className="btn sm" onClick={() => (document.fullscreenElement ? document.exitFullscreen() : wrap.current?.requestFullscreen())}>
          전체화면
        </button>
        {isImg && (
          <button className="btn sm" onClick={print}>
            인쇄
          </button>
        )}
        <button className="btn sm" onClick={share}>
          공유
        </button>
        {it.url && (
          <a className="btn sm" href={it.url} download={it.name ?? ''} target="_blank" rel="noreferrer">
            <Icon name="download" size={16} />
            내려받기
          </a>
        )}
      </div>
      <div className="stage" onClick={(e) => e.target === e.currentTarget && onClose()}>
        {index > 0 && (
          <button className="nav prev" onClick={() => onIndex(index - 1)} aria-label="앞 사진">
            <Icon name="chevL" size={24} />
          </button>
        )}
        {!it.url ? (
          <p className="none">저장소가 꺼져 있어 파일을 보여 줄 수 없어요.</p>
        ) : isImg ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={it.url} alt={it.caption ?? ''} style={{ width: zoom === 100 ? undefined : `${zoom}%`, maxWidth: zoom === 100 ? '100%' : 'none', maxHeight: zoom === 100 ? '100%' : 'none' }} />
        ) : it.mime === 'application/pdf' ? (
          <iframe src={it.url} title={it.name ?? '문서'} />
        ) : (
          <p className="none">미리 볼 수 없는 파일이에요. 내려받아 열어 주세요.</p>
        )}
        {index < items.length - 1 && (
          <button className="nav next" onClick={() => onIndex(index + 1)} aria-label="뒤 사진">
            <Icon name="chevR" size={24} />
          </button>
        )}
      </div>
    </div>
  );
}

/** 사진 칸: 주소가 없으면(저장소 꺼짐) 회색 칸 */
export function Thumb({ url, alt = '', onClick, children }: { url: string | null; alt?: string; onClick?: () => void; children?: ReactNode }) {
  const [bad, setBad] = useState(false);
  return (
    <button type="button" className="lk-thumb" onClick={onClick} aria-label={alt || '사진 크게 보기'}>
      {url && !bad ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="" loading="lazy" onError={() => setBad(true)} />
      ) : (
        <Icon name="image" size={20} />
      )}
      {children}
    </button>
  );
}
