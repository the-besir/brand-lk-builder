'use client';

import { useEffect, useMemo, useState } from 'react';
import { NOISE, NOISE_KEYS, holidayName, type NoiseKey } from '@the-besir/shared';
import { Icon, toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { tel } from './interior';
import { BoardModal, Check, Seg2, WD, addDay, dayDiff, dow, md, patchMeta, useBoardMeta, weekOf, type BProject, type BTask } from './board-lib';
import type { Company } from './projx-print';
import { Qr, qrFits } from './qr';
import { DateInput } from './date-field';

/** 입주민 안내문: 날짜마다 소음을 칠하고, 공정별 소음과 인사말은 회사 기본값으로 저장한다 */

/** 적은 값을 인쇄 화면으로 넘기는 자리 (주소에 싣지 않는다) */
export const noticeKey = (id: string) => `lk-projx-notice-${id}`;

export interface NoticeForm {
  v: 2;
  title: string;
  sub: string;
  unit: string;
  greeting: string;
  from: string;
  to: string;
  hours: string;
  date: string;
  hideWeekend: boolean;
  showTrades: boolean;
  weekStart: 0 | 1;
  contact: string;
  role: string;
  phone: string;
  email: string;
  side: 'logo' | 'image' | 'qr' | 'none';
  image: string;
  qr: string;
  /** 날짜마다 소음 · 그날 공정 */
  days: Record<string, { n: NoiseKey; t: string[] }>;
}
type CompanyInfo = Company & { email?: string };

const LEVEL: Record<NoiseKey, number> = { NONE: 0, LOW: 1, MID: 2, HIGH: 3 };
const isOff = (d: string) => [0, 6].includes(dow(d)) || !!holidayName(d);

/** A4 한 장. 미리보기와 인쇄 화면이 같이 쓴다 */
export function NoticeSheet({ f, company }: { f: NoticeForm; company: string }) {
  const weeks: string[] = [];
  if (f.from && f.to && f.from <= f.to) for (let w = weekOf(f.from, f.weekStart); w <= f.to && weeks.length < 26; w = addDay(w, 7)) weeks.push(w);
  return (
    <div className={`lk-nt ${weeks.length > 6 ? 'tight' : ''}`}>
      <header>
        <h1>{f.title || '공사 안내문'}</h1>
        {f.sub && <p>{f.sub}</p>}
      </header>
      <p className="hello">{f.greeting}</p>
      <dl>
        {f.unit && (
          <div>
            <dt>공사 세대</dt>
            <dd>{f.unit}</dd>
          </div>
        )}
        <div>
          <dt>공사 기간</dt>
          <dd>
            {md(f.from || f.to || '0000-01-01')} ~ {md(f.to || f.from || '0000-01-01')}
          </dd>
        </div>
        {f.hours && (
          <div>
            <dt>작업 시간</dt>
            <dd>{f.hours}</dd>
          </div>
        )}
      </dl>
      <div className="cal">
        <div className="wk hd">
          {Array.from({ length: 7 }, (_, i) => (f.weekStart + i) % 7).map((d) => (
            <span key={d} className={d === 0 ? 'sun' : d === 6 ? 'sat' : ''}>
              {WD[d]}
            </span>
          ))}
        </div>
        {weeks.map((w) => (
          <div key={w} className="wk">
            {Array.from({ length: 7 }, (_, i) => {
              const d = addDay(w, i);
              const inside = d >= f.from && d <= f.to;
              const rest = f.hideWeekend && isOff(d);
              const x = inside && !rest ? f.days[d] : undefined;
              return (
                <div key={d} className={`${inside ? '' : 'out'} ${x ? x.n.toLowerCase() : ''} ${dow(d) === 0 || holidayName(d) ? 'sun' : dow(d) === 6 ? 'sat' : ''}`}>
                  <b>{i === 0 || d.endsWith('-01') || d === f.from ? md(d) : Number(d.slice(8))}</b>
                  {x && x.n !== 'NONE' && <em>소음 {NOISE[x.n]}</em>}
                  {x && f.showTrades && x.t.length > 0 && <small>{x.t.join(' · ')}</small>}
                </div>
              );
            })}
          </div>
        ))}
        <p className="key">
          {(['HIGH', 'MID', 'LOW'] as const).map((k) => (
            <span key={k}>
              <i className={k.toLowerCase()} />
              {{ HIGH: '강 · 큰 소음', MID: '중 · 보통', LOW: '하 · 작은 소음' }[k]}
            </span>
          ))}
        </p>
      </div>
      <footer>
        <div className="who">
          <span>문의</span>
          <b>
            {f.contact}
            {f.role && <small>{f.role}</small>}
          </b>
          {f.phone && <strong>{tel(f.phone)}</strong>}
          {f.email && <span>{f.email}</span>}
          <span>
            {company}
            {f.date && ` · ${f.date.replace(/-/g, '.')}`}
          </span>
        </div>
        {f.side === 'logo' && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={'/logo.png'} alt="" onError={(e) => !e.currentTarget.src.endsWith('/logo.png') && (e.currentTarget.src = '/logo.png')} />
        )}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {f.side === 'image' && f.image && <img src={f.image} alt="" />}
        {f.side === 'qr' && f.qr && <Qr text={f.qr} size={112} label="안내 QR" />}
      </footer>
    </div>
  );
}

/** 고른 그림을 안내문에 들어갈 크기로 줄인다 (서버에 올리지 않는다) */
async function shrink(file: File): Promise<string> {
  const img = new Image();
  const url = URL.createObjectURL(file);
  try {
    img.src = url;
    await img.decode();
    const k = Math.min(1, 480 / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.width * k));
    c.height = Math.max(1, Math.round(img.height * k));
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/png');
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function NoticeDialog({ projectId, onClose }: { projectId: string; onClose: () => void }) {
  const meta = useBoardMeta();
  const [data, setData] = useState<{ project: BProject; tasks: BTask[] } | null>(null);
  const [co, setCo] = useState<CompanyInfo | null>(null);
  const [f, setF] = useState<Omit<NoticeForm, 'days'> | null>(null);
  const [noise, setNoise] = useState<Record<string, NoiseKey>>({});
  const [paint, setPaint] = useState<Record<string, NoiseKey>>({});
  const [brush, setBrush] = useState<NoiseKey>('HIGH');
  const [table, setTable] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    Promise.all([api<{ project: BProject; tasks: BTask[] }>(`board/projects/${projectId}`), api<CompanyInfo>('company').catch(() => null)])
      .then(([d, c]) => {
        setData(d);
        setCo(c);
      })
      .catch((e: Error) => toast(e.message));
  }, [projectId]);
  useEffect(() => {
    if (!meta || !data || f) return;
    const { project: p, tasks } = data;
    const days = tasks.flatMap((t) => [t.startDate, t.endDate]).sort();
    const m = meta.users.find((u) => u.id === p.managerIds[0]);
    const base: Omit<NoticeForm, 'days'> = {
      v: 2,
      title: '공사 안내문',
      sub: '',
      unit: '',
      greeting: meta.notice.greeting,
      from: p.startDate ?? days[0] ?? meta.today,
      to: p.endDate ?? days[days.length - 1] ?? meta.today,
      hours: '오전 9시 ~ 오후 6시',
      date: meta.today,
      hideWeekend: true,
      showTrades: true,
      weekStart: meta.prefs.weekStart,
      contact: m?.name ?? '',
      role: m?.jobRole ?? '',
      phone: co?.phone ?? '',
      email: co?.email ?? '',
      side: 'logo',
      image: '',
      qr: '',
    };
    let old: { form?: Partial<NoticeForm>; paint?: Record<string, NoiseKey> } = {};
    try {
      old = JSON.parse(localStorage.getItem(`${noticeKey(projectId)}-draft`) ?? '{}');
    } catch {
      /* 깨진 값은 버린다 */
    }
    // 기간은 늘 지금 현장 값에서 시작한다
    setF({ ...base, ...old.form, v: 2, from: base.from, to: base.to, date: base.date });
    setPaint(old.paint ?? {});
    setNoise(Object.fromEntries(meta.trades.map((t) => [t.name, ((meta.notice.noise as Record<string, NoiseKey>)[t.name] ?? t.noise ?? 'NONE') as NoiseKey])));
  }, [meta, data, co, f, projectId]);

  const used = useMemo(() => [...new Set(data?.tasks.map((t) => t.trade) ?? [])], [data]);
  const days = useMemo(() => {
    const out: NoticeForm['days'] = {};
    if (!f || !data || !f.from || !f.to || f.from > f.to) return out;
    const n = Math.min(182, dayDiff(f.from, f.to) + 1);
    for (let i = 0; i < n; i++) {
      const d = addDay(f.from, i);
      const t = [...new Set(data.tasks.filter((x) => x.startDate <= d && x.endDate >= d && !x.hideFromClient).map((x) => x.trade))];
      const auto = t.reduce<NoiseKey>((a, x) => (LEVEL[noise[x] ?? 'NONE'] > LEVEL[a] ? noise[x]! : a), 'NONE');
      const v = paint[d] ?? auto;
      if (t.length || v !== 'NONE') out[d] = { n: v, t };
    }
    return out;
  }, [f, data, noise, paint]);

  if (!meta || !data || !f)
    return (
      <BoardModal title="입주민 안내문" onClose={onClose}>
        <p className="sm mut">불러오는 중</p>
      </BoardModal>
    );
  const form: NoticeForm = { ...f, days };
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF({ ...f, [k]: v });
  const field = (k: 'title' | 'sub' | 'unit' | 'hours' | 'contact' | 'role' | 'phone' | 'email', label: string, placeholder = '', max = 60) => (
    <div>
      <label htmlFor={`nt-${k}`}>{label}</label>
      <input id={`nt-${k}`} value={f[k]} maxLength={max} placeholder={placeholder} onChange={(e) => set(k, e.target.value)} />
    </div>
  );
  const saveDefault = async () => {
    setBusy(true);
    try {
      const r = await api<{ greeting: string; noise: Record<string, NoiseKey> }>('board/notice', { method: 'PUT', body: { greeting: f.greeting, noise } });
      patchMeta({ notice: r });
      toast('인사말과 공정별 소음을 회사 기본값으로 저장했어요.');
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const print = () => {
    if (!f.from || !f.to || f.from > f.to) return toast('공사 기간을 확인해 주세요.');
    if (f.side === 'qr' && !f.qr.trim()) return toast('QR 에 담을 주소를 적어 주세요.');
    if (f.side === 'qr' && !qrFits(f.qr)) return toast('QR 에 담을 주소가 너무 길어요.');
    try {
      localStorage.setItem(noticeKey(projectId), JSON.stringify(form));
      localStorage.setItem(`${noticeKey(projectId)}-draft`, JSON.stringify({ form: f, paint }));
    } catch {
      return toast('그림이 너무 커요. 더 작은 그림으로 바꿔 주세요.');
    }
    window.open(`/print/notice/${projectId}`, '_blank');
  };
  const weeks: string[] = [];
  if (f.from && f.to && f.from <= f.to) for (let w = weekOf(f.from, f.weekStart); w <= f.to && weeks.length < 26; w = addDay(w, 7)) weeks.push(w);
  const people = [
    ...(co?.ceo ? [{ name: co.ceo, role: '대표', phone: co.phone }] : []),
    ...meta.users.filter((u) => data.project.managerIds.includes(u.id)).map((u) => ({ name: u.name, role: u.jobRole ?? '현장 담당', phone: co?.phone ?? '' })),
  ];

  return (
    <BoardModal
      cls="lk-ntd"
      title="입주민 안내문"
      onClose={onClose}
      wide
      foot={
        <>
          <button className="btn" disabled={busy} onClick={saveDefault}>
            회사 기본값으로 저장
          </button>
          <span className="grow" />
          <button className="btn acc" onClick={print}>
            <Icon name="printer" size={18} />
            인쇄 · PDF
          </button>
        </>
      }
    >
      <div className="lk-ntd-in" data-guard-skip>
        <div className="form">
          <section>
            <h4>소음 칠하기</h4>
            <p className="sm mut">공정별 소음으로 미리 칠해 뒀어요. 세기를 고르고 날짜를 누르면 바뀌어요.</p>
            <div className="brush">
              <Seg2 label="칠할 소음" value={brush} onChange={setBrush} options={(['HIGH', 'MID', 'LOW', 'NONE'] as const).map((k) => [k, NOISE[k]] as [NoiseKey, string])} />
              {Object.keys(paint).length > 0 && (
                <button className="btn sm" onClick={() => setPaint({})}>
                  처음대로
                </button>
              )}
            </div>
            <div className="days">
              {Array.from({ length: 7 }, (_, i) => (f.weekStart + i) % 7).map((d) => (
                <span key={d}>{WD[d]}</span>
              ))}
              {weeks.flatMap((w) =>
                Array.from({ length: 7 }, (_, i) => {
                  const d = addDay(w, i);
                  const off = d < f.from || d > f.to || (f.hideWeekend && isOff(d));
                  const x = days[d];
                  return (
                    <button key={d} disabled={off} className={!off && x ? x.n.toLowerCase() : ''} aria-label={`${md(d)} 소음 ${NOISE[x?.n ?? 'NONE']}`} title={x?.t.join(' · ')} onClick={() => setPaint({ ...paint, [d]: brush })}>
                      <b>{Number(d.slice(8)) === 1 || i === 0 ? md(d) : Number(d.slice(8))}</b>
                      <small>{!off && x && x.n !== 'NONE' ? NOISE[x.n] : ''}</small>
                    </button>
                  );
                }),
              )}
            </div>
            <Check on={f.hideWeekend} onChange={(v) => set('hideWeekend', v)}>
              토 · 일 · 공휴일 작업 숨기기
            </Check>
            <Check on={f.showTrades} onChange={(v) => set('showTrades', v)}>
              날짜 칸에 공정 이름 보이기
            </Check>
          </section>

          <section>
            <button className="fold" aria-expanded={table} onClick={() => setTable(!table)}>
              <h4>공정별 소음 표</h4>
              <Icon name="chevD" size={18} style={{ transform: table ? 'rotate(180deg)' : undefined }} />
            </button>
            {table &&
              [...used, ...meta.trades.filter((t) => !t.off && !used.includes(t.name)).map((t) => t.name)].map((t) => (
                <div key={t} className="nrow">
                  <span className="grow">
                    {t}
                    {used.includes(t) && <small> 이 현장</small>}
                  </span>
                  <Seg2 label={`${t} 소음`} value={noise[t] ?? 'NONE'} onChange={(v) => setNoise({ ...noise, [t]: v })} options={NOISE_KEYS.map((k) => [k, NOISE[k]] as [NoiseKey, string])} />
                </div>
              ))}
          </section>

          <section className="fg fg2">
            {field('title', '제목')}
            {field('sub', '부제', '비워도 돼요')}
            {field('unit', '공사 세대', '예) 101동 1203호')}
            {field('hours', '작업 시간')}
            <div>
              <label htmlFor="nt-from">시작일</label>
              <DateInput id="nt-from" aria-label="시작일" value={f.from} onChange={(e) => set('from', e.target.value)} />
            </div>
            <div>
              <label htmlFor="nt-to">마치는 날</label>
              <DateInput id="nt-to" aria-label="마치는 날" value={f.to} onChange={(e) => set('to', e.target.value)} />
            </div>
            <div className="all">
              <label htmlFor="nt-greeting">인사말</label>
              <textarea id="nt-greeting" rows={5} maxLength={800} value={f.greeting} onChange={(e) => set('greeting', e.target.value)} />
            </div>
          </section>

          <section>
            <h4>명함</h4>
            {people.length > 0 && (
              <div className="lk-chips">
                {people.map((x) => (
                  <button key={x.role + x.name} className={`chip ${f.contact === x.name ? 'on' : ''}`} onClick={() => setF({ ...f, contact: x.name, role: x.role, phone: x.phone })}>
                    {x.role} · {x.name}
                  </button>
                ))}
              </div>
            )}
            <div className="fg fg2">
              {field('contact', '이름')}
              {field('role', '직함')}
              {field('phone', '전화', '안내문에 찍을 번호', 20)}
              {field('email', '이메일', '비워도 돼요', 80)}
              <div>
                <label htmlFor="nt-date">안내 날짜</label>
                <DateInput id="nt-date" aria-label="안내 날짜" value={f.date} onChange={(e) => set('date', e.target.value)} />
              </div>
            </div>
          </section>

          <section>
            <h4>오른쪽 칸</h4>
            <Seg2
              label="오른쪽 칸"
              value={f.side}
              onChange={(v) => set('side', v)}
              options={[
                ['logo', '로고'],
                ['image', '그림'],
                ['qr', 'QR'],
                ['none', '비우기'],
              ]}
            />
            {f.side === 'image' && (
              <label className="btn up">
                <Icon name="upload" size={16} />
                {f.image ? '그림 바꾸기' : '그림 고르기'}
                <input
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (file) await shrink(file).then((v) => set('image', v), () => toast('그림을 읽지 못했어요.'));
                  }}
                />
              </label>
            )}
            {f.side === 'qr' && (
              <div>
                <label htmlFor="nt-qr">QR 에 담을 주소</label>
                <input id="nt-qr" inputMode="url" value={f.qr} onChange={(e) => set('qr', e.target.value)} placeholder="예) 오픈채팅 · 홈페이지 주소" />
                {f.qr && !qrFits(f.qr) && <p className="sm red">주소가 너무 길어요. 짧은 주소로 바꿔 주세요.</p>}
              </div>
            )}
          </section>
        </div>
        <aside aria-label="미리보기">
          <span className="sm mut">미리보기</span>
          <div className="paper">
            <NoticeSheet f={form} company={co?.name ?? meta.company.name} />
          </div>
        </aside>
      </div>
    </BoardModal>
  );
}
