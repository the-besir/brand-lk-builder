'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  ROUTINES,
  ROUTINE_RUN_STATUS,
  type RoutineKey,
} from '@the-besir/shared';
import { Card, Empty, toast } from '@the-besir/ui';
import { api, useMe } from '@the-besir/web/client';
import { mdt } from '@/components/interior';
import { TimeInput } from '@/components/date-field';

interface Run {
  id: string;
  key: RoutineKey;
  trigger: 'cron' | 'manual';
  startedAt: string;
  finishedAt: string | null;
  status: keyof typeof ROUTINE_RUN_STATUS;
  items: number;
  sent: number;
  text: string | null;
  error: string | null;
}
interface Routine {
  key: RoutineKey;
  label: string;
  desc: string;
  at: 'server' | 'macmini';
  time: string;
  enabled: boolean;
  lastRun: Run | null;
}
interface Data {
  scheduler: boolean;
  routines: Routine[];
  runs: Run[];
}

const TONE: Record<Run['status'], string> = {
  running: 'blu',
  ok: 'grn',
  skipped: '',
  failed: 'red',
};
const CLIP = {
  maxWidth: 360,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
} as const;
const LABEL = Object.fromEntries(
  ROUTINES.map((r) => [r.key, r.label]),
) as Record<RoutineKey, string>;

/** 루틴: 매일 정해진 시각에 도는 알림 · 요약. 켜고 끄기, 시각 바꾸기, 지금 돌려 보기, 실행 기록 */
export default function RoutinesPage() {
  const { me } = useMe();
  const canWrite = me?.access.routines === 'WRITE';
  const [d, setD] = useState<Data | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const reload = useCallback(() => {
    api<Data>('routines')
      .then(setD)
      .catch((e: Error) => toast(e.message));
  }, []);
  useEffect(reload, [reload]);

  const patch = async (
    r: Routine,
    body: { enabled?: boolean; time?: string },
  ) => {
    try {
      setD(await api<Data>(`routines/${r.key}`, { method: 'PATCH', body }));
      toast(
        body.time
          ? `${r.label}: 매일 ${body.time}에 돌아요.`
          : body.enabled
            ? `${r.label}을(를) 켰어요.`
            : `${r.label}을(를) 껐어요.`,
      );
    } catch (e) {
      toast((e as Error).message);
    }
  };
  const run = async (r: Routine) => {
    setBusy(r.key);
    try {
      const x = await api<Data>(`routines/${r.key}/run`, { method: 'POST' });
      setD(x);
      const last = x.routines.find((y) => y.key === r.key)?.lastRun;
      toast(
        last?.status === 'failed'
          ? `실패했어요: ${last.error ?? ''}`
          : last?.status === 'skipped'
            ? '보낼 것이 없었어요.'
            : `${last?.sent ?? 0}명에게 알림을 보냈어요.`,
      );
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  if (!d)
    return (
      <Card title="루틴">
        <Empty>불러오는 중…</Empty>
      </Card>
    );
  const server = d.routines.filter((r) => r.at === 'server');
  const mac = d.routines.filter((r) => r.at === 'macmini');

  return (
    <div className="col" style={{ gap: 14 }}>
      <Card
        title="매일 도는 알림 · 요약"
        right={
          <span className={`tag ${d.scheduler ? 'grn' : 'yel'}`}>
            {d.scheduler ? '시계 켜짐' : '이 서버에선 시계 꺼짐'}
          </span>
        }
      >
        <div className="note" style={{ marginBottom: 12 }}>
          정해진 시각(한국 시간)에 하루 한 번 돌고, 결과는 앱 안 알림함으로
          가요. 서버가 그 시각에 꺼져 있었으면 3시간 안에 켜질 때 늦게라도
          돌아요. &lsquo;지금 돌리기&rsquo;는 오늘 정해진 실행과 따로 바로
          돌아요.
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table>
            <thead>
              <tr>
                <th>루틴</th>
                <th>시각</th>
                <th>마지막 실행</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {server.map((r) => (
                <tr
                  key={r.key}
                  style={r.enabled ? undefined : { opacity: 0.55 }}
                >
                  <td>
                    <div className="b">{r.label}</div>
                    <div className="xs mut">{r.desc}</div>
                  </td>
                  <td>
                    {canWrite ? (
                      <TimeInput
                        value={r.time}
                        style={{ width: 128 }}
                        aria-label={`${r.label} 시각`}
                        onChange={(e) =>
                          e.target.value &&
                          e.target.value !== r.time &&
                          void patch(r, { time: e.target.value })
                        }
                      />
                    ) : (
                      r.time
                    )}
                  </td>
                  <td className="sm">
                    {r.lastRun ? (
                      <>
                        <span className={`tag ${TONE[r.lastRun.status]}`}>
                          {ROUTINE_RUN_STATUS[r.lastRun.status]}
                        </span>{' '}
                        {mdt(r.lastRun.startedAt)}
                        <div
                          className="xs mut"
                          style={CLIP}
                          title={r.lastRun.text ?? r.lastRun.error ?? ''}
                        >
                          {r.lastRun.status === 'failed'
                            ? r.lastRun.error
                            : `${r.lastRun.text ?? ''}${r.lastRun.sent ? ` · ${r.lastRun.sent}명` : ''}`}
                        </div>
                      </>
                    ) : (
                      <span className="mut">–</span>
                    )}
                  </td>
                  <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                    {canWrite && (
                      <>
                        <button
                          className="btn sm ghost"
                          disabled={busy === r.key}
                          onClick={() => void run(r)}
                        >
                          {busy === r.key ? '도는 중…' : '지금 돌리기'}
                        </button>{' '}
                        <button
                          className={`btn sm ${r.enabled ? '' : 'acc'}`}
                          onClick={() => void patch(r, { enabled: !r.enabled })}
                        >
                          {r.enabled ? '끄기' : '켜기'}
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="grid g2">
        <Card title="실행 기록">
          {d.runs.length === 0 ? (
            <Empty>아직 돈 적이 없어요.</Empty>
          ) : (
            <table>
              <tbody>
                {d.runs.slice(0, 20).map((x) => (
                  <tr key={x.id}>
                    <td className="sm mut" style={{ whiteSpace: 'nowrap' }}>
                      {mdt(x.startedAt)}
                      <div className="xs">
                        {x.trigger === 'manual' ? '손으로' : '정시'}
                      </div>
                    </td>
                    <td className="sm">
                      <b>{LABEL[x.key] ?? x.key}</b>
                      <div
                        className="xs mut"
                        style={{ ...CLIP, maxWidth: 200 }}
                        title={x.text ?? x.error ?? ''}
                      >
                        {x.status === 'failed'
                          ? x.error
                          : `${x.text ?? ''}${x.sent ? ` · ${x.sent}명` : ''}`}
                      </div>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <span className={`tag ${TONE[x.status]}`}>
                        {ROUTINE_RUN_STATUS[x.status]}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
        <Card title="맥미니 루틴 (수집기 설치 뒤)">
          <table>
            <tbody>
              {mac.map((r) => (
                <tr key={r.key}>
                  <td>
                    <div className="b">{r.label}</div>
                    <div className="xs mut">{r.desc}</div>
                  </td>
                  <td className="sm mut" style={{ whiteSpace: 'nowrap' }}>
                    {r.time}
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    <span className="tag">대기</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="note" style={{ marginTop: 12 }}>
            외부 사이트에 로그인해서 가져오는 일은 맥미니 수집기가 해요. 계정
            연결 상태는 <b>연결</b> 화면에서 봐요.
          </div>
        </Card>
      </div>
    </div>
  );
}
