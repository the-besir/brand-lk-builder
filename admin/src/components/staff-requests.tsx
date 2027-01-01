'use client';
import { useState, useEffect, useCallback } from 'react';
import { api, useMe } from '@the-besir/web/client';
import { toast, Card } from '@the-besir/ui';
import Link from 'next/link';
import { DateInput } from './date-field';
const path = 'office/requests';
const labels = { leave: '연차', purchase: '구매', issue: '증빙 발행' };
type Kind = keyof typeof labels;
type Payload = {
  kind: Kind;
  date: string;
  item: string;
  amount: number;
  days: number;
};
type Row = {
  id: string;
  status: string;
  title: string;
  reason?: string;
  payload: Payload;
};
type Data = { boss: boolean; enabled: boolean; kinds: Kind[]; rows: Row[] };
function useRequests() {
  const { me } = useMe();
  const [data, set] = useState<Data>(),
    [error, fail] = useState('');
  const can = !!me?.access.office && me.access.office !== 'NONE';
  const load = useCallback(async () => {
    if (!can) return;
    try {
      set(await api<Data>(path));
      fail('');
    } catch (e) {
      fail((e as Error).message);
    }
  }, [can]);
  useEffect(() => {
    void load();
  }, [load]);
  return { data, error, load, write: me?.access.office === 'WRITE' };
}
export function PurchasePicker({ onPick }: { onPick: (p: Payload) => void }) {
  const { data } = useRequests();
  const rows =
    data?.rows.filter(
      (r) => r.payload.kind === 'purchase' && r.status === 'EXECUTED',
    ) ?? [];
  if (!rows.length) return null;
  return (
    <select
      aria-label="승인받은 구매 불러오기"
      value=""
      onChange={(e) => {
        const row = rows.find((r) => r.id === e.target.value);
        if (row) onPick(row.payload);
      }}
    >
      <option value="">승인받은 구매 불러오기</option>
      {rows.map((r) => (
        <option key={r.id} value={r.id}>
          {r.payload.date} · {r.payload.item} ·{' '}
          {r.payload.amount.toLocaleString()}원
        </option>
      ))}
    </select>
  );
}
export function StaffRequests({ compact = false }: { compact?: boolean }) {
  const { data, error, load, write } = useRequests();
  const [k, kind] = useState<Kind>();
  const [busy, lock] = useState(false);
  const [date, setDate] = useState('');
  const [filter, show] = useState('');
  if (error)
    return compact ? null : (
      <button className="btn" onClick={load}>
        {error} · 다시 시도
      </button>
    );
  if (!data) return compact ? null : <p>승인 요청을 불러오는 중</p>;
  const pending = data.rows.filter((r) => r.status === 'PENDING');
  if (compact)
    return pending.length ? (
      <Link href="/office?view=requests" className="lk-line">
        <b>{data.boss ? '직원 승인 요청' : '내 승인 요청'}</b> 대기{' '}
        {pending.length}건 ›
      </Link>
    ) : null;
  const current = k && data.kinds.includes(k) ? k : data.kinds[0];
  async function submit(route: string, body: object, done: string) {
    if (busy) return false;
    lock(true);
    try {
      await api(route, { body });
      await load();
      toast(done);
      return true;
    } catch (e) {
      toast((e as Error).message);
      return false;
    } finally {
      lock(false);
    }
  }
  return (
    <div className="col" style={{ gap: 12 }}>
      <h2>{data.boss ? '직원 승인' : '내 승인 요청'}</h2>
      {!data.enabled && (
        <p>
          직원 승인 요청이 꺼져 있어요. 팀 관리에서 대표나 총괄이 켤 수 있어요.
        </p>
      )}
      {data.enabled && !data.boss && write && current && (
        <Card>
          <form
            className="lk-bar"
            onSubmit={async (e) => {
              e.preventDefault();
              const form = e.currentTarget;
              if (!date) return toast('요청 날짜를 선택해 주세요.');
              const f = new FormData(form);
              if (
                await submit(path, {
                  kind: current,
                  date,
                  item: f.get('item'),
                  ...(current === 'purchase'
                    ? { amount: Number(f.get('amount')) }
                    : current === 'leave'
                      ? { days: Number(f.get('days')) }
                      : {}),
                }, `${current === 'leave' ? ({ 1: '연차', 0.5: '반차', 0.25: '반반차' }[Number(f.get('days'))] ?? '휴가') : labels[current]} 승인 요청을 올렸어요.`)
              ) {
                // 종류 · 휴가 일수는 그대로 두고 적은 내용만 비워요
                for (const n of ['item', 'amount']) {
                  const el = form.elements.namedItem(n);
                  if (el instanceof HTMLInputElement) el.value = '';
                }
                setDate('');
                show('PENDING');
              }
            }}
          >
            <select
              value={current}
              aria-label="요청 종류"
              onChange={(e) => kind(e.target.value as Kind)}
            >
              {data.kinds.map((t) => (
                <option key={t} value={t}>
                  {labels[t]}
                </option>
              ))}
            </select>
            <DateInput
              value={date}
              onChange={(e) => setDate(e.target.value)}
              aria-label="요청 날짜"
            />
            <input
              name="item"
              placeholder="요청 내역"
              maxLength={80}
              required
            />
            {current === 'purchase' && (
              <input
                type="number"
                name="amount"
                min="1"
                max="2000000000"
                placeholder="금액"
                required
              />
            )}
            {current === 'leave' && (
              <select name="days" aria-label="휴가 일수">
                <option value="1">연차</option>
                <option value="0.5">반차</option>
                <option value="0.25">반반차</option>
              </select>
            )}
            <button className="btn acc" disabled={busy}>
              승인 요청
            </button>
          </form>
        </Card>
      )}
      <Card>
        <div className="lk-bar">
          <select
            aria-label="요청 상태"
            value={filter}
            onChange={(e) => show(e.target.value)}
          >
            <option value="">전체</option>
            <option value="PENDING">대기 ({pending.length})</option>
            <option value="EXECUTED">승인</option>
            <option value="REJECTED">반려</option>
          </select>
          <button className="btn" onClick={load}>
            새로고침
          </button>
        </div>
        <p className="sm mut">
          승인한 연차는 일정에 반영돼요. 구매는 지출 관리에서 불러오세요. 증빙은
          승인만 기록하며 실제로 발행하지 않아요.
        </p>
        {!data.rows.some((r) => !filter || r.status === filter) && (
          <p>해당하는 요청이 없어요.</p>
        )}
        {data.rows
          .filter((r) => !filter || r.status === filter)
          .map(({ id, title, status, payload: p, reason }) => (
            <div className="lk-line" key={id}>
              <div className="grow">
                <b>{title}</b> · {p.date} · {p.item}{' '}
                {p.amount
                  ? p.amount.toLocaleString() + '원'
                  : p.kind === 'leave'
                    ? p.days + '일'
                    : ''}
                {reason && <p>반려 사유 · {reason}</p>}
              </div>
              <span className="tag">
                {status === 'PENDING'
                  ? '대기'
                  : status === 'EXECUTED'
                    ? '승인'
                    : '반려'}
              </span>
              {status === 'EXECUTED' && p.kind === 'purchase' && (
                <Link href="/exp">지출 관리 ›</Link>
              )}
              {data.boss && write && status === 'PENDING' && (
                <>
                  <button
                    className="btn"
                    disabled={busy}
                    onClick={() => {
                      const reason = prompt('반려 사유');
                      if (reason !== null)
                        void submit(path + '/' + id + '/decision', {
                          approved: false,
                          reason,
                        }, '반려했어요.');
                    }}
                  >
                    반려
                  </button>
                  <button
                    className="btn acc"
                    disabled={busy}
                    onClick={() => {
                      if (confirm(title + ' 요청을 승인할까요?'))
                        void submit(path + '/' + id + '/decision', {
                          approved: true,
                        }, '승인했어요.');
                    }}
                  >
                    승인
                  </button>
                </>
              )}
            </div>
          ))}
      </Card>
    </div>
  );
}
