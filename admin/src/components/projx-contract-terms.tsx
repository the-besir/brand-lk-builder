'use client';

import { useEffect, useState } from 'react';
import { Icon, toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import type { ContractState } from './contract';
import { full } from './interior';
import { Modal, ymd } from './projx-kit';

type State = ContractState & { terms: { own: boolean; attach: string[] } };
const ATTACH = ['계약 견적서', '마감재 확인서', '공정표', '도면', '특기 시방서', '하자 보증 안내'];

/** 표준계약서: 금액이 회차로 맞게 나뉘었는지 보고, 이 현장만의 조항과 붙임 문서를 정한 뒤 인쇄한다 */
export function ContractDialog({ projectId, canWrite, onClose, onTab }: { projectId: string; canWrite: boolean; onClose: () => void; onTab: () => void }) {
  const [s, setS] = useState<State | null>(null);
  const [rows, setRows] = useState<{ title: string; body: string }[]>([]);
  const [attach, setAttach] = useState<string[]>([]);
  const [more, setMore] = useState('');
  const [busy, setBusy] = useState(false);
  const put = (r: Omit<State, 'terms'> & Partial<Pick<State, 'terms'>>) => {
    // 현장별 조항을 아직 주지 않는 서버에서는 회사 기본 조항으로 연다
    const x: State = { ...r, terms: r.terms ?? { own: false, attach: [] } };
    setS(x);
    setRows(x.live.terms.filter((t) => t.title !== '붙임'));
    setAttach(x.terms.attach);
  };
  useEffect(() => {
    api<State>(`projects/${projectId}/contract`)
      .then(put)
      .catch((e: Error) => toast(e.message));
  }, [projectId]);
  const save = async (body: object, msg: string) => {
    setBusy(true);
    try {
      put(await api<State>(`projects/${projectId}/contract/terms`, { method: 'PUT', body }));
      toast(msg);
      return true;
    } catch (e) {
      toast((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  if (!s)
    return (
      <Modal title="표준계약서" onClose={onClose}>
        <p className="sm mut">불러오는 중이에요</p>
      </Modal>
    );
  const c = s.live;
  const sum = c.milestones.reduce((a, m) => a + m.amount, 0);
  const locked = !!s.current;
  const ro = !canWrite || locked;
  const dirty = JSON.stringify([rows, attach]) !== JSON.stringify([c.terms.filter((t) => t.title !== '붙임'), s.terms.attach]);
  const open = () => window.open(`/print/contract/${projectId}`, '_blank');
  const body = { terms: rows.filter((r) => r.body.trim()), attach };
  return (
    <Modal
      title="표준계약서"
      wide
      onClose={onClose}
      foot={
        <>
          {!ro && s.terms.own && (
            <button className="btn" disabled={busy} onClick={() => save({ reset: true }, '회사 기본 조항으로 되돌렸어요.')}>
              회사 조항으로
            </button>
          )}
          {!ro && dirty && (
            <button className="btn on" disabled={busy} onClick={() => save(body, '이 현장의 계약서로 저장했어요.')}>
              저장
            </button>
          )}
          <button className="btn acc" disabled={busy || (!ro && dirty)} onClick={open}>
            <Icon name="printer" size={16} />
            계약서 열기
          </button>
        </>
      }
    >
      {locked && <p className="note">{s.current!.status === 'SIGNED' ? '손님이 서명한 계약서라 고칠 수 없어요.' : '서명을 요청해 둔 계약서예요. 고치려면 견적·계약 탭에서 요청을 먼저 거둬 주세요.'}</p>}
      <div className="lk-ct">
        <div className="lk-bar">
          <h3 className="lk-sec">대금 나누기</h3>
          <span className="grow" />
          <button className="btn sm" onClick={onTab}>
            견적·계약에서 고치기
          </button>
        </div>
        <div className="tot">
          <span>계약 금액</span>
          <b>{c.amount ? `${full(c.amount)}원` : '아직 없어요'}</b>
          {c.amount > 0 && (
            <small>
              공급가 {full(c.supply)}원 · 부가세 {full(c.vat)}원
            </small>
          )}
        </div>
        {c.milestones.map((m, i) => (
          <div key={i} className="ms">
            <span className="grow">
              {m.label} {m.ratio ? `${m.ratio}%` : ''}
            </span>
            <span>{m.dueDate ? ymd(m.dueDate) : '날짜 미정'}</span>
            <b>{full(m.amount)}원</b>
          </div>
        ))}
        {c.amount > 0 && sum !== c.amount && <p className="note">회차를 더하면 {full(sum)}원이라 계약 금액과 {full(Math.abs(c.amount - sum))}원 달라요.</p>}

        <div className="lk-bar">
          <h3 className="lk-sec">
            조항 <span className="n">{rows.length}개</span>
          </h3>
          <span className="tag">{s.terms.own ? '이 현장만' : '회사 기본'}</span>
        </div>
        {rows.map((r, i) => (
          <div key={i} className="tm">
            <span className="no">{i + 1}</span>
            <div>
              <input value={r.title} maxLength={20} disabled={ro} placeholder="조항 이름" aria-label={`${i + 1}조 이름`} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))} />
              <textarea rows={2} value={r.body} maxLength={1000} disabled={ro} placeholder="내용" aria-label={`${i + 1}조 내용`} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, body: e.target.value } : x)))} />
            </div>
            {!ro && (
              <button className="btn xs ghost" aria-label={`${i + 1}조 빼기`} onClick={() => setRows(rows.filter((_, j) => j !== i))}>
                <Icon name="x" size={16} />
              </button>
            )}
          </div>
        ))}
        {!ro && (
          <button className="btn sm" style={{ alignSelf: 'flex-start' }} disabled={rows.length >= 40} onClick={() => setRows([...rows, { title: '', body: '' }])}>
            <Icon name="plus" size={16} />
            조항 더하기
          </button>
        )}

        <h3 className="lk-sec">붙임 문서</h3>
        <p className="sm mut">고른 문서를 계약의 일부로 본다는 조항이 맨 끝에 들어가요.</p>
        <div className="lk-chips">
          {[...new Set([...ATTACH, ...attach])].map((a) => (
            <button key={a} type="button" className={`chip ${attach.includes(a) ? 'on' : ''}`} aria-pressed={attach.includes(a)} disabled={ro} onClick={() => setAttach(attach.includes(a) ? attach.filter((x) => x !== a) : [...attach, a])}>
              {a}
            </button>
          ))}
        </div>
        {!ro && (
          <form
            className="lk-cs-add"
            onSubmit={(e) => {
              e.preventDefault();
              if (more.trim()) setAttach([...new Set([...attach, more.trim()])].slice(0, 12));
              setMore('');
            }}
          >
            <input value={more} maxLength={30} onChange={(e) => setMore(e.target.value)} placeholder="다른 문서 이름 적기" aria-label="붙임 문서 이름" />
            <button className="btn" disabled={!more.trim()}>
              더하기
            </button>
          </form>
        )}
      </div>
    </Modal>
  );
}
