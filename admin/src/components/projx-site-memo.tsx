'use client';

import { useCallback, useEffect, useState } from 'react';
import { MEMO_TAGS, MEMO_TAG_HINT } from '@the-besir/shared';
import { Card, Empty, Icon, toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { uploadPhoto } from './interior';
import { Confirm, Lightbox, Modal, PhotoAdd, Thumb, ago, copyText, type Picked, type Px, type PxDetail, type Shot } from './projx-kit';
import { ProjectPick } from './projx-site';

/** 현장 메모 탭과, 다른 화면이 부르는 메모 창(현장 메모 / 회사 메모) */

export interface MemoV {
  id: string;
  projectId: string | null;
  tag: string;
  title: string | null;
  content: string;
  fileIds: string[];
  pinned: boolean;
  folder: string | null;
  homePinned: boolean;
  byName: string | null;
  createdAt: string;
  photos: { fileId: string; url: string | null }[];
}
type Tag = (typeof MEMO_TAGS)[number];

/** 메모 적는 칸. 현장 메모는 태그를 고르고, 회사 메모는 폴더 · 홈 고정을 정한다 */
function MemoFields({
  company,
  tag,
  setTag,
  title,
  setTitle,
  content,
  setContent,
  photos,
  setPhotos,
  folder,
  setFolder,
  home,
  setHome,
}: {
  company: boolean;
  tag: Tag;
  setTag: (t: Tag) => void;
  title: string;
  setTitle: (v: string) => void;
  content: string;
  setContent: (v: string) => void;
  photos: Picked[];
  setPhotos: (v: Picked[]) => void;
  folder: string;
  setFolder: (v: string) => void;
  home: boolean;
  setHome: (v: boolean) => void;
}) {
  const h = MEMO_TAG_HINT[tag];
  const [folders, setFolders] = useState<string[]>([]);
  const [fresh, setFresh] = useState(false);
  useEffect(() => {
    if (company)
      api<{ folders: string[] }>('office/memos')
        .then((r) => setFolders(r.folders))
        .catch(() => setFresh(true));
  }, [company]);
  /** 내용에 이미지를 붙여 넣으면 사진으로 붙는다 */
  const paste = async (files: File[]) => {
    const out = [...photos];
    for (const f of files.slice(0, 30 - photos.length)) {
      try {
        if (f.size > 15 * 1024 * 1024) throw new Error('사진 한 장은 15MB 까지 올릴 수 있어요.');
        out.push({ fileId: await uploadPhoto(f), url: URL.createObjectURL(f) });
      } catch (e) {
        toast((e as Error).message);
      }
    }
    if (out.length > photos.length) {
      setPhotos(out);
      toast('사진을 붙였어요.');
    }
  };
  return (
    <div className="fg">
      {!company && (
        <div>
          <label>태그</label>
          <div className="lk-chips" role="radiogroup" aria-label="메모 태그">
            {MEMO_TAGS.map((t) => (
              <button key={t} type="button" role="radio" aria-checked={tag === t} className={`chip ${tag === t ? 'on' : ''}`} onClick={() => setTag(t)}>
                {t}
              </button>
            ))}
          </div>
          {h && (
            <p className="lk-st-hint">
              <b>{h.use}</b>
              <span>예) {h.eg.join(' / ')}</span>
            </p>
          )}
        </div>
      )}
      {company && (
        <div>
          <label htmlFor="lk-st-mfolder">폴더</label>
          {fresh ? (
            <div className="row">
              <input id="lk-st-mfolder" className="grow" value={folder} onChange={(e) => setFolder(e.target.value)} placeholder="새 폴더 이름" maxLength={40} />
              {folders.length > 0 && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    setFresh(false);
                    setFolder('');
                  }}
                >
                  있는 폴더에서
                </button>
              )}
            </div>
          ) : (
            <select
              id="lk-st-mfolder"
              value={folder}
              onChange={(e) => {
                if (e.target.value !== '+') return setFolder(e.target.value);
                setFolder('');
                setFresh(true);
              }}
            >
              <option value="">폴더 없음</option>
              {[...new Set([...folders, ...(folder ? [folder] : [])])].map((x) => (
                <option key={x}>{x}</option>
              ))}
              <option value="+">새 폴더 만들기…</option>
            </select>
          )}
        </div>
      )}
      <div>
        <label htmlFor="lk-st-mtitle">제목</label>
        <input id="lk-st-mtitle" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="비워도 돼요" maxLength={100} />
      </div>
      <div>
        <label htmlFor="lk-st-mcontent">내용</label>
        <textarea
          id="lk-st-mcontent"
          rows={5}
          value={content}
          onChange={(e) => setContent(e.target.value)}
          onPaste={(e) => {
            const fs = [...e.clipboardData.files].filter((x) => x.type.startsWith('image/'));
            if (!fs.length) return;
            e.preventDefault();
            void paste(fs);
          }}
          placeholder={tag === '진행상황' && !company ? '첫 줄이 현장 정보 카드와 목록 카드에 바로 보여요.' : '적어 둘 내용'} maxLength={8000} />
      </div>
      <div>
        <label>사진</label>
        <PhotoAdd value={photos} onChange={setPhotos} max={30} />
      </div>
      {company && (
        <label className="lk-st-open">
          <input type="checkbox" checked={home} onChange={(e) => setHome(e.target.checked)} />
          <span>
            <b>홈에 보이기</b>
            <span className="sm mut">끄면 메모함에서만 보여요.</span>
          </span>
        </label>
      )}
    </div>
  );
}

function useMemoForm(memo?: MemoV) {
  const [tag, setTag] = useState<Tag>((MEMO_TAGS as readonly string[]).includes(memo?.tag ?? '') ? (memo!.tag as Tag) : '기타');
  const [title, setTitle] = useState(memo?.title ?? '');
  const [content, setContent] = useState(memo?.content ?? '');
  const [photos, setPhotos] = useState<Picked[]>(memo?.photos.map((x) => ({ fileId: x.fileId, url: x.url ?? '' })) ?? []);
  const [folder, setFolder] = useState(memo?.folder ?? '');
  const [home, setHome] = useState(memo?.homePinned ?? true);
  return { tag, setTag, title, setTitle, content, setContent, photos, setPhotos, folder, setFolder, home, setHome };
}

/** 현장 메모 쓰기 · 고치기 */
function MemoEditDialog({ projectId, memo, onClose, onSaved }: { projectId: string; memo?: MemoV; onClose: () => void; onSaved: () => void }) {
  const f = useMemoForm(memo);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!f.content.trim() && !f.photos.length) return toast('메모 내용을 적어 주세요.');
    setBusy(true);
    try {
      const body = { tag: f.tag, title: f.title || null, content: f.content, fileIds: f.photos.map((x) => x.fileId) };
      if (memo) await api(`projx/memos/${memo.id}`, { method: 'PATCH', body });
      else await api('projx/memos', { method: 'POST', body: { ...body, projectId } });
      toast(memo ? '메모를 고쳤어요.' : '메모를 남겼어요.');
      onSaved();
      onClose();
    } catch (e) {
      toast((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <Modal
      title={memo ? '메모 고치기' : '메모 쓰기'}
      onClose={onClose}
      foot={
        <>
          <button className="btn" onClick={onClose}>
            취소
          </button>
          <button className="btn acc" disabled={busy || (!f.content.trim() && !f.photos.length)} onClick={save}>
            저장
          </button>
        </>
      }
    >
      <MemoFields company={false} {...f} />
    </Modal>
  );
}

export function MemoTab({ p, canWrite, onChanged }: { p: PxDetail; canWrite: boolean; onChanged?: () => void }) {
  const [rows, setRows] = useState<MemoV[] | null>(null);
  const [q, setQ] = useState('');
  const [tag, setTag] = useState('');
  const [edit, setEdit] = useState<MemoV | 'new' | null>(null);
  const [del, setDel] = useState<MemoV | null>(null);
  const [view, setView] = useState<MemoV | null>(null);
  const [light, setLight] = useState<{ items: Shot[]; i: number } | null>(null);

  const reload = useCallback(() => {
    api<MemoV[]>(`projx/memos?projectId=${p.id}${q.trim() ? `&q=${encodeURIComponent(q.trim())}` : ''}`)
      .then(setRows)
      .catch((e: Error) => toast(e.message));
  }, [p.id, q]);
  useEffect(() => {
    const t = setTimeout(reload, q ? 250 : 0);
    return () => clearTimeout(t);
  }, [reload, q]);

  const all = rows ?? [];
  const shown = tag ? all.filter((m) => m.tag === tag) : all;
  const saved = () => {
    reload();
    onChanged?.();
  };
  const pin = async (m: MemoV) => {
    try {
      await api(`projx/memos/${m.id}`, { method: 'PATCH', body: { pinned: !m.pinned } });
      toast(m.pinned ? '고정을 풀었어요.' : '맨 위에 고정했어요.');
      reload();
    } catch (e) {
      toast((e as Error).message);
    }
  };

  return (
    <div className="lk-st">
      <div className="lk-bar">
        <h3 className="lk-sec">
          메모 <span className="n">{all.length}개</span>
        </h3>
        <div className="lk-find">
          <Icon name="search" size={16} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="제목 · 내용으로 찾기" aria-label="메모 찾기" />
        </div>
        <span className="grow" />
        {canWrite && (
          <button className="btn sm acc" onClick={() => setEdit('new')}>
            <Icon name="plus" size={16} />
            메모 쓰기
          </button>
        )}
      </div>
      <div className="lk-chips" role="group" aria-label="태그로 거르기">
        <button className={`chip ${tag === '' ? 'on' : ''}`} onClick={() => setTag('')}>
          전체
        </button>
        {MEMO_TAGS.map((t) => {
          const n = all.filter((m) => m.tag === t).length;
          return (
            <button key={t} className={`chip ${tag === t ? 'on' : ''}`} onClick={() => setTag(t)}>
              {t}
              {n > 0 && <i className="lk-st-cnt">{n}</i>}
            </button>
          );
        })}
      </div>

      {!rows ? (
        <Card>
          <Empty>불러오는 중…</Empty>
        </Card>
      ) : shown.length === 0 ? (
        <div className="lk-st-none">
          <Icon name="note" size={24} />
          <b>{q.trim() || tag ? '찾는 메모가 없어요' : '아직 메모가 없어요'}</b>
          <p>
            {tag && MEMO_TAG_HINT[tag]
              ? `${tag}: ${MEMO_TAG_HINT[tag].use}`
              : "치수 · 주차 · 발주할 자재처럼 흩어지기 쉬운 것을 태그로 나눠 적어 두세요. '진행상황' 메모는 현장 상황 한 줄로 올라가요."}
          </p>
        </div>
      ) : (
        <div className="lk-st-memos">
          {shown.map((m) => (
            <article key={m.id} className={`lk-st-memo ${m.pinned ? 'pin' : ''}`}>
              <div className="top">
                <span className={`tag ${m.tag === '진행상황' ? 'acc' : ''}`}>{m.tag}</span>
                {m.pinned && (
                  <span className="sm mut pinned">
                    <Icon name="pin" size={14} />
                    고정
                  </span>
                )}
                <span className="grow" />
                <span className="sm mut">{[m.byName, ago(m.createdAt)].filter(Boolean).join(' · ')}</span>
              </div>
              <button className="view" aria-label="메모 열기" onClick={() => setView(m)}>
                {m.title && <h4>{m.title}</h4>}
                {m.content && <p className="txt">{m.content}</p>}
              </button>
              {m.photos.length > 0 && (
                <div className="lk-st-grid">
                  {m.photos.map((ph, i) => (
                    <Thumb key={ph.fileId} url={ph.url} onClick={() => setLight({ items: m.photos.map((x) => ({ url: x.url, caption: m.title ?? m.tag })), i })} />
                  ))}
                </div>
              )}
              <div className="foot">
                {canWrite && (
                  <button className="btn xs" onClick={() => pin(m)} aria-pressed={m.pinned}>
                    <Icon name="pin" size={14} />
                    {m.pinned ? '고정 풀기' : '고정'}
                  </button>
                )}
                <button className="btn xs" onClick={() => copyText([m.title, m.content].filter(Boolean).join('\n'), '메모를 복사했어요.')}>
                  <Icon name="copy" size={14} />
                  복사
                </button>
                <span className="grow" />
                {canWrite && (
                  <>
                    <button className="btn xs" onClick={() => setEdit(m)}>
                      고치기
                    </button>
                    <button className="btn xs" onClick={() => setDel(m)}>
                      삭제
                    </button>
                  </>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      {view && (
        <Modal
          title={view.title || view.tag}
          onClose={() => setView(null)}
          foot={
            <>
              <button className="btn" onClick={() => copyText([view.title, view.content].filter(Boolean).join('\n'), '메모를 복사했어요.')}>
                <Icon name="copy" size={16} />
                복사
              </button>
              {canWrite && (
                <button
                  className="btn on"
                  onClick={() => {
                    setEdit(view);
                    setView(null);
                  }}
                >
                  고치기
                </button>
              )}
            </>
          }
        >
          <div className="lk-st-view">
            <span className="sm mut">{[view.tag, view.byName, ago(view.createdAt)].filter(Boolean).join(' · ')}</span>
            {view.content && <p>{view.content}</p>}
            {view.photos.length > 0 && (
              <div className="lk-st-grid">
                {view.photos.map((ph, i) => (
                  <Thumb key={ph.fileId} url={ph.url} onClick={() => setLight({ items: view.photos.map((x) => ({ url: x.url, caption: view.title ?? view.tag })), i })} />
                ))}
              </div>
            )}
          </div>
        </Modal>
      )}
      {edit && <MemoEditDialog projectId={p.id} memo={edit === 'new' ? undefined : edit} onClose={() => setEdit(null)} onSaved={saved} />}
      {del && (
        <Confirm
          title="이 메모를 지울까요?"
          body="지우면 되돌릴 수 없어요. 붙인 사진도 같이 지워져요."
          yes="삭제"
          danger
          onClose={() => setDel(null)}
          onYes={async () => {
            await api(`projx/memos/${del.id}`, { method: 'DELETE' });
            toast('메모를 지웠어요.');
            reload();
          }}
        />
      )}
      {light && <Lightbox items={light.items} index={light.i} onIndex={(i) => setLight({ ...light, i })} onClose={() => setLight(null)} />}
    </div>
  );
}

/** 홈 · 일정 등 다른 화면이 부르는 메모 창. 현장 메모는 현장을 안 주면 창 안에서 고른다 */
export function MemoDialog({ projectId, onClose, onSaved }: { projectId?: string; onClose: () => void; onSaved?: () => void }) {
  const [mode, setMode] = useState<'site' | 'company'>('site');
  const [pid, setPid] = useState(projectId ?? '');
  const [picked, setPicked] = useState<Px | null>(null);
  const f = useMemoForm();
  const [busy, setBusy] = useState(false);
  const company = mode === 'company';

  const save = async () => {
    if (!company && !pid) return toast('어느 현장의 메모인지 골라 주세요.');
    if (!f.content.trim() && !f.photos.length) return toast('메모 내용을 적어 주세요.');
    setBusy(true);
    try {
      const base = { title: f.title || null, content: f.content, fileIds: f.photos.map((x) => x.fileId) };
      await api('projx/memos', {
        method: 'POST',
        body: company ? { ...base, projectId: null, tag: '기타', folder: f.folder || null, homePinned: f.home } : { ...base, projectId: pid, tag: f.tag },
      });
      toast('메모를 남겼어요.');
      onSaved?.();
      onClose();
    } catch (e) {
      toast((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <Modal
      title="메모 쓰기"
      onClose={onClose}
      foot={
        <>
          <button className="btn" onClick={onClose}>
            취소
          </button>
          <button className="btn acc" disabled={busy || (!f.content.trim() && !f.photos.length)} onClick={save}>
            저장
          </button>
        </>
      }
    >
      <div className="seg lk-st-mseg" role="tablist" data-guard-skip>
        <button role="tab" aria-selected={!company} className={!company ? 'on' : ''} onClick={() => setMode('site')}>
          현장 메모
        </button>
        <button role="tab" aria-selected={company} className={company ? 'on' : ''} onClick={() => setMode('company')}>
          회사 메모
        </button>
      </div>
      {!company && !projectId && (
        <div className="lk-st-mpick">
          {picked ? (
            <div className="row">
              <b>{picked.name}</b>
              <span className="grow" />
              <button
                className="btn xs"
                data-guard-skip
                onClick={() => {
                  setPicked(null);
                  setPid('');
                }}
              >
                다른 현장
              </button>
            </div>
          ) : (
            <ProjectPick
              value={pid}
              onPick={(r) => {
                setPicked(r);
                setPid(r.id);
              }}
            />
          )}
        </div>
      )}
      {(company || pid) && <MemoFields company={company} {...f} />}
    </Modal>
  );
}
