'use client';

import { useCallback, useEffect, useState } from 'react';
import { Card, Empty, Kpi, toast } from '@the-besir/ui';
import { api, useMe } from '@the-besir/web/client';
import { mdt } from '@/components/interior';

interface Stat {
  date: string;
  visitorReviews: number | null;
  blogReviews: number | null;
  rating: number | null;
}
interface Place {
  placeId: string | null;
  agentSeenAt: string | null;
  collector: boolean;
  last: {
    status: string;
    createdAt: string;
    finishedAt: string | null;
    error: string | null;
  } | null;
  stats: Stat[];
}

const JOB_STATE: Record<string, string> = {
  QUEUED: '맥미니 기다리는 중',
  LEASED: '맥미니가 읽는 중',
  RUNNING: '맥미니가 읽는 중',
  DONE: '완료',
  FAILED: '실패',
  CANCELED: '취소',
};
const n = (v: number | null | undefined) =>
  v == null ? '–' : v.toLocaleString('ko-KR');
/** days 전(그날 또는 그 전 가장 가까운 기록)과 비교한 증가 */
function gain(
  stats: Stat[],
  key: 'visitorReviews' | 'blogReviews',
  days: number,
) {
  const now = stats[0]?.[key];
  if (now == null) return null;
  const cut = new Date(
    Date.parse(`${stats[0].date}T00:00:00Z`) - days * 86_400_000,
  )
    .toISOString()
    .slice(0, 10);
  const old = stats.find((s) => s.date <= cut && s[key] != null)?.[key];
  return old == null ? null : now - old;
}
const sign = (v: number | null) => (v == null ? '' : v > 0 ? `+${v}` : `${v}`);

/** 네이버 플레이스: 맥미니 수집기가 하루 한 번 읽어 오는 리뷰 수 · 별점 기록 */
export default function NaverPage() {
  const { me } = useMe();
  const canWrite = me?.access.naver === 'WRITE';
  const [p, setP] = useState<Place | null>(null);
  const [place, setPlace] = useState('');

  const reload = useCallback(() => {
    api<Place>('place')
      .then((x) => {
        setP(x);
        setPlace(x.placeId ?? '');
      })
      .catch((e: Error) => toast(e.message));
  }, []);
  useEffect(reload, [reload]);

  const save = async () => {
    try {
      const x = await api<Place>('place/settings', {
        method: 'PUT',
        body: { place },
      });
      setP(x);
      setPlace(x.placeId ?? '');
      toast(
        x.placeId
          ? `플레이스 ${x.placeId} 로 저장했어요.`
          : '플레이스 번호를 지웠어요.',
      );
    } catch (e) {
      toast((e as Error).message);
    }
  };
  const collect = async () => {
    try {
      setP(await api<Place>('place/collect', { method: 'POST' }));
      toast('맥미니 수집기에 맡겼어요. 몇 분 안에 들어와요.');
    } catch (e) {
      toast((e as Error).message);
    }
  };

  if (!p)
    return (
      <Card title="네이버 플레이스">
        <Empty>불러오는 중…</Empty>
      </Card>
    );
  const latest = p.stats[0];
  const offline =
    !p.agentSeenAt || Date.now() - Date.parse(p.agentSeenAt) > 3_600_000;

  return (
    <div className="col" style={{ gap: 14 }}>
      <Card
        title="플레이스"
        right={
          p.placeId && (
            <a
              className="btn sm ghost"
              href={`https://m.place.naver.com/place/${p.placeId}/home`}
              target="_blank"
              rel="noreferrer"
            >
              플레이스 열기
            </a>
          )
        }
      >
        <div className="row wrap" style={{ gap: 8, alignItems: 'center' }}>
          <input
            value={place}
            onChange={(e) => setPlace(e.target.value)}
            placeholder="플레이스 번호 또는 네이버 지도에서 연 업체 주소"
            style={{ flex: 1, minWidth: 260 }}
            readOnly={!canWrite}
          />
          {canWrite && (
            <>
              <button className="btn sm" onClick={() => void save()}>
                저장
              </button>
              <button
                className="btn sm acc"
                disabled={!p.placeId}
                onClick={() => void collect()}
              >
                지금 모으기
              </button>
            </>
          )}
        </div>
        <div className="xs mut" style={{ marginTop: 8 }}>
          {!p.collector
            ? '서버에 수집기 키(COLLECTOR_TOKEN)가 없어서 아직 모을 수 없어요. 연결 화면을 봐 주세요.'
            : offline
              ? `맥미니 수집기 연락이 ${p.agentSeenAt ? `${mdt(p.agentSeenAt)} 뒤로 ` : ''}없어요. 맡긴 일은 수집기가 켜지면 처리돼요.`
              : `맥미니 수집기 연결됨 (마지막 연락 ${mdt(p.agentSeenAt)})`}
          {p.last && (
            <>
              {' '}
              · 마지막 요청 {mdt(p.last.createdAt)}{' '}
              <b>{JOB_STATE[p.last.status] ?? p.last.status}</b>
              {p.last.status === 'FAILED' && p.last.error
                ? ` (${p.last.error})`
                : ''}
            </>
          )}
        </div>
      </Card>

      <div className="grid g3">
        <Kpi
          label="방문자 리뷰"
          value={n(latest?.visitorReviews)}
          sub={`7일 ${sign(gain(p.stats, 'visitorReviews', 7)) || '–'} · 30일 ${sign(gain(p.stats, 'visitorReviews', 30)) || '–'}`}
        />
        <Kpi
          label="블로그 리뷰"
          value={n(latest?.blogReviews)}
          sub={`7일 ${sign(gain(p.stats, 'blogReviews', 7)) || '–'} · 30일 ${sign(gain(p.stats, 'blogReviews', 30)) || '–'}`}
        />
        <Kpi
          label="별점"
          value={latest?.rating != null ? latest.rating.toFixed(2) : '–'}
          sub={latest ? `${latest.date} 기준` : '아직 기록이 없어요'}
        />
      </div>

      <Card title="하루 기록">
        {p.stats.length === 0 ? (
          <Empty>
            아직 기록이 없어요.
            <br />
            플레이스 번호를 넣으면 매일 08:00에 맥미니 수집기가 읽어 와요(루틴
            &lsquo;플레이스 리뷰 수 · 별점 모으기&rsquo;).
          </Empty>
        ) : (
          <table>
            <thead>
              <tr>
                <th>날짜</th>
                <th style={{ textAlign: 'right' }}>방문자 리뷰</th>
                <th style={{ textAlign: 'right' }}>블로그 리뷰</th>
                <th style={{ textAlign: 'right' }}>별점</th>
              </tr>
            </thead>
            <tbody>
              {p.stats.slice(0, 30).map((s, i) => {
                const prev = p.stats[i + 1];
                const d = (k: 'visitorReviews' | 'blogReviews') =>
                  s[k] != null && prev?.[k] != null && s[k] !== prev[k] ? (
                    <span className="xs mut"> ({sign(s[k]! - prev[k]!)})</span>
                  ) : null;
                return (
                  <tr key={s.date}>
                    <td>{s.date}</td>
                    <td style={{ textAlign: 'right' }}>
                      {n(s.visitorReviews)}
                      {d('visitorReviews')}
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      {n(s.blogReviews)}
                      {d('blogReviews')}
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      {s.rating != null ? s.rating.toFixed(2) : '–'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        <div className="note" style={{ marginTop: 12 }}>
          공개된 플레이스 화면을 읽어서 로그인은 필요 없어요. 숫자를 못 읽은
          날은 &lsquo;–&rsquo;로 남겨요. 순위 · 광고 성과 · 리뷰 답글은 광고
          계정 · 스마트플레이스 연결 뒤에 붙여요.
        </div>
      </Card>
    </div>
  );
}
