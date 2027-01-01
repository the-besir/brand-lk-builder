'use client';

import '@/components/mkt-settings.css';
import Link from 'next/link';
import { ChannelMark } from '@/components/channel-mark';
import { usePhone } from '@/components/office-lib';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  COMMENT_CHANNELS,
  SNS_ACCOUNTS,
  SNS_CHANNELS,
  SNS_CHANNEL_ACCOUNT,
  SNS_CHANNEL_KEYS,
  SNS_MAX_TEXT,
  SNS_REPLY_STATUS,
  SNS_STATUS,
  SNS_TARGET_STATUS,
  snsCaptionFor,
  type CommentChannel,
  type SnsAccount,
  type SnsChannel,
  type SnsReplyStatus,
  type SnsStatusKey,
  type SnsTargetStatus,
} from '@the-besir/shared';
import { Card, Empty, toast } from '@the-besir/ui';
import { api, useMe } from '@the-besir/web/client';
import { mdt, uploadSnsMedia } from '@/components/interior';
import { PostPreview, PreviewDialog, type PvAccount, type PvAction, type PvMedia } from '@/components/post-preview';
import { useChipSort } from '@/components/use-chip-sort';
import { DateTimeInput } from '@/components/date-field';

type Ready = Record<SnsAccount, string | null>;
interface MediaView {
  id: string;
  fileId: string;
  photoId: string | null;
  kind: 'image' | 'video';
  url: string | null;
}
interface Post {
  id: string;
  project: { id: string; name: string } | null;
  memo: string;
  caption: string;
  hashtags: string[];
  channels: SnsChannel[];
  status: SnsStatusKey;
  scheduledAt: string | null;
  publishedAt: string | null;
  createdAt: string;
  media: MediaView[];
  targets: { channel: SnsChannel; status: SnsTargetStatus; url: string | null; error: string | null; doneAt: string | null }[];
}
interface Proj {
  id: string;
  name: string;
  place: string | null;
  areaPyeong: number | null;
  photos: number;
}
interface Photo {
  id: string;
  trade: string | null;
  takenAt: string;
  name: string;
  url: string | null;
}
interface Comment {
  id: string;
  channel: CommentChannel;
  author: string | null;
  body: string;
  writtenAt: string;
  post: { id: string; caption: string; thumb: string | null; url: string | null };
  draft: string | null;
  reply: { status: SnsReplyStatus; body: string | null; at: string | null; error: string | null; auto?: boolean };
  /** 자동 답글 예정 시각 (자동 답글 대상일 때만) */
  autoAt?: string | null;
}
interface ReplySettings {
  autoReply: boolean;
  /** 채널마다 켠 시각 (없는 채널은 꺼짐) */
  channels?: Partial<Record<CommentChannel, string>>;
  /** 댓글 대상: all(질문 뺀 모든 댓글) · pos(좋은 댓글만) */
  commentTarget?: 'all' | 'pos';
  tone: string;
  /** 가져오기 · 자동 답글 주기 (서버 sns-auto-reply.ts 와 같은 값) */
  timing?: { collectMin: number; replyAfterMin: number; checkEveryMin: number; commentLateHours: number };
}
type CommentsRes = { ready: Ready & { nv?: string | null }; counts: { todo: number; ig: number; th: number; nv?: number }; settings?: ReplySettings; items: Comment[] };

const TONE: Record<SnsStatusKey, string> = {
  draft: '',
  scheduled: 'blu',
  publishing: 'yel',
  done: 'grn',
  partial: 'yel',
  failed: 'red',
  canceled: '',
};
const TTONE: Record<SnsTargetStatus, string> = { pending: 'yel', done: 'grn', failed: 'red', skipped: 'yel' };
const RTONE: Record<SnsReplyStatus, string> = { none: '', posting: 'yel', posted: 'grn', failed: 'red', skipped: '' };
const HINT: Record<SnsChannel, string> = { ig: '사진 · 4:5', reel: '동영상', story: '24시간', th: '글 + 사진' };
/** 인스타는 게시물 하나에 해시태그를 5개까지만 받는다 */
const MAX_TAGS = 5;
const tagCount = (s: string) => (String(s).match(/(^|\s)#[^\s#]+/g) ?? []).length;
const IDEAS = ['시공 완료', '공정 진행 중', '비포 · 애프터', '자재 · 마감 소개', '상담 · 실측 이벤트', '고객 후기'];

const err = (e: unknown) => toast((e as Error).message);
/** 14:32 */
const hm = (iso: string) => {
  const t = new Date(iso);
  return `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`;
};
const thumbStyle = { width: '100%', height: '100%', objectFit: 'cover' as const, display: 'block' };

function Thumb({ m, controls }: { m: { kind: 'image' | 'video'; url: string | null }; controls?: boolean }) {
  if (!m.url) return null;
  if (m.kind === 'video') return <video src={m.url} style={thumbStyle} muted playsInline controls={controls} preload="metadata" />;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={m.url} alt="" style={thumbStyle} />;
}

/** 미리보기에 넘길 모양. 채널별 글은 서버와 같은 함수로 만든다. 스토리는 첫 번째 하나만, 릴스는 첫 영상만 올라간다 */
function previewOf(handle: string, channels: SnsChannel[], caption: string, tags: string[], media: { kind: 'image' | 'video'; url: string | null }[]): PvAccount[] {
  const all: PvMedia[] = media.map((m) => ({ url: m.url, type: m.kind }));
  const of = (c: SnsChannel) => (c === 'story' ? all.slice(0, 1) : c === 'reel' ? all.filter((m) => m.type === 'video').slice(0, 1) : all);
  handle = handle.replace(/^@/, '');
  return [{ id: 'lk', name: handle, handle, posts: channels.map((ch) => ({ ch, text: snsCaptionFor(ch, caption, tags), media: of(ch) })) }];
}
/** 아직 올라가지 않은 게시물만 고친다 (서버도 같은 규칙) */
const canEdit = (p: Post) => p.status === 'draft' || p.status === 'scheduled';

/** 지금 (기기 시각, 'YYYY-MM-DDTHH:mm') */
const localNow = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);

function when(p: Post) {
  if (p.status === 'scheduled' && p.scheduledAt) return `${mdt(p.scheduledAt)} 예약`;
  if (p.publishedAt) return `${mdt(p.publishedAt)} 게시`;
  return `${mdt(p.createdAt)} 작성`;
}

/**
 * 인스타 · 스레드 (더비서 라이트와 같은 기능): 사진 · 영상으로 인스타 피드 · 릴스 · 스토리 · 스레드에 바로 · 예약 게시,
 * AI 캡션 3안, 채널별 결과 · 실패한 곳만 다시 올리기, 댓글 모아 보기 · AI 답글 초안 · 바로 답글.
 */
export default function InstaPage() {
  const { me } = useMe();
  const canWrite = me?.access.insta === 'WRITE';
  const [tab, setTab] = useState<'posts' | 'comments'>('posts');
  const [todo, setTodo] = useState<number | null>(null);
  useEffect(() => {
    if (tab === 'posts')
      api<{ counts: { todo: number } }>('sns/comments?status=todo')
        .then((r) => setTodo(r.counts.todo))
        .catch(() => undefined);
  }, [tab]);
  return (
    <div className="col" style={{ gap: 14 }}>
      <div className="tabs">
        <button className={`tab ${tab === 'posts' ? 'on' : ''}`} onClick={() => setTab('posts')}>
          게시물
        </button>
        <button className={`tab ${tab === 'comments' ? 'on' : ''}`} onClick={() => setTab('comments')}>
          댓글{todo ? ` ${todo}` : ''}
        </button>
      </div>
      {tab === 'posts' ? <PostsTab canWrite={canWrite} /> : <CommentsTab canWrite={canWrite} onCount={setTodo} />}
    </div>
  );
}

/** 게시물이 올라갈 계정. 카드 제목 옆에 작게 두고, 누르면 연결 화면으로 간다. 안 된 곳이 있을 때만 눈에 띄게 알린다 */
function Accounts({ ready }: { ready: Ready }) {
  const all = Object.keys(SNS_ACCOUNTS) as SnsAccount[];
  const on = all.filter((k) => ready[k] !== null);
  const off = all.filter((k) => ready[k] === null);
  const id = (k: SnsAccount) => (ready[k] ? `@${ready[k]!.replace(/^@/, '')}` : SNS_ACCOUNTS[k]);
  // 두 곳의 아이디가 같으면 한 번만 적는다
  const names = [...new Set(on.map(id))];
  return (
    <span className="lk-ig-acc">
      {on.length > 0 && (
        <Link href="/conn" title="연결된 계정 보기" aria-label={`연결된 계정: ${on.map((k) => `${SNS_ACCOUNTS[k]} ${id(k)}`).join(', ')}`}>
          {names.map((n) => (
            <span key={n}>
              {on
                .filter((k) => id(k) === n)
                .map((k) => (
                  <ChannelMark key={k} ch={k} size={16} />
                ))}
              {n}
            </span>
          ))}
        </Link>
      )}
      {off.length > 0 && (
        <Link className="off" href="/conn">
          {off.map((k) => (
            <ChannelMark key={k} ch={k} size={16} />
          ))}
          {off.map((k) => SNS_ACCOUNTS[k]).join(' · ')} 연결하기
        </Link>
      )}
    </span>
  );
}

// ───────────────────────── 게시물

function PostsTab({ canWrite }: { canWrite: boolean }) {
  const [d, setD] = useState<{ ready: Ready; posts: Post[] } | null>(null);
  const [filter, setFilter] = useState<'all' | 'scheduled' | 'done' | 'failed'>('all');
  const [edit, setEdit] = useState<Post | 'new' | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  const reload = useCallback(() => {
    api<{ ready: Ready; posts: Post[] }>('sns').then(setD).catch(err);
  }, []);
  useEffect(reload, [reload]);
  // 올리는 중인 게시물이 있으면 10초마다 새로
  const busy = d?.posts.some((p) => p.status === 'publishing');
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(reload, 10_000);
    return () => clearInterval(t);
  }, [busy, reload]);

  if (!d)
    return (
      <Card title="게시물">
        <Empty>불러오는 중</Empty>
      </Card>
    );
  const count = (f: typeof filter) =>
    d.posts.filter((p) => (f === 'scheduled' ? p.status === 'scheduled' : f === 'done' ? p.status === 'done' : f === 'failed' ? p.status === 'failed' || p.status === 'partial' : true)).length;
  const shown = d.posts.filter(
    (p) => filter === 'all' || (filter === 'scheduled' ? p.status === 'scheduled' : filter === 'done' ? p.status === 'done' : p.status === 'failed' || p.status === 'partial'),
  );
  const open = d.posts.find((p) => p.id === openId) ?? null;

  return (
    <>
      <Card
        title={
          <span className="lk-ig-h">
            게시물
            <Accounts ready={d.ready} />
          </span>
        }
        right={
          canWrite && (
            <button className="btn sm acc" onClick={() => setEdit('new')}>
              + 새 게시물
            </button>
          )
        }
      >
        <div className="seg" style={{ marginBottom: 12 }}>
          {(
            [
              ['all', '전체'],
              ['scheduled', '예약'],
              ['done', '게시됨'],
              ['failed', '실패'],
            ] as const
          ).map(([k, l]) => (
            <button key={k} className={filter === k ? 'on' : ''} onClick={() => setFilter(k)}>
              {l}
              {k !== 'all' && count(k) ? ` ${count(k)}` : ''}
            </button>
          ))}
        </div>
        {shown.length === 0 ? (
          <Empty>
            {filter === 'all' ? (
              <>
                아직 게시물이 없어요.
                <br />
                시공 사진만 넣으면 AI 가 사진을 보고 캡션을 써 드려요.
              </>
            ) : (
              '해당하는 게시물이 없어요.'
            )}
          </Empty>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: 12 }}>
            {shown.map((p) => (
              <div key={p.id} className="lk-ig-card">
              <button onClick={() => setOpenId(p.id)} aria-label={`${p.caption.split('\n')[0] || '게시물'} 미리보기`}>
                <div style={{ position: 'relative', aspectRatio: '4 / 5', background: 'var(--line)' }}>
                  {p.media[0] && <Thumb m={p.media[0]} />}
                  <span className={`tag ${TONE[p.status]}`} style={{ position: 'absolute', left: 8, top: 8 }}>
                    {SNS_STATUS[p.status]}
                  </span>
                  {p.media.length > 1 && (
                    <span style={{ position: 'absolute', right: 8, top: 8, fontSize: 11, padding: '1px 7px', borderRadius: 99, background: 'rgba(0,0,0,.6)', color: '#fff' }}>
                      {p.media.length}
                    </span>
                  )}
                </div>
                <div style={{ padding: 10 }}>
                  <div className="sm" style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', minHeight: 36 }}>
                    {p.caption.split('\n')[0] || (p.channels.includes('story') ? '(스토리)' : '')}
                  </div>
                  <div className="xs mut" style={{ marginTop: 4 }}>
                    {p.channels.map((c) => SNS_CHANNELS[c]).join(' · ')}
                  </div>
                  <div className="xs mut">{when(p)}</div>
                </div>
              </button>
                <div className="acts">
                  <button className="btn sm" onClick={() => setOpenId(p.id)}>
                    미리보기
                  </button>
                  {canWrite && canEdit(p) && (
                    <button className="btn sm" onClick={() => setEdit(p)}>
                      수정하기
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {edit && (
        <Composer
          post={edit === 'new' ? null : edit}
          ready={d.ready}
          onClose={() => setEdit(null)}
          onSaved={() => {
            setEdit(null);
            reload();
          }}
        />
      )}
      {open && (
        <PostDialog
          post={open}
          handle={d.ready.ig || d.ready.th || '엘케이빌더'}
          canWrite={canWrite}
          onClose={() => setOpenId(null)}
          onEdit={() => {
            setOpenId(null);
            setEdit(open);
          }}
          onChanged={(gone) => {
            if (gone) setOpenId(null);
            reload();
          }}
        />
      )}
    </>
  );
}

function PostDialog({ post: p, handle, canWrite, onClose, onEdit, onChanged }: { post: Post; handle: string; canWrite: boolean; onClose: () => void; onEdit: () => void; onChanged: (gone: boolean) => void }) {
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>, msg: string, gone = false) => {
    setBusy(true);
    try {
      await fn();
      toast(msg);
      onChanged(gone);
    } catch (e) {
      err(e);
    } finally {
      setBusy(false);
    }
  };
  const acts: PvAction[] = [];
  if (canWrite) {
    if (p.status !== 'scheduled' && p.status !== 'publishing')
      acts.push({
        label: '지우기',
        tone: 'danger',
        ask: p.status === 'done' || p.status === 'partial' ? '기록을 지울까요? 인스타 · 스레드에 올라간 글은 그 앱에서 따로 지워야 해요.' : '이 게시물을 지울까요? 새로 올린 사진 · 영상도 같이 지워져요.',
        onClick: () => void run(() => api(`sns/${p.id}`, { method: 'DELETE' }), '지웠어요.', true),
      });
    if (p.status === 'scheduled') acts.push({ label: '예약 취소', onClick: () => void run(() => api(`sns/${p.id}`, { method: 'DELETE' }), '예약을 취소했어요.') });
    if (p.status === 'draft')
      acts.push({
        label: '지금 올리기',
        ask: '지금 바로 올릴까요?',
        onClick: () => void run(() => api(`sns/${p.id}`, { method: 'PATCH', body: { draft: false, scheduledAt: null } }), '올리는 중이에요. 1분 안에 게시돼요.'),
      });
    if (p.status === 'failed' || p.status === 'partial')
      acts.push({
        label: '다시 올리기',
        tone: 'main',
        onClick: () => void run(() => api(`sns/${p.id}/retry`, { method: 'POST', body: {} }), p.status === 'partial' ? '실패한 곳에만 다시 올리고 있어요.' : '다시 올리고 있어요.'),
      });
    if (canEdit(p)) acts.push({ label: '수정하기', tone: 'main', onClick: onEdit });
  }
  const [a] = previewOf(handle, p.channels, p.caption, p.hashtags, p.media);
  const posts = a.posts.map((x) => {
    const t = p.targets.find((v) => v.channel === x.ch);
    if (!t) return x;
    const wait = p.status === 'draft' || p.status === 'scheduled' || p.status === 'canceled';
    const label = p.status === 'draft' ? '임시 저장' : p.status === 'scheduled' ? '예약' : p.status === 'canceled' ? '취소' : SNS_TARGET_STATUS[t.status];
    const tone = wait ? undefined : t.status === 'done' ? ('ok' as const) : t.status === 'failed' ? ('bad' as const) : ('warn' as const);
    return { ...x, state: { label, tone, url: t.url, error: t.error } };
  });
  return <PreviewDialog accounts={[{ ...a, posts }]} status={p.status === 'scheduled' ? '예약' : SNS_STATUS[p.status]} when={p.status === 'scheduled' ? p.scheduledAt : p.publishedAt} note={p.project?.name} actions={acts} busy={busy} onClose={onClose} />;
}

// ───────────────────────── 만들기 · 고치기

interface Item {
  key: string;
  fileId?: string;
  photoId?: string;
  kind: 'image' | 'video';
  url: string | null;
  uploading?: boolean;
}
interface Draft {
  title: string;
  caption: string;
  hashtags: string[];
}

function Step({ n, title, done, children }: { n: number; title: string; done?: boolean; children: React.ReactNode }) {
  return (
    <section style={{ border: '1px solid var(--line)', borderRadius: 14, padding: 14 }}>
      <div className="sm row" style={{ gap: 8, alignItems: 'center', fontWeight: 700, marginBottom: 10 }}>
        <span
          style={{
            width: 22,
            height: 22,
            borderRadius: 99,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 12,
            background: done ? 'var(--acc)' : 'var(--line)',
            color: done ? '#fff' : 'inherit',
          }}
        >
          {done ? '✓' : n}
        </span>
        {title}
      </div>
      {children}
    </section>
  );
}

function Pick({ on, disabled, onClick, title, sub }: { on: boolean; disabled?: boolean; onClick: () => void; title: string; sub: string }) {
  return (
    <button
      disabled={disabled}
      onClick={onClick}
      style={{
        textAlign: 'left',
        padding: '9px 12px',
        borderRadius: 12,
        cursor: disabled ? 'default' : 'pointer',
        opacity: disabled ? 0.45 : 1,
        color: 'inherit',
        background: on ? 'var(--tb-ctl-bg)' : 'transparent',
        border: on ? '2px solid var(--acc)' : '1px solid var(--line)',
      }}
    >
      <div className="sm" style={{ fontWeight: 700 }}>
        {title} {on ? '✓' : ''}
      </div>
      <div className="xs mut">{sub}</div>
    </button>
  );
}

/** 넣은 해시태그: 끌어서(또는 ← · →) 순서를 바꾸고 ×로 빼기 */
function TagList({ tags, setTags }: { tags: string[]; setTags: (v: string[]) => void }) {
  const { bind, dragging } = useChipSort(tags, setTags);
  return (
    <ul aria-label="넣은 해시태그" className="row wrap" style={{ gap: 6, marginTop: 8, padding: 0, listStyle: 'none' }}>
      {tags.map((t, i) => (
        <li
          key={t}
          tabIndex={0}
          aria-label={`#${t}, ${i + 1}번째. 끌거나 좌우 화살표로 옮겨요`}
          {...bind(i)}
          className="sm"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 4,
            height: 30,
            padding: '0 4px 0 10px',
            borderRadius: 99,
            color: 'var(--blu)',
            background: dragging === i ? 'var(--bg, #fff)' : 'rgba(0,0,0,.05)',
            boxShadow: dragging === i ? '0 4px 14px rgba(0,0,0,.18)' : 'none',
            cursor: dragging === i ? 'grabbing' : 'grab',
            touchAction: 'none',
            userSelect: 'none',
          }}
        >
          <span aria-hidden className="mut" style={{ fontSize: 11, letterSpacing: -2 }}>
            ⋮⋮
          </span>
          #{t}
          <button
            data-chip-x
            onClick={() => setTags(tags.filter((x) => x !== t))}
            aria-label={`#${t} 빼기`}
            style={{ width: 22, height: 22, padding: 0, border: 0, borderRadius: 99, background: 'transparent', color: 'inherit', cursor: 'pointer' }}
          >
            ×
          </button>
        </li>
      ))}
    </ul>
  );
}

function Composer({ post, ready, onClose, onSaved }: { post: Post | null; ready: Ready; onClose: () => void; onSaved: () => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<Item[]>(() => post?.media.map((m) => ({ key: m.id, fileId: m.photoId ? undefined : m.fileId, photoId: m.photoId ?? undefined, kind: m.kind, url: m.url })) ?? []);
  const [picker, setPicker] = useState(false);
  const [projectId, setProjectId] = useState(post?.project?.id ?? '');
  const [memo, setMemo] = useState(post?.memo ?? '');
  const ok = (k: SnsAccount) => ready[k] !== null;
  const [accounts, setAccounts] = useState<Record<SnsAccount, boolean>>(() =>
    // 스레드는 처음에 꺼 둔다 (스레드만 이어진 때는 켠다). 스토리만 고르려다 스레드까지 올라가는 일이 있었다 (2026-12-31)
    post ? { ig: post.channels.some((c) => SNS_CHANNEL_ACCOUNT[c] === 'ig'), th: post.channels.includes('th') } : { ig: ok('ig') || !ok('th'), th: ok('th') && !ok('ig') },
  );
  const [igKinds, setIgKinds] = useState<SnsChannel[]>(() => (post ? post.channels.filter((c) => c !== 'th') : ['ig']));
  const [drafts, setDrafts] = useState<Draft[] | null>(null);
  const [pick, setPick] = useState(0);
  const [writing, setWriting] = useState(false);
  const [caption, setCaption] = useState(post?.caption ?? '');
  const [tags, setTags] = useState<string[]>((post?.hashtags ?? []).slice(0, MAX_TAGS));
  const [tagIn, setTagIn] = useState('');
  const [whenMode, setWhenMode] = useState<'now' | 'later'>(post?.scheduledAt ? 'later' : 'now');
  const [at, setAt] = useState(() => {
    const d = post?.scheduledAt ? new Date(post.scheduledAt) : (() => {
      const x = new Date(Date.now() + 86_400_000);
      x.setHours(11, 30, 0, 0);
      return x;
    })();
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  });
  /** 예약된 것을 고치는 중. 임시 저장하면 예약이 풀리므로 그 버튼을 두지 않는다 */
  const sched = post?.status === 'scheduled';
  const [pv, setPv] = useState(false);
  const [saving, setSaving] = useState(false);
  const locals = useRef<string[]>([]);
  useEffect(() => () => locals.current.forEach((u) => URL.revokeObjectURL(u)), []);

  /** 실제로 올릴 곳 = 고른 계정 × 고른 방식 (연결된 계정만) */
  const channels = useMemo<SnsChannel[]>(
    () => SNS_CHANNEL_KEYS.filter((c) => (c === 'th' ? accounts.th && ok('th') : accounts.ig && ok('ig') && igKinds.includes(c))),
    [accounts, igKinds, ready], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const hasVideo = items.some((m) => m.kind === 'video');
  const uploading = items.some((m) => m.uploading);
  const limit = Math.min(...channels.filter((c) => c !== 'story').map((c) => SNS_MAX_TEXT[c]), 2200);
  /** 해시태그까지 붙인 본문 길이 (채널별 본문은 서버가 snsCaptionFor 로 만든다) */
  const fullLen = snsCaptionFor('ig', caption, tags).length;
  const needCaption = channels.some((c) => c !== 'story');
  /** 스토리만 고름: 캡션이 어디에도 안 붙는다 */
  const storyOnly = channels.length > 0 && !needCaption;
  /** 스토리와 같이 올라가는 다른 방식 */
  const withStory = channels.includes('story') ? channels.filter((c) => c !== 'story') : [];

  async function onFiles(files: FileList | null) {
    if (!files?.length) return;
    const L = [...files].slice(0, 10 - items.length);
    const added = L.map((f) => {
      const url = URL.createObjectURL(f);
      locals.current.push(url);
      return { key: url, kind: (f.type.startsWith('video/') || /\.(mov|mp4|m4v)$/i.test(f.name) ? 'video' : 'image') as Item['kind'], url, uploading: true, f };
    });
    setItems((v) => [...v, ...added.map(({ f: _f, ...x }) => x)]);
    await Promise.all(
      added.map(async (a) => {
        try {
          const fileId = await uploadSnsMedia(a.f);
          setItems((v) => v.map((x) => (x.key === a.key ? { ...x, fileId, uploading: false } : x)));
        } catch (e) {
          setItems((v) => v.filter((x) => x.key !== a.key));
          err(e);
        }
      }),
    );
  }

  const move = (k: number, dir: -1 | 1) =>
    setItems((v) => {
      const j = k + dir;
      if (j < 0 || j >= v.length) return v;
      const n = [...v];
      [n[k], n[j]] = [n[j], n[k]];
      return n;
    });

  /** AI 가 볼 사진: 현장 사진과 직접 올린 사진 (영상 빼고, 서버가 앞 4장만 본다) */
  const aiMedia = () => ({
    photoIds: items.flatMap((m) => (m.photoId ? [m.photoId] : [])),
    fileIds: items.flatMap((m) => (!m.photoId && m.fileId && m.kind === 'image' ? [m.fileId] : [])),
  });

  /** AI 초안: 사진(+메모)을 보고 제목 · 캡션 · 해시태그 3안. 위에서 눌러도 5번 캡션 칸으로 내려가서 보여 준다 */
  async function write(scroll = false) {
    if (uploading) return toast('사진을 올리는 중이에요. 다 올라가면 눌러 주세요.');
    if (scroll) document.getElementById('post-text')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setWriting(true);
    try {
      const L = await api<Draft[]>('sns/captions', {
        method: 'POST',
        body: { memo: memo.trim() || '시공 사진', projectId: projectId || undefined, ...aiMedia(), channels },
      });
      setDrafts(L);
      choose(L, 0);
    } catch (e) {
      err(e);
    } finally {
      setWriting(false);
    }
  }
  function choose(L: Draft[], i: number) {
    if (caption.trim() && drafts === null && !window.confirm('지금 쓴 캡션을 AI 글로 바꿀까요?')) return;
    setPick(i);
    setCaption(L[i].caption);
    // 저장해 둔 해시태그가 있으면 그것을 쓰고, 없을 때만 AI 가 고른 것
    setTags(savedTags.current.length ? savedTags.current : L[i].hashtags.slice(0, MAX_TAGS));
  }
  /** 저장해 둔 해시태그. 넣고 빼고 순서를 바꾸면 바로 저장하고, 새 게시물 · AI 초안에도 그대로 쓴다 */
  const savedTags = useRef<string[]>([]);
  useEffect(() => {
    api<string[]>('sns/tags')
      .then((L) => {
        savedTags.current = L.slice(0, MAX_TAGS);
        // 새 게시물이고 아직 손대지 않았으면 저장해 둔 것으로
        if (!post && L.length) setTags((cur) => (cur.length ? cur : savedTags.current));
      })
      .catch(() => undefined);
  }, [post]);
  const tagTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const changeTags = (v: string[]) => {
    setTags(v);
    savedTags.current = v;
    if (tagTimer.current) clearTimeout(tagTimer.current);
    tagTimer.current = setTimeout(() => {
      api('sns/tags', { method: 'PUT', body: { tags: v } }).catch((e) => toast(`해시태그를 저장하지 못했어요. ${(e as Error).message}`));
    }, 400);
  };
  /** 해시태그 넣기: 라벨로 하나씩, 인스타 제한에 맞춰 5개까지 */
  const addTag = () => {
    const L = [...new Set(tagIn.split(/[\s,]+/).map((t) => t.replace(/^#+/, '').trim()).filter((t) => t && !tags.includes(t)))];
    setTagIn('');
    if (!L.length) return;
    const room = MAX_TAGS - tags.length;
    if (L.length > room) toast(`해시태그는 ${MAX_TAGS}개까지예요. 인스타가 그 이상은 받지 않아요.`);
    if (room > 0) changeTags([...tags, ...L.slice(0, room)]);
  };
  const tagsOver = channels.some((c) => c === 'ig' || c === 'reel') && tags.length + tagCount(caption) > MAX_TAGS;

  async function save(draft: boolean) {
    if (uploading) return toast('사진 · 영상을 올리는 중이에요. 잠깐만요.');
    if (!items.length) return toast('사진이나 영상을 넣어 주세요.');
    if (!channels.length) return toast('올릴 곳을 골라 주세요.');
    if (channels.includes('reel') && !hasVideo) return toast('릴스는 영상이 있어야 해요.');
    if (needCaption && !caption.trim()) return toast('캡션을 적어 주세요.');
    if (tagsOver) return toast(`해시태그는 캡션 속 것까지 ${MAX_TAGS}개까지예요. 인스타가 그 이상은 받지 않아요.`);
    const scheduledAt = !draft && whenMode === 'later' ? new Date(at).toISOString() : null;
    if (scheduledAt && Date.parse(scheduledAt) < Date.now()) return toast('예약 시각이 지났어요.');
    setSaving(true);
    try {
      const body = {
        memo: memo.trim(),
        caption: caption.trim(),
        hashtags: tags,
        channels,
        media: items.map((m) => (m.photoId ? { photoId: m.photoId } : { fileId: m.fileId })),
        scheduledAt,
        draft,
      };
      if (post) await api(`sns/${post.id}`, { method: 'PATCH', body });
      else await api('sns', { method: 'POST', body: { ...body, projectId: projectId || undefined } });
      toast(draft ? '임시 저장했어요.' : scheduledAt ? (sched ? '예약 게시물을 수정했어요.' : '예약했어요.') : hasVideo ? '올리는 중이에요. 영상은 몇 분 걸릴 수 있어요.' : '올리는 중이에요. 1분 안에 게시돼요.');
      onSaved();
    } catch (e) {
      err(e);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal show" onMouseDown={(ev) => ev.target === ev.currentTarget && onClose()}>
      <div className="box wide" style={{ maxWidth: 1080 }}>
        <div className="lk-ig-mk-h">
          <h2>{sched ? '예약 게시물 수정' : post ? '게시물 수정' : '새 게시물'}</h2>
          <button className="btn sm" aria-pressed={pv} onClick={() => setPv(!pv)}>
            {pv ? '글 쓰기로' : '미리보기'}
          </button>
        </div>
        {sched && <div className="note sm" style={{ marginBottom: 12 }}>저장하기 전에는 원래 내용대로 예약돼 있어요.</div>}
        <div className={`lk-ig-mk${pv ? ' is-pv' : ''}`}>
          <div className="col" style={{ gap: 12 }}>
            <Step n={1} title="사진 · 영상" done={items.length > 0}>
              <div className="row" style={{ gap: 8, overflowX: 'auto', paddingBottom: 4 }}>
                {items.map((m, k) => (
                  <div key={m.key} style={{ position: 'relative', width: 92, height: 92, flex: 'none', borderRadius: 10, overflow: 'hidden', background: 'var(--line)' }}>
                    <Thumb m={m} />
                    {m.uploading && (
                      <div className="xs" style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,.55)', color: '#fff' }}>
                        올리는 중
                      </div>
                    )}
                    {k === 0 && <span style={{ position: 'absolute', left: 4, bottom: 4, fontSize: 10, padding: '0 5px', borderRadius: 4, background: 'rgba(0,0,0,.6)', color: '#fff' }}>대표</span>}
                    {m.kind === 'video' && <span style={{ position: 'absolute', right: 4, bottom: 4, fontSize: 10, padding: '0 5px', borderRadius: 4, background: 'rgba(0,0,0,.6)', color: '#fff' }}>영상</span>}
                    <button onClick={() => setItems((v) => v.filter((_, j) => j !== k))} aria-label="빼기" style={{ position: 'absolute', right: 3, top: 3, width: 22, height: 22, padding: 0, borderRadius: 99, border: 0, background: 'rgba(0,0,0,.6)', color: '#fff', cursor: 'pointer' }}>
                      ×
                    </button>
                    {k > 0 && (
                      <button onClick={() => move(k, -1)} aria-label="앞으로" style={{ position: 'absolute', left: 3, top: 3, width: 22, height: 22, padding: 0, borderRadius: 99, border: 0, background: 'rgba(0,0,0,.6)', color: '#fff', cursor: 'pointer' }}>
                        ‹
                      </button>
                    )}
                  </div>
                ))}
                {items.length < 10 && (
                  <div className="col lk-ig-add" style={{ gap: 6, flex: 'none' }}>
                    <button className="btn sm" onClick={() => fileRef.current?.click()}>
                      + 기기에서 올리기
                    </button>
                    <button className="btn sm" aria-expanded={picker} onClick={() => setPicker((v) => !v)}>
                      현장 사진에서 고르기
                    </button>
                    <span className="xs mut">{items.length}/10 · 영상 50MB</span>
                  </div>
                )}
              </div>
              <input ref={fileRef} type="file" accept="image/*,video/mp4,video/quicktime,.mov" multiple hidden onChange={(e) => (void onFiles(e.target.files), (e.target.value = ''))} />
              {picker && (
                <SitePicker
                  projectId={projectId}
                  setProjectId={setProjectId}
                  lockProject={!!post}
                  picked={items.flatMap((m) => (m.photoId ? [m.photoId] : []))}
                  room={10 - items.length}
                  onToggle={(p) =>
                    setItems((v) =>
                      v.some((x) => x.photoId === p.id) ? v.filter((x) => x.photoId !== p.id) : v.length >= 10 ? (toast('사진 · 영상은 10개까지예요.'), v) : [...v, { key: `p-${p.id}`, photoId: p.id, kind: 'image', url: p.url }],
                    )
                  }
                />
              )}
              {items.length > 0 && !drafts && !writing && (
                <button className="btn acc" style={{ width: '100%', marginTop: 12 }} onClick={() => void write(true)} disabled={uploading}>
                  ✨ AI 초안 쓰기
                </button>
              )}
            </Step>

            <Step n={2} title="무엇에 대한 글인가요?" done={memo.trim().length > 0}>
              <input value={memo} onChange={(e) => setMemo(e.target.value)} maxLength={500} placeholder="예: 삼봉 34평 전체 리모델링 완료, 주방 · 욕실 위주" style={{ width: '100%' }} />
              <div className="row wrap" style={{ gap: 6, marginTop: 8 }}>
                {IDEAS.map((x) => (
                  <button key={x} className={`btn sm ${memo === x ? 'on' : ''}`} aria-pressed={memo === x} onClick={() => setMemo(x)}>
                    {x}
                  </button>
                ))}
              </div>
            </Step>

            <Step n={3} title="어디에 올릴까요?" done={(accounts.ig && ok('ig')) || (accounts.th && ok('th'))}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                {(Object.keys(SNS_ACCOUNTS) as SnsAccount[]).map((k) => (
                  <Pick
                    key={k}
                    on={ok(k) && accounts[k]}
                    disabled={!ok(k)}
                    onClick={() => {
                      setAccounts((a) => ({ ...a, [k]: !a[k] }));
                      if (k === 'ig' && !accounts.ig && !igKinds.length) setIgKinds(['ig']);
                    }}
                    title={SNS_ACCOUNTS[k]}
                    sub={ok(k) ? ready[k] || '연결됨' : '연결 필요'}
                  />
                ))}
              </div>
              {(!ok('ig') || !ok('th')) && (
                <Link href="/conn" className="xs" style={{ display: 'inline-block', marginTop: 6 }}>
                  {!ok('ig') ? '인스타그램' : '스레드'} 연결하기 →
                </Link>
              )}
            </Step>

            <Step n={4} title="어떻게 올릴까요?" done={channels.length > 0}>
              <div className="lk-ig-ch">
                {SNS_CHANNEL_KEYS.map((c) => {
                  const acc = SNS_CHANNEL_ACCOUNT[c];
                  const can = ok(acc) && accounts[acc];
                  return (
                    <Pick
                      key={c}
                      on={channels.includes(c)}
                      disabled={!can}
                      onClick={() => (c === 'th' ? setAccounts((a) => ({ ...a, th: !a.th })) : setIgKinds((v) => (v.includes(c) ? v.filter((x) => x !== c) : [...v, c])))}
                      title={SNS_CHANNELS[c]}
                      sub={can ? HINT[c] : acc === 'th' ? '스레드를 고르면' : '인스타를 고르면'}
                    />
                  );
                })}
              </div>
              {storyOnly ? (
                <div className="xs mut" style={{ marginTop: 6 }}>스토리는 첫 번째 사진 · 영상 하나만, 글 없이 올라가요.</div>
              ) : withStory.length ? (
                <div className="xs" style={{ marginTop: 6, padding: '8px 10px', borderRadius: 8, background: 'var(--tb-ctl-bg)' }}>
                  ⚠️ 스토리와 함께 <b>{withStory.map((c) => SNS_CHANNELS[c]).join(' · ')}</b>에도 올라가요. 캡션은 {withStory.map((c) => SNS_CHANNELS[c]).join(' · ')}에만 붙고, 스토리는 첫 번째 사진 · 영상만 글 없이 올라가요.
                </div>
              ) : null}
              {channels.includes('reel') && !hasVideo && <div className="xs red" style={{ marginTop: 6 }}>릴스는 영상이 있어야 해요.</div>}
            </Step>

            <Step n={5} title="캡션" done={!needCaption || caption.trim().length > 0}>
              <div id="post-text" style={{ scrollMarginTop: 16 }} aria-hidden />
              {storyOnly ? (
                <div className="sm mut">스토리에는 캡션이 붙지 않아요. 글을 같이 올리려면 위에서 인스타 피드나 스레드를 골라 주세요.</div>
              ) : (
                <>
              {writing ? (
                <div className="sm mut" style={{ padding: '18px 0', textAlign: 'center' }}>
                  AI 가 사진을 보고 캡션을 쓰고 있어요. 보통 20~40초 걸려요
                </div>
              ) : (
                <button className="btn sm acc" onClick={() => void write()} disabled={!memo.trim() && !items.length}>
                  ✨ {drafts ? 'AI 로 다시 쓰기' : 'AI 초안 쓰기'}
                </button>
              )}
              {drafts && !writing && (
                <div className="row" style={{ gap: 8, overflowX: 'auto', marginTop: 10, paddingBottom: 4 }}>
                  {drafts.map((x, k) => (
                    <button
                      key={k}
                      onClick={() => choose(drafts, k)}
                      style={{ width: 230, flex: 'none', textAlign: 'left', padding: 10, borderRadius: 12, cursor: 'pointer', color: 'inherit', background: pick === k ? 'var(--tb-ctl-bg)' : 'transparent', border: pick === k ? '2px solid var(--acc)' : '1px solid var(--line)' }}
                    >
                      <div className="xs" style={{ fontWeight: 700, color: 'var(--acc)' }}>
                        {x.title}
                      </div>
                      <div className="xs" style={{ whiteSpace: 'pre-wrap', display: '-webkit-box', WebkitLineClamp: 4, WebkitBoxOrient: 'vertical', overflow: 'hidden', marginTop: 4 }}>
                        {x.caption}
                      </div>
                    </button>
                  ))}
                </div>
              )}
              <textarea value={caption} onChange={(e) => setCaption(e.target.value)} rows={7} maxLength={2200} style={{ marginTop: 10 }} placeholder={needCaption ? '캡션을 적거나 AI 로 만들어 보세요' : '스토리만 올리면 캡션은 없어도 돼요'} />
              <div className="sm" style={{ fontWeight: 700, marginTop: 12 }}>
                해시태그 {tags.length}/{MAX_TAGS}
              </div>
              <div className="row" style={{ gap: 6, marginTop: 6 }}>
                <input
                  value={tagIn}
                  disabled={tags.length >= MAX_TAGS}
                  onChange={(e) => setTagIn(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing) return;
                    if (e.key === 'Enter' || e.key === ',') {
                      e.preventDefault();
                      addTag();
                    }
                  }}
                  placeholder={tags.length >= MAX_TAGS ? `${MAX_TAGS}개를 다 넣었어요` : '해시태그를 적고 엔터 · 예: 완주인테리어'}
                  aria-label="해시태그 넣기"
                  style={{ flex: 1, minWidth: 0 }}
                />
                <button className="btn sm" style={{ flex: 'none' }} disabled={tags.length >= MAX_TAGS || !tagIn.trim()} onClick={addTag}>
                  넣기
                </button>
              </div>
              {tags.length > 0 && <TagList tags={tags} setTags={changeTags} />}
              <div className={`xs ${tagsOver ? 'red' : 'mut'}`} style={{ marginTop: 6 }}>
                {tagsOver
                  ? `캡션 속 해시태그까지 ${tags.length + tagCount(caption)}개예요. 인스타는 ${MAX_TAGS}개까지라 빼 주세요.`
                  : `${tags.length >= MAX_TAGS ? `인스타는 해시태그를 ${MAX_TAGS}개까지만 받아요. ` : ''}${tags.length > 1 ? '끌어서 순서를 바꿔요. ' : ''}다음 게시물에도 그대로 들어가요.`}
              </div>
              <div className="xs" style={{ marginTop: 6 }}>
                <span className={fullLen > limit ? 'red' : 'mut'}>
                  해시태그 포함 {fullLen.toLocaleString()} / {limit.toLocaleString()}자
                  {channels.includes('th') && ' (스레드는 500자에서 잘려요)'}
                </span>
                <span className="mut"> · 고객 이름 · 동 · 호수가 글이나 사진에 나오지 않게 확인해 주세요.</span>
              </div>
                </>
              )}
            </Step>

            <Step n={6} title="언제 올릴까요?">
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <Pick on={whenMode === 'now'} onClick={() => setWhenMode('now')} title="지금 바로" sub="1분 안에 올라가요" />
                <Pick on={whenMode === 'later'} onClick={() => setWhenMode('later')} title="예약" sub="정한 시각에 올라가요" />
              </div>
              {whenMode === 'later' && <DateTimeInput aria-label="예약" clearable={false} min={localNow()} value={at} onChange={(e) => setAt(e.target.value)} style={{ marginTop: 8 }} />}
            </Step>

            <div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}>
              <button className="btn ghost" onClick={onClose}>
                닫기
              </button>
              {!sched && (
                <button className="btn" disabled={saving || uploading} onClick={() => void save(true)}>
                  임시 저장
                </button>
              )}
              <button className="btn acc" disabled={saving || uploading} onClick={() => void save(false)}>
                {uploading ? '사진 올리는 중' : saving ? '저장하는 중' : whenMode === 'later' ? (sched ? '수정 저장' : '예약하기') : '지금 올리기'}
              </button>
            </div>
          </div>

          {/* 미리보기 */}
          <div className="pvw">
            <PostPreview accounts={previewOf(ready.ig || ready.th || '엘케이빌더', channels, caption, tags, items)} />
          </div>
        </div>
      </div>
    </div>
  );
}

/** 현장 사진에서 고르기 (현장 → 공정별 사진) */
function SitePicker({
  projectId,
  setProjectId,
  lockProject,
  picked,
  room,
  onToggle,
}: {
  projectId: string;
  setProjectId: (v: string) => void;
  lockProject: boolean;
  picked: string[];
  room: number;
  onToggle: (p: Photo) => void;
}) {
  const [projects, setProjects] = useState<Proj[]>([]);
  const [photos, setPhotos] = useState<Photo[]>([]);
  useEffect(() => {
    api<Proj[]>('sns/projects').then(setProjects).catch(err);
  }, []);
  useEffect(() => {
    if (!projectId) return setPhotos([]);
    api<Photo[]>(`sns/projects/${projectId}/photos`).then(setPhotos).catch(err);
  }, [projectId]);
  const byTrade = useMemo(() => {
    const m = new Map<string, Photo[]>();
    for (const p of photos) m.set(p.trade ?? '기타', [...(m.get(p.trade ?? '기타') ?? []), p]);
    return [...m.entries()];
  }, [photos]);
  return (
    <div style={{ marginTop: 10, borderTop: '1px solid var(--line)', paddingTop: 10 }}>
      <select value={projectId} onChange={(e) => setProjectId(e.target.value)} disabled={lockProject && !!projectId}>
        <option value="">현장 고르기</option>
        {projects.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name} (사진 {p.photos})
          </option>
        ))}
      </select>
      {projectId && (
        <div className="col" style={{ gap: 8, maxHeight: 280, overflowY: 'auto', marginTop: 8 }}>
          {photos.length === 0 && <div className="sm mut">이 현장에 사진이 없어요.</div>}
          {byTrade.map(([trade, ps]) => (
            <div key={trade}>
              <div className="xs mut" style={{ marginBottom: 4 }}>
                {trade}
              </div>
              <div className="row wrap" style={{ gap: 6 }}>
                {ps.map((p) => {
                  const on = picked.includes(p.id);
                  return (
                    <button
                      key={p.id}
                      onClick={() => (on || room > 0 ? onToggle(p) : toast('사진 · 영상은 10개까지예요.'))}
                      title={p.name}
                      style={{ position: 'relative', width: 76, height: 76, padding: 0, borderRadius: 8, overflow: 'hidden', border: on ? '3px solid var(--acc)' : '1px solid var(--line)', background: 'var(--line)' }}
                    >
                      {p.url && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={p.url} alt="" style={thumbStyle} />
                      )}
                      {on && <span style={{ position: 'absolute', left: 4, top: 4, width: 18, height: 18, borderRadius: 99, background: 'var(--acc)', color: '#fff', fontSize: 11, lineHeight: '18px' }}>✓</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ───────────────────────── 댓글

function CommentsTab({ canWrite, onCount }: { canWrite: boolean; onCount: (n: number) => void }) {
  const [status, setStatus] = useState<'todo' | 'done' | 'all'>('todo');
  const [channel, setChannel] = useState<CommentChannel | 'all'>('all');
  const [d, setD] = useState<CommentsRes | null>(null);
  const [selId, setSelId] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);

  const reload = useCallback(() => {
    api<CommentsRes>(`sns/comments?status=${status}${channel === 'all' ? '' : `&channel=${channel}`}`)
      .then((r) => {
        setD(r);
        onCount(r.counts.todo);
      })
      .catch(err);
  }, [status, channel, onCount]);
  useEffect(reload, [reload]);
  useEffect(() => {
    const t = setInterval(reload, 30_000);
    return () => clearInterval(t);
  }, [reload]);

  const sync = async () => {
    setSyncing(true);
    try {
      const r = await api<{ fresh: number; errors: string[]; accounts: number; nv?: number }>('sns/comments/sync', { method: 'POST', body: {} });
      const nv = r.nv ? ' 네이버 리뷰는 맥미니가 곧 가져와요.' : '';
      if (!r.accounts) toast(nv ? nv.trim() : '연결된 인스타 · 스레드 · 네이버 플레이스가 없어요.');
      else if (r.errors.length) toast(`가져오지 못했어요. ${r.errors[0]}${nv}`);
      else toast(`${r.fresh ? `새 댓글 ${r.fresh}개를 가져왔어요.` : '새 댓글이 없어요.'}${nv}`);
      reload();
    } catch (e) {
      err(e);
    } finally {
      setSyncing(false);
    }
  };

  const st = d?.settings;
  const phone = usePhone();
  const items = d?.items ?? [];
  // 휴대폰은 누른 댓글 바로 아래에 답글 칸을 펼친다. 처음에는 목록만
  const sel = items.find((x) => x.id === selId) ?? (phone ? null : items[0]) ?? null;
  const update = (c: Comment) => setD((v) => (v ? { ...v, items: v.items.map((x) => (x.id === c.id ? c : x)) } : v));
  const next = () => {
    const i = items.findIndex((x) => x.id === sel?.id);
    const n = items.slice(i + 1).find((x) => x.reply.status === 'none' || x.reply.status === 'failed');
    setSelId(n?.id ?? null);
    reload();
  };

  return (
    <>
      <div className="lk-cm">
      <Card
        title={
          <span className="lk-ig-h">
            댓글
            {d && (!phone || (['ig', 'th'] as const).some((k) => d.ready[k] === null)) && <Accounts ready={d.ready} />}
          </span>
        }
        right={
          canWrite && (
            <button className="btn sm" disabled={syncing} onClick={() => void sync()}>
              {syncing ? '가져오는 중' : '댓글 가져오기'}
            </button>
          )
        }
      >
        <div className="row wrap lk-cm-f">
          <div className="seg">
            {(
              [
                ['todo', `답할 것${d?.counts.todo ? ` ${d.counts.todo}` : ''}`],
                ['done', '답한 것'],
                ['all', '전체'],
              ] as const
            ).map(([k, l]) => (
              <button key={k} className={status === k ? 'on' : ''} onClick={() => (setStatus(k), setSelId(null))}>
                {l}
              </button>
            ))}
          </div>
          <div className="seg ch">
            {(['all', 'ig', 'th', 'nv'] as const).map((k) => (
              <button key={k} aria-label={k === 'all' ? '모든 채널' : COMMENT_CHANNELS[k]} className={channel === k ? 'on' : ''} onClick={() => (setChannel(k), setSelId(null))}>
                {k === 'all' ? (phone ? '전체' : '모든 채널') : <><ChannelMark ch={k} size={18} /><span className="nm">{COMMENT_CHANNELS[k]}</span></>}
                {k !== 'all' && d?.counts[k] ? ` ${d.counts[k]}` : ''}
              </button>
            ))}
          </div>
          <span className="xs mut lk-cm-tip">
            1시간마다 자동으로 모으고 AI 가 답글 초안을 써 둬요.
          </span>
        </div>
        {st && (
          <div className="lk-mset-line">
            <span>
              <em>자동 답글</em>
              {(Object.keys(COMMENT_CHANNELS) as CommentChannel[]).map((k, i) => (
                <Fragment key={k}>
                  {i ? <i /> : null}
                  <ChannelMark ch={k} size={18} label={COMMENT_CHANNELS[k]} /> <b>{d?.ready?.[k] == null ? '연결 전' : st.channels?.[k] ? '켜짐' : '꺼짐'}</b>
                </Fragment>
              ))}
            </span>
            <Link href="/conn#auto" className="btn sm">
              {phone ? '설정' : '답글 설정'}
            </Link>
          </div>
        )}
        {!d ? (
          <Empty>불러오는 중</Empty>
        ) : items.length === 0 ? (
          <Empty>{status === 'todo' ? '밀린 댓글이 없어요 🎉' : '댓글이 없어요.'}</Empty>
        ) : (
          <div className="lk-mset-reply">
            <div className="lk-cm-list">
              {items.map((c) => (
                <div key={c.id} className={`it ${sel?.id === c.id ? 'on' : ''}`}>
                  <button type="button" aria-expanded={phone ? sel?.id === c.id : undefined} onClick={() => setSelId(phone && sel?.id === c.id ? null : c.id)}>
                    <ChannelMark ch={c.channel} size={phone ? 24 : 22} label={COMMENT_CHANNELS[c.channel]} />
                    <span className="b">
                      <span className="h">
                        <b>{c.author ?? '익명'}</b>
                        <small>{mdt(c.writtenAt)}</small>
                      </span>
                      <span className="t">{c.body}</span>
                      {(c.reply.status !== 'none' || c.autoAt) && (
                        <span className="g">
                          {c.reply.status !== 'none' && (
                            <span className={`tag ${RTONE[c.reply.status]}`}>
                              {SNS_REPLY_STATUS[c.reply.status]}
                              {c.reply.auto ? ' · 자동' : ''}
                            </span>
                          )}
                          {c.autoAt && <span className="tag blu">{Date.parse(c.autoAt) <= Date.now() ? '자동 답글 다는 중' : `자동 답글 ${hm(c.autoAt)}`}</span>}
                        </span>
                      )}
                    </span>
                  </button>
                  {phone && sel?.id === c.id && (
                    <div className="lk-cm-in">
                      <ReplyPanel c={c} canWrite={canWrite} onSaved={update} onNext={next} inline />
                    </div>
                  )}
                </div>
              ))}
            </div>
            {!phone && sel && <ReplyPanel key={sel.id} c={sel} canWrite={canWrite} onSaved={update} onNext={next} />}
          </div>
        )}
      </Card>
      </div>
    </>
  );
}

function ReplyPanel({ c, canWrite, onSaved, onNext, inline }: { c: Comment; canWrite: boolean; onSaved: (c: Comment) => void; onNext: () => void; /** 휴대폰: 댓글 바로 아래에 펼칠 때는 댓글을 다시 쓰지 않는다 */ inline?: boolean }) {
  const [text, setText] = useState(c.reply.body ?? c.draft ?? '');
  const [busy, setBusy] = useState<'' | 'reply' | 'draft' | 'skip'>('');
  useEffect(() => {
    if (!text && c.draft) setText(c.draft);
  }, [c.draft]); // eslint-disable-line react-hooks/exhaustive-deps
  const act = async (k: 'reply' | 'draft' | 'skip' | 'unskip') => {
    setBusy(k === 'unskip' ? 'skip' : k);
    try {
      const r = await api<Comment>(`sns/comments/${c.id}/${k}`, { method: 'POST', body: k === 'reply' ? { body: text.trim() } : {} });
      onSaved(r);
      if (k === 'draft' && r.draft) setText(r.draft);
      if (k === 'reply') {
        if (r.reply.status === 'posted') {
          toast('답글을 달았어요.');
          onNext();
        } else if (r.reply.status === 'posting') {
          toast('맥미니가 스마트플레이스에 올리고 있어요. 1~2분 뒤 답글 등록으로 바뀌어요.');
          onNext();
        } else toast(`답글을 달지 못했어요. ${r.reply.error ?? ''}`);
      }
      if (k === 'skip') onNext();
    } catch (e) {
      err(e);
    } finally {
      setBusy('');
    }
  };
  const posted = c.reply.status === 'posted' || c.reply.status === 'posting';
  return (
    <div className="col" style={{ gap: 12 }}>
      <div className="row" style={{ gap: 10, alignItems: 'flex-start', padding: 10, border: '1px solid var(--line)', borderRadius: 12 }}>
        {c.post.thumb && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={c.post.thumb} alt="" style={{ width: 56, height: 56, objectFit: 'cover', borderRadius: 8, flex: 'none' }} />
        )}
        <div style={{ minWidth: 0, flex: 1 }}>
          <div className="xs mut">{c.channel === 'nv' ? '네이버 플레이스 방문자 리뷰' : `${COMMENT_CHANNELS[c.channel]} 게시물`}</div>
          <div className="xs" style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
            {c.post.caption || '(글 없음)'}
          </div>
          {c.post.url && (
            <a href={c.post.url} target="_blank" rel="noreferrer" className="xs">
              {c.channel === 'nv' ? '플레이스 리뷰 보기' : '게시물 열기'}
            </a>
          )}
        </div>
      </div>
      {!inline && (
      <div>
        <div className="xs mut">
          {c.author ?? '익명'} · {mdt(c.writtenAt)}
        </div>
        <div style={{ whiteSpace: 'pre-wrap', marginTop: 4 }}>{c.body}</div>
      </div>
      )}
      {posted ? (
        <div style={{ padding: 10, borderRadius: 12, background: 'rgba(62,207,142,.08)' }}>
          <div className="xs mut">{c.reply.status === 'posting' ? '맥미니가 올리는 중' : c.reply.at ? `${mdt(c.reply.at)} 답글` : '답글'}</div>
          <div className="sm" style={{ whiteSpace: 'pre-wrap', marginTop: 4 }}>
            {c.reply.body}
          </div>
        </div>
      ) : (
        <>
          <div>
            <div className="row" style={{ alignItems: 'center', marginBottom: 4 }}>
              <span className="sm">답글{c.draft && text === c.draft ? <span className="xs mut"> · AI 초안</span> : ''}</span>
              <span className="grow" />
              {canWrite && (
                <button className="btn sm ghost" disabled={!!busy} onClick={() => void act('draft')}>
                  {busy === 'draft' ? 'AI 가 쓰는 중' : c.draft ? '✨ AI 다시 쓰기' : '✨ AI 초안'}
                </button>
              )}
            </div>
            <textarea value={text} onChange={(e) => setText(e.target.value)} rows={4} maxLength={c.channel === 'th' ? 500 : 2000} placeholder="답글을 적어 주세요" disabled={!canWrite} />
            {c.reply.status === 'failed' && c.reply.error && <div className="xs red" style={{ marginTop: 4 }}>{c.reply.error}</div>}
          </div>
          {canWrite && (
            <div className="row" style={{ gap: 8 }}>
              {c.reply.status === 'skipped' ? (
                <button className="btn sm ghost" disabled={!!busy} onClick={() => void act('unskip')}>
                  답할 것으로 되돌리기
                </button>
              ) : (
                <button className="btn sm ghost" disabled={!!busy} onClick={() => void act('skip')}>
                  답 안 하고 넘기기
                </button>
              )}
              <span className="grow" />
              <button className="btn sm acc" disabled={!!busy || !text.trim()} onClick={() => void act('reply')}>
                {busy === 'reply' ? '다는 중' : `${COMMENT_CHANNELS[c.channel]}에 답글 달기`}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
