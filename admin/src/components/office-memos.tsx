'use client';

import { useCallback, useEffect, useState } from 'react';
import { MEMO_NO_FOLDER } from '@the-besir/shared';
import { Icon, toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { MEMO_TAG_TONE, OfficeMemoDialog, type OfMemo } from './office-memo-dialog';
import type { OfBase } from './office-lib';

const ALL = '*';
const DESK = '';

/** 회사 메모: 폴더로 정리하는 지식창고. 모두 함께 읽고, 고치는 건 쓴 사람과 대표 · 총괄 */
export function OfficeMemos({ base }: { base: OfBase }) {
  const [data, setData] = useState<{ folders: string[]; memos: OfMemo[] } | null>(null);
  const [q, setQ] = useState('');
  const [folder, setFolder] = useState<string>(ALL);
  const [write, setWrite] = useState<{ memo?: OfMemo; folder?: string | null } | null>(null);
  const [view, setView] = useState<OfMemo | null>(null);
  const [naming, setNaming] = useState<{ from?: string; name: string } | null>(null);
  const [drag, setDrag] = useState<OfMemo | null>(null);
  const [over, setOver] = useState<string | null>(null);

  const load = useCallback(() => {
    api<{ folders: string[]; memos: OfMemo[] }>(`office/memos${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ''}`)
      .then(setData)
      .catch((e: Error) => toast(e.message));
  }, [q]);
  useEffect(() => {
    const t = setTimeout(load, q ? 250 : 0);
    return () => clearTimeout(t);
  }, [load, q]);

  const memos = (data?.memos ?? []).filter((m) => folder === ALL || (m.folder ?? DESK) === folder);
  const count = (f: string) => (data?.memos ?? []).filter((m) => (m.folder ?? DESK) === f).length;

  const saveFolder = async () => {
    if (!naming) return;
    const name = naming.name.trim();
    if (!name) return toast('폴더 이름을 적어 주세요.');
    try {
      await api('office/memo-folders', { body: { name, from: naming.from } });
      toast(naming.from ? '폴더 이름을 바꿨어요.' : '폴더를 만들었어요.');
      if (naming.from && folder === naming.from) setFolder(name);
      setNaming(null);
      load();
    } catch (e) {
      toast((e as Error).message);
    }
  };
  const removeFolder = async (name: string) => {
    if (!confirm(`'${name}' 폴더를 지울까요? 안의 메모는 ${MEMO_NO_FOLDER}으로 나와요.`)) return;
    try {
      await api('office/memo-folders/remove', { body: { name } });
      toast('폴더를 지웠어요.');
      setFolder(ALL);
      load();
    } catch (e) {
      toast((e as Error).message);
    }
  };
  const move = async (m: OfMemo, to: string) => {
    if ((m.folder ?? DESK) === to) return;
    try {
      await api(`office/memos/${m.id}`, { method: 'PATCH', body: { folder: to || null } });
      toast(`${to || MEMO_NO_FOLDER}(으)로 옮겼어요.`);
      setView(null);
      load();
    } catch (e) {
      toast((e as Error).message);
    }
  };
  const remove = async (m: OfMemo) => {
    if (!confirm('이 메모를 지울까요? 지우면 되돌릴 수 없어요.')) return;
    try {
      await api(`office/memos/${m.id}`, { method: 'DELETE' });
      toast('메모를 지웠어요.');
      setView(null);
      load();
    } catch (e) {
      toast((e as Error).message);
    }
  };
  const pinHome = async (m: OfMemo) => {
    try {
      await api(`office/memos/${m.id}`, { method: 'PATCH', body: { homePinned: !m.homePinned } });
      toast(m.homePinned ? '홈 화면에서 내렸어요.' : '홈 화면에 고정했어요.');
      setView({ ...m, homePinned: !m.homePinned });
      load();
    } catch (e) {
      toast((e as Error).message);
    }
  };

  const dropProps = (f: string) => ({
    onDragOver: (e: React.DragEvent) => {
      if (!drag) return;
      e.preventDefault();
      if (over !== f) setOver(f);
    },
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      const m = drag;
      setDrag(null);
      setOver(null);
      if (m) void move(m, f);
    },
  });

  return (
    <div className="lk-of-memos">
      <div className="lk-of-head">
        <div>
          <h2>회사 메모</h2>
          <p className="sm mut">우리 회사의 노하우 · 아이디어를 폴더로 정리하는 지식창고예요. 모두 함께 읽고, 고치는 건 쓴 사람과 대표 · 총괄이 해요.</p>
        </div>
        <span className="grow" />
        <button type="button" className="btn sm" onClick={() => setNaming({ name: '' })}>
          <Icon name="folder" size={16} />
          폴더 만들기
        </button>
        <button type="button" className="btn sm acc" onClick={() => setWrite({ folder: folder === ALL ? null : folder || null })}>
          <Icon name="pen" size={16} />
          메모 쓰기
        </button>
      </div>

      <div className="lk-of-bar wrap">
        <span className="lk-of-search wide">
          <Icon name="search" size={16} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="제목 · 내용 찾기" aria-label="메모 찾기" />
        </span>
      </div>

      <div className="folders" role="group" aria-label="폴더">
        <button type="button" className={`fd ${folder === ALL ? 'on' : ''}`} onClick={() => setFolder(ALL)}>
          <Icon name="note" size={16} />
          전체
          <span className="n">{data?.memos.length ?? 0}</span>
        </button>
        <button type="button" className={`fd ${folder === DESK ? 'on' : ''} ${over === DESK ? 'over' : ''}`} onClick={() => setFolder(DESK)} {...dropProps(DESK)}>
          {MEMO_NO_FOLDER}
          <span className="n">{count(DESK)}</span>
        </button>
        {(data?.folders ?? []).map((f) => (
          <button key={f} type="button" className={`fd ${folder === f ? 'on' : ''} ${over === f ? 'over' : ''}`} onClick={() => setFolder(f)} {...dropProps(f)}>
            <Icon name="folder" size={16} />
            {f}
            <span className="n">{count(f)}</span>
          </button>
        ))}
        <button type="button" className="fd new" onClick={() => setNaming({ name: '' })}>
          <Icon name="plus" size={14} />새 폴더
        </button>
      </div>
      {folder !== ALL && folder !== DESK && base.me.exec && (
        <div className="row fact">
          <span className="sm mut">&lsquo;{folder}&rsquo; 폴더</span>
          <button type="button" className="btn xs ghost" onClick={() => setNaming({ from: folder, name: folder })}>
            이름 바꾸기
          </button>
          <button type="button" className="btn xs ghost dan" onClick={() => void removeFolder(folder)}>
            폴더 지우기
          </button>
        </div>
      )}
      {naming && (
        <div className="row naming">
          <input value={naming.name} maxLength={30} autoFocus placeholder="폴더 이름" aria-label="폴더 이름" onChange={(e) => setNaming({ ...naming, name: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && void saveFolder()} />
          <button type="button" className="btn sm on" onClick={() => void saveFolder()}>
            {naming.from ? '바꾸기' : '만들기'}
          </button>
          <button type="button" className="btn sm ghost" onClick={() => setNaming(null)}>
            그만두기
          </button>
        </div>
      )}

      {!data ? (
        <p className="empty">불러오는 중이에요…</p>
      ) : !memos.length ? (
        <div className="empty">
          <p>{q.trim() ? '찾는 메모가 없어요.' : folder === DESK ? `${MEMO_NO_FOLDER}에 놓인 메모가 없어요. 폴더에 안 담긴 메모가 여기에 보여요.` : '아직 메모가 없어요.'}</p>
          <button type="button" className="btn sm" onClick={() => setWrite({ folder: folder === ALL ? null : folder || null })}>
            <Icon name="plus" size={14} />새 메모
          </button>
        </div>
      ) : (
        <>
          <p className="xs mut only-wide">메모를 폴더 위로 끌어다 놓으면 그 폴더로 옮겨져요.</p>
          <div className="wall">
            {memos.map((m) => (
              <article
                key={m.id}
                className={drag?.id === m.id ? 'drag' : ''}
                draggable={m.canEdit}
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', m.id);
                  setDrag(m);
                }}
                onDragEnd={() => {
                  setDrag(null);
                  setOver(null);
                }}
              >
                <button type="button" onClick={() => setView(m)} aria-label={`${m.title ?? '메모'} 열기`}>
                  {m.photos[0]?.url && <img src={m.photos[0].url} alt="" loading="lazy" />}
                  {m.title && <b>{m.title}</b>}
                  {m.content && <p>{m.content}</p>}
                  <span className="ft">
                    <span className="xs mut">
                      {m.folder ? `${m.folder} · ` : ''}
                      {m.byName ?? ''} {m.updatedAt.slice(5, 10).replace('-', '/')}
                    </span>
                    {m.homePinned && <Icon name="home" size={14} />}
                    <span className={`tag ${MEMO_TAG_TONE[m.tag] ?? ''}`}>{m.tag}</span>
                  </span>
                </button>
              </article>
            ))}
          </div>
        </>
      )}

      {view && (
        <div className="modal show" onMouseDown={(e) => e.target === e.currentTarget && setView(null)}>
          <div className="box col lk-of-mview" role="dialog" aria-modal="true" aria-label="메모">
            <div className="row">
              <h2>{view.title || '메모'}</h2>
              <span className="grow" />
              <button type="button" className="btn sm ghost" onClick={() => setView(null)}>
                닫기
              </button>
            </div>
            <div className="row wrap">
              <span className={`tag ${MEMO_TAG_TONE[view.tag] ?? ''}`}>{view.tag}</span>
              <span className="xs mut">
                {view.folder ?? MEMO_NO_FOLDER} · {view.byName ?? ''} · {view.updatedAt.slice(0, 10).replaceAll('-', '.')}
              </span>
            </div>
            {view.content && <p className="ct">{view.content}</p>}
            {view.photos.length > 0 && (
              <div className="ph">
                {view.photos.map((p) => (
                  <a key={p.id} href={p.url ?? undefined} target="_blank" rel="noopener noreferrer">
                    {p.url && <img src={p.url} alt="" />}
                  </a>
                ))}
              </div>
            )}
            {view.canEdit ? (
              <div className="row wrap" data-guard-skip>
                <select className="pick" value={view.folder ?? DESK} onChange={(e) => void move(view, e.target.value)} aria-label="폴더 옮기기">
                  <option value={DESK}>{MEMO_NO_FOLDER} (폴더 없음)</option>
                  {data?.folders.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
                <button type="button" className={`btn sm ${view.homePinned ? 'on' : ''}`} aria-pressed={view.homePinned} onClick={() => void pinHome(view)}>
                  <Icon name="home" size={16} />홈 화면에 고정
                </button>
                <span className="grow" />
                <button type="button" className="btn sm dan" onClick={() => void remove(view)}>
                  <Icon name="trash" size={16} />
                  지우기
                </button>
                <button
                  type="button"
                  className="btn sm on"
                  onClick={() => {
                    setWrite({ memo: view });
                    setView(null);
                  }}
                >
                  <Icon name="pen" size={16} />
                  고치기
                </button>
              </div>
            ) : (
              <p className="xs mut">고치는 건 쓴 사람과 대표 · 총괄만 할 수 있어요.</p>
            )}
          </div>
        </div>
      )}
      {write && (
        <OfficeMemoDialog
          base={base}
          folders={data?.folders}
          mode="company"
          memo={write.memo}
          folder={write.folder}
          onClose={() => setWrite(null)}
          onSaved={() => {
            setWrite(null);
            load();
          }}
        />
      )}
    </div>
  );
}
