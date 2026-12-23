'use client';

import { useCallback, useEffect, useState } from 'react';
import { Card, Empty, toast } from '@the-besir/ui';
import { api, useMe } from '@the-besir/web/client';

type Status =
  'PENDING' | 'APPROVED' | 'EXECUTED' | 'FAILED' | 'REJECTED' | 'EXPIRED';

interface ApprovalRow {
  id: string;
  kind: string;
  title: string;
  payload: unknown;
  status: Status;
  requestedBy: string | null;
  reason: string | null;
  executeAt: string | null;
  error: string | null;
  createdAt: string;
  decidedAt: string | null;
}

const FILTERS: { key: Status | ''; label: string }[] = [
  { key: 'PENDING', label: '대기' },
  { key: 'APPROVED', label: '승인됨' },
  { key: 'EXECUTED', label: '실행됨' },
  { key: 'FAILED', label: '실패' },
  { key: 'REJECTED', label: '반려' },
  { key: '', label: '전체' },
];

const KIND_LABEL: Record<string, string> = {
  'message.send': '문자 · 알림톡',
  'estimate.link': '견적 링크 발송',
  'portal.invite': '고객 포털 초대',
  'sns.post': '인스타 · 스레드 게시',
};

const STATUS_CLASS: Record<Status, string> = {
  PENDING: 'yel',
  APPROVED: 'blu',
  EXECUTED: 'grn',
  FAILED: 'red',
  REJECTED: 'mut',
  EXPIRED: 'mut',
};

const dt = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString('ko-KR', {
        month: 'numeric',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '';

/** 승인함: 밖으로 나가는 일(알림톡·문자·견적 링크)을 확인하고 승인하거나 반려한다 */
export default function ApprovalsPage() {
  const { me } = useMe();
  const [filter, setFilter] = useState<Status | ''>('PENDING');
  const [rows, setRows] = useState<ApprovalRow[] | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const reload = useCallback(() => {
    setRows(null);
    setPicked([]);
    api<ApprovalRow[]>(`approvals${filter ? `?status=${filter}` : ''}`)
      .then(setRows)
      .catch((e: Error) => toast(e.message));
  }, [filter]);
  useEffect(reload, [reload]);

  const canWrite = me?.access.approvals === 'WRITE';
  const canApprove = !!me?.user.canApprove;
  // 한 번에 승인은 문자 · 알림톡만(내용을 고칠 일이 없는 것). 다른 종류는 하나씩 본다
  const bulk = canApprove ? (rows ?? []).filter((a) => a.status === 'PENDING' && a.kind === 'message.send') : [];
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const approveMany = async () => {
    if (!picked.length || !confirm(`문자 ${picked.length}건을 승인하고 바로 보낼까요?`)) return;
    setBusy(true);
    try {
      const r = await api<{ approved: number; skipped: { id: string; reason: string }[] }>('approvals/approve-many', { body: { ids: picked } });
      toast(r.skipped.length ? `${r.approved}건 승인 · ${r.skipped.length}건은 못 했어요 (${r.skipped[0].reason})` : `${r.approved}건 승인했어요. 차례로 보내요.`);
      reload();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="col" style={{ gap: 14 }}>
      <div className="seg" style={{ alignSelf: 'flex-start' }}>
        {FILTERS.map((f) => (
          <button
            key={f.label}
            className={filter === f.key ? 'on' : ''}
            onClick={() => setFilter(f.key)}
          >
            {f.label}
          </button>
        ))}
      </div>
      {bulk.length > 1 && (
        <div className="row wrap" style={{ gap: 10 }}>
          <label className="row" style={{ gap: 6, width: 'auto', margin: 0 }}>
            <input
              type="checkbox"
              style={{ width: 'auto' }}
              checked={picked.length === bulk.length}
              onChange={(e) => setPicked(e.target.checked ? bulk.map((a) => a.id) : [])}
            />
            <span className="sm">문자 {bulk.length}건 모두 선택</span>
          </label>
          <button className="btn sm acc" disabled={!picked.length || busy} onClick={approveMany}>
            {busy ? '승인하는 중…' : `선택한 ${picked.length}건 승인`}
          </button>
        </div>
      )}
      {!rows ? (
        <Card>
          <Empty>불러오는 중…</Empty>
        </Card>
      ) : rows.length === 0 ? (
        <Card>
          <Empty>
            {filter === 'PENDING'
              ? '승인을 기다리는 일이 없어요. 알림톡 · 문자 · 견적 링크 발송이 생기면 여기에 모여요.'
              : '해당하는 항목이 없어요.'}
          </Empty>
        </Card>
      ) : (
        rows.map((a) => (
          <ApprovalCard
            key={a.id}
            a={a}
            canWrite={canWrite}
            canApprove={canApprove}
            onChanged={reload}
            picked={bulk.length > 1 && bulk.some((b) => b.id === a.id) ? picked.includes(a.id) : undefined}
            onPick={() => toggle(a.id)}
          />
        ))
      )}
    </div>
  );
}

function ApprovalCard({
  a,
  canWrite,
  canApprove,
  onChanged,
  picked,
  onPick,
}: {
  a: ApprovalRow;
  canWrite: boolean;
  canApprove: boolean;
  onChanged: () => void;
  /** 한 번에 승인 대상이면 선택 여부, 아니면 undefined */
  picked?: boolean;
  onPick: () => void;
}) {
  const [text, setText] = useState(JSON.stringify(a.payload, null, 2));
  const [reason, setReason] = useState('');
  const pending = a.status === 'PENDING';

  const run = async (fn: () => Promise<unknown>, msg: string) => {
    try {
      await fn();
      toast(msg);
      onChanged();
    } catch (e) {
      toast((e as Error).message);
    }
  };
  const save = () => {
    let payload: unknown;
    try {
      payload = JSON.parse(text);
    } catch {
      return toast('내용 형식이 맞지 않아요.');
    }
    return run(
      () => api(`approvals/${a.id}`, { method: 'PATCH', body: { payload } }),
      '내용을 고쳤어요.',
    );
  };

  return (
    <Card
      title={
        <>
          {picked !== undefined && (
            <input type="checkbox" checked={picked} onChange={onPick} style={{ width: 'auto', marginRight: 8, verticalAlign: 'middle' }} aria-label="한 번에 승인할 것 고르기" />
          )}
          <span className="tag">{KIND_LABEL[a.kind] ?? a.kind}</span>
          {(a.payload as { auto?: boolean }).auto && <span className="tag blu">자동</span>}
          {a.title}
        </>
      }
      right={
        <span className={STATUS_CLASS[a.status]}>
          {FILTERS.find((f) => f.key === a.status)?.label ?? a.status}
        </span>
      }
    >
      <div className="xs mut" style={{ marginBottom: 8 }}>
        요청 {dt(a.createdAt)}
        {a.requestedBy?.startsWith('routine:')
          ? ` · 루틴 ${a.requestedBy.slice(8)}`
          : ''}
        {a.executeAt ? ` · 실행 예정 ${dt(a.executeAt)}` : ''}
        {a.decidedAt ? ` · 처리 ${dt(a.decidedAt)}` : ''}
      </div>
      {a.kind === 'message.send' ? (
        <div>
          <div className="sm" style={{ marginBottom: 6 }}>
            받는 사람 <b>{(a.payload as { toName?: string }).toName}</b> <span className="mut">{(a.payload as { to?: string }).to}</span>
          </div>
          <pre
            className="sm"
            style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontFamily: 'inherit', margin: 0, padding: 12, borderRadius: 10, border: '1px solid var(--line)' }}
          >
            {(a.payload as { text?: string }).text ?? ''}
          </pre>
          <div className="xs mut" style={{ marginTop: 6 }}>
            승인하면 이 내용 그대로 솔라피로 보내요.{' '}
            {(a.payload as { auto?: boolean }).auto
              ? '현장의 손님 자동 안내로 만든 초안이에요. 보내지 않으려면 반려해요.'
              : '고치려면 요청한 화면에서 거두고 다시 올려요.'}
          </div>
        </div>
      ) : a.kind === 'sns.post' ? (
        <div>
          <pre
            className="sm"
            style={{
              whiteSpace: 'pre-wrap',
              fontFamily: 'inherit',
              margin: 0,
              padding: 12,
              borderRadius: 10,
              border: '1px solid var(--line)',
            }}
          >
            {(a.payload as { caption?: string }).caption ?? ''}
          </pre>
          <div className="xs mut" style={{ marginTop: 6 }}>
            사진 {(a.payload as { photos?: number }).photos ?? 0}장 · 글 ·
            사진은{' '}
            <a href="/insta" className="b">
              인스타 · 스레드
            </a>
            에서 고쳐요(고치면 요청을 다시 올려요).
          </div>
        </div>
      ) : (
        <textarea
          rows={Math.min(12, text.split('\n').length + 1)}
          value={text}
          readOnly={!pending || !canWrite}
          onChange={(e) => setText(e.target.value)}
          style={{ fontFamily: 'ui-monospace, monospace', fontSize: 12 }}
        />
      )}
      {a.reason && (
        <div className="note" style={{ marginTop: 8 }}>
          반려 사유: {a.reason}
        </div>
      )}
      {a.error && (
        <div className="note red" style={{ marginTop: 8 }}>
          실행 오류: {a.error}
        </div>
      )}
      {pending && (
        <div className="row wrap" style={{ marginTop: 10, gap: 8 }}>
          {canWrite && a.kind !== 'sns.post' && a.kind !== 'message.send' && (
            <button className="btn sm ghost" onClick={save}>
              고친 내용 저장
            </button>
          )}
          <span className="grow" />
          {canApprove ? (
            <>
              <input
                placeholder="반려 사유 (선택)"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                style={{ maxWidth: 220 }}
              />
              <button
                className="btn sm"
                onClick={() =>
                  run(
                    () => api(`approvals/${a.id}/reject`, { body: { reason } }),
                    '반려했어요.',
                  )
                }
              >
                반려
              </button>
              <button
                className="btn sm acc"
                onClick={() =>
                  run(
                    () => api(`approvals/${a.id}/approve`, { method: 'POST' }),
                    '승인했어요.',
                  )
                }
              >
                승인
              </button>
            </>
          ) : (
            <span className="xs mut">승인 권한이 있는 사람이 처리해요.</span>
          )}
        </div>
      )}
    </Card>
  );
}
