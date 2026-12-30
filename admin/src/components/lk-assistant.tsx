'use client';

import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Icon, toast } from '@the-besir/ui';
import { api, ApiError, useMe } from '@the-besir/web/client';
import { uploadAssistantImage } from './interior';
import { SpeakButton } from './tts';

/** 서버 server/src/work/assistant 응답 모양 */
interface Msg {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  files: { id: string; url: string | null }[];
  action: {
    type: string;
    summary: string;
    /** 견적 바뀜 (판매가 기준) */
    detail?: { title: string; lines: string[]; before?: number; after?: number; note?: string };
  } | null;
  actionState: 'PENDING' | 'DONE' | 'CANCELLED' | 'FAILED' | null;
  actionResult: { href?: string; kind?: string; error?: string; no?: string; version?: number; after?: number } | null;
  createdAt: string;
}
interface ChatRow {
  id: string;
  title: string;
  updatedAt: string;
}
interface Attach {
  id: string;
  name: string;
  preview: string;
}

const CHIPS = ['이번 주 일정 알려줘', '미확정 마감재 있는 현장은?', '안 끝난 체크리스트 알려줘', '고객 페이지 어떻게 쓰는 거야?'];
const MAX_FILES = 3;

/** **굵게** 와 줄바꿈만 그린다 */
function Rich({ text }: { text: string }) {
  return (
    <>
      {text.split('\n').map((line, i) => (
        <Fragment key={i}>
          {i > 0 && <br />}
          {line.split(/(\*\*[^*]+\*\*)/g).map((part, j) =>
            /^\*\*[^*]+\*\*$/.test(part) ? <b key={j}>{part.slice(2, -2)}</b> : <Fragment key={j}>{part}</Fragment>,
          )}
        </Fragment>
      ))}
    </>
  );
}

const when = (v: string) =>
  new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(v));

/** 콘솔 어디서나 오른쪽 아래 'AI 비서' 버튼. 고객 계정에는 보이지 않는다 */
export function AssistantButton() {
  const { me } = useMe();
  const [open, setOpen] = useState(false);
  const fab = useRef<HTMLButtonElement>(null);
  if (!me || me.user.kind === 'CUSTOMER') return null;
  return (
    <>
      {!open && (
        <button ref={fab} type="button" className="lk-ai-fab" onClick={() => setOpen(true)} aria-haspopup="dialog">
          <Icon name="ai" size={20} />
          <span>AI 비서</span>
        </button>
      )}
      {open && (
        <AssistantPanel
          onClose={() => {
            setOpen(false);
            requestAnimationFrame(() => fab.current?.focus());
          }}
        />
      )}
    </>
  );
}

function AssistantPanel({ onClose }: { onClose: () => void }) {
  const [view, setView] = useState<'chat' | 'list'>('chat');
  const [chatId, setChatId] = useState<string | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [chats, setChats] = useState<ChatRow[] | null>(null);
  const [text, setText] = useState('');
  const [files, setFiles] = useState<Attach[]>([]);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [acting, setActing] = useState<string | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    input.current?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);

  // 새 메시지가 오면 맨 아래로
  useEffect(() => {
    const el = list.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [msgs, busy]);

  // 미리 보기 주소 정리
  useEffect(() => () => files.forEach((f) => URL.revokeObjectURL(f.preview)), []); // eslint-disable-line react-hooks/exhaustive-deps

  const fresh = () => {
    setView('chat');
    setChatId(null);
    setMsgs([]);
    setNotice(null);
    requestAnimationFrame(() => input.current?.focus());
  };

  const loadChats = useCallback(() => {
    setChats(null);
    api<ChatRow[]>('assistant/chats')
      .then(setChats)
      .catch((e: Error) => {
        setChats([]);
        toast(e.message);
      });
  }, []);

  const openChat = async (id: string) => {
    try {
      const r = await api<{ id: string; messages: Msg[] }>(`assistant/chats/${id}`);
      setChatId(r.id);
      setMsgs(r.messages);
      setNotice(null);
      setView('chat');
    } catch (e) {
      toast((e as Error).message);
    }
  };

  const removeChat = async (id: string) => {
    if (!confirm('이 대화를 지울까요? 지운 대화는 되돌릴 수 없어요.')) return;
    try {
      await api(`assistant/chats/${id}`, { method: 'DELETE' });
      setChats((cs) => cs?.filter((c) => c.id !== id) ?? null);
      if (chatId === id) fresh();
      toast('대화를 지웠어요.');
    } catch (e) {
      toast((e as Error).message);
    }
  };

  const attach = async (list: FileList | null) => {
    if (!list?.length) return;
    const room = MAX_FILES - files.length;
    if (room <= 0) return toast(`그림은 ${MAX_FILES}장까지 붙일 수 있어요.`);
    const picked = [...list].filter((f) => f.type.startsWith('image/') || /\.(heic|heif)$/i.test(f.name));
    if (picked.length > room) toast(`그림은 ${MAX_FILES}장까지 붙일 수 있어요.`);
    setUploading(true);
    try {
      for (const f of picked.slice(0, room)) {
        const id = await uploadAssistantImage(f);
        setFiles((fs) => [...fs, { id, name: f.name, preview: URL.createObjectURL(f) }]);
      }
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setUploading(false);
      if (picker.current) picker.current.value = '';
    }
  };

  const unattach = (id: string) =>
    setFiles((fs) => {
      const f = fs.find((x) => x.id === id);
      if (f) URL.revokeObjectURL(f.preview);
      return fs.filter((x) => x.id !== id);
    });

  const send = async (raw?: string) => {
    const q = (raw ?? text).trim();
    if (!q || busy || uploading) return;
    const sent = files;
    const temp: Msg = {
      id: `tmp-${Date.now()}`,
      role: 'user',
      text: q,
      files: sent.map((f) => ({ id: f.id, url: f.preview })),
      action: null,
      actionState: null,
      actionResult: null,
      createdAt: new Date().toISOString(),
    };
    setMsgs((m) => [...m, temp]);
    setText('');
    setFiles([]);
    setNotice(null);
    setBusy(true);
    try {
      const r = await api<{ chat: { id: string }; user: Msg; assistant: Msg }>('assistant/ask', {
        // 지금 보는 화면 주소: 견적을 고칠 때 대상 견적을 찾는 데 쓴다
        body: { chatId: chatId ?? undefined, text: q, fileIds: sent.map((f) => f.id), path: (window.location.pathname + window.location.search).slice(0, 300) },
      });
      setChatId(r.chat.id);
      setMsgs((m) => [...m.filter((x) => x.id !== temp.id), { ...r.user, files: temp.files }, r.assistant]);
      sent.forEach((f) => setTimeout(() => URL.revokeObjectURL(f.preview), 60_000));
    } catch (e) {
      // 보낸 글과 그림을 입력칸으로 되돌린다
      setMsgs((m) => m.filter((x) => x.id !== temp.id));
      setText(q);
      setFiles(sent);
      const status = e instanceof ApiError ? e.status : 0;
      setNotice(
        status === 503 || status === 422 || status === 400 || status === 403 || status === 404
          ? (e as Error).message
          : '답을 받지 못했어요. 잠시 뒤 다시 보내 주세요.',
      );
    } finally {
      setBusy(false);
      requestAnimationFrame(() => input.current?.focus());
    }
  };

  const decide = async (m: Msg, ok: boolean) => {
    setActing(m.id);
    try {
      const r = await api<Msg>(`assistant/messages/${m.id}/${ok ? 'confirm' : 'cancel'}`, { method: 'POST' });
      setMsgs((ms) => ms.map((x) => (x.id === m.id ? r : x)));
      if (ok && r.actionState === 'DONE') toast(r.actionResult?.kind === 'approval' ? '연차 요청을 올렸어요. 사무실 > 직원 승인에서 처리돼요.' : '반영했어요.');
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setActing(null);
    }
  };

  return (
    <section className="lk-ai" role="dialog" aria-modal="false" aria-label="AI 비서">
      <header className="lk-ai-head">
        <b>
          <Icon name="ai" size={20} />
          AI 비서
        </b>
        <span className="grow" />
        <button
          type="button"
          className={`btn sm ghost ${view === 'list' ? 'on' : ''}`}
          aria-pressed={view === 'list'}
          onClick={() => {
            if (view === 'list') return setView('chat');
            setView('list');
            loadChats();
          }}
        >
          <Icon name="list" size={16} />
          목록
        </button>
        <button type="button" className="btn sm ghost" onClick={fresh}>
          <Icon name="plus" size={16} />
          새 대화
        </button>
        <button type="button" className="btn sm ghost lk-ai-x" onClick={onClose} aria-label="닫기" title="닫기">
          <Icon name="x" size={18} />
        </button>
      </header>

      {view === 'list' ? (
        <div className="lk-ai-chats">
          {chats === null ? (
            <p className="lk-ai-muted" role="status">
              대화 목록을 불러오고 있어요
            </p>
          ) : chats.length === 0 ? (
            <p className="lk-ai-muted">아직 나눈 대화가 없어요.</p>
          ) : (
            <ul>
              {chats.map((c) => (
                <li key={c.id} className={c.id === chatId ? 'on' : ''}>
                  <button type="button" className="open" onClick={() => void openChat(c.id)}>
                    <b>{c.title}</b>
                    <small>{when(c.updatedAt)}</small>
                  </button>
                  <button type="button" className="del" onClick={() => void removeChat(c.id)} aria-label={`${c.title} 대화 지우기`} title="지우기">
                    <Icon name="trash" size={16} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <>
          <div className="lk-ai-body" ref={list} aria-live="polite">
            {msgs.length === 0 && !busy ? (
              <div className="lk-ai-empty">
                <span className="ico">
                  <Icon name="ai" size={24} />
                </span>
                <h3>무엇을 도와드릴까요?</h3>
                <p>회사 데이터를 물어보거나, 등록·수정을 시켜 보세요. 사용법도 물어볼 수 있어요. 등록·수정은 확인을 받은 뒤에만 반영돼요.</p>
                <div className="lk-ai-chips">
                  {CHIPS.map((c) => (
                    <button key={c} type="button" onClick={() => void send(c)}>
                      {c}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              msgs.map((m) => (
                <div key={m.id} className={`lk-ai-msg ${m.role}`}>
                  {m.files.length > 0 && (
                    <div className="pics">
                      {m.files.map((f) => (f.url ? <img key={f.id} src={f.url} alt="붙인 그림" /> : null))}
                    </div>
                  )}
                  <div className="bubble">
                    <Rich text={m.text} />
                  </div>
                  {m.role === 'assistant' && m.text.trim() && <SpeakButton id={`ai:${m.id}`} text={m.text} className="lk-ai-speak" />}
                  {m.action && <ActionCard m={m} busy={acting === m.id} decide={decide} />}
                </div>
              ))
            )}
            {busy && (
              <div className="lk-ai-msg assistant">
                <div className="bubble lk-ai-typing" role="status" aria-label="답을 쓰고 있어요">
                  <i />
                  <i />
                  <i />
                </div>
              </div>
            )}
          </div>

          {notice && (
            <div className="lk-ai-notice" role="alert">
              <Icon name="alert" size={16} />
              <span>{notice}</span>
            </div>
          )}

          <form
            className="lk-ai-input"
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
          >
            {files.length > 0 && (
              <div className="files">
                {files.map((f) => (
                  <span key={f.id}>
                    <img src={f.preview} alt={f.name} />
                    <button type="button" onClick={() => unattach(f.id)} aria-label={`${f.name} 빼기`}>
                      <Icon name="x" size={12} />
                    </button>
                  </span>
                ))}
              </div>
            )}
            <textarea
              ref={input}
              value={text}
              rows={2}
              maxLength={2000}
              placeholder="물어보거나 시켜 보세요"
              aria-label="AI 비서에게 보낼 글"
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void send();
                }
              }}
            />
            <div className="row">
              <input ref={picker} type="file" accept="image/*" multiple hidden onChange={(e) => void attach(e.target.files)} />
              <button
                type="button"
                className="btn sm ghost"
                onClick={() => picker.current?.click()}
                disabled={uploading || files.length >= MAX_FILES}
                aria-label="그림 붙이기"
                title="그림 붙이기 (영수증 · 메모 · 도면, 3장까지)"
              >
                <Icon name="clip" size={18} />
                {uploading && <span className="lk-ai-muted">올리는 중이에요</span>}
              </button>
              <small className="lk-ai-muted hint">Enter 보내기 · Shift+Enter 줄바꿈</small>
              <span className="grow" />
              <button type="submit" className="btn sm acc" disabled={busy || uploading || !text.trim()} aria-label="보내기">
                <Icon name="send" size={16} />
              </button>
            </div>
          </form>
        </>
      )}
    </section>
  );
}

const won = (n: number) => `${Math.round(n).toLocaleString('ko-KR')}원`;

function EstimateDetail({ d, done }: { d: NonNullable<NonNullable<Msg['action']>['detail']>; done: Msg['actionResult'] }) {
  const after = done?.after ?? d.after;
  return (
    <div className="est">
      <small>{d.title}</small>
      <ul>
        {d.lines.map((l, i) => (
          <li key={i}>{l}</li>
        ))}
      </ul>
      {d.before !== undefined && after !== undefined && (
        <p className="sum">
          공급가 {won(d.before)} → <b>{won(after)}</b>
        </p>
      )}
      {done?.no && (
        <p className="sum">
          새 버전 {done.no} v{done.version} 을 만들었어요.
        </p>
      )}
    </div>
  );
}

function ActionCard({ m, busy, decide }: { m: Msg; busy: boolean; decide: (m: Msg, ok: boolean) => Promise<void> }) {
  const s = m.actionState;
  return (
    <div className={`lk-ai-act ${s?.toLowerCase() ?? ''}`}>
      <small>{s === 'PENDING' ? '확인하면 반영돼요' : s === 'DONE' ? '반영했어요' : s === 'CANCELLED' ? '취소했어요' : '반영하지 못했어요'}</small>
      <b>{m.action!.summary}</b>
      {m.action!.detail && <EstimateDetail d={m.action!.detail} done={s === 'DONE' ? m.actionResult : null} />}
      {s === 'FAILED' && m.actionResult?.error && <p>{m.actionResult.error}</p>}
      {s === 'DONE' && m.actionResult?.kind === 'approval' && <p>직원 연차는 사무실 &gt; 직원 승인으로 올라갔어요. 승인되면 달력에 들어가요.</p>}
      {s === 'PENDING' && (
        <div className="row">
          <button type="button" className="btn sm ghost" disabled={busy} onClick={() => void decide(m, false)}>
            취소
          </button>
          <button type="button" className="btn sm acc" disabled={busy} onClick={() => void decide(m, true)}>
            확인
          </button>
        </div>
      )}
      {s === 'DONE' && m.actionResult?.href && (
        <Link href={m.actionResult.href} className="go">
          보러 가기
          <Icon name="chevR" size={14} />
        </Link>
      )}
    </div>
  );
}
