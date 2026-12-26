'use client';
import { useState, useEffect } from 'react';
import Link from 'next/link';
import { useMe, api } from '@the-besir/web/client';
import { Card, Icon, toast } from '@the-besir/ui';
import {
  AUTO_GROUP,
  PROJECT_STATE_KEYS,
  autoGroupKey,
} from '@the-besir/shared';
import { ClientItems } from './client-items';
import { DateInput } from './date-field';
import { TimeText } from './lk-form';
import { HOME_CHANGED, QuickDialog } from './lk-quick';
import { Week, Chats, ProjectCards } from './lk-week';
import { mdShort, todayIso, type OfCheck, type OfTodo } from './office-lib';
import type { OfMemo } from './office-memo-dialog';
import { Create } from './projx-create';
import { Confirm, Modal, ago, usePxConfig, type Px } from './projx-kit';
import { StaffRequests } from './staff-requests';
export { Create };
export { Directory } from './projx-list';

/** 프로젝트 화면의 만들기 버튼. 홈의 빠른 추가는 lk-quick.tsx */
export function Quick(_: { only?: boolean }) {
  const { me } = useMe();
  const [open, set] = useState(false);
  if (me?.access.proj !== 'WRITE') return null;
  return (
    <div className="lk-bar">
      <button className="btn acc" onClick={() => set(true)}>
        <Icon name="plus" size={18} />새 프로젝트
      </button>
      {open && <Create close={() => set(false)} />}
    </div>
  );
}

function InlineTodo({ saved }: { saved: () => void }) {
  const [busy, lock] = useState(false);
  const [title, edit] = useState('');
  const [star, toggle] = useState(false);
  const [more, open] = useState(false);
  const [due, setDue] = useState('');
  const [start, setStart] = useState('');
  const [time, setTime] = useState('');
  return (
    <form
      className="lk-todo"
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
          e.preventDefault();
          e.currentTarget.requestSubmit();
        }
      }}
      onSubmit={async (e) => {
        e.preventDefault();
        if (!title.trim() || busy) return;
        if (start && !due) return toast('기간을 쓰려면 마감일을 골라 주세요.');
        if (start && due < start)
          return toast('마감일이 시작일보다 빨라요.');
        lock(true);
        try {
          await api('office/todos', {
            method: 'POST',
            body: {
              title: title.trim(),
              visibility: 'ME',
              important: star,
              dueDate: due || null,
              startDate: start || null,
              dueTime: due ? time || null : null,
            },
          });
          edit('');
          toggle(false);
          setDue('');
          setStart('');
          setTime('');
          open(false);
          saved();
        } catch (e) {
          toast((e as Error).message);
        } finally {
          lock(false);
        }
      }}
    >
      <div className="row">
        <input
          placeholder="내 할 일을 적고 Enter"
          aria-label="내 할 일"
          className="grow"
          value={title}
          onChange={(e) => edit(e.target.value)}
          maxLength={120}
        />
        <button
          type="button"
          className={`btn ghost lk-star ${star ? 'on' : ''}`}
          aria-pressed={star}
          aria-label="중요"
          title="중요"
          onClick={() => toggle(!star)}
        >
          <Icon name="star" size={18} />
        </button>
        <button disabled={busy || !title.trim()} className="btn">
          추가
        </button>
      </div>
      <div className="when">
        <DateInput
          value={due}
          aria-label="마감일"
          onChange={(e) => setDue(e.target.value)}
        />
        <button
          type="button"
          className="btn sm ghost"
          aria-expanded={more}
          onClick={() => open(!more)}
        >
          기간 · 마감 시간
          <Icon name="chevD" size={14} />
        </button>
      </div>
      {more && (
        <div className="lk-pair">
          <div>
            <label>시작일</label>
            <DateInput
              value={start}
              max={due || undefined}
              aria-label="시작일"
              onChange={(e) => setStart(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="lk-todo-t">마감 시간</label>
            <TimeText
              id="lk-todo-t"
              label="마감 시간"
              value={time}
              onChange={setTime}
              disabled={!due}
            />
          </div>
        </div>
      )}
    </form>
  );
}

const NOTES = '메모 체크리스트';
const personal = ['내 할 일', '공동 업무'];
const defaultSets: Record<string, string[]> = {
  '착공 전 프로젝트': ['QUOTING', 'PLANNED'],
  '진행중 프로젝트': ['IN_PROGRESS'],
  '중단·상담중 프로젝트': ['HALTED', 'ON_HOLD'],
  '완료 프로젝트': ['COMPLETED'],
};
const defaults = [
  '이번 주 일정',
  '채팅방',
  ...Object.keys(defaultSets),
  '고객 등록',
  'A/S 접수',
  NOTES,
  ...personal,
];
/** 한 줄을 다 쓰는 칸 */
const wide = ['이번 주 일정', NOTES];
const initiallyOff = ['채팅방', '중단·상담중 프로젝트', '완료 프로젝트'];
/** 따로 있던 두 칸(현장 체크리스트 · 고정 메모)은 한 칸으로 합쳤다 */
const OLD = ['현장 체크리스트', '고정 메모'];
const merged = (names: string[]) => [
  ...new Set(names.map((n) => (OLD.includes(n) ? NOTES : n))),
];
interface SiteMemo {
  id: string;
  title: string | null;
  content: string;
  projectId: string;
  project: string;
  tag: string;
  createdAt: string;
}

export function Work({ children }: { children: React.ReactNode }) {
  const { me } = useMe();
  const [rev, bump] = useState(0);
  const refresh = () => bump((x) => x + 1);
  useEffect(() => {
    window.addEventListener(HOME_CHANGED, refresh);
    return () => window.removeEventListener(HOME_CHANGED, refresh);
  }, []);
  const [tasks, set] = useState<{ todos: OfTodo[]; checks: OfCheck[] }>();
  const [company, note] = useState<OfMemo[]>([]);
  const [site, sites] = useState<SiteMemo[]>([]);
  const access = me?.access.proj;
  useEffect(() => {
    if (!access || access === 'NONE') return;
    let live = true;
    api<SiteMemo[]>('home/memos')
      .then((r) => live && sites(r))
      .catch((e) => toast(e.message));
    return () => {
      live = false;
    };
  }, [rev, access]);

  const [groups, group] = useState(defaultSets);
  const [projects, load] = useState<Px[]>([]);
  const [pins, pin] = useState<string[]>([]);
  const [order, sort] = useState(defaults);
  const [cfg] = usePxConfig();
  useEffect(() => {
    if (!access || access === 'NONE') return;
    let live = true;
    Promise.all([api<{ rows: Px[] }>('projx'), api<string[]>('projx/pins')])
      .then(([a, b]) => {
        if (live) {
          load(a.rows);
          pin(b);
        }
      })
      .catch((e) => toast(e.message));
    return () => {
      live = false;
    };
  }, [access, rev]);
  async function change(id: string) {
    const on = !pins.includes(id);
    try {
      await api('projx/' + id + '/pin', { method: 'PUT', body: { on } });
      pin((a) => (on ? [...a, id] : a.filter((x) => x !== id)));
    } catch (e) {
      toast((e as Error).message);
    }
  }

  const [off, hide] = useState<string[]>(initiallyOff);
  const key = 'lk-home-' + me?.user.id;
  const office = !!me?.access.office && me.access.office !== 'NONE';
  useEffect(() => {
    if (!office) return;
    let live = true;
    api<{ todos: OfTodo[]; checks: OfCheck[] }>('office/todos')
      .then((r) => live && set(r))
      .catch((e) => toast(e.message));
    api<{ memos: OfMemo[] }>('office/memos')
      .then((r) => live && note(r.memos.filter((m) => m.homePinned)))
      .catch((e) => toast(e.message));
    return () => {
      live = false;
    };
  }, [office, rev]);
  useEffect(() => {
    if (!me) return;
    let live = true;
    api<{
      groups: Record<string, string[]> | null;
      layout: { order: string[]; off: string[] } | null;
    }>('home/layout')
      .then((r) => {
        if (!live) return;
        const sets = r.groups || defaultSets;
        group(sets);
        const known = [
          ...defaults.filter(
            (k) => !(k in defaultSets) || Object.hasOwn(sets, k),
          ),
          ...Object.keys(sets).filter((k) => !defaults.includes(k)),
        ];
        const pref =
          r.layout || JSON.parse(localStorage.getItem(key) || 'null');
        if (pref) {
          const was: string[] = pref.order;
          sort([
            ...new Set([
              ...merged(was).filter((n) => known.includes(n)),
              ...known,
            ]),
          ]);
          // 합친 칸은 옛 두 칸을 모두 꺼 뒀을 때만 끈 것으로 본다
          const gone: string[] = OLD.every((n) => pref.off.includes(n))
            ? merged(pref.off)
            : pref.off;
          hide([
            ...gone.filter((k) => known.includes(k)),
            ...initiallyOff.filter((n) => known.includes(n) && !was.includes(n)),
          ]);
        } else sort(known);
      })
      .catch((e) => toast(e.message));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const save = (order: string[], off: string[]) => {
    sort(order);
    hide(off);
    localStorage.setItem(key, JSON.stringify({ order, off }));
    api('home/layout', { method: 'PATCH', body: { order, off } }).catch((e) =>
      toast(e.message),
    );
  };
  const allowed = (n: string) => {
    const has = (k: string) => !!me?.access[k] && me.access[k] !== 'NONE';
    if (n === NOTES) return has('office') || has('proj');
    return has(
      n === '이번 주 일정'
        ? 'sched'
        : n === '채팅방'
          ? 'chat'
          : n === 'A/S 접수'
            ? 'as'
            : personal.includes(n)
              ? 'office'
              : 'proj',
    );
  };
  const stateNames = (states: string[]) =>
    states.map((k) => cfg.labels[k as Px['state']] ?? k).join(' · ');
  /** 이름을 비워 둔 칸은 묶인 상태 이름이 곧 칸 이름이다 */
  const label = (n: string) =>
    n.startsWith(AUTO_GROUP) && groups[n] ? stateNames(groups[n]) : n;
  const [setting, configure] = useState(false);
  const shown = order.filter((n) => allowed(n) && !off.includes(n));
  // 짝 없이 남는 칸은 한 줄을 다 쓴다
  const full = new Set<string>();
  let open = '';
  for (const n of shown) {
    if (wide.includes(n)) {
      if (open) full.add(open);
      open = '';
      full.add(n);
    } else open = open ? '' : n;
  }
  if (open) full.add(open);

  const block = (n: string) => {
    if (n === '이번 주 일정') return <Week rev={rev} />;
    if (n === '채팅방') return <Chats />;
    if (n === '고객 등록') return <ClientItems />;
    if (n === 'A/S 접수') return children;
    if (n === NOTES)
      return (
        <Notes
          site={site}
          company={company}
          checks={tasks?.checks}
          refresh={refresh}
        />
      );
    if (groups[n])
      return (
        <ProjectCards
          title={label(n)}
          rows={projects}
          states={groups[n]}
          pins={pins}
          change={change}
        />
      );
    return (
      <Todos
        title={n}
        mine={n === '내 할 일'}
        todos={tasks?.todos}
        refresh={refresh}
      />
    );
  };
  if (!me) return null;
  return (
    <>
      {office && <StaffRequests compact />}
      {!!pins.length && (
        <ProjectCards
          title="고정한 프로젝트"
          states={PROJECT_STATE_KEYS}
          rows={projects.filter((p) => pins.includes(p.id))}
          pins={pins}
          change={change}
        />
      )}
      <div className="lk-work">
        {shown.map((n) => (
          <div key={n} className={full.has(n) ? 'full' : ''}>
            {block(n)}
          </div>
        ))}
      </div>
      <button className="btn lk-lay-open" onClick={() => configure(true)}>
        <Icon name="grid" size={18} />
        홈 화면 구성
      </button>
      {setting && (
        <Layout
          order={order}
          off={off}
          groups={groups}
          allowed={allowed}
          label={label}
          stateNames={stateNames}
          write={me.access.proj === 'WRITE'}
          save={save}
          onGroups={(next, order, off) => {
            group(next);
            save(order, off);
          }}
          onClose={() => configure(false)}
        />
      )}
    </>
  );
}

/** 홈 화면 구성 창: 순서 · 보이기는 나만, 프로젝트 칸은 회사 공용 */
function Layout({
  order,
  off,
  groups,
  allowed,
  label,
  stateNames,
  write,
  save,
  onGroups,
  onClose,
}: {
  order: string[];
  off: string[];
  groups: Record<string, string[]>;
  allowed: (n: string) => boolean;
  label: (n: string) => string;
  stateNames: (states: string[]) => string;
  write: boolean;
  save: (order: string[], off: string[]) => void;
  onGroups: (
    next: Record<string, string[]>,
    order: string[],
    off: string[],
  ) => void;
  onClose: () => void;
}) {
  const [cfg] = usePxConfig();
  const [edit, setEdit] = useState<{
    key: string | null;
    name: string;
    states: string[];
  } | null>(null);
  const [del, setDel] = useState<string | null>(null);
  const [drag, setDrag] = useState<string | null>(null);
  const [busy, lock] = useState(false);
  const rows = order.filter(allowed);
  /** 보이는 줄끼리 자리를 바꾼다 */
  const move = (n: string, to: string) => {
    const a = order.filter((x) => x !== n);
    a.splice(a.indexOf(to) + (order.indexOf(n) < order.indexOf(to) ? 1 : 0), 0, n);
    save(a, off);
  };
  /** old 칸을 next 이름으로 바꿔(없으면 지워) 회사 전체에 저장한다 */
  const store = async (
    next: Record<string, string[]>,
    old: string | null,
    name: string | null,
  ) => {
    const map = (xs: string[]) =>
      xs.flatMap((k) => (k === old ? (name ? [name] : []) : [k]));
    await api('home/groups', {
      method: 'PATCH',
      body: {
        groups: Object.entries(next).map(([name, states]) => ({ name, states })),
      },
    });
    onGroups(next, [...new Set([...map(order), ...Object.keys(next)])], map(off));
  };
  const saveGroup = async () => {
    if (!edit) return;
    const name = edit.name.trim() || autoGroupKey(edit.states);
    if (
      name !== edit.key &&
      (order.includes(name) || [...OLD, '+'].includes(name) || name in Object.prototype)
    )
      return toast('같은 이름의 칸이 있어요. 다른 이름을 적어 주세요.');
    lock(true);
    try {
      // 자리를 지키려고 같은 순서로 다시 만든다
      const next = Object.fromEntries(
        Object.entries(groups).map(([k, v]) =>
          k === edit.key ? [name, edit.states] : [k, v],
        ),
      );
      if (!edit.key) next[name] = edit.states;
      await store(next, edit.key, name);
      setEdit(null);
      toast('회사 전체 홈에 적용했어요.');
    } catch (e) {
      toast((e as Error).message);
    }
    lock(false);
  };
  if (edit)
    return (
      <Modal
        title={edit.key ? '프로젝트 칸 고치기' : '프로젝트 칸 추가'}
        onClose={() => setEdit(null)}
        head={
          edit.key && (
            <button
              className="btn sm ghost"
              data-guard-skip
              onClick={() => setDel(edit.key)}
            >
              칸 지우기
            </button>
          )
        }
        foot={
          <button
            className="btn acc"
            disabled={busy || !edit.states.length}
            onClick={() => void saveGroup()}
          >
            회사 전체에 적용
          </button>
        }
      >
        <p className="lk-warn">
          저장하면 회사 모두의 홈에 적용돼요. 새 칸은 모두에게 켜진 채로 생겨요.
        </p>
        <div className="fg">
          <div>
            <label htmlFor="lk-lay-n">칸 이름</label>
            <input
              id="lk-lay-n"
              maxLength={30}
              value={edit.name}
              onChange={(e) => setEdit({ ...edit, name: e.target.value })}
              placeholder={stateNames(edit.states) || '비워 두면 상태 이름을 써요'}
            />
          </div>
          <div>
            <label>담을 상태</label>
            <div className="lk-chips" role="group" aria-label="담을 상태">
              {PROJECT_STATE_KEYS.map((k) => {
                const on = edit.states.includes(k);
                return (
                  <button
                    key={k}
                    type="button"
                    className={`chip ${on ? 'on' : ''}`}
                    aria-pressed={on}
                    onClick={() =>
                      setEdit({
                        ...edit,
                        states: PROJECT_STATE_KEYS.filter((x) =>
                          x === k ? !on : edit.states.includes(x),
                        ),
                      })
                    }
                  >
                    {cfg.labels[k]}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
        {del && (
          <Confirm
            title="이 칸을 지울까요?"
            body="회사 모두의 홈에서 사라져요. 프로젝트는 그대로 있어요."
            yes="칸 지우기"
            danger
            onClose={() => setDel(null)}
            onYes={async () => {
              const next = { ...groups };
              delete next[del];
              await store(next, del, null);
              setEdit(null);
            }}
          />
        )}
      </Modal>
    );
  return (
    <Modal title="홈 화면 구성" onClose={onClose}>
      <p className="sm mut">
        순서와 보이기는 내 화면에만 적용돼요. 프로젝트 칸의 이름과 상태는 회사
        모두가 같이 써요. 칸 하나에 PC 12곳, 휴대폰 5곳까지 보여요.
      </p>
      <ul className="lk-lay" data-guard-skip>
        {rows.map((n, i) => (
          <li
            key={n}
            draggable
            className={drag === n ? 'drag' : ''}
            onDragStart={() => setDrag(n)}
            onDragEnd={() => setDrag(null)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={() => drag && drag !== n && move(drag, n)}
          >
            <Icon name="grip" size={16} />
            <label>
              <input
                type="checkbox"
                checked={!off.includes(n)}
                onChange={() =>
                  save(
                    order,
                    off.includes(n) ? off.filter((x) => x !== n) : [...off, n],
                  )
                }
              />
              <span>
                {label(n)}
                {groups[n] && !n.startsWith(AUTO_GROUP) && (
                  <small>{stateNames(groups[n])}</small>
                )}
              </span>
            </label>
            {groups[n] && write && (
              <button
                className="btn sm ghost"
                onClick={() =>
                  setEdit({
                    key: n,
                    name: n.startsWith(AUTO_GROUP) ? '' : n,
                    states: groups[n],
                  })
                }
              >
                고치기
              </button>
            )}
            <button
              className="btn sm ghost"
              disabled={!i}
              aria-label={`${label(n)} 위로`}
              onClick={() => move(n, rows[i - 1])}
            >
              <Icon name="chevD" size={16} style={{ transform: 'rotate(180deg)' }} />
            </button>
            <button
              className="btn sm ghost"
              disabled={i === rows.length - 1}
              aria-label={`${label(n)} 아래로`}
              onClick={() => move(n, rows[i + 1])}
            >
              <Icon name="chevD" size={16} />
            </button>
          </li>
        ))}
      </ul>
      {write && (
        <button
          className="btn"
          onClick={() => setEdit({ key: null, name: '', states: [] })}
        >
          <Icon name="plus" size={18} />
          프로젝트 칸 추가
        </button>
      )}
    </Modal>
  );
}

/** 메모 체크리스트: 왼쪽 메모 카드, 오른쪽 현장 체크리스트 */
function Notes({
  site,
  company,
  checks,
  refresh,
}: {
  site: SiteMemo[];
  company: OfMemo[];
  checks?: OfCheck[];
  refresh: () => void;
}) {
  const { me } = useMe();
  const [all, expand] = useState(false);
  const [more, unfold] = useState(false);
  const [dlg, open] = useState<'memo' | 'check' | null>(null);
  const memos = [...site, ...company];
  const rows = checks?.filter((t) => !t.doneAt) ?? [];
  const write = me?.access.proj === 'WRITE';
  const office = !!me?.access.office && me.access.office !== 'NONE';
  return (
    <Card>
      <div className="lk-notes">
        <section>
          <div className="lk-bar">
            <Link className="lk-sec" href="/office?view=memo">
              메모 <span className="n">{memos.length}</span>
            </Link>
            <span className="grow" />
            {write && (
              <button className="btn sm" onClick={() => open('memo')}>
                <Icon name="plus" size={16} />
                메모
              </button>
            )}
          </div>
          {!memos.length && <p className="sm mut">홈에 보이는 메모가 없어요.</p>}
          <div className="lk-memos">
            {memos.slice(0, all ? undefined : 6).map((m) => (
              <Link
                href={
                  'projectId' in m
                    ? '/proj/' + m.projectId + '?tab=memo'
                    : '/office?view=memo'
                }
                key={m.id}
              >
                <span className="hd">
                  <span className="tag">{m.tag}</span>
                  <small>{ago(m.createdAt)}</small>
                </span>
                {m.title && <b>{m.title}</b>}
                {m.content && <p>{m.content.slice(0, 160)}</p>}
                <small>{'project' in m ? m.project : '회사 메모'}</small>
              </Link>
            ))}
          </div>
          {memos.length > 6 && (
            <button className="btn sm ghost" onClick={() => expand(!all)}>
              {all ? '접기' : `메모 ${memos.length - 6}개 더 보기`}
            </button>
          )}
        </section>
        <section>
          <div className="lk-bar">
            <Link className="lk-sec" href="/office?view=todo">
              현장 체크리스트 <span className="n">{rows.length}</span>
            </Link>
            <span className="grow" />
            {write && (
              <button className="btn sm" onClick={() => open('check')}>
                <Icon name="plus" size={16} />
                항목
              </button>
            )}
          </div>
          {(checks || !office) && !rows.length && (
            <p className="sm mut">남은 항목이 없어요.</p>
          )}
          {rows.slice(0, more ? undefined : 10).map((t) => (
            <CheckRow
              key={t.id}
              row={t}
              path={'office/checks/' + t.id + '/done'}
              method="POST"
              sub={
                <Link href={'/proj/' + t.projectId + '?tab=list'}>
                  {t.project ?? '현장'}
                </Link>
              }
              refresh={refresh}
            />
          ))}
          {rows.length > 10 && (
            <button className="btn sm ghost" onClick={() => unfold(!more)}>
              {more ? '접기' : `${rows.length - 10}개 더 보기`}
            </button>
          )}
        </section>
      </div>
      {dlg && (
        <QuickDialog
          what={dlg}
          onClose={() => {
            open(null);
            refresh();
          }}
        />
      )}
    </Card>
  );
}

/** 체크하면 끝나는 한 줄 */
function CheckRow({
  row,
  path,
  method,
  sub,
  refresh,
}: {
  row: { title: string; dueDate: string | null; dueTime: string | null };
  path: string;
  method: 'POST' | 'PATCH';
  sub?: React.ReactNode;
  refresh: () => void;
}) {
  const { me } = useMe();
  const [busy, lock] = useState(false);
  const late = !!row.dueDate && row.dueDate < todayIso();
  return (
    <div className="lk-check">
      <label>
        <input
          type="checkbox"
          disabled={busy || me?.access.office !== 'WRITE'}
          checked={busy}
          onChange={async () => {
            lock(true);
            try {
              await api(path, { method, body: { done: true } });
              refresh();
            } catch (e) {
              toast((e as Error).message);
              lock(false);
            }
          }}
        />
        <span>{row.title}</span>
      </label>
      <span className="sub">
        {sub}
        {row.dueDate && (
          <span className={late ? 'red' : ''}>
            {mdShort(row.dueDate)}
            {row.dueTime ? ` ${row.dueTime}` : ''}
            {late ? ' 지남' : '까지'}
          </span>
        )}
      </span>
    </div>
  );
}

function Todos({
  title,
  mine,
  todos,
  refresh,
}: {
  title: string;
  mine: boolean;
  todos?: OfTodo[];
  refresh: () => void;
}) {
  const { me } = useMe();
  const rows =
    todos?.filter(
      (t) =>
        !t.doneAt &&
        (mine
          ? t.assigneeIds.length === 1 && t.assigneeIds[0] === me?.user.id
          : t.assigneeIds.length > 1),
    ) ?? [];
  return (
    <Card>
      <Link className="lk-sec" href="/office?view=todo">
        {title} <span className="n">{rows.length}</span>
      </Link>
      {mine && me?.access.office === 'WRITE' && <InlineTodo saved={refresh} />}
      {rows.map((t) => (
        <CheckRow
          key={t.id}
          row={t}
          path={'office/todos/' + t.id}
          method="PATCH"
          refresh={refresh}
        />
      ))}
      {todos && !rows.length && <p className="sm mut">남은 항목이 없어요.</p>}
    </Card>
  );
}
