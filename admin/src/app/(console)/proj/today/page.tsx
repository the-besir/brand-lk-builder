'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { PROJECT_STATUS, WEATHER, type ProjectStatusKey } from '@the-besir/shared';
import { Card, Empty, toast } from '@the-besir/ui';
import { api, useMe } from '@the-besir/web/client';
import { PROJECT_TONE, md, mdt, type Expense } from '@/components/interior';
import { DoneDialog, usePhotoPicker, type PunchItem } from '@/components/punch-tab';
import { ReceiveDialog } from '@/components/receipt-dialogs';
import { ReviewDialog, useCanReview, type PendingReview } from '@/components/vendor-review';
import { InspectionDialog } from '@/components/inspect-tab';

type Due = 'late' | 'today' | 'tomorrow';
interface TTask {
  id: string;
  trade: string;
  name: string;
  startDate: string;
  endDate: string;
  vendor: string | null;
  state: Due;
}
interface TCard {
  id: string;
  name: string;
  address: string;
  status: ProjectStatusKey;
  startDate: string | null;
  endDate: string | null;
  managerName: string | null;
  mine: boolean;
  working: boolean;
  tasks: TTask[];
  log: { ids: string[]; byName: string | null; photos: number };
  logNeeded: boolean;
  receipts: Expense[] | null;
  issues: number | null;
  punch: (PunchItem & { due: Due })[];
  punchOpen: number;
  reviews: PendingReview[] | null;
  checks: { taskId: string; trade: string; name: string; endDate: string; started: boolean }[];
  todo: number;
  /** 일하는 현장의 지금 날씨(기상청). 못 받으면 null */
  weather: { temp: number; sky: string; log: string } | null;
}
interface Today {
  today: string;
  tomorrow: string;
  scope: 'mine' | 'all';
  mineCount: number;
  projects: TCard[];
  asVisits: { id: string; no: string; title: string; trade: string | null; visitAt: string; project: { id: string; name: string; address: string }; vendor: { name: string } | null }[] | null;
  summary: { todo: number; logsMissing: number; tasks: number; receipts: number | null; punch: number; reviews: number | null; checks: number };
}

const DUE: Record<Due, { label: string; tone: string }> = {
  late: { label: '늦음', tone: 'red' },
  today: { label: '오늘', tone: 'blu' },
  tomorrow: { label: '내일', tone: '' },
};
const DOW = ['일', '월', '화', '수', '목', '금', '토'];
const dateTitle = (v: string) => {
  const d = new Date(`${v}T00:00:00Z`);
  return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일 (${DOW[d.getUTCDay()]})`;
};

/**
 * 오늘 현장: 현장 담당이 휴대폰으로 여는 하루 화면.
 * 오늘 공정 · 일지 · 입고 기다림 · 기한 다가온 손볼 곳 · 업체 평가를 현장마다 모아서, 그 자리에서 바로 처리한다.
 */
export default function TodayPage() {
  const { me } = useMe();
  const canWrite = me?.access.proj === 'WRITE';
  const canReceive = me?.access.exp === 'WRITE';
  const canReview = useCanReview();
  const [scope, setScope] = useState<'mine' | 'all' | null>(null);
  const [data, setData] = useState<Today | null>(null);
  const [rest, setRest] = useState(false);
  const [dlg, setDlg] = useState<
    | { k: 'log'; p: TCard }
    | { k: 'photo'; p: TCard }
    | { k: 'recv'; e: Expense }
    | { k: 'punch'; p: TCard; item: PunchItem }
    | { k: 'review'; r: PendingReview }
    | { k: 'check'; p: TCard; taskId: string }
    | null
  >(null);

  const reload = useCallback(() => {
    api<Today>(`today${scope ? `?scope=${scope}` : ''}`)
      .then((d) => {
        setData(d);
        if (!scope) setScope(d.scope);
      })
      .catch((e: Error) => toast(e.message));
  }, [scope]);
  useEffect(reload, [reload]);
  const done = () => {
    setDlg(null);
    reload();
  };

  const taskDone = async (p: TCard, t: TTask) => {
    try {
      await api(`projects/${p.id}/tasks/${t.id}`, { method: 'PATCH', body: { done: true } });
      toast(`${t.name} 끝남으로 바꿨어요.`);
      reload();
    } catch (e) {
      toast((e as Error).message);
    }
  };
  const punchDone = async (p: TCard, item: PunchItem, b: object) => {
    try {
      await api(`projects/${p.id}/punch/${item.id}/done`, { method: 'POST', body: b });
      toast(`#${item.no} 처리했어요.`);
      done();
    } catch (e) {
      toast((e as Error).message);
    }
  };

  if (!data)
    return (
      <Card>
        <Empty>불러오는 중…</Empty>
      </Card>
    );
  const busy = data.projects.filter((p) => p.todo > 0 || p.tasks.length || p.punch.length || (p.receipts?.length ?? 0));
  const idle = data.projects.filter((p) => !busy.includes(p));
  const s = data.summary;
  const chips: [string, number | null, string][] = [
    ['일지 안 씀', s.logsMissing, 'red'],
    ['공정', s.tasks, 'blu'],
    ['입고 기다림', s.receipts, 'yel'],
    ['손볼 곳', s.punch, 'yel'],
    ['품질 점검', s.checks, 'red'],
    ['업체 평가', s.reviews, ''],
  ];

  return (
    <div className="col" style={{ gap: 12, maxWidth: 760 }}>
      <div className="row wrap" style={{ gap: 8 }}>
        <div className="seg">
          <button className={scope === 'mine' ? 'on' : ''} onClick={() => setScope('mine')}>
            내 현장{data.mineCount ? ` ${data.mineCount}` : ''}
          </button>
          <button className={scope === 'all' ? 'on' : ''} onClick={() => setScope('all')}>
            전체 현장
          </button>
        </div>
        <div className="grow" />
        <Link href="/proj" className="btn sm ghost" style={{ textDecoration: 'none' }}>
          현장 목록
        </Link>
      </div>

      <div className="card col" style={{ gap: 8 }}>
        <div className="row" style={{ gap: 8, alignItems: 'baseline' }}>
          <b style={{ fontSize: 18 }}>{dateTitle(data.today)}</b>
          <span className="sm mut">{s.todo ? `오늘 할 일 ${s.todo}건` : '오늘 할 일을 다 했어요'}</span>
        </div>
        <div className="row wrap" style={{ gap: 6 }}>
          {chips
            .filter(([, n]) => n)
            .map(([l, n, tone]) => (
              <span key={l} className={`tag ${tone}`}>
                {l} {n}
              </span>
            ))}
        </div>
      </div>

      {scope === 'mine' && data.mineCount === 0 && (
        <Card>
          <Empty>담당으로 정해진 진행 현장이 없어요. &lsquo;전체 현장&rsquo;을 눌러 보세요. 담당은 현장 개요에서 정해요.</Empty>
        </Card>
      )}

      {!!data.asVisits?.length && (
        <div className="card col" style={{ gap: 6 }}>
          <b>오늘 A/S 방문 {data.asVisits.length}건</b>
          {data.asVisits.map((a) => (
            <Link key={a.id} href="/as" className="row" style={{ gap: 8, padding: '6px 0', borderTop: '1px solid var(--line)' }}>
              <span className="tag blu">{mdt(a.visitAt).split(' ').pop()}</span>
              <span className="grow">
                <span className="b">{a.project.name}</span>
                <span className="sm mut"> · {a.title}</span>
                {a.vendor && <span className="xs mut"> · {a.vendor.name}</span>}
              </span>
            </Link>
          ))}
        </div>
      )}

      {busy.map((p) => (
        <div key={p.id} className="card col" style={{ gap: 10 }}>
          <div className="row" style={{ gap: 6, alignItems: 'flex-start' }}>
            <div className="grow" style={{ minWidth: 0 }}>
              <div className="row wrap" style={{ gap: 6 }}>
                <span className={`tag ${PROJECT_TONE[p.status]}`}>{PROJECT_STATUS[p.status]}</span>
                <Link href={`/proj/${p.id}`} className="b">
                  {p.name}
                </Link>
                {p.weather && (
                  <span className="xs mut">
                    {p.weather.sky} {p.weather.temp}°
                  </span>
                )}
              </div>
              <div className="xs mut" style={{ marginTop: 4 }}>
                {[p.address, p.managerName ? `담당 ${p.managerName}` : '담당 없음', p.endDate ? `준공 예정 ${md(p.endDate)}` : null].filter(Boolean).join(' · ')}
              </div>
            </div>
            {p.todo > 0 && <span className="tag red">할 일 {p.todo}</span>}
          </div>

          {(p.working || p.log.ids.length > 0) && (
            <Row
              tag={p.logNeeded ? <span className="tag red">일지</span> : <span className="tag grn">일지</span>}
              title={p.logNeeded ? '오늘 일지를 아직 안 썼어요' : `오늘 일지 씀${p.log.byName ? ` · ${p.log.byName}` : ''} · 사진 ${p.log.photos}장`}
              action={
                canWrite &&
                (p.logNeeded ? (
                  <button className="btn sm acc" onClick={() => setDlg({ k: 'log', p })}>
                    일지 쓰기
                  </button>
                ) : (
                  <button className="btn sm" onClick={() => setDlg({ k: 'photo', p })}>
                    사진 더
                  </button>
                ))
              }
            />
          )}

          {p.tasks.map((t) => (
            <Row
              key={t.id}
              tag={<span className={`tag ${DUE[t.state].tone}`}>{t.state === 'tomorrow' ? '내일 시작' : DUE[t.state].label}</span>}
              title={t.name}
              sub={[t.trade !== t.name ? t.trade : null, t.vendor, `${md(t.startDate)}~${md(t.endDate)}`, t.state === 'late' ? '끝날 날 지남' : null].filter(Boolean).join(' · ')}
              action={
                canWrite &&
                t.state !== 'tomorrow' && (
                  <button className="btn sm" onClick={() => taskDone(p, t)}>
                    끝남
                  </button>
                )
              }
            />
          ))}

          {p.receipts?.map((e) => (
            <Row
              key={e.id}
              tag={<span className={`tag ${!e.needBy || e.needBy <= data.today ? 'yel' : ''}`}>입고</span>}
              title={e.item}
              sub={[e.vendor?.name, e.needBy ? (e.needBy === data.today ? '오늘 필요' : e.needBy === data.tomorrow ? '내일 필요' : `${md(e.needBy)} 필요 · 지남`) : '필요일 없음', e.lines?.length ? `${e.lines.length}줄` : null].filter(Boolean).join(' · ')}
              action={
                canReceive && (
                  <button className="btn sm" onClick={() => setDlg({ k: 'recv', e })}>
                    입고 확인
                  </button>
                )
              }
            />
          ))}
          {!!p.issues && (
            <Link href={`/proj/${p.id}?tab=exp`} className="sm" style={{ color: 'var(--red, #c0392b)' }}>
              처리 안 한 입고 문제 {p.issues}건 →
            </Link>
          )}

          {p.punch.map((x) => (
            <Row
              key={x.id}
              tag={<span className={`tag ${DUE[x.due].tone || 'yel'}`}>손볼 곳 {DUE[x.due].label}</span>}
              title={`#${x.no} ${x.location ? `${x.location} · ` : ''}${x.content}`}
              sub={[x.vendorName, x.dueDate ? `${md(x.dueDate)}까지` : null, x.source === 'customer' ? '손님이 남김' : null].filter(Boolean).join(' · ')}
              action={
                canWrite && (
                  <button className="btn sm" onClick={() => setDlg({ k: 'punch', p, item: x })}>
                    처리함
                  </button>
                )
              }
            />
          ))}
          {p.punchOpen > p.punch.length && (
            <Link href={`/proj/${p.id}?tab=punch`} className="xs mut">
              남은 손볼 곳 전체 {p.punchOpen}건 보기 →
            </Link>
          )}

          {p.checks.map((x) => (
            <Row
              key={x.taskId}
              tag={<span className="tag red">점검</span>}
              title={`${x.name} 품질 점검`}
              sub={`${md(x.endDate)} 끝${x.endDate < data.today ? '남' : '날 날'} · ${x.started ? '점검 중' : '아직 안 함'}`}
              action={
                <button className="btn sm" onClick={() => setDlg({ k: 'check', p, taskId: x.taskId })}>
                  {canWrite ? '점검' : '보기'}
                </button>
              }
            />
          ))}

          {p.reviews?.map((r) => (
            <Row
              key={`${r.vendorId}|${r.trade}`}
              tag={<span className="tag">평가</span>}
              title={`${r.vendorName} · ${r.trade}`}
              sub={`${md(r.endDate)} 끝남 · 일정 · 품질 · 소통 점수 남기기`}
              action={
                canReview && (
                  <button className="btn sm" onClick={() => setDlg({ k: 'review', r })}>
                    평가
                  </button>
                )
              }
            />
          ))}

          {p.todo === 0 && !p.tasks.length && !p.punch.length && !p.receipts?.length && <div className="sm mut">오늘 할 일 없어요.</div>}
        </div>
      ))}

      {idle.length > 0 && (
        <div className="card col" style={{ gap: 6 }}>
          <button className="row" style={{ gap: 6, border: 'none', background: 'none', padding: 0, color: 'inherit', cursor: 'pointer' }} onClick={() => setRest(!rest)}>
            <b>오늘 할 일 없는 현장 {idle.length}곳</b>
            <span className="grow" />
            <span className="xs mut">{rest ? '접기' : '펼치기'}</span>
          </button>
          {rest &&
            idle.map((p) => (
              <Link key={p.id} href={`/proj/${p.id}`} className="row" style={{ gap: 6, padding: '6px 0', borderTop: '1px solid var(--line)' }}>
                <span className={`tag ${PROJECT_TONE[p.status]}`}>{PROJECT_STATUS[p.status]}</span>
                <span className="grow sm">{p.name}</span>
                <span className="xs mut">{p.startDate ? `착공 ${md(p.startDate)}` : ''}</span>
              </Link>
            ))}
        </div>
      )}
      {data.projects.length === 0 && !(scope === 'mine' && data.mineCount === 0) && (
        <Card>
          <Empty>진행 중인 현장이 없어요.</Empty>
        </Card>
      )}

      {dlg?.k === 'log' && <LogDialog p={dlg.p} today={data.today} onClose={() => setDlg(null)} onDone={done} />}
      {dlg?.k === 'photo' && <PhotoDialog p={dlg.p} today={data.today} onClose={() => setDlg(null)} onDone={done} />}
      {dlg?.k === 'recv' && <ReceiveDialog e={dlg.e} onClose={() => setDlg(null)} onDone={done} />}
      {dlg?.k === 'punch' && <DoneDialog item={dlg.item} onClose={() => setDlg(null)} onSave={(b) => punchDone(dlg.p, dlg.item, b)} />}
      {dlg?.k === 'review' && <ReviewDialog t={dlg.r} onClose={() => setDlg(null)} onSaved={done} />}
      {dlg?.k === 'check' && <InspectionDialog projectId={dlg.p.id} taskId={dlg.taskId} canWrite={!!canWrite} onClose={done} onSaved={() => undefined} />}
    </div>
  );
}

function Row({ tag, title, sub, action }: { tag: React.ReactNode; title: string; sub?: string; action?: React.ReactNode }) {
  return (
    <div className="row" style={{ gap: 8, padding: '8px 0', borderTop: '1px solid var(--line)', alignItems: 'center' }}>
      <div style={{ flex: '0 0 auto' }}>{tag}</div>
      <div className="grow" style={{ minWidth: 0 }}>
        <div className="sm b" style={{ wordBreak: 'keep-all' }}>
          {title}
        </div>
        {sub && <div className="xs mut">{sub}</div>}
      </div>
      {action && <div style={{ flex: '0 0 auto' }}>{action}</div>}
    </div>
  );
}

/** 오늘 일지 빨리 쓰기: 날씨 · 인원 · 내용 · 사진 */
function LogDialog({ p, today, onClose, onDone }: { p: TCard; today: string; onClose: () => void; onDone: () => void }) {
  // 날씨는 기상청 지금 날씨로 미리 골라 둔다(못 받으면 맑음)
  const [f, setF] = useState({ weather: p.weather?.log ?? '맑음', workers: '', content: '' });
  const [busy, setBusy] = useState(false);
  const ph = usePhotoPicker();
  const save = async () => {
    if (!f.content.trim()) return toast('오늘 한 일을 적어 주세요.');
    setBusy(true);
    try {
      await api(`projects/${p.id}/site/logs`, {
        method: 'POST',
        body: { date: today, weather: f.weather || undefined, workers: f.workers.trim() || undefined, content: f.content.trim(), photos: ph.ids.map((fileId) => ({ fileId })) },
      });
      toast('일지를 남겼어요.');
      onDone();
    } catch (e) {
      toast((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <div className="modal show" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="box col" style={{ gap: 10, maxWidth: 520 }}>
        <h2 style={{ margin: 0 }}>오늘 일지</h2>
        <div className="sm mut">
          {p.name} · {md(today)}
        </div>
        <div className="seg" style={{ flexWrap: 'wrap' }}>
          {WEATHER.map((w) => (
            <button key={w} className={f.weather === w ? 'on' : ''} onClick={() => setF({ ...f, weather: f.weather === w ? '' : w })}>
              {w}
            </button>
          ))}
        </div>
        <input value={f.workers} maxLength={200} onChange={(e) => setF({ ...f, workers: e.target.value })} placeholder="투입 인원 · 업체 (예: 목공 3, 전기 1)" />
        <textarea rows={4} value={f.content} maxLength={4000} onChange={(e) => setF({ ...f, content: e.target.value })} placeholder="오늘 한 일 · 내일 할 일 · 특이 사항" />
        <div className="row wrap" style={{ gap: 8 }}>
          {ph.input}
          <button type="button" className="btn sm" disabled={ph.busy} onClick={ph.open}>
            {ph.busy ? '올리는 중' : '+ 사진'}
          </button>
          {ph.thumbs}
        </div>
        <div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}>
          <button className="btn ghost" onClick={onClose}>
            닫기
          </button>
          <button className="btn acc" disabled={busy || ph.busy} onClick={save}>
            {busy ? '저장 중…' : '저장'}
          </button>
        </div>
      </div>
    </div>
  );
}

/** 오늘 일지에 사진 더하기 */
function PhotoDialog({ p, today, onClose, onDone }: { p: TCard; today: string; onClose: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const ph = usePhotoPicker();
  const save = async () => {
    if (!ph.ids.length) return toast('사진을 골라 주세요.');
    setBusy(true);
    try {
      await api(`projects/${p.id}/site/photos`, {
        method: 'POST',
        body: { logId: p.log.ids[0], takenAt: today, photos: ph.ids.map((fileId) => ({ fileId })) },
      });
      toast(`사진 ${ph.ids.length}장을 올렸어요.`);
      onDone();
    } catch (e) {
      toast((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <div className="modal show" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="box col" style={{ gap: 10, maxWidth: 480 }}>
        <h2 style={{ margin: 0 }}>오늘 사진 더 올리기</h2>
        <div className="sm mut">{p.name} · 오늘 일지에 붙어요</div>
        <div className="row wrap" style={{ gap: 8 }}>
          {ph.input}
          <button type="button" className="btn sm" disabled={ph.busy} onClick={ph.open}>
            {ph.busy ? '올리는 중' : '+ 사진 고르기 · 찍기'}
          </button>
          {ph.thumbs}
        </div>
        <div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}>
          <button className="btn ghost" onClick={onClose}>
            닫기
          </button>
          <button className="btn acc" disabled={busy || ph.busy || !ph.ids.length} onClick={save}>
            올리기
          </button>
        </div>
      </div>
    </div>
  );
}
