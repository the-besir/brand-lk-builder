'use client';

import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { COMPLETION_STATUS, warrantyRows } from '@the-besir/shared';
import { toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { full } from './interior';
import { DateInput } from '@/components/date-field';
import { MessageButton } from './message';

export interface CompletionSnapshot {
  projectName: string;
  address: string;
  areaPyeong: number | null;
  customer: string;
  startDate: string | null;
  plannedEnd: string | null;
  completedOn: string;
  contractAmount: number;
  changes: number;
  paid: number;
  outstanding: number;
  unpaid: { label: string; amount: number; dueDate: string | null }[];
  punch: string[];
  warranty: { years: number; trades: string[]; until: string }[];
  warrantyNote: string;
  company: { name: string; ceo: string; phone: string; address: string };
  account: string;
}
export interface CompletionView {
  id: string;
  status: 'REQUESTED' | 'SIGNED' | 'RECORDED';
  completedOn: string;
  snapshot: CompletionSnapshot;
  hash: string;
  requestedAt: string;
  signerName: string | null;
  signImage: string | null;
  signedAt: string | null;
  signIp: string | null;
  signUa: string | null;
  recordNote: string | null;
  recordedByName: string | null;
}
export interface CompletionState {
  live: CompletionSnapshot;
  /** 손볼 곳 탭의 남은 항목 줄 */
  openPunch: string[];
  inspections?: { needed: number; done: number; pending: string[] };
  current: CompletionView | null;
  shareOn: boolean;
  projectStatus: string;
  completedOn: string | null;
  history: { id: string; status: 'CANCELED' | 'SUPERSEDED'; completedOn: string | null; requestedAt: string; closedAt: string | null }[];
}

const dt = (iso: string) => new Date(iso).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const ymd = (v: string | null) => (v ? `${v.slice(0, 4)}.${Number(v.slice(5, 7))}.${Number(v.slice(8, 10))}` : '–');
const kstToday = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);

/** 현장 머리 '준공' 버튼: 준공 확인 상태 + 창 */
export function CompletionButton({ projectId, canWrite, onChanged }: { projectId: string; canWrite: boolean; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [s, setS] = useState<CompletionState | null>(null);
  const load = useCallback(() => {
    api<CompletionState>(`projects/${projectId}/completion`)
      .then(setS)
      .catch(() => setS(null));
  }, [projectId]);
  useEffect(load, [load]);
  const st = s?.current?.status;
  return (
    <>
      {/* 열 때마다 다시 읽는다: 고객 페이지 링크를 방금 열었거나 내용이 바뀌었을 수 있다 */}
      <button className="btn sm" onClick={() => (load(), setOpen(true))}>
        준공
        {st && <span className={`tag ${st === 'REQUESTED' ? 'yel' : 'grn'}`} style={{ marginLeft: 6 }}>{st === 'REQUESTED' ? '확인 대기' : `${ymd(s!.current!.completedOn)} 준공`}</span>}
      </button>
      {open && s && (
        <CompletionModal
          projectId={projectId}
          s={s}
          canWrite={canWrite}
          onChange={(n) => {
            const was = s.projectStatus;
            setS(n);
            if (n.projectStatus !== was || n.completedOn !== s.completedOn) onChanged();
          }}
          onClose={() => (setOpen(false), load())}
        />
      )}
    </>
  );
}

function CompletionModal({
  projectId,
  s,
  canWrite,
  onChange,
  onClose,
}: {
  projectId: string;
  s: CompletionState;
  canWrite: boolean;
  onChange: (s: CompletionState) => void;
  onClose: () => void;
}) {
  const c = s.current;
  const done = c && c.status !== 'REQUESTED';
  const [on, setOn] = useState(c?.completedOn ?? kstToday());
  const [punch, setPunch] = useState((c?.snapshot.punch ?? s.openPunch ?? []).join('\n'));
  const [note, setNote] = useState('');
  const [recording, setRecording] = useState(false);
  const [busy, setBusy] = useState(false);
  // 이미 끝난 건은 '다시 받기'를 눌러야 고칠 수 있다
  const [redo, setRedo] = useState(false);
  const editable = canWrite && (!done || redo);

  const run = async (path: string, body: object, msg: string) => {
    setBusy(true);
    try {
      const n = await api<CompletionState>(`projects/${projectId}/completion/${path}`, { method: 'POST', body });
      onChange(n);
      toast(msg);
      setRecording(false);
      setRedo(false);
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const lines = punch
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean);
  const body = { completedOn: on, punch: lines, replace: !!done };
  // 고치는 중이면 고른 준공일로 보증 기간을 미리 계산해 보여 준다
  const snap =
    c && !redo
      ? c.snapshot
      : { ...s.live, completedOn: on, punch: lines, warranty: on ? warrantyRows(s.live.warranty.flatMap((w) => w.trades), on) : s.live.warranty };

  // 현장 정보 칸의 글자 · 버튼 모양을 물려받지 않게 화면 맨 바깥에 그린다
  return createPortal(
    <div className="modal show" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="box col" style={{ gap: 12, maxWidth: 620 }}>
        <div className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
          <h2 style={{ margin: 0 }}>준공 확인 · 하자 보증</h2>
          {c && <span className={`tag ${c.status === 'REQUESTED' ? 'yel' : 'grn'}`}>{COMPLETION_STATUS[c.status]}</span>}
          <span className="grow" />
          <a className="btn sm" href={`/print/completion/${projectId}`} target="_blank" rel="noreferrer">
            인쇄 · PDF
          </a>
          <button className="btn sm ghost" onClick={onClose}>
            닫기
          </button>
        </div>

        {!c && <div className="sm">공사가 끝나면 준공일과 남은 손볼 곳을 정해 손님 확인을 받아요. 확인되면 현장이 &lsquo;준공&rsquo;으로 바뀌고, 하자 보증(A/S)이 준공일부터 계산돼요.</div>}
        {c?.status === 'REQUESTED' && <div className="sm">{dt(c.requestedAt)}에 확인을 요청했어요. 손님이 고객 페이지 &lsquo;준공 확인&rsquo;에서 서명하면 알려 드려요.</div>}
        {done && c && (
          <div className="row" style={{ gap: 12, alignItems: 'center', flexWrap: 'nowrap' }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {c.signImage && <img src={c.signImage} alt="서명" style={{ width: 120, border: '1px solid var(--line)', borderRadius: 8, background: '#fff' }} />}
            <div className="sm col" style={{ gap: 2 }}>
              <div>
                준공일 <b>{ymd(c.completedOn)}</b> ·{' '}
                {c.status === 'SIGNED' ? `${c.signerName}님 고객 페이지 서명 ${c.signedAt ? dt(c.signedAt) : ''}` : `${c.recordedByName ?? ''} 기록 · ${c.recordNote ?? ''}`}
              </div>
              {c.status === 'SIGNED' && <div className="xs mut">접속 {c.signIp ?? '–'} · 문서 지문 {c.hash.slice(0, 16)}</div>}
            </div>
          </div>
        )}

        {editable && (
          <div className="fg">
            <div>
              <label>준공일 (하자 보증 시작일)</label>
              <DateInput value={on} max={kstToday()} onChange={(e) => setOn(e.target.value)} style={{ maxWidth: 200 }} />
            </div>
            <div>
              <label className="row" style={{ display: 'flex', flexDirection: 'row', gap: 8 }}>
                남은 손볼 곳 (한 줄에 하나, 없으면 비워요 · 손님에게 보여요)
                <span className="grow" />
                {(s.openPunch?.length ?? 0) > 0 && (
                  <button type="button" className="btn sm ghost" onClick={() => setPunch(s.openPunch.join('\n'))}>
                    손볼 곳 탭에서 가져오기 ({s.openPunch.length})
                  </button>
                )}
              </label>
              {(s.openPunch?.length ?? 0) > 0 && (
                <div className="xs" style={{ color: 'var(--tb-warning-text)' }}>
                  손볼 곳 탭에 아직 처리 안 한 항목이 {s.openPunch.length}건 있어요. 처리하고 받거나, 남은 손볼 곳으로 적어 손님 확인을 받아요.
                </div>
              )}
              {(s.inspections?.pending.length ?? 0) > 0 && (
                <div className="xs" style={{ color: 'var(--tb-warning-text)' }}>
                  품질 점검을 안 끝낸 공정이 {s.inspections!.pending.length}개 있어요: {s.inspections!.pending.slice(0, 6).join(', ')}
                  {s.inspections!.pending.length > 6 ? ' 외' : ''}. 현장 &lsquo;품질 점검&rsquo; 탭에서 끝내면 고객 페이지에 점검 기록이 남아요.
                </div>
              )}
              <textarea rows={3} value={punch} onChange={(e) => setPunch(e.target.value)} placeholder={'예: 거실 걸레받이 들뜸 보수 (12/27)\n안방 콘센트 커버 교체'} />
            </div>
          </div>
        )}

        <Summary s={snap} />

        {recording && (
          <div className="note row" style={{ gap: 6, flexWrap: 'nowrap' }}>
            <input autoFocus value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="어떻게 확인받았나요? 예: 12/22 현장에서 종이 확인서 서명" />
            <button className="btn sm acc" style={{ whiteSpace: 'nowrap' }} disabled={busy || note.trim().length < 2} onClick={() => run('record', { ...body, note }, '준공 확인을 기록했어요. 현장이 준공으로 바뀌었어요.')}>
              기록하고 준공
            </button>
            <button className="btn sm ghost" onClick={() => setRecording(false)}>
              취소
            </button>
          </div>
        )}

        {canWrite && !recording && (
          <div className="row wrap" style={{ gap: 8 }}>
            {editable && (
              <>
                <button
                  className="btn sm acc"
                  disabled={busy || !s.shareOn || !on}
                  onClick={() => {
                    // 착공 전(견적 · 상담 · 계약)이거나 준공일이 아직 안 왔으면 한 번 더 묻는다
                    const early = ['QUOTING', 'ON_HOLD', 'HALTED', 'CONTRACTED'].includes(s.projectStatus);
                    const future = on > kstToday();
                    if ((early || future) && !confirm(`${early ? '아직 착공 전인 현장이에요.' : `준공일(${ymd(on)})이 아직 오지 않았어요.`} 그래도 손님께 준공 확인을 요청할까요?`)) return;
                    void run('request', body, c?.status === 'REQUESTED' ? '바뀐 내용으로 다시 요청했어요.' : '고객 페이지에 준공 확인을 올렸어요.');
                  }}
                >
                  {c?.status === 'REQUESTED' ? '이 내용으로 다시 요청' : '손님 확인 요청'}
                </button>
                <button
                  className="btn sm ghost"
                  disabled={busy || !on}
                  onClick={() => {
                    setNote('');
                    setRecording(true);
                  }}
                >
                  확인받음 기록
                </button>
              </>
            )}
            {c?.status === 'REQUESTED' && <MessageButton kind="cust.completion" refId={c.id} label="손님에게 알리기" className="btn sm" />}
            {c?.status === 'REQUESTED' && (
              <button className="btn sm ghost" disabled={busy} onClick={() => confirm('준공 확인 요청을 거둘까요?') && run('cancel', {}, '요청을 거뒀어요.')}>
                요청 거두기
              </button>
            )}
            {done && !redo && (
              <button className="btn sm ghost" onClick={() => confirm('받은 확인은 기록으로 남기고, 준공일 · 손볼 곳을 고쳐 다시 받을까요?') && setRedo(true)}>
                다시 받기
              </button>
            )}
            {redo && (
              <button className="btn sm ghost" onClick={() => setRedo(false)}>
                그만두기
              </button>
            )}
            <span className="grow" />
          </div>
        )}
        {editable && !s.shareOn && <div className="xs mut">손님 확인 요청은 고객 페이지 링크가 열려 있어야 해요. 종이 · 통화로 받았다면 &lsquo;확인받음 기록&rsquo;을 눌러요.</div>}

        {s.history.length > 0 && (
          <div className="col" style={{ gap: 4, borderTop: '1px solid var(--line)', paddingTop: 8 }}>
            <span className="b sm">지난 기록</span>
            {s.history.map((h) => (
              <div key={h.id} className="xs mut">
                {dt(h.requestedAt)} · 준공일 {ymd(h.completedOn)} · {h.status === 'SUPERSEDED' ? '다시 받음' : '거둠'}
                {h.closedAt ? ` (${dt(h.closedAt)})` : ''}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

/** 정산 · 보증 요약 (손님에게 보이는 내용과 같다) */
function Summary({ s }: { s: CompletionSnapshot }) {
  return (
    <div className="col" style={{ gap: 8, borderTop: '1px solid var(--line)', paddingTop: 10 }}>
      <div className="sm">
        계약 금액 <b>{full(s.contractAmount)}원</b>
        {s.changes > 0 && <span className="mut"> (변경 {s.changes}건 포함)</span>} · 입금 {full(s.paid)}원 · 남은 금액 <b style={{ color: s.outstanding ? 'var(--red)' : undefined }}>{full(s.outstanding)}원</b>
      </div>
      {s.unpaid.length > 0 && <div className="xs mut">남은 회차: {s.unpaid.map((u) => `${u.label} ${full(u.amount)}원${u.dueDate ? ` (${ymd(u.dueDate)})` : ''}`).join(' · ')}</div>}
      <div className="sm b">하자 보증</div>
      {s.warranty.map((w) => (
        <div key={w.years} className="sm row" style={{ gap: 8, flexWrap: 'nowrap', alignItems: 'baseline' }}>
          <span className="tag" style={{ whiteSpace: 'nowrap' }}>
            {w.years}년 · {ymd(w.until)}까지
          </span>
          <span className="xs mut">{w.trades.join(' · ')}</span>
        </div>
      ))}
    </div>
  );
}
