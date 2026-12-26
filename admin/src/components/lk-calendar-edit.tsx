'use client';
import { useEffect, useState, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import css from './lk-calendar-edit.module.css';
import { api } from '@the-besir/web/client';
import { Icon, toast, type IconName } from '@the-besir/ui';
import { addDay, dayDiff, md, type BTask } from './board-lib';
import { ShortcutsDialog } from './board-dialogs';
function row(t: BTask, n = 0) {
  return {
    name: t.name,
    trade: t.trade,
    startDate: addDay(t.startDate, n),
    endDate: addDay(t.endDate, n),
    startTime: t.startTime,
    confirmed: t.confirmed,
    tentative: t.tentative,
    hideFromClient: t.hideFromClient,
    done: t.done,
    userIds: t.userIds,
    vendorIds: t.vendorIds,
    memo: t.memo,
  };
}
type Command = {
  method: 'POST' | 'PATCH' | 'REMOVE';
  items?: Record<string, unknown>[];
  ids?: string[];
};
export function CalendarEdit({
  base,
  tasks,
  changed,
  edit,
  tag,
  toolbar,
  children,
  onDay,
}: {
  base: string;
  tasks: BTask[];
  changed: () => void;
  edit: (t: Partial<BTask>) => void;
  /** ids: 이어진 막대처럼 여러 일정을 한 번에 태그할 때 */
  tag: (t: BTask, ids?: string[]) => void;
  toolbar: (tools: ReactNode) => ReactNode;
  /** slots: 고른 날짜 칸 안에 놓을 입력칸 · tagIds: [태그] 를 띄울 막대 */
  children: (c: { slots: Record<string, ReactNode>; tagIds: string[] }) => ReactNode;
  /** 있으면(휴대폰) 날짜를 눌렀을 때 고르지 않고 이걸 부른다 */
  onDay?: (d: string) => void;
}) {
  const [ids, select] = useState<string[]>([]),
    [day, pick] = useState(''),
    [anchor, start] = useState('');
  const [clip, copy] = useState<BTask[]>([]),
    [undo, remember] = useState<Command>();
  const [busy, lock] = useState(false),
    [help, show] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const drag = useRef<{
    list: BTask[];
    resize: boolean;
    origin: string;
  } | null>(null);
  const [a, b] = [anchor || day, day].sort();
  const selected = tasks.filter((t) =>
    ids.length ? ids.includes(t.id) : day && t.startDate <= b && t.endDate >= a,
  );
  function clear() {
    select([]);
    pick('');
    start('');
  }
  function choose(d: string, extend = false) {
    select([]);
    pick(d);
    if (!extend || !anchor) start(d);
    root.current?.focus({ preventScroll: true });
  }
  async function apply(cmd: Command, old?: Command, revert = false) {
    if (busy) return;
    lock(true);
    try {
      const result = await api<{ ids: string[] }>(
        base + '/tasks' + (cmd.method === 'REMOVE' ? '/remove' : ''),
        {
          method: cmd.method === 'PATCH' ? 'PATCH' : 'POST',
          body:
            cmd.method === 'REMOVE' ? { ids: cmd.ids } : { items: cmd.items },
        },
      );
      remember(
        revert
          ? undefined
          : cmd.method === 'POST'
            ? { method: 'REMOVE', ids: result.ids }
            : old,
      );
      clear();
      changed();
    } catch (e) {
      toast((e as Error).message);
      changed();
    } finally {
      lock(false);
    }
  }
  function remove() {
    if (
      selected.length &&
      confirm(
        '선택한 일정 ' +
          selected.length +
          '개를 지울까요? 되돌리면 일정은 다시 만들어지지만 체크리스트와의 연결은 복원되지 않아요.',
      )
    )
      void apply(
        { method: 'REMOVE', ids: selected.map((t) => t.id) },
        { method: 'POST', items: selected.map((t) => row(t)) },
      );
  }
  function paste(list: BTask[], d: string) {
    if (!list.length || !d) return;
    const delta = dayDiff(list.map((t) => t.startDate).sort()[0], d);
    void apply({ method: 'POST', items: list.map((t) => row(t, delta)) });
  }
  function patch(fields: Partial<BTask>) {
    void apply(
      {
        method: 'PATCH',
        items: selected.map((t) => ({ id: t.id, ...fields })),
      },
      {
        method: 'PATCH',
        items: selected.map((t) => ({
          id: t.id,
          ...Object.fromEntries(
            Object.keys(fields).map((k) => [k, t[k as keyof BTask]]),
          ),
        })),
      },
    );
  }
  const cell = (el: EventTarget) =>
    (el as HTMLElement).closest<HTMLElement>('[data-date]')?.dataset.date;
  /** 이어진 막대는 일정 여러 개가 한 줄이다. 그 막대에 든 일정 모두 */
  const members = (el: EventTarget, t: BTask) => {
    const list = (el as HTMLElement)
      .closest<HTMLElement>('[data-members]')
      ?.dataset.members?.split(',');
    const all = tasks.filter((x) => list?.includes(x.id));
    return all.length ? all : [t];
  };
  const dateAt = (x: number, y: number) =>
    document.elementsFromPoint(x, y).map(cell).find(Boolean);
  const [ctx, setCtx] = useState<{ x: number; y: number } | null>(null);
  const [rename, setRename] = useState<{
    ids: string[];
    name: string;
    box: DOMRect;
  } | null>(null);
  const ctxMenu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ctx) return;
    const off = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ctxMenu.current?.contains(e.target as Node)) setCtx(null);
    };
    document.addEventListener('pointerdown', off);
    document.addEventListener('keydown', off);
    window.addEventListener('scroll', off, true);
    ctxMenu.current?.querySelector('button')?.focus({ preventScroll: true });
    return () => {
      document.removeEventListener('pointerdown', off);
      document.removeEventListener('keydown', off);
      window.removeEventListener('scroll', off, true);
    };
  }, [ctx]);
  const task = (el: EventTarget) =>
    tasks.find(
      (t) =>
        t.id ===
        (el as HTMLElement).closest<HTMLElement>('[data-task]')?.dataset.task,
    );
  const [more, setMore] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const dock = useRef<HTMLDivElement>(null);
  const visible = selected.length > 0;
  const single = selected.length === 1;
  useEffect(() => {
    const grid = root.current,
      bar = dock.current;
    if (!visible || !grid || !bar) return;
    function position() {
      const rect = grid!.getBoundingClientRect();
      const edge = bar!.offsetWidth / 2 + 10;
      bar!.style.left =
        Math.max(
          edge,
          Math.min(innerWidth - edge, rect.left + rect.width / 2),
        ) + 'px';
    }
    position();
    const observer = new ResizeObserver(position);
    observer.observe(grid);
    observer.observe(bar);
    window.addEventListener('resize', position);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', position);
    };
  }, [visible]);
  useEffect(() => {
    if (!more) return;
    function outside(e: Event) {
      if (!menu.current?.contains(e.target as Node)) setMore(false);
    }
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setMore(false);
        trigger.current?.focus();
      }
    }
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    document.addEventListener('keydown', escape, true);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('keydown', escape, true);
    };
  }, [more]);
  useEffect(() => setMore(false), [ids, day]);
  const add = (name: string) =>
    void apply({
      method: 'POST',
      items: [{ name, startDate: a, endDate: b }],
    });
  const slots: Record<string, ReactNode> = day
    ? {
        [day]: (
          <form
            key={a + b}
            className="lk-cal-in no-print"
            onSubmit={(e) => {
              e.preventDefault();
              const name = String(new FormData(e.currentTarget).get('name')).trim();
              if (name) add(name);
            }}
          >
            <input
              data-guard-skip
              autoFocus
              name="name"
              aria-label={(a === b ? md(a) : `${md(a)}부터 ${md(b)}까지`) + ' 새 일정 이름'}
              placeholder={a === b ? '일정 적고 Enter' : `${md(a)}~${md(b)} 일정`}
              autoComplete="off"
              maxLength={60}
            />
            <span>
              <button type="button" onClick={() => edit({ startDate: a, endDate: b })}>
                자세히
              </button>
              {clip.length > 0 && (
                <button type="button" onClick={() => paste(clip, day)}>
                  붙여넣기 {clip.length}
                </button>
              )}
            </span>
          </form>
        ),
      }
    : {};
  const act = (f: () => void) => () => {
    setCtx(null);
    f();
  };
  const every = (k: 'confirmed' | 'tentative' | 'hideFromClient') =>
    selected.length > 0 && selected.every((t) => t[k]);
  return (
    <div
      className="lk-edit"
      style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 14 }}
    >
      {toolbar(
        <div className={css.tools + ' no-print'}>
          <button
            disabled={!undo || busy}
            onClick={() => undo && apply(undo, undefined, true)}
            aria-label="되돌리기"
          >
            되돌리기
          </button>
          <button className="keys" onClick={() => show(true)} aria-label="단축키">
            <Icon name="keyboard" size={16} />
            <span>단축키</span>
          </button>
        </div>,
      )}
      {visible &&
        createPortal(
          <div
            ref={dock}
            role="group"
            aria-label="선택한 일정 작업"
            className={css.dock + ' no-print'}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                clear();
                root.current?.focus({ preventScroll: true });
              }
            }}
          >
            <strong>
              {single && <span>{selected[0].name} · </span>}
              {selected.length}개 선택
            </strong>
            {single && (
              <button onClick={() => edit(selected[0])}>
                <Icon name="pen" size={16} />
                수정
              </button>
            )}
            <button
              onClick={() => {
                copy(selected);
                root.current?.focus({ preventScroll: true });
                toast('붙여넣을 날짜를 선택하세요');
              }}
            >
              <Icon name="copy" size={16} />
              복사
              <kbd>
                {/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'} C
              </kbd>
            </button>
            <button
              disabled={busy}
              onClick={() => patch({ confirmed: true, tentative: false })}
            >
              <Icon name="check" size={16} />
              확정
            </button>
            <div ref={menu} className={css.more}>
              <button
                ref={trigger}
                aria-expanded={more}
                onClick={() => setMore(!more)}
              >
                <Icon name="more" size={16} />
                더보기
              </button>
              {more && (
                <div className={css.popup} onClick={() => setMore(false)}>
                  <button
                    onClick={() => patch({ tentative: true, confirmed: false })}
                  >
                    미정
                  </button>
                  <button
                    onClick={() =>
                      patch({
                        hideFromClient: !selected.every(
                          (t) => t.hideFromClient,
                        ),
                      })
                    }
                  >
                    {selected.every((t) => t.hideFromClient)
                      ? '고객 공개'
                      : '고객 숨김'}
                  </button>
                  {single && (
                    <button onClick={() => tag(selected[0])}>태그</button>
                  )}
                  <button onClick={remove}>
                    삭제<kbd>Del</kbd>
                  </button>
                </div>
              )}
            </div>
            <button
              aria-label="선택 해제"
              title="선택 해제 (Esc)"
              onClick={clear}
            >
              <Icon name="x" size={16} />
            </button>
          </div>,
          document.body,
        )}
      <div
        ref={root}
        tabIndex={0}
        aria-label="현장 달력 편집"
        className="lk-keyboard"
        onKeyDown={(e) => {
          const cmd = e.ctrlKey || e.metaKey,
            k = e.key.toLowerCase();
          if (e.nativeEvent.isComposing) return;
          if (e.target instanceof HTMLInputElement) {
            // 칸 안에 글을 적는 중에는 글 다루기가 먼저다
            if (e.target.value ? e.key !== 'Escape' : e.key === 'Backspace')
              return;
          }
          if (cmd && ['c', 'v', 'z'].includes(k)) {
            e.preventDefault();
            if (k === 'c' && selected.length) copy(selected);
            if (k === 'v') paste(clip, day);
            if (k === 'z' && undo) void apply(undo, undefined, true);
            return;
          }
          if (e.key === 'Escape') {
            clear();
            root.current?.focus({ preventScroll: true });
          }
          if (e.key === 'Delete' || e.key === 'Backspace') {
            e.preventDefault();
            remove();
          }
          const delta: Record<string, number> = {
            ArrowLeft: -1,
            ArrowRight: 1,
            ArrowUp: -7,
            ArrowDown: 7,
            Tab: e.shiftKey ? -1 : 1,
          };
          if (day && delta[e.key]) {
            const d = addDay(day, delta[e.key]);
            if (root.current?.querySelector('[data-date="' + d + '"]')) {
              e.preventDefault();
              choose(d, e.shiftKey && e.key !== 'Tab');
            }
          }
        }}
        onClickCapture={(e) => {
          const t = task(e.target),
            d = cell(e.target);
          if (!t && !d) return;
          e.stopPropagation();
          e.preventDefault();
          if (d && onDay) return onDay(d);
          if (d) {
            choose(d, e.shiftKey);
            return;
          }
          if (t) {
            const mine = members(e.target, t).map((x) => x.id);
            if ((e.target as HTMLElement).closest('[data-tagbtn]'))
              return tag(t, mine);
            pick('');
            start('');
            select(
              e.shiftKey || e.ctrlKey || e.metaKey
                ? ids.includes(t.id)
                  ? ids.filter((x) => !mine.includes(x))
                  : [...ids, ...mine]
                : mine,
            );
            root.current?.focus({ preventScroll: true });
          }
        }}
        onDoubleClick={(e) => {
          const t = task(e.target);
          if (!t || onDay) return;
          const el = (e.target as HTMLElement).closest<HTMLElement>('[data-task]')!;
          setRename({
            ids: members(e.target, t).map((x) => x.id),
            name: t.name,
            box: el.getBoundingClientRect(),
          });
        }}
        onContextMenu={(e) => {
          const t = task(e.target);
          if (t) {
            e.preventDefault();
            const mine = members(e.target, t).map((x) => x.id);
            pick('');
            start('');
            if (!ids.includes(t.id)) select(mine);
            setCtx({
              x: Math.min(e.clientX, innerWidth - 208),
              y: Math.min(e.clientY, innerHeight - 300),
            });
          }
        }}
        onDragStart={(e) => {
          const t = task(e.target);
          if (!t) return;
          const el = (e.target as HTMLElement).closest<HTMLElement>(
            '[data-task]',
          )!;
          const list = members(e.target, t).sort((x, y) =>
            x.startDate.localeCompare(y.startDate),
          );
          drag.current = {
            list,
            // 여러 주에 걸친 막대는 어느 날을 잡았는지가 기준이다
            origin:
              dateAt(e.clientX, e.clientY) ||
              el.dataset.origin ||
              list[0].startDate,
            resize:
              !el.classList.contains('or') &&
              e.clientX > el.getBoundingClientRect().right - 10,
          };
          e.dataTransfer.setData('application/x-lk-task', t.id);
          e.dataTransfer.effectAllowed = 'copyMove';
        }}
        onDragOver={(e) => {
          if (drag.current) {
            e.preventDefault();
            e.dataTransfer.dropEffect =
              e.ctrlKey || e.metaKey ? 'copy' : 'move';
          }
        }}
        onDragEnd={() => {
          drag.current = null;
        }}
        onDrop={(e) => {
          const state = drag.current;
          if (!state) return;
          e.preventDefault();
          drag.current = null;
          const d = cell(e.target) || dateAt(e.clientX, e.clientY);
          if (!d) return;
          const { list, origin, resize } = state,
            offset = dayDiff(origin, d);
          if (e.ctrlKey || e.metaKey) {
            void apply({
              method: 'POST',
              items: list.map((t) => row(t, offset)),
            });
            return;
          }
          const last = list[list.length - 1];
          if (resize && d < last.startDate)
            return toast('종료일을 확인해 주세요.');
          const moved = resize ? [last] : list;
          if (!offset && !resize) return;
          void apply(
            {
              method: 'PATCH',
              items: moved.map((t) => ({
                id: t.id,
                startDate: resize ? t.startDate : addDay(t.startDate, offset),
                endDate: resize ? d : addDay(t.endDate, offset),
              })),
            },
            {
              method: 'PATCH',
              items: moved.map((t) => ({
                id: t.id,
                startDate: t.startDate,
                endDate: t.endDate,
              })),
            },
          );
        }}
      >
        {children({ slots, tagIds: onDay ? [] : ids })}
        <style>
          {[
            ...ids.map((id) => '[data-task="' + CSS.escape(id) + '"]'),
            ...(day
              ? Array.from(
                  { length: dayDiff(a, b) + 1 },
                  (_, i) => '[data-date="' + addDay(a, i) + '"]',
                )
              : []),
          ]
            .map(
              (k) =>
                '.lk-keyboard ' +
                k +
                '{outline:2px solid var(--tb-text);outline-offset:-2px}',
            )
            .join('')}
        </style>
      </div>
      {ctx &&
        selected.length > 0 &&
        createPortal(
          <div
            ref={ctxMenu}
            className="lk-menu lk-ctx"
            role="menu"
            style={{ left: ctx.x, top: ctx.y }}
          >
            {(
              [
                ['check', every('confirmed') ? '확정 풀기' : '확정', () => patch({ confirmed: !every('confirmed'), tentative: false })],
                ['triangle', every('tentative') ? '세모 지우기' : '세모 표시', () => patch({ tentative: !every('tentative'), confirmed: false })],
                ['eyeOff', every('hideFromClient') ? '고객에게 보이기' : '고객에게 숨기기', () => patch({ hideFromClient: !every('hideFromClient') })],
                ['users', '태그', () => tag(selected[0], selected.map((t) => t.id))],
                ['copy', '복사', () => { copy(selected); toast('붙여넣을 날짜를 선택하세요'); }],
                ['trash', '삭제', remove],
              ] as [IconName, string, () => void][]
            ).map(([icon, label, f]) => (
              <button
                key={icon}
                role="menuitem"
                className={icon === 'trash' ? 'red' : ''}
                onClick={act(f)}
              >
                <Icon name={icon} size={16} />
                {label}
              </button>
            ))}
          </div>,
          document.body,
        )}
      {rename &&
        createPortal(
          <input
            className="lk-cal-rename"
            data-guard-skip
            aria-label="일정 이름 고치기"
            autoFocus
            defaultValue={rename.name}
            maxLength={60}
            style={{
              left: rename.box.left,
              top: rename.box.top - 4,
              width: Math.max(140, rename.box.width),
            }}
            onFocus={(e) => e.currentTarget.select()}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === 'Enter') e.currentTarget.blur();
              if (e.key === 'Escape') {
                e.currentTarget.value = rename.name;
                e.currentTarget.blur();
              }
            }}
            onBlur={(e) => {
              const name = e.currentTarget.value.trim();
              setRename(null);
              if (!name || name === rename.name) return;
              void apply(
                { method: 'PATCH', items: rename.ids.map((id) => ({ id, name })) },
                { method: 'PATCH', items: rename.ids.map((id) => ({ id, name: rename.name })) },
              );
            }}
          />,
          document.body,
        )}
      {help && <ShortcutsDialog onClose={() => show(false)} />}
    </div>
  );
}
