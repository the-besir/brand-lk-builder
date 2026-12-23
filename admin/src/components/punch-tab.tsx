'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PUNCH_LOCATIONS, PUNCH_SOURCE, TRADES } from '@the-besir/shared';
import { Empty, toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { md, noticeNote, today, uploadPhoto, useVendorOptions } from './interior';
import { MessageButton } from './message';

interface Photo {
  id: string;
  kind: '전' | '후';
  url: string | null;
}
export interface PunchItem {
  id: string;
  no: number;
  location: string;
  trade: string | null;
  vendorId: string | null;
  vendorName: string | null;
  content: string;
  dueDate: string | null;
  status: 'OPEN' | 'DONE';
  source: 'staff' | 'customer';
  doneAt: string | null;
  doneNote: string | null;
  doneByName: string | null;
  createdByName: string | null;
  createdAt: string;
  photos: Photo[];
}
interface Data {
  items: PunchItem[];
  summary: { total: number; open: number; done: number; late: number };
}

/** 사진 고르기 → 올리기 → fileId 목록 */
export function usePhotoPicker() {
  const [ids, setIds] = useState<{ id: string; preview: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  const pick = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    try {
      for (const f of Array.from(files).slice(0, 10 - ids.length)) {
        const id = await uploadPhoto(f);
        setIds((xs) => [...xs, { id, preview: URL.createObjectURL(f) }]);
      }
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
      if (ref.current) ref.current.value = '';
    }
  };
  const input = (
    <input ref={ref} type="file" accept="image/*" capture="environment" multiple hidden onChange={(e) => pick(e.target.files)} />
  );
  const thumbs = ids.length > 0 && (
    <div className="row wrap" style={{ gap: 6 }}>
      {ids.map((p) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img key={p.id} src={p.preview} alt="" style={{ width: 56, height: 56, objectFit: 'cover', borderRadius: 8 }} />
      ))}
    </div>
  );
  return { ids: ids.map((x) => x.id), reset: () => setIds([]), busy, open: () => ref.current?.click(), input, thumbs };
}

const Thumb = ({ p }: { p: Photo }) =>
  p.url ? (
    <a href={p.url} target="_blank" rel="noreferrer" style={{ position: 'relative', display: 'inline-block' }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={p.url} alt="" style={{ width: 64, height: 64, objectFit: 'cover', borderRadius: 8, border: '1px solid var(--line)' }} />
      <span
        className="xs"
        style={{ position: 'absolute', left: 4, top: 4, padding: '0 5px', borderRadius: 6, background: p.kind === '후' ? '#2f7d4a' : 'rgba(0,0,0,.6)', color: '#fff' }}
      >
        {p.kind}
      </span>
    </a>
  ) : null;

/**
 * 현장 '손볼 곳' 탭 (펀치리스트). 준공 전 점검에서 찾은 하자 · 마무리 거리를 위치 · 공종 · 업체 · 기한 · 사진으로 적고,
 * 처리하면 처리 후 사진과 함께 '처리함'으로 바꾼다. 남은 항목은 준공 확인서의 '남은 손볼 곳'으로 가져다 쓴다.
 * 손님이 고객 페이지에서 적은 것도 여기로 들어온다.
 */
export function PunchTab({ projectId, canWrite }: { projectId: string; canWrite: boolean }) {
  const [d, setD] = useState<Data | null>(null);
  const [filter, setFilter] = useState<'open' | 'all'>('open');
  const [vendor, setVendor] = useState('');
  const [adding, setAdding] = useState(false);
  const [doneOf, setDoneOf] = useState<PunchItem | null>(null);
  const [editOf, setEditOf] = useState<PunchItem | null>(null);
  const vendors = useVendorOptions();

  const load = useCallback(() => {
    api<Data>(`projects/${projectId}/punch`)
      .then(setD)
      .catch((e: Error) => toast(e.message));
  }, [projectId]);
  useEffect(load, [load]);

  const run = async (path: string, body?: object, method = 'POST', msg = '저장했어요.') => {
    try {
      const r = await api<Data>(`projects/${projectId}/punch${path}`, { method, body });
      setD(r);
      toast(msg + noticeNote(r));
      return true;
    } catch (e) {
      toast((e as Error).message);
      return false;
    }
  };

  const shown = useMemo(
    () => (d?.items ?? []).filter((i) => (filter === 'all' || i.status === 'OPEN') && (!vendor || (vendor === '-' ? !i.vendorId : i.vendorId === vendor))),
    [d, filter, vendor],
  );
  const usedVendors = useMemo(() => {
    const m = new Map<string, string>();
    d?.items.forEach((i) => i.vendorId && m.set(i.vendorId, i.vendorName ?? ''));
    return [...m.entries()];
  }, [d]);

  if (!d) return <Empty>불러오는 중…</Empty>;
  const s = d.summary;
  const t = today();

  return (
    <div className="col" style={{ gap: 12 }}>
      <div className="card row wrap" style={{ gap: 10 }}>
        <span className="b">손볼 곳</span>
        <span className={`tag ${s.open ? 'yel' : 'grn'}`}>남음 {s.open}</span>
        <span className="tag grn">처리함 {s.done}</span>
        {s.late > 0 && <span className="tag red">기한 지남 {s.late}</span>}
        <div className="seg">
          <button className={filter === 'open' ? 'on' : ''} onClick={() => setFilter('open')}>
            남은 것
          </button>
          <button className={filter === 'all' ? 'on' : ''} onClick={() => setFilter('all')}>
            전체
          </button>
        </div>
        {usedVendors.length > 0 && (
          <select value={vendor} onChange={(e) => setVendor(e.target.value)} style={{ width: 'auto' }}>
            <option value="">모든 업체</option>
            {usedVendors.map(([id, n]) => (
              <option key={id} value={id}>
                {n}
              </option>
            ))}
            <option value="-">업체 안 정함</option>
          </select>
        )}
        <span className="grow" />
        {canWrite && (
          <button className="btn sm acc" onClick={() => setAdding((v) => !v)}>
            {adding ? '닫기' : '+ 손볼 곳'}
          </button>
        )}
      </div>

      {adding && canWrite && (
        <ItemForm
          vendors={vendors}
          onCancel={() => setAdding(false)}
          onSave={async (body) => {
            if (await run('', body, 'POST', '손볼 곳을 적었어요.')) setAdding(false);
          }}
        />
      )}

      <div className="card col" style={{ gap: 0 }}>
        {shown.length === 0 ? (
          <Empty>
            {d.items.length
              ? filter === 'open'
                ? '남은 손볼 곳이 없어요. 준공 확인을 받아도 돼요.'
                : '조건에 맞는 항목이 없어요.'
              : '준공 전에 현장을 돌며 손볼 곳을 사진과 함께 적어 두세요. 손님이 고객 페이지에서 적은 것도 여기 모여요.'}
          </Empty>
        ) : (
          shown.map((i) => {
            const late = i.status === 'OPEN' && i.dueDate && i.dueDate < t;
            return (
              <div key={i.id} className="col" style={{ gap: 6, padding: '12px 2px', borderBottom: '1px solid var(--line)', opacity: i.status === 'DONE' ? 0.7 : 1 }}>
                <div className="row wrap" style={{ gap: 8 }}>
                  <span className="b mut">#{i.no}</span>
                  {i.location && <span className="b">{i.location}</span>}
                  <span style={{ textDecoration: i.status === 'DONE' ? 'line-through' : undefined }}>{i.content}</span>
                  {i.trade && <span className="tag">{i.trade}</span>}
                  {i.vendorName && <span className="tag blu">{i.vendorName}</span>}
                  {i.source === 'customer' && <span className="tag yel">{PUNCH_SOURCE.customer}</span>}
                  {i.dueDate && i.status === 'OPEN' && <span className={`tag ${late ? 'red' : ''}`}>{md(i.dueDate)}까지</span>}
                  {i.status === 'DONE' && <span className="tag grn">처리함 {i.doneAt ? md(i.doneAt.slice(0, 10)) : ''}</span>}
                  <span className="grow" />
                  {canWrite && i.status === 'OPEN' && (
                    <>
                      {i.vendorId && <MessageButton kind="punch.vendor" refId={i.id} label="업체 문자" />}
                      <button className="btn sm ghost" onClick={() => setEditOf(i)}>
                        고치기
                      </button>
                      <button className="btn sm acc" onClick={() => setDoneOf(i)}>
                        처리함
                      </button>
                    </>
                  )}
                  {canWrite && i.status === 'DONE' && (
                    <button className="btn sm ghost" onClick={() => run(`/${i.id}/reopen`, {}, 'POST', '다시 남은 것으로 돌렸어요.')}>
                      다시 열기
                    </button>
                  )}
                </div>
                {(i.photos.length > 0 || i.doneNote) && (
                  <div className="row wrap" style={{ gap: 6 }}>
                    {i.photos.map((p) => (
                      <Thumb key={p.id} p={p} />
                    ))}
                    {i.doneNote && <span className="sm mut">처리: {i.doneNote}</span>}
                  </div>
                )}
                <div className="xs mut">
                  {i.source === 'customer' ? '손님이 고객 페이지에서 적음' : (i.createdByName ?? '')} · {md(i.createdAt.slice(0, 10))}
                  {i.doneByName ? ` · ${i.doneByName} 처리` : ''}
                </div>
              </div>
            );
          })
        )}
      </div>
      <div className="xs mut">
        남은 손볼 곳은 준공 확인 창의 &lsquo;손볼 곳 탭에서 가져오기&rsquo;로 확인서에 넣을 수 있어요. 고객 페이지에는 위치 · 내용 · 진행 상황 · 사진만 보이고 업체 이름은 안 보여요.
      </div>

      {doneOf && (
        <DoneDialog
          item={doneOf}
          onClose={() => setDoneOf(null)}
          onSave={async (body) => {
            if (await run(`/${doneOf.id}/done`, body, 'POST', '처리함으로 바꿨어요.')) setDoneOf(null);
          }}
        />
      )}
      {editOf && (
        <div className="modal show" style={{ zIndex: 150, paddingTop: 72 }} onMouseDown={(e) => e.target === e.currentTarget && setEditOf(null)}>
          <div className="box col" style={{ gap: 10, width: 'min(620px, 96vw)' }}>
            <h2 style={{ margin: 0 }}>#{editOf.no} 고치기</h2>
            <ItemForm
              item={editOf}
              vendors={vendors}
              onCancel={() => setEditOf(null)}
              onRemove={async () => {
                if (!confirm(`#${editOf.no} 손볼 곳을 지울까요? 사진도 같이 지워져요.`)) return;
                if (await run(`/${editOf.id}`, undefined, 'DELETE', '지웠어요.')) setEditOf(null);
              }}
              onSave={async (body) => {
                const { photoIds, ...rest } = body as { photoIds?: string[]; vendorId?: string; trade?: string; dueDate?: string };
                const ok = await run(`/${editOf.id}`, { ...rest, vendorId: rest.vendorId ?? null, trade: rest.trade ?? null, dueDate: rest.dueDate ?? null }, 'PATCH', '고쳤어요.');
                if (ok && photoIds?.length) await run(`/${editOf.id}/photos`, { kind: '전', photoIds }, 'POST', '사진을 더했어요.');
                if (ok) setEditOf(null);
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}

function ItemForm({
  item,
  vendors,
  onSave,
  onCancel,
  onRemove,
}: {
  item?: PunchItem;
  vendors: { id: string; name: string; trade: string }[];
  onSave: (b: Record<string, unknown>) => void;
  onCancel: () => void;
  onRemove?: () => void;
}) {
  const [f, setF] = useState({
    location: item?.location ?? '',
    content: item?.content ?? '',
    trade: item?.trade ?? '',
    vendorId: item?.vendorId ?? '',
    dueDate: item?.dueDate ?? '',
  });
  const ph = usePhotoPicker();
  const list = f.trade ? [...vendors.filter((v) => v.trade === f.trade), ...vendors.filter((v) => v.trade !== f.trade)] : vendors;
  return (
    <div className="card col" style={{ gap: 10 }}>
      <div className="fg fg3">
        <div>
          <label>위치</label>
          <input value={f.location} list="punch-locations" maxLength={30} onChange={(e) => setF({ ...f, location: e.target.value })} placeholder="예: 욕실" />
          <datalist id="punch-locations">
            {PUNCH_LOCATIONS.map((l) => (
              <option key={l} value={l} />
            ))}
          </datalist>
        </div>
        <div>
          <label>공종</label>
          <select value={f.trade} onChange={(e) => setF({ ...f, trade: e.target.value })}>
            <option value="">–</option>
            {TRADES.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </div>
        <div>
          <label>업체</label>
          <select value={f.vendorId} onChange={(e) => setF({ ...f, vendorId: e.target.value })}>
            <option value="">안 정함</option>
            {list.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name} ({v.trade})
              </option>
            ))}
          </select>
        </div>
      </div>
      <div>
        <label>내용</label>
        <input value={f.content} maxLength={300} onChange={(e) => setF({ ...f, content: e.target.value })} placeholder="예: 욕조 실리콘 들뜸, 다시 쏘기" />
      </div>
      <div className="row wrap" style={{ gap: 10, alignItems: 'flex-end' }}>
        <div>
          <label>처리 기한</label>
          <input type="date" value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} style={{ width: 170 }} />
        </div>
        {ph.input}
        <button type="button" className="btn sm" disabled={ph.busy} onClick={ph.open}>
          {ph.busy ? '올리는 중' : '+ 사진'}
        </button>
        {ph.thumbs}
        <span className="grow" />
        {onRemove && (
          <button className="btn sm ghost red" onClick={onRemove}>
            지우기
          </button>
        )}
        <button className="btn sm ghost" onClick={onCancel}>
          닫기
        </button>
        <button
          className="btn sm acc"
          disabled={!f.content.trim() || ph.busy}
          onClick={() =>
            onSave({
              location: f.location.trim(),
              content: f.content.trim(),
              trade: f.trade || undefined,
              vendorId: f.vendorId || undefined,
              dueDate: f.dueDate || undefined,
              photoIds: ph.ids.length ? ph.ids : undefined,
            })
          }
        >
          저장
        </button>
      </div>
    </div>
  );
}

export function DoneDialog({ item, onSave, onClose }: { item: PunchItem; onSave: (b: object) => void; onClose: () => void }) {
  const [note, setNote] = useState('');
  const ph = usePhotoPicker();
  return (
    <div className="modal show" style={{ zIndex: 150, paddingTop: 72 }} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="box col" style={{ gap: 10, width: 'min(480px, 96vw)' }}>
        <h2 style={{ margin: 0 }}>#{item.no} 처리함</h2>
        <div className="sm mut">
          {item.location ? `${item.location} · ` : ''}
          {item.content}
        </div>
        <input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder="처리 메모 (선택) 예: 실리콘 재시공" />
        <div className="row wrap" style={{ gap: 8 }}>
          {ph.input}
          <button type="button" className="btn sm" disabled={ph.busy} onClick={ph.open}>
            {ph.busy ? '올리는 중' : '+ 처리 후 사진'}
          </button>
          {ph.thumbs}
        </div>
        <div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}>
          <button className="btn ghost" onClick={onClose}>
            닫기
          </button>
          <button className="btn acc" disabled={ph.busy} onClick={() => onSave({ note: note.trim() || undefined, photoIds: ph.ids.length ? ph.ids : undefined })}>
            처리함으로
          </button>
        </div>
      </div>
    </div>
  );
}
