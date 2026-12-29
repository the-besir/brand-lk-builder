'use client';

import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';

export interface ContractSnapshot {
  projectName: string;
  address: string;
  areaPyeong: number | null;
  startDate: string | null;
  endDate: string | null;
  contractDate: string | null;
  amount: number;
  amountKo: string;
  supply: number;
  vat: number;
  estimate: string | null;
  customer: string;
  milestones: { label: string; ratio: number | null; amount: number; dueDate: string | null; memo: string | null }[];
  company: { name: string; ceo: string; bizNo: string; address: string; phone: string };
  account: string;
  terms: { title: string; body: string }[];
}
export interface ContractSignView {
  id: string;
  status: 'REQUESTED' | 'SIGNED';
  snapshot: ContractSnapshot;
  hash: string;
  requestedAt: string;
  signerName: string | null;
  signImage: string | null;
  signedAt: string | null;
  signIp: string | null;
  signUa: string | null;
}
export interface ContractState {
  live: ContractSnapshot;
  missing: string[];
  current: ContractSignView | null;
  changed: boolean;
  /** 굳힌 계약서와 달라진 묶음 (금액 · 수금 일정 · 공사 기간 · 계약 조항 등) */
  diff: string[];
  shareOn: boolean;
  history: { id: string; status: 'CANCELED' | 'SUPERSEDED'; requestedAt: string; signedAt: string | null; signerName: string | null; closedAt: string | null }[];
}

const dt = (iso: string) =>
  new Date(iso).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

/** 현장 머리 '계약서' 버튼: 서명 상태 표시 + 창 */
export function ContractButton({ projectId, canWrite }: { projectId: string; canWrite: boolean }) {
  const [open, setOpen] = useState(false);
  const [s, setS] = useState<ContractState | null>(null);
  const load = useCallback(() => {
    api<ContractState>(`projects/${projectId}/contract`)
      .then(setS)
      .catch(() => setS(null));
  }, [projectId]);
  useEffect(load, [load]);
  const st = s?.current?.status;
  return (
    <>
      {/* 열 때마다 다시 읽는다: 고객 페이지 링크를 방금 열었거나 내용이 바뀌었을 수 있다 */}
      <button className="btn sm" onClick={() => (load(), setOpen(true))}>
        계약서
        {st && <span className={`tag ${st === 'SIGNED' ? 'grn' : 'yel'}`} style={{ marginLeft: 6 }}>{st === 'SIGNED' ? '서명 완료' : '서명 대기'}</span>}
      </button>
      {open && s && <ContractModal projectId={projectId} s={s} canWrite={canWrite} onChange={setS} onClose={() => (setOpen(false), load())} />}
    </>
  );
}

function ContractModal({
  projectId,
  s,
  canWrite,
  onChange,
  onClose,
}: {
  projectId: string;
  s: ContractState;
  canWrite: boolean;
  onChange: (s: ContractState) => void;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const run = async (path: string, body: object | undefined, done: string) => {
    setBusy(true);
    try {
      onChange(await api<ContractState>(`projects/${projectId}/contract/${path}`, { method: 'POST', body: body ?? {} }));
      toast(done);
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const c = s.current;
  // 현장 정보 칸 안에서 열려도 그 칸의 글자 · 버튼 모양을 물려받지 않게 화면 맨 바깥에 그린다
  return createPortal(
    <div className="modal show" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="box col" style={{ gap: 12, maxWidth: 600 }}>
        <div className="row" style={{ gap: 8 }}>
          <h2 style={{ margin: 0 }}>공사 계약서</h2>
          {c && <span className={`tag ${c.status === 'SIGNED' ? 'grn' : 'yel'}`}>{c.status === 'SIGNED' ? '서명 완료' : '서명 대기'}</span>}
          <span className="grow" />
          <a className="btn sm" href={`/print/contract/${projectId}`} target="_blank" rel="noreferrer">
            인쇄 · PDF
          </a>
          <button className="btn sm ghost" onClick={onClose}>
            닫기
          </button>
        </div>

        {s.missing.length > 0 && <div className="note red sm">계약서에 빈 칸이 있어요: {s.missing.join(' · ')}. 현장 정보 · 수금 탭 · 설정에서 채워 주세요.</div>}

        {!c && (
          <div className="sm">
            종이에 인쇄해 서명받거나, 손님이 <b>고객 페이지</b>에서 읽고 휴대폰으로 서명하게 할 수 있어요. 서명을 요청하는 순간의 내용으로 계약서가 굳어져요.
          </div>
        )}

        {c?.status === 'REQUESTED' && (
          <div className="col" style={{ gap: 6 }}>
            <div className="sm">
              {dt(c.requestedAt)}에 서명을 요청했어요. 손님이 고객 페이지 &lsquo;계약서&rsquo;에서 서명하면 알려 드려요.
            </div>
            {s.changed && (
              <div className="note sm">
                요청한 뒤 바뀐 것: <b>{s.diff.length ? s.diff.join(' · ') : '계약서 내용'}</b>. 손님은 요청할 때 내용으로 서명해요. 바뀐 내용으로 받으려면 &lsquo;바뀐 내용으로 다시 요청&rsquo;을 눌러 주세요.
              </div>
            )}
          </div>
        )}

        {c?.status === 'SIGNED' && (
          <div className="row" style={{ gap: 12, alignItems: 'center', flexWrap: 'nowrap' }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {c.signImage && <img src={c.signImage} alt="서명" style={{ width: 140, border: '1px solid var(--line)', borderRadius: 8, background: '#fff' }} />}
            <div className="sm col" style={{ gap: 2 }}>
              <div>
                <b>{c.signerName}</b> · {c.signedAt ? dt(c.signedAt) : ''}
              </div>
              <div className="xs mut">접속 {c.signIp ?? '–'}</div>
              <div className="xs mut" style={{ wordBreak: 'break-all' }}>
                {c.signUa ?? ''}
              </div>
              <div className="xs mut">문서 지문 {c.hash.slice(0, 16)}</div>
            </div>
          </div>
        )}
        {c?.status === 'SIGNED' && s.changed && (
          <div className="note sm">
            서명한 뒤 바뀐 것: <b>{s.diff.length ? s.diff.join(' · ') : '계약서 내용'}</b>. 변경 공사로 손님 동의를 받았다면 그대로 두어도 돼요. 계약서 자체를 바꿔 다시 받으려면 &lsquo;새 계약서로 다시 받기&rsquo;를 눌러 주세요.
          </div>
        )}

        {canWrite && (
          <div className="row wrap" style={{ gap: 8 }}>
            {!c && (
              <button className="btn sm acc" disabled={busy || s.missing.length > 0 || !s.shareOn} onClick={() => run('request', undefined, '서명을 요청했어요. 고객 페이지에 계약서가 보여요.')}>
                온라인 서명 요청
              </button>
            )}
            {c?.status === 'REQUESTED' && (
              <>
                <button className="btn sm ghost" disabled={busy} onClick={() => confirm('서명 요청을 거둘까요? 고객 페이지에서 계약서가 사라져요.') && run('cancel', undefined, '서명 요청을 거뒀어요.')}>
                  요청 거두기
                </button>
                {s.changed && (
                  <button className="btn sm acc" disabled={busy || s.missing.length > 0} onClick={() => run('request', undefined, '바뀐 내용으로 다시 요청했어요.')}>
                    바뀐 내용으로 다시 요청
                  </button>
                )}
              </>
            )}
            {c?.status === 'SIGNED' && (
              <button
                className="btn sm ghost"
                disabled={busy || s.missing.length > 0}
                onClick={() =>
                  confirm('서명된 계약서는 기록으로 남기고, 지금 내용으로 새 계약서 서명을 다시 받을까요? (변경 계약)') &&
                  run('request', { replace: true }, '새 계약서로 서명을 요청했어요.')
                }
              >
                새 계약서로 다시 받기
              </button>
            )}
            <span className="grow" />
          </div>
        )}
        {canWrite && !c && !s.shareOn && <div className="xs mut">온라인 서명은 고객 페이지 링크가 열려 있어야 해요. <a href={`/proj/${projectId}?tab=page`} style={{ fontWeight: 600, textDecoration: 'underline', textUnderlineOffset: 3, color: 'var(--tb-text)' }}>고객 페이지 탭에서 열기</a></div>}

        {s.history.length > 0 && (
          <div className="col" style={{ gap: 4, borderTop: '1px solid var(--line)', paddingTop: 8 }}>
            <span className="b sm">지난 기록</span>
            {s.history.map((h) => (
              <div key={h.id} className="xs mut">
                {dt(h.requestedAt)} 요청 · {h.status === 'SUPERSEDED' ? `${h.signerName ?? ''} 서명 ${h.signedAt ? dt(h.signedAt) : ''} → 새 계약서로 바뀜` : '거둠'}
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
