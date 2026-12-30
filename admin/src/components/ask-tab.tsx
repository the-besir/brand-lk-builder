'use client';

import { useCallback, useEffect, useState } from 'react';
import { ASK_STATUS, ASK_STATUS_KEYS, type AskStatus } from '@the-besir/shared';
import { Empty, Icon, toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { useManagers } from './interior';
import { Lightbox, PhotoAdd, Thumb, type Picked } from './projx-kit';
import { Switch } from './share-studio';
import { DateInput } from './date-field';

/**
 * 요청 체크: 손님과 주고받은 카톡 · 문자 캡처를 올리면 AI 가 대화를 읽어 손님 질문 · 요청을 뽑는다.
 * 고르고 고쳐서 체크리스트에 넣고, 요청마다 상태 · 처리 내용 · 담당을 관리한다.
 * '고객 공개'인 요청은 고객 페이지 '요청 처리 현황'에 상태와 처리 내용이 보인다(원문 · 내부 메모 · 담당은 안 보인다).
 * 프로젝트 화면 '상담 > 요청 체크'와 손님 상담 창 '요청 체크'가 같은 화면 · 같은 기록이다.
 */

interface Ask {
  id: string;
  who: string;
  question: string;
  quote: string | null;
  askedOn: string | null;
  status: AskStatus;
  reply: string | null;
  memo: string | null;
  managerId: string | null;
  managerName: string | null;
  open: boolean;
  photos: { fileId: string; url: string | null }[];
  byName: string | null;
  doneAt: string | null;
  createdAt: string;
  updatedAt: string;
}
interface Draft {
  who: string;
  question: string;
  quote: string | null;
  askedOn: string | null;
  status: AskStatus;
  reply: string | null;
  shot: number;
  dup: boolean;
  pick: boolean;
}
interface ReadResult {
  lines: { who: string; company: boolean; text: string; date: string | null; shot: number }[];
  items: Omit<Draft, 'pick'>[];
  failed: number[];
}

const TONE: Record<AskStatus, string> = { NEW: 'blu', CHECKING: 'yel', DOING: 'acc', DONE: 'grn', HOLD: '' };
const md = (v: string | null) => (v ? `${Number(v.slice(5, 7))}.${Number(v.slice(8, 10))}` : '');
const kstDay = (v: string) => new Date(Date.parse(v) + 9 * 3600_000).toISOString().slice(0, 10);
type Filter = 'open' | 'done' | 'all';

export function AskTab({ projectId, canWrite }: { projectId: string; canWrite: boolean }) {
  const [rows, setRows] = useState<Ask[] | null>(null);
  const [filter, setFilter] = useState<Filter>('open');
  const reload = useCallback(() => {
    api<Ask[]>(`projx/${projectId}/asks`)
      .then(setRows)
      .catch((e: Error) => toast(e.message));
  }, [projectId]);
  useEffect(reload, [reload]);

  if (!rows) return <Empty>불러오는 중</Empty>;
  const count = (s: AskStatus) => rows.filter((r) => r.status === s).length;
  const shown = rows.filter((r) => (filter === 'all' ? true : filter === 'done' ? r.status === 'DONE' : r.status !== 'DONE'));
  return (
    <div className="col" style={{ gap: 16 }}>
      {canWrite && <Capture projectId={projectId} onSaved={setRows} />}
      <div className="row wrap" style={{ gap: 8 }}>
        <h3 className="lk-sec" style={{ margin: 0 }}>
          요청 체크리스트 <span className="n">{rows.length}건</span>
        </h3>
        <span className="sm mut">{ASK_STATUS_KEYS.map((s) => `${ASK_STATUS[s]} ${count(s)}`).join(' · ')}</span>
        <span className="grow" />
        <div className="seg">
          {(
            [
              ['open', '처리할 것'],
              ['done', '완료'],
              ['all', '전체'],
            ] as const
          ).map(([k, l]) => (
            <button key={k} className={filter === k ? 'on' : ''} aria-pressed={filter === k} onClick={() => setFilter(k)}>
              {l}
            </button>
          ))}
        </div>
      </div>
      {canWrite && <QuickAdd projectId={projectId} onSaved={setRows} />}
      {shown.length === 0 ? (
        <Empty>{rows.length ? '여기에 보일 요청이 없어요.' : '아직 요청이 없어요. 손님과 나눈 카톡 · 문자 캡처를 올려 보세요.'}</Empty>
      ) : (
        shown.map((r) => <AskRow key={`${r.id}${r.updatedAt}`} projectId={projectId} r={r} canWrite={canWrite} onSaved={setRows} />)
      )}
    </div>
  );
}

/* ── 캡처 올리기 → AI 로 읽기 → 고르고 고쳐서 넣기 ── */

function Capture({ projectId, onSaved }: { projectId: string; onSaved: (r: Ask[]) => void }) {
  const [shots, setShots] = useState<Picked[]>([]);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<ReadResult | null>(null);
  const [drafts, setDrafts] = useState<Draft[]>([]);

  const read = async () => {
    if (!shots.length) return toast('캡처 사진을 먼저 올려 주세요.');
    setBusy(true);
    try {
      const r = await api<ReadResult>(`projx/${projectId}/asks/read`, { body: { fileIds: shots.map((s) => s.fileId) } });
      setRes(r);
      setDrafts(r.items.map((x) => ({ ...x, pick: !x.dup })));
      if (r.failed.length) toast(`${r.failed.join(', ')}번째 캡처는 읽지 못했어요 (jpg · png · webp, 5MB 까지).`);
      else if (!r.items.length) toast('대화에서 손님 질문 · 요청을 찾지 못했어요.');
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const save = async () => {
    const items = drafts.filter((x) => x.pick && x.question.trim());
    if (!items.length) return toast('넣을 요청을 골라 주세요.');
    setBusy(true);
    try {
      onSaved(
        await api<Ask[]>(`projx/${projectId}/asks`, {
          body: {
            fileIds: shots.map((s) => s.fileId),
            items: items.map(({ who, question, quote, askedOn, status, reply }) => ({ who, question, quote, askedOn, status, reply })),
          },
        }),
      );
      toast(`요청 ${items.length}건을 체크리스트에 넣었어요.`);
      setShots([]);
      setRes(null);
      setDrafts([]);
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const set = (i: number, v: Partial<Draft>) => setDrafts((ds) => ds.map((d, j) => (j === i ? { ...d, ...v } : d)));

  return (
    <section className="lk-cs-pan">
      <h3 className="lk-sec">카톡 · 문자 캡처로 요청 뽑기</h3>
      <p className="sm mut" style={{ margin: 0 }}>
        손님과 나눈 대화 캡처를 올리면 AI 가 대화를 읽고 손님이 물어본 것 · 요청한 것을 뽑아요. 이미 답한 것은 완료로 잡아요. 넣기 전에 고치거나 뺄 수 있어요.
      </p>
      <PhotoAdd value={shots} onChange={setShots} max={10} label="캡처 올리기" />
      {!res && (
        <div className="row">
          <button className="btn acc" disabled={busy || !shots.length} onClick={read}>
            {busy ? 'AI 가 읽는 중' : `AI 로 읽기${shots.length ? ` (${shots.length}장)` : ''}`}
          </button>
        </div>
      )}
      {res && (
        <>
          {res.lines.length > 0 && (
            <details>
              <summary className="sm">읽은 대화 {res.lines.length}줄 보기</summary>
              <div className="col" style={{ gap: 4, marginTop: 8, maxHeight: 260, overflowY: 'auto' }}>
                {res.lines.map((l, i) => (
                  <div key={i} className="sm" style={{ textAlign: l.company ? 'right' : 'left' }}>
                    <span className="mut">{l.company ? '회사' : l.who || '손님'} · </span>
                    {l.text}
                  </div>
                ))}
              </div>
            </details>
          )}
          {drafts.length === 0 ? (
            <Empty>뽑힌 요청이 없어요. 다른 캡처를 올려 보세요.</Empty>
          ) : (
            drafts.map((d, i) => (
              <div key={i} className="lk-cs-log" style={{ background: 'var(--white)', opacity: d.pick ? 1 : 0.55 }}>
                <div className="row head">
                  <label className="row" style={{ gap: 6 }}>
                    <input type="checkbox" checked={d.pick} onChange={(e) => set(i, { pick: e.target.checked })} />
                    <span className="sm">넣기</span>
                  </label>
                  {d.dup && <span className="tag yel">이미 있는 요청과 같아요</span>}
                  <span className="sm mut">캡처 {d.shot}</span>
                  <span className="grow" />
                  <select value={d.status} onChange={(e) => set(i, { status: e.target.value as AskStatus })} style={{ width: 'auto' }} aria-label="상태">
                    {ASK_STATUS_KEYS.map((s) => (
                      <option key={s} value={s}>
                        {ASK_STATUS[s]}
                      </option>
                    ))}
                  </select>
                </div>
                <input value={d.question} onChange={(e) => set(i, { question: e.target.value })} aria-label="요청 내용" placeholder="요청 내용 (고객 페이지에도 보여요)" />
                <div className="row" style={{ gap: 8 }}>
                  <input value={d.who} onChange={(e) => set(i, { who: e.target.value })} placeholder="물어본 사람" aria-label="물어본 사람" style={{ maxWidth: 160 }} />
                  <DateInput value={d.askedOn ?? ''} onChange={(e) => set(i, { askedOn: e.target.value || null })} aria-label="요청한 날" style={{ width: 180 }} />
                </div>
                <textarea value={d.reply ?? ''} onChange={(e) => set(i, { reply: e.target.value || null })} placeholder="처리 내용 · 답변 (고객 페이지에도 보여요)" rows={2} aria-label="처리 내용" />
                {d.quote && <p className="sm mut" style={{ margin: 0, whiteSpace: 'pre-wrap' }}>원문: {d.quote}</p>}
              </div>
            ))
          )}
          <div className="row" style={{ gap: 8 }}>
            <button className="btn acc" disabled={busy || !drafts.some((d) => d.pick)} onClick={save}>
              {`체크리스트에 넣기 (${drafts.filter((d) => d.pick).length}건)`}
            </button>
            <button
              className="btn ghost"
              disabled={busy}
              onClick={() => {
                setRes(null);
                setDrafts([]);
              }}
            >
              다시 읽기
            </button>
          </div>
        </>
      )}
    </section>
  );
}

/** 캡처 없이 한 줄로 바로 넣기 (전화로 들은 요청 등) */
function QuickAdd({ projectId, onSaved }: { projectId: string; onSaved: (r: Ask[]) => void }) {
  const [text, setText] = useState('');
  const add = async () => {
    if (!text.trim()) return;
    try {
      onSaved(await api<Ask[]>(`projx/${projectId}/asks`, { body: { items: [{ question: text.trim() }] } }));
      setText('');
    } catch (e) {
      toast((e as Error).message);
    }
  };
  return (
    <div className="row" style={{ gap: 8 }}>
      <input value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && add()} placeholder="요청 직접 추가 (예: 주방 콘센트 하나 더)" aria-label="요청 직접 추가" />
      <button className="btn" disabled={!text.trim()} onClick={add}>
        <Icon name="plus" size={16} />
        추가
      </button>
    </div>
  );
}

/* ── 요청 하나: 상태 · 처리 내용 · 담당 · 고객 공개 ── */

function AskRow({ projectId, r, canWrite, onSaved }: { projectId: string; r: Ask; canWrite: boolean; onSaved: (r: Ask[]) => void }) {
  const managers = useManagers();
  const [question, setQuestion] = useState(r.question);
  const [reply, setReply] = useState(r.reply ?? '');
  const [memo, setMemo] = useState(r.memo ?? '');
  const [light, setLight] = useState<number | null>(null);

  const patch = async (body: Record<string, unknown>, msg?: string) => {
    try {
      onSaved(await api<Ask[]>(`projx/${projectId}/asks/${r.id}`, { method: 'PATCH', body }));
      if (msg) toast(msg);
    } catch (e) {
      toast((e as Error).message);
    }
  };
  const remove = async () => {
    if (!confirm('이 요청을 지울까요? 고객 페이지에서도 사라져요.')) return;
    try {
      onSaved(await api<Ask[]>(`projx/${projectId}/asks/${r.id}`, { method: 'DELETE' }));
    } catch (e) {
      toast((e as Error).message);
    }
  };

  return (
    <article className="lk-cs-log">
      <div className="row head">
        {canWrite ? (
          <select value={r.status} onChange={(e) => patch({ status: e.target.value }, `'${ASK_STATUS[e.target.value as AskStatus]}'(으)로 바꿨어요.`)} style={{ width: 'auto' }} aria-label="상태">
            {ASK_STATUS_KEYS.map((s) => (
              <option key={s} value={s}>
                {ASK_STATUS[s]}
              </option>
            ))}
          </select>
        ) : (
          <span className={`tag ${TONE[r.status]}`}>{ASK_STATUS[r.status]}</span>
        )}
        <span className="sm mut">
          {[r.who && `${r.who} 님`, r.askedOn && `요청 ${md(r.askedOn)}`, r.status === 'DONE' && r.doneAt && `완료 ${md(kstDay(r.doneAt))}`, r.byName && `등록 ${r.byName}`].filter(Boolean).join(' · ')}
        </span>
        <span className="grow" />
        <span className="sm mut">고객 공개</span>
        <Switch on={r.open} disabled={!canWrite} label="고객 페이지에 보이기" onChange={(v) => patch({ open: v }, v ? '고객 페이지에 보여요.' : '고객 페이지에서 뺐어요.')} />
      </div>
      {canWrite ? (
        <input value={question} onChange={(e) => setQuestion(e.target.value)} onBlur={() => question.trim() && question !== r.question && patch({ question })} aria-label="요청 내용" style={{ fontWeight: 600 }} />
      ) : (
        <p className="body b">{r.question}</p>
      )}
      {canWrite ? (
        <textarea value={reply} onChange={(e) => setReply(e.target.value)} onBlur={() => reply !== (r.reply ?? '') && patch({ reply: reply || null })} rows={2} placeholder="처리 내용 · 답변 (고객 페이지에도 보여요)" aria-label="처리 내용" />
      ) : (
        r.reply && <p className="body">{r.reply}</p>
      )}
      {canWrite ? (
        <textarea value={memo} onChange={(e) => setMemo(e.target.value)} onBlur={() => memo !== (r.memo ?? '') && patch({ memo: memo || null })} rows={1} placeholder="내부 메모 (우리끼리만)" aria-label="내부 메모" />
      ) : (
        r.memo && <p className="sm mut">{r.memo}</p>
      )}
      {r.quote && (
        <details>
          <summary className="sm mut">대화 원문</summary>
          <p className="sm" style={{ margin: '6px 0 0', whiteSpace: 'pre-wrap' }}>
            {r.quote}
          </p>
        </details>
      )}
      {r.photos.length > 0 && (
        <div className="lk-cs-photos">
          {r.photos.map((p, i) => (
            <Thumb key={p.fileId} url={p.url} alt="대화 캡처" onClick={() => setLight(i)} />
          ))}
        </div>
      )}
      <div className="row acts" style={{ gap: 8 }}>
        <select value={r.managerId ?? ''} disabled={!canWrite} onChange={(e) => patch({ managerId: e.target.value || null }, '담당을 바꿨어요.')} style={{ width: 'auto' }} aria-label="담당">
          <option value="">담당 없음</option>
          {managers.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
        <span className="grow" />
        {canWrite && (
          <button className="btn sm ghost" onClick={remove} aria-label="요청 지우기">
            <Icon name="trash" size={16} />
            지우기
          </button>
        )}
      </div>
      {light != null && <Lightbox items={r.photos.map((p) => ({ url: p.url }))} index={light} onIndex={setLight} onClose={() => setLight(null)} />}
    </article>
  );
}
