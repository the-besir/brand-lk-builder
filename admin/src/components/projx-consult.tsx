'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { CONSULT_KIND_KEYS, LEAD_LOG_KIND, PROJX_STATE_ORDER, type ConsultKind, type LeadLogKindKey } from '@the-besir/shared';
import { Empty, Icon, toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { TradeManager } from './board-dialogs';
import { useBoardMeta } from './board-lib';
import { refreshCompanyTrades, useCompanyTrades } from './company-trades';
import { DateField } from './date-field';
import { today } from './interior';
import { Confirm, Dot, Lightbox, Modal, PhotoAdd, StaffPicker, STATE_TONE, Thumb, ago, hit, ymd, type Labels, type Picked, type Px, type PxDetail, type Staff } from './projx-kit';

/** 상담 탭: 상담 기록(통화 · 방문 · 문자를 적고 요약 → 안 정해진 것)과 견적상담(공정 체크 + 메모). 서버는 projx/:id/consult */

interface Summary {
  text: string;
  trades: { trade: string; note: string }[];
  todos: { text: string; date: string | null }[];
  at: string;
  /** ai: Claude 요약, example: AI 가 안 돼서 규칙으로 뽑은 것 (예전 기록은 비어 있어 예시로 본다) */
  by?: 'ai' | 'example';
}
const isAi = (s: Summary) => s.by === 'ai';
interface Log {
  id: string;
  content: string;
  createdAt: string;
  byName: string | null;
  kind: ConsultKind;
  who: string;
  tags: { id: string; name: string }[];
  photos: { fileId: string; url: string | null }[];
  summary: Summary | null;
  confirmed: boolean;
  open: boolean;
  openText: string | null;
  openFileIds: string[] | null;
}
/** 문의 · 상담(손님 상담 창 · 옆 패널)에서 적은 기록. 같은 상담 기록 줄에 함께 보인다 */
interface LeadLogRow {
  src: 'lead';
  id: string;
  kind: LeadLogKindKey;
  content: string;
  createdAt: string;
  byName: string | null;
  scheduledAt: string | null;
  done: boolean;
}
interface Pending {
  id: string;
  text: string;
  date: string | null;
  done: boolean;
  eventId?: string;
}
interface QuoteMemo {
  id: string;
  trade: string | null;
  text: string;
  at: string;
  by: string;
}
interface Quote {
  checked: string[];
  memos: QuoteMemo[];
}
interface Consult {
  leadId: string | null;
  logs: Log[];
  leadLogs?: Omit<LeadLogRow, 'src'>[];
  upcoming: { id: string; title: string; date: string; time: string | null }[];
  pending: Pending[];
  quote: Quote;
}

const rid = () => Math.random().toString(36).slice(2, 10);
const mdw = (iso: string) => {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00`);
  return `${d.getMonth() + 1}월 ${d.getDate()}일 (${'일월화수목금토'[d.getDay()]})`;
};

/** 기록 적는 칸. 탭 안 카드와 다른 화면이 부르는 창이 같이 쓴다 */
function Compose({ projectId, who0, staff, onSaved, inDialog, formId, onReady }: { projectId: string; who0: string; staff: Staff[]; onSaved: (logId: string) => void; inDialog?: boolean; formId?: string; onReady?: (ok: boolean) => void }) {
  const [text, setText] = useState('');
  const [date, setDate] = useState(today());
  const [kind, setKind] = useState<ConsultKind>('통화');
  const [who, setWho] = useState(who0);
  const [tags, setTags] = useState<string[]>([]);
  const [photos, setPhotos] = useState<Picked[]>([]);
  const [pick, setPick] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => setWho(who0), [who0]);
  const ok = !!text.trim() && !busy;
  useEffect(() => onReady?.(ok), [ok, onReady]);
  const save = async () => {
    if (busy) return;
    if (!text.trim()) return toast('상담 내용을 적어 주세요.');
    setBusy(true);
    try {
      const made = await api<{ id: string }>(`projx/${projectId}/consult/logs`, { body: { content: text.trim(), date, kind, who: who.trim(), tags, fileIds: photos.map((p) => p.fileId) } });
      toast(tags.length ? '기록했어요. 담당으로 고른 분에게 알렸어요.' : '기록했어요.');
      setText('');
      setTags([]);
      setPhotos([]);
      onSaved(made.id);
    } catch (e) {
      toast((e as Error).message);
    }
    setBusy(false);
  };
  return (
    <>
    <form
      id={formId}
      className="lk-cs-write"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <textarea rows={inDialog ? 6 : 4} value={text} onChange={(e) => setText(e.target.value)} placeholder="통화 · 문자 내용을 붙여 넣거나 짧게 적어 주세요. 정리는 기록한 뒤 요약 버튼으로 해요." aria-label="상담 내용" />
      <div className="seg" role="group" aria-label="종류">
        {CONSULT_KIND_KEYS.map((k) => (
          <button type="button" key={k} className={kind === k ? 'on' : ''} aria-pressed={kind === k} onClick={() => setKind(k)}>
            {k}
          </button>
        ))}
      </div>
      <div className="lk-cs-meta">
        <span className="tb lk-df">
          <DateField value={date} onChange={(v) => setDate(v || today())} max={today()} ariaLabel="상담한 날" />
        </span>
        <input value={who} onChange={(e) => setWho(e.target.value)} placeholder="상대 이름" aria-label="상대" maxLength={40} />
        <button type="button" className="btn" onClick={() => setPick(true)}>
          <Icon name="users" size={16} />
          {tags.length ? `담당 ${tags.length}명` : '담당 고르기'}
        </button>
      </div>
      {tags.length > 0 && (
        <div className="lk-cs-tags">
          {tags.map((t) => (
            <span key={t} className="tag">
              {staff.find((s) => s.id === t)?.name ?? ''}
            </span>
          ))}
        </div>
      )}
      <PhotoAdd value={photos} onChange={setPhotos} max={20} label="사진" />
      {!inDialog && (
        <div className="row">
          <span className="sm mut grow">담당으로 고른 분에게는 알림이 가요.</span>
          <button className="btn acc" disabled={!text.trim() || busy}>
            기록하기
          </button>
        </div>
      )}
    </form>
      {pick && (
        <StaffPicker
          staff={staff}
          value={tags}
          title="담당 고르기"
          onClose={() => setPick(false)}
          onDone={(ids) => {
            setTags(ids);
            setPick(false);
          }}
        />
      )}
    </>
  );
}

export function ConsultTab({ p, canWrite, staff, sub, onChanged }: { p: PxDetail; canWrite: boolean; staff: Staff[]; sub: 'log' | 'quote'; onChanged?: () => void }) {
  const [d, setD] = useState<Consult | null>(null);
  const reload = useCallback(() => {
    api<Consult>(`projx/${p.id}/consult`)
      .then(setD)
      .catch((e: Error) => toast(e.message));
  }, [p.id]);
  useEffect(reload, [reload]);
  if (!d) return <Empty>불러오는 중…</Empty>;
  return sub === 'quote' ? (
    <QuoteConsult p={p} canWrite={canWrite} quote={d.quote} onSaved={(q) => setD({ ...d, quote: q })} />
  ) : (
    <LogView
      p={p}
      d={d}
      canWrite={canWrite}
      staff={staff}
      reload={() => {
        reload();
        onChanged?.();
      }}
      setPending={(pending) => setD({ ...d, pending })}
    />
  );
}

function LogView({ p, d, canWrite, staff, reload, setPending }: { p: PxDetail; d: Consult; canWrite: boolean; staff: Staff[]; reload: () => void; setPending: (v: Pending[]) => void }) {
  const [edit, setEdit] = useState<Log | null>(null);
  const [del, setDel] = useState<Log | null>(null);
  const [show, setShow] = useState<Log | null>(null);
  const [busy, setBusy] = useState('');
  const [light, setLight] = useState<{ log: Log; i: number } | null>(null);
  const [line, setLine] = useState('');
  const [lineDate, setLineDate] = useState('');

  const act = async (fn: () => Promise<unknown>, msg?: string) => {
    try {
      await fn();
      if (msg) toast(msg);
      reload();
    } catch (e) {
      toast((e as Error).message);
    }
  };
  const summarize = async (l: Log) => {
    setBusy(l.id);
    let ai = true;
    await act(async () => {
      ai = (await api<{ ai?: boolean }>(`projx/${p.id}/consult/logs/${l.id}/summary`, { method: 'POST' })).ai !== false;
    });
    toast(ai ? 'AI 가 요약했어요. 읽어 보고 확인을 눌러 주세요.' : 'AI 가 안 돼서 글에서 규칙으로 뽑았어요. 잠시 뒤 다시 요약해 보세요.');
    setBusy('');
  };
  const pend = async (path: string, method: string, body?: object, msg?: string) => {
    try {
      setPending(await api<Pending[]>(`projx/${p.id}/consult/pending${path}`, { method, body }));
      if (msg) toast(msg);
    } catch (e) {
      toast((e as Error).message);
    }
  };
  const addLine = async () => {
    if (!line.trim()) return;
    await pend('', 'POST', { text: line.trim(), date: lineDate || null });
    setLine('');
    setLineDate('');
  };
  const open = d.pending.filter((x) => !x.done);
  const closed = d.pending.filter((x) => x.done);
  // 현장 상담 기록과 문의 · 상담 기록을 한 줄로 (최근 것부터)
  const merged: (Log | LeadLogRow)[] = [...d.logs, ...(d.leadLogs ?? []).map((l) => ({ ...l, src: 'lead' as const }))].sort(
    (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
  );
  const dropLead = async (l: LeadLogRow) => {
    if (!d.leadId || !confirm('이 기록을 지울까요?')) return;
    await act(() => api(`leads/${d.leadId}/logs/${l.id}`, { method: 'DELETE' }), '지웠어요.');
  };

  return (
    <div className="lk-cs-grid">
      <div className="col lk-cs-main">
        {canWrite && (
          <section className="lk-cs-pan">
            <h3 className="lk-sec">통화 · 상담 기록하기</h3>
            <details className="lk-cs-tip">
              <summary>
                <Icon name="chevR" size={16} />
                이렇게 적으면 편해요
              </summary>
              <ul>
                <li>통화한 내용은 말한 그대로 짧게 적어도 돼요. 요약을 누르면 공정별로 나눠 드려요.</li>
                <li>&lsquo;다음 주 화요일까지&rsquo;처럼 날짜를 적으면 약속으로 뽑혀 달력에 올릴 수 있어요.</li>
                <li>원문은 손님에게 보이지 않아요. 보여 줄 글은 &lsquo;고객 공개&rsquo;에서 따로 적어요.</li>
              </ul>
            </details>
            <Compose projectId={p.id} who0={p.customerName ?? ''} staff={staff} onSaved={reload} />
          </section>
        )}
        <h3 className="lk-sec">
          기록 <span className="n">{merged.length}건</span>
        </h3>
        {merged.length === 0 ? (
          <Empty>아직 기록이 없어요. {canWrite ? '위에 통화 · 문자 내용을 적고 기록해 보세요.' : ''}</Empty>
        ) : (
          merged.map((l) =>
            'src' in l ? (
              <article key={l.id} className="lk-cs-log">
                <div className="row head">
                  <span className="tag acc">{LEAD_LOG_KIND[l.kind]}</span>
                  <span className="tag">문의 · 상담에서 적음</span>
                  <span className="sm mut">
                    {ymd(new Date(Date.parse(l.createdAt) + 9 * 3600_000).toISOString())} · {l.byName ?? ''} · {ago(l.createdAt)}
                  </span>
                  <span className="grow" />
                  {l.scheduledAt && <span className={`tag ${l.done ? '' : 'yel'}`}>약속 {ymd(new Date(Date.parse(l.scheduledAt) + 9 * 3600_000).toISOString())}</span>}
                </div>
                <p className="body">{l.content}</p>
                {canWrite && (
                  <div className="row acts">
                    <span className="grow" />
                    <button className="btn sm ghost" onClick={() => dropLead(l)} aria-label="기록 지우기">
                      <Icon name="trash" size={16} />
                      지우기
                    </button>
                  </div>
                )}
              </article>
            ) : (
            <article key={l.id} className="lk-cs-log">
              <div className="row head">
                <span className="tag acc">{l.kind}</span>
                <b>{l.who ? `${l.who} 님` : '상대 없음'}</b>
                <span className="sm mut">
                  {ymd(new Date(Date.parse(l.createdAt) + 9 * 3600_000).toISOString())} · {l.byName ?? ''} · {ago(l.createdAt)}
                </span>
                <span className="grow" />
                {l.open && (
                  <span className="tag blu">
                    <Icon name="eye" size={12} />
                    고객 공개
                  </span>
                )}
              </div>
              <p className="body">{l.content}</p>
              {l.tags.length > 0 && (
                <div className="lk-cs-tags">
                  <span className="sm mut">담당</span>
                  {l.tags.map((t) => (
                    <span key={t.id} className="tag">
                      {t.name}
                    </span>
                  ))}
                </div>
              )}
              {l.photos.length > 0 && (
                <div className="lk-cs-photos">
                  {l.photos.map((ph, i) => (
                    <Thumb key={ph.fileId} url={ph.url} onClick={() => setLight({ log: l, i })} />
                  ))}
                </div>
              )}
              {l.summary && (
                <div className="lk-cs-sum">
                  <div className="row">
                    <b>요약</b>
                    {!isAi(l.summary) && <span className="lk-sample">규칙 요약</span>}
                    <span className="grow" />
                    {l.confirmed && <span className="tag grn">확인함</span>}
                  </div>
                  <p>{l.summary.text}</p>
                  {l.summary.trades.length > 0 && (
                    <dl className="kv">
                      {l.summary.trades.map((t) => (
                        <div key={t.trade} style={{ display: 'contents' }}>
                          <dt>{t.trade}</dt>
                          <dd>{t.note}</dd>
                        </div>
                      ))}
                    </dl>
                  )}
                  {l.summary.todos.length > 0 && (
                    <ul>
                      {l.summary.todos.map((t, i) => (
                        <li key={i}>
                          {t.text}
                          {t.date && <span className="tag">{mdw(t.date)}</span>}
                        </li>
                      ))}
                    </ul>
                  )}
                  <p className="sm mut">
                    {isAi(l.summary) ? 'AI 가 기록을 읽고 정리했어요. 틀린 곳이 없는지 읽어 주세요. ' : 'AI 를 부르지 못해 글에서 규칙으로 뽑았어요. 다시 요약하면 AI 로 정리해요. '}
                    {l.confirmed ? '' : "확인을 누르면 정할 것 · 약속이 '안 정해진 것'으로 가요."}
                  </p>
                </div>
              )}
              {canWrite && (
                <div className="row acts">
                  <button className="btn sm" disabled={busy === l.id} onClick={() => summarize(l)}>
                    {busy === l.id ? '요약하는 중' : l.summary ? '다시 요약' : 'AI 요약'}
                  </button>
                  {l.summary && !l.confirmed && (
                    <button className="btn sm on" onClick={() => act(() => api(`projx/${p.id}/consult/logs/${l.id}`, { method: 'PATCH', body: { confirmed: true } }), "확인했어요. '안 정해진 것'에 올렸어요.")}>
                      <Icon name="check" size={16} />
                      확인
                    </button>
                  )}
                  <button
                    className="btn sm"
                    aria-pressed={l.open}
                    onClick={() => setShow(l)}
                  >
                    <Icon name="eye" size={16} />
                    {l.open ? '공개 글 고치기' : '고객 공개'}
                  </button>
                  <span className="grow" />
                  <button className="btn sm ghost" onClick={() => setEdit(l)} aria-label="기록 고치기">
                    <Icon name="pen" size={16} />
                    고치기
                  </button>
                  <button className="btn sm ghost" onClick={() => setDel(l)} aria-label="기록 지우기">
                    <Icon name="trash" size={16} />
                  </button>
                </div>
              )}
            </article>
          ))
        )}
      </div>

      <aside className="col lk-cs-side">
        <section className="lk-cs-pan">
          <div className="row">
            <h3 className="lk-sec grow">다가오는 약속</h3>
            <Link href="/office" className="btn sm">
              사무실 달력
            </Link>
          </div>
          {d.upcoming.length === 0 ? (
            <p className="sm mut">앞으로 잡힌 약속이 없어요.</p>
          ) : (
            d.upcoming.map((u) => (
              <div key={u.id} className="lk-cs-it">
                <span className="when">
                  {mdw(u.date)}
                  {u.time ? ` ${u.time}` : ''}
                </span>
                <span className="grow">{u.title}</span>
              </div>
            ))
          )}
        </section>

        <section className="lk-cs-pan">
          <h3 className="lk-sec">
            안 정해진 것 <span className="n">{open.length}개</span>
          </h3>
          {d.pending.length === 0 && <p className="sm mut">아직 없어요. 기록을 요약하고 확인하면 정할 것 · 약속이 여기 올라와요.</p>}
          {[...open, ...closed].map((x) => (
            <div key={x.id} className={`lk-cs-pd ${x.done ? 'done' : ''}`}>
              <label>
                <input type="checkbox" checked={x.done} disabled={!canWrite} onChange={() => pend(`/${x.id}`, 'PATCH', { done: !x.done })} aria-label={`${x.text} 끝냄`} />
                <span>{x.text}</span>
              </label>
              <div className="row">
                {canWrite && !x.done ? (
                  <span className="tb lk-df">
                    <DateField value={x.date ?? ''} onChange={(v) => pend(`/${x.id}`, 'PATCH', { date: v || null })} clearable placeholder="날짜 정하기" ariaLabel="약속 날짜" />
                  </span>
                ) : (
                  x.date && <span className="sm mut">{mdw(x.date)}</span>
                )}
                <span className="grow" />
                {x.eventId ? (
                  <span className="tag grn">달력에 있음</span>
                ) : (
                  canWrite &&
                  !x.done &&
                  x.date && (
                    <button className="btn xs" onClick={() => pend(`/${x.id}/calendar`, 'POST', undefined, '사무실 달력에 올렸어요.')}>
                      <Icon name="cal" size={14} />
                      달력에 올리기
                    </button>
                  )
                )}
                {canWrite && (
                  <button className="btn xs ghost" onClick={() => pend(`/${x.id}`, 'DELETE')} aria-label={`${x.text} 지우기`}>
                    <Icon name="x" size={14} />
                  </button>
                )}
              </div>
            </div>
          ))}
          {canWrite && (
            <form
              className="lk-cs-add"
              onSubmit={(e) => {
                e.preventDefault();
                void addLine();
              }}
            >
              <input data-guard-skip value={line} onChange={(e) => setLine(e.target.value)} placeholder="정할 것 · 약속 한 줄" aria-label="안 정해진 것 한 줄" maxLength={300} />
              <button className="btn" disabled={!line.trim()} aria-label="한 줄 더하기">
                <Icon name="plus" size={16} />
              </button>
            </form>
          )}
        </section>
      </aside>

      {edit && (
        <EditLog
          log={edit}
          onClose={() => setEdit(null)}
          staff={staff}
          onSave={async (body) => {
            await act(() => api(`projx/${p.id}/consult/logs/${edit.id}`, { method: 'PATCH', body }), '고쳤어요.');
            setEdit(null);
          }}
        />
      )}
      {show && (
        <OpenLog
          log={show}
          onClose={() => setShow(null)}
          onSave={async (body, msg) => {
            await act(() => api(`projx/${p.id}/consult/logs/${show.id}`, { method: 'PATCH', body }), msg);
            setShow(null);
          }}
        />
      )}
      {del && (
        <Confirm
          title="기록을 지울까요?"
          body="지우면 되돌릴 수 없어요. 붙인 사진과 요약도 같이 지워져요."
          yes="지우기"
          danger
          onClose={() => setDel(null)}
          onYes={async () => {
            await api(`projx/${p.id}/consult/logs/${del.id}`, { method: 'DELETE' });
            toast('지웠어요.');
            reload();
          }}
        />
      )}
      {light && <Lightbox items={light.log.photos.map((x) => ({ url: x.url, caption: `${light.log.kind} · ${light.log.who}` }))} index={light.i} onIndex={(i) => setLight({ ...light, i })} onClose={() => setLight(null)} />}
    </div>
  );
}

function EditLog({ log, staff, onSave, onClose }: { log: Log; staff: Staff[]; onSave: (body: object) => Promise<void>; onClose: () => void }) {
  const day0 = new Date(Date.parse(log.createdAt) + 9 * 3600_000).toISOString().slice(0, 10);
  const [text, setText] = useState(log.content);
  const [date, setDate] = useState(day0);
  const [kind, setKind] = useState<ConsultKind>(log.kind);
  const [who, setWho] = useState(log.who);
  const [tags, setTags] = useState(log.tags.map((t) => t.id));
  const [kept, setKept] = useState(log.photos);
  const [added, setAdded] = useState<Picked[]>([]);
  const [pick, setPick] = useState(false);
  return (
    <Modal
      title="기록 고치기"
      onClose={onClose}
      foot={
        <button
          className="btn acc"
          disabled={!text.trim()}
          onClick={() => onSave({ content: text.trim(), ...(date !== day0 ? { date } : {}), kind, who: who.trim(), tags, fileIds: [...kept.map((x) => x.fileId), ...added.map((x) => x.fileId)] })}
        >
          저장
        </button>
      }
    >
      <div className="lk-cs-write">
        <textarea rows={6} value={text} onChange={(e) => setText(e.target.value)} aria-label="상담 내용" />
        <div className="seg" role="group" aria-label="종류">
          {CONSULT_KIND_KEYS.map((k) => (
            <button type="button" key={k} className={kind === k ? 'on' : ''} aria-pressed={kind === k} onClick={() => setKind(k)}>
              {k}
            </button>
          ))}
        </div>
        <div className="lk-cs-meta">
          <DateField value={date} onChange={(v) => setDate(v || day0)} max={today()} ariaLabel="상담한 날" />
          <input value={who} onChange={(e) => setWho(e.target.value)} placeholder="상대 이름" aria-label="상대" maxLength={40} />
          <button type="button" className="btn" onClick={() => setPick(true)}>
            <Icon name="users" size={16} />
            {tags.length ? `담당 ${tags.length}명` : '담당 고르기'}
          </button>
        </div>
        {kept.length > 0 && (
          <div className="lk-photoadd">
            {kept.map((x) => (
              <span key={x.fileId} className="ph">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {x.url ? <img src={x.url} alt="" /> : null}
                <button type="button" aria-label="사진 떼기" onClick={() => setKept(kept.filter((y) => y.fileId !== x.fileId))}>
                  <Icon name="x" size={14} />
                </button>
              </span>
            ))}
          </div>
        )}
        <PhotoAdd value={added} onChange={setAdded} max={20} label="사진" />
      </div>
      {pick && <StaffPicker staff={staff} value={tags} title="담당 고르기" onClose={() => setPick(false)} onDone={(ids) => (setTags(ids), setPick(false))} />}
    </Modal>
  );
}

/** 고객에게 보일 글과 사진 고르기. 원문은 절대 나가지 않으므로 보일 글을 따로 적는다 */
function OpenLog({ log, onSave, onClose }: { log: Log; onSave: (body: object, msg: string) => Promise<void>; onClose: () => void }) {
  const [text, setText] = useState(log.openText ?? log.summary?.text ?? '');
  const [ids, setIds] = useState<string[]>(log.openFileIds ?? []);
  return (
    <Modal
      title="고객에게 보일 내용"
      onClose={onClose}
      foot={
        <>
          {log.open && (
            <button className="btn" onClick={() => onSave({ open: false }, '고객에게 안 보이게 했어요.')}>
              공개 끄기
            </button>
          )}
          <button className="btn acc" disabled={!text.trim()} onClick={() => onSave({ open: true, openText: text.trim(), openFileIds: ids }, '고객 페이지에 올렸어요.')}>
            {log.open ? '고쳐서 저장' : '고객 페이지에 올리기'}
          </button>
        </>
      }
    >
      <p className="sm mut">여기 적은 글과 고른 사진만 고객 페이지 &lsquo;상담 요약&rsquo;에 보여요. 상담 원문은 나가지 않아요.</p>
      {!log.openText && log.summary && <p className="note">요약을 옮겨 두었어요. 예산 · 업체 이야기처럼 보이면 안 되는 말이 없는지 읽고 올려 주세요.</p>}
      <textarea rows={6} value={text} maxLength={2000} onChange={(e) => setText(e.target.value)} placeholder="예) 거실 바닥은 원목 마루로 정했어요. 주방 상판은 다음 주에 샘플을 보고 정해요." aria-label="고객에게 보일 글" />
      {log.photos.length > 0 && (
        <>
          <p className="sm mut">보일 사진 {ids.length}장</p>
          <div className="lk-cs-photos">
            {log.photos.map((x) => {
              const on = ids.includes(x.fileId);
              return (
                <Thumb key={x.fileId} url={x.url} onClick={() => setIds(on ? ids.filter((y) => y !== x.fileId) : [...ids, x.fileId])}>
                  <span className={`lk-st-pick ${on ? 'on' : ''}`}>{on && <Icon name="check" size={14} />}</span>
                </Thumb>
              );
            })}
          </div>
        </>
      )}
    </Modal>
  );
}

/* ───────── 견적상담 ───────── */

function QuoteConsult({ p, canWrite, quote, onSaved }: { p: PxDetail; canWrite: boolean; quote: Quote; onSaved: (q: Quote) => void }) {
  const [q, setQ] = useState('');
  const [view, setView] = useState<'trade' | 'date'>('trade');
  const [custom, setCustom] = useState('');
  const save = async (next: Quote) => {
    onSaved(next);
    try {
      onSaved(await api<Quote>(`projx/${p.id}/consult/quote`, { method: 'PUT', body: next }));
    } catch (e) {
      toast((e as Error).message);
      onSaved(quote);
    }
  };
  const company = useCompanyTrades();
  const all = useMemo(() => [...new Set<string>([...company, ...quote.checked, ...quote.memos.map((m) => m.trade).filter((t): t is string => !!t)])], [company, quote]);
  const shown = all.filter((t) => hit(t, q));
  const toggle = (t: string) => save({ ...quote, checked: quote.checked.includes(t) ? quote.checked.filter((x) => x !== t) : [...quote.checked, t] });
  const addMemo = (trade: string | null, text: string) => save({ ...quote, memos: [{ id: rid(), trade, text, at: new Date().toISOString(), by: '' }, ...quote.memos] });
  const board = useBoardMeta();
  const [manage, setManage] = useState(false);
  const editMemo = (id: string, text: string) => save({ ...quote, memos: quote.memos.map((m) => (m.id === id ? { ...m, text } : m)) });
  const delMemo = (id: string) => save({ ...quote, memos: quote.memos.filter((m) => m.id !== id) });
  // 체크했거나 메모가 있는 공정만 오른쪽에 연다 (공정 순서대로)
  const active = all.filter((t) => quote.checked.includes(t) || quote.memos.some((m) => m.trade === t));

  return (
    <div className="lk-cs-q">
      <section className="lk-cs-pan lk-cs-trades">
        <h3 className="lk-sec">
          공정 고르기 <span className="n">{quote.checked.length}개</span>
        </h3>
        <label className="lk-find">
          <Icon name="search" size={16} />
          <input data-guard-skip value={q} onChange={(e) => setQ(e.target.value)} placeholder="공정 찾기 (예: 타일)" aria-label="공정 찾기" />
        </label>
        <div className="list">
          {shown.map((t) => (
            <label key={t} className={quote.checked.includes(t) ? 'on' : ''}>
              <input type="checkbox" checked={quote.checked.includes(t)} disabled={!canWrite} onChange={() => toggle(t)} />
              <span className="grow">{t}</span>
              {quote.memos.some((m) => m.trade === t) && <span className="n">{quote.memos.filter((m) => m.trade === t).length}</span>}
            </label>
          ))}
          {shown.length === 0 && <p className="sm mut">찾는 공정이 없어요.</p>}
        </div>
        {canWrite && (
          <form
            className="lk-cs-add"
            onSubmit={(e) => {
              e.preventDefault();
              const t = custom.trim();
              if (!t) return;
              if (!quote.checked.includes(t)) void save({ ...quote, checked: [...quote.checked, t] });
              setCustom('');
            }}
          >
            <input data-guard-skip value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="공정 직접 더하기" aria-label="공정 직접 더하기" maxLength={20} />
            <button className="btn" disabled={!custom.trim()}>
              더하기
            </button>
          </form>
        )}
        {canWrite && board && (
          <button className="btn sm ghost" onClick={() => setManage(true)}>
            <Icon name="settings" size={16} />
            회사 공정 관리
          </button>
        )}
        {manage && board && <TradeManager meta={board} onClose={() => (setManage(false), refreshCompanyTrades())} />}
      </section>

      <div className="col lk-cs-main">
        <div className="row">
          <p className="sm mut grow">상담한 내용을 공정마다 적어 두세요. 체크했거나 메모를 쓴 공정이 견적의 뼈대가 돼요.</p>
          <div className="seg" role="group" aria-label="보는 방법">
            <button className={view === 'trade' ? 'on' : ''} onClick={() => setView('trade')}>
              공정별
            </button>
            <button className={view === 'date' ? 'on' : ''} onClick={() => setView('date')}>
              날짜별
            </button>
          </div>
        </div>
        {view === 'trade' ? (
          <>
            <MemoArea title="기본 메모" hint="공정과 상관없는 것: 가족 · 예산 · 일정 · 조심할 점" memos={quote.memos.filter((m) => !m.trade)} canWrite={canWrite} onAdd={(t) => addMemo(null, t)} onDel={delMemo} onEdit={editMemo} />
            {active.map((t) => (
              <MemoArea key={t} title={t} memos={quote.memos.filter((m) => m.trade === t)} canWrite={canWrite} onAdd={(x) => addMemo(t, x)} onDel={delMemo} onEdit={editMemo} />
            ))}
            {active.length === 0 && <p className="sm mut">왼쪽에서 공정을 체크하면 그 공정의 메모 칸이 여기 열려요.</p>}
          </>
        ) : quote.memos.length === 0 ? (
          <Empty>아직 메모가 없어요.</Empty>
        ) : (
          <section className="lk-cs-pan">
            {[...quote.memos]
              .sort((a, b) => b.at.localeCompare(a.at))
              .map((m) => (
                <MemoLine key={m.id} m={m} showTrade canWrite={canWrite} onDel={delMemo} onEdit={editMemo} />
              ))}
          </section>
        )}
      </div>
    </div>
  );
}

function MemoLine({ m, showTrade, canWrite, onDel, onEdit }: { m: QuoteMemo; showTrade?: boolean; canWrite: boolean; onDel: (id: string) => void; onEdit: (id: string, text: string) => void }) {
  const [text, setText] = useState<string | null>(null);
  if (text !== null)
    return (
      <form
        className="lk-cs-memo"
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim() && text.trim() !== m.text) onEdit(m.id, text.trim());
          setText(null);
        }}
      >
        <textarea data-guard-skip autoFocus rows={2} value={text} maxLength={2000} onChange={(e) => setText(e.target.value)} aria-label="메모 고치기" />
        <button className="btn sm" disabled={!text.trim()}>
          저장
        </button>
      </form>
    );
  return (
    <div className="lk-cs-memo">
      <div className="grow">
        {showTrade && <span className="tag">{m.trade ?? '기본'}</span>}
        <p>{m.text}</p>
        <span className="sm mut">
          {m.by ? `${m.by} · ` : ''}
          {ago(m.at)}
        </span>
      </div>
      {canWrite && (
        <button className="btn xs ghost" onClick={() => setText(m.text)} aria-label="메모 고치기">
          <Icon name="pen" size={14} />
        </button>
      )}
      {canWrite && (
        <button className="btn xs ghost" onClick={() => onDel(m.id)} aria-label="메모 지우기">
          <Icon name="x" size={14} />
        </button>
      )}
    </div>
  );
}

function MemoArea({ title, hint, memos, canWrite, onAdd, onDel, onEdit }: { title: string; hint?: string; memos: QuoteMemo[]; canWrite: boolean; onAdd: (text: string) => void; onDel: (id: string) => void; onEdit: (id: string, text: string) => void }) {
  const [text, setText] = useState('');
  return (
    <section className="lk-cs-pan">
      <h3 className="lk-sec">
        {title} <span className="n">{memos.length ? `${memos.length}개` : ''}</span>
      </h3>
      {hint && <p className="sm mut">{hint}</p>}
      {canWrite && (
        <form
          className="lk-cs-add"
          onSubmit={(e) => {
            e.preventDefault();
            if (!text.trim()) return;
            onAdd(text.trim());
            setText('');
          }}
        >
          <input data-guard-skip value={text} onChange={(e) => setText(e.target.value)} placeholder={memos.length ? '메모 더하기' : '이 칸의 첫 메모를 적어 보세요'} aria-label={`${title} 메모`} maxLength={2000} />
          <button className="btn" disabled={!text.trim()}>
            더하기
          </button>
        </form>
      )}
      {memos.map((m) => (
        <MemoLine key={m.id} m={m} canWrite={canWrite} onDel={onDel} onEdit={onEdit} />
      ))}
    </section>
  );
}

/* ───────── 다른 화면이 부르는 창 ───────── */

/** 현장 고르기 (이름 · 초성 · 고객 이름으로 찾기). A/S 접수 창도 같이 쓴다 */
export function ProjectPick({ onPick, foot, first }: { onPick: (p: Px) => void; foot?: React.ReactNode; /** 이 상태의 현장을 맨 위에 */ first?: Px['state'] }) {
  const [rows, setRows] = useState<Px[] | null>(null);
  const [labels, setLabels] = useState<Labels | null>(null);
  const [q, setQ] = useState('');
  useEffect(() => {
    // 진행중 → 예정 → 견적중 순서, A/S 는 완료 현장 먼저
    const at = (r: Px) => (r.state === first ? -1 : PROJX_STATE_ORDER.indexOf(r.state));
    api<{ rows: Px[]; labels: Labels }>('projx')
      .then((r) => {
        setRows([...r.rows].sort((a, b) => at(a) - at(b)));
        setLabels(r.labels);
      })
      .catch((e: Error) => toast(e.message));
  }, [first]);
  const shown = (rows ?? []).filter((r) => hit(r.name, q) || hit(r.alias, q) || hit(r.customerName, q) || hit(r.address, q));
  return (
    <>
      <label className="lk-find lk-cs-pfind">
        <Icon name="search" size={16} />
        <input data-guard-skip value={q} onChange={(e) => setQ(e.target.value)} placeholder="현장 · 고객 이름으로 찾기" aria-label="현장 찾기" autoFocus />
      </label>
      <div className="lk-cs-plist" data-guard-skip>
        {!rows ? (
          <p className="sm mut">불러오는 중…</p>
        ) : shown.length === 0 ? (
          <p className="sm mut">찾는 현장이 없어요.</p>
        ) : (
          shown.map((r) => (
            <button key={r.id} type="button" onClick={() => onPick(r)}>
              <Dot p={r} />
              <b>{r.name}</b>
              <span className="sm mut grow">{[r.customerName && `${r.customerName} 님`, r.address].filter(Boolean).join(' · ')}</span>
              {labels && <span className={`tag ${STATE_TONE[r.state]}`}>{labels[r.state]}</span>}
              <Icon name="chevR" size={16} />
            </button>
          ))
        )}
      </div>
      {foot}
    </>
  );
}

/** 새 현장을 그 자리에서 만든다 (견적중으로). 만들면 바로 고른 것으로 친다 */
function NewSite({ onMade, onBack }: { onMade: (p: Px) => void; onBack: () => void }) {
  const [v, setV] = useState({ name: '', customerName: '', customerPhone: '', notifyOn: false });
  const [busy, setBusy] = useState(false);
  const make = async () => {
    if (!v.name.trim()) return;
    setBusy(true);
    try {
      const p = await api<Px>('projx/quick', { body: { name: v.name.trim(), customerName: v.customerName.trim(), customerPhone: v.customerPhone.trim(), notifyOn: v.notifyOn } });
      toast('현장을 만들었어요. 이어서 상담을 적어 주세요.');
      onMade(p);
    } catch (e) {
      toast((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <form
      className="fg fg2"
      onSubmit={(e) => {
        e.preventDefault();
        void make();
      }}
    >
      <div style={{ gridColumn: '1 / -1' }}>
        <label htmlFor="lk-ns-n">현장 이름</label>
        <input id="lk-ns-n" autoFocus value={v.name} maxLength={80} onChange={(e) => setV({ ...v, name: e.target.value })} placeholder="예: 한빛마을 32평" />
      </div>
      <div>
        <label htmlFor="lk-ns-c">고객 이름</label>
        <input id="lk-ns-c" value={v.customerName} maxLength={40} onChange={(e) => setV({ ...v, customerName: e.target.value })} />
      </div>
      <div>
        <label htmlFor="lk-ns-p">연락처</label>
        <input id="lk-ns-p" value={v.customerPhone} maxLength={20} inputMode="tel" placeholder="010-0000-0000" onChange={(e) => setV({ ...v, customerPhone: e.target.value })} />
      </div>
      <label className="lk-ck" style={{ gridColumn: '1 / -1' }}>
        <input type="checkbox" checked={v.notifyOn} onChange={(e) => setV({ ...v, notifyOn: e.target.checked })} />
        고객 알림톡 사용
      </label>
      <div className="lk-bar" style={{ gridColumn: '1 / -1' }}>
        <button type="button" className="btn" onClick={onBack} data-guard-skip>
          현장 고르기로
        </button>
        <span className="grow" />
        <button className="btn acc" disabled={busy || !v.name.trim()}>
          만들고 선택
        </button>
      </div>
    </form>
  );
}

const LAST_SITE = 'lk-last-consult';
type Site = { id: string; name: string; customerName: string | null };

export function ConsultLogDialog({ projectId, onClose, onSaved }: { projectId?: string; onClose: () => void; onSaved?: () => void }) {
  const [p, setSite] = useState<Site | null>(null);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [making, setMaking] = useState(false);
  const [ready, setReady] = useState(false);
  const [step, setStep] = useState<{ log: string; busy?: boolean; summary?: Summary } | null>(null);
  const setP = (r: Site | null) => {
    setSite(r);
    setMaking(false);
    if (r) localStorage.setItem(LAST_SITE, r.id);
  };
  useEffect(() => {
    let live = true;
    api<{ staff: Staff[] }>('projx/config')
      .then((c) => live && setStaff(c.staff))
      .catch(() => undefined);
    // 현장을 안 주면 마지막에 쓴 현장을 골라 둔다
    const id = projectId ?? localStorage.getItem(LAST_SITE);
    if (id)
      api<Px>(`projx/${id}`)
        .then((r) => live && setSite((cur) => cur ?? r))
        .catch((e: Error) => (projectId ? toast(e.message) : localStorage.removeItem(LAST_SITE)));
    return () => {
      live = false;
    };
  }, [projectId]);
  const summarize = async () => {
    if (!p || !step) return;
    setStep({ ...step, busy: true });
    try {
      const r = await api<{ summary: Summary }>(`projx/${p.id}/consult/logs/${step.log}/summary`, { method: 'POST' });
      setStep({ log: step.log, summary: r.summary });
    } catch (e) {
      toast((e as Error).message);
      setStep({ log: step.log });
    }
  };
  const confirm = async () => {
    if (!p || !step) return;
    try {
      await api(`projx/${p.id}/consult/logs/${step.log}`, { method: 'PATCH', body: { confirmed: true } });
      toast("확인했어요. '안 정해진 것'에 올렸어요.");
      onSaved?.();
      onClose();
    } catch (e) {
      toast((e as Error).message);
    }
  };
  if (p && step) {
    const m = step.summary;
    return (
      <Modal
        title={`상담 기록 · ${p.name}`}
        onClose={onClose}
        foot={
          m ? (
            <button className="btn acc" onClick={() => void confirm()}>
              확인
            </button>
          ) : (
            <button className="btn acc" disabled={step.busy} onClick={() => void summarize()}>
              {step.busy ? '요약하는 중' : 'AI 요약'}
            </button>
          )
        }
      >
        {!m ? (
          <p className="sm mut">기록했어요. 요약하면 공정별 이야기와 정할 것을 뽑아 드려요. 지금 닫고 나중에 상담 탭에서 해도 돼요.</p>
        ) : (
          <div className="lk-cs-sum">
            <div className="row">
              <b>요약</b>
              {!isAi(m) && <span className="lk-sample">규칙 요약</span>}
            </div>
            <p>{m.text}</p>
            {m.trades.length > 0 && (
              <dl className="kv">
                {m.trades.map((t) => (
                  <div key={t.trade} style={{ display: 'contents' }}>
                    <dt>{t.trade}</dt>
                    <dd>{t.note}</dd>
                  </div>
                ))}
              </dl>
            )}
            {m.todos.length > 0 && (
              <ul>
                {m.todos.map((t, i) => (
                  <li key={i}>
                    {t.text}
                    {t.date && <span className="tag">{mdw(t.date)}</span>}
                  </li>
                ))}
              </ul>
            )}
            <p className="sm mut">확인을 누르면 정할 것 · 약속이 &lsquo;안 정해진 것&rsquo;으로 가요.</p>
          </div>
        )}
      </Modal>
    );
  }
  return (
    <Modal
      title={p ? `상담 기록 · ${p.name}` : making ? '새 현장' : '상담 기록'}
      onClose={onClose}
      head={
        p &&
        !projectId && (
          <button className="btn sm ghost" onClick={() => setP(null)} data-guard-skip>
            현장 바꾸기
          </button>
        )
      }
      foot={
        p && (
          <button className="btn acc" form="lk-cs-dialog" disabled={!ready}>
            기록하기
          </button>
        )
      }
    >
      {p ? (
        <Compose
          formId="lk-cs-dialog"
          inDialog
          projectId={p.id}
          who0={p.customerName ?? ''}
          staff={staff}
          onReady={setReady}
          onSaved={(log) => {
            onSaved?.();
            setStep({ log });
          }}
        />
      ) : projectId ? (
        <p className="sm mut">불러오는 중…</p>
      ) : making ? (
        <NewSite onMade={setP} onBack={() => setMaking(false)} />
      ) : (
        <>
          <p className="sm mut">어느 현장의 상담인지 먼저 골라 주세요.</p>
          <ProjectPick
            onPick={setP}
            foot={
              <button type="button" className="btn lk-asx-quick" onClick={() => setMaking(true)} data-guard-skip>
                <Icon name="plus" size={16} />새 현장
              </button>
            }
          />
        </>
      )}
    </Modal>
  );
}
