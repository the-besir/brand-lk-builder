'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  SNS_MAX_TEXT,
  SNS_PLATFORMS,
  SNS_PLATFORM_KEYS,
  SNS_STATUS,
  snsCaptionDraft,
  type SnsPlatform,
  type SnsStatusKey,
} from '@the-besir/shared';
import { Card, Empty, toast } from '@the-besir/ui';
import { api, useMe } from '@the-besir/web/client';
import { mdt } from '@/components/interior';

interface Post {
  id: string;
  project: { id: string; name: string } | null;
  platforms: SnsPlatform[];
  caption: string;
  photos: { id: string; url: string | null }[];
  status: SnsStatusKey;
  manual: boolean;
  links: Partial<Record<SnsPlatform, string | null>>;
  postedAt: string | null;
  executeAt: string | null;
  error: string | null;
  reason: string | null;
  createdAt: string;
}
interface Data {
  ready: Record<SnsPlatform, boolean>;
  posts: Post[];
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

const TONE: Record<SnsStatusKey, string> = {
  DRAFT: '',
  PENDING: 'yel',
  SCHEDULED: 'blu',
  POSTED: 'grn',
  FAILED: 'red',
  REJECTED: 'red',
};
const EDITABLE: SnsStatusKey[] = ['DRAFT', 'FAILED', 'REJECTED'];

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast('글을 복사했어요.');
  } catch {
    window.prompt('복사해서 쓰세요', text);
  }
}

/**
 * 인스타 · 스레드: 현장 사진으로 게시물을 만들고, 연결 화면에서 계정을 로그인으로 연결했으면 승인함을 거쳐 올리고,
 * 없으면 사진을 받아 글을 복사해 직접 올린 뒤 '올렸어요'로 표시한다.
 */
export default function InstaPage() {
  const { me } = useMe();
  const canWrite = me?.access.insta === 'WRITE';
  const [d, setD] = useState<Data | null>(null);
  const [edit, setEdit] = useState<Post | 'new' | null>(null);
  const [act, setAct] = useState<Post | null>(null);

  const reload = useCallback(() => {
    api<Data>('sns')
      .then(setD)
      .catch((e: Error) => toast(e.message));
  }, []);
  useEffect(reload, [reload]);

  const call = async (path: string, body: unknown, msg: string) => {
    try {
      await api(path, { method: 'POST', body });
      toast(msg);
      reload();
    } catch (e) {
      toast((e as Error).message);
    }
  };
  const remove = async (p: Post) => {
    if (
      !window.confirm(
        '이 게시물을 지울까요? (이미 올린 글은 인스타 · 스레드에서 따로 지워야 해요)',
      )
    )
      return;
    try {
      await api(`sns/${p.id}`, { method: 'DELETE' });
      toast('지웠어요.');
      reload();
    } catch (e) {
      toast((e as Error).message);
    }
  };

  if (!d)
    return (
      <Card title="인스타그램 · 스레드">
        <Empty>불러오는 중…</Empty>
      </Card>
    );
  const anyReady = SNS_PLATFORM_KEYS.some((k) => d.ready[k]);

  return (
    <div className="col" style={{ gap: 14 }}>
      <div className="note">
        {SNS_PLATFORM_KEYS.map((k) => (
          <span key={k} style={{ marginRight: 12 }}>
            {SNS_PLATFORMS[k]}{' '}
            <span className={`tag ${d.ready[k] ? 'grn' : ''}`}>
              {d.ready[k] ? '자동 게시 켜짐' : '직접 올리기'}
            </span>
          </span>
        ))}
        <div className="sm" style={{ marginTop: 6 }}>
          {anyReady
            ? '자동 게시가 켜진 곳은 승인함에서 승인되면(예약 시각이 되면) 바로 올라가요.'
            : '계정을 연결하기 전까지는, 게시물을 만들어 두고 사진을 받아 글을 복사해 직접 올린 뒤 “올렸어요”를 눌러 주세요.'}
          {SNS_PLATFORM_KEYS.some((k) => !d.ready[k]) && (
            <>
              {' '}
              <Link href="/conn">연결 화면에서 인스타 · 스레드 연결하기</Link>
            </>
          )}
        </div>
      </div>

      <Card
        title="게시물"
        right={
          canWrite && (
            <button className="btn sm acc" onClick={() => setEdit('new')}>
              + 새 게시물
            </button>
          )
        }
      >
        {d.posts.length === 0 ? (
          <Empty>
            아직 게시물이 없어요.
            <br />
            현장 관리에 올린 시공 사진으로 게시물을 만들 수 있어요.
          </Empty>
        ) : (
          <div className="col" style={{ gap: 0 }}>
            {d.posts.map((p) => (
              <div
                key={p.id}
                className="row"
                style={{
                  gap: 14,
                  padding: '14px 0',
                  borderBottom: '1px solid var(--line)',
                  alignItems: 'flex-start',
                }}
              >
                <div
                  style={{
                    position: 'relative',
                    width: 96,
                    height: 96,
                    flex: 'none',
                    borderRadius: 10,
                    overflow: 'hidden',
                    background: 'var(--line)',
                  }}
                >
                  {p.photos[0]?.url && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={p.photos[0].url}
                      alt=""
                      style={{
                        width: '100%',
                        height: '100%',
                        objectFit: 'cover',
                      }}
                    />
                  )}
                  {p.photos.length > 1 && (
                    <span
                      style={{
                        position: 'absolute',
                        right: 4,
                        top: 4,
                        fontSize: 11,
                        padding: '1px 6px',
                        borderRadius: 99,
                        background: 'rgba(0,0,0,.6)',
                        color: '#fff',
                      }}
                    >
                      {p.photos.length}장
                    </span>
                  )}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div
                    className="row wrap"
                    style={{ gap: 6, alignItems: 'center' }}
                  >
                    <span className={`tag ${TONE[p.status]}`}>
                      {SNS_STATUS[p.status]}
                    </span>
                    {p.platforms.map((k) => (
                      <span key={k} className="xs mut">
                        {SNS_PLATFORMS[k]}
                      </span>
                    ))}
                    {p.project && (
                      <span className="xs mut">· {p.project.name}</span>
                    )}
                    <span className="xs mut" style={{ marginLeft: 'auto' }}>
                      {p.status === 'POSTED' && p.postedAt
                        ? `${mdt(p.postedAt)} 올림${p.manual ? ' (직접)' : ''}`
                        : p.status === 'SCHEDULED' && p.executeAt
                          ? `${mdt(p.executeAt)} 예약`
                          : `${mdt(p.createdAt)} 작성`}
                    </span>
                  </div>
                  <div
                    className="sm"
                    style={{
                      whiteSpace: 'pre-wrap',
                      marginTop: 6,
                      display: '-webkit-box',
                      WebkitLineClamp: 3,
                      WebkitBoxOrient: 'vertical',
                      overflow: 'hidden',
                    }}
                  >
                    {p.caption}
                  </div>
                  {(p.error || p.reason) && (
                    <div className="xs red" style={{ marginTop: 4 }}>
                      {p.error ?? p.reason}
                    </div>
                  )}
                  {Object.entries(p.links).some(([, v]) => v) && (
                    <div className="xs" style={{ marginTop: 4 }}>
                      {Object.entries(p.links).map(([k, v]) =>
                        v ? (
                          <a
                            key={k}
                            href={v}
                            target="_blank"
                            rel="noreferrer"
                            style={{ marginRight: 10 }}
                          >
                            {SNS_PLATFORMS[k as SnsPlatform]}에서 보기
                          </a>
                        ) : null,
                      )}
                    </div>
                  )}
                  {canWrite && (
                    <div className="row wrap" style={{ gap: 6, marginTop: 8 }}>
                      {EDITABLE.includes(p.status) && (
                        <>
                          <button className="btn sm" onClick={() => setEdit(p)}>
                            고치기
                          </button>
                          {p.platforms.every((k) => d.ready[k]) && (
                            <button
                              className="btn sm acc"
                              onClick={() => setAct(p)}
                            >
                              승인 요청
                            </button>
                          )}
                        </>
                      )}
                      {(p.status === 'PENDING' || p.status === 'SCHEDULED') && (
                        <button
                          className="btn sm ghost"
                          onClick={() =>
                            void call(
                              `sns/${p.id}/withdraw`,
                              {},
                              '요청을 거뒀어요.',
                            )
                          }
                        >
                          요청 거두기
                        </button>
                      )}
                      {p.status !== 'POSTED' &&
                        p.status !== 'PENDING' &&
                        p.status !== 'SCHEDULED' && (
                          <button
                            className="btn sm ghost"
                            onClick={() =>
                              setAct({ ...p, status: 'DRAFT', manual: true })
                            }
                          >
                            직접 올리기
                          </button>
                        )}
                      {p.status !== 'PENDING' && p.status !== 'SCHEDULED' && (
                        <button
                          className="btn sm dan"
                          onClick={() => void remove(p)}
                        >
                          지우기
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {edit && (
        <EditDialog
          post={edit === 'new' ? null : edit}
          onClose={() => setEdit(null)}
          onSaved={() => {
            setEdit(null);
            reload();
          }}
        />
      )}
      {act && act.manual && act.status === 'DRAFT' ? (
        <ManualDialog
          post={act}
          onClose={() => setAct(null)}
          onDone={(links) => {
            setAct(null);
            void call(`sns/${act.id}/posted`, links, '올린 것으로 표시했어요.');
          }}
        />
      ) : act ? (
        <RequestDialog
          post={act}
          onClose={() => setAct(null)}
          onDone={(executeAt) => {
            setAct(null);
            void call(
              `sns/${act.id}/request`,
              { executeAt },
              '승인함에 올렸어요.',
            );
          }}
        />
      ) : null}
    </div>
  );
}

/** 새 게시물 · 고치기: 현장 → 사진 고르기(순서대로, 10장) → 올릴 곳 → 글 */
function EditDialog({
  post,
  onClose,
  onSaved,
}: {
  post: Post | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [projects, setProjects] = useState<Proj[]>([]);
  const [pid, setPid] = useState(post?.project?.id ?? '');
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [picked, setPicked] = useState<string[]>(
    post?.photos.map((p) => p.id) ?? [],
  );
  const [platforms, setPlatforms] = useState<SnsPlatform[]>(
    post?.platforms ?? ['instagram'],
  );
  const [caption, setCaption] = useState(post?.caption ?? '');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<Proj[]>('sns/projects')
      .then(setProjects)
      .catch((e: Error) => toast(e.message));
  }, []);
  useEffect(() => {
    if (!pid) return setPhotos([]);
    api<Photo[]>(`sns/projects/${pid}/photos`)
      .then(setPhotos)
      .catch((e: Error) => toast(e.message));
  }, [pid]);

  const proj = projects.find((p) => p.id === pid);
  const limit = Math.min(...platforms.map((k) => SNS_MAX_TEXT[k]));
  const toggle = (id: string) =>
    setPicked((xs) =>
      xs.includes(id)
        ? xs.filter((x) => x !== id)
        : xs.length >= 10
          ? (toast('사진은 10장까지예요.'), xs)
          : [...xs, id],
    );
  const draft = () => {
    const trades = picked
      .map((id) => photos.find((p) => p.id === id)?.trade)
      .filter((x): x is string => !!x);
    if (caption.trim() && !window.confirm('지금 글을 초안으로 바꿀까요?'))
      return;
    setCaption(
      snsCaptionDraft({ place: proj?.place, pyeong: proj?.areaPyeong, trades }),
    );
  };
  const byTrade = useMemo(() => {
    const m = new Map<string, Photo[]>();
    for (const p of photos)
      m.set(p.trade ?? '기타', [...(m.get(p.trade ?? '기타') ?? []), p]);
    return [...m.entries()];
  }, [photos]);

  const save = async () => {
    if (!picked.length) return toast('사진을 한 장 이상 골라 주세요.');
    if (!platforms.length) return toast('올릴 곳을 골라 주세요.');
    if (!caption.trim()) return toast('글을 적어 주세요.');
    setBusy(true);
    try {
      const body = { platforms, caption: caption.trim(), photoIds: picked };
      if (post) await api(`sns/${post.id}`, { method: 'PATCH', body });
      else
        await api('sns', {
          method: 'POST',
          body: { ...body, projectId: pid || undefined },
        });
      toast('저장했어요.');
      onSaved();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="modal show"
      onMouseDown={(ev) => ev.target === ev.currentTarget && onClose()}
    >
      <div className="box wide col" style={{ gap: 12 }}>
        <h2 style={{ margin: 0 }}>{post ? '게시물 고치기' : '새 게시물'}</h2>
        <label className="sm">
          현장
          <select
            value={pid}
            onChange={(e) => (setPid(e.target.value), setPicked([]))}
            disabled={!!post}
          >
            <option value="">고르기</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} (사진 {p.photos})
              </option>
            ))}
          </select>
        </label>
        {pid && (
          <div>
            <div className="sm" style={{ marginBottom: 6 }}>
              사진 고르기{' '}
              <span className="mut">
                · 누른 순서대로 올라가요 ({picked.length}/10)
              </span>
            </div>
            {photos.length === 0 ? (
              <div className="sm mut">이 현장에 사진이 없어요.</div>
            ) : (
              <div
                className="col"
                style={{ gap: 8, maxHeight: 300, overflowY: 'auto' }}
              >
                {byTrade.map(([trade, ps]) => (
                  <div key={trade}>
                    <div className="xs mut" style={{ marginBottom: 4 }}>
                      {trade}
                    </div>
                    <div className="row wrap" style={{ gap: 6 }}>
                      {ps.map((p) => {
                        const n = picked.indexOf(p.id);
                        return (
                          <button
                            key={p.id}
                            onClick={() => toggle(p.id)}
                            title={p.name}
                            style={{
                              position: 'relative',
                              width: 84,
                              height: 84,
                              padding: 0,
                              borderRadius: 8,
                              overflow: 'hidden',
                              border:
                                n >= 0
                                  ? '3px solid var(--acc, #b5651d)'
                                  : '1px solid var(--line)',
                              background: 'var(--line)',
                            }}
                          >
                            {p.url && (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={p.url}
                                alt=""
                                style={{
                                  width: '100%',
                                  height: '100%',
                                  objectFit: 'cover',
                                }}
                              />
                            )}
                            {n >= 0 && (
                              <span
                                style={{
                                  position: 'absolute',
                                  left: 4,
                                  top: 4,
                                  width: 20,
                                  height: 20,
                                  borderRadius: 99,
                                  background: 'var(--acc, #b5651d)',
                                  color: '#fff',
                                  fontSize: 12,
                                  lineHeight: '20px',
                                }}
                              >
                                {n + 1}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
        <div className="row" style={{ gap: 14 }}>
          {SNS_PLATFORM_KEYS.map((k) => (
            <label
              key={k}
              className="sm row"
              style={{ gap: 6, alignItems: 'center' }}
            >
              <input
                type="checkbox"
                style={{ width: 16, height: 16 }}
                checked={platforms.includes(k)}
                onChange={(e) =>
                  setPlatforms((xs) =>
                    e.target.checked ? [...xs, k] : xs.filter((x) => x !== k),
                  )
                }
              />
              {SNS_PLATFORMS[k]}
            </label>
          ))}
        </div>
        <div>
          <div
            className="row"
            style={{
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: 4,
            }}
          >
            <span className="sm">
              글{' '}
              <span className={caption.length > limit ? 'red' : 'mut'}>
                ({caption.length.toLocaleString()} / {limit.toLocaleString()}자)
              </span>
            </span>
            <button className="btn sm ghost" onClick={draft} disabled={!pid}>
              초안 만들기
            </button>
          </div>
          <textarea
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            rows={9}
            maxLength={2200}
          />
          <div className="xs mut" style={{ marginTop: 4 }}>
            고객 이름 · 동 · 호수가 글이나 사진에 나오지 않게 확인해 주세요.
          </div>
        </div>
        <div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}>
          <button className="btn ghost" onClick={onClose}>
            닫기
          </button>
          <button
            className="btn acc"
            disabled={busy}
            onClick={() => void save()}
          >
            저장
          </button>
        </div>
      </div>
    </div>
  );
}

/** 승인 요청 (바로 또는 예약) */
function RequestDialog({
  post,
  onClose,
  onDone,
}: {
  post: Post;
  onClose: () => void;
  onDone: (executeAt: string | null) => void;
}) {
  const [at, setAt] = useState('');
  return (
    <div
      className="modal show"
      onMouseDown={(ev) => ev.target === ev.currentTarget && onClose()}
    >
      <div className="box col" style={{ gap: 12 }}>
        <h2 style={{ margin: 0 }}>승인 요청</h2>
        <div className="sm">
          {post.platforms.map((k) => SNS_PLATFORMS[k]).join(' · ')}에 사진{' '}
          {post.photos.length}장으로 올려요. 승인 권한자가 승인함에서 승인하면
          올라가요.
        </div>
        <label className="sm">
          예약 (비우면 승인되는 대로)
          <input
            type="datetime-local"
            value={at}
            onChange={(e) => setAt(e.target.value)}
          />
        </label>
        <div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}>
          <button className="btn ghost" onClick={onClose}>
            닫기
          </button>
          <button
            className="btn acc"
            onClick={() => onDone(at ? new Date(at).toISOString() : null)}
          >
            승인함에 올리기
          </button>
        </div>
      </div>
    </div>
  );
}

/** 직접 올리기: 사진 열어 받기 · 글 복사 → 올렸어요 (링크는 선택) */
function ManualDialog({
  post,
  onClose,
  onDone,
}: {
  post: Post;
  onClose: () => void;
  onDone: (links: Partial<Record<SnsPlatform, string>>) => void;
}) {
  const [links, setLinks] = useState<Partial<Record<SnsPlatform, string>>>({});
  const done = () => {
    const bad = Object.values(links).find((v) => v && !/^https?:\/\//.test(v));
    if (bad) return toast('링크는 https:// 로 시작하게 넣어 주세요.');
    onDone(Object.fromEntries(Object.entries(links).filter(([, v]) => v)));
  };
  return (
    <div
      className="modal show"
      onMouseDown={(ev) => ev.target === ev.currentTarget && onClose()}
    >
      <div className="box wide col" style={{ gap: 12 }}>
        <h2 style={{ margin: 0 }}>직접 올리기</h2>
        <div className="sm">
          1. 사진을 눌러 열고 길게 눌러(또는 오른쪽 클릭) 저장해요. 순서대로
          올려 주세요.
          <br />
          2. 글을 복사해 붙여 넣어요.
          <br />
          3. 다 올렸으면 아래 &lsquo;올렸어요&rsquo;를 눌러요.
        </div>
        <div className="row wrap" style={{ gap: 6 }}>
          {post.photos.map((p, i) =>
            p.url ? (
              <a
                key={p.id}
                href={p.url}
                target="_blank"
                rel="noreferrer"
                style={{
                  position: 'relative',
                  width: 84,
                  height: 84,
                  borderRadius: 8,
                  overflow: 'hidden',
                  display: 'block',
                }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={p.url}
                  alt=""
                  style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                />
                <span
                  style={{
                    position: 'absolute',
                    left: 4,
                    top: 4,
                    width: 20,
                    height: 20,
                    borderRadius: 99,
                    background: 'rgba(0,0,0,.6)',
                    color: '#fff',
                    fontSize: 12,
                    textAlign: 'center',
                    lineHeight: '20px',
                  }}
                >
                  {i + 1}
                </span>
              </a>
            ) : null,
          )}
        </div>
        <div>
          <div
            className="row"
            style={{
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: 4,
            }}
          >
            <span className="sm">글</span>
            <button className="btn sm" onClick={() => void copy(post.caption)}>
              글 복사
            </button>
          </div>
          <pre
            className="sm"
            style={{
              whiteSpace: 'pre-wrap',
              margin: 0,
              fontFamily: 'inherit',
              padding: 12,
              borderRadius: 10,
              border: '1px solid var(--line)',
              maxHeight: 180,
              overflowY: 'auto',
            }}
          >
            {post.caption}
          </pre>
        </div>
        {post.platforms.map((k) => (
          <label key={k} className="sm">
            {SNS_PLATFORMS[k]} 게시물 링크 (선택)
            <input
              value={links[k] ?? ''}
              onChange={(e) =>
                setLinks({ ...links, [k]: e.target.value.trim() })
              }
              placeholder="https://"
            />
          </label>
        ))}
        <div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}>
          <button className="btn ghost" onClick={onClose}>
            닫기
          </button>
          <button className="btn acc" onClick={done}>
            올렸어요
          </button>
        </div>
      </div>
    </div>
  );
}
