'use client';

import Link from 'next/link';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Icon, toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { swVars } from './board-calendar';
import { TagDialog } from './board-dialogs';
import { addDay, barKind, barSwatch, dayDiff, md, mdw, toSegs, type BProject, type BTask, type BoardMeta, type BoardOverview } from './board-lib';
import { DateInput, TimeInput } from './date-field';
import { tel } from './interior';
import { TaskAlarm } from './lk-task-alarm';
import { MessageButton } from './message';
import { Confirm } from './projx-kit';
import { SidePanel } from './side-panel';

type Fields = Partial<Pick<BTask, 'startDate' | 'endDate' | 'name' | 'trade' | 'startTime' | 'memo' | 'confirmed' | 'tentative' | 'hideFromClient' | 'done' | 'vendorIds' | 'userIds'>>;
type Item = Fields & { id: string };

const TONE = { late: 'red', now: 'blu', plan: '', done: 'grn' } as const;
const LABEL = { late: '늦음', now: '하는 중', plan: '예정', done: '끝남' } as const;
const spanText = (a: string, b: string) => (a === b ? md(a) : `${md(a)} ~ ${md(b)}`);

const formOf = (ts: BTask[]) => {
  const t = ts[0]!;
  return {
    name: t.name,
    trade: t.trade,
    startDate: t.startDate,
    endDate: ts[ts.length - 1]!.endDate,
    startTime: t.startTime ?? '',
    state: t.confirmed ? 'confirmed' : t.tentative ? 'tentative' : 'normal',
    memo: t.memo ?? '',
    hidden: t.hideFromClient,
  };
};

/**
 * 달력에서 누른 공정 하나. 달력을 떠나지 않고 기간 · 업체 · 앞뒤 공정을 보고 고친다.
 * 이어 붙어 막대 하나로 보이는 일정은 여기서도 하나로 다룬다.
 */
export function TaskSide({
  meta,
  task,
  project,
  canWrite,
  onOpen,
  onClose,
  onChanged,
}: {
  meta: BoardMeta;
  /** 누른 일정. 나머지는 여기서 받아 온다 */
  task: BTask;
  project: BProject;
  canWrite: boolean;
  onOpen: (t: BTask, p: BProject) => void;
  onClose: () => void;
  /** 달력을 다시 받게 한다 */
  onChanged: () => void;
}) {
  const today = meta.today;
  const base = `board/projects/${project.id}`;
  const [site, setSite] = useState<BTask[] | null>(null);
  const [near, setNear] = useState<BoardOverview | null>(null);
  const [edit, setEdit] = useState(false);
  const [f, setF] = useState(() => formOf([task]));
  const [tag, setTag] = useState(false);
  const [menu, setMenu] = useState(false);
  const [del, setDel] = useState(false);
  const [nearOpen, setNearOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  /** 방금 옮긴 날짜를 되돌릴 값 */
  const [undo, setUndo] = useState<Item[] | null>(null);
  const menuRef = useRef<HTMLSpanElement>(null);

  // 다른 공정으로 넘어가면 적던 것과 되돌리기를 비운다
  const [seen, setSeen] = useState(task.id);
  if (seen !== task.id) {
    setSeen(task.id);
    setEdit(false);
    setMenu(false);
    setUndo(null);
    setTag(false);
    setNearOpen(false);
    setNear(null);
  }

  const load = useCallback(async () => {
    const r = await api<{ tasks: BTask[] }>(base);
    return r.tasks;
  }, [base]);
  // 달력에서 끌어 옮기는 등 바깥에서 바뀌면(task 가 새로 온다) 다시 받는다
  useEffect(() => {
    let live = true;
    load()
      .then((x) => live && setSite(x))
      .catch((e: Error) => live && toast(e.message));
    return () => {
      live = false;
    };
  }, [load, task]);

  const segs = useMemo(() => {
    const mine = site?.filter((t) => t.projectId === project.id) ?? [];
    return toSegs(mine.some((t) => t.id === task.id) ? mine : [task], true);
  }, [site, task, project.id]);
  const at = segs.findIndex((s) => s.data.some((t) => t.id === task.id));
  const seg = segs[at]!;
  const ts = seg.data;
  const t = ts[0]!;
  const from = seg.from;
  const to = seg.to;

  const states = meta.prefs.states.join(',');
  useEffect(() => {
    let live = true;
    api<BoardOverview>(`board/overview?from=${from}&to=${to}&states=${states}`)
      .then((r) => live && setNear(r))
      .catch(() => live && setNear(null));
    return () => {
      live = false;
    };
  }, [from, to, states, task.id]);

  useEffect(() => {
    if (!menu) return;
    const off = (e: MouseEvent) => !menuRef.current?.contains(e.target as Node) && setMenu(false);
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // 패널까지 닫히지 않게 메뉴만 접는다
      e.stopImmediatePropagation();
      setMenu(false);
    };
    document.addEventListener('mousedown', off);
    window.addEventListener('keydown', esc, true);
    return () => {
      document.removeEventListener('mousedown', off);
      window.removeEventListener('keydown', esc, true);
    };
  }, [menu]);

  const vendorsOf = (x: BTask) => x.vendorIds.map((id) => meta.vendors.find((v) => v.id === id)).filter((v) => !!v);
  const teamOf = (x: BTask) => vendorsOf(x).map((v) => v.name).join(', ') || x.vendor || '';
  const vendors = vendorsOf(t);
  const people = t.userIds.map((id) => meta.users.find((u) => u.id === id)?.name).filter(Boolean).join(', ');
  const managers = project.managerIds.map((id) => meta.users.find((u) => u.id === id)?.name).filter(Boolean).join(', ');

  const done = ts.every((x) => x.done);
  const state = done ? 'done' : to < today ? 'late' : from <= today ? 'now' : 'plan';
  const days = dayDiff(from, to) + 1;
  const progress = done
    ? '끝났어요'
    : state === 'late'
      ? `끝날 날이 ${dayDiff(to, today)}일 지났어요`
      : state === 'now'
        ? `오늘 ${dayDiff(from, today) + 1}일째${to === today ? ' · 오늘 끝나요' : ` · ${dayDiff(today, to)}일 남았어요`}`
        : `${dayDiff(today, from)}일 뒤 시작해요`;

  const save = async (items: Item[], msg: string, back?: Item[]) => {
    if (busy) return;
    setBusy(true);
    try {
      await api(`${base}/tasks`, { method: 'PATCH', body: { items } });
      setSite(await load());
      setEdit(false);
      setTag(false);
      setUndo(back ?? null);
      onChanged();
      toast(msg);
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const all = (v: Fields): Item[] => ts.map((x) => ({ id: x.id, ...v }));

  const saveForm = () => {
    if (!f.name.trim()) return toast('일정 이름을 적어 주세요.');
    if (!f.startDate || !f.endDate || f.startDate > f.endDate) return toast('시작일과 종료일을 확인해 주세요.');
    const last = ts[ts.length - 1]!;
    const shift = dayDiff(from, f.startDate);
    const moved = shift !== 0 || f.endDate !== to;
    const same = dayDiff(f.startDate, f.endDate) + 1 === days;
    // 여러 날로 나뉜 일정: 통째로 옮기거나, 앞뒤 끝만 늘이고 줄인다
    if (moved && !same && ts.length > 1 && (f.startDate > t.endDate || f.endDate < last.startDate)) return toast(`${ts.length}개로 나뉜 일정이라 이만큼 줄일 수 없어요. 현장 일정에서 나눠서 고쳐 주세요.`);
    const rest: Fields = {
      name: f.name.trim(),
      trade: f.trade.trim() || t.trade,
      startTime: f.startTime || null,
      memo: f.memo.trim() || null,
      confirmed: f.state === 'confirmed',
      tentative: f.state === 'tentative',
      hideFromClient: f.hidden,
    };
    const items = ts.map((x) => ({
      id: x.id,
      ...rest,
      startDate: same ? addDay(x.startDate, shift) : x === t ? f.startDate : x.startDate,
      endDate: same ? addDay(x.endDate, shift) : x === last ? f.endDate : x.endDate,
    }));
    void save(items, moved ? '날짜를 바꿨어요.' : '고친 내용을 저장했어요.', moved ? ts.map((x) => ({ id: x.id, startDate: x.startDate, endDate: x.endDate })) : undefined);
  };

  const remove = async () => {
    for (const x of ts) await api(`${base}/tasks/${x.id}`, { method: 'DELETE' });
    toast('일정을 지웠어요.');
    onChanged();
    onClose();
  };

  /** 같은 기간에 도는 다른 현장. 같은 업체가 겹치면 먼저 보여 준다 */
  const others = useMemo(() => {
    if (!near) return [];
    const ps = new Map(near.projects.map((p) => [p.id, p]));
    return toSegs(near.tasks.filter((x) => x.projectId !== project.id && !x.done), true)
      .filter((s) => ps.has(s.group) && s.from <= to && s.to >= from)
      .map((s) => ({ s, p: ps.get(s.group)!, clash: s.data.some((x) => x.vendorIds.some((v) => t.vendorIds.includes(v))) }))
      .sort((a, b) => Number(b.clash) - Number(a.clash) || a.s.from.localeCompare(b.s.from));
  }, [near, project.id, from, to, t.vendorIds]);

  // 공정 목록에서 다른 공정을 눌러도 누른 줄이 제자리에 있게, 위쪽 높이가 달라진 만큼 굴린다
  const list = useRef<HTMLDivElement>(null);
  const hold = useRef<number | null>(null);
  useLayoutEffect(() => {
    const box = list.current?.closest('.bd');
    if (hold.current == null || !list.current || !box) return;
    box.scrollTop += list.current.getBoundingClientRect().top - hold.current;
  });
  useEffect(() => {
    const free = () => (hold.current = null);
    window.addEventListener('wheel', free, { passive: true });
    window.addEventListener('pointerdown', free, true);
    window.addEventListener('keydown', free, true);
    return () => {
      window.removeEventListener('wheel', free);
      window.removeEventListener('pointerdown', free, true);
      window.removeEventListener('keydown', free, true);
    };
  }, []);
  const pick = (x: BTask) => {
    if (x.id === t.id) return;
    hold.current = list.current?.getBoundingClientRect().top ?? null;
    onOpen(x, project);
  };

  const clash = others.find((x) => x.clash);

  const field = (k: keyof typeof f) => ({ value: f[k] as string, onChange: (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value }) });

  return (
    <>
      <SidePanel
        label={`${project.name} ${t.name}`}
        nav={site ? { group: '이 현장', at, total: segs.length, onGo: (n) => segs[at + n] && onOpen(segs[at + n]!.data[0]!, project) } : undefined}
        onClose={onClose}
        actions={
          canWrite && (
            <span className="lk-state" ref={menuRef}>
              <button className="ic" aria-label="더보기" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((x) => !x)}>
                <Icon name="more" />
              </button>
              {menu && (
                <span className="lk-menu" role="menu" onClick={() => setMenu(false)}>
                  <button role="menuitem" className="red" onClick={() => setDel(true)}>
                    일정 지우기
                  </button>
                </span>
              )}
            </span>
          )
        }
        footer={
          edit ? (
            <div className="two">
              <button className="btn" onClick={() => setEdit(false)}>
                취소
              </button>
              <button className="btn acc" disabled={busy} onClick={saveForm}>
                고친 내용 저장
              </button>
            </div>
          ) : (
            <div className={canWrite ? 'two half' : 'one'}>
              {canWrite && (
                <button
                  className="btn"
                  onClick={() => {
                    setF(formOf(ts));
                    setEdit(true);
                  }}
                >
                  일정 고치기
                </button>
              )}
              <Link className="btn acc" href={`/proj/${project.id}?tab=sched`}>
                현장으로 가기
              </Link>
            </div>
          )
        }
      >
        <div className="lk-ts-top">
          <div className="nm">
            <h2>{t.name}</h2>
            <span className={`tag ${TONE[state]}`}>{LABEL[state]}</span>
            {t.confirmed && <span className="tag">확정</span>}
            {t.tentative && <span className="tag yel">가예약</span>}
            {t.hideFromClient && <span className="tag">고객에게 숨김</span>}
          </div>
          <p className="sub lk-ts-site">
            <i className={barKind(project, meta.colors)} style={swVars(barSwatch(project, meta))} />
            {project.name}
          </p>
        </div>

        {edit ? (
          <section className="lk-as-card">
            <h3>일정 고치기</h3>
            <div>
              <label htmlFor="ts-name">일정 이름</label>
              <input id="ts-name" maxLength={60} {...field('name')} />
            </div>
            <div>
              <label htmlFor="ts-trade">공정</label>
              <input id="ts-trade" list="ts-trades" maxLength={30} {...field('trade')} />
              <datalist id="ts-trades">
                {meta.trades.map((x) => (
                  <option key={x.name}>{x.name}</option>
                ))}
              </datalist>
            </div>
            <div className="pair">
              <div>
                <label>시작일</label>
                <DateInput
                  aria-label="시작일"
                  value={f.startDate}
                  // 시작일을 옮기면 일하는 날 수는 그대로 따라간다
                  onChange={(e) => setF({ ...f, startDate: e.target.value, endDate: e.target.value && f.startDate && f.endDate ? addDay(e.target.value, dayDiff(f.startDate, f.endDate)) : f.endDate })}
                />
              </div>
              <div>
                <label>종료일</label>
                <DateInput aria-label="종료일" value={f.endDate} min={f.startDate || undefined} onChange={(e) => setF({ ...f, endDate: e.target.value })} />
              </div>
            </div>
            <div className="pair">
              <div>
                <label htmlFor="ts-time">시작 시간</label>
                <TimeInput id="ts-time" aria-label="시작 시간" clearable {...field('startTime')} />
              </div>
              <div>
                <label htmlFor="ts-state">상태</label>
                <select id="ts-state" {...field('state')}>
                  <option value="normal">일반</option>
                  <option value="confirmed">확정</option>
                  <option value="tentative">가예약</option>
                </select>
              </div>
            </div>
            <div className="lk-ts-alarm">
              <TaskAlarm id={t.id} />
            </div>
            <div>
              <label htmlFor="ts-memo">메모</label>
              <textarea id="ts-memo" rows={3} maxLength={500} {...field('memo')} />
            </div>
            <label className="lk-ts-check">
              <input type="checkbox" checked={f.hidden} onChange={(e) => setF({ ...f, hidden: e.target.checked })} />
              고객에게 숨기기
            </label>
          </section>
        ) : (
          <div className="now">
            <dl className="facts">
              <div>
                <dt>기간</dt>
                <dd>
                  <strong>{from === to ? mdw(from) : `${mdw(from)} ~ ${mdw(to)}`}</strong>
                  <span className="mut">{days}일</span>
                </dd>
              </div>
              {t.startTime && (
                <div>
                  <dt>시작 시간</dt>
                  <dd>{t.startTime}</dd>
                </div>
              )}
              <div>
                <dt>진행</dt>
                <dd className={state === 'late' ? 'red' : ''}>{progress}</dd>
              </div>
              <div>
                <dt>업체</dt>
                <dd>{teamOf(t) || <span className="mut">아직 정하지 않았어요</span>}</dd>
              </div>
              <div>
                <dt>담당</dt>
                <dd>{people || managers || <span className="mut">아직 정하지 않았어요</span>}</dd>
              </div>
              {t.memo && (
                <div>
                  <dt>메모</dt>
                  <dd className="lk-ts-memo">{t.memo}</dd>
                </div>
              )}
            </dl>
            {canWrite && (
              <div className="row">
                <button className="btn sm" disabled={busy} onClick={() => void save(all({ done: !done }), done ? '끝남 표시를 풀었어요.' : '끝난 공정으로 표시했어요.')}>
                  {done ? '끝남 풀기' : '끝남으로 표시'}
                </button>
                <button className="btn sm" onClick={() => setTag(true)}>
                  업체 · 담당 바꾸기
                </button>
                {undo && (
                  <button className="btn sm" disabled={busy} onClick={() => void save(undo, '날짜를 되돌렸어요.')}>
                    날짜 되돌리기
                  </button>
                )}
              </div>
            )}
            {others.length === 0 ? (
              <div className="lk-ts-near">
                <p className="none">{near ? '이 날짜에 다른 현장에서 하는 공정은 없어요' : '다른 현장 공정을 보는 중'}</p>
              </div>
            ) : (
              <div className="lk-ts-near">
                {clash && (
                  <p className="warn">
                    <Icon name="alert" size={16} />
                    <span>
                      {teamOf(clash.s.data[0]!)}, 같은 기간 {clash.p.alias} {clash.s.data[0]!.name}에도 잡혀 있어요
                    </span>
                  </p>
                )}
                <button className="fold" aria-expanded={nearOpen} onClick={() => setNearOpen(!nearOpen)}>
                  <span className="grow">이 날짜에 다른 현장에서 하는 공정 {others.length}개</span>
                  <Icon name="chevD" size={16} />
                </button>
                {nearOpen && (
                  <div className="lk-ts-list">
                    {others.map(({ s, p, clash }) => (
                      <button key={s.key} data-leave onClick={() => onOpen(s.data[0]!, p)}>
                        <span className="grow">
                          {p.alias} · {s.data[0]!.name}
                          {clash && <span className="tag yel">같은 업체</span>}
                        </span>
                        <span>{spanText(s.from, s.to)}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {!edit && (
          <section>
            <div className="st">
              <h3>업체 연락</h3>
            </div>
            {vendors.length === 0 && (
              <div className="log row">
                <div className="grow">
                  <p>{t.vendor || '업체 없음'}</p>
                  <span className="sm mut">업체를 고르면 바로 연락할 수 있어요</span>
                </div>
                {canWrite && (
                  <button className="btn sm" onClick={() => setTag(true)}>
                    업체 고르기
                  </button>
                )}
              </div>
            )}
            {vendors.map((v) => (
              <div key={v.id} className="log row">
                <div className="grow">
                  <p>{v.name}</p>
                  <span className="sm mut">{[v.contactName, v.phone ? tel(v.phone) : '전화번호 없음'].filter(Boolean).join(' · ')}</span>
                </div>
                {canWrite && <MessageButton kind="vendor.schedule" refId={v.id} label="일정 보내기" className="btn sm" />}
                {v.phone && (
                  <a className="btn sm" href={`tel:${v.phone}`}>
                    전화 걸기
                  </a>
                )}
              </div>
            ))}
          </section>
        )}

        {!edit && <VendorReports taskId={t.id} />}

        {!edit && (
          <section>
            <div className="st">
              <h3>이 현장 전체 공정 {site ? `${segs.length}개` : ''}</h3>
            </div>
            {!site ? (
              <p className="sm mut">불러오는 중</p>
            ) : (
              <div className="lk-ts-list" ref={list}>
                {segs.map((s) => (
                  <button key={s.key} data-leave aria-current={s === seg || undefined} className={s.data.every((x) => x.done) ? 'fin' : ''} onClick={() => pick(s.data[0]!)}>
                    <span className="grow">
                      {s.data[0]!.name}
                      {s.data.every((x) => x.done) && <Icon name="check" size={14} aria-label="끝남" />}
                    </span>
                    <span>{spanText(s.from, s.to)}</span>
                  </button>
                ))}
              </div>
            )}
          </section>
        )}
      </SidePanel>
      {tag && <TagDialog meta={meta} task={t} onClose={() => setTag(false)} onSave={(vendorIds, userIds) => void save(all({ vendorIds, userIds }), '업체와 담당을 바꿨어요.')} />}
      {del && <Confirm title="이 일정을 지울까요?" body={`${project.name} · ${t.name} (${spanText(from, to)})을 지워요. 되돌릴 수 없어요.`} yes="지우기" danger onYes={remove} onClose={() => setDel(false)} />}
    </>
  );
}

interface VReport {
  id: string;
  vendor: string;
  by: string;
  text: string | null;
  done: boolean;
  photos: { id: string; url: string | null }[];
  unread: boolean;
  at: string;
}

/** 협력팀이 일정 모아보기 링크에서 보낸 작업 완료 · 사진 · 메모 (열면 읽음). 사진은 현장 사진에 고객 숨김으로 들어가 있다 */
export function VendorReports({ taskId }: { taskId: string }) {
  const [rs, setRs] = useState<VReport[] | null>(null);
  useEffect(() => {
    let live = true;
    setRs(null);
    api<VReport[]>(`team/vendor-reports/${taskId}`)
      .then((r) => live && setRs(r))
      .catch(() => live && setRs([]));
    return () => {
      live = false;
    };
  }, [taskId]);
  if (!rs?.length) return null;
  const at = (v: string) => {
    const d = new Date(new Date(v).getTime() + 9 * 3600_000);
    return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
  };
  return (
    <section>
      <div className="st">
        <h3>협력팀 보고 {rs.length}개</h3>
      </div>
      {rs.map((r) => (
        <div key={r.id} className="log">
          <p className="row wrap" style={{ gap: 6 }}>
            <b>{r.vendor}</b>
            <span className="sm mut">
              {r.by} · {at(r.at)}
            </span>
            {r.done && <span className="tag grn">작업 완료</span>}
            {r.unread && <span className="tag acc">새 보고</span>}
          </p>
          {r.text && <p className="sm" style={{ whiteSpace: 'pre-wrap' }}>{r.text}</p>}
          {r.photos.length > 0 && (
            <div className="row wrap" style={{ gap: 6, marginTop: 6 }}>
              {r.photos.map((ph) =>
                ph.url ? (
                  <a key={ph.id} href={ph.url} target="_blank" rel="noreferrer">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={ph.url} alt="협력팀 사진" style={{ width: 64, height: 64, objectFit: 'cover', borderRadius: 8 }} />
                  </a>
                ) : null,
              )}
            </div>
          )}
        </div>
      ))}
      <p className="sm mut">사진은 현장 사진에 고객 숨김으로 들어가 있어요. 손님에게 보이려면 현장 기록 보관함 &gt; 사진에서 사진을 열어 &lsquo;고객 페이지에서 숨김&rsquo;을 풀어 주세요.</p>
    </section>
  );
}
