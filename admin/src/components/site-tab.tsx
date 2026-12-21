'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { TRADES, WEATHER } from '@the-besir/shared';
import { Empty, toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { md, today, uploadPhoto, type SiteLog, type SitePhoto } from './interior';

interface SiteData {
  logs: SiteLog[];
  photos: SitePhoto[];
}

/** 올리기 전 고른 사진 (미리보기는 이 브라우저 안 주소) */
interface Picked {
  key: number;
  file: File;
  preview: string;
  trade: string;
}
let pickSeq = 0;

/**
 * 현장 상세 '현장일지 · 사진' 탭.
 * 일지: 날짜 · 날씨 · 투입 인원 · 내용 + 사진. 사진첩: 이 현장 사진 전체를 공종별로.
 * 사진은 비공개 저장소에 올라가고(손님 집 내부), 화면에는 7일짜리 서명된 주소로 보인다.
 */
export function SiteTab({ projectId, canWrite }: { projectId: string; canWrite: boolean }) {
  const [data, setData] = useState<SiteData | null>(null);
  const [view, setView] = useState<'log' | 'photo'>('log');
  const [storage, setStorage] = useState<boolean | null>(null);
  const [zoom, setZoom] = useState<SitePhoto | null>(null);

  const reload = useCallback(() => {
    api<SiteData>(`projects/${projectId}/site`)
      .then(setData)
      .catch((e: Error) => toast(e.message));
  }, [projectId]);
  useEffect(reload, [reload]);
  useEffect(() => {
    api<{ enabled: boolean }>('files/status')
      .then((s) => setStorage(s.enabled))
      .catch(() => setStorage(false));
  }, []);

  const run = async (path: string, body?: Record<string, unknown>, method = 'POST', msg = '저장했어요.') => {
    try {
      setData(await api<SiteData>(`projects/${projectId}/${path}`, { method, body }));
      toast(msg);
      return true;
    } catch (e) {
      toast((e as Error).message);
      return false;
    }
  };

  if (!data) return <Empty>불러오는 중…</Empty>;

  return (
    <div className="col" style={{ gap: 12 }}>
      <div className="row" style={{ gap: 8 }}>
        <div className="seg">
          <button className={view === 'log' ? 'on' : ''} onClick={() => setView('log')}>
            현장일지 {data.logs.length}
          </button>
          <button className={view === 'photo' ? 'on' : ''} onClick={() => setView('photo')}>
            사진 {data.photos.length}
          </button>
        </div>
        {storage === false && <span className="xs mut">사진 저장소가 아직 연결되지 않아 사진은 올릴 수 없어요(일지는 써져요).</span>}
      </div>

      {view === 'log' ? (
        <>
          {canWrite && <LogComposer projectId={projectId} storage={!!storage} onSaved={setData} />}
          {data.logs.length === 0 ? (
            <Empty>아직 현장일지가 없어요. 오늘 한 일 · 들어온 인원 · 사진을 남겨 두면 손님 안내와 A/S 때 찾아보기 쉬워요.</Empty>
          ) : (
            data.logs.map((l) => {
              const ps = data.photos.filter((p) => p.logId === l.id);
              return (
                <div key={l.id} className="card col" style={{ gap: 8 }}>
                  <div className="row wrap" style={{ gap: 8 }}>
                    <span className="b">{md(l.date)}</span>
                    {l.weather && <span className="tag">{l.weather}</span>}
                    {l.workers && <span className="sm mut">{l.workers}</span>}
                    <span className="grow" />
                    <span className="xs mut">{l.byName ?? ''}</span>
                    {canWrite && (
                      <button
                        className="btn sm ghost dan"
                        onClick={() => confirm('이 일지를 지울까요? 사진은 사진첩에 남아요.') && run(`site/logs/${l.id}`, undefined, 'DELETE', '일지를 지웠어요.')}
                      >
                        지우기
                      </button>
                    )}
                  </div>
                  <div style={{ whiteSpace: 'pre-wrap' }}>{l.content}</div>
                  {ps.length > 0 && <PhotoGrid photos={ps} onOpen={setZoom} size={110} />}
                </div>
              );
            })
          )}
        </>
      ) : (
        <Gallery data={data} canWrite={canWrite} storage={!!storage} projectId={projectId} onSaved={setData} onOpen={setZoom} />
      )}

      {zoom && (
        <PhotoViewer
          photo={zoom}
          canWrite={canWrite}
          onClose={() => setZoom(null)}
          onSave={async (b) => (await run(`site/photos/${zoom.id}`, b, 'PATCH', '사진 정보를 고쳤어요.')) && setZoom(null)}
          onDelete={async () => confirm('이 사진을 지울까요? 저장소에서도 지워져요.') && (await run(`site/photos/${zoom.id}`, undefined, 'DELETE', '사진을 지웠어요.')) && setZoom(null)}
        />
      )}
    </div>
  );
}

/** 사진 고르기 · 미리보기 · 공종 고르기 (일지 쓰기와 사진첩 올리기가 같이 쓴다) */
function usePicker() {
  const [picked, setPicked] = useState<Picked[]>([]);
  const add = (files: FileList | null, trade = '') => {
    if (!files) return;
    const list = [...files].filter((f) => f.type.startsWith('image/') || /\.heic$/i.test(f.name));
    setPicked((x) => [...x, ...list.map((file) => ({ key: ++pickSeq, file, preview: URL.createObjectURL(file), trade }))]);
  };
  const clear = () => {
    picked.forEach((p) => URL.revokeObjectURL(p.preview));
    setPicked([]);
  };
  /** 하나씩 올려 fileId 를 모은다. 실패하면 그 자리에서 멈춘다 */
  const uploadAll = async (onProgress: (n: number) => void) => {
    const out: { fileId: string; trade?: string }[] = [];
    for (const p of picked) {
      out.push({ fileId: await uploadPhoto(p.file), trade: p.trade || undefined });
      onProgress(out.length);
    }
    return out;
  };
  return { picked, setPicked, add, clear, uploadAll };
}

function PickedStrip({ picker }: { picker: ReturnType<typeof usePicker> }) {
  if (!picker.picked.length) return null;
  return (
    <div className="row wrap" style={{ gap: 8 }}>
      {picker.picked.map((p) => (
        <div key={p.key} className="col" style={{ gap: 4, width: 100 }}>
          <div style={{ position: 'relative' }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={p.preview} alt="" style={{ width: 100, height: 100, objectFit: 'cover', borderRadius: 8, background: 'var(--bg3)' }} />
            <button
              className="btn sm"
              style={{ position: 'absolute', top: 2, right: 2, padding: '0 6px' }}
              onClick={() => picker.setPicked((x) => x.filter((y) => y.key !== p.key))}
            >
              ×
            </button>
          </div>
          <select
            value={p.trade}
            onChange={(e) => picker.setPicked((x) => x.map((y) => (y.key === p.key ? { ...y, trade: e.target.value } : y)))}
            style={{ fontSize: 11, padding: '2px 4px' }}
          >
            <option value="">공종 –</option>
            {TRADES.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </div>
      ))}
    </div>
  );
}

function LogComposer({ projectId, storage, onSaved }: { projectId: string; storage: boolean; onSaved: (d: SiteData) => void }) {
  const [f, setF] = useState({ date: today(), weather: '맑음', workers: '', content: '' });
  const [busy, setBusy] = useState<string | null>(null);
  const picker = usePicker();
  const input = useRef<HTMLInputElement>(null);

  const save = async () => {
    if (!f.content.trim()) return toast('오늘 한 일을 적어 주세요.');
    try {
      setBusy('저장 중…');
      const photos = await picker.uploadAll((n) => setBusy(`사진 올리는 중 ${n}/${picker.picked.length}`));
      onSaved(
        await api<SiteData>(`projects/${projectId}/site/logs`, {
          body: { date: f.date, weather: f.weather || undefined, workers: f.workers || undefined, content: f.content, photos },
        }),
      );
      picker.clear();
      setF({ ...f, workers: '', content: '' });
      toast('현장일지를 남겼어요.');
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="note col" style={{ gap: 8 }}>
      <div className="row wrap" style={{ gap: 8 }}>
        <input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} style={{ width: 'auto' }} />
        <div className="seg">
          {WEATHER.map((w) => (
            <button key={w} className={f.weather === w ? 'on' : ''} onClick={() => setF({ ...f, weather: f.weather === w ? '' : w })}>
              {w}
            </button>
          ))}
        </div>
        <input value={f.workers} onChange={(e) => setF({ ...f, workers: e.target.value })} placeholder="투입 인원 · 업체 (예: 목공 3, 전기 1)" style={{ flex: 1, minWidth: 200 }} />
      </div>
      <textarea rows={3} value={f.content} onChange={(e) => setF({ ...f, content: e.target.value })} placeholder="오늘 한 일, 특이 사항, 내일 할 일 …" />
      <PickedStrip picker={picker} />
      <div className="row">
        <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => (picker.add(e.target.files), (e.target.value = ''))} />
        <button className="btn sm" disabled={!storage || !!busy} onClick={() => input.current?.click()} title={storage ? '' : '사진 저장소가 아직 연결되지 않았어요'}>
          사진 고르기
        </button>
        <span className="grow" />
        {busy && <span className="sm mut">{busy}</span>}
        <button className="btn acc" onClick={save} disabled={!!busy}>
          일지 남기기
        </button>
      </div>
    </div>
  );
}

function Gallery({
  data,
  canWrite,
  storage,
  projectId,
  onSaved,
  onOpen,
}: {
  data: SiteData;
  canWrite: boolean;
  storage: boolean;
  projectId: string;
  onSaved: (d: SiteData) => void;
  onOpen: (p: SitePhoto) => void;
}) {
  const [trade, setTrade] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const picker = usePicker();
  const input = useRef<HTMLInputElement>(null);
  const trades = useMemo(() => [...new Set(data.photos.map((p) => p.trade).filter((x): x is string => !!x))], [data.photos]);
  const shown = data.photos.filter((p) => !trade || (trade === '-' ? !p.trade : p.trade === trade));
  /** 찍은 날짜별로 묶는다 */
  const groups = useMemo(() => {
    const g = new Map<string, SitePhoto[]>();
    for (const p of shown) {
      const k = p.takenAt.slice(0, 10);
      g.set(k, [...(g.get(k) ?? []), p]);
    }
    return [...g.entries()];
  }, [shown]);

  const upload = async () => {
    try {
      setBusy('올리는 중…');
      const photos = await picker.uploadAll((n) => setBusy(`사진 올리는 중 ${n}/${picker.picked.length}`));
      onSaved(await api<SiteData>(`projects/${projectId}/site/photos`, { body: { photos, takenAt: today() } }));
      picker.clear();
      toast('사진을 올렸어요.');
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="col" style={{ gap: 12 }}>
      {canWrite && (
        <div className="note col" style={{ gap: 8 }}>
          <div className="row" style={{ gap: 8 }}>
            <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => (picker.add(e.target.files, trade && trade !== '-' ? trade : ''), (e.target.value = ''))} />
            <button className="btn sm" disabled={!storage || !!busy} onClick={() => input.current?.click()}>
              사진 고르기
            </button>
            <span className="xs mut">일지 없이 사진만 올려요. 오늘 날짜로 들어가요.</span>
            <span className="grow" />
            {busy && <span className="sm mut">{busy}</span>}
            {picker.picked.length > 0 && (
              <button className="btn sm acc" onClick={upload} disabled={!!busy}>
                {picker.picked.length}장 올리기
              </button>
            )}
          </div>
          <PickedStrip picker={picker} />
        </div>
      )}
      {(trades.length > 0 || data.photos.some((p) => !p.trade)) && (
        <div className="seg" style={{ alignSelf: 'flex-start', flexWrap: 'wrap' }}>
          <button className={!trade ? 'on' : ''} onClick={() => setTrade('')}>
            전체
          </button>
          {trades.map((t) => (
            <button key={t} className={trade === t ? 'on' : ''} onClick={() => setTrade(t)}>
              {t}
            </button>
          ))}
          {data.photos.some((p) => !p.trade) && (
            <button className={trade === '-' ? 'on' : ''} onClick={() => setTrade('-')}>
              공종 없음
            </button>
          )}
        </div>
      )}
      {shown.length === 0 ? (
        <Empty>사진이 없어요.</Empty>
      ) : (
        groups.map(([d, ps]) => (
          <div key={d} className="col" style={{ gap: 6 }}>
            <span className="sm b">
              {md(d)} <span className="mut">· {ps.length}장</span>
            </span>
            <PhotoGrid photos={ps} onOpen={onOpen} size={150} />
          </div>
        ))
      )}
    </div>
  );
}

function PhotoGrid({ photos, onOpen, size }: { photos: SitePhoto[]; onOpen: (p: SitePhoto) => void; size: number }) {
  return (
    <div className="row wrap" style={{ gap: 6 }}>
      {photos.map((p) => (
        <button
          key={p.id}
          onClick={() => onOpen(p)}
          style={{ padding: 0, border: 0, background: 'var(--bg3)', borderRadius: 8, width: size, height: size, overflow: 'hidden', position: 'relative', cursor: 'zoom-in' }}
          title={[p.trade, p.caption].filter(Boolean).join(' · ')}
        >
          {p.url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={p.url} alt={p.caption ?? ''} loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
          ) : (
            <span className="xs mut">사진 주소 없음</span>
          )}
          {p.hidden && (
            <span className="xs" style={{ position: 'absolute', right: 4, top: 4, background: 'rgba(0,0,0,.65)', color: '#fff', padding: '0 6px', borderRadius: 6 }}>
              고객 숨김
            </span>
          )}
          {p.trade && (
            <span className="xs" style={{ position: 'absolute', left: 4, bottom: 4, background: 'rgba(0,0,0,.55)', color: '#fff', padding: '0 6px', borderRadius: 6 }}>
              {p.trade}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}

function PhotoViewer({
  photo,
  canWrite,
  onClose,
  onSave,
  onDelete,
}: {
  photo: SitePhoto;
  canWrite: boolean;
  onClose: () => void;
  onSave: (b: Record<string, unknown>) => void;
  onDelete: () => void;
}) {
  const [trade, setTrade] = useState(photo.trade ?? '');
  const [caption, setCaption] = useState(photo.caption ?? '');
  const [hidden, setHidden] = useState(photo.hidden);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);
  return (
    <div className="modal show" style={{ zIndex: 60 }} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="box wide col" style={{ gap: 10 }}>
        {photo.url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photo.url} alt={photo.caption ?? ''} style={{ maxWidth: '100%', maxHeight: '70vh', objectFit: 'contain', borderRadius: 8, alignSelf: 'center' }} />
        ) : (
          <Empty>사진 주소를 받지 못했어요.</Empty>
        )}
        <div className="row wrap" style={{ gap: 8 }}>
          <span className="sm mut">
            {md(photo.takenAt)} · {photo.byName ?? ''}
          </span>
          {canWrite ? (
            <>
              <select value={trade} onChange={(e) => setTrade(e.target.value)} style={{ width: 'auto' }}>
                <option value="">공종 –</option>
                {TRADES.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
              <input value={caption} onChange={(e) => setCaption(e.target.value)} placeholder="설명" style={{ flex: 1, minWidth: 160 }} />
              <label className="row sm" style={{ gap: 4, width: 'auto', margin: 0 }} title="고객 페이지에 이 사진을 보여 주지 않아요">
                <input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.target.checked)} style={{ width: 'auto' }} />
                고객 페이지에서 숨김
              </label>
              <button className="btn sm acc" onClick={() => onSave({ trade: trade || null, caption: caption || null, hidden })}>
                저장
              </button>
              <button className="btn sm ghost dan" onClick={onDelete}>
                지우기
              </button>
            </>
          ) : (
            <span className="sm">{[photo.trade, photo.caption].filter(Boolean).join(' · ')}</span>
          )}
          {photo.url && (
            <a className="btn sm ghost" href={photo.url} target="_blank" rel="noreferrer">
              원본
            </a>
          )}
          <button className="btn sm ghost" onClick={onClose}>
            닫기
          </button>
        </div>
      </div>
    </div>
  );
}
