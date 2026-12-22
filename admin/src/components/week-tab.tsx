'use client';

import { useCallback, useEffect, useState } from 'react';
import { WEEK_REPORT_STATUS, msgBytes, type WeekReportData, type WeekReportStatusKey } from '@the-besir/shared';
import { Card, Empty, toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { MessageButton } from './message';
import { md, today } from './interior';

interface Report {
  id: string;
  weekStart: string;
  status: WeekReportStatusKey;
  data: WeekReportData;
  text: string;
  photoIds: string[];
  publishedAt: string | null;
  updatedAt: string;
  photos: { id: string; trade: string | null; caption: string | null; takenAt: string; url: string | null }[];
}

const range = (d: WeekReportData) => `${md(d.from)} ~ ${md(d.to)}`;

/**
 * 현장 > 주간 보고. 월요일 아침 루틴이 지난주 초안을 만들고(공사 중 현장), 여기서 문구 · 사진을 고쳐
 * '고객 페이지에 올리기' → '손님께 문자'로 알린다. 문자는 승인함을 거친다.
 */
export function WeekTab({ projectId, canWrite }: { projectId: string; canWrite: boolean }) {
  const [list, setList] = useState<Report[] | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [week, setWeek] = useState(() => {
    const d = new Date(Date.now() - 7 * 86_400_000 - new Date().getTimezoneOffset() * 60000);
    return d.toISOString().slice(0, 10);
  });

  const load = useCallback(
    (pick?: string) =>
      api<Report[]>(`projects/${projectId}/weeks`)
        .then((l) => {
          setList(l);
          setSel((s) => pick ?? (s && l.some((x) => x.id === s) ? s : (l[0]?.id ?? null)));
        })
        .catch((e: Error) => toast(e.message)),
    [projectId],
  );
  useEffect(() => {
    load();
  }, [load]);

  const create = async () => {
    try {
      const r = await api<{ created: boolean; report: Report }>(`projects/${projectId}/weeks`, { method: 'POST', body: { week } });
      toast(r.created ? `${range(r.report.data)} 보고 초안을 만들었어요.` : '그 주 보고가 이미 있어요.');
      await load(r.report.id);
    } catch (e) {
      toast((e as Error).message);
    }
  };

  if (!list) return <Empty>불러오는 중…</Empty>;
  const cur = list.find((x) => x.id === sel) ?? null;

  return (
    <div className="col" style={{ gap: 12 }}>
      <div className="row wrap" style={{ gap: 8 }}>
        <span className="sm mut grow">월요일 아침마다 공사 중인 현장의 지난주 보고 초안이 만들어지고 담당에게 알림이 가요. 확인하고 고객 페이지에 올린 뒤 문자로 알려 주세요.</span>
        {canWrite && (
          <>
            <input type="date" value={week} max={today()} onChange={(e) => setWeek(e.target.value)} style={{ width: 150 }} aria-label="보고할 주" />
            <button className="btn sm acc" onClick={create}>
              그 주 보고 만들기
            </button>
          </>
        )}
      </div>
      {!list.length ? (
        <Card>
          <Empty>아직 주간 보고가 없어요. 날짜를 고르고 &lsquo;그 주 보고 만들기&rsquo;를 누르면 공정표 · 현장 사진으로 초안이 만들어져요.</Empty>
        </Card>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(180px, 220px) 1fr', gap: 12, alignItems: 'start' }}>
          <div className="card col" style={{ gap: 4, padding: 8 }}>
            {list.map((r) => (
              <button
                key={r.id}
                className={`btn sm ${r.id === sel ? 'acc' : 'ghost'}`}
                style={{ justifyContent: 'space-between', display: 'flex', width: '100%' }}
                onClick={() => setSel(r.id)}
              >
                <span>{range(r.data)}</span>
                <span className="xs">{r.status === 'PUBLISHED' ? '올림' : '초안'}</span>
              </button>
            ))}
          </div>
          {cur && <Editor key={cur.id + cur.updatedAt} r={cur} projectId={projectId} canWrite={canWrite} onChanged={(x) => (x ? setList((l) => l?.map((y) => (y.id === x.id ? x : y)) ?? null) : load())} />}
        </div>
      )}
    </div>
  );
}

function Editor({ r, projectId, canWrite, onChanged }: { r: Report; projectId: string; canWrite: boolean; onChanged: (r?: Report) => void }) {
  const [text, setText] = useState(r.text);
  const [ids, setIds] = useState<string[]>(r.photoIds);
  const [busy, setBusy] = useState(false);
  const dirty = text !== r.text || ids.join() !== r.photoIds.join();
  const d = r.data;
  const base = `projects/${projectId}/weeks/${r.id}`;

  const call = async (path: string, body?: Record<string, unknown>, method = 'POST', msg?: string) => {
    setBusy(true);
    try {
      const x = await api<Report>(path, { method, body });
      if (msg) toast(msg);
      onChanged(x ?? undefined);
      return true;
    } catch (e) {
      toast((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const save = () => call(base, { text, photoIds: ids }, 'PATCH', '저장했어요.');
  const publish = async () => {
    if (dirty && !(await call(base, { text, photoIds: ids }, 'PATCH'))) return;
    await call(`${base}/publish`, { on: true }, 'POST', '고객 페이지에 올렸어요. 이제 손님께 문자로 알려 주세요.');
  };
  const remove = async () => {
    if (!confirm(`${range(d)} 보고 초안을 지울까요?`)) return;
    setBusy(true);
    try {
      await api(base, { method: 'DELETE' });
      toast('지웠어요.');
      onChanged();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const toggle = (id: string) => setIds((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const locked = !canWrite;

  return (
    <div className="card col" style={{ gap: 10 }}>
      <div className="row wrap" style={{ gap: 8 }}>
        <span className="b">{range(d)} 주간 보고</span>
        <span className={`tag ${r.status === 'PUBLISHED' ? 'grn' : 'yel'}`}>{WEEK_REPORT_STATUS[r.status]}</span>
        <span className="grow" />
        {d.progress != null && (
          <span className="sm">
            공정률 <b>{d.progress}%</b>
            {d.prevProgress != null && d.progress > d.prevProgress && <span className="mut"> (+{d.progress - d.prevProgress}%)</span>}
          </span>
        )}
      </div>
      <div className="row wrap xs mut" style={{ gap: 12 }}>
        <span>마친 공정 {d.done.length}</span>
        <span>진행 중 {d.doing.length}</span>
        <span>이번 주 예정 {d.next.length}</span>
        <span>현장일지 {d.logs}건</span>
        <span>그 주 사진 {r.photos.length}장</span>
      </div>
      <div className="col" style={{ gap: 4 }}>
        <label className="xs mut">손님께 보낼 문구 (문자에는 고객 페이지 링크가 뒤에 붙어요)</label>
        <textarea value={text} rows={11} maxLength={900} disabled={locked} onChange={(e) => setText(e.target.value)} />
        <span className="xs mut" style={{ textAlign: 'right' }}>
          {msgBytes(text)}바이트 · 링크까지 장문 문자(LMS)로 가요
        </span>
      </div>
      <div className="col" style={{ gap: 6 }}>
        <span className="xs mut">
          고객 페이지에 같이 보일 사진 {ids.length}장 {r.photos.length === 0 && '· 그 주에 올린 현장 사진이 없어요 (현장일지 · 사진 탭에서 올리면 여기서 고를 수 있어요)'}
        </span>
        {r.photos.length > 0 && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(92px, 1fr))', gap: 6 }}>
            {r.photos.map((p) => {
              const on = ids.includes(p.id);
              return (
                <button
                  key={p.id}
                  disabled={locked}
                  onClick={() => toggle(p.id)}
                  title={p.caption ?? p.trade ?? ''}
                  style={{
                    position: 'relative',
                    aspectRatio: '1',
                    padding: 0,
                    borderRadius: 8,
                    overflow: 'hidden',
                    border: on ? '3px solid var(--acc2)' : '1px solid var(--line)',
                    opacity: on ? 1 : 0.55,
                    background: 'var(--line)',
                    cursor: locked ? 'default' : 'pointer',
                  }}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {p.url && <img src={p.url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />}
                  <span style={{ position: 'absolute', left: 0, right: 0, bottom: 0, fontSize: 10, color: '#fff', background: 'rgba(0,0,0,.5)', padding: '1px 4px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {on ? '✓ ' : ''}
                    {md(p.takenAt)} {p.trade ?? ''}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
      {canWrite && (
        <div className="row wrap" style={{ gap: 8 }}>
          {r.status === 'DRAFT' && (
            <>
              <button className="btn sm ghost dan" disabled={busy} onClick={remove}>
                지우기
              </button>
              <button
                className="btn sm ghost"
                disabled={busy}
                onClick={() => (!dirty || confirm('고친 문구 · 사진이 처음 초안으로 돌아가요. 다시 만들까요?')) && call(`${base}/rebuild`, undefined, 'POST', '공정표 · 사진으로 다시 만들었어요.')}
              >
                다시 만들기
              </button>
            </>
          )}
          <span className="grow" />
          {dirty && (
            <button className="btn sm" disabled={busy} onClick={save}>
              저장
            </button>
          )}
          {r.status === 'DRAFT' ? (
            <button className="btn sm acc" disabled={busy} onClick={publish}>
              고객 페이지에 올리기
            </button>
          ) : (
            <>
              <button className="btn sm ghost" disabled={busy} onClick={() => call(`${base}/publish`, { on: false }, 'POST', '고객 페이지에서 내렸어요.')}>
                내리기
              </button>
              <MessageButton kind="week.report" refId={r.id} label="손님께 문자" className="btn sm acc" />
            </>
          )}
        </div>
      )}
    </div>
  );
}
