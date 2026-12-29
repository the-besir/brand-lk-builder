'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { ACCOUNT_STATUS } from '@the-besir/shared';
import { Card, Empty, toast } from '@the-besir/ui';
import { api, useMe } from '@the-besir/web/client';
import { openConsult } from '@/components/consult-open';
import { mdt, won } from '@/components/interior';

interface Item {
  ref: string | null;
  fetchedAt: string;
  merged: boolean;
  lead: {
    id: string;
    name: string;
    status: string;
    statusLabel: string;
    receivedAt: string;
    areaPyeong: number | null;
    budget: number | null;
    address: string;
    hasPhone: boolean;
    manager: string | null;
  };
}
interface Overview {
  account: { status: string; username: string | null; message: string | null; checkedAt: string | null; hasLogin: boolean };
  collector: boolean;
  pending: boolean;
  last: { ok: boolean; at: string | null; error: string | null; found: number | null } | null;
  lastOkAt: string | null;
  month: number;
  items: Item[];
}

const TONE: Record<string, string> = { connected: 'grn', checking: 'blu', login_failed: 'red', expired: 'red', revoked: 'red', not_set: '' };

/**
 * 오늘의집 (메뉴 ohou): 맥미니 수집기가 시공 파트너센터에서 3분마다(08~22시) 가져온 상담 신청.
 * 신청은 문의 · 상담에 '오늘의집' 채널 문의로 들어가고, 여기서는 가져온 것만 모아 보고 바로 상담 창을 연다.
 */
export default function OhouPage() {
  const { me } = useMe();
  const canWrite = me?.access.ohou === 'WRITE';
  const [d, setD] = useState<Overview | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    api<Overview>('ohou')
      .then(setD)
      .catch((e: Error) => toast(e.message));
  }, []);
  useEffect(() => {
    load();
    // 가져오는 중이면 자주, 아니면 1분마다 새로
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, [load]);
  useEffect(() => {
    if (!d?.pending) return;
    const t = setTimeout(load, 8_000);
    return () => clearTimeout(t);
  }, [d, load]);

  const fetchNow = async () => {
    setBusy(true);
    try {
      const r = await api<{ queued: boolean }>('ohou/fetch', { method: 'POST' });
      toast(r.queued ? '맥미니 수집기에 맡겼어요. 1분 안팎이면 들어와요.' : '이미 가져오는 중이에요.');
      load();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!d) return <Empty>불러오는 중</Empty>;
  const a = d.account;
  const ready = a.hasLogin ? a.status !== 'login_failed' : a.status === 'connected';

  return (
    <div className="col" style={{ gap: 14 }}>
      <Card
        title="상담 신청 가져오기"
        right={
          canWrite && ready ? (
            <button className="btn sm" disabled={busy || d.pending} onClick={() => void fetchNow()}>
              {d.pending ? '가져오는 중' : '지금 가져오기'}
            </button>
          ) : null
        }
      >
        <div className="row wrap" style={{ gap: 8, alignItems: 'center' }}>
          <span className={`tag ${TONE[a.status] ?? ''}`}>{ACCOUNT_STATUS[a.status as keyof typeof ACCOUNT_STATUS] ?? a.status}</span>
          {a.username && <b className="sm">{a.username}</b>}
          <span className="sm mut">
            {ready ? '시공 파트너센터의 상담 신청을 3분마다(08~22시) 가져와요' : '연결 화면에서 오늘의집 아이디 · 비밀번호를 넣어 주세요'}
          </span>
        </div>
        <div className="sm mut" style={{ marginTop: 8, lineHeight: 1.7 }}>
          {d.last ? (
            <>
              마지막 확인 {mdt(d.last.at)} · {d.last.ok ? `${d.last.found ?? 0}건 확인` : <span style={{ color: 'var(--red, #c62828)' }}>실패: {d.last.error ?? '알 수 없음'}</span>}
              {!d.last.ok && d.lastOkAt ? ` · 마지막 성공 ${mdt(d.lastOkAt)}` : ''}
            </>
          ) : (
            '아직 가져온 적이 없어요'
          )}
          {' · '}이번 달 {d.month}건
          {!d.collector && ' · 서버에 수집기 키(COLLECTOR_TOKEN)가 없어 가져오지 않아요'}
        </div>
        {a.status === 'login_failed' && (
          <div className="note" style={{ marginTop: 10 }}>
            {a.message ?? '로그인하지 못했어요'}. <Link href="/conn">연결 화면</Link>에서 아이디 · 비밀번호를 다시 넣어 주세요.
          </div>
        )}
      </Card>

      <Card title={`가져온 상담 신청 ${d.items.length ? `${d.items.length}건` : ''}`} right={<Link className="btn sm ghost" href="/lead">문의 · 상담에서 보기</Link>}>
        <div className="note" style={{ marginBottom: 12 }}>
          가져온 신청은 <b>문의 · 상담</b>에 &lsquo;오늘의집&rsquo; 채널 문의로 들어가고, 대표와 문의 담당에게 알림이 가요. 같은 번호로 60일 안에 다시 신청하면 원래 문의의 상담 기록에 붙어요. 오늘의집이 번호를 가린 신청은 파트너센터에서 수락한 뒤 연락처를 확인해 주세요.
        </div>
        {d.items.length === 0 ? (
          <Empty>아직 가져온 상담 신청이 없어요.</Empty>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table className="lk-mtable">
              <thead>
                <tr>
                  <th>가져온 때</th>
                  <th>손님</th>
                  <th>상태</th>
                  <th>평수 · 예산</th>
                  <th>주소</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {d.items.map((x, i) => (
                  <tr key={`${x.ref}-${i}`}>
                    <td className="sm mut" style={{ whiteSpace: 'nowrap' }}>
                      {mdt(x.fetchedAt)}
                      {x.ref && <div className="xs">신청 #{x.ref}</div>}
                    </td>
                    <td>
                      <b>{x.lead.name}</b>
                      <div className="xs mut">
                        {x.lead.hasPhone ? '연락처 있음' : '연락처 가려짐'}
                        {x.merged ? ' · 기존 문의에 붙임' : ''}
                        {x.lead.manager ? ` · 담당 ${x.lead.manager}` : ''}
                      </div>
                    </td>
                    <td>
                      <span className="tag">{x.lead.statusLabel}</span>
                    </td>
                    <td className="sm">{[x.lead.areaPyeong ? `${x.lead.areaPyeong}평` : '', x.lead.budget ? won(x.lead.budget) : ''].filter(Boolean).join(' · ') || <span className="mut">없음</span>}</td>
                    <td className="sm lk-m-full">{x.lead.address || <span className="mut">없음</span>}</td>
                    <td className="lk-m-end" style={{ textAlign: 'right' }}>
                      <button className="btn sm" onClick={() => openConsult(x.lead.id)}>
                        상담 창 열기
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <p className="sm mut">시공 사례 · 리뷰 관리는 아직 없어요. 지금은 상담 신청만 가져와요.</p>
    </div>
  );
}
