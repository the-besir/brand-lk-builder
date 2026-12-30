'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { INSPECTION_MAX_ITEMS, INSPECTION_RESULTS, INSPECTION_RESULT_KEYS, type InspectionResult } from '@the-besir/shared';
import { Card, Empty, toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { md, uploadPhoto } from './interior';
import { tradeColor } from './schedule-tab';
import { MessageButton } from './message';

export interface InspItem {
  key: string;
  label: string;
  result: InspectionResult | null;
  note: string | null;
  punchId: string | null;
  punchNo: number | null;
}
export interface Inspection {
  id: string;
  taskId: string | null;
  trade: string;
  title: string;
  items: InspItem[];
  status: 'DRAFT' | 'DONE';
  note: string | null;
  shared: boolean;
  doneAt: string | null;
  doneByName: string | null;
  photos: { id: string; itemKey: string | null; url: string | null }[];
}
interface Row {
  task: { id: string; trade: string; name: string; startDate: string; endDate: string; done: boolean; vendor: string | null };
  template: string[];
  due: boolean;
  inspection: Inspection | null;
}
export interface InspData {
  today: string;
  tasks: Row[];
  orphans: Inspection[];
  summary: { needed: number; done: number; pending: string[] };
  punchMade?: number[];
}

function stateOf(r: Row) {
  if (r.inspection?.status === 'DONE') {
    const fix = r.inspection.items.filter((i) => i.result === 'fix').length;
    return { label: fix ? `점검 끝 · 고칠 것 ${fix}` : '점검 끝', tone: fix ? 'yel' : 'grn' };
  }
  if (r.inspection) return { label: '점검 중', tone: 'blu' };
  if (!r.template.length) return { label: '점검 항목 없음', tone: '' };
  if (r.due) return { label: '점검할 때', tone: 'red' };
  return { label: '공정 끝나면', tone: '' };
}

/**
 * 현장 '품질 점검' 탭. 공정마다 점검표 한 장(공종 기본 항목에서 시작).
 * 공정이 끝나면(또는 끝날 날이 되면) 항목마다 이상 없음 · 고칠 것 · 해당 없음을 고르고 사진을 남긴다.
 * 점검을 끝내면 '고칠 것'은 손볼 곳으로 넘어가고, 끝낸 점검표는 고객 페이지 공정 묶음에 보인다.
 */
export function InspectTab({ projectId, canWrite }: { projectId: string; canWrite: boolean }) {
  const [d, setD] = useState<InspData | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const load = useCallback(() => {
    api<InspData>(`projects/${projectId}/inspections`)
      .then(setD)
      .catch((e: Error) => toast(e.message));
  }, [projectId]);
  useEffect(load, [load]);

  if (!d)
    return (
      <Card>
        <Empty>불러오는 중</Empty>
      </Card>
    );
  const s = d.summary;
  return (
    <div className="col" style={{ gap: 12 }}>
      <div className="card row wrap" style={{ gap: 8 }}>
        <b>품질 점검</b>
        <span className="tag grn">끝냄 {s.done}</span>
        <span className="tag">점검할 공정 {s.needed}</span>
        {s.pending.length > 0 && <span className="tag red">점검할 때 됐는데 안 끝냄 {s.pending.length}</span>}
        <span className="grow" />
        <span className="xs mut">&lsquo;고칠 것&rsquo;은 점검을 끝낼 때 손볼 곳으로 넘어가요.</span>
      </div>
      {d.tasks.length === 0 ? (
        <Card>
          <Empty>공정표가 없어요. 공정표를 만들면 공정마다 점검표가 생겨요.</Empty>
        </Card>
      ) : (
        <div className="card col" style={{ gap: 0, padding: 0 }}>
          {d.tasks.map((r) => {
            const st = stateOf(r);
            return (
              <div key={r.task.id} className="row" style={{ gap: 10, padding: '10px 16px', borderTop: '1px solid var(--line)', alignItems: 'center' }}>
                <span style={{ width: 8, height: 32, borderRadius: 4, background: tradeColor(r.task.trade), flex: '0 0 auto' }} />
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="sm b">{r.task.name}</div>
                  <div className="xs mut">
                    {[r.task.trade !== r.task.name ? r.task.trade : null, r.task.vendor, `${md(r.task.startDate)}~${md(r.task.endDate)}`, r.task.done ? '공정 끝' : null, r.inspection?.doneAt ? `${md(r.inspection.doneAt)} 점검 ${r.inspection.doneByName ?? ''}` : null]
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                </div>
                <span className={`tag ${st.tone}`}>{st.label}</span>
                {(r.template.length > 0 || r.inspection) && (
                  <button className={`btn sm ${st.tone === 'red' ? 'acc' : ''}`} onClick={() => setOpen(r.task.id)}>
                    {r.inspection ? '점검표' : canWrite ? '점검하기' : '보기'}
                  </button>
                )}
                {canWrite && r.inspection?.status === 'DONE' && r.inspection.shared && <MessageButton kind="cust.inspect" refId={r.inspection.id} label="손님 안내" />}
              </div>
            );
          })}
        </div>
      )}
      {d.orphans.length > 0 && (
        <Card title="지운 공정의 점검표">
          {d.orphans.map((o) => (
            <div key={o.id} className="row" style={{ gap: 8, padding: '6px 0' }}>
              <span className="sm grow">
                {o.title} · {o.status === 'DONE' ? '점검 끝' : '점검 중'}
              </span>
              {canWrite && (
                <button
                  className="btn sm ghost"
                  onClick={async () => {
                    if (!window.confirm('이 점검표를 지울까요? 넘긴 손볼 곳은 남아요.')) return;
                    try {
                      setD(await api<InspData>(`projects/${projectId}/inspections/sheet/${o.id}`, { method: 'DELETE' }));
                    } catch (e) {
                      toast((e as Error).message);
                    }
                  }}
                >
                  지우기
                </button>
              )}
            </div>
          ))}
        </Card>
      )}
      {open && (
        <InspectionDialog
          projectId={projectId}
          taskId={open}
          canWrite={canWrite}
          initial={d}
          onClose={() => setOpen(null)}
          onSaved={(x) => {
            setD(x);
          }}
        />
      )}
    </div>
  );
}

/** 점검표 창 (현장 탭 · 오늘 현장에서 같이 쓴다). initial 이 없으면 스스로 불러온다 */
export function InspectionDialog({
  projectId,
  taskId,
  canWrite,
  initial,
  onClose,
  onSaved,
}: {
  projectId: string;
  taskId: string;
  canWrite: boolean;
  initial?: InspData;
  onClose: () => void;
  onSaved: (d: InspData) => void;
}) {
  const [data, setData] = useState<InspData | null>(initial ?? null);
  useEffect(() => {
    if (!initial)
      api<InspData>(`projects/${projectId}/inspections`)
        .then(setData)
        .catch((e: Error) => toast(e.message));
  }, [initial, projectId]);
  const row = data?.tasks.find((t) => t.task.id === taskId) ?? null;
  const ins = row?.inspection ?? null;
  const [items, setItems] = useState<{ key?: string; label: string; result: InspectionResult | null; note: string; punchNo: number | null }[] | null>(null);
  const [note, setNote] = useState('');
  const [shared, setShared] = useState(true);
  const [added, setAdded] = useState<{ fileId: string; itemKey?: string; preview: string }[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const forKey = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (!row || items) return;
    setItems(
      ins
        ? ins.items.map((i) => ({ key: i.key, label: i.label, result: i.result, note: i.note ?? '', punchNo: i.punchNo }))
        : row.template.map((label, i) => ({ key: `t${i}`, label, result: null, note: '', punchNo: null })),
    );
    setNote(ins?.note ?? '');
    setShared(ins?.shared ?? true);
  }, [row, ins, items]);

  const done = ins?.status === 'DONE';
  const ro = !canWrite;
  const set = (i: number, p: Partial<NonNullable<typeof items>[number]>) => setItems((xs) => xs!.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const pick = async (files: FileList | null) => {
    if (!files?.length) return;
    try {
      for (const f of Array.from(files).slice(0, 10)) {
        setBusy('사진 올리는 중');
        const id = await uploadPhoto(f);
        setAdded((xs) => [...xs, { fileId: id, itemKey: forKey.current, preview: URL.createObjectURL(f) }]);
      }
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(null);
      if (fileRef.current) fileRef.current.value = '';
    }
  };
  const photo = (key?: string) => {
    forKey.current = key;
    fileRef.current?.click();
  };

  const save = async (finish: boolean) => {
    if (!items) return;
    if (items.some((i) => !i.label.trim())) return toast('항목 이름을 적어 주세요.');
    if (finish && items.some((i) => !i.result)) return toast(`결과를 안 고른 항목이 ${items.filter((i) => !i.result).length}개 있어요.`);
    // 공정이 아직 시작 전이면 한 번 더 묻는다 (막지는 않는다)
    const today = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
    if (finish && row && row.task.startDate.slice(0, 10) > today && !confirm(`${row.task.name} 공정은 ${md(row.task.startDate)}에 시작해요. 아직 시작 전인데 점검을 끝낼까요?`)) return;
    setBusy('저장 중');
    try {
      const r = await api<InspData>(`projects/${projectId}/inspections/${taskId}`, {
        method: 'PUT',
        body: {
          items: items.map((i) => ({ key: i.key, label: i.label.trim(), result: i.result, note: i.note.trim() || null })),
          note: note.trim() || null,
          shared,
          photos: added.map((a) => ({ fileId: a.fileId, itemKey: a.itemKey })),
          ...(finish ? { done: true } : {}),
        },
      });
      onSaved(r);
      toast(r.punchMade?.length ? `저장했어요. 고칠 것 ${r.punchMade.length}건을 손볼 곳(#${r.punchMade.join(', #')})으로 넘겼어요.` : finish ? '점검을 끝냈어요.' : '저장했어요.');
      onClose();
    } catch (e) {
      toast((e as Error).message);
      setBusy(null);
    }
  };
  const reopen = async () => {
    if (!window.confirm('점검을 다시 열까요? 고객 페이지에서 잠시 빠져요.')) return;
    try {
      onSaved(await api<InspData>(`projects/${projectId}/inspections/${taskId}/reopen`, { method: 'POST' }));
      toast('다시 열었어요.');
      onClose();
    } catch (e) {
      toast((e as Error).message);
    }
  };
  const delPhoto = async (pid: string) => {
    if (!window.confirm('이 사진을 지울까요?')) return;
    try {
      const r = await api<InspData>(`projects/${projectId}/inspections/${taskId}/photos/${pid}`, { method: 'DELETE' });
      setData(r);
      onSaved(r);
    } catch (e) {
      toast((e as Error).message);
    }
  };

  const shots = (key?: string) => {
    const saved = (ins?.photos ?? []).filter((p) => (p.itemKey ?? undefined) === key);
    const fresh = added.filter((a) => a.itemKey === key);
    if (!saved.length && !fresh.length) return null;
    return (
      <div className="row wrap" style={{ gap: 6, marginTop: 6 }}>
        {saved.map((p) => (
          <span key={p.id} style={{ position: 'relative' }}>
            {p.url && (
              <a href={p.url} target="_blank" rel="noreferrer">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.url} alt="" style={{ width: 56, height: 56, objectFit: 'cover', borderRadius: 8, border: '1px solid var(--line)' }} />
              </a>
            )}
            {!ro && (
              <button type="button" onClick={() => delPhoto(p.id)} style={{ position: 'absolute', right: -6, top: -6, width: 20, height: 20, borderRadius: 10, border: 'none', background: 'rgba(0,0,0,.6)', color: '#fff', fontSize: 12, cursor: 'pointer' }}>
                ×
              </button>
            )}
          </span>
        ))}
        {fresh.map((a) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={a.fileId} src={a.preview} alt="" style={{ width: 56, height: 56, objectFit: 'cover', borderRadius: 8, outline: '2px solid var(--acc, #4a6b3a)' }} />
        ))}
      </div>
    );
  };

  return (
    <div className="modal show" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="box col" style={{ gap: 10, maxWidth: 640 }}>
        <input ref={fileRef} type="file" accept="image/*" capture="environment" multiple hidden onChange={(e) => pick(e.target.files)} />
        {!row || !items ? (
          <Empty>불러오는 중</Empty>
        ) : (
          <>
            <div className="row" style={{ gap: 8 }}>
              <h2 style={{ margin: 0 }}>{row.task.name} 점검표</h2>
              <span className={`tag ${done ? 'grn' : ins ? 'blu' : ''}`}>{done ? '점검 끝' : ins ? '점검 중' : '새 점검'}</span>
              <span className="grow" />
              <button className="btn sm ghost" onClick={onClose}>
                닫기
              </button>
            </div>
            <div className="xs mut">
              {[row.task.trade, row.task.vendor, `${md(row.task.startDate)}~${md(row.task.endDate)}`, done && ins?.doneAt ? `${md(ins.doneAt)} ${ins.doneByName ?? ''} 점검` : null].filter(Boolean).join(' · ')}
            </div>
            {!ro && (
              <div className="row wrap" style={{ gap: 6 }}>
                <button type="button" className="btn sm ghost" onClick={() => setItems(items.map((i) => (i.result ? i : { ...i, result: 'ok' })))}>
                  남은 항목 모두 이상 없음
                </button>
              </div>
            )}
            {items.map((it, i) => (
              <div key={it.key ?? `new${i}`} className="col" style={{ gap: 6, padding: '10px 0', borderTop: '1px solid var(--line)' }}>
                <div className="row" style={{ gap: 8, alignItems: 'center' }}>
                  {it.key?.startsWith('t') || ro ? (
                    <span className="sm b grow">{it.label}</span>
                  ) : (
                    <input className="grow" value={it.label} maxLength={100} onChange={(e) => set(i, { label: e.target.value })} placeholder="점검 항목" />
                  )}
                  {it.punchNo && <span className="tag yel">손볼 곳 #{it.punchNo}</span>}
                  {!ro && !it.punchNo && (
                    <button type="button" className="btn sm ghost" title="항목 빼기" onClick={() => setItems(items.filter((_, j) => j !== i))}>
                      빼기
                    </button>
                  )}
                </div>
                <div className="row wrap" style={{ gap: 6 }}>
                  <div className="seg">
                    {INSPECTION_RESULT_KEYS.map((k) => (
                      <button key={k} type="button" disabled={ro} className={it.result === k ? 'on' : ''} onClick={() => set(i, { result: it.result === k && !done ? null : k })}>
                        {INSPECTION_RESULTS[k]}
                      </button>
                    ))}
                  </div>
                  {!ro && it.key && (
                    <button type="button" className="btn sm" disabled={!!busy} onClick={() => photo(it.key)}>
                      사진
                    </button>
                  )}
                </div>
                {(it.result === 'fix' || it.note) &&
                  (ro ? (
                    <div className="sm">{it.note}</div>
                  ) : (
                    <input value={it.note} maxLength={300} onChange={(e) => set(i, { note: e.target.value })} placeholder={it.result === 'fix' ? '무엇을 고쳐야 하는지 (손볼 곳에 같이 적혀요)' : '메모'} />
                  ))}
                {it.key && shots(it.key)}
              </div>
            ))}
            {!ro && items.length < INSPECTION_MAX_ITEMS && (
              <button type="button" className="btn sm ghost" style={{ alignSelf: 'flex-start' }} onClick={() => setItems([...items, { label: '', result: null, note: '', punchNo: null }])}>
                + 항목 더하기
              </button>
            )}
            <div style={{ borderTop: '1px solid var(--line)', paddingTop: 10 }} className="col">
              <div className="row" style={{ gap: 8 }}>
                <span className="sm b">전체 사진</span>
                {!ro && (
                  <button type="button" className="btn sm" disabled={!!busy} onClick={() => photo(undefined)}>
                    + 사진
                  </button>
                )}
              </div>
              {shots(undefined)}
            </div>
            {ro ? (
              ins?.note && <div className="sm mut">내부 메모: {ins.note}</div>
            ) : (
              <>
                <textarea rows={2} value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} placeholder="내부 메모 (고객 페이지에 안 보여요)" />
                <label className="row" style={{ gap: 6, display: 'flex', flexDirection: 'row' }}>
                  <input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} style={{ width: 'auto' }} />
                  <span className="sm">점검을 끝내면 고객 페이지에 보이기 (항목 · 결과 · 사진, 내부 메모는 빼고)</span>
                </label>
              </>
            )}
            {!ro && (
              <div className="row wrap" style={{ gap: 8, justifyContent: 'flex-end' }}>
                {busy && <span className="xs mut">{busy}</span>}
                {done && (
                  <button className="btn ghost" disabled={!!busy} onClick={reopen}>
                    다시 열기
                  </button>
                )}
                {done ? (
                  <button className="btn acc" disabled={!!busy} onClick={() => save(false)}>
                    저장
                  </button>
                ) : (
                  <>
                    <button className="btn" disabled={!!busy} onClick={() => save(false)}>
                      임시 저장
                    </button>
                    <button className="btn acc" disabled={!!busy} onClick={() => save(true)}>
                      점검 끝내기
                    </button>
                  </>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
