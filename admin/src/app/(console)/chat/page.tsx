'use client';

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { PROJECT_STATES, projectState, type ProjectStatusKey } from '@the-besir/shared';
import { Icon, toast } from '@the-besir/ui';
import { api, ApiError, useMe } from '@the-besir/web/client';
import { ChatRoom } from '@/components/chat-room';
import { LoadState } from '@/components/load-state';
import { CHAT_CHANGED, dayLabel, Face, kindLabel, listStamp, RoomTile, timeLabel, useEsc, type ChatListRoom, type ChatRoomInfo } from '@/components/chat-parts';

type Scope = 'mine' | 'available' | 'archived';
interface RoomsRes {
  rooms: ChatListRoom[];
  hasMore: boolean;
  counts: Record<Scope, number>;
  unread: number;
  mentions: number;
}
interface Hit {
  id: string;
  roomId: string;
  roomName: string;
  roomKind: 'PROJECT' | 'GENERAL';
  name: string;
  text: string;
  createdAt: string;
}

const SCOPES: { key: Scope; label: string; empty: string }[] = [
  { key: 'mine', label: '내 대화', empty: '참여 중인 대화가 없어요. 위 [새 채팅]에서 현장 채팅방을 열거나 일반 대화방을 만들어 보세요.' },
  { key: 'available', label: '참여 가능', empty: '참여할 수 있는 대화가 없어요.' },
  { key: 'archived', label: '보관', empty: '보관된 대화가 없어요.' },
];
const errText = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);

/** 묶음 제목과 순서 */
function groupsOf(scope: Scope, rooms: ChatListRoom[]) {
  const g: { title: string; rooms: ChatListRoom[] }[] =
    scope === 'archived'
      ? [
          { title: '보관된 채팅방', rooms: rooms.filter((r) => r.archived && !r.trashed && !r.gone) },
          { title: '휴지통에 있는 현장', rooms: rooms.filter((r) => r.trashed) },
          { title: '지워진 현장의 보관 대화', rooms: rooms.filter((r) => r.gone) },
        ]
      : [
          { title: '고정한 대화', rooms: rooms.filter((r) => r.pinned) },
          { title: '현장 채팅방', rooms: rooms.filter((r) => !r.pinned && r.kind === 'PROJECT') },
          { title: '일반', rooms: rooms.filter((r) => !r.pinned && r.kind === 'GENERAL') },
        ];
  return g.filter((x) => x.rooms.length);
}

export default function ChatPage() {
  return (
    <Suspense fallback={null}>
      <ChatScreen />
    </Suspense>
  );
}

function ChatScreen() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const { me } = useMe();
  const roomId = params.get('room');
  const focusId = params.get('m');
  const canMake = !!me && (me.access.chat ?? 'NONE') === 'WRITE';

  const [scope, setScope] = useState<Scope>('mine');
  const [data, setData] = useState<RoomsRes | null>(null);
  const [limit, setLimit] = useState(100);
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<{ q: string; list: Hit[] } | null>(null);
  const [finding, setFinding] = useState(false);
  const [newMenu, setNewMenu] = useState(false);
  const [dialog, setDialog] = useState<null | 'project' | 'room'>(null);
  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  const limitRef = useRef(limit);
  limitRef.current = limit;

  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    const s = scopeRef.current;
    try {
      const r = await api<RoomsRes>(`chat/rooms?scope=${s}&limit=${limitRef.current}&offset=0`);
      if (s === scopeRef.current) (setData(r), setFailed(false));
    } catch {
      // 이미 받은 목록이 있으면 그대로 두고, 처음부터 못 받았을 때만 알린다
      if (s === scopeRef.current) setFailed(true);
    }
  }, []);

  useEffect(() => {
    setData(null);
    setFailed(false);
    void load();
  }, [scope, limit, load]);

  useEffect(() => {
    const t = setInterval(() => document.visibilityState === 'visible' && void load(), 8000);
    const on = () => void load();
    window.addEventListener(CHAT_CHANGED, on);
    return () => {
      clearInterval(t);
      window.removeEventListener(CHAT_CHANGED, on);
    };
  }, [load]);

  const open = (id: string, m?: string) => router.push(`${pathname}?room=${id}${m ? `&m=${m}` : ''}`);
  const close = () => router.push(pathname);

  const find = async () => {
    const term = q.trim();
    if (!term || finding) return;
    setFinding(true);
    try {
      const r = await api<{ results: Hit[] }>(`chat/search?q=${encodeURIComponent(term)}`);
      setHits({ q: term, list: r.results });
    } catch (e) {
      toast(errText(e, '찾지 못했어요.'));
    } finally {
      setFinding(false);
    }
  };

  const groups = useMemo(() => (data ? groupsOf(scope, data.rooms) : []), [data, scope]);

  return (
    <div className={`lk-chat ${roomId ? 'has-room' : ''}`}>
      <div className="lk-chat-top">
        <p>현장마다 하나씩, 그 밖의 이야기는 따로 방을 만들어 나눠요.</p>
        {canMake && (
          <div className="lk-chat-new">
            <button className="btn acc" aria-haspopup="menu" aria-expanded={newMenu} onClick={() => setNewMenu((v) => !v)}>
              <Icon name="plus" size={18} />새 채팅
            </button>
            {newMenu && (
              <>
                <div className="lk-chat-veil clear" onClick={() => setNewMenu(false)} />
                <div className="lk-chat-newmenu" role="menu">
                  <button
                    role="menuitem"
                    onClick={() => {
                      setNewMenu(false);
                      setDialog('project');
                    }}
                  >
                    <Icon name="proj" size={20} />
                    <span>
                      <b>현장 채팅방 열기</b>
                      아직 대화가 없는 현장 고르기
                    </span>
                  </button>
                  <button
                    role="menuitem"
                    onClick={() => {
                      setNewMenu(false);
                      setDialog('room');
                    }}
                  >
                    <Icon name="chat" size={20} />
                    <span>
                      <b>일반 대화방 만들기</b>
                      현장과 상관없는 이야기
                    </span>
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </div>

      <div className="lk-chat-body">
        <aside className="lk-chat-side" aria-label="대화 목록">
          <form
            className="lk-chat-search"
            role="search"
            onSubmit={(e) => {
              e.preventDefault();
              void find();
            }}
          >
            <Icon name="search" size={18} />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="모든 대화방에서 내용 · 작성자 찾기" aria-label="모든 대화방에서 찾기" />
            <button className="btn sm" disabled={!q.trim() || finding}>
              찾기
            </button>
          </form>

          {hits ? (
            <div className="lk-chat-list">
              <div className="lk-chat-hits-t">
                <span>
                  &lsquo;{hits.q}&rsquo; 찾은 대화 {hits.list.length}개
                </span>
                <button
                  className="btn xs"
                  onClick={() => {
                    setHits(null);
                    setQ('');
                  }}
                >
                  목록으로
                </button>
              </div>
              {!hits.list.length && <p className="lk-chat-none">찾은 대화가 없어요. 다른 말로 찾아 보세요.</p>}
              {hits.list.map((h) => (
                <button key={h.id} type="button" className={`lk-chat-hit ${focusId === h.id ? 'on' : ''}`} onClick={() => open(h.roomId, h.id)}>
                  <span className="r">
                    <b>{h.roomName}</b>
                    <em>{kindLabel(h.roomKind)}</em>
                  </span>
                  <span className="t">{h.text}</span>
                  <span className="w">
                    {h.name} · {dayLabel(h.createdAt)} {timeLabel(h.createdAt)}
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <>
              <div className="seg lk-chat-scope" role="tablist" aria-label="대화 묶음">
                {SCOPES.map((s) => (
                  <button key={s.key} role="tab" aria-selected={scope === s.key} className={scope === s.key ? 'on' : ''} onClick={() => setScope(s.key)}>
                    {s.label}
                    {!!data?.counts[s.key] && <i>{data.counts[s.key]}</i>}
                  </button>
                ))}
              </div>
              <div className="lk-chat-list">
                {!data && <LoadState failed={failed} onRetry={() => (setFailed(false), void load())} />}
                {data && !data.rooms.length && <p className="lk-chat-none">{SCOPES.find((s) => s.key === scope)!.empty}</p>}
                {groups.map((g) => (
                  <section key={g.title}>
                    <h2>{g.title}</h2>
                    {g.rooms.map((r) => (
                      <RoomRow key={r.id} r={r} on={r.id === roomId} onClick={() => open(r.id)} />
                    ))}
                  </section>
                ))}
                {data?.hasMore && (
                  <button className="btn sm lk-chat-more" onClick={() => setLimit((n) => n + 100)}>
                    대화 더보기
                  </button>
                )}
              </div>
            </>
          )}
        </aside>

        <div className="lk-chat-pane">
          {roomId ? (
            <ChatRoom key={roomId} roomId={roomId} focusId={focusId} onBack={close} />
          ) : (
            <div className="lk-chat-pick">
              <span>
                <Icon name="chat" size={28} />
              </span>
              <b>왼쪽에서 대화를 골라 주세요</b>
              {data && data.unread > 0 ? `안 읽은 대화가 ${data.unread}개 있어요.` : '새 대화가 오면 여기서 바로 이어 갈 수 있어요.'}
            </div>
          )}
        </div>
      </div>

      {dialog === 'project' && (
        <StartProjectDialog
          onClose={() => setDialog(null)}
          onOpen={(id) => {
            setDialog(null);
            setScope('mine');
            void load();
            open(id);
          }}
        />
      )}
      {dialog === 'room' && (
        <NewRoomDialog
          myId={me?.user.id ?? null}
          onClose={() => setDialog(null)}
          onMade={(id) => {
            setDialog(null);
            setScope('mine');
            void load();
            open(id);
          }}
        />
      )}
    </div>
  );
}

function RoomRow({ r, on, onClick }: { r: ChatListRoom; on: boolean; onClick: () => void }) {
  return (
    <button type="button" className={`lk-chat-row ${on ? 'on' : ''} ${r.unread ? 'new' : ''}`} aria-current={on ? 'true' : undefined} onClick={onClick}>
      <RoomTile room={r} />
      <span className="b">
        <span className="l1">
          <b>{r.name}</b>
          {r.pinned && (
            <i title="고정됨" aria-label="고정됨">
              <Icon name="pushpin" size={14} />
            </i>
          )}
          {r.muted && (
            <i title="알림 꺼짐" aria-label="알림 꺼짐">
              <Icon name="bellOff" size={14} />
            </i>
          )}
          <time>{listStamp(r.lastMessageAt)}</time>
        </span>
        <span className="l2">
          <span className="t">{r.last ? `${r.last.by ? `${r.last.by}: ` : ''}${r.last.text}` : '아직 오간 말이 없어요'}</span>
          {r.mentionCount > 0 && (
            <span className="at" title={`나를 부른 말 ${r.mentionCount}개`}>
              @{r.mentionCount}
            </span>
          )}
          {r.unread > 0 ? (
            <span className={`n ${r.muted ? 'quiet' : ''}`} title={`안 읽은 대화 ${r.unread}개`}>
              {r.unread > 99 ? '99+' : r.unread}
            </span>
          ) : (
            <span className="c">대화 {r.count}개</span>
          )}
        </span>
      </span>
    </button>
  );
}

/** 아직 대화가 없는 현장을 골라 채팅방을 연다 */
function StartProjectDialog({ onClose, onOpen }: { onClose: () => void; onOpen: (roomId: string) => void }) {
  useEsc(onClose);
  const [list, setList] = useState<{ projectId: string; name: string; status: string; colorKey: string | null }[] | null>(null);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    api<{ projects: { projectId: string; name: string; status: string; colorKey: string | null }[] }>('chat/projects/startable')
      .then((r) => setList(r.projects))
      .catch((e) => {
        toast(errText(e, '현장을 불러오지 못했어요.'));
        onClose();
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const shown = (list ?? []).filter((p) => !q.trim() || p.name.toLowerCase().includes(q.trim().toLowerCase()));
  const start = async (projectId: string) => {
    if (busy) return;
    setBusy(projectId);
    try {
      const r = await api<{ room: ChatRoomInfo }>(`chat/rooms/by-project/${projectId}?join=1`, { method: 'POST' });
      onOpen(r.room.id);
    } catch (e) {
      toast(errText(e, '채팅방을 열지 못했어요.'));
      setBusy(null);
    }
  };
  return (
    <div className="modal show" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="box col lk-chat-dialog" role="dialog" aria-modal="true" aria-label="현장 채팅방 열기">
        <h2>현장 채팅방 열기</h2>
        <p className="lk-chat-tip">아직 대화가 없는 현장이에요. 고르면 그 현장의 채팅방이 바로 열려요.</p>
        <input data-guard-skip autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="현장 이름으로 찾기" aria-label="현장 이름으로 찾기" />
        <div className="lk-chat-people">
          {!list && <p className="lk-chat-find-none">불러오는 중이에요…</p>}
          {list && !list.length && <p className="lk-chat-find-none">대화를 시작할 현장이 없어요. 모든 현장의 채팅방이 이미 목록에 있거나, 볼 수 있는 현장이 없어요.</p>}
          {list && list.length > 0 && !shown.length && <p className="lk-chat-find-none">그런 이름의 현장이 없어요.</p>}
          {shown.map((p) => (
            <button key={p.projectId} type="button" className="lk-chat-proj" disabled={!!busy} onClick={() => void start(p.projectId)}>
              <RoomTile room={{ kind: 'PROJECT', projectId: p.projectId, colorKey: p.colorKey, name: p.name }} size={32} />
              <b>{p.name}</b>
              <span className="tag">{PROJECT_STATES[projectState(p.status as ProjectStatusKey)].label}</span>
              <Icon name="chevR" size={18} />
            </button>
          ))}
        </div>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button className="btn ghost" onClick={onClose}>
            닫기
          </button>
        </div>
      </div>
    </div>
  );
}

/** 현장과 상관없는 일반 대화방 만들기 */
function NewRoomDialog({ myId, onClose, onMade }: { myId: string | null; onClose: () => void; onMade: (roomId: string) => void }) {
  useEsc(onClose);
  const [name, setName] = useState('');
  const [q, setQ] = useState('');
  const [staff, setStaff] = useState<{ id: string; name: string; tag: string | null }[] | null>(null);
  const [on, setOn] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api<{ members: { id: string; name: string; tag: string | null }[] }>('chat/members')
      .then((r) => setStaff(r.members))
      .catch(() => setStaff([]));
  }, []);
  const others = (staff ?? []).filter((s) => s.id !== myId);
  const shown = others.filter((s) => !q.trim() || s.name.includes(q.trim()) || (s.tag ?? '').includes(q.trim()));
  const make = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      const r = await api<{ room: ChatRoomInfo }>('chat/rooms', { body: { name: name.trim(), userIds: [...on] } });
      toast('대화방을 만들었어요.');
      onMade(r.room.id);
    } catch (e) {
      toast(errText(e, '대화방을 만들지 못했어요.'));
      setBusy(false);
    }
  };
  return (
    <div className="modal show" onMouseDown={(e) => e.target === e.currentTarget && onClose()} onKeyDown={(e) => e.key === 'Enter' && (e.ctrlKey || e.metaKey) && void make()}>
      <div className="box col lk-chat-dialog" role="dialog" aria-modal="true" aria-label="새 대화방">
        <h2>새 대화방</h2>
        <p className="note">회사 사람은 누구나 읽을 수 있는 대화방이에요. 비공개 대화방이 아니에요.</p>
        <label htmlFor="lk-chat-newname">대화방 이름</label>
        <input id="lk-chat-newname" autoFocus value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="예: 사무실 공지, 견적팀" />
        <label htmlFor="lk-chat-newq">
          부를 사람 <em className="lk-chat-count">{on.size}명 부름</em>
        </label>
        <input id="lk-chat-newq" data-guard-skip value={q} onChange={(e) => setQ(e.target.value)} placeholder="이름으로 찾기" />
        <div className="lk-chat-people">
          {!staff && <p className="lk-chat-find-none">불러오는 중이에요…</p>}
          {staff && !others.length && <p className="lk-chat-find-none">부를 수 있는 직원이 아직 없어요.</p>}
          {others.length > 0 && !shown.length && <p className="lk-chat-find-none">그런 이름이 없어요.</p>}
          {shown.map((s) => (
            <label key={s.id} className={on.has(s.id) ? 'on' : ''}>
              <Face name={s.name} />
              <span className="n">
                <b>{s.name}</b>
                <span>{s.tag ?? '직원'}</span>
              </span>
              <input
                type="checkbox"
                checked={on.has(s.id)}
                aria-label={`${s.name} 부르기`}
                onChange={(e) => {
                  const next = new Set(on);
                  if (e.target.checked) next.add(s.id);
                  else next.delete(s.id);
                  setOn(next);
                }}
              />
            </label>
          ))}
        </div>
        <p className="lk-chat-tip">고른 사람은 알림을 받는 사람이에요. 지금 안 골라도 나중에 부를 수 있어요.</p>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button className="btn ghost" onClick={onClose}>
            취소
          </button>
          <button className="btn acc" disabled={busy || !name.trim()} title="Ctrl+Enter" onClick={make}>
            만들기
          </button>
        </div>
      </div>
    </div>
  );
}
