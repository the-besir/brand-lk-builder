'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Card, Empty, Icon, toast } from '@the-besir/ui';
import { api, useMe } from '@the-besir/web/client';
import { useHoldPage } from '@/components/unsaved-guard';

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

/** 승인하면 서버가 바로 실행까지 끝내므로 승인됨과 실행됨을 한 탭에 모은다. 어디까지 됐는지는 카드에 적는다 */
type Tab = 'PENDING' | 'APPROVED' | 'FAILED' | 'REJECTED' | '';
const FILTERS: { key: Tab; label: string; has: Status[] }[] = [
  { key: 'PENDING', label: '대기', has: ['PENDING'] },
  { key: 'APPROVED', label: '승인됨', has: ['APPROVED', 'EXECUTED'] },
  { key: 'FAILED', label: '실패', has: ['FAILED'] },
  { key: 'REJECTED', label: '반려', has: ['REJECTED'] },
  { key: '', label: '전체', has: ['PENDING', 'APPROVED', 'EXECUTED', 'FAILED', 'REJECTED', 'EXPIRED'] },
];
const ALL = FILTERS[FILTERS.length - 1].has;
/** 서버가 상태마다 한 번에 주는 최대 건수 */
const LIMIT = 200;

const statusLabel = (a: ApprovalRow) =>
  ({
    PENDING: '대기',
    APPROVED: a.executeAt ? '예약됨' : '승인됨',
    EXECUTED: '실행됨',
    FAILED: '실패',
    REJECTED: '반려',
    EXPIRED: '기한 지남',
  })[a.status];

const KIND_LABEL: Record<string, string> = {
  'team.alimtalk': '알림톡',
  'message.send': '문자 · 알림톡',
  'estimate.link': '견적 링크 발송',
  'portal.invite': '고객 포털 초대',
  'sns.post': '인스타 · 스레드 게시',
};

/** 승인할 내용(payload)에서 화면에 보여 주는 값. 종류마다 들어 있는 것이 다르다 */
interface Payload {
  to?: string;
  toName?: string;
  text?: string;
  caption?: string;
  photos?: number;
  /** 손님 자동 안내로 만든 초안 */
  auto?: boolean;
  /** 알림톡 연결 전이라 승인해도 실제로는 나가지 않는다 */
  example?: boolean;
}
/** 문구가 없는 종류를 줄글로 보여 줄 때 쓰는 이름 */
const FIELD_LABEL: Record<string, string> = {
  to: '받는 번호',
  toName: '받는 사람',
  phone: '받는 번호',
  name: '이름',
  email: '이메일',
  title: '제목',
  message: '문구',
  url: '주소',
  link: '주소',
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

/** 승인함: 밖으로 나가는 일(견적 링크 · 인스타 · 스레드 게시)을 확인하고 승인하거나 반려한다 */
export default function ApprovalsPage() {
  const { me } = useMe();
  const [filter, setFilter] = useState<Tab>('PENDING');
  const [all, setAll] = useState<ApprovalRow[] | null>(null);
  const later = useRef<ReturnType<typeof setTimeout>>(undefined);

  const load = useCallback(
    () =>
      Promise.all(ALL.map((s) => api<ApprovalRow[]>(`approvals?status=${s}`)))
        .then((r) => setAll(r.flat().sort((a, b) => b.createdAt.localeCompare(a.createdAt))))
        .catch((e: Error) => toast(e.message)),
    [],
  );
  useEffect(() => {
    void load();
    return () => clearTimeout(later.current);
  }, [load]);
  const reload = () => {
    void load();
    // 승인한 일은 잠시 뒤 실행되므로 결과를 한 번 더 받아 온다
    clearTimeout(later.current);
    later.current = setTimeout(() => void load(), 2500);
  };
  const pick = (has: Status[]) => (all ?? []).filter((a) => has.includes(a.status));
  const count = (has: Status[]) => {
    const full = has.some((s) => pick([s]).length >= LIMIT);
    return `${pick(has).length}${full ? '+' : ''}`;
  };
  const rows = all && pick(FILTERS.find((f) => f.key === filter)!.has);

  const canWrite = me?.access.approvals === 'WRITE';
  const canApprove = !!me?.user.canApprove;

  return (
    <div className="col" style={{ gap: 14 }}>
      <div className="seg" style={{ alignSelf: 'flex-start' }}>
        {FILTERS.map((f) => (
          <button
            key={f.label}
            data-leave
            className={filter === f.key ? 'on' : ''}
            onClick={() => setFilter(f.key)}
          >
            {f.label}
            {all && <span className="lk-ap-n">{count(f.has)}</span>}
          </button>
        ))}
      </div>
      {!rows ? (
        <Card>
          <Empty>불러오는 중…</Empty>
        </Card>
      ) : rows.length === 0 ? (
        <Card>
          <Empty>
            {filter === 'PENDING'
              ? '승인을 기다리는 일이 없어요. 견적 링크 발송 · 인스타 · 스레드 게시가 생기면 여기에 모여요.'
              : '해당하는 항목이 없어요.'}
          </Empty>
        </Card>
      ) : (
        rows.map((a) => (
          <ApprovalCard
            key={`${a.id}${JSON.stringify(a.payload)}`}
            a={a}
            canWrite={canWrite}
            canApprove={canApprove}
            onChanged={reload}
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
}: {
  a: ApprovalRow;
  canWrite: boolean;
  canApprove: boolean;
  onChanged: () => void;
}) {
  const p = (a.payload ?? {}) as Payload;
  const [raw, setRaw] = useState(JSON.stringify(a.payload, null, 2));
  /** 고치는 중인 문구. null 이면 보기만 한다 */
  const [text, setText] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const pending = a.status === 'PENDING';
  const post = a.kind === 'sns.post';
  const words = post ? (p.caption ?? '') : p.text;
  // 인스타 글과 화면에서 올린 문자는 원래 화면의 내용이 나가므로 여기서 고치지 않는다
  const canEdit = pending && canWrite && words !== undefined && !post && a.kind !== 'message.send';
  const editing = text !== null;
  const changed = editing && text.trim() !== (words ?? '').trim();
  useHoldPage(changed);

  const run = async (fn: () => Promise<unknown>, msg: string) => {
    try {
      await fn();
      toast(msg);
      onChanged();
    } catch (e) {
      toast((e as Error).message);
    }
  };
  const patch = (payload: unknown) =>
    run(
      () => api(`approvals/${a.id}`, { method: 'PATCH', body: { payload } }),
      '내용을 고쳤어요.',
    );
  const saveRaw = () => {
    let payload: unknown;
    try {
      payload = JSON.parse(raw);
    } catch {
      return toast('내용 형식이 맞지 않아요.');
    }
    return patch(payload);
  };
  const title =
    a.kind === 'team.alimtalk' && p.toName
      ? `${p.toName} 님께 팀 초대장 보내기`
      : a.title;
  const hint = !pending
    ? p.example && a.status === 'EXECUTED'
      ? '알림톡 연결 전이라 실제로는 보내지 않았어요.'
      : ''
    : p.example
      ? '알림톡 연결 전이라 승인해도 실제로는 보내지 않아요.'
      : a.executeAt
        ? '승인하면 예정 시각에 이 내용 그대로 나가요.'
        : '승인하면 이 내용 그대로 바로 나가요.';

  return (
    <Card
      title={
        <>
          <span className="tag">{KIND_LABEL[a.kind] ?? a.kind}</span>
          {p.auto && <span className="tag blu">자동</span>}
          {title}
        </>
      }
      right={
        <span className={STATUS_CLASS[a.status]} style={{ whiteSpace: 'nowrap' }}>
          {statusLabel(a)}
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
      {(p.toName || p.to) && words !== undefined && (
        <div className="lk-ap-to">
          받는 사람 <b>{p.toName || '이름 없음'}</b> <span>{p.to}</span>
        </div>
      )}
      {words !== undefined ? (
        editing ? (
          <textarea
            className="lk-ap-edit"
            aria-label="보낼 문구"
            autoFocus
            maxLength={2000}
            rows={Math.max(4, text.split('\n').length + 2)}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        ) : (
          <p className="lk-ap-text">{words || '문구가 없어요.'}</p>
        )
      ) : (
        <>
          <dl className="lk-ap-list">
            {Object.entries(p)
              .filter(([k, v]) => FIELD_LABEL[k] && v != null && v !== '')
              .map(([k, v]) => (
                <div key={k}>
                  <dt>{FIELD_LABEL[k]}</dt>
                  <dd>{String(v)}</dd>
                </div>
              ))}
          </dl>
          <details className="lk-ap-raw">
            <summary>저장된 값 모두 보기</summary>
            <textarea
              aria-label="저장된 값"
              rows={Math.min(12, raw.split('\n').length + 1)}
              value={raw}
              readOnly={!pending || !canWrite}
              onChange={(e) => setRaw(e.target.value)}
            />
            {pending && canWrite && (
              <button className="btn sm" onClick={saveRaw}>
                고친 내용 저장
              </button>
            )}
          </details>
        </>
      )}
      <div className="lk-ap-hint">
        {hint}
        {post && (
          <>
            {hint && ' '}사진 {p.photos ?? 0}장 · 글과 사진은 <a href="/insta">인스타 · 스레드</a>에서 고쳐요. 고치면 요청을 다시 올려요.
          </>
        )}
        {pending && a.kind === 'message.send' && (p.auto ? ' 손님 자동 안내로 만든 초안이에요. 보내지 않으려면 반려해요.' : ' 고치려면 요청한 화면에서 거두고 다시 올려요.')}
      </div>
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
      {pending && editing && (
        <div className="lk-ap-acts">
          <span className="grow" />
          <button className="btn sm" onClick={() => setText(null)}>
            취소
          </button>
          <button
            className="btn sm acc"
            disabled={!changed || !text.trim()}
            onClick={() => patch({ ...p, text: text.trim() })}
          >
            문구 저장
          </button>
        </div>
      )}
      {pending && !editing && (
        <div className="lk-ap-acts">
          {canEdit && (
            <button className="btn sm ghost" onClick={() => setText(words ?? '')}>
              <Icon name="pen" size={16} />
              문구 고치기
            </button>
          )}
          <span className="grow" />
          {canApprove ? (
            <>
              <input
                placeholder="반려 사유 (선택)"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                aria-label="반려 사유"
              />
              <button
                className="btn sm"
                data-leave
                onClick={() =>
                  run(
                    () => api(`approvals/${a.id}/reject`, { body: { reason } }),
                    '반려했어요. 반려에서 볼 수 있어요.',
                  )
                }
              >
                반려
              </button>
              <button
                className="btn sm acc"
                data-leave
                onClick={() =>
                  run(
                    () => api(`approvals/${a.id}/approve`, { method: 'POST' }),
                    '승인했어요. 승인됨에서 볼 수 있어요.',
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
