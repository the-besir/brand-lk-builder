'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Icon, toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { useCompanyTrades } from './company-trades';
import { today } from './interior';
import { Modal, copyText, hit } from './projx-kit';
import { QrDialog, QrPending, useSiteQr } from './site-qr';

/** 현장 출근부: 날짜 띠에서 날을 고르고, 그날 나온 사람을 카드로 적는다 (공수 0.5 단위). 급여의 출역(PayDay)과 같은 자료 */

interface Rec {
  id: string;
  workerId: string;
  name: string;
  trade: string | null;
  date: string;
  units: number;
  memo: string | null;
  rate?: number;
}
interface Worker {
  id: string;
  name: string;
  trade: string | null;
}
interface Labor {
  month: string;
  records: Rec[];
  workers: Worker[];
  tasks: { trade: string; name: string; startDate: string; endDate: string }[];
}

const WD = '일월화수목금토';
const addMonth = (m: string, n: number) => {
  const d = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1 + n, 1));
  return d.toISOString().slice(0, 7);
};
const daysIn = (m: string) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).getUTCDate();
const units = (n: number) => (Number.isInteger(n) ? `${n}` : n.toFixed(1));

export function LaborDialog({ p, canWrite, onClose }: { p: { id: string; name: string }; canWrite: boolean; onClose: () => void }) {
  const now = today();
  const [month, setMonth] = useState(now.slice(0, 7));
  const [day, setDay] = useState(now);
  const [d, setD] = useState<Labor | null>(null);
  const [busy, setBusy] = useState(false);
  const [how, setHow] = useState<'list' | 'name' | 'none'>('list');
  const [q, setQ] = useState('');
  const [name, setName] = useState('');
  const [trade, setTrade] = useState('');
  const [view, setView] = useState<'day' | 'sheet' | 'cal'>('day');
  const strip = useRef<HTMLDivElement>(null);
  const [qr, setQr] = useSiteQr(p.id);
  const [qrOpen, setQrOpen] = useState(false);

  const load = useCallback(
    (m: string) => {
      api<Labor>(`projx/${p.id}/labor?month=${m}`)
        .then(setD)
        .catch((e: Error) => toast(e.message));
    },
    [p.id],
  );
  useEffect(() => load(month), [load, month]);
  // 고른 날이 띠 가운데로 오게
  useEffect(() => {
    strip.current?.querySelector<HTMLElement>('button.on')?.scrollIntoView({ inline: 'center', block: 'nearest' });
  }, [day, d?.month, view]);

  const move = (n: number) => {
    const m = addMonth(month, n);
    setMonth(m);
    setDay(m === now.slice(0, 7) ? now : `${m}-01`);
  };

  const recs = useMemo(() => d?.records ?? [], [d]);
  const byDay = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of recs) m.set(r.date, (m.get(r.date) ?? 0) + r.units);
    return m;
  }, [recs]);
  const mine = recs.filter((r) => r.date === day);
  const total = recs.reduce((a, r) => a + r.units, 0);
  const people = useMemo(() => {
    const m = new Map<string, { id: string; name: string; trade: string | null; n: number }>();
    for (const r of recs) m.set(r.workerId, { id: r.workerId, name: r.name, trade: r.trade, n: (m.get(r.workerId)?.n ?? 0) + r.units });
    return [...m.values()].sort((a, b) => b.n - a.n);
  }, [recs]);
  const company = useCompanyTrades();
  const plan = [...new Set((d?.tasks ?? []).filter((t) => t.startDate <= day && day <= t.endDate).map((t) => t.trade))];
  const free = (d?.workers ?? []).filter((w) => !mine.some((r) => r.workerId === w.id) && (hit(w.name, q) || hit(w.trade, q)));

  const put = async (body: Record<string, unknown>, msg?: string) => {
    if (busy) return false;
    setBusy(true);
    try {
      setD(await api<Labor>(`projx/${p.id}/labor`, { method: 'PUT', body: { date: day, ...body } }));
      if (msg) toast(msg);
      return true;
    } catch (e) {
      toast((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const step = (r: Rec, diff: number) => {
    const next = Math.max(0, Math.min(50, r.units + diff));
    void put({ workerId: r.workerId, units: next }, next === 0 ? `${r.name} 님을 이날에서 뺐어요.` : undefined);
  };
  const addTyped = async () => {
    if (how === 'name' && !name.trim()) return toast('이름을 적어 주세요.');
    if (await put(how === 'none' ? { unnamed: true, trade: trade || undefined, units: 1 } : { name: name.trim(), trade: trade || undefined, units: 1 }, '더했어요.')) setName('');
  };
  const copyPrev = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const r = await api<Labor & { copied: number }>(`projx/${p.id}/labor/copy`, { method: 'POST', body: { date: day } });
      setD(r);
      toast(r.copied ? `앞 기록에서 ${r.copied}명을 가져왔어요.` : '이미 다 적혀 있어요.');
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  /** 표에서 칸을 누르면 빈칸 → 1 → 0.5 → 빈칸 */
  const cell = (id: string, date: string, now: number) => void put({ workerId: id, date, units: now === 0 ? 1 : now === 1 ? 0.5 : 0 });
  /** 이번 달 인력 현황을 카톡에 붙일 글로 */
  const report = () => {
    const trades = new Map<string, number>();
    for (const r of recs) trades.set(r.trade ?? '공정 없음', (trades.get(r.trade ?? '공정 없음') ?? 0) + r.units);
    const lines = [
      `[${p.name}] ${Number(month.slice(5, 7))}월 인력 현황`,
      `총 ${units(total)}공수 · ${people.length}명 · ${byDay.size}일`,
      '',
      '■ 공정별',
      ...[...trades].sort((a, b) => b[1] - a[1]).map(([t, n]) => `- ${t} ${units(n)}공수`),
      '',
      '■ 사람별',
      ...people.map((x) => `- ${x.name}${x.trade ? ` (${x.trade})` : ''} ${units(x.n)}공수`),
    ];
    void copyText(lines.join('\n'), '이번 달 인력 현황을 복사했어요. 카톡에 붙여 넣어 주세요.');
  };
  const days = Array.from({ length: daysIn(month) }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
  const wd = (v: string) => new Date(`${v}T00:00:00Z`).getUTCDay();

  const y = Number(month.slice(0, 4));
  const mo = Number(month.slice(5, 7));
  return (
    <Modal title="현장 출근부" onClose={onClose} wide className="lk-st-lab">
      <div className="lk-st-labtop" data-guard-skip>
        <span className="sm mut">{p.name}</span>
        <span className="grow" />
        <div className="mon">
          <button className="btn sm" onClick={() => move(-1)} aria-label="앞 달">
            <Icon name="chevL" size={16} />
          </button>
          <b>
            {y}년 {mo}월
          </b>
          <button className="btn sm" onClick={() => move(1)} aria-label="다음 달">
            <Icon name="chevR" size={16} />
          </button>
        </div>
      </div>

      <div className="lk-st-sum">
        <div>
          <span>이번 달 공수</span>
          <b>{units(total)}</b>
        </div>
        <div>
          <span>나온 사람</span>
          <b>{people.length}명</b>
        </div>
        <div>
          <span>일한 날</span>
          <b>{byDay.size}일</b>
        </div>
      </div>

      <div className="lk-bar" data-guard-skip>
        <div className="seg" role="tablist" aria-label="보기">
          {(
            [
              ['day', '날짜별'],
              ['sheet', '표'],
              ['cal', '달력'],
            ] as const
          ).map(([k, l]) => (
            <button key={k} role="tab" aria-selected={view === k} className={view === k ? 'on' : ''} onClick={() => setView(k)}>
              {l}
            </button>
          ))}
        </div>
        <span className="grow" />
        <button className="btn sm" onClick={() => setQrOpen(true)}>
          출퇴근 QR
        </button>
        <button className="btn sm" disabled={!recs.length} onClick={report}>
          <Icon name="copy" size={16} />
          이번 달 현황 복사
        </button>
      </div>

      {qr && <QrPending projectId={p.id} d={qr} canWrite={canWrite} onChange={(v) => (setQr(v), load(month))} />}
      {qrOpen && <QrDialog p={p} canWrite={canWrite} onClose={() => (setQrOpen(false), load(month))} />}

      {view === 'sheet' &&
        (people.length === 0 ? (
          <p className="sm mut">이번 달에 적은 사람이 없어요. 날짜별 보기에서 사람을 더해 주세요.</p>
        ) : (
          <div className="lk-st-sheet" data-guard-skip style={{ '--n': days.length } as CSSProperties}>
            <div className="r hd">
              <span>이름</span>
              {days.map((v) => (
                <span key={v} className={`${wd(v) === 0 ? 'sun' : ''} ${v === now ? 'now' : ''}`}>
                  {Number(v.slice(8))}
                </span>
              ))}
              <span>합계</span>
            </div>
            {people.map((x) => (
              <div key={x.id} className="r">
                <span>
                  {x.name}
                  {x.trade && <small>{x.trade}</small>}
                </span>
                {days.map((v) => {
                  const n = recs.filter((r) => r.workerId === x.id && r.date === v).reduce((a, r) => a + r.units, 0);
                  return (
                    <button key={v} className={n ? 'v' : ''} disabled={!canWrite || busy} aria-label={`${x.name} ${Number(v.slice(8))}일 ${units(n)}공수`} onClick={() => cell(x.id, v, n)}>
                      {n ? units(n) : ''}
                    </button>
                  );
                })}
                <b>{units(x.n)}</b>
              </div>
            ))}
          </div>
        ))}
      {view === 'cal' && (
        <div className="lk-st-mcal" data-guard-skip>
          {[...WD].map((w) => (
            <span key={w}>{w}</span>
          ))}
          {days.map((v, i) => {
            const list = recs.filter((r) => r.date === v);
            return (
              <button key={v} style={i === 0 ? { gridColumnStart: wd(v) + 1 } : undefined} className={`${day === v ? 'on' : ''} ${wd(v) === 0 ? 'sun' : ''} ${v === now ? 'now' : ''}`} aria-pressed={day === v} onClick={() => setDay(v)}>
                <b>{i + 1}</b>
                {list.length > 0 && (
                  <>
                    <strong>{units(byDay.get(v) ?? 0)}</strong>
                    <small>{list.map((r) => r.name).join(', ')}</small>
                  </>
                )}
              </button>
            );
          })}
        </div>
      )}

      {view === 'day' && <div className="lk-st-strip" ref={strip} role="tablist" aria-label="날짜" data-guard-skip>
        {Array.from({ length: daysIn(month) }, (_, i) => {
          const v = `${month}-${String(i + 1).padStart(2, '0')}`;
          const w = new Date(`${v}T00:00:00Z`).getUTCDay();
          const n = byDay.get(v) ?? 0;
          return (
            <button key={v} role="tab" aria-selected={day === v} className={`${day === v ? 'on' : ''} ${w === 0 ? 'sun' : ''} ${v === now ? 'now' : ''}`} onClick={() => setDay(v)}>
              <span>{WD[w]}</span>
              <b>{i + 1}</b>
              <i>{n ? units(n) : ''}</i>
            </button>
          );
        })}
      </div>}

      {view !== 'sheet' && <section className="lk-st-dayp">
        <header>
          <b>
            {mo}월 {Number(day.slice(8))}일 ({WD[new Date(`${day}T00:00:00Z`).getUTCDay()]})
          </b>
          <span className="sm mut">{mine.length ? `${mine.length}명 · ${units(mine.reduce((a, r) => a + r.units, 0))}공수` : '적은 사람이 없어요'}</span>
          {plan.length > 0 && <span className="sm mut">일정 · {plan.join(', ')}</span>}
          <span className="grow" />
          {canWrite && (
            <button className="btn sm" disabled={busy} onClick={copyPrev} data-guard-skip>
              <Icon name="copy" size={16} />앞 기록 복사
            </button>
          )}
        </header>

        {!d ? (
          <p className="sm mut">불러오는 중…</p>
        ) : (
          <div className="lk-st-crew">
            {mine.map((r) => (
              <div key={r.id} className="who">
                <div className="nm">
                  <b>{r.name}</b>
                  <span className="sm mut">{[r.trade, r.rate ? `일당 ${r.rate.toLocaleString('ko-KR')}원` : ''].filter(Boolean).join(' · ') || '공정 없음'}</span>
                </div>
                <div className="stp" data-guard-skip>
                  <button disabled={!canWrite || busy} onClick={() => step(r, -0.5)} aria-label={`${r.name} 공수 줄이기`}>
                    <Icon name="minus" size={16} />
                  </button>
                  <output aria-label="공수">{units(r.units)}</output>
                  <button disabled={!canWrite || busy} onClick={() => step(r, 0.5)} aria-label={`${r.name} 공수 늘리기`}>
                    <Icon name="plus" size={16} />
                  </button>
                </div>
                {canWrite && (
                  <button className="btn xs ghost" disabled={busy} onClick={() => step(r, -r.units)} data-guard-skip>
                    빼기
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        {canWrite && d && (
          <div className="lk-st-addw" data-guard-skip>
            <div className="row">
              <b>사람 더하기</b>
              <span className="grow" />
              <div className="seg">
                {(
                  [
                    ['list', '등록된 인력'],
                    ['name', '이름 적기'],
                    ['none', '이름 없는 인력'],
                  ] as const
                ).map(([k, l]) => (
                  <button key={k} className={how === k ? 'on' : ''} onClick={() => setHow(k)}>
                    {l}
                  </button>
                ))}
              </div>
            </div>
            {how === 'list' ? (
              <>
                {(d.workers.length > 8 || q) && <input data-guard-skip value={q} onChange={(e) => setQ(e.target.value)} placeholder="이름 · 공정 · 초성으로 찾기" aria-label="인력 찾기" />}
                <div className="lk-chips">
                  {free.map((w) => (
                    <button key={w.id} className="chip" disabled={busy} onClick={() => put({ workerId: w.id, units: 1 })}>
                      <Icon name="plus" size={14} />
                      {w.name}
                      {w.trade && <span className="t">{w.trade}</span>}
                    </button>
                  ))}
                  {free.length === 0 && <span className="sm mut">{d.workers.length ? '더할 사람이 없어요. 이름을 적어 더해 보세요.' : "등록된 일용 인력이 없어요. '이름 적기'로 더하면 급여 메뉴에도 생겨요."}</span>}
                </div>
              </>
            ) : (
              <div className="typed">
                {how === 'name' && <input data-guard-skip value={name} onChange={(e) => setName(e.target.value)} placeholder="이름" aria-label="이름" maxLength={30} onKeyDown={(e) => e.key === 'Enter' && addTyped()} />}
                <select data-guard-skip value={trade} onChange={(e) => setTrade(e.target.value)} aria-label="공정">
                  <option value="">공정 고르기</option>
                  {[...new Set([...plan, ...company])].map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
                <button className="btn on" disabled={busy} onClick={addTyped}>
                  더하기
                </button>
              </div>
            )}
            {how === 'none' && <p className="sm mut">이름을 모르는 인력은 공정마다 한 줄로 모아 적어요. 여러 명이면 공수를 늘려 주세요. 급여 대상에는 안 들어가요.</p>}
          </div>
        )}
      </section>}

      {people.length > 0 && (
        <section className="lk-st-ppl">
          <h3 className="lk-sec">
            이번 달 사람별 <span className="n">{people.length}명</span>
          </h3>
          <div className="lk-chips">
            {people.map((x) => (
              <span key={x.name + (x.trade ?? '')} className="one">
                <b>{x.name}</b>
                {x.trade && <span className="sm mut">{x.trade}</span>}
                <i>{units(x.n)}</i>
              </span>
            ))}
          </div>
        </section>
      )}
    </Modal>
  );
}
