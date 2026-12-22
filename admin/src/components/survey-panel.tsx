'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { SURVEY_LOW, SURVEY_SCORE_LABEL, SURVEY_STATUS } from '@the-besir/shared';
import { Empty, Kpi, toast } from '@the-besir/ui';
import { api, useMe } from '@the-besir/web/client';
import { md } from './interior';
import { MessageButton } from './message';

interface Row {
  id: string;
  status: 'OPEN' | 'DONE';
  score: number | null;
  trades: { trade: string; score: number }[];
  good: string | null;
  improve: string | null;
  answeredAt: string | null;
  reviewAt: string | null;
  followNeeded: boolean;
  followAt: string | null;
  followNote: string | null;
  sent: boolean;
  createdAt: string;
  project: { id: string; name: string; completedOn: string | null; manager: string | null };
}
interface Data {
  stats: { total: number; answered: number; avg: number | null; reviews: number; follow: number; trades: { trade: string; avg: number; n: number }[] };
  rows: Row[];
}

const Stars = ({ n }: { n: number }) => (
  <span style={{ color: n <= SURVEY_LOW ? '#d4453b' : '#d99a1e', letterSpacing: 1 }} title={SURVEY_SCORE_LABEL[n]}>
    {'★'.repeat(n)}
    <span style={{ color: 'var(--line)' }}>{'★'.repeat(5 - n)}</span>
  </span>
);

/**
 * A/S 메뉴 '만족도 조사' 탭. 준공하면 현장마다 조사가 열리고, 여기서 손님께 설문 문자를 보낸다.
 * 3점 이하는 맨 위 '후속 연락'에 남고, 연락한 내용을 적으면 닫힌다. 4점 이상은 손님에게 리뷰 쓰기가 안내된다.
 */
export function SurveyPanel() {
  const { me } = useMe();
  const canWrite = me?.access.as === 'WRITE';
  const [d, setD] = useState<Data | null>(null);
  const [missing, setMissing] = useState<{ id: string; name: string }[]>([]);
  const [follow, setFollow] = useState<Row | null>(null);
  const [note, setNote] = useState('');

  const load = useCallback(() => {
    api<Data>('surveys')
      .then(setD)
      .catch((e: Error) => toast(e.message));
    api<{ id: string; name: string }[]>('surveys/missing')
      .then(setMissing)
      .catch(() => setMissing([]));
  }, []);
  useEffect(load, [load]);

  const open = async (projectId: string) => {
    try {
      await api('surveys', { method: 'POST', body: { projectId } });
      toast('만족도 조사를 열었어요. 손님께 설문 문자를 보내 주세요.');
      load();
    } catch (e) {
      toast((e as Error).message);
    }
  };
  const saveFollow = async () => {
    if (!follow) return;
    try {
      await api(`surveys/${follow.id}/follow`, { method: 'POST', body: { note } });
      toast('후속 연락을 기록했어요.');
      setFollow(null);
      setNote('');
      load();
    } catch (e) {
      toast((e as Error).message);
    }
  };

  if (!d) return <Empty>불러오는 중…</Empty>;
  const s = d.stats;
  const low = d.rows.filter((r) => r.followNeeded);
  const rest = d.rows.filter((r) => !r.followNeeded);

  return (
    <div className="col" style={{ gap: 12 }}>
      <div className="grid g4">
        <Kpi label="평균 만족도" value={s.avg != null ? `${s.avg}점` : '–'} sub={`5점 만점 · 응답 ${s.answered}건`} />
        <Kpi label="응답률" value={s.total ? `${Math.round((s.answered / s.total) * 100)}%` : '–'} sub={`조사 ${s.total}건`} />
        <Kpi label="리뷰 쓰기 누름" value={`${s.reviews}건`} sub="4점 이상 손님에게 안내" />
        <Kpi label="후속 연락" value={`${s.follow}건`} sub={`${SURVEY_LOW}점 이하 · 연락 기다림`} />
      </div>

      {s.trades.length > 0 && (
        <div className="card row wrap" style={{ gap: 8 }}>
          <span className="b sm">공종별 평균</span>
          {s.trades.map((t) => (
            <span key={t.trade} className={`tag ${t.avg <= SURVEY_LOW ? 'red' : t.avg < 4.5 ? 'yel' : 'grn'}`}>
              {t.trade} {t.avg} ({t.n})
            </span>
          ))}
        </div>
      )}

      {low.length > 0 && (
        <div className="card col" style={{ gap: 8, borderColor: '#d4453b' }}>
          <span className="b sm red">후속 연락 {low.length}건 · 낮은 점수를 준 손님께 먼저 연락해 주세요</span>
          {low.map((r) => (
            <Item key={r.id} r={r} canWrite={canWrite} onFollow={() => setFollow(r)} onChanged={load} />
          ))}
        </div>
      )}

      {canWrite && missing.length > 0 && (
        <div className="card row wrap" style={{ gap: 6 }}>
          <span className="sm mut">준공했는데 조사가 없는 현장</span>
          {missing.slice(0, 12).map((p) => (
            <button key={p.id} className="btn sm ghost" onClick={() => open(p.id)}>
              + {p.name}
            </button>
          ))}
        </div>
      )}

      <div className="card col" style={{ gap: 8 }}>
        {rest.length === 0 ? (
          <Empty>아직 만족도 조사가 없어요. 준공 확인을 하면 저절로 열려요.</Empty>
        ) : (
          rest.map((r) => <Item key={r.id} r={r} canWrite={canWrite} onFollow={() => setFollow(r)} onChanged={load} />)
        )}
      </div>

      {follow && (
        <div className="modal show" style={{ zIndex: 150, paddingTop: 72 }} onMouseDown={(e) => e.target === e.currentTarget && setFollow(null)}>
          <div className="box col" style={{ gap: 10, width: 'min(520px, 96vw)' }}>
            <h2 style={{ margin: 0 }}>후속 연락 기록</h2>
            <div className="sm mut">
              {follow.project.name} · {follow.score}점{follow.improve ? ` · "${follow.improve}"` : ''}
            </div>
            <textarea rows={3} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder="예: 통화함. 다음 주 화요일 실리콘 재시공 방문 약속 (A/S 접수함)" />
            <div className="row" style={{ gap: 8 }}>
              <span className="grow" />
              <button className="btn ghost" onClick={() => setFollow(null)}>
                닫기
              </button>
              <button className="btn acc" onClick={saveFollow}>
                연락 마침
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Item({ r, canWrite, onFollow, onChanged }: { r: Row; canWrite: boolean; onFollow: () => void; onChanged: () => void }) {
  const remove = async () => {
    if (!confirm(`${r.project.name} 만족도 조사를 지울까요?`)) return;
    try {
      await api(`surveys/${r.id}`, { method: 'DELETE' });
      onChanged();
    } catch (e) {
      toast((e as Error).message);
    }
  };
  return (
    <div className="row wrap" style={{ gap: 10, padding: '8px 0', borderBottom: '1px solid var(--line)', alignItems: 'flex-start' }}>
      <div className="col" style={{ gap: 2, minWidth: 200 }}>
        <Link href={`/proj/${r.project.id}`} className="b">
          {r.project.name}
        </Link>
        <span className="xs mut">
          준공 {r.project.completedOn ? md(r.project.completedOn) : '–'}
          {r.project.manager ? ` · 담당 ${r.project.manager}` : ''}
        </span>
      </div>
      <div className="col grow" style={{ gap: 4, minWidth: 240 }}>
        {r.status === 'DONE' && r.score != null ? (
          <>
            <span className="sm">
              <Stars n={r.score} /> <b>{r.score}점</b> <span className="mut xs">{SURVEY_SCORE_LABEL[r.score]} · {md(r.answeredAt)}</span>
              {r.reviewAt && <span className="tag grn" style={{ marginLeft: 6 }}>리뷰 쓰기 누름</span>}
            </span>
            {r.trades.length > 0 && (
              <span className="row wrap xs" style={{ gap: 4 }}>
                {r.trades.map((t) => (
                  <span key={t.trade} className={`tag ${t.score <= SURVEY_LOW ? 'red' : ''}`}>
                    {t.trade} {t.score}
                  </span>
                ))}
              </span>
            )}
            {r.good && <span className="sm">👍 {r.good}</span>}
            {r.improve && <span className="sm red">✎ {r.improve}</span>}
            {r.followAt && (
              <span className="xs mut">
                후속 연락 {md(r.followAt)} · {r.followNote}
              </span>
            )}
          </>
        ) : (
          <span className="sm mut">
            <span className="tag yel">{SURVEY_STATUS.OPEN}</span> {r.sent ? '설문 문자 보냄' : '아직 설문 문자를 안 보냈어요'}
          </span>
        )}
      </div>
      {canWrite && (
        <div className="row" style={{ gap: 6 }}>
          {r.status === 'OPEN' && (
            <>
              <MessageButton kind="survey.link" refId={r.id} label={r.sent ? '다시 보내기' : '설문 문자'} className="btn sm acc" onClose={onChanged} />
              <button className="btn sm ghost dan" onClick={remove}>
                지우기
              </button>
            </>
          )}
          {r.followNeeded && (
            <button className="btn sm acc" onClick={onFollow}>
              연락 기록
            </button>
          )}
        </div>
      )}
    </div>
  );
}
