'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { LEAVE_BASIS, LEAVE_BASIS_KEYS, type LeaveBasisKey } from '@the-besir/shared';
import { Icon, toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { DateInput } from './date-field';
import { OfficeAddDialog } from './office-add-dialog';
import { PeopleChips, Who } from './office-bits';
import { mdShort, todayIso, type OfBase } from './office-lib';

interface LeaveUse {
  id: string;
  key: string;
  title: string;
  tag: string | null;
  date: string;
  endDate: string | null;
  days: number;
}
interface LeaveRow {
  id: string;
  name: string;
  jobRole: string | null;
  joinedOn: string | null;
  granted: number;
  manual: boolean;
  needJoin: boolean;
  memo: string | null;
  used: number;
  left: number;
  uses: LeaveUse[];
}
interface Leave {
  year: number;
  basis: LeaveBasisKey;
  canEdit: boolean;
  members: LeaveRow[];
  total: { granted: number; used: number; left: number };
}

const n = (v: number) => String(+v.toFixed(2));

/** 연차: 연도별 부여 · 사용 · 잔여. 사용은 연차 · 반차 · 반반차 태그가 달린 일정에서 센다 */
export function OfficeLeave({ base, onChanged }: { base: OfBase; onChanged: () => void }) {
  const [year, setYear] = useState(Number(todayIso().slice(0, 4)));
  const [data, setData] = useState<Leave | null>(null);
  const [people, setPeople] = useState<string[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [edit, setEdit] = useState<{ days: string; joinedOn: string } | null>(null);
  const [basisDlg, setBasisDlg] = useState<LeaveBasisKey | null>(null);
  const [add, setAdd] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    api<Leave>(`office/leave?year=${year}`)
      .then(setData)
      .catch((e: Error) => toast(e.message));
  }, [year]);
  useEffect(load, [load]);

  const rows = (data?.members ?? []).filter((m) => !people.length || people.includes(m.id));

  const toggle = (m: LeaveRow) => {
    if (open === m.id) {
      setOpen(null);
      setEdit(null);
    } else {
      setOpen(m.id);
      setEdit({ days: n(m.granted), joinedOn: m.joinedOn ?? '' });
    }
  };

  const saveGrant = async (m: LeaveRow, reset = false) => {
    if (!edit) return;
    const days = Number(edit.days);
    if (!reset && (edit.days.trim() === '' || !Number.isFinite(days) || days < 0 || days > 60)) return toast('부여 일수는 0부터 60 사이로 적어 주세요.');
    try {
      setBusy(true);
      const r = await api<Leave>(`office/leave/grants/${m.id}`, { method: 'PUT', body: { year, days: reset ? null : days, joinedOn: edit.joinedOn || null } });
      setData(r);
      setEdit(null);
      setOpen(null);
      toast(reset ? '기준대로 되돌렸어요.' : `${m.name}님 ${year}년 연차를 저장했어요.`);
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const saveBasis = async () => {
    if (!basisDlg) return;
    try {
      setBusy(true);
      await api('office/leave/basis', { method: 'PUT', body: { basis: basisDlg } });
      toast('연차 기준을 바꿨어요.');
      setBasisDlg(null);
      load();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="lk-of-leave">
      <PeopleChips members={base.members} value={people} onChange={setPeople} />
      <div className="lk-of-bar">
        <div className="nav">
          <button type="button" className="btn sm ghost" aria-label="이전 해" onClick={() => setYear(year - 1)}>
            <Icon name="chevL" size={16} />
          </button>
          <b>{year}년</b>
          <button type="button" className="btn sm ghost" aria-label="다음 해" onClick={() => setYear(year + 1)}>
            <Icon name="chevR" size={16} />
          </button>
        </div>
        <span className="grow" />
        <Link className="btn sm only-wide" href="/team">
          팀원 관리
          <Icon name="arrowR" size={14} />
        </Link>
        <button type="button" className="btn sm acc" onClick={() => setAdd(true)}>
          <Icon name="plus" size={16} />
          연차 등록
        </button>
      </div>

      {!data ? (
        <p className="empty">불러오는 중이에요…</p>
      ) : (
        <>
          <div className="lk-of-ltop">
            <div className="tot">
              <div>
                <span>팀 부여</span>
                <b>{n(data.total.granted)}</b>일
              </div>
              <div>
                <span>사용</span>
                <b>{n(data.total.used)}</b>일
              </div>
              <div className="left">
                <span>잔여</span>
                <b>{n(data.total.left)}</b>일
              </div>
            </div>
            <div className="basis">
              <span className="xs mut">연차 기준</span>
              <b>{LEAVE_BASIS[data.basis].label}</b>
              <p className="sm mut">{LEAVE_BASIS[data.basis].desc}</p>
              {data.canEdit && (
                <button type="button" className="btn sm" onClick={() => setBasisDlg(data.basis)}>
                  기준 바꾸기
                </button>
              )}
            </div>
          </div>

          <div className="lk-of-lrows">
            {rows.map((m) => {
              const pct = m.granted > 0 ? Math.min(100, Math.round((m.used / m.granted) * 100)) : 0;
              const isOpen = open === m.id;
              return (
                <section key={m.id} className={`lrow ${isOpen ? 'open' : ''}`}>
                  <div className="hd">
                    <Who name={m.name} />
                    <div className="nm">
                      <b>{m.name}</b>
                      {m.jobRole && <span className="xs mut"> {m.jobRole}</span>}
                      <p className="xs mut">{m.joinedOn ? `${m.joinedOn.replaceAll('-', '. ')} 입사` : '입사일 미등록'}</p>
                    </div>
                    <div className="meter" aria-label={`사용 ${n(m.used)}일, 부여 ${n(m.granted)}일`}>
                      <div className="bar">
                        <i style={{ width: `${pct}%` }} className={m.left < 0 ? 'over' : ''} />
                      </div>
                      <p className="sm">
                        <b className={m.left < 0 ? 'late' : ''}>잔여 {n(m.left)}</b>
                        <span className="mut">
                          {' '}
                          · 사용 {n(m.used)}/{n(m.granted)}
                        </span>
                        {m.needJoin && <span className="late"> · 입사일을 적어야 계산돼요</span>}
                        {m.manual && <span className="mut"> · 직접 적은 값</span>}
                      </p>
                    </div>
                    <button type="button" className="btn sm" aria-expanded={isOpen} onClick={() => toggle(m)}>
                      {data.canEdit ? '부여 수정' : '쓴 날 보기'}
                      <Icon name="chevD" size={14} className={isOpen ? 'flip' : ''} />
                    </button>
                  </div>
                  {isOpen && (
                    <div className="bd">
                      {data.canEdit && edit && (
                        <div className="ed">
                          <label>
                            <span>{year}년 부여 일수</span>
                            <input inputMode="decimal" value={edit.days} onChange={(e) => setEdit({ ...edit, days: e.target.value })} aria-label="부여 일수" />
                          </label>
                          <label>
                            <span>입사일 (선택)</span>
                            <DateInput value={edit.joinedOn} onChange={(e) => setEdit({ ...edit, joinedOn: e.target.value })} aria-label="입사일" />
                          </label>
                          <div className="row">
                            {m.manual && (
                              <button type="button" className="btn sm ghost" disabled={busy} onClick={() => void saveGrant(m, true)}>
                                기준대로 되돌리기
                              </button>
                            )}
                            <button type="button" className="btn sm on" disabled={busy} onClick={() => void saveGrant(m)}>
                              저장
                            </button>
                          </div>
                        </div>
                      )}
                      <div className="us">
                        <b className="sm">{year}년에 쓴 날</b>
                        {m.uses.length ? (
                          <ul>
                            {m.uses.map((u) => (
                              <li key={u.key}>
                                <span className="d">
                                  {mdShort(u.date)}
                                  {u.endDate ? `–${mdShort(u.endDate)}` : ''}
                                </span>
                                <span className="grow">{u.title}</span>
                                <span className="tag">{u.tag}</span>
                                <b>−{n(u.days)}일</b>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="xs mut">아직 쓴 연차가 없어요.</p>
                        )}
                      </div>
                    </div>
                  )}
                </section>
              );
            })}
            {!rows.length && <p className="empty">보여 줄 팀원이 없어요.</p>}
          </div>
          <p className="xs mut lk-of-foot">사용 일수는 달력에서 연차 · 반차 · 반반차 태그를 단 일정으로 세요. 기간으로 잡은 연차는 토 · 일 · 공휴일을 빼고 세요.</p>
        </>
      )}

      {basisDlg && (
        <div className="modal show" onMouseDown={(e) => e.target === e.currentTarget && setBasisDlg(null)}>
          <div className="box col" role="dialog" aria-modal="true" aria-label="연차 기준 바꾸기">
            <div className="row">
              <h2>연차 기준 바꾸기</h2>
            </div>
            <div className="lk-of-basis" role="radiogroup" aria-label="연차 기준">
              {LEAVE_BASIS_KEYS.map((k) => (
                <button key={k} type="button" role="radio" aria-checked={basisDlg === k} className={basisDlg === k ? 'on' : ''} onClick={() => setBasisDlg(k)}>
                  <span className="rd" />
                  <span>
                    <b>{LEAVE_BASIS[k].label}</b>
                    <span className="sm mut">{LEAVE_BASIS[k].desc}</span>
                  </span>
                </button>
              ))}
            </div>
            <p className="xs mut">기준을 바꿔도 사람마다 직접 적어 둔 부여 일수는 그대로 남아요.</p>
            <div className="row">
              <span className="grow" />
              <button type="button" className="btn" onClick={() => setBasisDlg(null)}>
                닫기
              </button>
              <button type="button" className="btn acc" disabled={busy} onClick={saveBasis}>
                이 기준으로 저장
              </button>
            </div>
          </div>
        </div>
      )}
      {add && (
        <OfficeAddDialog
          base={base}
          leave
          onClose={() => setAdd(false)}
          onSaved={() => {
            setAdd(false);
            load();
            onChanged();
          }}
        />
      )}
    </div>
  );
}
