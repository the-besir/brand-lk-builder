'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { PROJECT_STATES, type ProjectStateKey } from '@the-besir/shared';
import { Icon, toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { DateInput } from './date-field';
import { saveZip } from './company-files';
import { WD, dateOf, todayIso, type OfBase } from './office-lib';
import { PhotoMarkup, sharePhotos } from './photo-markup';
import { Lightbox } from './projx-kit';

interface LogProject {
  id: string;
  name: string;
  alias: string | null;
  state: ProjectStateKey;
  logs: number;
  today: number;
}
interface Log {
  id: string;
  projectId: string;
  date: string;
  weather: string | null;
  workers: string | null;
  content: string;
  byName: string | null;
  createdAt: string;
  trades: string[];
  shared: boolean;
  photos: { id: string; caption: string | null; hidden: boolean; url: string | null }[];
}

type Period = 'all' | 'this' | 'month' | 'range';

/** 현장일지 관리: 현장을 가로질러 일지를 모아 보고, 사진을 고객 페이지에 올리거나 내린다 */
export function OfficeLogs({ base }: { base: OfBase }) {
  const [projects, setProjects] = useState<LogProject[] | null>(null);
  const [pid, setPid] = useState('');
  const [logs, setLogs] = useState<Log[] | null>(null);
  const [total, setTotal] = useState(0);
  const [share, setShare] = useState<'all' | 'on' | 'off'>('all');
  const [period, setPeriod] = useState<Period>('all');
  const [month, setMonth] = useState(todayIso().slice(0, 7));
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [q, setQ] = useState('');
  const [closed, setClosed] = useState<string[]>([]);
  const [view, setView] = useState<{ log: Log; i: number } | null>(null);
  const [mark, setMark] = useState<{ url: string; name: string } | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<LogProject[]>('office/logs/projects')
      .then(setProjects)
      .catch((e: Error) => toast(e.message));
  }, []);
  const load = useCallback(
    (offset = 0) => {
      api<{ total: number; logs: Log[] }>(`office/logs?offset=${offset}${pid ? `&projectId=${pid}` : ''}`)
        .then((r) => {
          setTotal(r.total);
          setLogs((cur) => (offset ? [...(cur ?? []), ...r.logs] : r.logs));
        })
        .catch((e: Error) => toast(e.message));
    },
    [pid],
  );
  useEffect(() => {
    setLogs(null);
    load(0);
  }, [load]);

  const project = projects?.find((p) => p.id === pid);
  const nameOf = (id: string) => {
    const p = base.projects.find((x) => x.id === id);
    return p ? p.alias || p.name : '';
  };

  const shown = useMemo(() => {
    const w = q.trim().toLowerCase();
    const thisMonth = todayIso().slice(0, 7);
    return (logs ?? []).filter((l) => {
      if (share === 'on' && !l.shared) return false;
      if (share === 'off' && l.shared) return false;
      if (period === 'this' && l.date.slice(0, 7) !== thisMonth) return false;
      if (period === 'month' && l.date.slice(0, 7) !== month) return false;
      if (period === 'range' && ((from && l.date < from) || (to && l.date > to))) return false;
      if (w && ![l.content, l.workers ?? '', ...l.trades, ...l.photos.map((p) => p.caption ?? '')].some((s) => s.toLowerCase().includes(w))) return false;
      return true;
    });
  }, [logs, share, period, month, from, to, q]);

  const groups = useMemo(() => {
    const m = new Map<string, Log[]>();
    for (const l of shown) {
      const k = l.date.slice(0, 7);
      m.set(k, [...(m.get(k) ?? []), l]);
    }
    return [...m.entries()];
  }, [shown]);

  const setShared = async (l: Log) => {
    const next = !l.shared;
    const text = !l.photos.length;
    if (next && text && !confirm('이 일지에 적은 글이 고객 페이지에 그대로 보여요. 올릴까요?')) return;
    try {
      await api(`office/logs/${l.id}/shared`, { method: 'PUT', body: { shared: next } });
      setLogs((cur) => cur && cur.map((x) => (x.id === l.id ? { ...x, shared: next, photos: x.photos.map((p) => ({ ...p, hidden: !next })) } : x)));
      toast(next ? `${text ? '글' : '사진'}을 고객 페이지에 올렸어요.` : '고객 페이지에서 내렸어요.');
    } catch (e) {
      toast((e as Error).message);
    }
  };

  const fileName = (l: Log, i: number) => `${nameOf(l.projectId) || '현장'}_${l.date}_${i + 1}.jpg`.replace(/[\\/:*?"<>|]/g, '_');
  const openPhotos = (l: Log) => l.photos.map((p, i) => ({ url: p.url, name: fileName(l, i), size: 0 })).filter((p): p is { url: string; name: string; size: number } => !!p.url);
  const send = async (l: Log, how: 'share' | 'save') => {
    setMenu(null);
    const list = openPhotos(l);
    if (!list.length) return toast('저장소가 꺼져 있어 사진을 꺼낼 수 없어요.');
    setBusy(true);
    if (how === 'share') await sharePhotos(list, `${nameOf(l.projectId)} ${l.date} 현장 사진`);
    else if (await saveZip(list, `${nameOf(l.projectId) || '현장'}_${l.date}_사진.zip`)) toast(`사진 ${list.length}장을 저장했어요.`);
    setBusy(false);
  };

  const allClosed = groups.length > 0 && groups.every(([k]) => closed.includes(k));

  return (
    <div className="lk-of-logs">
      <div className="lk-of-head">
        <div>
          <h2>
            현장일지 관리
            {project && <span className="mut"> › {project.alias || project.name}</span>}
          </h2>
          <p className="sm mut">
            {project
              ? `${PROJECT_STATES[project.state].label} · 누적 일지 ${project.logs}건 · ${project.today ? `오늘 ${project.today}건 기록` : '오늘 기록 없음'}`
              : `모든 현장의 일지 ${total}건을 한 곳에서 봐요.`}
          </p>
        </div>
        <span className="grow" />
        <select className="pick" value={pid} onChange={(e) => setPid(e.target.value)} aria-label="현장 이동">
          <option value="">전체 현장</option>
          {(projects ?? []).map((p) => (
            <option key={p.id} value={p.id}>
              {p.alias || p.name} ({p.logs})
            </option>
          ))}
        </select>
        {project && (
          <>
            <Link className="btn sm" href={`/proj/${project.id}?tab=page`}>
              고객 페이지 설정
            </Link>
            <Link className="btn sm acc" href={`/proj/${project.id}?tab=log`}>
              <Icon name="pen" size={16} />
              현장일지 작성
            </Link>
          </>
        )}
      </div>

      <div className="lk-of-bar wrap">
        <div className="seg" role="radiogroup" aria-label="고객 공개">
          {(
            [
              ['all', '전체'],
              ['on', '고객 공개'],
              ['off', '고객 비공개'],
            ] as const
          ).map(([k, l]) => (
            <button key={k} role="radio" aria-checked={share === k} className={share === k ? 'on' : ''} onClick={() => setShare(k)}>
              {l}
            </button>
          ))}
        </div>
        <div className="seg" role="radiogroup" aria-label="기간">
          {(
            [
              ['all', '기간 전체'],
              ['this', '이번 달'],
              ['month', '월별'],
              ['range', '기간'],
            ] as const
          ).map(([k, l]) => (
            <button key={k} role="radio" aria-checked={period === k} className={period === k ? 'on' : ''} onClick={() => setPeriod(k)}>
              {l}
            </button>
          ))}
        </div>
        {period === 'month' && <input className="mon" type="month" value={month} onChange={(e) => setMonth(e.target.value)} aria-label="달" />}
        {period === 'range' && (
          <span className="row">
            <DateInput value={from} onChange={(e) => setFrom(e.target.value)} aria-label="시작 날짜" />
            <span className="mut">~</span>
            <DateInput value={to} onChange={(e) => setTo(e.target.value)} aria-label="끝 날짜" />
          </span>
        )}
        <span className="lk-of-search">
          <Icon name="search" size={16} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="작업 내용 · 사진 설명 · 공정 찾기" aria-label="일지 찾기" />
        </span>
        <span className="grow" />
        {groups.length > 0 && (
          <button type="button" className="btn sm ghost" onClick={() => setClosed(allClosed ? [] : groups.map(([k]) => k))}>
            {allClosed ? '모두 펼치기' : '모두 접기'}
          </button>
        )}
      </div>

      {!logs ? (
        <p className="empty">불러오는 중이에요…</p>
      ) : !groups.length ? (
        <p className="empty">{logs.length ? '조건에 맞는 일지가 없어요.' : '아직 현장일지가 없어요. 현장 화면의 현장일지 탭에서 적어 주세요.'}</p>
      ) : (
        groups.map(([k, list]) => {
          const isClosed = closed.includes(k);
          const photos = list.reduce((a, l) => a + l.photos.length, 0);
          return (
            <section key={k} className="mon-g">
              <button type="button" className="mh" aria-expanded={!isClosed} onClick={() => setClosed(isClosed ? closed.filter((x) => x !== k) : [...closed, k])}>
                <b>
                  {k.slice(2, 4)}년 {Number(k.slice(5, 7))}월
                </b>
                <span className="sm mut">
                  {list.length}건 · 사진 {photos}장 · 고객 공개 {list.filter((l) => l.shared).length}건
                </span>
                <span className="grow" />
                <span className="sm mut">{isClosed ? '펼치기' : '접기'}</span>
                <Icon name="chevD" size={16} className={isClosed ? '' : 'flip'} />
              </button>
              {!isClosed &&
                list.map((l) => (
                  <article key={l.id} className="log">
                    <div className="dt">
                      <b>{Number(l.date.slice(8, 10))}</b>
                      <span>{WD[dateOf(l.date).getDay()]}요일</span>
                    </div>
                    <div className="bd">
                      <div className="row wrap">
                        {!pid && (
                          <button type="button" className="lk-of-link" onClick={() => setPid(l.projectId)}>
                            {nameOf(l.projectId)}
                          </button>
                        )}
                        {l.trades.map((t) => (
                          <span key={t} className="tag">
                            {t}
                          </span>
                        ))}
                        {l.weather && <span className="xs mut">{l.weather}</span>}
                        {l.workers && <span className="xs mut">{l.workers}</span>}
                      </div>
                      <p className={l.content ? 'ct' : 'ct mut'}>{l.content || '메모 없이 사진만 올린 일지'}</p>
                      {l.photos.length > 0 && (
                        <div className="ph">
                          {l.photos.slice(0, 5).map((p, i) => (
                            <button key={p.id} type="button" onClick={() => setView({ log: l, i })} aria-label={`사진 ${i + 1} 크게 보기`}>
                              {p.url ? <img src={p.url} alt={p.caption ?? ''} loading="lazy" /> : <Icon name="image" size={20} />}
                              {i === 4 && l.photos.length > 5 && <span className="more">+{l.photos.length - 5}</span>}
                            </button>
                          ))}
                        </div>
                      )}
                      <div className="ft">
                        <span className="xs mut">
                          {new Date(l.createdAt).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' })} 올림 · 사진 {l.photos.length}장{l.byName ? ` · ${l.byName}` : ''}
                        </span>
                        <span className="grow" />
                        {l.photos.length > 0 && (
                          <span className="lk-of-pop">
                            <button type="button" className="btn sm" disabled={busy} aria-expanded={menu === l.id} onClick={() => setMenu(menu === l.id ? null : l.id)}>
                              <Icon name="share" size={16} />
                              사진 공유 · 저장
                            </button>
                            {menu === l.id && (
                              <span className="pan right acts">
                                <button type="button" onClick={() => void send(l, 'share')}>
                                  <Icon name="share" size={16} />
                                  사진 {l.photos.length}장 공유하기
                                </button>
                                <button type="button" onClick={() => void send(l, 'save')}>
                                  <Icon name="download" size={16} />
                                  묶어서 저장하기
                                </button>
                              </span>
                            )}
                          </span>
                        )}
                        {l.photos.length > 0 || l.content.trim() ? (
                          <button type="button" className={`lk-of-sw ${l.shared ? 'on' : ''}`} role="switch" aria-checked={l.shared} title={l.shared ? '고객 페이지에 나가고 있어요 — 누르면 내려요' : `누르면 이 일지 ${l.photos.length ? '사진' : '글'}을 고객 페이지에 올려요`} onClick={() => void setShared(l)}>
                            <i />
                            고객 공개
                          </button>
                        ) : (
                          <span className="xs mut">글도 사진도 없는 일지예요</span>
                        )}
                      </div>
                    </div>
                  </article>
                ))}
            </section>
          );
        })
      )}
      {logs && logs.length < total && (
        <button type="button" className="btn" onClick={() => load(logs.length)}>
          더 보기 ({logs.length}/{total})
        </button>
      )}

      {view && !mark && (
        <Lightbox
          items={view.log.photos.map((p, i) => ({ url: p.url, caption: p.caption || `${nameOf(view.log.projectId)} · ${view.log.date}`, name: fileName(view.log, i) }))}
          index={view.i}
          onIndex={(i) => setView({ ...view, i })}
          onClose={() => setView(null)}
          extra={
            view.log.photos[view.i]?.url && (
              <button type="button" className="btn sm" onClick={() => setMark({ url: view.log.photos[view.i].url!, name: fileName(view.log, view.i) })}>
                <Icon name="pen" size={16} />
                마크업
              </button>
            )
          }
        />
      )}
      {mark && <PhotoMarkup url={mark.url} name={mark.name} onClose={() => setMark(null)} />}
    </div>
  );
}
