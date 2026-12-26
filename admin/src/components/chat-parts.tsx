'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { projectColor } from '@the-besir/shared';
import { Icon } from '@the-besir/ui';

/** 채팅방 화면들이 같이 쓰는 모양 · 날짜 글 · 작은 부품 */

export type RoomKind = 'PROJECT' | 'GENERAL';

export interface ChatRoomInfo {
  id: string;
  kind: RoomKind;
  projectId: string | null;
  name: string;
  colorKey: string | null;
  projectStatus: string | null;
  count: number;
  memberCount: number;
  joined: boolean;
  pinned: boolean;
  muted: boolean;
  archived: boolean;
  trashed: boolean;
  gone: boolean;
  readOnly: string | null;
  canWrite: boolean;
  canSend: boolean;
  canRedact: boolean;
}

export interface ChatListRoom {
  id: string;
  kind: RoomKind;
  projectId: string | null;
  name: string;
  colorKey: string | null;
  projectStatus: string | null;
  archived: boolean;
  trashed: boolean;
  gone: boolean;
  count: number;
  lastMessageAt: string;
  last: { by: string | null; text: string } | null;
  joined: boolean;
  pinned: boolean;
  muted: boolean;
  unread: number;
  mentionCount: number;
}

export interface ChatFile {
  id: string;
  name: string;
  mime: string;
  size: number;
  image: boolean;
  url: string | null;
  doc: boolean | null;
}

export interface ChatMsg {
  id: string;
  roomId: string;
  userId: string | null;
  name: string | null;
  text: string;
  files: ChatFile[];
  replyTo: { id: string; name: string | null; text: string } | null;
  mentions: string[];
  edited: boolean;
  deleted: boolean;
  redacted: boolean;
  purgePending?: boolean;
  createdAt: string;
  /** 아직 서버에 닿지 않은 내 말 */
  pending?: 'sending' | 'failed';
  pendingNote?: string;
}

export interface ChatReader {
  userId: string;
  name: string;
  readAt: string;
}

/** 목록이 다시 불러와야 할 때 대화 화면이 보내는 신호 */
export const CHAT_CHANGED = 'lk-chat:changed';
export const chatChanged = () => window.dispatchEvent(new Event(CHAT_CHANGED));

const DOW = ['일', '월', '화', '수', '목', '금', '토'];
const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/** 2026.12.9 (수) */
export const dayLabel = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()} (${DOW[d.getDay()]})`;
};
export const dayKey = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
};
/** 오전 9:05 */
export const timeLabel = (iso: string) => {
  const d = new Date(iso);
  const h = d.getHours();
  return `${h < 12 ? '오전' : '오후'} ${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')}`;
};
/** 목록 오른쪽: 오늘은 시각, 올해는 12.9 (수), 그 전은 2025.12.9 */
export const listStamp = (iso: string) => {
  const d = new Date(iso);
  const now = new Date();
  if (sameDay(d, now)) return timeLabel(iso);
  if (d.getFullYear() === now.getFullYear()) return `${d.getMonth() + 1}.${d.getDate()} (${DOW[d.getDay()]})`;
  return `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()}`;
};
export const fileSize = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1024))}KB`);

export const kindLabel = (k: RoomKind) => (k === 'PROJECT' ? '현장 채팅방' : '일반 채팅방');

/** 방 얼굴: 현장은 현장 색 바탕에 첫 글자, 일반방은 말풍선 */
export function RoomTile({ room, size = 40 }: { room: { kind: RoomKind; projectId: string | null; colorKey: string | null; name: string }; size?: number }) {
  if (room.kind === 'PROJECT' && room.projectId) {
    const c = projectColor({ id: room.projectId, colorKey: room.colorKey });
    return (
      <span className="lk-chat-tile" style={{ width: size, height: size, background: c.bg, color: c.fg }} aria-hidden="true">
        {[...room.name.trim()][0] ?? '현'}
      </span>
    );
  }
  return (
    <span className="lk-chat-tile plain" style={{ width: size, height: size }} aria-hidden="true">
      <Icon name="chat" size={size >= 40 ? 20 : 16} />
    </span>
  );
}

/** 사람 얼굴: 이름 첫 글자 */
export function Face({ name, size = 32 }: { name: string | null; size?: number }) {
  return (
    <span className="lk-chat-face" style={{ width: size, height: size }} aria-hidden="true">
      {name ? [...name.trim()][0] : '·'}
    </span>
  );
}

/** Esc 로 닫기 */
export function useEsc(onClose: () => void, on = true) {
  const fn = useRef(onClose);
  fn.current = onClose;
  useEffect(() => {
    if (!on) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && fn.current();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [on]);
}

/** 되돌리기 어려운 일을 한 번 더 묻는 작은 창 */
export function Confirm({
  title,
  children,
  ok,
  danger,
  busy,
  onOk,
  onClose,
}: {
  title: string;
  children?: ReactNode;
  ok: string;
  danger?: boolean;
  busy?: boolean;
  onOk: () => void;
  onClose: () => void;
}) {
  useEsc(onClose);
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus(), []);
  return (
    <div className="modal show lk-chat-confirm" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="box" role="alertdialog" aria-modal="true" aria-label={title}>
        <h2>{title}</h2>
        {children && <p className="lk-chat-confirm-d">{children}</p>}
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button className="btn ghost" onClick={onClose}>
            그만두기
          </button>
          <button ref={first} className={`btn ${danger ? 'lk-chat-danger' : 'on'}`} disabled={busy} onClick={onOk}>
            {ok}
          </button>
        </div>
      </div>
    </div>
  );
}
