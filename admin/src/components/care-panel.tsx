'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { CARE_KINDS, MSG_STATUS, type CareKind, type MsgStatusKey } from '@the-besir/shared';
import { Empty, Kpi, toast } from '@the-besir/ui';
import { api, useMe } from '@the-besir/web/client';
import { md } from './interior';
import { MessageButton } from './message';

interface CareItem {
  id: string;
  kind: CareKind;
  label: string;
  dueOn: string;
  until: string | null;
  status: 'OPEN' | 'DONE' | 'SKIPPED';
  overdue: boolean;
  note: string | null;
  doneAt: string | null;
  doneByName: string | null;
  message: MsgStatusKey | null;
  project: { id: string; name: string; address: string; customer: string | null; completedOn: string | null; managerName: string | null };
}
interface CareList {
  today: string;
  due: CareItem[];
  later: CareItem[];
  done: CareItem[];
}

const ymd = (v: string | null) => (v ? `${v.slice(2, 4)}.${Number(v.slice(5, 7))}.${Number(v.slice(8, 10))}` : '–');
const TONE: Record<CareKind, string> = { 'call.1m': 'blu', 'visit.1y': 'yel', 'end.2y': 'red' };

/**
 * A/S 메뉴 '사후 관리' 탭: 준공한 현장에 연락할 때(한 달 안부 · 1년 점검 제안 · 2년 보증 만료 안내).
 * 30일 안에 할 일과 지난 일을 위에, 나중 할 일을 아래에. 안내 문자를 보내면 저절로 완료된다.
 */
export function CarePanel() {
  const { me } = useMe();
  const canWrite = me?.access.as === 'WRITE';
  const [l, setL] = useState<CareList | null>(null);
  const [noting, setNoting] = useState<{ id: string; status: 'DONE' | 'SKIPPED' } | null>(null);
  const [note, setNote] = useState('');
  const [showLater, setShowLater] = useState(false);

  const load = useCallback(() => {
    api<CareList>('care')
      .then(setL)
      .catch((e: Error) => toast(e.message));
  }, []);
  useEffect(load, [load]);

  const set = async (id: string, status: 'OPEN' | 'DONE' | 'SKIPPED', n?: string) => {
    try {
      setL(await api<CareList>(`care/${id}/status`, { method: 'POST', body: { status, note: n || undefined } }));
      toast(status === 'OPEN' ? '다시 할 일로 돌렸어요.' : status === 'DONE' ? '끝냈어요.' : '건너뛰었어요.');
      setNoting(null);
    } catch (e) {
      toast((e as Error).message);
    }
  };

  if (!l) return <Empty>불러오는 중…</Empty>;
  const overdue = l.due.filter((x) => x.overdue).length;

  const row = (x: CareItem) => (
    <tr key={x.id}>
      <td style={{ whiteSpace: 'nowrap' }}>
        <b style={{ color: x.overdue ? 'var(--red)' : undefined }}>{ymd(x.dueOn)}</b>
        {x.overdue && <div className="xs" style={{ color: 'var(--red)' }}>지남</div>}
      </td>
      <td>
        <span className={`tag ${TONE[x.kind]}`}>{x.label}</span>
        {x.until && <div className="xs mut">보증 {ymd(x.until)}까지</div>}
      </td>
      <td>
        <Link href={`/proj/${x.project.id}`} className="b">
          {x.project.name}
        </Link>
        <div className="xs mut">
          {x.project.customer ? `${x.project.customer}님 · ` : ''}준공 {ymd(x.project.completedOn)}
          {x.project.managerName ? ` · 담당 ${x.project.managerName}` : ''}
        </div>
      </td>
      <td>
        {x.status === 'OPEN' ? (
          x.message ? (
            <span className="xs mut">문자 {MSG_STATUS[x.message]}</span>
          ) : null
        ) : (
          <span className="xs mut">
            {x.status === 'DONE' ? '완료' : '건너뜀'} {x.doneAt ? md(x.doneAt) : ''} {x.doneByName ?? ''}
            {x.note ? ` · ${x.note}` : ''}
          </span>
        )}
      </td>
      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
        {canWrite && x.status === 'OPEN' && noting?.id !== x.id && (
          <>
            <MessageButton kind="care.notice" refId={x.id} label="안내 문자" className="btn sm" onClose={load} />{' '}
            <button
              className="btn sm ghost"
              onClick={() => {
                setNote('');
                setNoting({ id: x.id, status: 'DONE' });
              }}
            >
              연락함
            </button>
            <button
              className="btn sm ghost"
              onClick={() => {
                setNote('');
                setNoting({ id: x.id, status: 'SKIPPED' });
              }}
            >
              건너뛰기
            </button>
          </>
        )}
        {noting?.id === x.id && (
          <span className="row" style={{ gap: 4, flexWrap: 'nowrap', justifyContent: 'flex-end' }}>
            <input
              autoFocus
              value={note}
              maxLength={200}
              onChange={(e) => setNote(e.target.value)}
              placeholder={noting.status === 'DONE' ? '예: 통화함, 1/15 점검 방문 잡음' : '예: 손님이 연락 원치 않음'}
              style={{ width: 230 }}
            />
            <button className="btn sm acc" onClick={() => set(x.id, noting.status, note)}>
              {noting.status === 'DONE' ? '완료' : '건너뛰기'}
            </button>
            <button className="btn sm ghost" onClick={() => setNoting(null)}>
              취소
            </button>
          </span>
        )}
        {canWrite && x.status !== 'OPEN' && (
          <button className="btn sm ghost" onClick={() => set(x.id, 'OPEN')}>
            되돌리기
          </button>
        )}
      </td>
    </tr>
  );

  const table = (items: CareItem[]) => (
    <div style={{ overflowX: 'auto' }}>
      <table>
        <thead>
          <tr>
            <th style={{ width: 70 }}>연락할 날</th>
            <th style={{ width: 170 }}>할 일</th>
            <th>현장</th>
            <th>기록</th>
            <th />
          </tr>
        </thead>
        <tbody>{items.map(row)}</tbody>
      </table>
    </div>
  );

  return (
    <div className="col" style={{ gap: 14 }}>
      <div className="grid g3">
        <Kpi label="30일 안에 연락" value={`${l.due.length}건`} sub={overdue ? `지난 것 ${overdue}건` : '지난 것 없음'} />
        <Kpi label="나중 연락" value={`${l.later.length}건`} sub="준공한 현장의 남은 일정" />
        <Kpi label="최근 30일 끝냄" value={`${l.done.length}건`} />
      </div>
      <div className="card col" style={{ gap: 10 }}>
        <div className="row">
          <span className="b">연락할 때가 된 현장</span>
          <span className="grow" />
          <span className="xs mut">매일 09:30 루틴이 현장 담당 · A/S 담당에게 알려요</span>
        </div>
        {l.due.length ? table(l.due) : <Empty>30일 안에 연락할 현장이 없어요.</Empty>}
        <div className="xs mut">
          {Object.values(CARE_KINDS)
            .map((k) => `${k.label}: ${k.desc}`)
            .join(' · ')}
        </div>
      </div>
      {l.later.length > 0 && (
        <div className="card col" style={{ gap: 10 }}>
          <div className="row">
            <span className="b">나중 연락 {l.later.length}건</span>
            <span className="grow" />
            <button className="btn sm ghost" onClick={() => setShowLater((x) => !x)}>
              {showLater ? '접기' : '펼치기'}
            </button>
          </div>
          {showLater && table(l.later)}
        </div>
      )}
      {l.done.length > 0 && (
        <div className="card col" style={{ gap: 10 }}>
          <span className="b">최근 끝낸 연락</span>
          {table(l.done)}
        </div>
      )}
    </div>
  );
}
