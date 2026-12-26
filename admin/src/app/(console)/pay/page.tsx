'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { PAYMENT_METHODS, PAY_KIND, PAY_KIND_KEYS, PAY_STUB_STATUS, type PayKindKey, type PayStubStatusKey } from '@the-besir/shared';
import { Card, Empty, Kpi, toast } from '@the-besir/ui';
import { api, useMe } from '@the-besir/web/client';
import { TradeOptions } from '@/components/company-trades';
import { full, num, tel, today, won, type Project } from '@/components/interior';
import { DateInput } from '@/components/date-field';

interface Worker {
  id: string;
  name: string;
  kind: PayKindKey;
  trade: string | null;
  phone: string | null;
  bankAccount: string | null;
  monthly: number | null;
  daily: number | null;
  taxMode: 'DAILY_TAX' | 'FREELANCER' | 'NONE';
  memo: string | null;
  active: boolean;
}
interface Day {
  id: string;
  workerId: string;
  projectId: string | null;
  project: { id: string; name: string } | null;
  date: string;
  units: number;
  rate: number;
  amount: number;
}
interface Stub {
  id: string;
  workerId: string;
  worker: Worker;
  month: string;
  base: number;
  days: number;
  extra: number;
  deduction: number;
  deductionNote: string | null;
  net: number;
  status: PayStubStatusKey;
  paidAt: string | null;
  method: string | null;
  memo: string | null;
}
interface Stubs {
  month: string;
  stubs: Stub[];
  pending: { worker: Worker; base: number; days: number; tax: number }[];
}

const TAX_MODE = { DAILY_TAX: '일용근로소득세', FREELANCER: '3.3% (사업소득)', NONE: '공제 없음 · 직접' } as const;
const TABS = [
  { k: 'days', l: '출역표' },
  { k: 'stubs', l: '월 정산' },
  { k: 'workers', l: '인력' },
] as const;
const PALETTE = ['#2f7d4f', 'var(--tb-info-text)', 'var(--tb-warning-text)', '#8e44ad', 'var(--tb-danger-text)', '#16a085', '#7f8c2d', '#d35400'];
const shiftMonth = (m: string, n: number) => {
  const d = new Date(`${m}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 7);
};

/**
 * 급여 관리 (원가 메뉴): 출역표(사람 × 날짜, 현장별) → 월 정산(기본 + 수당 − 공제 = 실지급) → 지급 완료.
 * 현장에 붙인 출역은 그 현장 손익의 인건비가 된다. 공제 제안값은 일용근로소득세 또는 3.3%, 4대보험 · 간이세액은 직접 넣는다.
 */
export default function PayPage() {
  const { me } = useMe();
  const canWrite = me?.access.pay === 'WRITE';
  const [tab, setTab] = useState<(typeof TABS)[number]['k']>('days');
  const [month, setMonth] = useState(today().slice(0, 7));
  const [workers, setWorkers] = useState<Worker[] | null>(null);
  const [showAll, setShowAll] = useState(false);

  const loadWorkers = useCallback(() => {
    api<Worker[]>(`pay/workers${showAll ? '?all=1' : ''}`)
      .then(setWorkers)
      .catch((e: Error) => toast(e.message));
  }, [showAll]);
  useEffect(loadWorkers, [loadWorkers]);

  return (
    <div className="col" style={{ gap: 14 }}>
      <div className="row wrap" style={{ gap: 8 }}>
        <div className="tabs">
          {TABS.map((t) => (
            <button key={t.k} className={`tab ${tab === t.k ? 'on' : ''}`} onClick={() => setTab(t.k)}>
              {t.l}
            </button>
          ))}
        </div>
        <span className="grow" />
        {tab !== 'workers' && (
          <div className="row" style={{ gap: 4 }}>
            <button className="btn sm ghost" onClick={() => setMonth(shiftMonth(month, -1))}>
              ◀
            </button>
            <b style={{ minWidth: 90, textAlign: 'center' }}>
              {month.slice(0, 4)}년 {Number(month.slice(5))}월
            </b>
            <button className="btn sm ghost" onClick={() => setMonth(shiftMonth(month, 1))}>
              ▶
            </button>
          </div>
        )}
      </div>
      {!workers ? (
        <Card>
          <Empty>불러오는 중…</Empty>
        </Card>
      ) : tab === 'days' ? (
        <DaysTab month={month} workers={workers.filter((w) => w.active && w.kind === 'DAILY')} canWrite={canWrite} />
      ) : tab === 'stubs' ? (
        <StubsTab month={month} canWrite={canWrite} />
      ) : (
        <WorkersTab workers={workers} canWrite={canWrite} showAll={showAll} setShowAll={setShowAll} onChanged={loadWorkers} />
      )}
    </div>
  );
}

/* ── 출역표 ── */

function DaysTab({ month, workers, canWrite }: { month: string; workers: Worker[]; canWrite: boolean }) {
  const [days, setDays] = useState<Day[] | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [pid, setPid] = useState('');

  useEffect(() => {
    setDays(null);
    api<Day[]>(`pay/days?month=${month}`)
      .then(setDays)
      .catch((e: Error) => toast(e.message));
  }, [month]);
  useEffect(() => {
    api<Project[]>('projects')
      .then((ps) => {
        const act = ps.filter((p) => p.status !== 'AFTER_SERVICE');
        setProjects(act);
        setPid((x) => x || act.find((p) => p.status === 'IN_PROGRESS' || p.status === 'STARTED')?.id || act[0]?.id || '');
      })
      .catch(() => setProjects([]));
  }, []);

  const color = useMemo(() => {
    const m = new Map<string, string>();
    projects.forEach((p, i) => m.set(p.id, PALETTE[i % PALETTE.length]!));
    return m;
  }, [projects]);
  const n = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate();
  const dates = Array.from({ length: n }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
  const cell = (wid: string, d: string) => days?.find((x) => x.workerId === wid && x.date === d);
  const t = today();

  const click = async (w: Worker, d: string) => {
    if (!canWrite) return;
    const c = cell(w.id, d);
    // 빈 칸 → 1 → 0.5 → 빈 칸. 고른 현장으로 기록
    const units = !c ? 1 : c.units === 1 ? 0.5 : 0;
    try {
      setDays(await api<Day[]>('pay/days', { method: 'PUT', body: { workerId: w.id, date: d, units, projectId: pid || null } }));
    } catch (e) {
      toast((e as Error).message);
    }
  };

  const byProject = useMemo(() => {
    const m = new Map<string, { name: string; units: number; amount: number }>();
    for (const x of days ?? []) {
      const k = x.projectId ?? '';
      const v = m.get(k) ?? { name: x.project?.name ?? '현장 없음', units: 0, amount: 0 };
      v.units += x.units;
      v.amount += x.amount;
      m.set(k, v);
    }
    return [...m.entries()];
  }, [days]);

  return (
    <div className="col" style={{ gap: 12 }}>
      {canWrite && (
        <div className="row wrap" style={{ gap: 8 }}>
          <span className="sm">기록할 현장</span>
          <select value={pid} onChange={(e) => setPid(e.target.value)} style={{ width: 'auto', minWidth: 220 }}>
            <option value="">현장 없음 (사무실 · 기타)</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          {pid && <span style={{ width: 14, height: 14, borderRadius: 4, background: color.get(pid) }} />}
          <span className="xs mut">칸을 누르면 1일 → 반일 → 지우기. 고른 현장으로 기록돼요.</span>
        </div>
      )}
      <Card>
        {!days ? (
          <Empty>불러오는 중…</Empty>
        ) : workers.length === 0 ? (
          <Empty>일당 인력이 없어요. &lsquo;인력&rsquo; 탭에서 현장 인력을 먼저 넣어 주세요.</Empty>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ borderCollapse: 'collapse', fontSize: 12 }}>
              <thead>
                <tr>
                  <th style={{ position: 'sticky', left: 0, background: 'var(--card, var(--bg))', minWidth: 110 }}>인력</th>
                  {dates.map((d) => {
                    const wd = new Date(`${d}T00:00:00Z`).getUTCDay();
                    return (
                      <th key={d} style={{ textAlign: 'center', padding: '4px 2px', minWidth: 26, color: wd === 0 ? 'var(--red)' : wd === 6 ? 'var(--blu, #2a62b8)' : undefined, background: d === t ? 'var(--bg3)' : undefined }}>
                        {Number(d.slice(8))}
                        <div className="xs mut">{'일월화수목금토'[wd]}</div>
                      </th>
                    );
                  })}
                  <th style={{ textAlign: 'right' }}>일수</th>
                  <th style={{ textAlign: 'right' }}>금액</th>
                </tr>
              </thead>
              <tbody>
                {workers.map((w) => {
                  const mine = days.filter((x) => x.workerId === w.id);
                  return (
                    <tr key={w.id}>
                      <td style={{ position: 'sticky', left: 0, background: 'var(--card, var(--bg))', whiteSpace: 'nowrap' }}>
                        <b>{w.name}</b>
                        <div className="xs mut">
                          {w.trade ?? ''} {w.daily ? `${full(w.daily)}` : ''}
                        </div>
                      </td>
                      {dates.map((d) => {
                        const c = cell(w.id, d);
                        const bg = c ? (color.get(c.projectId ?? '') ?? '#7f8c8d') : undefined;
                        return (
                          <td
                            key={d}
                            onClick={() => click(w, d)}
                            title={c ? `${c.project?.name ?? '현장 없음'} · ${c.units}일 · ${full(c.amount)}원` : ''}
                            style={{ textAlign: 'center', padding: 2, cursor: canWrite ? 'pointer' : 'default', border: '1px solid var(--line)' }}
                          >
                            {c && (
                              <span style={{ display: 'block', borderRadius: 4, background: bg, color: '#fff', fontWeight: 600, lineHeight: '20px', opacity: c.units < 1 ? 0.65 : 1 }}>
                                {c.units === 1 ? '1' : '½'}
                              </span>
                            )}
                          </td>
                        );
                      })}
                      <td style={{ textAlign: 'right' }}>{mine.reduce((a, x) => a + x.units, 0) || ''}</td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{full(mine.reduce((a, x) => a + x.amount, 0)) || ''}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {byProject.length > 0 && (
        <Card title="현장별 인건비 (이 달)">
          <div className="row wrap" style={{ gap: 16 }}>
            {byProject.map(([k, v]) => (
              <div key={k} className="row" style={{ gap: 6 }}>
                <span style={{ width: 12, height: 12, borderRadius: 3, background: color.get(k) ?? '#7f8c8d' }} />
                <span className="sm">
                  {v.name} · {v.units}일 · <b>{full(v.amount)}원</b>
                </span>
              </div>
            ))}
          </div>
          <div className="xs mut" style={{ marginTop: 8 }}>
            현장에 붙인 출역은 수금 · 손익의 실지출(인건비)에 들어가요.
          </div>
        </Card>
      )}
    </div>
  );
}

/* ── 월 정산 ── */

function StubsTab({ month, canWrite }: { month: string; canWrite: boolean }) {
  const [d, setD] = useState<Stubs | null>(null);
  const [paying, setPaying] = useState<Stub | null>(null);
  const [edit, setEdit] = useState<Record<string, { extra: string; deduction: string; note: string }>>({});

  useEffect(() => {
    setD(null);
    setEdit({});
    api<Stubs>(`pay/stubs?month=${month}`)
      .then(setD)
      .catch((e: Error) => toast(e.message));
  }, [month]);

  const run = async (path: string, method: string, body: Record<string, unknown> | undefined, msg: string) => {
    try {
      setD(await api<Stubs>(path, { method, body }));
      toast(msg);
      return true;
    } catch (e) {
      toast((e as Error).message);
      return false;
    }
  };

  if (!d) {
    return (
      <Card>
        <Empty>불러오는 중…</Empty>
      </Card>
    );
  }
  const sum = (f: (s: Stub) => number) => d.stubs.reduce((a, s) => a + f(s), 0);
  const paid = d.stubs.filter((s) => s.status === 'PAID');

  return (
    <div className="col" style={{ gap: 12 }}>
      <div className="grid g4">
        <Kpi label="지급할 돈 (실지급)" value={won(sum((s) => (s.status === 'DRAFT' ? s.net : 0))) || '0원'} sub={`정산 중 ${d.stubs.length - paid.length}명`} />
        <Kpi label="지급 완료" value={won(paid.reduce((a, s) => a + s.net, 0)) || '0원'} sub={`${paid.length}명`} />
        <Kpi label="세전 합계" value={won(sum((s) => s.base + s.extra)) || '0원'} sub="기본 + 수당" />
        <Kpi label="공제 합계" value={won(sum((s) => s.deduction)) || '0원'} sub="세금 · 보험 · 가불" />
      </div>

      {d.pending.length > 0 && (
        <div className="note row wrap" style={{ gap: 8 }}>
          <span className="sm">
            아직 정산을 안 만든 사람 {d.pending.length}명: {d.pending.map((p) => `${p.worker.name}(${won(p.base)})`).join(', ')}
          </span>
          <span className="grow" />
          {canWrite && (
            <button className="btn sm acc" onClick={() => run('pay/stubs/generate', 'POST', { month }, '이 달 정산을 만들었어요.')}>
              이 달 정산 만들기
            </button>
          )}
        </div>
      )}

      <Card>
        {d.stubs.length === 0 ? (
          <Empty>이 달 정산이 없어요. 출역을 기록하거나 월급 직원이 있으면 &lsquo;이 달 정산 만들기&rsquo;를 눌러요.</Empty>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ minWidth: 980 }}>
              <thead>
                <tr>
                  <th>이름</th>
                  <th style={{ textAlign: 'right' }}>출역</th>
                  <th style={{ textAlign: 'right' }}>기본</th>
                  <th style={{ width: 120 }}>수당</th>
                  <th style={{ width: 220 }}>공제</th>
                  <th style={{ textAlign: 'right' }}>실지급</th>
                  <th>계좌</th>
                  <th>상태</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {d.stubs.map((s) => {
                  const e = edit[s.id] ?? { extra: String(s.extra || ''), deduction: String(s.deduction || ''), note: s.deductionNote ?? '' };
                  const draft = s.status === 'DRAFT' && canWrite;
                  const changed = draft && ((num(e.extra) ?? 0) !== s.extra || (num(e.deduction) ?? 0) !== s.deduction || e.note !== (s.deductionNote ?? ''));
                  const set = (p: Partial<typeof e>) => setEdit((x) => ({ ...x, [s.id]: { ...e, ...p } }));
                  const net = s.base + (num(e.extra) ?? 0) - (num(e.deduction) ?? 0);
                  return (
                    <tr key={s.id}>
                      <td>
                        <b>{s.worker.name}</b>
                        <div className="xs mut">
                          {PAY_KIND[s.worker.kind]}
                          {s.worker.trade ? ` · ${s.worker.trade}` : ''}
                        </div>
                      </td>
                      <td style={{ textAlign: 'right' }}>{s.worker.kind === 'DAILY' ? `${s.days}일` : '–'}</td>
                      <td style={{ textAlign: 'right' }}>{full(s.base)}</td>
                      <td>{draft ? <input inputMode="numeric" value={e.extra ? full(num(e.extra)) : ''} onChange={(x) => set({ extra: x.target.value })} placeholder="0" /> : full(s.extra)}</td>
                      <td>
                        {draft ? (
                          <div className="col" style={{ gap: 4 }}>
                            <input inputMode="numeric" value={e.deduction ? full(num(e.deduction)) : ''} onChange={(x) => set({ deduction: x.target.value })} placeholder="0" />
                            <input value={e.note} onChange={(x) => set({ note: x.target.value })} placeholder="예: 소득세 · 고용보험 · 가불" style={{ fontSize: 12 }} />
                          </div>
                        ) : (
                          <>
                            {full(s.deduction)}
                            {s.deductionNote && <div className="xs mut">{s.deductionNote}</div>}
                          </>
                        )}
                      </td>
                      <td style={{ textAlign: 'right' }} className="b">
                        {full(draft ? net : s.net)}
                      </td>
                      <td className="xs">
                        {s.worker.bankAccount ?? <span className="mut">–</span>}
                        {s.worker.phone && <div className="mut">{tel(s.worker.phone)}</div>}
                      </td>
                      <td>
                        <span className={`tag ${s.status === 'PAID' ? 'grn' : 'yel'}`}>{PAY_STUB_STATUS[s.status]}</span>
                        {s.paidAt && (
                          <div className="xs mut">
                            {s.paidAt.slice(5).replace('-', '.')} {s.method ?? ''}
                          </div>
                        )}
                      </td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        {draft && changed && (
                          <button
                            className="btn sm acc"
                            onClick={async () => {
                              if (await run(`pay/stubs/${s.id}`, 'PATCH', { extra: num(e.extra) ?? 0, deduction: num(e.deduction) ?? 0, deductionNote: e.note || null }, '저장했어요.'))
                                setEdit((x) => {
                                  const n = { ...x };
                                  delete n[s.id];
                                  return n;
                                });
                            }}
                          >
                            저장
                          </button>
                        )}
                        {draft && !changed && (
                          <>
                            <button className="btn sm ghost" title="출역 · 월급으로 기본급과 공제 제안값을 다시 계산" onClick={() => run(`pay/stubs/${s.id}`, 'PATCH', { recalc: true }, '다시 계산했어요.')}>
                              다시 계산
                            </button>
                            <button className="btn sm" onClick={() => setPaying(s)}>
                              지급 완료
                            </button>
                            <button className="btn sm ghost" onClick={() => confirm(`${s.worker.name} 님 정산을 지울까요?`) && run(`pay/stubs/${s.id}`, 'DELETE', undefined, '지웠어요.')}>
                              지우기
                            </button>
                          </>
                        )}
                        {s.status === 'PAID' && canWrite && (
                          <button className="btn sm ghost" onClick={() => confirm('정산 중으로 되돌릴까요?') && run(`pay/stubs/${s.id}`, 'PATCH', { status: 'DRAFT' }, '정산 중으로 되돌렸어요.')}>
                            되돌리기
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <div className="xs mut">
        공제는 제안값이에요(일당: 일용근로소득세 = (일당 − 15만원) × 2.7% + 지방세, 3.3%: 사업소득). 4대보험 · 간이세액 · 가불은 직접 넣어 주세요. 신고 전 세무사 확인을 권해요. 지급 완료한 달은 출역을 바꿀 수 없어요.
      </div>
      {paying && (
        <PayDialog
          s={paying}
          onClose={() => setPaying(null)}
          onPay={async (b) => {
            if (await run(`pay/stubs/${paying.id}`, 'PATCH', { status: 'PAID', ...b }, '지급 완료로 바꿨어요.')) setPaying(null);
          }}
        />
      )}
    </div>
  );
}

function PayDialog({ s, onClose, onPay }: { s: Stub; onClose: () => void; onPay: (b: Record<string, unknown>) => void }) {
  const [f, setF] = useState({ paidAt: today(), method: '계좌이체' as string });
  return (
    <div className="modal show" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="box col" style={{ gap: 10 }}>
        <h2 style={{ margin: 0 }}>급여 지급</h2>
        <div className="sm">
          {s.worker.name} · {s.month} · 실지급 <b>{full(s.net)}원</b>
          {s.worker.bankAccount && <div className="xs mut">{s.worker.bankAccount}</div>}
        </div>
        <div className="fg fg2">
          <div>
            <label>지급일</label>
            <DateInput value={f.paidAt} onChange={(e) => setF({ ...f, paidAt: e.target.value })} />
          </div>
          <div>
            <label>방법</label>
            <select value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}>
              {PAYMENT_METHODS.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          </div>
        </div>
        <div className="row">
          <span className="grow" />
          <button className="btn ghost" onClick={onClose}>
            취소
          </button>
          <button className="btn acc" onClick={() => onPay(f)}>
            지급 완료로
          </button>
        </div>
      </div>
    </div>
  );
}

/* ── 인력 ── */

function WorkersTab({
  workers,
  canWrite,
  showAll,
  setShowAll,
  onChanged,
}: {
  workers: Worker[];
  canWrite: boolean;
  showAll: boolean;
  setShowAll: (v: boolean) => void;
  onChanged: () => void;
}) {
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const save = async (id: string | 'new', body: Record<string, unknown>) => {
    try {
      await api(id === 'new' ? 'pay/workers' : `pay/workers/${id}`, { method: id === 'new' ? 'POST' : 'PATCH', body });
      toast(id === 'new' ? '인력을 넣었어요.' : '고쳤어요.');
      setEditing(null);
      onChanged();
    } catch (e) {
      toast((e as Error).message);
    }
  };
  return (
    <div className="col" style={{ gap: 12 }}>
      <div className="row" style={{ gap: 8 }}>
        <label className="row sm" style={{ gap: 4, width: 'auto', margin: 0 }}>
          <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} style={{ width: 'auto' }} />
          그만둔 사람도 보기
        </label>
        <span className="grow" />
        {canWrite && (
          <button className="btn sm acc" onClick={() => setEditing(editing === 'new' ? null : 'new')}>
            {editing === 'new' ? '닫기' : '+ 인력'}
          </button>
        )}
      </div>
      {editing === 'new' && <WorkerForm onCancel={() => setEditing(null)} onSave={(b) => save('new', b)} />}
      <Card>
        {workers.length === 0 ? (
          <Empty>인력이 없어요. 직원(월급)과 현장 인력(일당)을 넣어 주세요.</Empty>
        ) : (
          <table>
            <thead>
              <tr>
                <th>이름</th>
                <th>구분</th>
                <th style={{ textAlign: 'right' }}>급여</th>
                <th>공제</th>
                <th>연락처 · 계좌</th>
                {canWrite && <th />}
              </tr>
            </thead>
            <tbody>
              {workers.map((w) =>
                editing === w.id ? (
                  <tr key={w.id}>
                    <td colSpan={6}>
                      <WorkerForm w={w} onCancel={() => setEditing(null)} onSave={(b) => save(w.id, b)} />
                    </td>
                  </tr>
                ) : (
                  <tr key={w.id} style={{ opacity: w.active ? 1 : 0.5 }}>
                    <td>
                      <b>{w.name}</b>
                      {!w.active && <span className="tag" style={{ marginLeft: 6 }}>그만둠</span>}
                      {w.memo && <div className="xs mut">{w.memo}</div>}
                    </td>
                    <td>
                      {PAY_KIND[w.kind]}
                      {w.trade && <span className="sm mut"> · {w.trade}</span>}
                    </td>
                    <td style={{ textAlign: 'right' }}>{w.kind === 'MONTHLY' ? `월 ${full(w.monthly)}` : `일 ${full(w.daily)}`}</td>
                    <td className="sm">{TAX_MODE[w.taxMode]}</td>
                    <td className="sm">
                      {tel(w.phone)}
                      {w.bankAccount && <div className="xs mut">{w.bankAccount}</div>}
                    </td>
                    {canWrite && (
                      <td style={{ textAlign: 'right' }}>
                        <button className="btn sm ghost" onClick={() => setEditing(w.id)}>
                          고치기
                        </button>
                      </td>
                    )}
                  </tr>
                ),
              )}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}

function WorkerForm({ w, onSave, onCancel }: { w?: Worker; onSave: (b: Record<string, unknown>) => void; onCancel: () => void }) {
  const [f, setF] = useState({
    name: w?.name ?? '',
    kind: w?.kind ?? ('DAILY' as PayKindKey),
    trade: w?.trade ?? '',
    pay: String((w?.kind === 'MONTHLY' ? w?.monthly : w?.daily) ?? ''),
    taxMode: w?.taxMode ?? 'DAILY_TAX',
    phone: tel(w?.phone),
    bankAccount: w?.bankAccount ?? '',
    memo: w?.memo ?? '',
    active: w?.active ?? true,
  });
  const submit = () => {
    if (!f.name.trim()) return toast('이름을 넣어 주세요.');
    const amount = num(f.pay);
    const b: Record<string, unknown> = {
      name: f.name,
      kind: f.kind,
      trade: f.trade || (w ? null : undefined),
      taxMode: f.taxMode,
      phone: f.phone || (w ? null : undefined),
      bankAccount: f.bankAccount || (w ? null : undefined),
      memo: f.memo || (w ? null : undefined),
      ...(f.kind === 'MONTHLY' ? { monthly: amount ?? (w ? null : undefined) } : { daily: amount ?? (w ? null : undefined) }),
    };
    if (w) b.active = f.active;
    onSave(b);
  };
  return (
    <div className="note col" style={{ gap: 8 }}>
      <div className="fg fg2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))' }}>
        <div>
          <label>이름</label>
          <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </div>
        <div>
          <label>구분</label>
          <select
            value={f.kind}
            onChange={(e) => {
              const kind = e.target.value as PayKindKey;
              setF({ ...f, kind, taxMode: kind === 'DAILY' ? 'DAILY_TAX' : 'NONE' });
            }}
          >
            {PAY_KIND_KEYS.map((k) => (
              <option key={k} value={k}>
                {PAY_KIND[k]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label>{f.kind === 'MONTHLY' ? '월급 (세전, 원)' : '일당 (세전, 원)'}</label>
          <input inputMode="numeric" value={f.pay ? full(num(f.pay)) : ''} onChange={(e) => setF({ ...f, pay: e.target.value })} />
        </div>
        <div>
          <label>공제 제안</label>
          <select value={f.taxMode} onChange={(e) => setF({ ...f, taxMode: e.target.value as Worker['taxMode'] })}>
            {Object.entries(TAX_MODE).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </div>
        {f.kind === 'DAILY' && (
          <div>
            <label>공종</label>
            <select value={f.trade} onChange={(e) => setF({ ...f, trade: e.target.value })}>
              <option value="">–</option>
              <TradeOptions />
            </select>
          </div>
        )}
        <div>
          <label>연락처</label>
          <input value={f.phone} inputMode="tel" onChange={(e) => setF({ ...f, phone: e.target.value })} placeholder="010-0000-0000" />
        </div>
        <div>
          <label>계좌 (은행 · 번호 · 예금주)</label>
          <input value={f.bankAccount} onChange={(e) => setF({ ...f, bankAccount: e.target.value })} />
        </div>
        <div style={{ gridColumn: '1 / -1' }}>
          <label>메모</label>
          <input value={f.memo} onChange={(e) => setF({ ...f, memo: e.target.value })} placeholder="예: 반장, 장비 보유" />
        </div>
      </div>
      <div className="row">
        {w && (
          <label className="row sm" style={{ gap: 4, width: 'auto', margin: 0 }}>
            <input type="checkbox" checked={!f.active} onChange={(e) => setF({ ...f, active: !e.target.checked })} style={{ width: 'auto' }} />
            그만둠
          </label>
        )}
        <span className="grow" />
        <button className="btn sm ghost" onClick={onCancel}>
          취소
        </button>
        <button className="btn sm acc" onClick={submit}>
          {w ? '고치기' : '넣기'}
        </button>
      </div>
    </div>
  );
}
