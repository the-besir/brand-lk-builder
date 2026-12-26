'use client';

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DRIVE_FOLDERS, PROJX_STATE_ORDER, type ShareComment } from '@the-besir/shared';
import { Card, Empty, Icon, toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { DateInput } from './date-field';
import { dayDiff, today } from './interior';
import { Confirm, Dot, Lightbox, Modal, PhotoAdd, Thumb, TradeChips, ago, hit, type Labels, type Picked, type Px, type PxDetail, type Shot } from './projx-kit';

import { DrawDialog, saveZip, shareFiles, type Take } from './photo-tools';
import { CommentBox } from './share-studio';

export { LaborDialog } from './projx-site-labor';
export { MemoDialog, MemoTab } from './projx-site-memo';

/** 현장 탭: 현장일지 · 사진 모아보기 · 다른 화면이 부르는 일지 창. 메모는 projx-site-memo, 출근부는 projx-site-labor */

export interface SitePhotoV {
  id: string;
  logId: string | null;
  fileId: string;
  trade: string | null;
  caption: string | null;
  hidden: boolean;
  takenAt: string;
  name: string;
  url: string | null;
  byName: string | null;
  createdAt: string;
}
export interface SiteLogV {
  id: string;
  date: string;
  content: string;
  trades: string[];
  open: boolean;
  byName: string | null;
  createdAt: string;
  photos: SitePhotoV[];
}
export interface TaskV {
  trade: string;
  name: string;
  startDate: string;
  endDate: string;
}
interface SiteData {
  logs: SiteLogV[];
  loose: SitePhotoV[];
  tasks: TaskV[];
}
type Ref = { id: string; name: string };

const WD = '일월화수목금토';
/** 2026-12-21 → 12월 21일 (월) */
export const kDay = (v: string) => `${Number(v.slice(5, 7))}월 ${Number(v.slice(8, 10))}일 (${WD[new Date(`${v.slice(0, 10)}T00:00:00Z`).getUTCDay()]})`;
/** 그날 일정에 걸린 공정 */
export const tradesOn = (tasks: TaskV[], date: string) => [...new Set(tasks.filter((t) => t.startDate <= date && date <= t.endDate).map((t) => t.trade))];

/* ───────── 일지 쓰기 · 고치기 창 ───────── */

export function SiteLogDialog({ p, onClose, onSaved, log, tasks: given }: { p: Ref; onClose: () => void; onSaved?: () => void; log?: SiteLogV; tasks?: TaskV[] }) {
  const [date, setDate] = useState(log?.date ?? today());
  const [trades, setTrades] = useState<string[]>(log?.trades ?? []);
  const [content, setContent] = useState(log?.content ?? '');
  const [open, setOpen] = useState(log?.open ?? false);
  const [added, setAdded] = useState<Picked[]>([]);
  const [docs, setDocs] = useState<DrivePic[]>([]);
  const [fromDrive, setFromDrive] = useState(false);
  const [gone, setGone] = useState<string[]>([]);
  const [tasks, setTasks] = useState<TaskV[]>(given ?? []);
  const [busy, setBusy] = useState(false);
  const touched = useRef(!!log);

  useEffect(() => {
    if (given) return;
    api<SiteData>(`projx/${p.id}/site`)
      .then((d) => setTasks(d.tasks))
      .catch(() => undefined);
  }, [p.id, given]);
  const hint = useMemo(() => tradesOn(tasks, date), [tasks, date]);
  // 새 일지는 그날 일정의 공정을 먼저 골라 둔다 (손대기 전까지만)
  useEffect(() => {
    if (!touched.current) setTrades(hint);
  }, [hint]);

  const kept = log?.photos.filter((x) => !gone.includes(x.id)) ?? [];
  const save = async () => {
    if (!content.trim() && !added.length && !docs.length && !kept.length) return toast('그날 있었던 일을 적거나 사진을 붙여 주세요.');
    setBusy(true);
    try {
      const body = { date, trades, content, open, fileIds: added.map((a) => a.fileId), docIds: docs.map((x) => x.id) };
      if (log) await api(`projx/${p.id}/site/logs/${log.id}`, { method: 'PATCH', body: { ...body, removePhotoIds: gone } });
      else await api(`projx/${p.id}/site/logs`, { method: 'POST', body });
      toast(log ? '현장일지를 고쳤어요.' : '현장일지를 남겼어요.');
      onSaved?.();
      onClose();
    } catch (e) {
      toast((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <Modal
      title={log ? '현장일지 고치기' : '현장일지 쓰기'}
      onClose={onClose}
      foot={
        <>
          <button className="btn" onClick={onClose}>
            취소
          </button>
          <button className="btn acc" disabled={busy} onClick={save}>
            저장
          </button>
        </>
      }
    >
      <p className="sm mut lk-st-for">{p.name}</p>
      <div className="fg">
        <div>
          <label>날짜</label>
          <DateInput value={date} max={today()} onChange={(e) => e.target.value && setDate(e.target.value)} aria-label="일지 날짜" />
        </div>
        <div>
          <label>공정 {hint.length > 0 && <span className="sm mut">· 점이 있는 공정은 이날 일정에 있어요</span>}</label>
          <TradeChips
            value={trades}
            hint={hint}
            onChange={(v) => {
              touched.current = true;
              setTrades(v);
            }}
          />
        </div>
        <div>
          <label htmlFor="lk-st-content">그날 있었던 일</label>
          <textarea id="lk-st-content" rows={5} value={content} onChange={(e) => setContent(e.target.value)} placeholder="예) 거실 타일 붙이기 끝. 내일 줄눈 넣어요." maxLength={4000} />
        </div>
        <div>
          <label>사진</label>
          {kept.length > 0 && (
            <div className="lk-photoadd lk-st-kept">
              {kept.map((x) => (
                <span key={x.id} className="ph">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {x.url ? <img src={x.url} alt="" /> : null}
                  <button type="button" aria-label="사진 떼기" onClick={() => setGone((g) => [...g, x.id])}>
                    <Icon name="x" size={14} />
                  </button>
                </span>
              ))}
            </div>
          )}
          <PhotoAdd value={added} onChange={setAdded} max={100} />
          <div className="lk-bar" style={{ marginTop: 8 }}>
            <button type="button" className="btn sm" onClick={() => setFromDrive(true)}>
              <Icon name="folder" size={16} />
              {docs.length ? `드라이브 사진 ${docs.length}장 고름` : '드라이브에서 가져오기'}
            </button>
          </div>
          {fromDrive && (
            <DrivePicDialog
              p={p}
              value={docs}
              onClose={() => setFromDrive(false)}
              onPick={(v) => {
                setDocs(v);
                setFromDrive(false);
              }}
            />
          )}
        </div>
        <label className="lk-st-open">
          <input type="checkbox" checked={open} onChange={(e) => setOpen(e.target.checked)} />
          <span>
            <b>고객에게 공개</b>
            <span className="sm mut">켜면 고객 페이지에서 이 일지와 사진이 보여요.</span>
          </span>
        </label>
      </div>
    </Modal>
  );
}

/* ───────── 드라이브에서 사진 가져오기 ───────── */

interface DrivePic {
  id: string;
  title: string;
  folder: string;
  mime: string;
  url: string | null;
  linked: boolean;
}
function DrivePicDialog({ p, value, onClose, onPick }: { p: Ref; value: DrivePic[]; onClose: () => void; onPick: (v: DrivePic[]) => void }) {
  const [rows, setRows] = useState<DrivePic[] | null>(null);
  const [sel, setSel] = useState<DrivePic[]>(value);
  useEffect(() => {
    api<{ docs: DrivePic[] }>(`projx/${p.id}/drive`)
      .then((d) => setRows(d.docs.filter((x) => x.mime.startsWith('image/') && !x.linked)))
      .catch((e: Error) => (toast(e.message), setRows([])));
  }, [p.id]);
  return (
    <Modal
      title="드라이브에서 가져오기"
      onClose={onClose}
      foot={
        <button className="btn acc" onClick={() => onPick(sel)}>
          {sel.length}장 붙이기
        </button>
      }
    >
      <p className="sm mut">이미 일지에 붙어 있는 사진은 빼고 보여 줘요. 사진은 한 장 그대로 양쪽에서 보여요.</p>
      {!rows && <p className="sm mut">불러오는 중…</p>}
      {rows?.length === 0 && <p className="sm mut">가져올 사진이 드라이브에 없어요.</p>}
      <div className="lk-st-grid wide" data-guard-skip>
        {rows?.map((x) => {
          const on = sel.some((y) => y.id === x.id);
          return (
            <Thumb key={x.id} url={x.url} alt={x.title} onClick={() => setSel(on ? sel.filter((y) => y.id !== x.id) : [...sel, x])}>
              <span className={`lk-st-pick ${on ? 'on' : ''}`}>{on && <Icon name="check" size={14} />}</span>
              <span className="lk-st-src">{x.folder}</span>
            </Thumb>
          );
        })}
      </div>
    </Modal>
  );
}

/* ───────── 드라이브로 보내기 ───────── */

function ToDriveDialog({ p, photoIds, onClose, onDone }: { p: Ref; photoIds: string[]; onClose: () => void; onDone: () => void }) {
  const [folders, setFolders] = useState<string[]>([...DRIVE_FOLDERS]);
  const [folder, setFolder] = useState<string>('공사 후 사진');
  const [byTrade, setByTrade] = useState(true);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api<{ folders: { name: string }[] }>(`projx/${p.id}/drive`)
      .then((d) => d.folders.length && setFolders(d.folders.map((f) => f.name)))
      .catch(() => undefined);
  }, [p.id]);
  const send = async () => {
    setBusy(true);
    try {
      const r = await api<{ added: number; skipped: number }>(`projx/${p.id}/site/to-drive`, { method: 'POST', body: { photoIds, folder, byTrade } });
      toast(r.skipped ? `${r.added}장을 보냈어요. 이미 드라이브에 있는 ${r.skipped}장은 뺐어요.` : `${r.added}장을 '${folder}' 칸으로 보냈어요.`);
      onDone();
      onClose();
    } catch (e) {
      toast((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <Modal
      title="드라이브로 보내기"
      onClose={onClose}
      foot={
        <>
          <button className="btn" onClick={onClose}>
            취소
          </button>
          <button className="btn acc" disabled={busy} onClick={send}>
            {photoIds.length}장 보내기
          </button>
        </>
      }
    >
      <p className="sm mut">사진은 그대로 한 장이에요. 드라이브 칸에서도 보이게만 해요.</p>
      <div className="lk-chips" role="radiogroup" aria-label="보낼 칸" data-guard-skip>
        {folders.map((f) => (
          <button key={f} type="button" role="radio" aria-checked={folder === f} className={`chip ${folder === f ? 'on' : ''}`} onClick={() => setFolder(f)}>
            {f}
          </button>
        ))}
      </div>
      <label className="lk-st-open" data-guard-skip>
        <input type="checkbox" checked={byTrade} onChange={(e) => setByTrade(e.target.checked)} />
        <span>
          <b>공정별로 나눠 담기</b>
          <span className="sm mut">칸 안에 공정 이름의 하위 폴더를 만들어 담아요.</span>
        </span>
      </label>
    </Modal>
  );
}

/* ───────── 현장일지 탭 ───────── */

export function SiteLogTab({ p, canWrite }: { p: PxDetail; canWrite: boolean }) {
  const [d, setD] = useState<SiteData | null>(null);
  const [trade, setTrade] = useState('');
  const [writing, setWriting] = useState<SiteLogV | 'new' | null>(null);
  const [del, setDel] = useState<SiteLogV | null>(null);
  const [picking, setPicking] = useState(false);
  const [sel, setSel] = useState<string[]>([]);
  const [sending, setSending] = useState(false);
  const [light, setLight] = useState<{ items: Shot[]; i: number; logId: string } | null>(null);
  const [draw, setDraw] = useState<{ url: string; logId: string } | null>(null);
  const [fold, setFold] = useState<string[]>([]);
  const [more, setMore] = useState<string[]>([]);
  const [find, setFind] = useState('');
  const [talk, setTalk] = useState<string | null>(null);
  const [comments, setComments] = useState<ShareComment[]>([]);

  const reload = useCallback(() => {
    api<SiteData>(`projx/${p.id}/site`)
      .then(setD)
      .catch((e: Error) => toast(e.message));
  }, [p.id]);
  useEffect(reload, [reload]);
  useEffect(() => {
    api<ShareComment[]>(`projects/${p.id}/share/comments`)
      .then(setComments)
      .catch(() => undefined);
  }, [p.id]);

  const logs = useMemo(() => d?.logs ?? [], [d]);
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const l of logs) for (const t of l.trades) m.set(t, (m.get(t) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [logs]);
  const days = useMemo(() => {
    const m = new Map<string, SiteLogV[]>();
    for (const l of trade ? logs.filter((x) => x.trades.includes(trade)) : logs) m.set(l.date, [...(m.get(l.date) ?? []), l]);
    return [...m.entries()];
  }, [logs, trade]);
  const months = useMemo(() => {
    const m = new Map<string, [string, SiteLogV[]][]>();
    for (const x of days) m.set(x[0].slice(0, 7), [...(m.get(x[0].slice(0, 7)) ?? []), x]);
    return [...m.entries()];
  }, [days]);
  const allFolded = months.length > 0 && months.every(([k]) => fold.includes(k));

  const setOpen = async (l: SiteLogV, open: boolean) => {
    try {
      await api(`projx/${p.id}/site/logs/${l.id}`, { method: 'PATCH', body: { open } });
      toast(open ? '고객에게 공개했어요.' : '고객에게 안 보이게 했어요.');
      reload();
    } catch (e) {
      toast((e as Error).message);
    }
  };
  const toggle = (id: string) => setSel((v) => (v.includes(id) ? v.filter((x) => x !== id) : [...v, id]));
  const stopPick = () => {
    setPicking(false);
    setSel([]);
    reload();
  };

  if (!d)
    return (
      <Card>
        <Empty>불러오는 중…</Empty>
      </Card>
    );

  return (
    <div className="lk-st">
      <div className="lk-bar">
        <h3 className="lk-sec">
          현장일지 <span className="n">{logs.length}건</span>
        </h3>
        <span className="grow" />
        {logs.length > 0 && (
          <button className="btn sm ghost" onClick={() => setFold(allFolded ? [] : months.map(([k]) => k))}>
            {allFolded ? '모두 펼치기' : '모두 접기'}
          </button>
        )}
        {canWrite && logs.some((l) => l.photos.length) && (
          <button className={`btn sm ${picking ? 'on' : ''}`} onClick={() => (picking ? stopPick() : setPicking(true))}>
            <Icon name="folder" size={16} />
            {picking ? '고르기 끝내기' : '사진 골라 드라이브로'}
          </button>
        )}
        {canWrite && !picking && (
          <button className="btn sm acc" onClick={() => setWriting('new')}>
            <Icon name="plus" size={16} />
            일지 쓰기
          </button>
        )}
        {picking && (
          <button className="btn sm acc" disabled={!sel.length} onClick={() => setSending(true)}>
            {sel.length}장 보내기
          </button>
        )}
      </div>

      {logs.length === 0 ? (
        <div className="lk-st-none">
          <Icon name="note" size={24} />
          <b>아직 남긴 일지가 없어요</b>
          <p>그날 한 일과 사진을 남기면 날짜순으로 쌓여요. 고객에게 보여 줄 일지만 골라 공개할 수 있어요.</p>
        </div>
      ) : (
        <div className="lk-st-body">
          <nav className="lk-st-toc" aria-label="공정 목차">
            <button className={trade === '' ? 'on' : ''} onClick={() => setTrade('')}>
              <span>전체</span>
              <i>{logs.length}</i>
            </button>
            {counts.length > 7 && <input data-guard-skip value={find} onChange={(e) => setFind(e.target.value)} placeholder="공정 찾기" aria-label="공정 찾기" />}
            {counts.filter(([t]) => hit(t, find)).map(([t, n]) => (
              <button key={t} className={trade === t ? 'on' : ''} onClick={() => setTrade(t)}>
                <span>{t}</span>
                <i>{n}</i>
              </button>
            ))}
          </nav>
          <div className="lk-st-days">
            {months.map(([mon, mdays]) => {
              const shut = fold.includes(mon);
              const ml = mdays.flatMap(([, l]) => l);
              return (
                <Fragment key={mon}>
                  <button className="lk-st-mon" aria-expanded={!shut} onClick={() => setFold(shut ? fold.filter((x) => x !== mon) : [...fold, mon])}>
                    <Icon name={shut ? 'chevR' : 'chevD'} size={18} />
                    <b>
                      {mon.slice(0, 4)}년 {Number(mon.slice(5))}월
                    </b>
                    <span>
                      일지 {ml.length}건 · {mdays.length}일 · 사진 {ml.reduce((a, l) => a + l.photos.length, 0)}장
                    </span>
                  </button>
            {!shut && mdays.map(([date, list]) => {
              const plan = tradesOn(d.tasks, date);
              const nth = p.startDate ? dayDiff(p.startDate, date) + 1 : 0;
              return (
                <section key={date} className="lk-st-day">
                  <header>
                    <b>{kDay(date)}</b>
                    {nth > 0 && <span className="sm mut">공사 {nth}일째</span>}
                    {plan.length > 0 && <span className="sm mut plan">일정 · {plan.join(', ')}</span>}
                  </header>
                  {list.map((l) => (
                    <article key={l.id} className="lk-st-log">
                      <div className="top">
                        {l.trades.map((t) => (
                          <span key={t} className="tag">
                            {t}
                          </span>
                        ))}
                        {l.trades.length === 0 && <span className="sm mut">공정 없음</span>}
                        <span className="grow" />
                        <button className={`lk-st-eye ${l.open ? 'on' : ''}`} disabled={!canWrite} aria-pressed={l.open} onClick={() => setOpen(l, !l.open)}>
                          <Icon name={l.open ? 'eye' : 'eyeOff'} size={16} />
                          {l.open ? '고객 공개' : '우리만'}
                        </button>
                      </div>
                      {l.content && <p className="txt">{l.content}</p>}
                      {l.photos.length > 0 && (
                        <div className="lk-st-grid">
                          {(picking || more.includes(l.id) || l.photos.length <= 5 ? l.photos : l.photos.slice(0, 4)).map((ph, i) => (
                            <Thumb
                              key={ph.id}
                              url={ph.url}
                              alt={ph.caption ?? ph.name}
                              onClick={() => (picking ? toggle(ph.id) : setLight({ items: l.photos.map((x) => ({ url: x.url, caption: x.caption ?? `${kDay(l.date)} ${l.trades.join(' · ')}`, name: x.name })), i, logId: l.id }))}
                            >
                              {picking && <span className={`lk-st-pick ${sel.includes(ph.id) ? 'on' : ''}`}>{sel.includes(ph.id) && <Icon name="check" size={14} />}</span>}
                            </Thumb>
                          ))}
                          {!picking && !more.includes(l.id) && l.photos.length > 5 && (
                            <button className="lk-thumb more" onClick={() => setMore([...more, l.id])} aria-label={`사진 ${l.photos.length - 4}장 더 보기`}>
                              +{l.photos.length - 4}
                            </button>
                          )}
                        </div>
                      )}
                      {talk === l.id && <CommentBox projectId={p.id} list={comments} logId={l.id} canWrite={canWrite} onChange={setComments} />}
                      <div className="foot">
                        <span className="sm mut">
                          {[l.byName, ago(l.createdAt)].filter(Boolean).join(' · ')}
                          {l.photos.length > 0 && ` · 사진 ${l.photos.length}장`}
                        </span>
                        <span className="grow" />
                        {(l.open || comments.some((c) => c.logId === l.id)) && (
                          <button className="btn xs" aria-expanded={talk === l.id} onClick={() => setTalk(talk === l.id ? null : l.id)}>
                            손님 의견 {comments.filter((c) => c.logId === l.id).length || ''}
                            {comments.some((c) => c.logId === l.id && c.from === 'customer' && !c.seen) && <i className="lk-hintdot" />}
                          </button>
                        )}
                        {canWrite && !picking && (
                          <>
                            <button className="btn xs" onClick={() => setWriting(l)}>
                              고치기
                            </button>
                            <button className="btn xs" onClick={() => setDel(l)}>
                              지우기
                            </button>
                          </>
                        )}
                      </div>
                    </article>
                  ))}
                </section>
              );
            })}
                </Fragment>
              );
            })}
            {days.length === 0 && <p className="sm mut">이 공정으로 남긴 일지가 없어요.</p>}
          </div>
        </div>
      )}

      {writing && <SiteLogDialog p={p} tasks={d.tasks} log={writing === 'new' ? undefined : writing} onClose={() => setWriting(null)} onSaved={reload} />}
      {sending && <ToDriveDialog p={p} photoIds={sel} onClose={() => setSending(false)} onDone={stopPick} />}
      {del && (
        <Confirm
          title="이 일지를 지울까요?"
          body={`${kDay(del.date)} 일지와 붙은 사진 ${del.photos.length}장이 지워져요. 드라이브로 보낸 사진은 드라이브에 남아요.`}
          yes="지우기"
          danger
          onClose={() => setDel(null)}
          onYes={async () => {
            await api(`projx/${p.id}/site/logs/${del.id}`, { method: 'DELETE' });
            toast('현장일지를 지웠어요.');
            reload();
          }}
        />
      )}
      {light && <Lightbox items={light.items} index={light.i} onIndex={(i) => setLight({ ...light, i })} onClose={() => setLight(null)} extra={canWrite && light.items[light.i]?.url && <DrawButton onClick={() => (setDraw({ url: light.items[light.i]!.url!, logId: light.logId }), setLight(null))} />} />}
      {draw && <DrawDialog url={draw.url} onClose={() => setDraw(null)} onSaved={async (fileId) => (await addDrawn(p.id, draw.logId, fileId), reload())} />}
    </div>
  );
}

function DrawButton({ onClick }: { onClick: () => void }) {
  return (
    <button className="btn sm" onClick={onClick}>
      <Icon name="pen" size={16} />
      그리기
    </button>
  );
}
/** 그린 사진은 원본 옆에 새 사진으로. 일지에 없던 사진이면 오늘 일지를 하나 만든다 */
async function addDrawn(projectId: string, logId: string | null, fileId: string) {
  if (logId) await api(`projx/${projectId}/site/logs/${logId}`, { method: 'PATCH', body: { fileIds: [fileId] } });
  else await api(`projx/${projectId}/site/logs`, { method: 'POST', body: { date: today(), content: '사진에 표시해 둔 내용이에요.', trades: [], open: false, fileIds: [fileId] } });
  toast(logId ? '표시한 사진을 이 일지에 더했어요.' : '표시한 사진으로 오늘 일지를 만들었어요.');
}

/* ───────── 사진 모아보기 ───────── */

interface GalleryPhoto {
  id: string;
  source: string;
  url: string | null;
  date: string;
  caption: string;
  trade: string | null;
  byName: string | null;
  at: string;
  logId?: string | null;
}
const SOURCES = ['현장일지', '사진만', '메모', 'A/S', '채팅', '도면'];
/** 드라이브로 보낼 수 있는 것은 현장 사진뿐 */
const isSite = (x: GalleryPhoto) => x.source === '현장일지' || x.source === '사진만';

export function PhotoTab({ p, canWrite }: { p: PxDetail; canWrite: boolean }) {
  const [rows, setRows] = useState<GalleryPhoto[] | null>(null);
  const [src, setSrc] = useState('');
  const [trade, setTrade] = useState('');
  const [month, setMonth] = useState('');
  const [light, setLight] = useState<number | null>(null);
  const [writing, setWriting] = useState(false);
  const [picking, setPicking] = useState(false);
  const [sel, setSel] = useState<string[]>([]);
  const [sending, setSending] = useState(false);
  const [busy, setBusy] = useState('');
  const [draw, setDraw] = useState<GalleryPhoto | null>(null);
  const reload = useCallback(() => {
    api<{ photos: GalleryPhoto[] }>(`projx/${p.id}/photos`)
      .then((d) => setRows(d.photos))
      .catch((e: Error) => toast(e.message));
  }, [p.id]);
  useEffect(reload, [reload]);

  const all = useMemo(() => rows ?? [], [rows]);
  const trades = [...new Set(all.map((x) => x.trade).filter((t): t is string => !!t))];
  const months = [...new Set(all.map((x) => x.date.slice(0, 7)))];
  const shown = useMemo(() => all.filter((x) => (!src || x.source === src) && (!trade || x.trade === trade) && (!month || x.date.startsWith(month))), [all, src, trade, month]);
  const days = useMemo(() => {
    const m = new Map<string, { x: GalleryPhoto; i: number }[]>();
    shown.forEach((x, i) => m.set(x.date, [...(m.get(x.date) ?? []), { x, i }]));
    return [...m.entries()];
  }, [shown]);
  const key = (x: GalleryPhoto) => `${x.source}${x.id}`;
  const chosen = shown.filter((x) => sel.includes(key(x)));
  const take = (list: GalleryPhoto[]): Take[] => list.map((x) => ({ url: x.url, name: [x.date, x.trade ?? x.source].join(' ') }));
  const stop = () => (setPicking(false), setSel([]));

  if (!rows)
    return (
      <Card>
        <Empty>불러오는 중…</Empty>
      </Card>
    );
  return (
    <div className="lk-st">
      <div className="lk-bar">
        <h3 className="lk-sec">
          사진 <span className="n">{shown.length === all.length ? `${all.length}장` : `${shown.length} / ${all.length}장`}</span>
        </h3>
        <span className="grow" />
        {picking ? (
          <>
            <button className="btn sm" onClick={() => setSel(chosen.length === shown.length ? [] : shown.map(key))}>
              {chosen.length === shown.length ? '모두 풀기' : '모두 고르기'}
            </button>
            <button className="btn sm" disabled={!chosen.length || !!busy} onClick={() => shareFiles(take(chosen), p.alias || p.name, setBusy)}>
              <Icon name="share" size={16} />
              공유
            </button>
            <button className="btn sm" disabled={!chosen.length || !!busy} onClick={() => saveZip(take(chosen), `${p.alias || p.name} 사진`, setBusy)}>
              <Icon name="download" size={16} />
              {busy || `${chosen.length}장 받기`}
            </button>
            {canWrite && (
              <button className="btn sm" disabled={!chosen.some(isSite)} title="현장일지에 올린 사진만 보낼 수 있어요" onClick={() => setSending(true)}>
                드라이브로
              </button>
            )}
            <button className="btn sm on" onClick={stop}>
              고르기 끝내기
            </button>
          </>
        ) : (
          <>
            {all.length > 0 && (
              <>
                <button className="btn sm" onClick={() => setPicking(true)}>
                  골라서 받기
                </button>
                <button className="btn sm" disabled={!!busy || !shown.length} onClick={() => saveZip(take(shown), `${p.alias || p.name} 사진`, setBusy)}>
                  <Icon name="download" size={16} />
                  {busy || '모두 받기'}
                </button>
              </>
            )}
            {canWrite && (
              <button className="btn sm acc" onClick={() => setWriting(true)}>
                <Icon name="plus" size={16} />
                사진 더하기
              </button>
            )}
          </>
        )}
        {trades.length > 0 && (
          <select className="lk-st-sel" value={trade} onChange={(e) => setTrade(e.target.value)} aria-label="공정으로 거르기">
            <option value="">모든 공정</option>
            {trades.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        )}
        {months.length > 1 && (
          <select className="lk-st-sel" value={month} onChange={(e) => setMonth(e.target.value)} aria-label="달로 거르기">
            <option value="">모든 달</option>
            {months.map((m) => (
              <option key={m} value={m}>
                {m.slice(0, 4)}년 {Number(m.slice(5))}월
              </option>
            ))}
          </select>
        )}
      </div>
      {all.length === 0 ? (
        <div className="lk-st-none">
          <Icon name="image" size={24} />
          <b>아직 사진이 없어요</b>
          <p>현장일지 · 메모 · A/S 에 붙인 사진이 여기에 날짜순으로 모여요.</p>
        </div>
      ) : (
        <>
          <div className="lk-chips" role="group" aria-label="출처로 거르기">
            <button className={`chip ${src === '' ? 'on' : ''}`} onClick={() => setSrc('')}>
              전체 {all.length}
            </button>
            {SOURCES.map((s) => {
              const n = all.filter((x) => x.source === s).length;
              return n ? (
                <button key={s} className={`chip ${src === s ? 'on' : ''}`} onClick={() => setSrc(s)}>
                  {s} {n}
                </button>
              ) : null;
            })}
          </div>
          {days.map(([date, list]) => (
            <section key={date} className="lk-st-day">
              <header>
                <b>{kDay(date)}</b>
                <span className="sm mut">{list.length}장</span>
                {[...new Set(list.map(({ x }) => x.trade).filter((t): t is string => !!t))].slice(0, 6).map((t) => (
                  <span key={t} className="tag">
                    {t}
                  </span>
                ))}
              </header>
              <div className="lk-st-grid wide">
                {list.map(({ x, i }) => (
                  <Thumb key={key(x)} url={x.url} alt={x.caption} onClick={() => (picking ? setSel(sel.includes(key(x)) ? sel.filter((k) => k !== key(x)) : [...sel, key(x)]) : setLight(i))}>
                    {picking && <span className={`lk-st-pick ${sel.includes(key(x)) ? 'on' : ''}`}>{sel.includes(key(x)) && <Icon name="check" size={14} />}</span>}
                    <span className="lk-st-src" title={[x.byName, ago(x.at)].filter(Boolean).join(' · ')}>
                      {x.trade ?? x.source}
                      {x.byName && ` · ${x.byName}`}
                    </span>
                  </Thumb>
                ))}
              </div>
            </section>
          ))}
          {shown.length === 0 && <p className="sm mut">고른 조건에 맞는 사진이 없어요.</p>}
        </>
      )}
      {light != null && (
        <Lightbox items={shown.map((x) => ({ url: x.url, caption: [kDay(x.date), x.source, x.trade, x.byName && `${x.byName} ${new Date(Date.parse(x.at) + 9 * 3600_000).toISOString().slice(11, 16)}`, x.caption].filter(Boolean).join(' · ') }))} index={light} onIndex={setLight} onClose={() => setLight(null)} extra={canWrite && shown[light]?.url && <DrawButton onClick={() => (setDraw(shown[light]!), setLight(null))} />} />
      )}
      {writing && <SiteLogDialog p={p} onClose={() => setWriting(false)} onSaved={reload} />}
      {sending && <ToDriveDialog p={p} photoIds={chosen.filter(isSite).map((x) => x.id)} onClose={() => setSending(false)} onDone={stop} />}
      {draw?.url && <DrawDialog url={draw.url} onClose={() => setDraw(null)} onSaved={async (fileId) => (await addDrawn(p.id, draw.logId ?? null, fileId), reload())} />}
    </div>
  );
}

/* ───────── 현장 고르기 (다른 화면이 부르는 창들이 같이 쓴다) ───────── */

const RECENT = 'lk-projx-recent';
/** 이 브라우저에서 최근에 본 현장 (새것부터) */
export function recentSites(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT) ?? '[]') as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}
export function seeSite(id: string) {
  try {
    localStorage.setItem(RECENT, JSON.stringify([id, ...recentSites().filter((x) => x !== id)].slice(0, 6)));
  } catch {
    /* 저장이 막힌 브라우저에서는 최근 목록만 안 보인다 */
  }
}

export function ProjectPick({ value, onPick }: { value: string; onPick: (p: Px) => void }) {
  const [rows, setRows] = useState<Px[] | null>(null);
  const [labels, setLabels] = useState<Labels | null>(null);
  const [q, setQ] = useState('');
  const [state, setState] = useState('');
  useEffect(() => {
    api<{ rows: Px[]; labels: Labels }>('projx')
      .then((d) => {
        setRows([...d.rows].sort((a, b) => PROJX_STATE_ORDER.indexOf(a.state) - PROJX_STATE_ORDER.indexOf(b.state)));
        setLabels(d.labels);
      })
      .catch((e: Error) => toast(e.message));
  }, []);
  const found = (rows ?? []).filter((r) => hit(r.name, q) || hit(r.alias, q) || hit(r.customerName, q) || hit(r.address, q));
  const shown = found.filter((r) => !state || r.state === state);
  const recent = q || state ? [] : recentSites().filter((id) => id !== value).flatMap((id) => (rows ?? []).filter((r) => r.id === id)).slice(0, 3);
  const line = (r: Px, key: string) => (
    <button key={key} type="button" role="radio" aria-checked={value === r.id} className={value === r.id ? 'on' : ''} onClick={() => onPick(r)}>
      <Dot p={r} />
      <span className="tx">
        <b>{r.name}</b>
        <small>{[r.customerName, r.address].filter(Boolean).join(' · ') || '주소 없음'}</small>
      </span>
      {value === r.id && <Icon name="check" size={16} />}
    </button>
  );
  return (
    <div className="lk-st-pp" data-guard-skip>
      <div className="lk-find">
        <Icon name="search" size={16} />
        <input data-guard-skip value={q} onChange={(e) => setQ(e.target.value)} placeholder="현장 이름 · 고객 · 주소 · 초성" aria-label="현장 찾기" />
      </div>
      <div className="lk-chips" role="group" aria-label="상태로 거르기" data-guard-skip>
        <button type="button" className={`chip ${state ? '' : 'on'}`} onClick={() => setState('')}>
          전체 {found.length}
        </button>
        {PROJX_STATE_ORDER.map((st) => {
          const n = found.filter((r) => r.state === st).length;
          return n || state === st ? (
            <button key={st} type="button" className={`chip ${state === st ? 'on' : ''}`} onClick={() => setState(state === st ? '' : st)}>
              {labels?.[st]} {n}
            </button>
          ) : null;
        })}
      </div>
      <div className="list" role="radiogroup" aria-label="현장" data-guard-skip>
        {recent.length > 0 && (
          <>
            <h4>최근 본 현장</h4>
            {recent.map((r) => line(r, `r${r.id}`))}
          </>
        )}
        {!rows && <p className="sm mut">불러오는 중…</p>}
        {rows && shown.length === 0 && <p className="sm mut">찾는 현장이 없어요.</p>}
        {PROJX_STATE_ORDER.map((st) => {
          const list = shown.filter((r) => r.state === st);
          if (!list.length) return null;
          return (
            <Fragment key={st}>
              <h4>
                {labels?.[st]} {list.length}
              </h4>
              {list.map((r) => line(r, r.id))}
            </Fragment>
          );
        })}
      </div>
    </div>
  );
}

/** 홈 · 일정에서 부르는 "현장일지 쓰기": 현장을 고르면 바로 일지 창으로 넘어간다 */
export function SiteLogPickDialog({ onClose, onSaved }: { onClose: () => void; onSaved?: () => void }) {
  const [p, setP] = useState<Px | null>(null);
  if (p) return <SiteLogDialog p={p} onClose={onClose} onSaved={onSaved} />;
  return (
    <Modal title="어느 현장의 일지인가요?" onClose={onClose}>
      <ProjectPick value="" onPick={setP} />
    </Modal>
  );
}
