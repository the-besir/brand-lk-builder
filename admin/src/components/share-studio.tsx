'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  SHARE_DATE_PRESETS,
  SHARE_PICKS,
  SHARE_SECTION_LABEL,
  SHARE_THEMES,
  SHARE_THEME_KEYS,
  type ShareComment,
  type ShareContact,
  type ShareDate,
  type SharePickKey,
  type ShareQuote,
  type ShareThemeKey,
  FINISH_PARTS,
  FINISH_PART_KEYS,
  type FinishPart,
} from '@the-besir/shared';
import { Icon, toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { DateField, TimeField } from './date-field';
import { PORTAL_URL, uploadProjectDoc, type ShareStatus } from './interior';
import { LoadState } from './load-state';
import { Confirm, Modal, ago, hit, usePxConfig, ymd } from './projx-kit';

type Key = keyof typeof SHARE_SECTION_LABEL;
const KEYS = Object.keys(SHARE_SECTION_LABEL) as Key[];

/** 구획마다 손님에게 무엇이 보이는지 한 줄 */
const HINT: Record<Key, string> = {
  sched: '공정 이름과 날짜. 업체 이름은 나가지 않아요',
  photos: '숨기지 않은 현장 사진을 날짜별로',
  finish: '공간별 마감재와 가전 · 가구. 손님이 고르고 등록해요',
  pay: '회차 · 금액 · 입금 여부와 입금 계좌',
  as: 'A/S 접수와 처리 상황',
  dates: '가전 반입 · 입주 청소처럼 손님이 챙길 날짜',
  news: '공개한 현장일지와 사진. 손님이 의견을 남길 수 있어요',
  design: '드라이브 시안 칸에서 공개한 그림',
  talk: '상담 탭에서 적은 공개할 글. 원문은 나가지 않아요',
  quote: '올릴 때 모습 그대로 고정한 견적서',
  contact: '전화 · 카카오톡 단추가 있는 연락처',
  ask: '요청 체크에서 공개한 손님 요청의 상태와 처리 내용. 대화 원문 · 내부 메모는 나가지 않아요',
};
/** 구획 → 하나씩 고르는 창 */
const PICK: Partial<Record<Key, SharePickKey>> = { sched: 'sched', photos: 'photos', finish: 'finish', news: 'news', design: 'design', talk: 'talk', pay: 'changes' };

export interface Extra {
  titles: Record<string, { title?: string; desc?: string }>;
  badge: boolean;
  theme: ShareThemeKey | null;
  newsBody: boolean;
  finishNote: boolean;
  finishParts: FinishPart[];
  asLock: boolean;
  surveyOff: boolean;
  optOut: string | null;
  sched: { view: 'list' | 'cal'; from: string | null; to: string | null };
  contacts: ShareContact[];
  dates: ShareDate[];
  quotes: ShareQuote[];
  base: { theme: ShareThemeKey };
  comments: ShareComment[];
  estimates: { id: string; no: string; version: number; title: string; date: string }[];
  changes: number;
}

const won = (n: number) => `${n.toLocaleString('ko-KR')}원`;

export function Switch({ on, disabled, label, onChange }: { on: boolean; disabled?: boolean; label: string; onChange: (v: boolean) => void }) {
  return (
    <button type="button" role="switch" className="lk-switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)}>
      <i />
    </button>
  );
}

/** 고객 페이지 꾸미기: 왼쪽에서 구획을 켜고 순서 · 제목 · 내용을 정하면 오른쪽 휴대폰에 그대로 보인다 */
export function ShareStudio({ projectId, s, canWrite, onStatus }: { projectId: string; s: ShareStatus; canWrite: boolean; onStatus: (s: ShareStatus) => void }) {
  const [x, setX] = useState<Extra | null>(null);
  const [open, setOpen] = useState<Key | null>(null);
  const [picks, setPicks] = useState<SharePickKey | null>(null);
  const [phone, setPhone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [rev, setRev] = useState(0);
  const [reset, setReset] = useState(false);
  const drag = useRef<Key | null>(null);

  const [failed, setFailed] = useState(false);
  const load = useCallback(() => {
    setFailed(false);
    api<Extra>(`projects/${projectId}/share/extra`)
      .then(setX)
      .catch((e: Error) => (setFailed(true), toast(e.message)));
  }, [projectId]);
  useEffect(load, [load]);

  const run = async (fn: () => Promise<void>, msg?: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
      setRev((v) => v + 1);
      if (msg) toast(msg);
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const save = (body: Record<string, unknown>, msg = '저장했어요.') => run(async () => setX(await api<Extra>(`projects/${projectId}/share/extra`, { method: 'PUT', body })), msg);
  const sections = (next: string[], msg: string, saveOrder = false) => run(async () => onStatus(await api<ShareStatus>(`projects/${projectId}/share`, { method: 'PUT', body: { sections: next, saveOrder } })), msg);

  if (!x) return <LoadState failed={failed} onRetry={load} />;
  const lock = !canWrite || busy;
  const on = s.sections.filter((k): k is Key => KEYS.includes(k as Key));
  const off = KEYS.filter((k) => !on.includes(k));
  const move = (k: Key, to: number) => {
    const next = on.filter((v) => v !== k);
    next.splice(to, 0, k);
    if (to < 0 || next.join() === on.join()) return;
    void sections(next, '순서를 바꿨어요.', true);
  };
  /** 다시 켠 구획은 맨 아래가 아니라 기본 차례(KEYS)에서 바로 앞 구획 뒤로 (앞에 켜진 것이 없으면 맨 위) */
  const turnOn = (k: Key) => {
    const ki = KEYS.indexOf(k);
    let at = -1;
    on.forEach((v, j) => {
      const vi = KEYS.indexOf(v);
      if (vi < ki && (at < 0 || vi > KEYS.indexOf(on[at]!))) at = j;
    });
    const next = [...on];
    next.splice(at + 1, 0, k);
    return next;
  };
  const theme = x.theme ?? x.base.theme;
  const src = s.peek ? `${s.portal ?? PORTAL_URL}/p/${s.peek}` : null;
  const phoneView = src && (
    <div className="lk-sh-phone">
      <iframe key={`${rev}-${s.peek}`} src={src} title="손님에게 보이는 화면" />
    </div>
  );

  const row = (k: Key, i: number) => {
    const live = i >= 0;
    const own = x.titles[k];
    const news = k === 'news' ? x.comments.filter((c) => c.from === 'customer' && !c.seen).length : 0;
    return (
      <div
        key={k}
        className={`lk-sh-row ${live ? '' : 'off'} ${open === k ? 'open' : ''}`}
        draggable={live && canWrite && open !== k}
        onDragStart={(e) => {
          drag.current = k;
          e.dataTransfer.effectAllowed = 'move';
        }}
        onDragOver={(e) => live && drag.current && e.preventDefault()}
        onDrop={() => {
          if (drag.current && live) move(drag.current, i);
          drag.current = null;
        }}
      >
        <div className="hd">
          {live && canWrite && (
            <span className="ord">
              <Icon name="grip" size={16} />
              <button type="button" disabled={lock || i === 0} onClick={() => move(k, i - 1)} aria-label={`${SHARE_SECTION_LABEL[k]} 위로`}>
                <Icon name="chevD" size={16} style={{ transform: 'rotate(180deg)' }} />
              </button>
              <button type="button" disabled={lock || i === on.length - 1} onClick={() => move(k, i + 1)} aria-label={`${SHARE_SECTION_LABEL[k]} 아래로`}>
                <Icon name="chevD" size={16} />
              </button>
            </span>
          )}
          <button type="button" className="nm" aria-expanded={open === k} onClick={() => setOpen(open === k ? null : k)}>
            <b>
              {own?.title ?? SHARE_SECTION_LABEL[k]}
              {news > 0 && <span className="tag red">새 의견 {news}</span>}
            </b>
            <span>{HINT[k]}</span>
          </button>
          <Switch on={live} disabled={lock} label={`${SHARE_SECTION_LABEL[k]} 보이기`} onChange={(v) => sections(v ? turnOn(k) : on.filter((y) => y !== k), v ? '이제 손님에게 보여요.' : '손님 화면에서 뺐어요.')} />
        </div>
        {open === k && (
          <div className="bd">
            <TitleEdit key={`${k}-${own?.title}-${own?.desc}`} label={SHARE_SECTION_LABEL[k]} value={own} disabled={lock} onSave={(v) => save({ titles: { ...x.titles, [k]: v } }, '제목과 설명을 바꿨어요.')} />
            {PICK[k] && (k !== 'pay' || x.changes > 0) && (
              <div className="lk-bar">
                <button type="button" className="btn" onClick={() => setPicks(PICK[k]!)}>
                  <Icon name="eye" size={16} />
                  보일 {SHARE_PICKS[PICK[k]!]} 고르기
                </button>
              </div>
            )}
            {k === 'sched' && <SchedOpt x={x} disabled={lock} save={save} />}
            {k === 'news' && (
              <>
                <Line title="일지 글도 보이기" sub="끄면 사진과 공정만 보여요">
                  <Switch on={x.newsBody} disabled={lock} label="일지 글 보이기" onChange={(v) => save({ newsBody: v })} />
                </Line>
                <CommentBox projectId={projectId} list={x.comments} logId={undefined} canWrite={canWrite} onChange={(comments) => setX({ ...x, comments })} />
              </>
            )}
            {k === 'finish' && (
              <Line title="보일 것" sub="마감재 · 가전 · 가구를 따로 켜고 꺼요">
                <span className="lk-chips">
                  {FINISH_PART_KEYS.map((f) => {
                    const has = x.finishParts.includes(f);
                    return (
                      <button key={f} type="button" className={`chip ${has ? 'on' : ''}`} aria-pressed={has} disabled={lock} onClick={() => save({ finishParts: FINISH_PART_KEYS.filter((y) => (y === f ? !has : x.finishParts.includes(y))) })}>
                        {FINISH_PARTS[f]}
                      </button>
                    );
                  })}
                </span>
              </Line>
            )}
            {k === 'finish' && (
              <Line title="마감재 비고 보이기" sub="마감재마다 적은 비고 글이에요">
                <Switch on={x.finishNote} disabled={lock} label="마감재 비고 보이기" onChange={(v) => save({ finishNote: v })} />
              </Line>
            )}
            {k === 'as' && (
              <Line title="지금은 접수 받지 않기" sub="준공 전이거나 쉬는 동안 접수 칸을 잠가요. 처리 상황은 그대로 보여요">
                <Switch on={x.asLock} disabled={lock} label="A/S 접수 잠그기" onChange={(v) => save({ asLock: v })} />
              </Line>
            )}
            {k === 'dates' && <DatesEdit rows={x.dates} disabled={lock} onSave={(dates) => save({ dates })} />}
            {k === 'contact' && <ContactsEdit rows={x.contacts} disabled={lock} onSave={(contacts) => save({ contacts })} />}
            {k === 'quote' && <QuotesEdit x={x} disabled={lock} projectId={projectId} run={run} setX={setX} />}
            {k === 'design' && <DesignsEdit projectId={projectId} disabled={lock} rev={rev} save={save} onDone={() => setRev((v) => v + 1)} />}
            {k === 'talk' && (
              <a className="btn" href={`/proj/${projectId}?tab=consult`} style={{ alignSelf: 'flex-start' }}>
                상담 탭에서 공개할 글 적기
              </a>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="lk-sh">
      <div className="lk-sh-main">
        <div className="lk-bar">
          <h3 className="lk-sec">
            고객 페이지 꾸미기 <span className="n">{on.length}개 구획</span>
          </h3>
          <span className="grow" />
          <button type="button" className="btn lk-sh-peek" onClick={() => setPhone(true)}>
            <Icon name="eye" size={16} />
            미리 보기
          </button>
          {canWrite && (
            <button type="button" className="btn ghost" disabled={busy} onClick={() => setReset(true)}>
              기본으로 되돌리기
            </button>
          )}
        </div>
        <div className="lk-sh-list">{on.map((k, i) => row(k, i))}</div>
        {off.length > 0 && (
          <>
            <h3 className="lk-sec">꺼 둔 구획</h3>
            <div className="lk-sh-list">{off.map((k) => row(k, -1))}</div>
          </>
        )}
        <div className="lk-sh-set">
          <div className="ln">
            <b>페이지 색</b>
            <span className="lk-bar" role="radiogroup" aria-label="페이지 색">
              {SHARE_THEME_KEYS.map((k) => (
                <button key={k} type="button" role="radio" aria-checked={theme === k} disabled={lock} className={`chip ${theme === k ? 'on' : ''}`} onClick={() => theme !== k && save({ theme: k }, '페이지 색을 바꿨어요.')}>
                  <i className="lk-dot" style={{ width: 12, height: 12, marginRight: 6, background: SHARE_THEMES[k].acc }} />
                  {SHARE_THEMES[k].label}
                </button>
              ))}
            </span>
          </div>
          <Line title="새 소식 표시" sub="사흘 안에 올라온 구획에 '새 소식'을 붙여요">
            <Switch on={x.badge} disabled={lock} label="새 소식 표시" onChange={(v) => save({ badge: v })} />
          </Line>
          <Line title="만족도 조사 보이기" sub="준공 뒤 보낸 조사를 고객 페이지에서도 받아요">
            <Switch on={!x.surveyOff} disabled={lock} label="만족도 조사 보이기" onChange={(v) => save({ surveyOff: !v })} />
          </Line>
          {canWrite && (
            <Line title="이 색 · 제목을 새 현장에도" sub="앞으로 여는 고객 페이지가 이 모습으로 시작해요">
              <button type="button" className="btn" disabled={busy} onClick={() => save({ theme, titles: x.titles, saveBase: true }, '새 현장의 기본으로 저장했어요.')}>
                기본으로 저장
              </button>
            </Line>
          )}
        </div>
      </div>
      <aside className="lk-sh-side" aria-label="미리 보기">
        {phoneView ?? <p className="sm mut">미리 보기를 불러오지 못했어요.</p>}
      </aside>
      {phone && (
        <Modal title="손님에게 보이는 화면" onClose={() => setPhone(false)} className="lk-sh-modal">
          {phoneView}
        </Modal>
      )}
      {picks && (
        <PicksDialog
          projectId={projectId}
          kind={picks}
          canWrite={canWrite}
          onClose={() => {
            setPicks(null);
            setRev((v) => v + 1);
          }}
        />
      )}
      {reset && (
        <Confirm
          title="기본으로 되돌릴까요?"
          body="구획 순서 · 바꾼 제목과 설명 · 색 · 공정 보기 모양이 처음으로 돌아가요. 연락처 · 주요 일정 · 견적서처럼 넣은 내용은 그대로예요."
          yes="되돌리기"
          onClose={() => setReset(false)}
          onYes={async () => {
            setX(await api<Extra>(`projects/${projectId}/share/extra`, { method: 'PUT', body: { titles: {}, theme: 'green', badge: true, newsBody: true, finishNote: true, finishParts: FINISH_PART_KEYS, sched: { view: 'list', from: null, to: null } } }));
            onStatus(await api<ShareStatus>(`projects/${projectId}/share`, { method: 'PUT', body: { sections: KEYS.filter((k) => on.includes(k)) } }));
            setRev((v) => v + 1);
          }}
        />
      )}
    </div>
  );
}

function Line({ title, sub, children }: { title: string; sub: string; children: ReactNode }) {
  return (
    <div className="ln">
      <span>
        <b>{title}</b>
        <small>{sub}</small>
      </span>
      {children}
    </div>
  );
}

function TitleEdit({ label, value, disabled, onSave }: { label: string; value?: { title?: string; desc?: string }; disabled: boolean; onSave: (v: { title: string; desc: string }) => void }) {
  const [t, setT] = useState(value?.title ?? '');
  const [d, setD] = useState(value?.desc ?? '');
  const dirty = t !== (value?.title ?? '') || d !== (value?.desc ?? '');
  return (
    <div className="lk-sh-title">
      <input value={t} maxLength={30} disabled={disabled} placeholder={`제목 (비우면 '${label}')`} aria-label={`${label} 제목`} onChange={(e) => setT(e.target.value)} />
      <input value={d} maxLength={200} disabled={disabled} placeholder="제목 아래 설명 한 줄" aria-label={`${label} 설명`} onChange={(e) => setD(e.target.value)} />
      {dirty && (
        <button type="button" className="btn on" disabled={disabled} onClick={() => onSave({ title: t, desc: d })}>
          저장
        </button>
      )}
    </div>
  );
}

function SchedOpt({ x, disabled, save }: { x: Extra; disabled: boolean; save: (b: Record<string, unknown>) => void }) {
  const set = (v: Partial<Extra['sched']>) => save({ sched: { ...x.sched, ...v } });
  return (
    <>
      <Line title="보이는 모양" sub="차례로 적거나 달력으로 보여요">
        <span className="seg" role="group" aria-label="공정 보기 모양">
          {(
            [
              ['list', '목록'],
              ['cal', '달력'],
            ] as const
          ).map(([k, l]) => (
            <button key={k} type="button" className={x.sched.view === k ? 'on' : ''} aria-pressed={x.sched.view === k} disabled={disabled} onClick={() => x.sched.view !== k && set({ view: k })}>
              {l}
            </button>
          ))}
        </span>
      </Line>
      <div className="lk-sh-range">
        <DateField value={x.sched.from ?? ''} onChange={(v) => set({ from: v || null })} clearable placeholder="처음부터" ariaLabel="보일 기간 시작" disabled={disabled} />
        <span>~</span>
        <DateField value={x.sched.to ?? ''} onChange={(v) => set({ to: v || null })} clearable placeholder="끝까지" ariaLabel="보일 기간 끝" disabled={disabled} />
      </div>
    </>
  );
}

function DatesEdit({ rows, disabled, onSave }: { rows: ShareDate[]; disabled: boolean; onSave: (r: Partial<ShareDate>[]) => void }) {
  const [d, setD] = useState({ label: '', date: '', time: '', memo: '' });
  const [id, setId] = useState<string | null>(null);
  const put = () => {
    if (!d.label.trim() || !d.date) return toast('일정 이름과 날짜를 넣어 주세요.');
    onSave([...rows.filter((r) => r.id !== id), { ...d, id: id ?? undefined, time: d.time || null, memo: d.memo || null }]);
    setD({ label: '', date: '', time: '', memo: '' });
    setId(null);
  };
  return (
    <div className="lk-sh-edit">
      {rows.map((r) => (
        <div key={r.id} className="it">
          <span className="grow">
            <b>{r.label}</b>
            <small>{[ymd(r.date), r.time, r.memo].filter(Boolean).join(' · ')}</small>
          </span>
          <button type="button" className="btn sm" disabled={disabled} onClick={() => (setId(r.id), setD({ label: r.label, date: r.date, time: r.time ?? '', memo: r.memo ?? '' }))}>
            고치기
          </button>
          <button type="button" className="btn sm" disabled={disabled} aria-label={`${r.label} 빼기`} onClick={() => onSave(rows.filter((v) => v.id !== r.id))}>
            <Icon name="x" size={16} />
          </button>
        </div>
      ))}
      {!disabled && (
        <>
          {Object.entries(SHARE_DATE_PRESETS).map(([k, v]) => (
            <div key={k} className="lk-chips">
              <span className="cap">{k}</span>
              {v.map((l) => (
                <button key={l} type="button" className={`chip ${d.label === l ? 'on' : ''}`} aria-pressed={d.label === l} onClick={() => setD({ ...d, label: l })}>
                  {l}
                </button>
              ))}
            </div>
          ))}
          <div className="lk-sh-form">
            <input value={d.label} maxLength={40} placeholder="일정 이름" aria-label="일정 이름" onChange={(e) => setD({ ...d, label: e.target.value })} />
            <DateField value={d.date} onChange={(date) => setD({ ...d, date })} ariaLabel="날짜" />
            {d.time ? (
              <span className="row">
                <TimeField value={d.time} onChange={(time) => setD({ ...d, time })} ariaLabel="시간" />
                <button type="button" className="btn" onClick={() => setD({ ...d, time: '' })} aria-label="시간 빼기">
                  <Icon name="x" size={16} />
                </button>
              </span>
            ) : (
              <button type="button" className="btn" onClick={() => setD({ ...d, time: '10:00' })}>
                <Icon name="clock" size={16} />
                시간도 넣기
              </button>
            )}
            <input value={d.memo} maxLength={200} placeholder="메모 (손님에게 보여요)" aria-label="메모" onChange={(e) => setD({ ...d, memo: e.target.value })} />
            <button type="button" className="btn on" onClick={put}>
              {id ? '고치기' : '더하기'}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function ContactsEdit({ rows, disabled, onSave }: { rows: ShareContact[]; disabled: boolean; onSave: (r: Partial<ShareContact>[]) => void }) {
  const [cfg] = usePxConfig();
  const [d, setD] = useState({ name: '', role: '', phone: '', kakao: '' });
  const [id, setId] = useState<string | null>(null);
  const put = () => {
    if (!d.name.trim()) return toast('이름을 적어 주세요.');
    if (!d.phone.trim() && !d.kakao.trim()) return toast('전화번호나 카카오톡 주소를 넣어 주세요.');
    const next = { ...d, id: id ?? undefined, kakao: d.kakao.trim() || null };
    onSave(id ? rows.map((r) => (r.id === id ? next : r)) : [...rows, next]);
    setD({ name: '', role: '', phone: '', kakao: '' });
    setId(null);
  };
  const move = (i: number, to: number) => {
    const next = [...rows];
    next.splice(to, 0, ...next.splice(i, 1));
    onSave(next);
  };
  return (
    <div className="lk-sh-edit">
      {rows.map((r, i) => (
        <div key={r.id} className="it">
          <span className="grow">
            <b>{r.name}</b>
            <small>{[r.role, r.phone, r.kakao && '카카오톡'].filter(Boolean).join(' · ')}</small>
          </span>
          <button type="button" className="btn sm" disabled={disabled || i === 0} aria-label={`${r.name} 위로`} onClick={() => move(i, i - 1)}>
            <Icon name="chevD" size={16} style={{ transform: 'rotate(180deg)' }} />
          </button>
          <button type="button" className="btn sm" disabled={disabled} onClick={() => (setId(r.id), setD({ name: r.name, role: r.role, phone: r.phone, kakao: r.kakao ?? '' }))}>
            고치기
          </button>
          <button type="button" className="btn sm" disabled={disabled} aria-label={`${r.name} 빼기`} onClick={() => onSave(rows.filter((v) => v.id !== r.id))}>
            <Icon name="x" size={16} />
          </button>
        </div>
      ))}
      {!disabled && (
        <>
          {cfg.staff.length > 0 && (
            <div className="lk-chips">
              <span className="cap">직원</span>
              {cfg.staff.map((p) => (
                <button key={p.id} type="button" className={`chip ${d.name === p.name ? 'on' : ''}`} aria-pressed={d.name === p.name} onClick={() => setD({ ...d, name: p.name, role: p.jobRole ?? '' })}>
                  {p.name}
                </button>
              ))}
            </div>
          )}
          <div className="lk-sh-form">
            <input value={d.name} maxLength={30} placeholder="이름" aria-label="이름" onChange={(e) => setD({ ...d, name: e.target.value })} />
            <input value={d.role} maxLength={30} placeholder="하는 일 (예: 현장 소장)" aria-label="하는 일" onChange={(e) => setD({ ...d, role: e.target.value })} />
            <input value={d.phone} maxLength={20} inputMode="tel" placeholder="전화번호" aria-label="전화번호" onChange={(e) => setD({ ...d, phone: e.target.value })} />
            <input value={d.kakao} maxLength={150} inputMode="url" placeholder="카카오톡 오픈채팅 · 채널 주소 (선택)" aria-label="카카오톡 주소" onChange={(e) => setD({ ...d, kakao: e.target.value })} />
            <button type="button" className="btn on" onClick={put}>
              {id ? '고치기' : '더하기'}
            </button>
          </div>
          <p className="sm mut">여기 적은 번호는 링크를 가진 손님에게 그대로 보여요.</p>
        </>
      )}
    </div>
  );
}

function QuotesEdit({ x, disabled, projectId, run, setX }: { x: Extra; disabled: boolean; projectId: string; run: (fn: () => Promise<void>, msg?: string) => Promise<void>; setX: (x: Extra) => void }) {
  const base = `projects/${projectId}/share/quotes`;
  const pinned = (id: string) => x.quotes.find((q) => q.estimateId === id);
  return (
    <div className="lk-sh-edit">
      {x.quotes.map((q) => (
        <div key={q.id} className="it">
          <span className="grow">
            <b>
              {q.version}차 · {won(q.totals.total)}
            </b>
            <small>
              {ymd(q.pinnedAt)}에 고정 · {q.no}
            </small>
          </span>
          <label className="lk-px-check">
            <input type="checkbox" checked={q.showNote} disabled={disabled} onChange={(e) => run(async () => setX(await api<Extra>(`${base}/${q.id}`, { method: 'PATCH', body: { on: e.target.checked } })))} />
            비고 보이기
          </label>
          <button type="button" className="btn sm" disabled={disabled} onClick={() => run(async () => setX(await api<Extra>(`${base}/${q.id}`, { method: 'DELETE' })), '견적서를 내렸어요.')}>
            내리기
          </button>
        </div>
      ))}
      {!disabled && x.estimates.length > 0 && (
        <div className="lk-chips">
          <span className="cap">올릴 차수</span>
          {x.estimates.map((e) => (
            <button key={e.id} type="button" className="chip" onClick={() => run(async () => setX(await api<Extra>(base, { body: { estimateId: e.id } })), `${e.version}차 견적서를 지금 모습으로 올렸어요.`)}>
              {e.version}차 {pinned(e.id) ? '다시 올리기' : '올리기'}
            </button>
          ))}
        </div>
      )}
      <p className="sm mut">{x.estimates.length ? '올린 뒤에 견적을 고쳐도 손님 화면은 바뀌지 않아요. 바꾸려면 다시 올려 주세요. 원가는 나가지 않아요.' : '이 현장에 만든 견적이 아직 없어요.'}</p>
    </div>
  );
}

interface PickRow {
  id: string;
  label: string;
  sub: string;
  on: boolean;
  url?: string | null;
  block?: string;
}

function DesignsEdit({ projectId, disabled, rev, save, onDone }: { projectId: string; disabled: boolean; rev: number; save: (b: Record<string, unknown>, msg?: string) => void; onDone: () => void }) {
  const [rows, setRows] = useState<PickRow[] | null>(null);
  const [busy, setBusy] = useState('');
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => {
    api<{ rows: PickRow[] }>(`projects/${projectId}/share/picks/design`)
      .then((r) => setRows(r.rows))
      .catch((e: Error) => toast(e.message));
  }, [projectId, rev]);
  const up = async (fs: File[]) => {
    let failed = '';
    let done = 0;
    for (const [i, f] of fs.entries()) {
      setBusy(`올리는 중 ${i + 1}/${fs.length}`);
      try {
        await api(`projx/${projectId}/drive`, { body: { fileId: await uploadProjectDoc(f), folder: '시안', title: f.name.replace(/\.[^.]+$/, '').slice(0, 100) || '시안' } });
        done++;
      } catch (e) {
        failed = (e as Error).message;
      }
    }
    setBusy('');
    toast(failed || `시안 ${done}장을 올렸어요.`);
    if (done) onDone();
  };
  const move = (i: number, to: number) => {
    if (!rows) return;
    const next = [...rows];
    next.splice(to, 0, ...next.splice(i, 1));
    setRows(next);
    save({ designOrder: next.map((r) => r.id) }, '시안 순서를 바꿨어요.');
  };
  return (
    <div className="lk-sh-edit">
      {rows?.map((r, i) => (
        <div key={r.id} className="it">
          <span className="grow">
            <b>{r.label}</b>
            <small>{r.on ? '공개' : '비공개'} · {ymd(r.sub)}</small>
          </span>
          <button type="button" className="btn sm" disabled={disabled || i === 0} aria-label={`${r.label} 위로`} onClick={() => move(i, i - 1)}>
            <Icon name="chevD" size={16} style={{ transform: 'rotate(180deg)' }} />
          </button>
          <button type="button" className="btn sm" disabled={disabled || i === rows.length - 1} aria-label={`${r.label} 아래로`} onClick={() => move(i, i + 1)}>
            <Icon name="chevD" size={16} />
          </button>
        </div>
      ))}
      {!disabled && (
        <button type="button" className="btn" style={{ alignSelf: 'flex-start' }} disabled={!!busy} onClick={() => file.current?.click()}>
          <Icon name="upload" size={16} />
          {busy || '시안 올리기'}
        </button>
      )}
      <input
        ref={file}
        type="file"
        hidden
        multiple
        accept="image/jpeg,image/png,image/webp,application/pdf"
        onChange={(e) => {
          void up([...(e.target.files ?? [])]);
          e.target.value = '';
        }}
      />
      <p className="sm mut">드라이브의 시안 칸과 같은 자료예요. 어느 쪽에서 올려도 함께 보여요.</p>
    </div>
  );
}

/** 하나씩 골라 보이기: 모두 보이기 · 모두 숨기기 · 하나씩 */
export function PicksDialog({ projectId, kind, canWrite, onClose }: { projectId: string; kind: SharePickKey; canWrite: boolean; onClose: () => void }) {
  const [rows, setRows] = useState<PickRow[] | null>(null);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api<{ rows: PickRow[] }>(`projects/${projectId}/share/picks/${kind}`)
      .then((r) => setRows(r.rows))
      .catch((e: Error) => toast(e.message));
  }, [projectId, kind]);
  const set = async (ids: string[], on: boolean) => {
    if (!ids.length || busy) return;
    setBusy(true);
    try {
      setRows((await api<{ rows: PickRow[] }>(`projects/${projectId}/share/picks`, { method: 'PUT', body: { kind, ids, on } })).rows);
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const shown = (rows ?? []).filter((r) => hit(r.label, q) || hit(r.sub, q));
  const free = shown.filter((r) => !r.block);
  return (
    <Modal title={`보일 ${SHARE_PICKS[kind]} 고르기`} onClose={onClose}>
      <div className="lk-bar" data-guard-skip>
        <label className="lk-find">
          <Icon name="search" size={16} />
          <input data-guard-skip value={q} onChange={(e) => setQ(e.target.value)} placeholder="찾기" aria-label="찾기" />
        </label>
        <span className="grow" />
        <button type="button" className="btn" disabled={!canWrite || busy || free.every((r) => r.on)} onClick={() => set(free.map((r) => r.id), true)}>
          모두 보이기
        </button>
        <button type="button" className="btn" disabled={!canWrite || busy || free.every((r) => !r.on)} onClick={() => set(free.map((r) => r.id), false)}>
          모두 숨기기
        </button>
      </div>
      {rows && <p className="sm mut">{rows.filter((r) => r.on).length} / {rows.length}개가 보여요. 누르면 바로 바뀌어요.</p>}
      <div className="lk-sh-picks" data-guard-skip>
        {!rows && <p className="sm mut">불러오는 중…</p>}
        {rows && !shown.length && <p className="sm mut">{rows.length ? '찾는 것이 없어요.' : '아직 고를 것이 없어요.'}</p>}
        {shown.map((r) => (
          <div key={r.id}>
            {r.url && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={r.url} alt="" loading="lazy" />
            )}
            <span className="grow">
              <b>{r.label}</b>
              <small>{r.block ?? r.sub}</small>
            </span>
            <Switch on={r.on} disabled={!canWrite || busy || !!r.block} label={`${r.label} 보이기`} onChange={(v) => set([r.id], v)} />
          </div>
        ))}
      </div>
    </Modal>
  );
}

/** 손님 의견과 답글. logId 를 주면 그 일지 것만, undefined 면 모두 */
export function CommentBox({ projectId, list, logId, canWrite, onChange }: { projectId: string; list: ShareComment[]; logId?: string | null; canWrite: boolean; onChange: (c: ShareComment[]) => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [to, setTo] = useState<ShareComment | null>(null);
  const [del, setDel] = useState<ShareComment | null>(null);
  const shown = logId === undefined ? list : list.filter((c) => c.logId === logId);
  const fresh = shown.some((c) => c.from === 'customer' && !c.seen);
  const go = async (fn: () => Promise<ShareComment[]>) => {
    setBusy(true);
    try {
      onChange(await fn());
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="lk-sh-cm">
      <div className="lk-bar">
        <b>손님 의견 {shown.length > 0 && shown.length}</b>
        <span className="grow" />
        {fresh && canWrite && logId === undefined && (
          <button type="button" className="btn sm" disabled={busy} onClick={() => go(() => api(`projects/${projectId}/share/comments/seen`, { method: 'POST' }))}>
            모두 확인
          </button>
        )}
      </div>
      {!shown.length && <p className="sm mut">아직 남긴 의견이 없어요.</p>}
      {shown.map((c) => (
        <div key={c.id} className={`c ${c.from}`}>
          <p>{c.text}</p>
          <small>
            {c.name} · {ago(c.at)}
            {c.from === 'customer' && !c.seen && <span className="tag red">새 의견</span>}
            {c.from === 'customer' && canWrite && (
              <button type="button" onClick={() => setTo(c)}>
                답글
              </button>
            )}
            {canWrite && (
              <button type="button" onClick={() => setDel(c)}>
                지우기
              </button>
            )}
          </small>
        </div>
      ))}
      {canWrite && (
        <form
          className="lk-cs-add"
          onSubmit={(e) => {
            e.preventDefault();
            if (!text.trim()) return;
            void go(async () => {
              const r = await api<ShareComment[]>(`projects/${projectId}/share/comments`, { body: { text, logId: logId !== undefined ? logId : (to?.logId ?? null) } });
              setText('');
              setTo(null);
              return r;
            });
          }}
        >
          <input value={text} maxLength={1000} onChange={(e) => setText(e.target.value)} placeholder={to ? `'${to.text.slice(0, 16)}'에 답글` : '손님에게 보이는 답글'} aria-label="답글" />
          <button className="btn" disabled={busy || !text.trim()}>
            남기기
          </button>
        </form>
      )}
      {del && <Confirm title="이 의견을 지울까요?" body="손님 화면에서도 사라지고 되돌릴 수 없어요." yes="지우기" danger onClose={() => setDel(null)} onYes={async () => onChange(await api<ShareComment[]>(`projects/${projectId}/share/comments/${del.id}`, { method: 'DELETE' }))} />}
    </div>
  );
}
