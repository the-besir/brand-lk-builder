'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AS_PHOTO_KINDS, AS_SOURCES, AS_STATUS, AS_STATUS_KEYS, TRADES, WARRANTY_NOTE, type AsStatusKey } from '@the-besir/shared';
import { Card, Empty, Kpi, toast } from '@the-besir/ui';
import { api, useMe } from '@the-besir/web/client';
import {
  AS_TONE,
  dateTimeInput,
  full,
  md,
  mdt,
  num,
  tel,
  today,
  uploadAsPhoto,
  useManagers,
  useVendorOptions,
  type AsTicket,
  type Project,
} from './interior';
import { MessageButton } from './message';

/**
 * A/S 목록 · 접수 · 처리. projectId 가 있으면 그 현장만(현장 상세 탭), 없으면 전체(A/S 메뉴).
 * 접수 → 방문 예정(방문 일시를 넣으면 저절로) → 처리 완료 / 취소. 보증은 준공일(현장 종료일) 기준 1년, 설비 · 욕실 2년.
 * 처리 비용은 원가 열람 권한이 있을 때만. 처리 내용과 사진은 고객 페이지에도 보인다.
 */
export function AsPanel({ projectId }: { projectId?: string }) {
  const { me } = useMe();
  const canWrite = me?.access.as === 'WRITE';
  const [rows, setRows] = useState<AsTicket[] | null>(null);
  const [status, setStatus] = useState<AsStatusKey | 'OPEN' | ''>('OPEN');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<AsTicket | 'new' | null>(null);

  const reload = useCallback(() => {
    api<AsTicket[]>(`as${projectId ? `?projectId=${projectId}` : ''}`)
      .then(setRows)
      .catch((e: Error) => toast(e.message));
  }, [projectId]);
  useEffect(reload, [reload]);

  const isOpen = (r: AsTicket) => r.status === 'RECEIVED' || r.status === 'SCHEDULED';
  const shown = useMemo(() => {
    const s = q.trim();
    return (rows ?? []).filter(
      (r) =>
        (status === '' || (status === 'OPEN' ? isOpen(r) : r.status === status)) &&
        (!s || [r.no, r.title, r.content, r.project.name, r.trade ?? '', r.vendor?.name ?? '', r.reporterName ?? ''].some((x) => x.includes(s))),
    );
  }, [rows, status, q]);
  const count = (k: AsStatusKey | 'OPEN') => (rows ?? []).filter((r) => (k === 'OPEN' ? isOpen(r) : r.status === k)).length;
  const t = today();
  const weekEnd = new Date(Date.parse(`${t}T00:00:00`) + 7 * 86_400_000).toISOString();
  const monthDone = (rows ?? []).filter((r) => r.status === 'DONE' && r.doneAt && r.doneAt.slice(0, 7) === t.slice(0, 7)).length;

  const saved = (x: AsTicket, isNew: boolean) => {
    setRows((rs) => (isNew ? [x, ...(rs ?? [])] : (rs?.map((r) => (r.id === x.id ? x : r)) ?? null)));
    setOpen(x);
  };

  return (
    <div className="col" style={{ gap: 14 }}>
      {!projectId && rows && (
        <div className="grid g4">
          <Kpi label="접수 대기" value={`${count('RECEIVED')}건`} sub="방문 일정 잡기 전" />
          <Kpi
            label="방문 예정"
            value={`${count('SCHEDULED')}건`}
            sub={`7일 안 ${(rows ?? []).filter((r) => r.status === 'SCHEDULED' && r.visitAt && r.visitAt < weekEnd).length}건`}
          />
          <Kpi label="이번 달 처리 완료" value={`${monthDone}건`} />
          <Kpi label="보증 지난 접수" value={`${(rows ?? []).filter((r) => isOpen(r) && r.warranty.inWarranty === false).length}건`} sub="처리 중인 것 중 · 유상 확인" />
        </div>
      )}
      <div className="row wrap" style={{ gap: 8 }}>
        <div className="seg">
          <button className={status === 'OPEN' ? 'on' : ''} onClick={() => setStatus('OPEN')}>
            처리 중 {count('OPEN')}
          </button>
          {AS_STATUS_KEYS.map((k) => (
            <button key={k} className={status === k ? 'on' : ''} onClick={() => setStatus(k)}>
              {AS_STATUS[k]} {count(k)}
            </button>
          ))}
          <button className={status === '' ? 'on' : ''} onClick={() => setStatus('')}>
            전체
          </button>
        </div>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="번호 · 내용 · 현장 · 업체" style={{ maxWidth: 220 }} />
        <span className="grow" />
        {canWrite && (
          <button className="btn sm acc" onClick={() => setOpen('new')}>
            + A/S 접수
          </button>
        )}
      </div>

      <Card>
        {!rows ? (
          <Empty>불러오는 중…</Empty>
        ) : shown.length === 0 ? (
          <Empty>{rows.length ? '조건에 맞는 A/S 가 없어요.' : '접수된 A/S 가 없어요. 손님은 고객 페이지에서 사진과 함께 직접 접수할 수도 있어요.'}</Empty>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ minWidth: 860 }}>
              <thead>
                <tr>
                  <th>접수</th>
                  {!projectId && <th>현장</th>}
                  <th>내용</th>
                  <th>보증</th>
                  <th>방문 · 업체</th>
                  <th>상태</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.id} style={{ cursor: 'pointer' }} onClick={() => setOpen(r)}>
                    <td className="sm" style={{ whiteSpace: 'nowrap' }}>
                      {md(r.createdAt)}
                      <div className="xs mut">{r.no}</div>
                    </td>
                    {!projectId && (
                      <td>
                        <Link href={`/proj/${r.project.id}`} className="acc" onClick={(e) => e.stopPropagation()}>
                          {r.project.name}
                        </Link>
                      </td>
                    )}
                    <td>
                      <span className="b">{r.title}</span>
                      {r.source === '고객 페이지' && (
                        <span className="tag yel" style={{ marginLeft: 6 }}>
                          고객 접수
                        </span>
                      )}
                      <div className="xs mut">
                        {[r.trade, r.reporterName, r.photos.length ? `사진 ${r.photos.length}` : null].filter(Boolean).join(' · ')}
                      </div>
                    </td>
                    <td className="sm">
                      <Warranty w={r.warranty} />
                    </td>
                    <td className="sm">
                      {r.visitAt ? <span className={r.status === 'SCHEDULED' && r.visitAt.slice(0, 10) <= t ? 'b' : ''}>{mdt(r.visitAt)}</span> : <span className="mut">–</span>}
                      {r.vendor && <div className="xs mut">{r.vendor.name}</div>}
                    </td>
                    <td>
                      <span className={`tag ${AS_TONE[r.status]}`}>{AS_STATUS[r.status]}</span>
                      {r.charged && <div className="xs mut">유상</div>}
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <button className="btn sm ghost">열기</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <div className="xs mut">하자 보증: {WARRANTY_NOTE}. 준공일은 준공 확인한 날(없으면 공사 종료일)이에요. 처리 내용과 사진은 고객 페이지에도 보여요.</div>

      {open && (
        <AsDialog
          t={open === 'new' ? undefined : open}
          projectId={projectId}
          canWrite={canWrite}
          canSeeCost={me?.user.canSeeCost ?? false}
          onClose={() => setOpen(null)}
          onSaved={saved}
          onDeleted={(id) => {
            setRows((rs) => rs?.filter((r) => r.id !== id) ?? null);
            setOpen(null);
          }}
        />
      )}
    </div>
  );
}

function Warranty({ w }: { w: AsTicket['warranty'] }) {
  if (!w.end) return <span className="mut">준공일 없음</span>;
  return w.inWarranty ? <span>보증 ~{md(w.end)}</span> : <span className="red">보증 지남 ({md(w.end)})</span>;
}

function AsDialog({
  t,
  projectId,
  canWrite,
  canSeeCost,
  onClose,
  onSaved,
  onDeleted,
}: {
  t?: AsTicket;
  projectId?: string;
  canWrite: boolean;
  canSeeCost: boolean;
  onClose: () => void;
  onSaved: (t: AsTicket, isNew: boolean) => void;
  onDeleted: (id: string) => void;
}) {
  const vendors = useVendorOptions();
  const managers = useManagers();
  const fileRef = useRef<HTMLInputElement>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [busy, setBusy] = useState(false);
  const [kind, setKind] = useState<string>(t ? '처리 후' : '접수');
  const [pending, setPending] = useState<{ fileId: string; kind: string; preview: string }[]>([]);
  const [f, setF] = useState({
    projectId: t?.projectId ?? projectId ?? '',
    trade: t?.trade ?? '',
    title: t?.title ?? '',
    content: t?.content ?? '',
    source: t?.source ?? '전화',
    reporterName: t?.reporterName ?? '',
    reporterPhone: tel(t?.reporterPhone),
    visitAt: dateTimeInput(t?.visitAt),
    vendorId: t?.vendorId ?? '',
    assigneeId: t?.assigneeId ?? '',
    status: t?.status ?? 'RECEIVED',
    charged: t?.charged ?? false,
    cost: t?.cost != null ? String(t.cost) : '',
    resolution: t?.resolution ?? '',
  });
  useEffect(() => {
    if (projectId || t) return;
    api<Project[]>('projects')
      .then(setProjects)
      .catch(() => setProjects([]));
  }, [projectId, t]);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);

  const pick = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    try {
      for (const file of Array.from(files)) {
        const fileId = await uploadAsPhoto(file);
        if (t) {
          onSaved(await api<AsTicket>(`as/${t.id}/photos`, { body: { photos: [{ fileId, kind }] } }), false);
        } else setPending((ps) => [...ps, { fileId, kind, preview: URL.createObjectURL(file) }]);
      }
      if (t) toast('사진을 붙였어요.');
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const submit = async () => {
    if (!f.projectId) return toast('현장을 골라 주세요.');
    if (!f.title.trim()) return toast('무엇이 문제인지 한 줄로 적어 주세요.');
    const visitAt = f.visitAt ? new Date(f.visitAt).toISOString() : null;
    setBusy(true);
    try {
      if (!t) {
        const x = await api<AsTicket>('as', {
          body: {
            projectId: f.projectId,
            trade: f.trade || undefined,
            title: f.title,
            content: f.content || undefined,
            source: f.source,
            reporterName: f.reporterName || undefined,
            reporterPhone: f.reporterPhone || undefined,
            visitAt: visitAt ?? undefined,
            vendorId: f.vendorId || undefined,
            assigneeId: f.assigneeId || undefined,
            photos: pending.map((p) => ({ fileId: p.fileId, kind: p.kind })),
          },
        });
        toast(`${x.no} 로 접수했어요.`);
        onSaved(x, true);
      } else {
        const body: Record<string, unknown> = {
          trade: f.trade || null,
          title: f.title,
          content: f.content,
          source: f.source,
          reporterName: f.reporterName || null,
          reporterPhone: f.reporterPhone || null,
          visitAt,
          vendorId: f.vendorId || null,
          assigneeId: f.assigneeId || null,
          charged: f.charged,
          resolution: f.resolution || null,
        };
        if (f.status !== t.status) body.status = f.status;
        if (canSeeCost) body.cost = num(f.cost);
        const x = await api<AsTicket>(`as/${t.id}`, { method: 'PATCH', body });
        toast('저장했어요.');
        onSaved(x, false);
        setF((v) => ({ ...v, status: x.status }));
      }
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const removePhoto = async (pid: string) => {
    if (!t || !confirm('이 사진을 지울까요?')) return;
    try {
      onSaved(await api<AsTicket>(`as/${t.id}/photos/${pid}`, { method: 'DELETE' }), false);
    } catch (e) {
      toast((e as Error).message);
    }
  };

  const ro = !canWrite;
  const photos = [...(t?.photos ?? []).map((p) => ({ id: p.id, kind: p.kind, src: p.url })), ...pending.map((p) => ({ id: p.fileId, kind: p.kind, src: p.preview }))];

  return (
    <div className="modal show" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="box wide col" style={{ gap: 10, maxHeight: '90vh', overflowY: 'auto' }}>
        <div className="row" style={{ gap: 8 }}>
          <h2 style={{ margin: 0 }}>{t ? `A/S ${t.no}` : 'A/S 접수'}</h2>
          {t && <span className={`tag ${AS_TONE[t.status]}`}>{AS_STATUS[t.status]}</span>}
          {t && <Warranty w={t.warranty} />}
          <span className="grow" />
          {t && (
            <span className="xs mut">
              {mdt(t.createdAt)} 접수 · {t.byName ?? (t.source === '고객 페이지' ? '고객' : '')}
            </span>
          )}
        </div>
        <div className="fg fg2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
          {!projectId && !t && (
            <div>
              <label>현장</label>
              <select value={f.projectId} onChange={(e) => setF({ ...f, projectId: e.target.value })}>
                <option value="">현장 고르기</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          {t && !projectId && (
            <div>
              <label>현장</label>
              <Link href={`/proj/${t.project.id}`} className="acc">
                {t.project.name}
              </Link>
              <div className="xs mut">{t.project.address}</div>
            </div>
          )}
          <div>
            <label>공종</label>
            <select value={f.trade} disabled={ro} onChange={(e) => setF({ ...f, trade: e.target.value })}>
              <option value="">–</option>
              {TRADES.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </div>
          <div>
            <label>접수 경로</label>
            <select value={f.source} disabled={ro} onChange={(e) => setF({ ...f, source: e.target.value })}>
              {AS_SOURCES.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </div>
          <div style={{ gridColumn: '1 / -1' }}>
            <label>무엇이 문제인가요</label>
            <input value={f.title} readOnly={ro} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="예: 욕실 실리콘 곰팡이, 중문 소음" />
          </div>
          <div style={{ gridColumn: '1 / -1' }}>
            <label>자세히</label>
            <textarea rows={3} value={f.content} readOnly={ro} onChange={(e) => setF({ ...f, content: e.target.value })} placeholder="위치 · 언제부터 · 손님 요청" />
          </div>
          <div>
            <label>알린 사람</label>
            <input value={f.reporterName} readOnly={ro} onChange={(e) => setF({ ...f, reporterName: e.target.value })} />
          </div>
          <div>
            <label>연락처</label>
            <input value={f.reporterPhone} readOnly={ro} inputMode="tel" onChange={(e) => setF({ ...f, reporterPhone: e.target.value })} placeholder="010-0000-0000" />
            {t?.reporterPhone && (
              <a className="xs acc" href={`tel:${t.reporterPhone}`}>
                전화 걸기
              </a>
            )}
          </div>
          <div>
            <label>방문 일시</label>
            <input type="datetime-local" value={f.visitAt} readOnly={ro} onChange={(e) => setF({ ...f, visitAt: e.target.value })} />
          </div>
          <div>
            <label>처리 업체</label>
            <select value={f.vendorId} disabled={ro} onChange={(e) => setF({ ...f, vendorId: e.target.value })}>
              <option value="">–</option>
              {vendors.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name} · {v.trade}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label>담당 직원</label>
            <select value={f.assigneeId} disabled={ro} onChange={(e) => setF({ ...f, assigneeId: e.target.value })}>
              <option value="">–</option>
              {managers.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </div>
          {t && (
            <>
              <div>
                <label>상태</label>
                <select value={f.status} disabled={ro} onChange={(e) => setF({ ...f, status: e.target.value as AsStatusKey })}>
                  {AS_STATUS_KEYS.map((k) => (
                    <option key={k} value={k}>
                      {AS_STATUS[k]}
                    </option>
                  ))}
                </select>
              </div>
              <div style={{ gridColumn: '1 / -1' }}>
                <label>처리 내용 (고객 페이지에도 보여요)</label>
                <textarea rows={2} value={f.resolution} readOnly={ro} onChange={(e) => setF({ ...f, resolution: e.target.value })} placeholder="예: 실리콘 제거 후 방곰팡이 실리콘 재시공" />
              </div>
              <div className="row" style={{ gap: 6, alignItems: 'center' }}>
                <input type="checkbox" checked={f.charged} disabled={ro} onChange={(e) => setF({ ...f, charged: e.target.checked })} style={{ width: 'auto' }} />
                <span className="sm">유상 처리 (보증 밖 · 고객 과실)</span>
              </div>
              {canSeeCost && (
                <div>
                  <label>처리 비용 (원)</label>
                  <input inputMode="numeric" value={f.cost ? full(num(f.cost)) : ''} readOnly={ro} onChange={(e) => setF({ ...f, cost: e.target.value })} />
                </div>
              )}
            </>
          )}
        </div>

        <div className="col" style={{ gap: 6 }}>
          <div className="row" style={{ gap: 8 }}>
            <span className="sm b">사진</span>
            {canWrite && (
              <>
                <select value={kind} onChange={(e) => setKind(e.target.value)} style={{ width: 'auto' }}>
                  {AS_PHOTO_KINDS.map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
                <button className="btn sm ghost" disabled={busy} onClick={() => fileRef.current?.click()}>
                  {busy ? '올리는 중…' : '+ 사진'}
                </button>
                <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => pick(e.target.files)} />
              </>
            )}
          </div>
          {photos.length ? (
            <div className="row wrap" style={{ gap: 6 }}>
              {photos.map((p) => (
                <div key={p.id} style={{ position: 'relative', width: 104, height: 104, borderRadius: 8, overflow: 'hidden', background: 'var(--bg3)' }}>
                  {p.src && (
                    <a href={p.src} target="_blank" rel="noreferrer">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={p.src} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    </a>
                  )}
                  <span className="xs" style={{ position: 'absolute', left: 4, bottom: 4, background: 'rgba(0,0,0,.6)', color: '#fff', padding: '0 6px', borderRadius: 6 }}>
                    {p.kind}
                  </span>
                  {canWrite && t && (
                    <button
                      onClick={() => removePhoto(p.id)}
                      style={{ position: 'absolute', right: 4, top: 4, border: 0, borderRadius: 99, width: 22, height: 22, background: 'rgba(0,0,0,.6)', color: '#fff', cursor: 'pointer' }}
                    >
                      ×
                    </button>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <div className="xs mut">사진이 없어요.</div>
          )}
        </div>

        <div className="row">
          {canWrite && t && (
            <button
              className="btn sm ghost dan"
              onClick={async () => {
                if (!confirm(`${t.no} 를 지울까요? 사진도 함께 지워져요. 잘못 넣은 게 아니면 '취소' 상태로 두세요.`)) return;
                try {
                  await api(`as/${t.id}`, { method: 'DELETE' });
                  toast('지웠어요.');
                  onDeleted(t.id);
                } catch (e) {
                  toast((e as Error).message);
                }
              }}
            >
              지우기
            </button>
          )}
          <span className="grow" />
          {canWrite && t?.visitAt && (t.status === 'RECEIVED' || t.status === 'SCHEDULED') && (
            <MessageButton kind="as.visit" refId={t.id} label="방문 안내 문자" className="btn ghost" />
          )}
          <button className="btn ghost" onClick={onClose}>
            닫기
          </button>
          {canWrite && (
            <button className="btn acc" disabled={busy} onClick={submit}>
              {t ? '저장' : '접수'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
