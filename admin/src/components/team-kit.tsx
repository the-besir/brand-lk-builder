'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { JobColor, TeamPermMap } from '@the-besir/shared';
import { Icon, toast, type IconName } from '@the-besir/ui';
import { writeClipboard } from '@the-besir/web/client';

/* ───────── 서버 응답 모양 (server/src/work/team.*) ───────── */

export type Role = 'OWNER' | 'GM' | 'LEAD' | 'MEMBER';

export interface Member {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  role: Role;
  operator: boolean;
  jobRole: string | null;
  teamId: string | null;
  joinedOn: string | null;
  joinedAt: string;
  leftAt: string | null;
  active: boolean;
  me: boolean;
  custom: boolean;
  perms?: TeamPermMap;
}
export interface JobRoleRow {
  id: string;
  label: string;
  colorKey: JobColor;
  system?: boolean;
  memberCount: number;
}
export interface OrgTeam {
  id: string;
  name: string;
  colorKey: JobColor;
  isDefault?: boolean;
  memberCount: number;
}
export interface InviteRow {
  id: string;
  name: string;
  jobRole: string | null;
  phone: string | null;
  method: 'ALIMTALK' | 'LINK';
  state: 'PENDING' | 'EXPIRED' | 'ACCEPTED';
  expiresAt: string;
  acceptedAt: string | null;
  createdAt: string;
  sentAt: string;
  token: string | null;
}
export interface Overview {
  me: { id: string; role: Role; boss: boolean; perms: TeamPermMap };
  org: {
    enabled: boolean;
    teams: OrgTeam[];
    rolePerms: Record<'GM' | 'LEAD' | 'MEMBER', TeamPermMap> | null;
    canUndo: boolean;
  };
  approval: { enabled: boolean; leave: boolean; purchase: boolean; issue: boolean };
  jobRoles: JobRoleRow[];
  jobRoleLimit: number;
  members: Member[];
  former: Member[];
  invites: InviteRow[] | null;
}

export interface VendorMember {
  id: string;
  name: string;
  phone: string | null;
  role: string | null;
  dayPay: number | null;
  hasAccount: boolean;
  account?: string | null;
  tax33: boolean;
  lead: boolean;
}
export interface TeamVendor {
  id: string;
  kind: 'PARTNER' | 'SUPPLIER';
  name: string;
  alias: string;
  trade: string;
  trades: string[];
  contactName: string | null;
  phone: string | null;
  payType: string | null;
  unitPrice: number | null;
  unit: string;
  taxOnUs: boolean;
  payMethod: string;
  hasBankAccount: boolean;
  bankAccount?: string | null;
  payTerm: string | null;
  rating: number;
  memo: string | null;
  address: string;
  homepage: string;
  favorite: boolean;
  active: boolean;
  members: VendorMember[];
  activeProjects: number;
  link: { has: boolean; on: boolean; opens: number; lastAt: string | null };
  createdAt: string;
}

/* ───────── 작은 도우미 ───────── */

export const ymd = (v: string | null | undefined) => {
  if (!v) return '';
  const d = new Date(v);
  return `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()}`;
};
export const dateTime = (v: string | null | undefined) =>
  v ? new Date(v).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
export const won = (n: number) => `${n.toLocaleString('ko-KR')}원`;
export const errMsg = (e: unknown) => (e as Error).message;

export async function copyText(text: string, done = '복사했어요.') {
  try {
    await writeClipboard(text);
    toast(done);
  } catch {
    toast('복사하지 못했어요. 길게 눌러 직접 복사해 주세요.');
  }
}

/** 파일로 내려받기 */
export function saveFile(name: string, text: string, mime: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: mime }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/* ───────── 작은 부품 ───────── */

/** 켜고 끄는 단추. 켜진 상태는 검정 */
export function Switch({ on, onChange, label, disabled }: { on: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} className={`lk-tm-sw ${on ? 'on' : ''}`} onClick={() => onChange(!on)}>
      <i />
    </button>
  );
}

/** 직무 꼬리표 */
export function JobTag({ label, jobs }: { label: string | null; jobs: { label: string; colorKey: JobColor }[] }) {
  if (!label) return null;
  const c = jobs.find((j) => j.label === label)?.colorKey ?? 'cool';
  return (
    <span className="lk-tm-job" data-c={c}>
      {label}
    </span>
  );
}

/** 머리글자 동그라미 */
export function Avatar({ name, color = 'cool' }: { name: string; color?: JobColor }) {
  return (
    <span className="lk-tm-av" data-c={color} aria-hidden="true">
      {[...name.trim()][0] ?? '?'}
    </span>
  );
}

/** 아이콘만 있는 작은 단추 (복사 · 전화) */
export function IconBtn({ icon, label, onClick, href }: { icon: IconName; label: string; onClick?: () => void; href?: string }) {
  return href ? (
    <a className="lk-tm-ib" href={href} aria-label={label} title={label}>
      <Icon name={icon} size={16} />
    </a>
  ) : (
    <button type="button" className="lk-tm-ib" onClick={onClick} aria-label={label} title={label}>
      <Icon name={icon} size={16} />
    </button>
  );
}

export interface MenuItem {
  label: string;
  icon?: IconName;
  danger?: boolean;
  onClick: () => void;
}
/** [관리] 메뉴. 바깥을 누르거나 Esc 로 닫힌다 */
export function ManageMenu({ items, label = '관리' }: { items: (MenuItem | false | null | undefined)[]; label?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const out = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', out);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', out);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  const list = items.filter(Boolean) as MenuItem[];
  if (!list.length) return null;
  return (
    <div className="lk-tm-menu" ref={ref}>
      <button type="button" className="lk-tm-ib" aria-haspopup="menu" aria-expanded={open} aria-label={label} title={label} onClick={() => setOpen((v) => !v)}>
        <Icon name="more" size={20} />
      </button>
      {open && (
        <div className="pop" role="menu">
          {list.map((it) => (
            <button
              key={it.label}
              type="button"
              role="menuitem"
              className={it.danger ? 'dan' : ''}
              onClick={() => {
                setOpen(false);
                it.onClick();
              }}
            >
              {it.icon && <Icon name={it.icon} size={18} />}
              {it.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * 팝업 틀. 머리 줄(제목 + 닫기)과 아래 버튼 줄은 붙어 있고 가운데만 굴러간다(lk.css .modal).
 * 작성 중에 바깥 · 닫기 · Esc 를 누르면 unsaved-guard 가 먼저 묻는다.
 */
export function Modal({ title, sub, onClose, wide, narrow, foot, children }: { title: ReactNode; sub?: ReactNode; onClose: () => void; wide?: boolean; narrow?: boolean; foot?: ReactNode; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.querySelector('.tb-dp')) return;
      const all = [...document.querySelectorAll('.modal.show')];
      if (all[all.length - 1] === ref.current) onClose();
    };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);
  return (
    <div ref={ref} className="modal show lk-tm-modal" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`box col ${wide ? 'wide' : ''} ${narrow ? 'narrow' : ''}`} role="dialog" aria-modal="true">
        <div className="row">
          <div className="col grow" style={{ gap: 2 }}>
            <h2>{title}</h2>
            {sub && <span className="sm mut">{sub}</span>}
          </div>
          <button type="button" className="btn sm ghost" onClick={onClose}>
            닫기
          </button>
        </div>
        <div className="body col">{children}</div>
        {foot && <div className="row foot">{foot}</div>}
      </div>
    </div>
  );
}

/** 한 번 더 묻는 창 */
export function Confirm({ title, children, yes, danger, busy, onYes, onClose }: { title: string; children: ReactNode; yes: string; danger?: boolean; busy?: boolean; onYes: () => void; onClose: () => void }) {
  return (
    <Modal
      title={title}
      narrow
      onClose={onClose}
      foot={
        <>
          <span className="grow" />
          <button type="button" className="btn ghost" onClick={onClose}>
            취소
          </button>
          <button type="button" className={`btn ${danger ? 'lk-tm-danger' : 'acc'}`} disabled={busy} onClick={onYes}>
            {yes}
          </button>
        </>
      }
    >
      <div className="lk-tm-say">{children}</div>
    </Modal>
  );
}

/** 라벨 + 입력칸 한 묶음 */
export function Field({ label, need, hint, full, children }: { label: string; need?: boolean; hint?: ReactNode; full?: boolean; children: ReactNode }) {
  return (
    <div className={`lk-tm-f ${full ? 'full' : ''}`}>
      <label>
        {label}
        {need && <b className="need"> 필수</b>}
      </label>
      {children}
      {hint && <p className="hint">{hint}</p>}
    </div>
  );
}
