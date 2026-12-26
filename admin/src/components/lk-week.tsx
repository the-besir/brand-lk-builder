'use client';
import { useState, useEffect } from 'react';
import { api, useMe } from '@the-besir/web/client';
import { Icon, Card, toast } from '@the-besir/ui';
import Link from 'next/link';
import { BoardCalendar, BoardLegend } from './board-calendar';
import {
  useBoardMeta,
  addDay,
  weekOf,
  md,
  type BoardOverview,
} from './board-lib';
import { ColorSettings, TradeManager, ViewSettings } from './board-dialogs';
import { usePhone } from './office-lib';
import { Dot, STATE_TONE, usePxConfig, type Px, period } from './projx-kit';
export function Week({ rev }: { rev: number }) {
  const meta = useBoardMeta(),
    phone = usePhone();
  const [shift, move] = useState(0),
    [expanded, toggle] = useState(false),
    [dlg, open] = useState('');
  const [data, set] = useState<BoardOverview>();
  const [busy, wait] = useState(false);
  const from = meta
    ? addDay(weekOf(meta.today, meta.prefs.weekStart), expanded ? 0 : shift * 7)
    : '';
  const to = from ? addDay(from, expanded ? 20 : 6) : '';
  const states = meta?.prefs.states.join(',');
  useEffect(() => {
    if (!from) return;
    let live = true;
    wait(true);
    api<BoardOverview>(
      'board/overview?from=' + from + '&to=' + to + '&states=' + states,
    )
      .then((r) => live && set(r))
      .catch((e) => toast(e.message))
      .finally(() => live && wait(false));
    return () => {
      live = false;
    };
  }, [from, to, states, rev]);
  if (!meta || !data)
    return (
      <Card>
        <h3 className="lk-sec">이번 주 일정</h3>
        <p className="empty">불러오는 중…</p>
      </Card>
    );
  return (
    <section>
      <Card>
        <div className="lk-bar">
          <h3 className="lk-sec">이번 주 일정</h3>
          {!expanded && !phone && (
            <button
              className="btn"
              onClick={() => move(shift - 1)}
              aria-label="이전 주"
            >
              <Icon name="chevL" size={16} />
            </button>
          )}
          <span className="lk-week-span">
            {md(from)} – {md(to)}
          </span>
          {!expanded && !phone && (
            <button
              className="btn"
              onClick={() => move(shift + 1)}
              aria-label="다음 주"
            >
              <Icon name="chevR" size={16} />
            </button>
          )}
          {!!shift && (
            <button className="btn" onClick={() => move(0)}>
              오늘
            </button>
          )}
          {busy && <span className="sm mut">불러오는 중…</span>}
          <span className="grow" />
          {expanded && (
            <button className="btn" onClick={() => open('view')}>
              보기 설정
            </button>
          )}
          <button
            className="btn"
            onClick={() => {
              move(0);
              toggle(!expanded);
            }}
          >
            {expanded ? '접기' : '펼치기'}
          </button>
          <Link className="btn sm ghost" href="/sched">
            현장 일정
            <Icon name="chevR" size={14} />
          </Link>
        </div>
        <div className="lk-bt" style={{ marginTop: 12 }}>
          <BoardCalendar
            meta={meta}
            projects={data.projects}
            office={data.office}
            tasks={data.tasks}
            pays={data.pays}
            weeks={
              expanded ? [from, addDay(from, 7), addDay(from, 14)] : [from]
            }
            combined
          />
          <BoardLegend
            meta={meta}
            projects={data.projects.filter((p) =>
              data.tasks.some((t) => t.projectId === p.id),
            )}
            combined
          />
        </div>
      </Card>
      {dlg === 'view' && (
        <ViewSettings
          meta={meta}
          mode="calendar"
          onClose={() => open('')}
          onColors={() => open('color')}
        />
      )}
      {dlg === 'color' && (
        <ColorSettings
          meta={meta}
          onClose={() => open('')}
          onTrades={() => open('trade')}
        />
      )}
      {dlg === 'trade' && <TradeManager meta={meta} onClose={() => open('')} />}
    </section>
  );
}
export function Chats() {
  const [data, set] = useState<{
    unread: number;
    mentions: number;
    rooms: { id: string; name: string; link: string; unread: number }[];
  }>();
  useEffect(() => {
    api<NonNullable<typeof data>>('chat/summary')
      .then(set)
      .catch((e) => toast(e.message));
  }, []);
  return (
    <Card>
      <Link href="/chat" className="lk-sec">
        채팅방 · 안 읽은 대화 <span className="n">{data?.unread ?? 0}</span>
      </Link>
      {data?.rooms.map((r) => (
        <Link className="lk-line" key={r.id} href={r.link}>
          {r.name} · {r.unread}
        </Link>
      ))}
    </Card>
  );
}
function Star({ on, go }: { on: boolean; go: () => void }) {
  return (
    <button
      type="button"
      className={`btn sm ghost lk-star ${on ? 'on' : ''}`}
      aria-pressed={on}
      aria-label={on ? '홈 고정 해제' : '홈에 고정'}
      title={on ? '홈 고정 해제' : '홈에 고정'}
      onClick={go}
    >
      <Icon name="star" size={18} />
    </button>
  );
}
export function ProjectCards({
  title,
  states,
  rows,
  pins,
  change,
}: {
  title: string;
  states: string[];
  rows: Px[];
  pins: string[];
  change: (id: string) => void;
}) {
  const { me } = useMe(),
    phone = usePhone();
  const [cfg] = usePxConfig();
  const mine = (r: Px) => r.managerIds.includes(me?.user.id || '');
  const score = (r: Px) => Number(pins.includes(r.id)) * 2 + Number(mine(r));
  const list = rows
    .filter((r) => states.includes(r.state))
    .sort(
      (a, b) => score(b) - score(a) || b.createdAt.localeCompare(a.createdAt),
    );
  const link = '/proj?status=' + states.join(',');
  const max = phone ? 5 : 12;
  if (!list.length && title === '고정한 프로젝트') return null;
  return (
    <Card>
      <div className="lk-bar">
        <h3 className="lk-sec grow">
          {title} ({list.length})
        </h3>
        <Link className="btn sm ghost" href={link}>
          전체
          <Icon name="chevR" size={14} />
        </Link>
      </div>
      {!list.length && (
        <p className="sm mut">이 상태의 프로젝트가 아직 없어요.</p>
      )}
      {phone && (
        <ul className="lk-siterow">
          {list.slice(0, max).map((r) => (
            <li key={r.id}>
              <Link href={'/proj/' + r.id}>
                <Dot p={r} />
                <b>{r.name}</b>
                <span className={`tag ${STATE_TONE[r.state]}`}>
                  {cfg.labels[r.state]}
                </span>
                <span className="memo">
                  {[r.situationMemo, r.areaText].filter(Boolean).join(' · ')}
                </span>
              </Link>
              <Star on={pins.includes(r.id)} go={() => change(r.id)} />
            </li>
          ))}
        </ul>
      )}
      {!phone && <div className="lk-sites">
        {list.slice(0, max).map((r) => (
          <article key={r.id}>
            <div className="lk-bar">
              <span className={`tag ${STATE_TONE[r.state]}`}>
                {cfg.labels[r.state]}
              </span>
              {mine(r) && <small>내 담당</small>}
              <span className="grow" />
              <Star on={pins.includes(r.id)} go={() => change(r.id)} />
            </div>
            <Link href={'/proj/' + r.id}>
              <b>{r.name}</b>
              <p className="sm">
                {[r.customerName || '고객 미정', r.address]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              <span className="xs mut">
                {[
                  period(r),
                  r.areaText,
                  r.managers.map((m) => m.name).join(', '),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
              {r.situationMemo && (
                <p
                  className="sm"
                  style={{
                    background: 'var(--tb-ctl-bg)',
                    borderRadius: 8,
                    padding: 8,
                  }}
                >
                  {r.situationMemo}
                </p>
              )}
            </Link>
          </article>
        ))}
      </div>}
      {list.length > max && (
        <Link className="btn sm ghost" href={link}>
          {list.length - max}곳 더 보기
          <Icon name="chevR" size={14} />
        </Link>
      )}
    </Card>
  );
}
