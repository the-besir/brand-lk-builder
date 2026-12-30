'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { uploadPlanPhoto } from './interior';

export interface DesignAiStatus {
  /** left: 오늘 남은 장수, 하루 제한(RENDER_DAILY)이 없으면 null · used: 오늘 만든 장수 */
  render: { provider: 'gemini' | 'openai' | null; left: number | null; used?: number };
  plan: { ready: boolean };
  collectorOnline: boolean;
  styles: { key: string; label: string }[];
}
export interface DesignTaskRow {
  id: string;
  kind: 'render' | 'plan';
  status: 'running' | 'done' | 'failed';
  error: string | null;
  designId: string | null;
  shotId: string | null;
  input: Record<string, unknown>;
  createdAt: string;
}
interface Complex {
  no: string;
  name: string;
  type: string;
  address: string;
  households: number | null;
  year: number | null;
}
interface Pyeong {
  name: string;
  supplyM2: number | null;
  exclusiveM2: number | null;
  exclusivePyeong: number | null;
  planUrl: string | null;
  /** Claude 가 읽어 둔 평면도라 시안이 바로 생긴다 */
  remembered?: boolean;
}
interface LandJob {
  status: string;
  error: string | null;
  complexes: Complex[];
  complex: { no: string; name: string } | null;
  pyeongs: Pyeong[];
  /** 기억해 둔 검색 결과 */
  remembered?: boolean;
}

/** AI 일(렌더링 · 평면도 읽기) 목록을 진행 중인 동안 3초마다 다시 본다 */
export function useDesignTasks(q: string, onDone: () => void) {
  const [tasks, setTasks] = useState<DesignTaskRow[]>([]);
  const prev = useRef<Record<string, string>>({});
  const load = useCallback(() => {
    api<DesignTaskRow[]>(`designs/ai/tasks?${q}`)
      .then((ts) => {
        let finished = false;
        for (const t of ts) {
          if (prev.current[t.id] === 'running' && t.status !== 'running') {
            finished = true;
            if (t.status === 'failed') toast(`${t.kind === 'render' ? 'AI 실사화' : '평면도 읽기'} 실패: ${t.error ?? ''}`);
            else toast(t.kind === 'render' ? 'AI 실사화가 끝났어요. 캡처 모음에 생겼어요.' : '평면도로 새 시안을 만들었어요.');
          }
          prev.current[t.id] = t.status;
        }
        setTasks(ts);
        if (finished) onDone();
      })
      .catch(() => undefined);
  }, [q, onDone]);
  useEffect(load, [load]);
  const running = tasks.some((t) => t.status === 'running');
  useEffect(() => {
    if (!running) return;
    const h = setInterval(load, 3000);
    return () => clearInterval(h);
  }, [running, load]);
  return { tasks, running, reload: load };
}

const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

/** 오래 걸리는 일 진행 표시: 돌아가는 동그라미 · 무엇을 하는지 · 걸린 시간 */
export function Working({ title, detail, since }: { title: string; detail?: string; since: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const h = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(h);
  }, []);
  const sec = Math.max(0, Math.round((now - since) / 1000));
  return (
    <div className="lk-load" role="status" aria-live="polite">
      <span className="sp" aria-hidden />
      <span className="col grow" style={{ gap: 2 }}>
        <b>{title}</b>
        {detail && <span>{detail}</span>}
      </span>
      <span className="t">{sec < 60 ? `${sec}초` : `${Math.floor(sec / 60)}분 ${sec % 60}초`}</span>
    </div>
  );
}

type Progress = { title: string; detail?: string; since: number };

/**
 * 주소(단지 이름)로 네이버 부동산 평면도 찾기 → 평형 고르기 → Claude 가 방 배치로 읽어 새 시안.
 * 평면도 사진을 직접 올려도 된다(손님이 준 도면 · 분양 카탈로그).
 */
export function DesignImport({ leadId, defaultQuery, status, onStarted }: { leadId: string; defaultQuery: string; status: DesignAiStatus | null; onStarted: () => void }) {
  const [q, setQ] = useState(defaultQuery);
  const [progress, setProgress] = useState<Progress | null>(null);
  const busy = progress !== null;
  const setBusy = (title: string | null, detail?: string) => setProgress(title ? { title, detail, since: Date.now() } : null);
  const [job, setJob] = useState<LandJob | null>(null);
  const [addr, setAddr] = useState('');
  const [last, setLast] = useState<{ body: { query?: string; complexNo?: string }; address: string } | null>(null);
  const file = useRef<HTMLInputElement>(null);

  const search = async (body: { query?: string; complexNo?: string }, address = '', fresh = false) => {
    const title = body.complexNo ? '평형과 평면도를 불러오고 있어요' : '네이버 부동산에서 단지를 찾고 있어요';
    setBusy(title, fresh ? '네이버 부동산에서 새로 가져와요' : undefined);
    setAddr(address);
    setLast({ body, address });
    try {
      const r = await api<{ jobId: string | null; result?: LandJob }>('designs/land', { body: fresh ? { ...body, fresh } : body });
      // 기억해 둔 결과는 바로
      if (r.result) {
        setJob(r.result);
        return;
      }
      const jobId = r.jobId!;
      // 수집기는 3초마다 일을 찾고, 화면을 열어 둔 채라 몇 초면 끝난다. 처음엔 1초마다 보고 그 뒤엔 천천히 (최대 3분쯤)
      const t0 = Date.now();
      for (let i = 0; i < 100; i++) {
        await wait(i < 20 ? 1000 : 2000);
        const j = await api<LandJob>(`designs/land/${jobId}`);
        const waited = Date.now() - t0;
        // 지금 어느 단계인지 보여 준다
        setProgress((p) =>
          p && {
            ...p,
            detail:
              j.status === 'QUEUED'
                ? waited > 40_000
                  ? '맥미니 수집기가 다른 일을 끝내는 중이라 조금 더 걸려요'
                  : '맥미니 수집기에 맡겼어요. 곧 가져가요'
                : j.status === 'LEASED' || j.status === 'RUNNING'
                  ? '수집기가 네이버 부동산을 열어 읽고 있어요'
                  : p.detail,
          },
        );
        if (j.status === 'DONE') {
          setJob(j);
          if (!j.complexes.length && !j.pyeongs.length) toast('찾은 단지가 없어요. 단지 이름(예: 삼례 이지움)으로 찾아보세요.');
          return;
        }
        if (j.status === 'FAILED' || j.status === 'CANCELED') {
          toast(`찾지 못했어요: ${j.error ?? ''}`);
          return;
        }
      }
      toast('맥미니 수집기가 아직 끝내지 못했어요. 잠시 뒤 다시 눌러 주세요.');
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const fromPlan = async (body: Record<string, unknown>, quick = false) => {
    setBusy('평면도를 보내고 있어요');
    try {
      await api('designs/from-plan', { body: { leadId, ...body } });
      toast(quick ? '읽어 둔 평면도로 시안을 만들고 있어요. 몇 초 뒤 시안 목록에 생겨요.' : 'Claude 가 평면도를 읽고 있어요. 1~2분 뒤 시안 목록에 생겨요.');
      onStarted();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const upload = async (f: File) => {
    if (!/^image\/(jpeg|png|webp)$/.test(f.type)) return toast('jpg · png 사진만 올려 주세요.');
    setBusy('사진을 올리고 있어요');
    try {
      const fileId = await uploadPlanPhoto(f);
      await fromPlan({ fileId, label: '올린 평면도' });
    } catch (e) {
      toast((e as Error).message);
      setBusy(null);
    }
  };

  const planReady = status?.plan.ready ?? true;
  const short = (s: string) => s.replace(/\(.*?\)/g, '').trim().slice(0, 14);

  return (
    <div className="col" style={{ gap: 10, padding: 12, border: '1px solid var(--line)', borderRadius: 12 }}>
      <div className="row wrap" style={{ gap: 8 }}>
        <b className="sm">평면도로 시작</b>
        <span className="xs mut">
          단지 이름 · 주소로 네이버 부동산 평형별 평면도를 찾아 Claude 가 방 · 문 · 창을 읽어 시안을 만들어요. 한 번 찾은 단지와 읽은 평면도는 기억해 두고 다음부터 바로 써요.
        </span>
      </div>
      {!planReady && <div className="note xs">서버에 Claude 구독(CLAUDE_CODE_OAUTH_TOKEN)이 연결되지 않아 평면도를 읽을 수 없어요.</div>}
      {status && !status.collectorOnline && <div className="note xs">맥미니 수집기가 15분 넘게 연락이 없어요. 네이버 부동산 찾기는 수집기가 켜져야 돼요. 평면도 사진 올리기는 돼요.</div>}
      <div className="row wrap" style={{ gap: 6 }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && q.trim() && !busy && void search({ query: q.trim() })} placeholder="단지 이름 · 주소 (예: 삼례 이지움)" style={{ maxWidth: 280 }} />
        <button className="btn sm" disabled={busy || !q.trim()} onClick={() => search({ query: q.trim() })}>
          {busy ? '찾고 있어요' : '네이버 부동산에서 찾기'}
        </button>
        <button className="btn sm ghost" disabled={busy || !planReady} onClick={() => file.current?.click()}>
          평면도 사진 올리기
        </button>
        <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => (e.target.files?.[0] && void upload(e.target.files[0]), (e.target.value = ''))} />
      </div>
      {progress && <Working title={progress.title} detail={progress.detail} since={progress.since} />}
      {job && job.complexes.length > 0 && !job.pyeongs.length && (
        <div className="col" style={{ gap: 4 }}>
          <div className="row" style={{ gap: 6 }}>
            <span className="xs mut grow">단지를 골라 주세요</span>
            {job.remembered && last && (
              <button className="btn xs ghost" disabled={busy} onClick={() => search(last.body, last.address, true)} title="기억해 둔 결과 대신 네이버 부동산에서 다시 가져와요">
                네이버에서 새로 가져오기
              </button>
            )}
          </div>
          {job.complexes.map((c) => (
            <button key={c.no} className="row" disabled={busy} onClick={() => search({ complexNo: c.no }, c.address)} style={{ gap: 8, padding: '6px 8px', border: '1px solid var(--line)', borderRadius: 8, background: 'none', textAlign: 'left', cursor: 'pointer' }}>
              <b className="sm grow">{c.name}</b>
              <span className="xs mut">
                {[c.type, c.address, c.households ? `${c.households}세대` : '', c.year ? `${c.year}년` : ''].filter(Boolean).join(' · ')}
              </span>
            </button>
          ))}
        </div>
      )}
      {job && job.pyeongs.length > 0 && (
        <div className="col" style={{ gap: 6 }}>
          <div className="row" style={{ gap: 6 }}>
            <span className="xs mut grow">{job.complex?.name} · 평형을 골라 주세요 (공급 / 전용)</span>
            {job.remembered && last && (
              <button className="btn xs ghost" disabled={busy} onClick={() => search(last.body, last.address, true)} title="기억해 둔 결과 대신 네이버 부동산에서 다시 가져와요">
                네이버에서 새로 가져오기
              </button>
            )}
            <button className="btn xs ghost" onClick={() => setJob(null)}>
              다시 찾기
            </button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 8 }}>
            {job.pyeongs.map((p, i) => (
              <div key={i} className="col" style={{ gap: 4, padding: 6, border: '1px solid var(--line)', borderRadius: 10 }}>
                {p.planUrl ? (
                  <a href={p.planUrl} target="_blank" rel="noreferrer">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={p.planUrl} alt={`${p.name} 평면도`} referrerPolicy="no-referrer" style={{ width: '100%', aspectRatio: '4 / 3', objectFit: 'contain', background: '#fff', borderRadius: 6 }} />
                  </a>
                ) : (
                  <span className="xs mut" style={{ aspectRatio: '4 / 3', display: 'grid', placeItems: 'center' }}>
                    평면도 없음
                  </span>
                )}
                <b className="sm">{p.name}</b>
                <span className="xs mut">
                  {p.supplyM2 ?? '?'}㎡ / 전용 {p.exclusiveM2 ?? '?'}㎡{p.exclusivePyeong ? ` (${p.exclusivePyeong}평)` : ''}
                </span>
                <button
                  className="btn xs acc"
                  disabled={busy || !p.planUrl || !planReady}
                  onClick={() =>
                    fromPlan(
                      {
                        planUrl: p.planUrl,
                        label: `${short(job.complex?.name ?? '')} ${p.name}`.trim(),
                        exclusiveM2: p.exclusiveM2 ?? undefined,
                        complex: job.complex?.name,
                        address: addr || undefined,
                      },
                      !!p.remembered,
                    )
                  }
                >
                  {p.remembered ? '이 평면으로 시안 (바로)' : '이 평면으로 시안'}
                </button>
                {p.remembered && (
                  <button
                    className="btn xs ghost"
                    disabled={busy || !planReady}
                    title="읽어 둔 결과 대신 Claude 가 평면도를 다시 읽어요 (1~2분)"
                    onClick={() =>
                      fromPlan({
                        planUrl: p.planUrl,
                        label: `${short(job.complex?.name ?? '')} ${p.name}`.trim(),
                        exclusiveM2: p.exclusiveM2 ?? undefined,
                        complex: job.complex?.name,
                        address: addr || undefined,
                        fresh: true,
                      })
                    }
                  >
                    Claude 로 새로 읽기
                  </button>
                )}
              </div>
            ))}
          </div>
          <span className="xs mut">평면도 그림은 네이버 부동산 것이라 손님 견적 링크에는 내보내지 않고, 읽어 만든 3D 시안만 써요.</span>
        </div>
      )}
    </div>
  );
}
