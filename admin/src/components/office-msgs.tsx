'use client';

import { useCallback, useEffect, useState } from 'react';
import { MSG_STATUS, type MsgStatusKey } from '@the-besir/shared';
import { Icon, toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { addMonths, todayIso } from './office-lib';

/** 끝 글자 받침에 따라 을 · 를 */
const eulReul = (w: string) => {
  const c = w.trim().charCodeAt(w.trim().length - 1) - 0xac00;
  return c >= 0 && c < 11172 && c % 28 ? '을' : '를';
};

interface Row {
  id: string;
  kind: string;
  label: string;
  projectId: string | null;
  projectName: string | null;
  toName: string;
  toMask: string;
  text: string;
  status: MsgStatusKey;
  manual: boolean;
  note: string | null;
  byName: string | null;
  createdAt: string;
}
interface Kind {
  kind: string;
  label: string;
  where: string;
  to: string;
  auto: boolean;
  count: number;
  on: boolean;
}
interface Msgs {
  month: string;
  ready: boolean;
  canEdit: boolean;
  quota: { limit: number; used: number };
  counts: { all: number; sent: number; failed: number; waiting: number };
  history: Row[];
  kinds: Kind[];
}
type Stat = 'all' | 'sent' | 'waiting' | 'failed';
const statOf = (s: MsgStatusKey): Stat | null => (s === 'SENT' ? 'sent' : s === 'FAILED' ? 'failed' : s === 'PENDING' || s === 'APPROVED' ? 'waiting' : null);
const TONE: Record<MsgStatusKey, string> = { PENDING: 'yel', APPROVED: 'blu', SENT: 'grn', FAILED: 'red', REJECTED: '' };

/** 알림톡 · 문자: 달마다 보낸 기록과, 종류별 켜고 끄기. 보내기는 각 화면에서 초안을 확인하고 바로 보낸다 */
export function OfficeMsgs() {
  const [month, setMonth] = useState(todayIso().slice(0, 7));
  const [tab, setTab] = useState<'history' | 'kinds'>('history');
  const [data, setData] = useState<Msgs | null>(null);
  const [kind, setKind] = useState('');
  const [pid, setPid] = useState('');
  const [stat, setStat] = useState<Stat>('all');
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(() => {
    api<Msgs>(`office/msgs?month=${month}`)
      .then(setData)
      .catch((e: Error) => toast(e.message));
  }, [month]);
  useEffect(load, [load]);

  const step = (n: number) => setMonth(addMonths(`${month}-01`, n).slice(0, 7));
  const rows = (data?.history ?? []).filter((r) => (!kind || r.kind === kind) && (!pid || r.projectId === pid) && (stat === 'all' || statOf(r.status) === stat));
  const sites = [...new Map((data?.history ?? []).filter((r) => r.projectId).map((r) => [r.projectId!, r.projectName ?? ''])).entries()];

  const toggle = async (k: Kind) => {
    try {
      await api(`office/msgs/kinds/${k.kind}`, { method: 'PUT', body: { on: !k.on } });
      setData((d) => d && { ...d, kinds: d.kinds.map((x) => (x.kind === k.kind ? { ...x, on: !k.on } : x)) });
      toast(`${k.label}${eulReul(k.label)} ${k.on ? '껐어요. 이 종류는 보낼 수 없어요.' : '켰어요.'}`);
    } catch (e) {
      toast((e as Error).message);
    }
  };

  return (
    <div className="lk-of-msgs">
      <div className="lk-of-head">
        <div>
          <h2>알림톡 · 문자</h2>
          <p className="sm mut">고객 · 작업팀에게 나간 안내를 한 곳에서 봐요. 보내기는 각 화면에서 문구를 확인하고 바로 보내요.</p>
        </div>
      </div>

      {data && (
        <div className="lk-of-mtop">
          {(
            [
              ['all', '전체'],
              ['sent', '보냄'],
              ['waiting', '승인 기다림'],
              ['failed', '실패'],
            ] as const
          ).map(([k, l]) => (
            <button
              key={k}
              type="button"
              className={`${k === 'failed' && data.counts.failed ? 'bad' : ''} ${tab === 'history' && stat === k ? 'on' : ''}`}
              aria-pressed={tab === 'history' && stat === k}
              onClick={() => {
                setTab('history');
                setStat(k);
              }}
            >
              <span>
                {k === 'sent' && <Icon name="check" size={14} />}
                {l}
              </span>
              <b>{data.counts[k]}</b>건
            </button>
          ))}
          <div title="실제로 나간 것만 세요. 실패한 건은 빠져요. 한도는 문자 요금제를 정하기 전이라 임시로 둔 값이에요">
            <span>이번 달 남은 발송</span>
            <b>{Math.max(0, data.quota.limit - data.quota.used)}</b>/ {data.quota.limit}건 <i>임시 한도 · 나간 것만 셈</i>
          </div>
        </div>
      )}
      {data && !data.ready && <p className="note">이 서버에는 문자 서비스(솔라피) 키가 아직 없어요. 지금은 보낼 수 없고, 직접 보낸 뒤 &lsquo;직접 보냈어요&rsquo;로 남긴 기록만 쌓여요.</p>}
      {data?.ready && <p className="sm mut">카카오가 검수한 안내는 알림톡으로, 나머지는 문자로 나가요. 팀원 초대 · 협력팀 일정 링크는 그 화면에서 바로 나가고 여기 기록만 남아요.</p>}

      <div className="tabs">
        <button className={`tab ${tab === 'history' ? 'on' : ''}`} onClick={() => setTab('history')}>
          보낸 기록
        </button>
        <button className={`tab ${tab === 'kinds' ? 'on' : ''}`} onClick={() => setTab('kinds')}>
          안내 종류<span className="c">{data?.kinds.length ?? 0}</span>
        </button>
      </div>

      {!data ? (
        <p className="empty">불러오고 있어요</p>
      ) : tab === 'history' ? (
        <>
          <div className="lk-of-bar wrap">
            <div className="nav">
              <button type="button" className="btn sm ghost" aria-label="이전 달" onClick={() => step(-1)}>
                <Icon name="chevL" size={16} />
              </button>
              <b>
                {month.slice(0, 4)}. {Number(month.slice(5))}
              </b>
              <button type="button" className="btn sm ghost" aria-label="다음 달" onClick={() => step(1)}>
                <Icon name="chevR" size={16} />
              </button>
            </div>
            <span className="grow" />
            <select className="pick" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="종류">
              <option value="">종류 전체</option>
              {data.kinds.map((k) => (
                <option key={k.kind} value={k.kind}>
                  {k.label}
                </option>
              ))}
            </select>
            <select className="pick" value={pid} onChange={(e) => setPid(e.target.value)} aria-label="현장">
              <option value="">현장 전체</option>
              {sites.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </div>
          {rows.length ? (
            <div className="hist">
              {rows.map((r) => (
                <article key={r.id} className={open === r.id ? 'open' : ''}>
                  <button type="button" className="hd" aria-expanded={open === r.id} onClick={() => setOpen(open === r.id ? null : r.id)}>
                    <span className="when">{new Date(r.createdAt).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span>
                    <span className="b">
                      <b>{r.label}</b>
                      <span className="xs mut">
                        {r.toName} ({r.toMask}){r.projectName ? ` · ${r.projectName}` : ''} · {r.byName ?? ''}
                      </span>
                    </span>
                    <span className={`tag ${TONE[r.status]}`}>{r.manual ? '직접 보냄' : MSG_STATUS[r.status]}</span>
                    <Icon name="chevD" size={16} className={open === r.id ? 'flip' : ''} />
                  </button>
                  {open === r.id && (
                    <div className="tx">
                      <pre>{r.text}</pre>
                      {r.note && <p className="xs lk-of-bad">{r.note}</p>}
                    </div>
                  )}
                </article>
              ))}
            </div>
          ) : (
            <div className="empty">
              <p>{data.history.length ? '조건에 맞는 기록이 없어요.' : '이 달에는 보낸 안내가 없어요.'}</p>
              <button type="button" className="btn sm" onClick={() => setTab('kinds')}>
                어디서 보낼 수 있는지 보기
                <Icon name="arrowR" size={14} />
              </button>
            </div>
          )}
        </>
      ) : (
        <>
          <p className="sm mut">지금 보낼 수 있는 안내 {data.kinds.length}종이에요. 끄면 그 종류는 초안을 만들어도 보낼 수 없어요.{!data.canEdit && ' 켜고 끄기는 대표 · 총괄만 할 수 있어요.'}</p>
          <div className="kinds">
            {data.kinds.map((k) => (
              <div key={k.kind} className={k.on ? '' : 'off'}>
                <div className="b">
                  <b>{k.label}</b>
                  <span className="xs mut">
                    {k.where}에서 보내요{k.auto ? ' · 현장에서 자동 안내를 켜면 초안이 저절로 올라와요' : ''}
                  </span>
                </div>
                <span className="tag">{k.to}</span>
                <span className="sm cnt">이 달 {k.count}건</span>
                <button type="button" className={`lk-of-sw ${k.on ? 'on' : ''}`} role="switch" aria-checked={k.on} aria-label={`${k.label} 켜고 끄기`} disabled={!data.canEdit} onClick={() => void toggle(k)}>
                  <i />
                  {k.on ? '켜짐' : '꺼짐'}
                </button>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
