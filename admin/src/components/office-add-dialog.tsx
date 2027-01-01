'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  LEAVE_PARTS,
  OFFICE_ALARMS,
  OFFICE_ALARM_KEYS,
  OFFICE_REPEATS,
  OFFICE_REPEAT_DEFAULT_MONTHS,
  OFFICE_REPEAT_KEYS,
  OFFICE_REPEAT_MAX_MONTHS,
  TODO_VISIBILITY,
  TODO_VISIBILITY_KEYS,
  parseTimeText,
} from '@the-besir/shared';
import { Icon, toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { DateInput } from './date-field';
import { MessageModal } from './message';
import {
  MAP_APPS,
  addDays,
  addMonths,
  mapUrl,
  nameMatch,
  projectLabel,
  timeLabel,
  todayIso,
  useOfficeBase,
  useStored,
  type MapApp,
  type OfBase,
  type OfCheck,
  type OfEvent,
  type OfMember,
  type OfTodo,
} from './office-lib';

/**
 * 일정 · 할 일 추가 창 (사무실 달력 · 할 일 판 · 연차 · 홈 빠른 추가가 같이 쓴다).
 * - 만들 때는 맨 위에서 [일정] / [할 일]을 고르고, 고칠 때(event · todo 를 주면)는 그 종류만 보인다.
 * - base 를 주지 않으면 스스로 사무실 공통 정보(팀원 · 현장 · 태그)를 불러온다.
 */
export interface OfficeAddDialogProps {
  base?: OfBase | null;
  /** 처음 고른 쪽. 기본은 일정 */
  mode?: 'event' | 'todo';
  /** 기본 날짜 (달력에서 누른 날) */
  date?: string;
  /** 고칠 일정 */
  event?: OfEvent;
  /** 고칠 할 일 */
  todo?: OfTodo;
  /** 고칠 현장 체크리스트 항목 */
  check?: OfCheck;
  /** 연차 등록으로 열기 (연차 태그가 눌린 채) */
  leave?: boolean;
  /** 달력에서 열었는지 — 할 일의 '중요'가 기본으로 켜진다 */
  fromCalendar?: boolean;
  /** 할 일을 누구 것으로 만들지 (할 일 판의 담당자 줄에서 열 때) */
  assigneeId?: string | null;
  onClose: () => void;
  onSaved: (kind: 'event' | 'todo' | 'check') => void;
}

export function OfficeAddDialog(props: OfficeAddDialogProps) {
  const own = useOfficeBase();
  const base = props.base ?? own.base;
  return (
    <div className="modal show" onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
      {base ? (
        <Body {...props} base={base} />
      ) : (
        <div className="box">
          <div className="empty">{own.error ?? '불러오는 중이에요'}</div>
        </div>
      )}
    </div>
  );
}

const FIXED_TAGS = ['미팅', '연차', '반차', '출장'];

function Body({ base, mode = 'event', date, event, todo: plain, check, leave, fromCalendar, assigneeId, onClose, onSaved }: OfficeAddDialogProps & { base: OfBase }) {
  // 현장 체크리스트 항목은 할 일과 같은 모양이라 같은 칸으로 고친다
  const todo = plain ?? check;
  const editing = !!event || !!todo;
  const [kind, setKind] = useState<'event' | 'todo'>(todo ? 'todo' : event ? 'event' : mode);
  const [busy, setBusy] = useState(false);
  const day0 = date ?? todayIso();
  const meName = base.me.name;

  // ── 일정 ──
  const [title, setTitle] = useState(event?.title ?? todo?.title ?? '');
  const [auto, setAuto] = useState(''); // 태그가 채워 준 제목 (직접 고치면 더는 바꾸지 않는다)
  const [d1, setD1] = useState(event?.date ?? day0);
  const [d2, setD2] = useState<string | null>(event?.endDate ?? null);
  const [timeText, setTimeText] = useState<string | null>(event?.time ?? null);
  const [alarm, setAlarm] = useState(event?.alarm ?? '');
  const [people, setPeople] = useState<string[]>(event ? event.assigneeIds : todo ? todo.assigneeIds : assigneeId === null ? [] : [assigneeId ?? base.me.id].filter((id) => base.members.some((m) => m.id === id)));
  // 더비서 관리자처럼 팀원 목록에 없는 사람은 기본 담당으로 넣지 않는다 (넣으면 '떠난 사람'으로 보이고 저장이 막힌다)
  const [allStaff, setAllStaff] = useState(event?.allStaff ?? false);
  const [tag, setTag] = useState<string | null>(event?.tag ?? todo?.tag ?? null);
  const [part, setPart] = useState<string>(() => {
    if (!event?.tag || (event.tag !== '반차' && event.tag !== '반반차')) return 'AM_HALF';
    const pm = event.title.includes('오후');
    return event.tag === '반반차' ? (pm ? 'PM_QUARTER' : 'AM_QUARTER') : pm ? 'PM_HALF' : 'AM_HALF';
  });
  const [newTag, setNewTag] = useState<string | null>(null);
  const [memo, setMemo] = useState(event?.memo ?? todo?.detail ?? '');
  const [projectId, setProjectId] = useState(event?.projectId ?? check?.projectId ?? '');
  const [place, setPlace] = useState(event?.place ?? '');
  const [repeat, setRepeat] = useState('');
  const [until, setUntil] = useState(addMonths(day0, OFFICE_REPEAT_DEFAULT_MONTHS));
  const [isPrivate, setPrivate] = useState(event?.isPrivate ?? false);
  /** 고객 미팅: 저장한 뒤 고객에게 보낼 안내 글을 이어서 연다 */
  const [notify, setNotify] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  // ── 할 일 ──
  const [due, setDue] = useState<string>(todo ? (todo.dueDate ?? '') : (date ?? ''));
  const [start, setStart] = useState<string | null>(todo?.startDate ?? null);
  const [dueTime, setDueTime] = useState<string | null>(todo?.dueTime ?? null);
  const [visibility, setVisibility] = useState(todo?.visibility ?? 'ALL');
  const [important, setImportant] = useState(todo ? todo.important : !!fromCalendar);
  const [picking, setPicking] = useState(false);
  const [mapApp, setMapApp] = useStored<MapApp | null>('lk.office.mapApp', null);
  const [askMap, setAskMap] = useState(false);

  const project = base.projects.find((p) => p.id === projectId);
  const tags = useMemo(() => [...FIXED_TAGS, ...base.tags.filter((t) => !FIXED_TAGS.includes(t) && t !== '반반차')], [base.tags]);
  const shownTag = tag === '반반차' ? '반차' : tag;
  const leaveDays = tag === '연차' ? 1 : shownTag === '반차' ? (LEAVE_PARTS.find((p) => p.key === part)?.days ?? 0.5) : null;
  const time = timeText == null ? null : parseTimeText(timeText);
  const dueT = dueTime == null ? null : parseTimeText(dueTime);
  /** 현장과 시간이 있어야 고객에게 안내할 수 있다 */
  const canNotify = !!projectId && !!time && leaveDays == null;
  const firstName = () => base.members.find((m) => m.id === people[0])?.name ?? (base.members.some((m) => m.id === base.me.id) ? meName : '');

  /** 태그가 제목을 채운다. 직접 적은 제목은 건드리지 않는다 */
  const fill = (next: string) => {
    if (!title.trim() || title === auto) setTitle(next);
    setAuto(next);
  };
  const pickTag = (t: string) => {
    if (shownTag === t) {
      setTag(null);
      if (title === auto) setTitle('');
      setAuto('');
      return;
    }
    if (t === '연차') {
      setTag('연차');
      setTimeText(null);
      fill(`${firstName()} 연차`.trim());
    } else if (t === '반차') {
      const p = LEAVE_PARTS.find((x) => x.key === part) ?? LEAVE_PARTS[0];
      setTag(p.tag);
      setTimeText(null);
      fill(`${firstName()} ${p.label}`.trim());
    } else if (t === '출장') {
      setTag('출장');
      setTimeText(null);
      fill(`${firstName()} 출장`.trim());
    } else setTag(t);
  };
  const pickPart = (k: string) => {
    const p = LEAVE_PARTS.find((x) => x.key === k)!;
    setPart(k);
    setTag(p.tag);
    fill(`${firstName()} ${p.label}`.trim());
  };
  useEffect(() => {
    if (leave && !event) pickTag('연차');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const addTag = () => {
    const t = (newTag ?? '').trim();
    if (!t) return setNewTag(null);
    if (t.length > 20) return toast('태그는 20자까지 적을 수 있어요.');
    setTag(t);
    if (!base.tags.includes(t) && !FIXED_TAGS.includes(t)) base.tags.push(t);
    setNewTag(null);
  };

  const openMap = (app: MapApp) => {
    setMapApp(app);
    setAskMap(false);
    window.open(mapUrl(app, place.trim()), '_blank', 'noopener');
  };

  const save = async () => {
    const t = title.trim();
    if (!t) return toast(kind === 'event' ? '일정 제목을 적어 주세요.' : '할 일 제목을 적어 주세요.');
    try {
      setBusy(true);
      if (kind === 'event') {
        if (!d1) return toast('날짜를 골라 주세요.');
        if (d2 && d2 < d1) return toast('끝나는 날이 시작하는 날보다 빨라요.');
        if (timeText != null && timeText.trim() && !time) return toast('시간을 읽지 못했어요. "14:30"이나 "오후 2시 반"처럼 적어 주세요.');
        if (!allStaff && !people.length) return toast('담당을 한 명 이상 골라 주세요.');
        const body = {
          title: t,
          date: d1,
          endDate: d2,
          time,
          alarm: time && alarm ? alarm : null,
          assigneeIds: people,
          allStaff,
          tag,
          leaveDays,
          memo: memo.trim() || null,
          projectId: projectId || null,
          place: place.trim() || null,
          isPrivate,
        };
        let id = event?.id;
        if (event) await api(`office/events/${event.id}`, { method: 'PATCH', body });
        else {
          const r = await api<{ id?: string; pending?: boolean }>('office/events', { body: { ...body, repeat: repeat || null, repeatUntil: repeat ? until : null } });
          if (r.pending) {
            toast('연차 승인을 요청했어요. 승인되면 달력에 들어가요.');
            return onSaved('event');
          }
          id = r.id;
        }
        toast(event ? '일정을 고쳤어요.' : repeat ? '반복 일정을 추가했어요.' : '일정을 추가했어요.');
        if (notify && canNotify && id) return setNotice(id);
        onSaved('event');
      } else {
        if (start && due && due < start) return toast('마감이 시작하는 날보다 빨라요.');
        if (start && !due) return toast('기간을 쓰려면 마감 날짜를 골라 주세요.');
        if (dueTime != null && dueTime.trim() && !dueT) return toast('마감 시간을 읽지 못했어요. "18:00"이나 "오후 6시"처럼 적어 주세요.');
        const body = {
          title: t,
          detail: memo.trim() || null,
          startDate: start,
          // 공정에 연동한 마감은 날짜를 바꿨을 때만 보낸다 (보내면 연동이 풀린다)
          ...(!(check?.dueTask && (check.dueDate ?? '') === due) && { dueDate: due || null }),
          dueTime: due ? dueT : null,
          assigneeIds: people,
          tag: tag && !['연차', '반차', '반반차', '출장', '미팅'].includes(tag) ? tag : null,
          visibility,
          important,
        };
        if (todo) {
          await api(`office/${check ? 'checks' : 'todos'}/${todo.id}`, { method: 'PATCH', body });
          toast('할 일을 고쳤어요.');
          onSaved(check ? 'check' : 'todo');
        } else {
          const r = await api<{ kind: 'todo' | 'check' }>('office/todos', { body: { ...body, projectId: projectId || null } });
          toast(r.kind === 'check' ? `${projectLabel(project)} 체크리스트에 넣었어요.` : '할 일을 추가했어요.');
          onSaved(r.kind);
        }
      }
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!confirm(event?.repeat ? '반복 일정 전체를 지울까요? 지우면 되돌릴 수 없어요.' : `이 ${event ? '일정' : '할 일'}을 지울까요? 지우면 되돌릴 수 없어요.`)) return;
    try {
      setBusy(true);
      await api(event ? `office/events/${event.id}` : `office/${check ? 'checks' : 'todos'}/${todo!.id}`, { method: 'DELETE' });
      toast('지웠어요.');
      onSaved(event ? 'event' : check ? 'check' : 'todo');
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (notice) return <MessageModal kind="office.meeting" refId={notice} onClose={() => onSaved('event')} />;

  const heading = event ? '일정 수정' : todo ? '할 일 수정' : leave ? '연차 등록' : kind === 'event' ? '일정 추가' : '할 일 추가';

  return (
    <div className="box col lk-of-add" role="dialog" aria-modal="true" aria-label={heading}>
      <div className="row">
        <h2>{heading}</h2>
        <span className="grow" />
        {!editing && !leave && (
          <div className="seg" role="radiogroup" aria-label="종류">
            <button role="radio" aria-checked={kind === 'event'} className={kind === 'event' ? 'on' : ''} onClick={() => setKind('event')}>
              일정
            </button>
            <button role="radio" aria-checked={kind === 'todo'} className={kind === 'todo' ? 'on' : ''} onClick={() => setKind('todo')}>
              할 일
            </button>
          </div>
        )}
      </div>

      <input className="lk-of-title" value={title} maxLength={kind === 'event' ? 80 : 120} autoFocus onChange={(e) => setTitle(e.target.value)} placeholder={kind === 'event' ? '예: 논현동 현장 견적 미팅' : '예: 타일 발주서 보내기'} aria-label="제목" />

      {kind === 'event' ? (
        <div className="lk-of-form">
          <Field label="날짜">
            <div className="row wrap">
              <DateInput value={d1} onChange={(e) => setD1(e.target.value)} aria-label="날짜" />
              {d2 != null ? (
                <>
                  <span className="mut">~</span>
                  <DateInput value={d2} min={d1} onChange={(e) => setD2(e.target.value || addDays(d1, 1))} aria-label="끝나는 날" />
                  <button type="button" className="btn xs ghost" onClick={() => setD2(null)}>
                    <Icon name="x" size={14} />
                    기간 없애기
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="btn xs"
                  disabled={!!repeat}
                  title={repeat ? '반복 일정은 기간을 줄 수 없어요' : undefined}
                  onClick={() => {
                    setD2(addDays(d1 || day0, 1));
                    setRepeat('');
                  }}
                >
                  <Icon name="plus" size={14} />
                  기간
                </button>
              )}
              {timeText == null && (
                <button type="button" className="btn xs" onClick={() => setTimeText('')}>
                  <Icon name="plus" size={14} />
                  시간
                </button>
              )}
            </div>
          </Field>
          {timeText != null && (
            <Field label="시간">
              <div className="row wrap">
                <input className="lk-of-time" value={timeText} onChange={(e) => setTimeText(e.target.value)} placeholder="예: 1013, 2시반, 오후 3" aria-label="시간" />
                <button type="button" className="btn xs ghost" onClick={() => setTimeText(null)}>
                  <Icon name="x" size={14} />
                  시간 없애기 — 종일로
                </button>
              </div>
              {timeText.trim() !== '' && <p className={`xs ${time ? 'mut' : 'lk-of-bad'}`}>{time ? `${timeLabel(time)}(${time})로 저장돼요.` : '시간을 읽지 못했어요.'}</p>}
            </Field>
          )}
          {time && (
            <Field label="알림">
              <select value={alarm} onChange={(e) => setAlarm(e.target.value)} aria-label="알림">
                <option value="">없음</option>
                {OFFICE_ALARM_KEYS.map((k) => (
                  <option key={k} value={k}>
                    {OFFICE_ALARMS[k]}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <Field label="담당">
            <People base={base} ids={people} onChange={setPeople} allStaff={allStaff} onAllStaff={setAllStaff} picking={picking} setPicking={setPicking} />
          </Field>
          <Field label="태그">
            <div className="row wrap" role="radiogroup" aria-label="태그">
              {tags.map((t) => (
                <button key={t} type="button" role="radio" aria-checked={shownTag === t} className={`chip ${shownTag === t ? 'on' : ''}`} onClick={() => pickTag(t)}>
                  {t}
                </button>
              ))}
              {newTag == null ? (
                <button type="button" className="btn xs ghost" onClick={() => setNewTag('')}>
                  <Icon name="plus" size={14} />
                  태그
                </button>
              ) : (
                <span className="row lk-of-newtag">
                  <input value={newTag} maxLength={20} autoFocus placeholder="새 태그 이름" aria-label="새 태그 이름" onChange={(e) => setNewTag(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addTag()} />
                  <button type="button" className="btn xs" onClick={addTag}>
                    넣기
                  </button>
                </span>
              )}
            </div>
            {shownTag === '반차' && (
              <div className="row wrap lk-of-sub" role="radiogroup" aria-label="반차 종류">
                {LEAVE_PARTS.map((p) => (
                  <button key={p.key} type="button" role="radio" aria-checked={part === p.key} className={`chip ${part === p.key ? 'on' : ''}`} onClick={() => pickPart(p.key)}>
                    {p.label} ({p.days})
                  </button>
                ))}
              </div>
            )}
            {leaveDays != null ? (
              <p className="lk-of-minus">
                <Icon name="minus" size={14} />
                {leaveDays}일 차감
                {d2 ? ' (하루 기준 · 쉬는 날은 빼고 세요)' : ''}
              </p>
            ) : (
              <p className="xs mut">연차 · 반차 · 출장을 누르면 제목과 종일이 자동으로 채워져요.</p>
            )}
          </Field>
          <Field label="메모">
            <textarea value={memo} maxLength={2000} onChange={(e) => setMemo(e.target.value)} placeholder="회의 안건, 체크사항, 준비물 등" aria-label="메모" />
          </Field>
          <Field label="현장">
            <select value={projectId} onChange={(e) => setProjectId(e.target.value)} aria-label="현장">
              <option value="">현장 없음</option>
              {base.projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {projectLabel(p)}
                </option>
              ))}
            </select>
            {project && (
              <div className="lk-of-site">
                <p className="xs mut">이 현장 색으로 보이고, 현장 일정 달력에도 함께 나와요.</p>
                <dl>
                  {project.customerName && (
                    <>
                      <dt>고객</dt>
                      <dd>{project.customerName}</dd>
                    </>
                  )}
                  {project.customerPhone && (
                    <>
                      <dt>연락처</dt>
                      <dd>
                        <a href={`tel:${project.customerPhone}`}>{project.customerPhone}</a>
                      </dd>
                    </>
                  )}
                  {project.address && (
                    <>
                      <dt>주소</dt>
                      <dd>{project.address}</dd>
                    </>
                  )}
                </dl>
                {project.address && (
                  <button type="button" className="btn xs" onClick={() => setPlace(project.address)}>
                    장소로 넣기
                  </button>
                )}
              </div>
            )}
          </Field>
          <Field label="장소">
            <div className="row">
              <input className="grow" value={place} maxLength={120} onChange={(e) => setPlace(e.target.value)} placeholder="본사 상담실, 현장 주소 등" aria-label="장소" />
              <button type="button" className="btn sm" disabled={!place.trim()} onClick={() => (mapApp ? openMap(mapApp) : setAskMap(true))}>
                <Icon name="map" size={16} />
                길찾기
              </button>
            </div>
            <p className="xs mut">
              길찾기 앱: {mapApp ? MAP_APPS[mapApp] : '처음 누를 때 골라요'}{' '}
              <button type="button" className="lk-of-link" onClick={() => setAskMap((v) => !v)}>
                {mapApp ? '바꾸기' : '지금 고르기'}
              </button>
            </p>
            {askMap && (
              <div className="row wrap lk-of-sub" data-guard-skip>
                {(Object.keys(MAP_APPS) as MapApp[]).map((k) => (
                  <button
                    key={k}
                    type="button"
                    className={`chip ${mapApp === k ? 'on' : ''}`}
                    onClick={() => {
                      if (place.trim()) openMap(k);
                      else {
                        setMapApp(k);
                        setAskMap(false);
                      }
                    }}
                  >
                    {MAP_APPS[k]}
                  </button>
                ))}
              </div>
            )}
          </Field>
          {!event ? (
            <Field label="반복">
              <div className="row wrap">
                <select
                  className="lk-of-half"
                  value={repeat}
                  disabled={d2 != null}
                  onChange={(e) => {
                    setRepeat(e.target.value);
                    setUntil(addMonths(d1 || day0, OFFICE_REPEAT_DEFAULT_MONTHS));
                  }}
                  aria-label="반복"
                >
                  <option value="">반복 안 함</option>
                  {OFFICE_REPEAT_KEYS.map((k) => (
                    <option key={k} value={k}>
                      {OFFICE_REPEATS[k]}
                    </option>
                  ))}
                </select>
                {repeat && (
                  <>
                    <span className="sm mut">종료일</span>
                    <DateInput value={until} min={d1} max={addMonths(d1 || day0, OFFICE_REPEAT_MAX_MONTHS)} onChange={(e) => setUntil(e.target.value || addMonths(d1 || day0, OFFICE_REPEAT_DEFAULT_MONTHS))} aria-label="반복 종료일" />
                  </>
                )}
              </div>
              <p className="xs mut">{d2 != null ? '기간 일정은 반복할 수 없어요.' : repeat ? '종료일은 12개월 뒤까지 고를 수 있어요.' : '매주 회의처럼 되풀이되는 일정에 써요.'}</p>
            </Field>
          ) : (
            event.repeat && (
              <Field label="반복">
                <p className="sm lk-of-rep">
                  <Icon name="repeat" size={16} />
                  {OFFICE_REPEATS[event.repeat as keyof typeof OFFICE_REPEATS]} · {event.repeatUntil}까지. 고치면 반복 전체가 함께 바뀌어요.
                </p>
              </Field>
            )
          )}
          {canNotify && (
            <Field label="고객 미팅">
              <label className="lk-of-check">
                <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} />
                저장하고 고객에게 안내 보내기
              </label>
              <p className="xs mut">{(project?.customerName ?? '고객').replace(/\s*님$/, '')}님께 보낼 글이 바로 열려요. 날짜 · 시간 · 장소가 들어가고, 확인하고 바로 보내요.</p>
            </Field>
          )}
          <Field label="공개">
            <label className="lk-of-check">
              <input type="checkbox" checked={isPrivate} onChange={(e) => setPrivate(e.target.checked)} />
              비공개 (나만 보기)
            </label>
            <p className="xs mut">담당으로 넣은 사람은 비공개여도 볼 수 있어요.</p>
          </Field>
        </div>
      ) : (
        <div className="lk-of-form">
          <Field label="마감">
            <div className="row wrap">
              {start != null && (
                <>
                  <DateInput value={start} max={due || undefined} onChange={(e) => setStart(e.target.value || null)} aria-label="시작 날짜" />
                  <span className="mut">~</span>
                </>
              )}
              <DateInput value={due} min={start ?? undefined} onChange={(e) => setDue(e.target.value)} aria-label="마감 날짜" />
              {start == null ? (
                <button type="button" className="btn xs" onClick={() => setStart(due ? addDays(due, -1) : todayIso())}>
                  <Icon name="plus" size={14} />
                  기간
                </button>
              ) : (
                <button type="button" className="btn xs ghost" onClick={() => setStart(null)}>
                  <Icon name="x" size={14} />
                  기간 없애기
                </button>
              )}
              {dueTime == null && due && (
                <button type="button" className="btn xs" onClick={() => setDueTime('')}>
                  <Icon name="plus" size={14} />
                  시간
                </button>
              )}
            </div>
            {dueTime != null && due && (
              <div className="row wrap lk-of-sub">
                <input className="lk-of-time" value={dueTime} onChange={(e) => setDueTime(e.target.value)} placeholder="마감 시간 (예: 18:00, 오후 6시)" aria-label="마감 시간" />
                <button type="button" className="btn xs ghost" onClick={() => setDueTime(null)}>
                  <Icon name="x" size={14} />
                  종일로
                </button>
                {dueTime.trim() !== '' && <span className={`xs ${dueT ? 'mut' : 'lk-of-bad'}`}>{dueT ? `${timeLabel(dueT)}까지` : '시간을 읽지 못했어요.'}</span>}
              </div>
            )}
            {!due && <p className="xs mut">마감은 비워 둘 수 있어요.</p>}
            {check?.dueTask && <p className="xs mut">지금은 ‘{check.dueTask}’ 일정에 맞춰 움직여요. 날짜를 직접 바꾸면 연동이 풀려요.</p>}
          </Field>
          <Field label="담당자">
            <People base={base} ids={people} onChange={setPeople} picking={picking} setPicking={setPicking} />
            <p className="xs mut">{people.length > 1 ? '공동 업무예요 — 첫 사람이 대표 담당자예요.' : people.length === 0 ? '담당 미지정으로 저장돼요.' : '여러 명을 고르면 공동 업무가 돼요.'}</p>
          </Field>
          <Field label="태그">
            <div className="row wrap" role="radiogroup" aria-label="태그">
              {[...new Set([...base.tags, ...(tag ? [tag] : [])])]
                .filter((t) => !['반반차'].includes(t))
                .map((t) => (
                  <button key={t} type="button" role="radio" aria-checked={tag === t} className={`chip ${tag === t ? 'on' : ''}`} onClick={() => setTag(tag === t ? null : t)}>
                    {t}
                  </button>
                ))}
              {newTag == null ? (
                <button type="button" className="btn xs ghost" onClick={() => setNewTag('')}>
                  <Icon name="plus" size={14} />
                  태그
                </button>
              ) : (
                <span className="row lk-of-newtag">
                  <input value={newTag} maxLength={20} autoFocus placeholder="새 태그 이름" aria-label="새 태그 이름" onChange={(e) => setNewTag(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addTag()} />
                  <button type="button" className="btn xs" onClick={addTag}>
                    넣기
                  </button>
                </span>
              )}
            </div>
          </Field>
          <Field label="상세 내용">
            <textarea value={memo} maxLength={2000} onChange={(e) => setMemo(e.target.value)} placeholder="어디에 · 무엇을 · 어떻게 — 제목만으로 부족한 설명" aria-label="상세 내용" />
          </Field>
          {check && (
            <Field label="현장">
              <p className="sm">{projectLabel(project)} 체크리스트{check.trade ? ` · ${check.trade}` : ''}</p>
            </Field>
          )}
          {!todo && (
            <Field label="현장">
              <select value={projectId} onChange={(e) => setProjectId(e.target.value)} aria-label="현장">
                <option value="">현장 없음</option>
                {base.projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {projectLabel(p)}
                  </option>
                ))}
              </select>
              <p className="xs mut">{project ? `${projectLabel(project)} 체크리스트로 들어가요. 할 일 판에도 함께 보여요.` : '팀 업무로 저장돼요 (현장에 안 묶인 회사 할 일).'}</p>
            </Field>
          )}
          <Field label="공개 범위">
            <div className="row wrap" role="radiogroup" aria-label="공개 범위">
              {TODO_VISIBILITY_KEYS.map((k) => (
                <button key={k} type="button" role="radio" aria-checked={visibility === k} className={`chip ${visibility === k ? 'on' : ''}`} onClick={() => setVisibility(k)}>
                  {TODO_VISIBILITY[k].label}
                </button>
              ))}
            </div>
            <p className="xs mut">{TODO_VISIBILITY[visibility as keyof typeof TODO_VISIBILITY]?.desc}. 담당으로 지정한 사람은 공개 범위와 상관없이 볼 수 있어요.</p>
          </Field>
          <Field label="중요">
            <label className="lk-of-check">
              <input type="checkbox" checked={important} onChange={(e) => setImportant(e.target.checked)} />
              <Icon name="star" size={16} className={important ? 'lk-of-star on' : 'lk-of-star'} />
              중요 — 달력에도 보여요
            </label>
            {important && <p className="xs mut">{due ? '마감 날짜 칸에 바로 보여요.' : '마감 날짜를 고르면 그 날짜 칸에 보여요.'}</p>}
          </Field>
        </div>
      )}

      <div className="row">
        {editing && (
          <button type="button" className="btn dan" disabled={busy} onClick={remove}>
            <Icon name="trash" size={16} />
            삭제
          </button>
        )}
        <span className="grow" />
        <button type="button" className="btn" onClick={onClose}>
          취소
        </button>
        <button type="button" className="btn acc" disabled={busy} onClick={save}>
          {editing ? '저장' : '추가'}
        </button>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="lk-of-f">
      <div className="l">{label}</div>
      <div className="c">{children}</div>
    </div>
  );
}

/** 사람 여러 명 고르기: 칩(× 로 빼기) + [＋ 담당] 목록(이름 · 초성 찾기, 체크, 완료) + [전 직원] */
export function People({
  base,
  ids,
  onChange,
  allStaff,
  onAllStaff,
  picking,
  setPicking,
}: {
  base: { members: OfMember[] };
  ids: string[];
  onChange: (v: string[]) => void;
  allStaff?: boolean;
  onAllStaff?: (v: boolean) => void;
  picking: boolean;
  setPicking: (v: boolean) => void;
}) {
  const [q, setQ] = useState('');
  const list = base.members.filter((m) => nameMatch(m.name, q));
  const toggle = (id: string) => onChange(ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]);
  return (
    <div className="lk-of-people">
      <div className="row wrap">
        {allStaff ? (
          <span className="lk-of-who all">
            <Icon name="users" size={14} />
            전 직원
          </span>
        ) : (
          ids.map((id) => {
            const m = base.members.find((x) => x.id === id);
            return (
              <span key={id} className="lk-of-who">
                <i>{(m?.name ?? '?').slice(0, 1)}</i>
                {m?.name ?? '떠난 사람'}
                <button type="button" aria-label={`${m?.name ?? ''} 빼기`} onClick={() => onChange(ids.filter((x) => x !== id))}>
                  <Icon name="x" size={12} />
                </button>
              </span>
            );
          })
        )}
        {!allStaff && (
          <button type="button" className="btn xs" aria-expanded={picking} onClick={() => setPicking(!picking)}>
            <Icon name="plus" size={14} />
            담당
          </button>
        )}
        {onAllStaff && (
          <button
            type="button"
            className={`btn xs ${allStaff ? 'on' : ''}`}
            aria-pressed={!!allStaff}
            title="하계휴가 · 워크숍처럼 회사 전체 일정"
            onClick={() => {
              onAllStaff(!allStaff);
              setPicking(false);
            }}
          >
            전 직원
          </button>
        )}
      </div>
      {picking && !allStaff && (
        <div className="lk-of-pick">
          <div className="row">
            <b className="sm">담당 (여러 명 선택)</b>
            <span className="grow" />
            <span className="xs mut">{ids.length}명</span>
          </div>
          <input data-guard-skip value={q} onChange={(e) => setQ(e.target.value)} placeholder="이름 · 초성으로 찾기" aria-label="담당 찾기" />
          <div className="ls">
            {list.map((m) => (
              <label key={m.id}>
                <input type="checkbox" checked={ids.includes(m.id)} onChange={() => toggle(m.id)} />
                <i>{m.name.slice(0, 1)}</i>
                <span className="grow">{m.name}</span>
                {m.jobRole && <span className="xs mut">{m.jobRole}</span>}
              </label>
            ))}
            {!list.length && <p className="xs mut">찾는 사람이 없어요.</p>}
          </div>
          <div className="row">
            <button type="button" className="btn xs ghost" disabled={!ids.length} onClick={() => onChange([])}>
              모두 해제
            </button>
            <span className="grow" />
            <button type="button" className="btn xs on" onClick={() => setPicking(false)}>
              <Icon name="check" size={14} />
              완료
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
