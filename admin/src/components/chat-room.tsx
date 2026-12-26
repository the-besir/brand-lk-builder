'use client';

import Link from 'next/link';
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Icon, toast, type IconName } from '@the-besir/ui';
import { api, ApiError, useMe } from '@the-besir/web/client';
import {
  chatChanged,
  Confirm,
  dayKey,
  dayLabel,
  Face,
  fileSize,
  kindLabel,
  RoomTile,
  timeLabel,
  useEsc,
  type ChatFile,
  type ChatMsg,
  type ChatReader,
  type ChatRoomInfo,
} from './chat-parts';

const MAX_FILES = 10;
const MAX_SIZE = 50 * 1024 * 1024;
const NOTI_LATER = 'lk-chat-noti-later';

interface Feed {
  room: ChatRoomInfo;
  messages: ChatMsg[];
  changed: ChatMsg[];
  readers: ChatReader[];
  hasBefore: boolean;
  hasAfter: boolean;
  prevRead: string | null;
  now: string;
}
interface Found {
  id: string;
  name: string;
  text: string;
  files: { name: string; image: boolean }[];
  createdAt: string;
}
interface Photo {
  id: string;
  messageId: string;
  name: string;
  by: string;
  url: string | null;
  createdAt: string;
}
interface Candidate {
  id: string;
  name: string;
  tag: string | null;
  joined: boolean;
  canView: boolean;
  me: boolean;
}

const errText = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : e instanceof Error && e.message ? e.message : fallback);
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** 큰 사진은 긴 변 2000px JPEG 로 줄여서 올린다. 그 밖의 파일은 그대로 */
async function shrink(file: File) {
  const base = { blob: file as Blob, mime: file.type || 'application/octet-stream', name: file.name, width: undefined as number | undefined, height: undefined as number | undefined };
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return base;
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
    if (k === 1) return { ...base, width: bmp.width, height: bmp.height };
    const width = Math.round(bmp.width * k);
    const height = Math.round(bmp.height * k);
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    c.getContext('2d')?.drawImage(bmp, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/jpeg', 0.86));
    if (!blob) return base;
    return { blob, mime: 'image/jpeg', name: file.name.replace(/\.[^.]+$/, '') + '.jpg', width, height };
  } catch {
    return base;
  }
}

async function uploadOne(file: File): Promise<string> {
  const s = await shrink(file);
  const r = await api<{ id: string; uploadUrl: string; local: boolean }>('chat/files', {
    body: { name: s.name, mime: s.mime.slice(0, 120), size: s.blob.size, width: s.width, height: s.height },
  });
  let up: Response;
  if (r.local) {
    up = await fetch(r.uploadUrl, { method: 'PUT', headers: { 'content-type': 'application/octet-stream' }, body: s.blob });
  } else {
    const fd = new FormData();
    fd.append('cacheControl', '3600');
    fd.append('', s.blob, s.name);
    up = await fetch(r.uploadUrl, { method: 'PUT', body: fd });
  }
  if (!up.ok) throw new Error(`'${file.name}'을 올리지 못했어요.`);
  return r.id;
}

/** 파일 열기: 주소를 새로 받아 연다. 이 컴퓨터에 받아 둔 파일은 이름을 붙여 내려받는다 */
async function openFile(f: { id: string; name: string }) {
  try {
    const r = await api<{ url: string | null; name: string; image: boolean }>(`chat/files/${f.id}/url`);
    if (!r.url) return toast('파일을 찾지 못했어요. 지워졌을 수 있어요.');
    if (!r.url.startsWith('/api/')) return void window.open(r.url, '_blank', 'noopener');
    const res = await fetch(r.url);
    if (!res.ok) return toast('파일을 열지 못했어요.');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(await res.blob());
    a.download = f.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  } catch (e) {
    toast(errText(e, '파일을 열지 못했어요.'));
  }
}

function saveText(filename: string, text: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\ufeff' + text], { type: 'text/plain;charset=utf-8' }));
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

/** 현장 화면의 '채팅' 탭에 넣는 대화. 그 현장의 채팅방이 없으면 처음 열 때 만든다 */
export function ProjectChat({ projectId }: { projectId: string }) {
  const [roomId, setRoomId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setRoomId(null);
    setError(null);
    api<{ room: ChatRoomInfo }>(`chat/rooms/by-project/${projectId}`, { method: 'POST' })
      .then((r) => live && setRoomId(r.room.id))
      .catch((e) => live && setError(errText(e, '채팅방을 열지 못했어요.')));
    return () => {
      live = false;
    };
  }, [projectId]);
  if (error) return <div className="lk-chat-room embedded lk-chat-blank">{error}</div>;
  if (!roomId) return <div className="lk-chat-room embedded lk-chat-blank">채팅방을 여는 중이에요…</div>;
  return <ChatRoom roomId={roomId} embedded />;
}

/**
 * 대화 화면 하나. 채팅방 메뉴의 오른쪽과 현장 화면의 '채팅' 탭이 같이 쓴다.
 * - focusId: 찾은 말로 바로 가기 (그 말의 앞뒤를 보여 준다)
 * - onBack: 휴대폰에서 목록으로 돌아가기
 */
export function ChatRoom({
  roomId,
  embedded = false,
  focusId = null,
  onBack,
}: {
  roomId: string;
  embedded?: boolean;
  focusId?: string | null;
  onBack?: () => void;
}) {
  const { me } = useMe();
  const myId = me?.user.id ?? null;
  const myIdRef = useRef(myId);
  myIdRef.current = myId;
  const [room, setRoom] = useState<ChatRoomInfo | null>(null);
  const [msgs, setMsgs] = useState<ChatMsg[]>([]);
  const [readers, setReaders] = useState<ChatReader[]>([]);
  const [hasBefore, setHasBefore] = useState(false);
  const [hasAfter, setHasAfter] = useState(false);
  const [around, setAround] = useState<string | null>(null);
  const [unreadFrom, setUnreadFrom] = useState<string | null>(null);
  const [fail, setFail] = useState<string | null>(null);
  const [lost, setLost] = useState(false);
  const [fresh, setFresh] = useState(0);
  const [busyMore, setBusyMore] = useState(false);

  const [text, setText] = useState('');
  const [picked, setPicked] = useState<{ key: string; file: File; url: string | null }[]>([]);
  const [replyTo, setReplyTo] = useState<ChatMsg | null>(null);
  const [editing, setEditing] = useState<ChatMsg | null>(null);
  const [sending, setSending] = useState(false);
  const [at, setAt] = useState<{ q: string; start: number; i: number } | null>(null);

  const [menu, setMenu] = useState(false);
  const [sheet, setSheet] = useState<ChatMsg | null>(null);
  const [searchOn, setSearchOn] = useState(false);
  const [dialog, setDialog] = useState<null | 'people' | 'photos' | 'rename'>(null);
  const [ask, setAsk] = useState<null | { kind: 'delete' | 'redact' | 'purge'; m: ChatMsg } | { kind: 'leave' | 'archive' | 'restore' }>(null);
  const [askBusy, setAskBusy] = useState(false);
  const [view, setView] = useState<{ list: { url: string; name: string; id: string }[]; i: number } | null>(null);
  const [noti, setNoti] = useState(false);
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 860px)');
    const on = () => setNarrow(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);

  const listRef = useRef<HTMLDivElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const lastId = useRef<string | null>(null);
  const since = useRef<string | null>(null);
  const atBottom = useRef(true);
  const aroundRef = useRef<string | null>(null);
  aroundRef.current = around;
  const stick = useRef<'bottom' | 'keep' | 'unread' | string | null>(null);
  const keepFrom = useRef(0);
  const roomRef = useRef<ChatRoomInfo | null>(null);
  roomRef.current = room;
  const press = useRef<ReturnType<typeof setTimeout> | null>(null);

  const real = (list: ChatMsg[]) => list.filter((m) => !m.pending);
  const noteLast = (list: ChatMsg[]) => {
    const r = real(list);
    lastId.current = r.length ? r[r.length - 1].id : lastId.current;
  };

  /** 처음 · 최근 대화 불러오기 */
  const loadLatest = useCallback(async () => {
    try {
      const r = await api<Feed>(`chat/rooms/${roomId}/messages?seen=1`);
      setRoom(r.room);
      setReaders(r.readers);
      setMsgs(r.messages);
      setHasBefore(r.hasBefore);
      setHasAfter(false);
      setAround(null);
      setFresh(0);
      setFail(null);
      setLost(false);
      lastId.current = r.messages.length ? r.messages[r.messages.length - 1].id : null;
      since.current = r.now;
      const first = r.prevRead ? r.messages.find((m) => m.createdAt > r.prevRead! && m.userId !== myIdRef.current && !m.deleted && !m.redacted) : null;
      setUnreadFrom(first?.id ?? null);
      stick.current = first ? 'unread' : 'bottom';
      atBottom.current = true;
      if (first) chatChanged();
    } catch (e) {
      setFail(errText(e, '대화를 불러오지 못했어요.'));
    }
  }, [roomId]);

  /** 찾은 말의 앞뒤 보기 */
  const loadAround = useCallback(
    async (id: string) => {
      try {
        const r = await api<Feed>(`chat/rooms/${roomId}/messages?around=${id}`);
        setRoom(r.room);
        setReaders(r.readers);
        setMsgs(r.messages);
        setHasBefore(r.hasBefore);
        setHasAfter(r.hasAfter);
        setAround(id);
        setUnreadFrom(null);
        setFresh(0);
        setFail(null);
        noteLast(r.messages);
        stick.current = id;
      } catch (e) {
        toast(errText(e, '그 말을 찾지 못했어요.'));
      }
    },
    [roomId],
  );

  useEffect(() => {
    setRoom(null);
    setMsgs([]);
    setText('');
    setPicked([]);
    setReplyTo(null);
    setEditing(null);
    setSearchOn(false);
    setMenu(false);
    setDialog(null);
    lastId.current = null;
    since.current = null;
    if (focusId) void loadAround(focusId);
    else void loadLatest();
  }, [roomId, focusId, loadLatest, loadAround]);

  /** 새 말 받아오기 (몇 초마다) */
  const poll = useCallback(async () => {
    if (aroundRef.current || !roomRef.current) return;
    const visible = document.visibilityState === 'visible';
    const qs = new URLSearchParams();
    if (lastId.current) qs.set('after', lastId.current);
    if (since.current) qs.set('since', since.current);
    if (visible && atBottom.current) qs.set('seen', '1');
    try {
      const r = await api<Feed>(`chat/rooms/${roomId}/messages?${qs}`);
      if (aroundRef.current) return;
      since.current = r.now;
      setLost(false);
      setRoom(r.room);
      setReaders(r.readers);
      if (!r.messages.length && !r.changed.length) return;
      const others = r.messages.filter((m) => m.userId !== myIdRef.current);
      setMsgs((cur) => {
        const map = new Map(r.changed.map((m) => [m.id, m]));
        const have = new Set(cur.map((m) => m.id));
        const next = cur.map((m) => map.get(m.id) ?? m);
        const add = r.messages.filter((m) => !have.has(m.id));
        if (!add.length) return next;
        const pend = next.filter((m) => m.pending);
        const merged = [...next.filter((m) => !m.pending), ...add].sort((a, b) => (a.id < b.id ? -1 : 1));
        noteLast(merged);
        return [...merged, ...pend];
      });
      if (r.messages.length) {
        if (atBottom.current) stick.current = 'bottom';
        else if (others.length) setFresh((n) => n + others.length);
        if (others.length) {
          chatChanged();
          const rm = r.room;
          if (!visible && rm.joined && !rm.muted && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
            const last = others[others.length - 1];
            try {
              new Notification(rm.name, { body: `${last.name ?? ''}: ${last.text || (last.files.length ? '사진 · 파일을 보냈어요' : '')}`, tag: rm.id });
            } catch {}
          }
        }
      }
    } catch (e) {
      if (e instanceof ApiError && (e.status === 403 || e.status === 404)) setFail(e.message);
      else setLost(true);
    }
  }, [roomId]);

  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    let live = true;
    const loop = async () => {
      await poll();
      if (live) t = setTimeout(loop, document.visibilityState === 'visible' ? 3000 : 12000);
    };
    t = setTimeout(loop, 3000);
    const wake = () => document.visibilityState === 'visible' && void poll();
    document.addEventListener('visibilitychange', wake);
    return () => {
      live = false;
      clearTimeout(t);
      document.removeEventListener('visibilitychange', wake);
    };
  }, [poll]);

  useEffect(() => {
    setNoti(typeof Notification !== 'undefined' && Notification.permission === 'default' && !localStorage.getItem(NOTI_LATER));
  }, []);

  // 불러온 뒤 자리 잡기: 맨 아래 · 안 읽은 곳 · 찾은 말 · 옛 대화를 더 불렀을 때는 보던 자리 그대로
  useLayoutEffect(() => {
    const el = listRef.current;
    const s = stick.current;
    if (!el || !s) return;
    stick.current = null;
    if (s === 'bottom') el.scrollTop = el.scrollHeight;
    else if (s === 'keep') el.scrollTop += el.scrollHeight - keepFrom.current;
    else {
      const target = el.querySelector<HTMLElement>(s === 'unread' ? '.lk-chat-unread' : `[data-mid="${s}"]`);
      if (!target) el.scrollTop = el.scrollHeight;
      else {
        el.scrollTop = Math.max(0, target.offsetTop - el.clientHeight / 3);
        if (s !== 'unread') flash(target);
      }
    }
    atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  }, [msgs]);

  const flash = (el: HTMLElement) => {
    el.classList.remove('flash');
    void el.offsetWidth;
    el.classList.add('flash');
  };

  const onScroll = () => {
    const el = listRef.current;
    if (!el) return;
    atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    if (atBottom.current && fresh) setFresh(0);
  };

  const toBottom = () => {
    const el = listRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    setFresh(0);
  };

  const loadOlder = async () => {
    const first = real(msgs)[0];
    if (!first || busyMore) return;
    setBusyMore(true);
    try {
      const r = await api<Feed>(`chat/rooms/${roomId}/messages?before=${first.id}`);
      keepFrom.current = listRef.current?.scrollHeight ?? 0;
      stick.current = 'keep';
      setMsgs((cur) => [...r.messages.filter((m) => !cur.some((c) => c.id === m.id)), ...cur]);
      setHasBefore(r.hasBefore);
    } catch (e) {
      toast(errText(e, '이전 대화를 불러오지 못했어요.'));
    } finally {
      setBusyMore(false);
    }
  };

  const loadNewer = async () => {
    const r0 = real(msgs);
    const last = r0[r0.length - 1];
    if (!last || busyMore) return;
    setBusyMore(true);
    try {
      const r = await api<Feed>(`chat/rooms/${roomId}/messages?after=${last.id}`);
      setMsgs((cur) => [...cur, ...r.messages.filter((m) => !cur.some((c) => c.id === m.id))]);
      if (r.messages.length < 200) await loadLatest();
    } catch (e) {
      toast(errText(e, '다음 대화를 불러오지 못했어요.'));
    } finally {
      setBusyMore(false);
    }
  };

  /** 그 말이 있는 자리로 */
  const jump = (id: string) => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-mid="${id}"]`);
    if (el && listRef.current) {
      listRef.current.scrollTo({ top: Math.max(0, el.offsetTop - listRef.current.clientHeight / 3), behavior: 'smooth' });
      flash(el);
    } else void loadAround(id);
  };

  // ───────── 보내기 · 고치기 ─────────

  const grow = () => {
    const ta = taRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(ta.scrollHeight, 168)}px`;
  };
  useEffect(grow, [text]);

  const people = useMemo(() => readers.filter((r) => r.userId !== myId), [readers, myId]);
  const atList = useMemo(() => {
    if (!at) return [];
    const q = at.q.toLowerCase();
    return people.filter((p) => p.name.toLowerCase().includes(q)).slice(0, 8);
  }, [at, people]);

  const readAt = (value: string, caret: number) => {
    const m = /(^|\s)@([^\s@]{0,20})$/.exec(value.slice(0, caret));
    setAt(m ? { q: m[2], start: caret - m[2].length - 1, i: 0 } : null);
  };

  const pickAt = (name: string) => {
    if (!at) return;
    const ta = taRef.current;
    const caret = ta?.selectionStart ?? text.length;
    const next = `${text.slice(0, at.start)}@${name} ${text.slice(caret)}`;
    setText(next);
    setAt(null);
    requestAnimationFrame(() => {
      const pos = at.start + name.length + 2;
      ta?.focus();
      ta?.setSelectionRange(pos, pos);
    });
  };

  const addFiles = (list: FileList | File[]) => {
    const files = [...list];
    if (!files.length) return;
    const room0 = MAX_FILES - picked.length;
    const ok = files.filter((f) => f.size > 0 && f.size <= MAX_SIZE).slice(0, Math.max(0, room0));
    if (files.some((f) => f.size > MAX_SIZE)) toast('파일 하나는 50MB까지 보낼 수 있어요.');
    else if (files.length > room0) toast(`사진 · 파일은 한 번에 ${MAX_FILES}개까지 보낼 수 있어요.`);
    setPicked((cur) => [
      ...cur,
      ...ok.map((file) => ({
        key: `${file.name}-${file.size}-${Math.random().toString(36).slice(2, 8)}`,
        file,
        url: file.type.startsWith('image/') ? URL.createObjectURL(file) : null,
      })),
    ]);
  };

  const cancelDraft = () => {
    setReplyTo(null);
    if (editing) {
      setEditing(null);
      setText('');
    }
  };

  const submit = async () => {
    const body = text.trim();
    if (sending) return;
    if (editing) {
      if (!body) return;
      setSending(true);
      try {
        const r = await api<{ message: ChatMsg }>(`chat/messages/${editing.id}`, { method: 'PATCH', body: { text: body } });
        setMsgs((cur) => cur.map((m) => (m.id === r.message.id ? r.message : m)));
        setEditing(null);
        setText('');
      } catch (e) {
        toast(errText(e, '고치지 못했어요.'));
      } finally {
        setSending(false);
      }
      return;
    }
    if (!body && !picked.length) return;
    const files = picked;
    const reply = replyTo;
    const photos = files.filter((f) => f.url).length;
    const tmp: ChatMsg = {
      id: `tmp-${Date.now()}`,
      roomId,
      userId: myId,
      name: me?.user.name ?? null,
      text: body,
      files: [],
      replyTo: reply ? { id: reply.id, name: reply.name, text: reply.text || '사진 · 파일' } : null,
      mentions: [],
      edited: false,
      deleted: false,
      redacted: false,
      createdAt: new Date().toISOString(),
      pending: 'sending',
      pendingNote: files.length ? (photos === files.length ? `사진 ${files.length}장 보내는 중` : `파일 ${files.length}개 보내는 중`) : '보내는 중',
    };
    setText('');
    setPicked([]);
    setReplyTo(null);
    setAt(null);
    setSending(true);
    if (aroundRef.current) await loadLatest();
    stick.current = 'bottom';
    setMsgs((cur) => [...cur, tmp]);
    try {
      const fileIds: string[] = [];
      for (const f of files) fileIds.push(await uploadOne(f.file));
      const r = await api<{ message: ChatMsg }>(`chat/rooms/${roomId}/messages`, {
        body: { text: body || undefined, fileIds: fileIds.length ? fileIds : undefined, replyToId: reply?.id },
      });
      stick.current = 'bottom';
      setMsgs((cur) => {
        const rest = cur.filter((m) => m.id !== tmp.id && m.id !== r.message.id);
        const pend = rest.filter((m) => m.pending);
        const merged = [...rest.filter((m) => !m.pending), r.message].sort((a, b) => (a.id < b.id ? -1 : 1));
        noteLast(merged);
        return [...merged, ...pend];
      });
      files.forEach((f) => f.url && URL.revokeObjectURL(f.url));
      chatChanged();
    } catch (e) {
      // 못 보낸 말은 입력칸으로 되돌려 다시 보낼 수 있게 한다
      setMsgs((cur) => cur.filter((m) => m.id !== tmp.id));
      setText((cur) => cur || body);
      setPicked((cur) => (cur.length ? cur : files));
      setReplyTo(reply);
      toast(errText(e, '보내지 못했어요. 다시 보내 주세요.'));
    } finally {
      setSending(false);
      taRef.current?.focus();
    }
  };

  const onKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // 한글을 조합하는 중의 Enter 는 글자를 확정하는 것이라 보내지 않는다 (사파리는 229 로 온다)
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (at) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const n = atList.length || 1;
        return setAt({ ...at, i: (at.i + (e.key === 'ArrowDown' ? 1 : n - 1)) % n });
      }
      if ((e.key === 'Enter' || e.key === 'Tab') && atList[at.i] && !(e.ctrlKey || e.metaKey || e.shiftKey)) {
        e.preventDefault();
        return pickAt(atList[at.i].name);
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        return setAt(null);
      }
    }
    // Enter 보내기 · Shift+Enter 줄바꿈. 휴대폰 자판에는 Shift+Enter 가 없어 Enter 를 줄바꿈으로 두고 보내기 버튼을 쓴다
    const touch = window.matchMedia('(hover: none) and (pointer: coarse)').matches;
    if (e.key === 'Enter' && !e.shiftKey && (!touch || e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      if (!e.repeat) void submit();
    } else if (e.key === 'Escape' && (replyTo || editing)) {
      e.preventDefault();
      e.stopPropagation();
      cancelDraft();
    }
  };

  // ───────── 방 동작 ─────────

  const act = async (path: string, init: { method?: string; body?: unknown }, done?: string) => {
    try {
      const r = await api<{ room: ChatRoomInfo }>(path, init);
      setRoom(r.room);
      chatChanged();
      if (done) toast(done);
      return true;
    } catch (e) {
      toast(errText(e, '처리하지 못했어요.'));
      return false;
    }
  };
  const togglePin = () => room && act(`chat/rooms/${roomId}/prefs`, { method: 'PATCH', body: { pinned: !room.pinned } }, room.pinned ? '목록 고정을 풀었어요.' : '목록 맨 위에 고정했어요.');
  const toggleMute = () => room && act(`chat/rooms/${roomId}/prefs`, { method: 'PATCH', body: { muted: !room.muted } }, room.muted ? '이 대화 알림을 켰어요.' : '이 대화 알림을 껐어요.');
  const join = () => act(`chat/rooms/${roomId}/join`, { method: 'POST' }, '참여했어요. 이제 새 대화 알림을 받아요.');
  const doExport = async () => {
    try {
      const r = await api<{ filename: string; text: string; count: number }>(`chat/rooms/${roomId}/export`);
      saveText(r.filename, r.text);
      toast(`대화 ${r.count}개를 글 파일로 내보냈어요.`);
    } catch (e) {
      toast(errText(e, '내보내지 못했어요.'));
    }
  };

  const runAsk = async () => {
    if (!ask || askBusy) return;
    setAskBusy(true);
    try {
      if (ask.kind === 'leave') await act(`chat/rooms/${roomId}/leave`, { method: 'POST' }, '대화에서 나왔어요. 읽기는 계속할 수 있어요.');
      else if (ask.kind === 'archive') await act(`chat/rooms/${roomId}/archive`, { body: { archived: true } }, '보관했어요. [보관] 탭에서 볼 수 있어요.');
      else if (ask.kind === 'restore') await act(`chat/rooms/${roomId}/archive`, { body: { archived: false } }, '다시 꺼냈어요.');
      else if (ask.kind === 'delete') {
        const r = await api<{ message: ChatMsg }>(`chat/messages/${ask.m.id}`, { method: 'DELETE' });
        setMsgs((cur) => cur.map((m) => (m.id === r.message.id ? r.message : m)));
        chatChanged();
      } else if ('m' in ask) {
        const r = await api<{ message: ChatMsg; filesLeft: number }>(`chat/messages/${ask.m.id}/redact`, { method: 'POST' });
        setMsgs((cur) => cur.map((m) => (m.id === r.message.id ? r.message : m)));
        chatChanged();
        toast(r.filesLeft ? `내용은 지웠어요. 파일 ${r.filesLeft}개가 아직 남아 있어 다시 정리해야 해요.` : '내용 · 이름 · 첨부를 지웠어요.');
      }
    } catch (e) {
      toast(errText(e, '처리하지 못했어요.'));
    } finally {
      setAskBusy(false);
      setAsk(null);
    }
  };

  const startReply = (m: ChatMsg) => {
    setEditing(null);
    setReplyTo(m);
    taRef.current?.focus();
  };
  const startEdit = (m: ChatMsg) => {
    setReplyTo(null);
    setEditing(m);
    setText(m.text);
    setPicked([]);
    requestAnimationFrame(() => taRef.current?.focus());
  };

  // ───────── 그리기 ─────────

  const nameRe = useMemo(() => {
    const names = [...new Set(readers.map((r) => r.name))].sort((a, b) => b.length - a.length).map(esc);
    return names.length ? new RegExp(`(@(?:${names.join('|')}))`, 'g') : null;
  }, [readers]);
  const rich = (t: string): ReactNode =>
    nameRe
      ? t.split(nameRe).map((part, i) =>
          i % 2 ? (
            <b key={i} className="lk-chat-at">
              {part}
            </b>
          ) : (
            part
          ),
        )
      : t;
  const unreadOf = (m: ChatMsg) => (m.pending || m.deleted || m.redacted ? 0 : readers.filter((r) => r.userId !== m.userId && r.readAt < m.createdAt).length);

  if (fail)
    return (
      <div className={`lk-chat-room lk-chat-blank ${embedded ? 'embedded' : ''}`}>
        {onBack && (
          <button className="btn sm lk-chat-only-mo" onClick={onBack}>
            <Icon name="chevL" size={16} />
            목록으로
          </button>
        )}
        <p>{fail}</p>
      </div>
    );
  if (!room) return <div className={`lk-chat-room lk-chat-blank ${embedded ? 'embedded' : ''}`}>대화를 불러오는 중이에요…</div>;

  const general = room.kind === 'GENERAL';
  const sub = `${kindLabel(room.kind)} · 참여 ${room.memberCount}명 · 대화 ${room.count}개`;
  const headBtn = (icon: IconName, label: string, onClick: () => void, on = false, disabled = false) => (
    <button type="button" className={`lk-chat-ib lk-chat-only-pc ${on ? 'on' : ''}`} aria-label={label} title={label} aria-pressed={on || undefined} disabled={disabled} onClick={onClick}>
      <Icon name={icon} size={20} />
    </button>
  );
  const menuItem = (icon: IconName, label: string, onClick: () => void, cls = '') => (
    <button
      type="button"
      className={cls}
      onClick={() => {
        setMenu(false);
        onClick();
      }}
    >
      <Icon name={icon} size={20} />
      {label}
    </button>
  );

  let prevDay = '';
  let prev: ChatMsg | null = null;

  return (
    <section className={`lk-chat-room ${embedded ? 'embedded' : ''}`} aria-label={`${room.name} 대화`}>
      <header className="lk-chat-head">
        {onBack && (
          <button type="button" className="lk-chat-ib lk-chat-only-mo" aria-label="목록으로" onClick={onBack}>
            <Icon name="chevL" size={22} />
          </button>
        )}
        <RoomTile room={room} />
        <div className="lk-chat-head-t">
          <b>{room.name}</b>
          <span>
            <span className="lk-chat-only-pc">{sub}</span>
            <span className="lk-chat-only-mo">{kindLabel(room.kind)}</span>
            {room.pinned && <i>고정됨</i>}
            {room.muted && <i>알림 꺼짐</i>}
          </span>
        </div>
        {headBtn(room.pinned ? 'pushpinOff' : 'pushpin', room.pinned ? '목록 고정 풀기' : '목록 맨 위에 고정', togglePin, room.pinned, !room.joined)}
        <button type="button" className={`lk-chat-ib ${searchOn ? 'on' : ''}`} aria-label="이 대화 안에서 찾기" title="이 대화 안에서 찾기" aria-pressed={searchOn} onClick={() => setSearchOn((v) => !v)}>
          <Icon name="search" size={20} />
        </button>
        {headBtn('image', '사진 모아보기', () => setDialog('photos'))}
        {headBtn('users', '참여자', () => setDialog('people'))}
        {headBtn('download', '대화를 글 파일로 내보내기', doExport)}
        {headBtn(room.muted ? 'bellOff' : 'bell', room.muted ? '이 대화 알림 켜기' : '이 대화 알림 끄기', toggleMute, room.muted, !room.joined)}
        <div className="lk-chat-menu-wrap">
          <button type="button" className={`lk-chat-ib ${menu ? 'on' : ''}`} aria-label="대화방 관리" title="대화방 관리" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((v) => !v)}>
            <Icon name="more" size={20} />
          </button>
          {menu && (
            <>
              <div className="lk-chat-veil" onClick={() => setMenu(false)} />
              <div className="lk-chat-menu" role="menu" aria-label="대화방 관리">
                <div className="lk-chat-menu-t lk-chat-only-mo">{room.name}</div>
                {menuItem('users', '참여자 보기', () => setDialog('people'), 'lk-chat-only-mo')}
                {menuItem('image', '사진 모아보기', () => setDialog('photos'), 'lk-chat-only-mo')}
                {room.joined && menuItem(room.pinned ? 'pushpinOff' : 'pushpin', room.pinned ? '방 고정 풀기' : '방 고정', togglePin, 'lk-chat-only-mo')}
                {room.joined && menuItem(room.muted ? 'bell' : 'bellOff', room.muted ? '알림 켜기' : '알림 끄기', toggleMute, 'lk-chat-only-mo')}
                {menuItem('download', '대화 내보내기', doExport, 'lk-chat-only-mo')}
                {room.kind === 'PROJECT' && room.projectId && !room.gone && !embedded && (
                  <Link href={`/proj/${room.projectId}`} onClick={() => setMenu(false)}>
                    <Icon name="proj" size={20} />
                    현장으로 가기
                  </Link>
                )}
                {general && room.canSend && !room.archived && menuItem('pen', '이름 바꾸기', () => setDialog('rename'))}
                {general && room.canSend && (room.archived ? menuItem('archive', '다시 꺼내기', () => setAsk({ kind: 'restore' })) : menuItem('archive', '보관하기', () => setAsk({ kind: 'archive' })))}
                {room.joined && menuItem('logout', '나가기', () => setAsk({ kind: 'leave' }))}
                {!room.joined && !room.readOnly && menuItem('plus', '참여하기', join)}
              </div>
            </>
          )}
        </div>
      </header>

      {searchOn && <RoomSearch roomId={roomId} onClose={() => setSearchOn(false)} onPick={(id) => void loadAround(id)} />}

      <p className="lk-chat-who">
        <Icon name="info" size={16} />
        {general ? '회사 사람은 누구나 읽을 수 있는 대화방이에요. 비공개 대화방이 아니에요.' : '이 현장을 볼 수 있는 직원은 모두 이 대화를 읽을 수 있어요. 참여자는 알림을 받는 사람이에요.'}
      </p>

      {noti && room.joined && !room.readOnly && (
        <div className="lk-chat-noti">
          <Icon name="bell" size={20} />
          <span>새 대화가 오면 이 기기로 알려 드릴까요?</span>
          <button
            className="btn sm on"
            onClick={() => {
              void Notification.requestPermission().then((p) => {
                setNoti(false);
                toast(p === 'granted' ? '이제 새 대화를 알려 드려요.' : '알림이 막혀 있어요. 브라우저 설정에서 바꿀 수 있어요.');
              });
            }}
          >
            알림 켜기
          </button>
          <button
            className="btn sm ghost"
            onClick={() => {
              localStorage.setItem(NOTI_LATER, '1');
              setNoti(false);
            }}
          >
            나중에
          </button>
        </div>
      )}

      {around && (
        <div className="lk-chat-band">
          <span>찾은 자리의 앞뒤를 보고 있어요 · 새 대화는 잠시 멈춰 있어요</span>
          <button className="btn sm" onClick={() => void loadLatest()}>
            최근 대화로
          </button>
        </div>
      )}
      {lost && (
        <div className="lk-chat-band warn" role="status">
          <span>연결이 끊겨 새 대화를 받지 못하고 있어요 · 다시 이어지면 저절로 채워져요</span>
          <button className="btn sm" onClick={() => void poll()}>
            다시 시도
          </button>
        </div>
      )}

      <div className="lk-chat-scroll-wrap">
        <div
          className="lk-chat-scroll"
          ref={listRef}
          onScroll={onScroll}
          onDragOver={(e) => room.canWrite && e.preventDefault()}
          onDrop={(e) => {
            if (!room.canWrite || !e.dataTransfer.files.length) return;
            e.preventDefault();
            addFiles(e.dataTransfer.files);
          }}
        >
          {hasBefore && (
            <button className="btn sm lk-chat-more" disabled={busyMore} onClick={loadOlder}>
              이전 대화 더보기
            </button>
          )}
          {!msgs.length && (
            <div className="lk-chat-empty">
              <b>아직 오간 말이 없어요</b>
              일정이 바뀌거나 자재가 달라진 것처럼, 팀원이 알아야 할 것을 여기에 적어 주세요.
            </div>
          )}
          {msgs.map((m) => {
            const dk = dayKey(m.createdAt);
            const newDay = dk !== prevDay;
            prevDay = dk;
            const mine = !!myId && m.userId === myId;
            const cont = !newDay && !!prev && prev.userId === m.userId && !prev.redacted && !m.redacted && m.id !== unreadFrom && +new Date(m.createdAt) - +new Date(prev.createdAt) < 5 * 60_000;
            prev = m;
            const gone = m.deleted || m.redacted;
            const n = unreadOf(m);
            const photos = m.files.filter((f) => f.image && f.url);
            const docs = m.files.filter((f) => !(f.image && f.url));
            const canAct = !m.pending && !around;
            const acts: { key: string; label: string; icon: IconName; run: () => void }[] = [];
            if (canAct && !gone && room.canWrite) acts.push({ key: 'reply', label: '답장', icon: 'reply', run: () => startReply(m) });
            if (canAct && !gone && mine && room.canWrite && m.text) acts.push({ key: 'edit', label: '고치기', icon: 'pen', run: () => startEdit(m) });
            if (canAct && !gone && mine && room.canWrite) acts.push({ key: 'del', label: '지우기', icon: 'trash', run: () => setAsk({ kind: 'delete', m }) });
            if (canAct && !m.redacted && room.canRedact) acts.push({ key: 'redact', label: '파기', icon: 'lock', run: () => setAsk({ kind: 'redact', m }) });
            if (canAct && m.redacted && m.purgePending && room.canRedact) acts.push({ key: 'purge', label: '남은 파일 정리', icon: 'trash', run: () => setAsk({ kind: 'purge', m }) });
            const hold = () => {
              if (!acts.length) return;
              press.current = setTimeout(() => setSheet(m), 480);
            };
            const drop = () => {
              if (press.current) clearTimeout(press.current);
              press.current = null;
            };
            return (
              <Fragment key={m.id}>
                {newDay && (
                  <div className="lk-chat-day">
                    <span>{dayLabel(m.createdAt)}</span>
                  </div>
                )}
                {m.id === unreadFrom && (
                  <div className="lk-chat-unread">
                    <span>여기서부터 안 읽은 대화예요</span>
                  </div>
                )}
                <div className={`lk-chat-msg ${mine ? 'me' : 'you'} ${cont ? 'cont' : ''} ${m.pending ? 'pending' : ''}`} data-mid={m.id}>
                  {!mine && (cont ? <span className="lk-chat-face gap" /> : <Face name={m.name} />)}
                  <div className="lk-chat-msg-b">
                    {!mine && !cont && <div className="lk-chat-msg-n">{m.redacted ? '이름 지움' : m.name}</div>}
                    <div className="lk-chat-msg-l">
                      <div
                        className={`lk-chat-bubble ${gone ? 'gone' : ''} ${photos.length && !m.text && !docs.length && !m.replyTo ? 'bare' : ''}`}
                        onTouchStart={hold}
                        onTouchEnd={drop}
                        onTouchMove={drop}
                        onContextMenu={(e) => {
                          if (!acts.length) return;
                          e.preventDefault();
                          drop();
                          setSheet(m);
                        }}
                      >
                        {m.replyTo && !gone && (
                          <button type="button" className="lk-chat-quote" title="누르면 원래 대화 자리로 가요" onClick={() => jump(m.replyTo!.id)}>
                            <b>{m.replyTo.name ?? '지운 말'}</b>
                            <span>{m.replyTo.text}</span>
                          </button>
                        )}
                        {m.deleted && (
                          <span className="lk-chat-gone">
                            <Icon name="trash" size={16} />
                            지운 말이에요
                          </span>
                        )}
                        {m.redacted && (
                          <span className="lk-chat-gone">
                            <Icon name="lock" size={16} />
                            개인정보 보호 요청으로 지운 내용이에요
                          </span>
                        )}
                        {photos.length > 0 && (
                          <div className={`lk-chat-photos n${Math.min(photos.length, 4)}`}>
                            {photos.map((f, i) => (
                              <button key={f.id} type="button" aria-label={`${f.name} 크게 보기`} onClick={() => setView({ list: photos.map((p) => ({ url: p.url!, name: p.name, id: p.id })), i })}>
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img src={f.url!} alt={f.name} loading="lazy" />
                              </button>
                            ))}
                          </div>
                        )}
                        {docs.map((f) => (
                          <FileRow key={f.id} f={f} />
                        ))}
                        {m.text && <p className="lk-chat-text">{rich(m.text)}</p>}
                      </div>
                      <div className="lk-chat-meta">
                        {m.pending ? (
                          <span>{m.pendingNote}</span>
                        ) : (
                          <>
                            {n > 0 && (
                              <span className="lk-chat-left" title={`아직 ${n}명이 읽지 않았어요`}>
                                안 읽음 {n}
                              </span>
                            )}
                            {m.edited && <span>(수정됨)</span>}
                            <time dateTime={m.createdAt}>{timeLabel(m.createdAt)}</time>
                          </>
                        )}
                      </div>
                      {acts.length > 0 && (
                        <div className="lk-chat-acts-w lk-chat-only-pc">
                          <div className="lk-chat-acts">
                            {acts.map((a) => (
                              <button key={a.key} type="button" onClick={a.run} title={a.key === 'redact' ? '개인정보 파기 — 내용 · 이름 · 첨부가 함께 지워져요' : undefined}>
                                <Icon name={a.icon} size={16} />
                                {a.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                    {m.files.length > 0 && room.kind === 'PROJECT' && m.files.some((f) => f.doc !== null) && (
                      <div className="lk-chat-docnote">
                        {m.files.every((f) => f.doc) ? (
                          <>
                            <Icon name="check" size={14} />
                            {room.projectId&&me?.access.proj&&me.access.proj!=='NONE'?<Link href={'/proj/'+room.projectId+'?tab=drive&folder='+encodeURIComponent('채팅방 백업')}>현장 자료실에서 보기 ›</Link>:'현장 자료에도 함께 저장됐어요'}
                          </>
                        ) : (
                          '현장 자료에 저장되지 않은 파일이 있어요 · 원본은 대화에 남아 있어요'
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </Fragment>
            );
          })}
          {hasAfter && (
            <button className="btn sm lk-chat-more" disabled={busyMore} onClick={loadNewer}>
              다음 대화 더보기
            </button>
          )}
        </div>
        {fresh > 0 && (
          <button type="button" className="lk-chat-fresh" onClick={toBottom}>
            새 대화 {fresh}개
            <Icon name="arrowD" size={16} />
          </button>
        )}
      </div>

      {room.readOnly ? (
        <div className="lk-chat-foot-note">
          <Icon name="lock" size={18} />
          <span>{room.readOnly}</span>
          {general && room.archived && room.canSend && (
            <button className="btn sm" onClick={() => setAsk({ kind: 'restore' })}>
              다시 꺼내기
            </button>
          )}
        </div>
      ) : !room.joined ? (
        <div className="lk-chat-foot-note">
          <Icon name="eye" size={18} />
          <span>읽고 계신 중이에요. 참여하면 새 대화 알림을 받고 말을 보낼 수 있어요.</span>
          <button className="btn sm on" onClick={join}>
            참여
          </button>
        </div>
      ) : !room.canWrite ? (
        <div className="lk-chat-foot-note">
          <Icon name="eye" size={18} />
          <span>읽기 권한이라 말을 보낼 수는 없어요.</span>
        </div>
      ) : (
        <div className="lk-chat-compose">
          {(replyTo || editing) && (
            <div className="lk-chat-draft">
              <Icon name={editing ? 'pen' : 'reply'} size={18} />
              <div>
                <b>{editing ? '보낸 말을 고치는 중이에요' : `${replyTo!.name ?? ''}님에게 답장`}</b>
                <span>{editing ? '확인하면 (수정됨) 표시가 붙어요' : replyTo!.text || '사진 · 파일'}</span>
              </div>
              <button type="button" className="lk-chat-ib sm" aria-label={editing ? '고치기 그만두기' : '답장 그만두기'} title="Esc" onClick={cancelDraft}>
                <Icon name="x" size={18} />
              </button>
            </div>
          )}
          {picked.length > 0 && (
            <div className="lk-chat-picked">
              {picked.map((p) => (
                <div key={p.key} className={p.url ? 'img' : ''}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {p.url ? <img src={p.url} alt={p.file.name} /> : <Icon name="file" size={20} />}
                  {!p.url && (
                    <span>
                      <b>{p.file.name}</b>
                      {fileSize(p.file.size)}
                    </span>
                  )}
                  <button
                    type="button"
                    aria-label={`${p.file.name} 빼기`}
                    onClick={() => {
                      if (p.url) URL.revokeObjectURL(p.url);
                      setPicked((cur) => cur.filter((x) => x.key !== p.key));
                    }}
                  >
                    <Icon name="x" size={14} />
                  </button>
                </div>
              ))}
              <em>
                {picked.length} / {MAX_FILES}
              </em>
            </div>
          )}
          {at && (
            <div className="lk-chat-atbox" role="listbox" aria-label="부를 사람">
              {atList.length ? (
                <>
                  <p>이름을 고르면 그 사람에게 알림이 가요</p>
                  {atList.map((p, i) => {
                    const same = people.filter((x) => x.name === p.name).length;
                    return (
                      <button
                        key={p.userId}
                        type="button"
                        role="option"
                        aria-selected={i === at.i}
                        className={i === at.i ? 'on' : ''}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          pickAt(p.name);
                        }}
                      >
                        <Face name={p.name} size={28} />
                        <b>{p.name}</b>
                        {same > 1 && <span>같은 이름 {same}명 모두에게 알림이 가요</span>}
                      </button>
                    );
                  })}
                </>
              ) : (
                <div className="none">
                  <span>이 대화에 그런 이름이 없어요 — 부르려면 먼저 대화에 초대해 주세요</span>
                  <button
                    type="button"
                    className="btn sm"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      setAt(null);
                      setDialog('people');
                    }}
                  >
                    대화에 초대하기
                  </button>
                </div>
              )}
            </div>
          )}
          <div className="lk-chat-input">
            <input
              ref={fileRef}
              type="file"
              multiple
              hidden
              onChange={(e) => {
                if (e.target.files) addFiles(e.target.files);
                e.target.value = '';
              }}
            />
            {!editing && (
              <button type="button" className="lk-chat-ib" aria-label="사진 · 파일 붙이기" title={`사진 · 파일 붙이기 (한 번에 ${MAX_FILES}개까지)`} disabled={picked.length >= MAX_FILES} onClick={() => fileRef.current?.click()}>
                <Icon name="clip" size={20} />
              </button>
            )}
            <textarea
              ref={taRef}
              rows={1}
              value={text}
              maxLength={4000}
              aria-label="보낼 말"
              placeholder={narrow ? '메시지 입력' : '팀원이 알아야 할 것을 적어 주세요'}
              onChange={(e) => {
                setText(e.target.value);
                readAt(e.target.value, e.target.selectionStart);
              }}
              onKeyDown={onKey}
              onClick={(e) => readAt(e.currentTarget.value, e.currentTarget.selectionStart)}
              onBlur={() => setAt(null)}
              onPaste={(e) => {
                const fs = [...e.clipboardData.files];
                if (fs.length && !editing) {
                  e.preventDefault();
                  addFiles(fs);
                }
              }}
            />
            <button type="button" className="lk-chat-send" aria-label={editing ? '고친 말 저장' : '보내기'} title={editing ? '고친 말 저장 (Ctrl+Enter)' : '보내기 (Ctrl+Enter)'} disabled={sending || (!text.trim() && !picked.length)} onClick={() => void submit()}>
              <Icon name={editing ? 'check' : 'send'} size={20} />
            </button>
          </div>
          <p className="lk-chat-hint lk-chat-only-pc">보내기 Enter · 줄바꿈 Shift+Enter · @ 로 사람 부르기</p>
        </div>
      )}

      {sheet && (
        <MsgSheet
          m={sheet}
          mine={sheet.userId === myId}
          room={room}
          onClose={() => setSheet(null)}
          onReply={() => startReply(sheet)}
          onEdit={() => startEdit(sheet)}
          onDelete={() => setAsk({ kind: 'delete', m: sheet })}
          onRedact={() => setAsk({ kind: 'redact', m: sheet })}
          onPurge={() => setAsk({ kind: 'purge', m: sheet })}
        />
      )}
      {dialog === 'people' && (
        <PeopleDialog
          room={room}
          onClose={() => setDialog(null)}
          onLeave={() => {
            setDialog(null);
            setAsk({ kind: 'leave' });
          }}
          onSaved={() => {
            setDialog(null);
            void poll();
            void api<{ room: ChatRoomInfo }>(`chat/rooms/${roomId}`).then((r) => setRoom(r.room));
            chatChanged();
          }}
        />
      )}
      {dialog === 'photos' && (
        <PhotosDialog
          roomId={roomId}
          onClose={() => setDialog(null)}
          onOpen={(list, i) => setView({ list, i })}
          onJump={(id) => {
            setDialog(null);
            jump(id);
          }}
        />
      )}
      {dialog === 'rename' && (
        <RenameDialog
          room={room}
          onClose={() => setDialog(null)}
          onSaved={(r) => {
            setRoom(r);
            setDialog(null);
            chatChanged();
            toast('이름을 바꿨어요.');
          }}
        />
      )}
      {view && <Lightbox list={view.list} start={view.i} onClose={() => setView(null)} />}
      {ask?.kind === 'delete' && (
        <Confirm title="이 말을 지울까요?" ok="지우기" danger busy={askBusy} onOk={runAsk} onClose={() => setAsk(null)}>
          지운 자리에는 &lsquo;지운 말&rsquo; 표시가 남아요.
        </Confirm>
      )}
      {ask?.kind === 'redact' && (
        <Confirm title="개인정보 파기 요청" ok="파기하기" danger busy={askBusy} onOk={runAsk} onClose={() => setAsk(null)}>
          이 말의 내용 · 보낸 사람 이름 · 첨부가 함께 지워져요. 현장 자료에 남긴 파일도 같이 지워지고, 되돌릴 수 없어요.
        </Confirm>
      )}
      {ask?.kind === 'purge' && (
        <Confirm title="남은 파일을 정리할까요?" ok="정리하기" danger busy={askBusy} onOk={runAsk} onClose={() => setAsk(null)}>
          파기한 말에 붙어 있던 파일 가운데 저장소에 아직 남은 것을 다시 지워요.
        </Confirm>
      )}
      {ask?.kind === 'leave' && (
        <Confirm title="이 대화에서 나갈까요?" ok="나가기" busy={askBusy} onOk={runAsk} onClose={() => setAsk(null)}>
          나가도 대화는 계속 읽을 수 있어요. 새 대화 알림은 오지 않아요.
        </Confirm>
      )}
      {ask?.kind === 'archive' && (
        <Confirm title="이 대화방을 보관할까요?" ok="보관하기" busy={askBusy} onOk={runAsk} onClose={() => setAsk(null)}>
          보관하면 읽기만 돼요. [보관] 탭에서 보고, 언제든 다시 꺼낼 수 있어요.
        </Confirm>
      )}
      {ask?.kind === 'restore' && (
        <Confirm title="보관한 대화방을 다시 꺼낼까요?" ok="다시 꺼내기" busy={askBusy} onOk={runAsk} onClose={() => setAsk(null)}>
          다시 말을 보낼 수 있게 돼요.
        </Confirm>
      )}
    </section>
  );
}

function FileRow({ f }: { f: ChatFile }) {
  return (
    <button type="button" className="lk-chat-file" onClick={() => void openFile(f)} title="눌러서 열기">
      <span className="ic">
        <Icon name={f.image ? 'image' : 'file'} size={20} />
      </span>
      <span className="t">
        <b>{f.name}</b>
        <em>{f.url ? fileSize(f.size) : '지워진 파일이에요'}</em>
      </span>
      <Icon name="download" size={18} />
    </button>
  );
}

/** 휴대폰에서 말을 길게 눌렀을 때 (PC 는 오른쪽 누르기) */
function MsgSheet({
  m,
  mine,
  room,
  onClose,
  onReply,
  onEdit,
  onDelete,
  onRedact,
  onPurge,
}: {
  m: ChatMsg;
  mine: boolean;
  room: ChatRoomInfo;
  onClose: () => void;
  onReply: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onRedact: () => void;
  onPurge: () => void;
}) {
  useEsc(onClose);
  const gone = m.deleted || m.redacted;
  const go = (fn: () => void) => () => {
    onClose();
    fn();
  };
  return (
    <div className="lk-chat-sheet" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="menu" aria-label="메시지 메뉴">
        <div className="lk-chat-menu-t">
          {m.name ?? '지운 말'} · {timeLabel(m.createdAt)}
          <span>{m.text || (m.files.length ? '사진 · 파일' : '')}</span>
        </div>
        {!gone && room.canWrite && (
          <button type="button" onClick={go(onReply)}>
            <Icon name="reply" size={20} />
            답장
          </button>
        )}
        {!gone && mine && room.canWrite && !!m.text && (
          <button type="button" onClick={go(onEdit)}>
            <Icon name="pen" size={20} />
            고치기
          </button>
        )}
        {!gone && mine && room.canWrite && (
          <button type="button" onClick={go(onDelete)}>
            <Icon name="trash" size={20} />
            지우기
          </button>
        )}
        {!m.redacted && room.canRedact && (
          <button type="button" onClick={go(onRedact)}>
            <Icon name="lock" size={20} />
            개인정보 파기
          </button>
        )}
        {m.redacted && m.purgePending && room.canRedact && (
          <button type="button" onClick={go(onPurge)}>
            <Icon name="trash" size={20} />
            남은 파일 정리
          </button>
        )}
        <button type="button" className="close" onClick={onClose}>
          닫기
        </button>
      </div>
    </div>
  );
}

/** 방 안에서 찾기: 대화 / 사진 · 파일 */
function RoomSearch({ roomId, onClose, onPick }: { roomId: string; onClose: () => void; onPick: (id: string) => void }) {
  const [tab, setTab] = useState<'talk' | 'files'>('talk');
  const [q, setQ] = useState('');
  const [res, setRes] = useState<Found[] | null>(null);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  const run = async (next = false, t = tab) => {
    const term = q.trim();
    if (!term || busy) return;
    setBusy(true);
    try {
      const before = next && res?.length ? `&before=${res[res.length - 1].id}` : '';
      const r = await api<{ results: Found[]; hasMore: boolean }>(`chat/rooms/${roomId}/search?tab=${t}&q=${encodeURIComponent(term)}${before}`);
      setRes(next && res ? [...res, ...r.results] : r.results);
      setMore(r.hasMore);
    } catch (e) {
      toast(errText(e, '찾지 못했어요.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="lk-chat-find">
      <div className="lk-chat-find-top">
        <div className="seg" role="tablist" aria-label="찾을 곳">
          {(['talk', 'files'] as const).map((k) => (
            <button
              key={k}
              role="tab"
              aria-selected={tab === k}
              className={tab === k ? 'on' : ''}
              onClick={() => {
                setTab(k);
                setRes(null);
                if (q.trim()) void run(false, k);
              }}
            >
              {k === 'talk' ? '대화' : '사진 · 파일'}
            </button>
          ))}
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void run();
          }}
        >
          <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder={tab === 'talk' ? '대화 내용 · 작성자로 찾기' : '사진 설명 · 작성자 · 파일 이름으로 찾기'} aria-label="이 대화 안에서 찾기" onKeyDown={(e) => e.key === 'Escape' && onClose()} />
          <button className="btn" disabled={!q.trim() || busy}>
            찾기
          </button>
          <button type="button" className="lk-chat-ib" aria-label="찾기 닫기" onClick={onClose}>
            <Icon name="x" size={20} />
          </button>
        </form>
      </div>
      {tab === 'files' && <p className="lk-chat-find-note">사진 속 글자는 찾지 않아요.</p>}
      {res && (
        <div className="lk-chat-find-list">
          {!res.length && <p className="lk-chat-find-none">{tab === 'talk' ? '찾은 대화가 없어요.' : '찾은 사진 · 파일이 없어요.'}</p>}
          {res.map((r) => (
            <button key={r.id} type="button" onClick={() => onPick(r.id)}>
              <span className="who">
                <b>{r.name}</b>
                {dayLabel(r.createdAt)} {timeLabel(r.createdAt)}
              </span>
              {r.text && <span className="t">{r.text}</span>}
              {r.files.length > 0 && (
                <span className="f">
                  <Icon name={r.files.every((f) => f.image) ? 'image' : 'file'} size={16} />
                  {r.files.map((f) => f.name).join(', ')}
                </span>
              )}
            </button>
          ))}
          {more && (
            <button type="button" className="more" disabled={busy} onClick={() => void run(true)}>
              이전 결과 더보기
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** 대화 참여자: 부르기 · 빼기 · 나가기 */
function PeopleDialog({ room, onClose, onLeave, onSaved }: { room: ChatRoomInfo; onClose: () => void; onLeave: () => void; onSaved: () => void }) {
  useEsc(onClose);
  const [list, setList] = useState<Candidate[] | null>(null);
  const [on, setOn] = useState<Set<string>>(new Set());
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api<{ candidates: Candidate[] }>(`chat/rooms/${room.id}/candidates`)
      .then((r) => {
        setList(r.candidates);
        setOn(new Set(r.candidates.filter((c) => c.joined).map((c) => c.id)));
      })
      .catch((e) => {
        toast(errText(e, '참여자를 불러오지 못했어요.'));
        onClose();
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.id]);
  const can = room.canSend && !room.readOnly;
  const add = (list ?? []).filter((c) => !c.joined && on.has(c.id)).map((c) => c.id);
  const remove = (list ?? []).filter((c) => c.joined && !on.has(c.id)).map((c) => c.id);
  const shown = (list ?? []).filter((c) => !q.trim() || c.name.includes(q.trim()) || (c.tag ?? '').includes(q.trim()));
  const save = async () => {
    setBusy(true);
    try {
      await api(`chat/rooms/${room.id}/participants`, { body: { add, remove } });
      toast('참여자를 바꿨어요.');
      onSaved();
    } catch (e) {
      toast(errText(e, '저장하지 못했어요.'));
      setBusy(false);
    }
  };
  return (
    <div className="modal show" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="box col lk-chat-dialog" role="dialog" aria-modal="true" aria-label="대화 참여자">
        <h2>대화 참여자</h2>
        <input data-guard-skip value={q} onChange={(e) => setQ(e.target.value)} placeholder="이름으로 찾기" aria-label="이름으로 찾기" />
        <div className="lk-chat-people">
          {!list && <p className="lk-chat-find-none">불러오는 중이에요…</p>}
          {list && !shown.length && <p className="lk-chat-find-none">그런 이름이 없어요.</p>}
          {shown.map((c) => {
            const locked = !can || c.me || !c.canView;
            return (
              <label key={c.id} className={`${on.has(c.id) ? 'on' : ''} ${!c.canView ? 'off' : ''}`}>
                <Face name={c.name} />
                <span className="n">
                  <b>
                    {c.name}
                    {c.me && <em>나</em>}
                  </b>
                  <span>{!c.canView ? '이 현장을 볼 수 없어 부를 수 없어요' : (c.tag ?? '직원')}</span>
                </span>
                <input
                  type="checkbox"
                  checked={on.has(c.id)}
                  disabled={locked}
                  aria-label={`${c.name} 참여`}
                  onChange={(e) => {
                    const next = new Set(on);
                    if (e.target.checked) next.add(c.id);
                    else next.delete(c.id);
                    setOn(next);
                  }}
                />
              </label>
            );
          })}
        </div>
        <p className="lk-chat-tip">나중에 부른 사람도 맨 처음 대화부터 전부 볼 수 있어요. 부른다고 현장을 볼 권한이 생기지는 않아요.</p>
        <div className="row">
          {room.joined && (
            <button className="btn ghost" data-guard-skip onClick={onLeave}>
              나가기
            </button>
          )}
          <span className="lk-chat-diff">{add.length + remove.length > 0 && `+${add.length}명 −${remove.length}명`}</span>
          <button className="btn ghost" onClick={onClose}>
            취소
          </button>
          {can && (
            <button className="btn acc" disabled={busy || (!add.length && !remove.length)} onClick={save}>
              저장
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function RenameDialog({ room, onClose, onSaved }: { room: ChatRoomInfo; onClose: () => void; onSaved: (r: ChatRoomInfo) => void }) {
  useEsc(onClose);
  const [name, setName] = useState(room.name);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      const r = await api<{ room: ChatRoomInfo }>(`chat/rooms/${room.id}`, { method: 'PATCH', body: { name: name.trim() } });
      onSaved(r.room);
    } catch (e) {
      toast(errText(e, '이름을 바꾸지 못했어요.'));
      setBusy(false);
    }
  };
  return (
    <div className="modal show" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="box col lk-chat-dialog narrow" role="dialog" aria-modal="true" aria-label="대화방 이름 바꾸기">
        <h2>이름 바꾸기</h2>
        <label htmlFor="lk-chat-rename">대화방 이름</label>
        <input id="lk-chat-rename" autoFocus value={name} maxLength={40} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && void save()} />
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button className="btn ghost" onClick={onClose}>
            취소
          </button>
          <button className="btn acc" disabled={busy || !name.trim() || name.trim() === room.name} onClick={save}>
            바꾸기
          </button>
        </div>
      </div>
    </div>
  );
}

/** 이 대화에 올라온 사진을 한데 모아 본다 */
function PhotosDialog({
  roomId,
  onClose,
  onOpen,
  onJump,
}: {
  roomId: string;
  onClose: () => void;
  onOpen: (list: { url: string; name: string; id: string }[], i: number) => void;
  onJump: (messageId: string) => void;
}) {
  useEsc(onClose);
  const [photos, setPhotos] = useState<Photo[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = async (before?: string | null) => {
    setBusy(true);
    try {
      const r = await api<{ photos: Photo[]; hasMore: boolean; nextBefore: string | null }>(`chat/rooms/${roomId}/photos${before ? `?before=${before}` : ''}`);
      setPhotos((cur) => (before && cur ? [...cur, ...r.photos] : r.photos));
      setNext(r.hasMore ? r.nextBefore : null);
    } catch (e) {
      toast(errText(e, '사진을 불러오지 못했어요.'));
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId]);
  const ok = (photos ?? []).filter((p) => p.url);
  return (
    <div className="modal show" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="box wide col lk-chat-dialog" role="dialog" aria-modal="true" aria-label="사진 모아보기">
        <div className="row">
          <h2>사진 모아보기</h2>
          <span className="lk-chat-diff">{photos ? `${ok.length}장` : ''}</span>
          <button className="lk-chat-ib" aria-label="닫기" onClick={onClose}>
            <Icon name="x" size={20} />
          </button>
        </div>
        {!photos && <p className="lk-chat-find-none">불러오는 중이에요…</p>}
        {photos && !ok.length && <p className="lk-chat-find-none">이 대화에 올린 사진이 없어요.</p>}
        {ok.length > 0 && (
          <div className="lk-chat-gallery">
            {ok.map((p, i) => (
              <figure key={p.id}>
                <button
                  type="button"
                  aria-label={`${p.name} 크게 보기`}
                  onClick={() =>
                    onOpen(
                      ok.map((x) => ({ url: x.url!, name: x.name, id: x.id })),
                      i,
                    )
                  }
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.url!} alt={p.name} loading="lazy" />
                </button>
                <figcaption>
                  <span>
                    {p.by} · {dayLabel(p.createdAt)}
                  </span>
                  <button type="button" onClick={() => onJump(p.messageId)}>
                    대화에서 보기
                  </button>
                </figcaption>
              </figure>
            ))}
          </div>
        )}
        {next && (
          <button className="btn sm lk-chat-more" disabled={busy} onClick={() => void load(next)}>
            이전 사진 더보기
          </button>
        )}
      </div>
    </div>
  );
}

/** 사진 크게 보기 */
function Lightbox({ list, start, onClose }: { list: { url: string; name: string; id: string }[]; start: number; onClose: () => void }) {
  const [i, setI] = useState(start);
  const cur = list[i];
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopImmediatePropagation();
        onClose();
      } else if (e.key === 'ArrowLeft') setI((v) => Math.max(0, v - 1));
      else if (e.key === 'ArrowRight') setI((v) => Math.min(list.length - 1, v + 1));
    };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  }, [list.length, onClose]);
  if (!cur) return null;
  return (
    <div className="lk-chat-light" role="dialog" aria-modal="true" aria-label="사진 크게 보기" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="bar">
        <b>{cur.name}</b>
        {list.length > 1 && (
          <span>
            {i + 1} / {list.length}
          </span>
        )}
        <button type="button" aria-label="내려받기" title="내려받기" onClick={() => void openFile(cur)}>
          <Icon name="download" size={20} />
        </button>
        <button type="button" aria-label="닫기" title="닫기" onClick={onClose}>
          <Icon name="x" size={20} />
        </button>
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={cur.url} alt={cur.name} />
      {i > 0 && (
        <button type="button" className="nav l" aria-label="앞 사진" onClick={() => setI(i - 1)}>
          <Icon name="chevL" size={24} />
        </button>
      )}
      {i < list.length - 1 && (
        <button type="button" className="nav r" aria-label="다음 사진" onClick={() => setI(i + 1)}>
          <Icon name="chevR" size={24} />
        </button>
      )}
    </div>
  );
}
