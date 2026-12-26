'use client';

import { useEffect, useRef, useState } from 'react';
import { MEMO_NO_FOLDER, MEMO_TAGS } from '@the-besir/shared';
import { Icon, toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { uploadPhoto } from './interior';
import { projectLabel, useOfficeBase, type OfBase } from './office-lib';

export interface OfMemo {
  id: string;
  tag: string;
  title: string | null;
  content: string;
  folder: string | null;
  pinned: boolean;
  homePinned: boolean;
  photos: { id: string; url: string | null }[];
  fileIds: string[];
  by: string | null;
  byName: string | null;
  canEdit: boolean;
  createdAt: string;
  updatedAt: string;
}

/** 메모 태그 색 (옅은 바탕 알약) */
export const MEMO_TAG_TONE: Record<string, string> = {
  공사내용: 'acc',
  현장환경: 'grn',
  자재발주: 'yel',
  피드백: 'red',
  진행상황: 'blu',
  기타: '',
};

/**
 * 새 메모 창 (사무실 ▸ 회사 메모 · 홈의 ＋ 메모 · 빠른 추가가 같이 쓴다).
 * - 맨 위에서 [현장 메모] / [회사 메모]를 고른다. 고칠 때(memo 를 주면)는 회사 메모만.
 * - base · folders 를 주지 않으면 스스로 불러온다.
 */
export interface OfficeMemoDialogProps {
  base?: OfBase | null;
  /** 회사 메모 폴더 목록 */
  folders?: string[];
  /** 처음 고른 쪽. 기본은 현장 메모 */
  mode?: 'site' | 'company';
  /** 처음 고른 현장 · 폴더 */
  projectId?: string;
  folder?: string | null;
  /** 고칠 회사 메모 */
  memo?: OfMemo;
  onClose: () => void;
  onSaved: (r: { projectId: string | null }) => void;
}

export function OfficeMemoDialog({ base: given, folders: givenFolders, mode = 'site', projectId: pid0 = '', folder: folder0 = null, memo, onClose, onSaved }: OfficeMemoDialogProps) {
  const own = useOfficeBase();
  const base = given ?? own.base;
  const [kind, setKind] = useState<'site' | 'company'>(memo ? 'company' : mode);
  const [projectId, setProjectId] = useState(pid0);
  const [folders, setFolders] = useState<string[] | null>(givenFolders ?? null);
  const [folder, setFolder] = useState(memo?.folder ?? folder0 ?? '');
  const [homePinned, setHomePinned] = useState(memo?.homePinned ?? true);
  const [tag, setTag] = useState(memo?.tag ?? '기타');
  const [title, setTitle] = useState(memo?.title ?? '');
  const [content, setContent] = useState(memo?.content ?? '');
  const [photos, setPhotos] = useState<{ id: string; url: string | null }[]>(memo?.photos ?? []);
  const [busy, setBusy] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  // 폴더 목록을 받지 못했으면 회사 메모를 고를 때 한 번 불러온다
  useEffect(() => {
    if (kind !== 'company' || folders != null) return;
    api<{ folders: string[] }>('office/memos')
      .then((r) => setFolders(r.folders))
      .catch(() => setFolders([]));
  }, [kind, folders]);

  const add = async (files: File[]) => {
    const imgs = files.filter((f) => f.type.startsWith('image/'));
    if (!imgs.length) return;
    if (photos.length + imgs.length > 20) return toast('사진은 20장까지 붙일 수 있어요.');
    try {
      for (const [i, f] of imgs.entries()) {
        setBusy(`사진 올리는 중 ${i + 1}/${imgs.length}`);
        const id = await uploadPhoto(f);
        setPhotos((p) => [...p, { id, url: URL.createObjectURL(f) }]);
      }
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const ready = !!(content.trim() || title.trim() || photos.length);
  const save = async () => {
    if (!ready) return toast('메모 내용을 적어 주세요.');
    if (kind === 'site' && !projectId) return toast('어느 현장 메모인지 골라 주세요.');
    try {
      setBusy('저장 중…');
      const body = {
        tag,
        title: title.trim() || null,
        content: content.trim(),
        fileIds: photos.map((p) => p.id),
        ...(kind === 'company' ? { folder: folder || null, homePinned } : {}),
      };
      if (memo) {
        await api(`office/memos/${memo.id}`, { method: 'PATCH', body });
        toast('메모를 고쳤어요.');
        onSaved({ projectId: null });
      } else {
        const r = await api<{ projectId: string | null }>('office/memos', { body: { ...body, projectId: kind === 'site' ? projectId : null } });
        toast(kind === 'site' ? '현장 메모를 남겼어요.' : '회사 메모를 남겼어요.');
        onSaved(r);
      }
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="modal show" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="box col lk-of-add" role="dialog" aria-modal="true" aria-label={memo ? '메모 수정' : '새 메모'}>
        <div className="row">
          <h2>{memo ? '메모 수정' : '새 메모'}</h2>
          <span className="grow" />
          {!memo && (
            <div className="seg" role="radiogroup" aria-label="메모 종류">
              <button role="radio" aria-checked={kind === 'site'} className={kind === 'site' ? 'on' : ''} onClick={() => setKind('site')}>
                현장 메모
              </button>
              <button role="radio" aria-checked={kind === 'company'} className={kind === 'company' ? 'on' : ''} onClick={() => setKind('company')}>
                회사 메모
              </button>
            </div>
          )}
        </div>

        <div className="lk-of-form">
          {kind === 'site' ? (
            <div className="lk-of-f">
              <div className="l">현장</div>
              <div className="c">
                <select value={projectId} onChange={(e) => setProjectId(e.target.value)} aria-label="현장">
                  <option value="">{base ? '현장을 골라 주세요' : '불러오는 중이에요…'}</option>
                  {base?.projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {projectLabel(p)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          ) : (
            <div className="lk-of-f">
              <div className="l">폴더</div>
              <div className="c">
                <p className="xs mut">현장 없이 · 회사 전체가 봐요.</p>
                <select value={folder} onChange={(e) => setFolder(e.target.value)} aria-label="폴더">
                  <option value="">{MEMO_NO_FOLDER} (폴더 없음)</option>
                  {[...new Set([...(folders ?? []), ...(folder ? [folder] : [])])].map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
                <label className="lk-of-check">
                  <input type="checkbox" checked={homePinned} onChange={(e) => setHomePinned(e.target.checked)} />
                  홈 화면에 고정
                </label>
                {!homePinned && <p className="xs mut">끄면 사무실 ▸ 회사 메모에만 쌓여요.</p>}
              </div>
            </div>
          )}
          <div className="lk-of-f">
            <div className="l">태그</div>
            <div className="c">
              <div className="row wrap" role="radiogroup" aria-label="태그">
                {MEMO_TAGS.map((t) => (
                  <button key={t} type="button" role="radio" aria-checked={tag === t} className={`chip ${tag === t ? 'on' : ''}`} onClick={() => setTag(t)}>
                    {t}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {!memo && !content && !title && (
          <div className="note lk-of-guide">
            <b>자유 메모</b> — 회의 일정, 아이디어, 할 일, 거래처, A/S, 그 밖의 모든 것
            <ul>
              <li>내일 10시 현장 미팅, 타일 샘플 챙기기</li>
              <li>욕실 줄눈 색은 고객과 한 번 더 확인</li>
              <li>자재상 담당자 바뀜 — 다음 발주 때 새 번호로</li>
            </ul>
          </div>
        )}

        <input value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} placeholder="제목 (선택)" aria-label="제목" />
        <textarea
          className="lk-of-memo"
          value={content}
          maxLength={8000}
          autoFocus
          onChange={(e) => setContent(e.target.value)}
          onPaste={(e) => {
            const fs = [...e.clipboardData.files];
            if (fs.some((f) => f.type.startsWith('image/'))) {
              e.preventDefault();
              void add(fs);
            }
          }}
          placeholder="내용을 적어 주세요. 사진은 붙여 넣어도 돼요."
          aria-label="내용"
        />

        <div className="lk-of-photos">
          <div className="row">
            <b className="sm">사진 ({photos.length}장)</b>
            <span className="grow" />
            <button type="button" className="btn xs" disabled={!!busy} onClick={() => input.current?.click()}>
              <Icon name="plus" size={14} />
              사진 추가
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
          {photos.length > 0 && (
            <div className="ls">
              {photos.map((p) => (
                <span key={p.id}>
                  {p.url ? <img src={p.url} alt="" /> : <Icon name="image" size={20} />}
                  <button type="button" aria-label="사진 빼기" onClick={() => setPhotos((x) => x.filter((y) => y.id !== p.id))}>
                    <Icon name="x" size={12} />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="row">
          {busy && <span className="xs mut">{busy}</span>}
          <span className="grow" />
          <button type="button" className="btn" onClick={onClose}>
            취소
          </button>
          <button type="button" className="btn acc" disabled={!!busy || !ready} onClick={save}>
            저장
          </button>
        </div>
      </div>
    </div>
  );
}
