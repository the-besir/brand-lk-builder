'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Icon } from '@the-besir/ui';
import { tel } from './interior';
import { swVars } from './board-calendar';
import { BoardModal, addDay, kDate, md, tradeSwatch, type BOffice, type BTask, type BoardMeta } from './board-lib';
import { DateInput } from './date-field';

/**
 * 휴대폰: 날짜를 누르면 아래에서 올라오는 그날 창.
 * 공정 칩을 누르면 바로 더해지고, 그날 일정마다 확정 · 세모 · 숨김 · 태그 · 날짜 · 삭제를 카드 하나에서 한다.
 */
export function DaySheet({
  meta,
  day,
  onDay,
  tasks,
  office,
  siteTrades,
  busy,
  onAdd,
  onPatch,
  onRemove,
  onTag,
  onEdit,
  onTrades,
  onClose,
}: {
  meta: BoardMeta;
  day: string;
  onDay: (d: string) => void;
  tasks: BTask[];
  office: BOffice[];
  siteTrades: string[];
  busy: boolean;
  onAdd: (item: { name: string; trade?: string }) => void;
  onPatch: (id: string, body: Partial<BTask>) => void;
  onRemove: (id: string) => void;
  onTag: (t: BTask) => void;
  onEdit: (t: Partial<BTask>) => void;
  onTrades: () => void;
  onClose: () => void;
}) {
  const [name, setName] = useState('');
  const [all, setAll] = useState(false);
  const [dates, setDates] = useState('');
  useEffect(() => setDates(''), [day]);
  const list = tasks.filter((t) => t.startDate <= day && t.endDate >= day);
  const events = office.filter((e) => e.date <= day && e.endDate >= day);
  const on = meta.trades.filter((t) => !t.off);
  const mine = [...new Set(siteTrades)];
  const rest = on.filter((t) => !mine.includes(t.name));
  const chips = [...mine.map((n) => ({ name: n, short: on.find((t) => t.name === n)?.short })), ...(all || !mine.length ? rest : [])];

  return (
    <BoardModal
      cls="lk-day"
      title={kDate(day)}
      onClose={onClose}
      head={
        <span className="lk-day-nav">
          <button className="btn" onClick={() => onDay(addDay(day, -1))} aria-label="앞날">
            <Icon name="chevL" size={18} />
          </button>
          <button className="btn" onClick={() => onDay(addDay(day, 1))} aria-label="다음 날">
            <Icon name="chevR" size={18} />
          </button>
        </span>
      }
    >
      {list.length === 0 && events.length === 0 && <p className="lk-day-none">이날 잡힌 일정이 없어요. 아래 공정을 누르면 바로 더해져요.</p>}
      {list.map((t) => {
        const teams = t.vendorIds.map((id) => meta.vendors.find((v) => v.id === id)).filter((v) => !!v);
        const staff = t.userIds.map((id) => meta.users.find((u) => u.id === id)?.name).filter(Boolean);
        return (
          <article key={t.id} className="lk-day-card">
            <div className="hd">
              <i style={swVars(tradeSwatch(t.trade, meta))} />
              <span className="grow">
                <b>{t.name}</b>
                <small>
                  {[t.startTime, t.startDate === t.endDate ? md(t.startDate) : `${md(t.startDate)} ~ ${md(t.endDate)}`, t.name !== t.trade ? t.trade : '', t.byName ? `작성 ${t.byName}` : ''].filter(Boolean).join(' · ')}
                </small>
              </span>
              <button className="btn" onClick={() => onEdit(t)}>
                자세히
              </button>
            </div>
            <div className="ops">
              <button className={`btn ${t.confirmed ? 'on' : ''}`} aria-pressed={t.confirmed} disabled={busy} onClick={() => onPatch(t.id, { confirmed: !t.confirmed, tentative: false })}>
                <Icon name="check" size={16} />
                확정
              </button>
              <button className={`btn ${t.tentative ? 'on' : ''}`} aria-pressed={t.tentative} disabled={busy} onClick={() => onPatch(t.id, { tentative: !t.tentative, confirmed: false })}>
                <Icon name="triangle" size={16} />
                세모
              </button>
              <button className={`btn ${t.hideFromClient ? 'on' : ''}`} aria-pressed={t.hideFromClient} disabled={busy} onClick={() => onPatch(t.id, { hideFromClient: !t.hideFromClient })}>
                <Icon name="eyeOff" size={16} />
                숨김
              </button>
              <button className="btn" disabled={busy} onClick={() => onTag(t)}>
                <Icon name="users" size={16} />
                태그
              </button>
              <button className={`btn ${dates === t.id ? 'on' : ''}`} aria-expanded={dates === t.id} onClick={() => setDates(dates === t.id ? '' : t.id)}>
                <Icon name="sched" size={16} />
                날짜
              </button>
              <button className="btn red" disabled={busy} onClick={() => confirm(`${t.name} 일정을 지울까요?`) && onRemove(t.id)}>
                <Icon name="trash" size={16} />
                삭제
              </button>
            </div>
            {dates === t.id && (
              <form
                className="dates"
                data-guard-skip
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  const startDate = String(f.get('from'));
                  const endDate = String(f.get('to'));
                  if (startDate && endDate) onPatch(t.id, startDate <= endDate ? { startDate, endDate } : { startDate: endDate, endDate: startDate });
                  setDates('');
                }}
              >
                <DateInput clearable={false} name="from" aria-label="시작일" defaultValue={t.startDate} />
                <DateInput clearable={false} name="to" aria-label="종료일" defaultValue={t.endDate} />
                <button className="btn on" disabled={busy}>
                  바꾸기
                </button>
              </form>
            )}
            {(teams.length > 0 || staff.length > 0) && (
              <div className="who">
                {teams.map((v) => (
                  <div key={v.id}>
                    <span className="grow">
                      {v.name}
                      <small>{[v.trade, v.contactName].filter(Boolean).join(' · ')}</small>
                    </span>
                    <Link className="btn" href={`/sched?tab=list&vendor=${v.id}`}>
                      일정 모아보기
                    </Link>
                    {v.phone && (
                      <a className="btn" href={`tel:${v.phone.replace(/\D/g, '')}`} aria-label={`${v.name} ${tel(v.phone)} 전화`}>
                        <Icon name="tel" size={18} />
                      </a>
                    )}
                  </div>
                ))}
                {staff.length > 0 && <p className="sm mut">담당 {staff.join(', ')}</p>}
              </div>
            )}
          </article>
        );
      })}
      {events.map((e) => (
        <p key={e.id + e.date} className="lk-day-ev">
          <Icon name="office" size={16} />
          {[e.time, e.title].filter(Boolean).join(' ')}
          <span className="mut">사무실 일정</span>
        </p>
      ))}
      <h3 className="lk-sec">공정 더하기</h3>
      <div className="lk-chips">
        {chips.map((t) => (
          <button key={t.name} className="chip" disabled={busy} onClick={() => onAdd({ name: t.name, trade: t.name })}>
            <Icon name="plus" size={14} />
            {t.short || t.name}
          </button>
        ))}
        {mine.length > 0 && !all && (
          <button className="chip" onClick={() => setAll(true)}>
            전체 공정
          </button>
        )}
        <button className="chip" onClick={onTrades}>
          <Icon name="settings" size={14} />
          공정 관리
        </button>
      </div>
      <form
        className="lk-day-add"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          onAdd({ name: name.trim() });
          setName('');
        }}
      >
        <input data-guard-skip value={name} onChange={(e) => setName(e.target.value)} placeholder="기타: 직접 적기" aria-label="일정 이름" maxLength={60} />
        <button className="btn on" disabled={busy || !name.trim()}>
          추가
        </button>
      </form>
    </BoardModal>
  );
}
