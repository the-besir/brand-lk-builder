'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { PROJECT_STATES, PROJECT_STATE_KEYS, PROJX_STATE_ORDER, type ProjectStateKey } from '@the-besir/shared';
import { Empty, Icon, toast } from '@the-besir/ui';
import { api, useCan, useMe } from '@the-besir/web/client';
import { Create } from './projx-create';
import { Confirm, Dot, Modal, StateBadge, hit, period, usePxConfig, warranty, type Labels, type Px } from './projx-kit';

/** 프로젝트 목록: 상태 칩 → 상태별 묶음 → 카드. 덜 쓰는 거르기 · 정렬은 [필터] 창에 둔다 */

type Basis = 'startDate' | 'contractDate';
type By = 'createdAt' | 'name' | 'startDate';
interface Filter {
  manager: string;
  basis: Basis;
  year: string;
  by: By;
  desc: boolean;
}
const FILTER0: Filter = { manager: '', basis: 'startDate', year: '', by: 'createdAt', desc: true };
type Trash = Px & { daysLeft: number };

export function Directory() {
  const { me } = useMe();
  const can = useCan();
  const write = me?.access.proj === 'WRITE';
  const [cfg, setCfg] = usePxConfig();
  const [rows, setRows] = useState<Px[] | null>(null);
  const [pins, setPins] = useState<string[]>([]);
  const [term, setTerm] = useState('');
  const [states, setStates] = useState<string[]>([]);
  const [f, setF] = useState<Filter>(FILTER0);
  const [open, setOpen] = useState<'filter' | 'labels' | 'trash' | 'new' | null>(null);
  const [edit, setEdit] = useState<Px>();
  const [del, setDel] = useState<Px>();

  useEffect(() => {
    setStates((new URLSearchParams(location.search).get('status') || '').split(',').filter((k) => k in PROJECT_STATES));
    Promise.all([api<{ rows: Px[] }>('projx'), api<string[]>('projx/pins')])
      .then(([a, b]) => {
        setRows(a.rows);
        setPins(b);
      })
      .catch((e: Error) => toast(e.message));
  }, []);

  /** 상태를 뺀 나머지로 거른 목록 (칩의 개수도 이것으로 센다) */
  const base = useMemo(() => {
    const digits = /^[0-9 -]+$/.test(term) ? term.replace(/\D/g, '') : '';
    return (rows ?? []).filter(
      (r) =>
        (!f.manager || (f.manager === 'none' ? !r.managerIds.length : r.managerIds.includes(f.manager))) &&
        (!f.year || !!r[f.basis]?.startsWith(f.year)) &&
        ([r.name, r.alias, r.address, r.customerName, r.customerPhone, ...r.extraCustomers.flatMap((c) => [c.name, c.phone]), ...r.managers.map((m) => m.name)].some((x) => hit(x, term)) ||
          (!!digits && [r.customerPhone, ...r.extraCustomers.map((c) => c.phone)].some((n) => n?.replace(/\D/g, '').includes(digits)))),
    );
  }, [rows, term, f]);
  const list = useMemo(
    () =>
      base
        .filter((r) => !states.length || states.includes(r.state))
        .sort((a, b) => Number(pins.includes(b.id)) - Number(pins.includes(a.id)) || Number(!a[f.by]) - Number(!b[f.by]) || (f.desc ? -1 : 1) * (a[f.by] ?? '').localeCompare(b[f.by] ?? '', 'ko')),
    [base, states, pins, f],
  );
  const groups = useMemo(() => {
    const m = new Map<string, Px[]>();
    for (const r of list) {
      const k = r.state === 'COMPLETED' ? `COMPLETED ${(r.completedOn || r.endDate)?.slice(0, 4) ?? ''}` : r.state;
      m.set(k, [...(m.get(k) ?? []), r]);
    }
    const at = (k: string) => PROJX_STATE_ORDER.indexOf(k.split(' ')[0] as ProjectStateKey);
    return [...m].sort(([a], [b]) => at(a) - at(b) || b.localeCompare(a));
  }, [list]);

  if (!rows) return <Empty>불러오는 중…</Empty>;
  const nFilter = Number(!!f.manager) + Number(!!f.year) + Number(f.by !== FILTER0.by || f.desc !== FILTER0.desc);
  const change = async (r: Px, state: ProjectStateKey) => {
    try {
      const next = await api<Px>(`projx/${r.id}`, { method: 'PATCH', body: { state } });
      setRows((a) => a!.map((x) => (x.id === next.id ? next : x)));
      toast(`${r.name} 상태를 '${cfg.labels[state]}'(으)로 바꿨어요.`);
    } catch (e) {
      toast((e as Error).message);
    }
  };
  const pin = async (r: Px) => {
    const on = pins.includes(r.id);
    try {
      await api(`projx/${r.id}/pin`, { method: 'PUT', body: { on: !on } });
      setPins((p) => (on ? p.filter((x) => x !== r.id) : [...p, r.id]));
    } catch (e) {
      toast((e as Error).message);
    }
  };

  return (
    <div className="lk-px">
      <div className="lk-bar">
        <div className="lk-find">
          <Icon name="search" size={16} />
          <input type="search" placeholder="현장 · 주소 · 고객 · 연락처 · 담당자" aria-label="프로젝트 찾기" value={term} onChange={(e) => setTerm(e.target.value)} />
        </div>
        <button className={`btn ${nFilter ? 'on' : ''}`} onClick={() => setOpen('filter')}>
          <Icon name="filter" size={16} />
          필터{nFilter > 0 && ` ${nFilter}`}
        </button>
        <span className="grow" />
        {write && (
          <>
            {can('set.label') && (
              <button className="btn" onClick={() => setOpen('labels')}>
                <Icon name="tag" size={16} />
                상태 이름
              </button>
            )}
            {can('proj.delete') && (
              <button className="btn" onClick={() => setOpen('trash')}>
                <Icon name="trash" size={16} />
                휴지통
              </button>
            )}
            <button className="btn acc new" onClick={() => setOpen('new')}>
              <Icon name="plus" size={18} />새 프로젝트
            </button>
          </>
        )}
      </div>
      <div className="lk-px-states" role="group" aria-label="상태로 거르기">
        <button className={`chip ${states.length ? '' : 'on'}`} aria-pressed={!states.length} onClick={() => setStates([])}>
          전체 {base.length}
        </button>
        {PROJX_STATE_ORDER.map((k) => (
          <button key={k} className={`chip ${states.includes(k) ? 'on' : ''}`} aria-pressed={states.includes(k)} onClick={() => setStates(states.length === 1 && states[0] === k ? [] : [k])}>
            {cfg.labels[k]} {base.filter((r) => r.state === k).length}
          </button>
        ))}
      </div>

      {!list.length && <Empty>{rows.length ? '조건에 맞는 프로젝트가 없어요.' : '아직 프로젝트가 없어요. 새 프로젝트를 만들어 보세요.'}</Empty>}
      {groups.map(([k, items]) => (
        <details key={k} className="lk-px-group" open={k !== 'ON_HOLD' || states.length > 0 || !!term}>
          <summary>
            <Icon name="chevD" size={18} />
            {cfg.labels[items[0]!.state]}
            {items[0]!.state === 'COMPLETED' && <span>{k.split(' ')[1] ? `${k.split(' ')[1]}년` : '준공 연도 미정'}</span>}
            <span>{items.length}</span>
          </summary>
          <div className="lk-px-grid">
            {items.map((r) => (
              <PxCard key={r.id} r={r} labels={cfg.labels} write={write} pinned={pins.includes(r.id)} onPin={() => pin(r)} onState={(s) => change(r, s)} onEdit={() => setEdit(r)} onDelete={() => setDel(r)} />
            ))}
          </div>
        </details>
      ))}

      {open === 'new' && <Create close={() => setOpen(null)} />}
      {open === 'filter' && <FilterDialog rows={rows} staff={cfg.staff} value={f} onClose={() => setOpen(null)} onDone={(v) => (setF(v), setOpen(null))} />}
      {open === 'labels' && <LabelsDialog labels={cfg.labels} onClose={() => setOpen(null)} onSaved={(labels) => setCfg({ ...cfg, labels })} />}
      {open === 'trash' && <TrashDialog onClose={() => setOpen(null)} onRestored={(r) => setRows((a) => [r, ...a!])} />}
      {edit && <Create close={() => setEdit(undefined)} row={edit} changed={(r) => setRows((a) => a!.map((x) => (x.id === r.id ? r : x)))} />}
      {del && (
        <Confirm
          title={`${del.name} 현장을 지울까요?`}
          body="휴지통으로 옮기고 고객 링크도 닫아요. 30일 안에는 되살릴 수 있어요."
          yes="삭제"
          danger
          onClose={() => setDel(undefined)}
          onYes={async () => {
            await api(`projx/${del.id}`, { method: 'DELETE' });
            setRows((a) => a!.filter((x) => x.id !== del.id));
          }}
        />
      )}
    </div>
  );
}

function PxCard({ r, labels, write, pinned, onPin, onState, onEdit, onDelete }: { r: Px; labels: Labels; write: boolean; pinned: boolean; onPin: () => void; onState: (s: ProjectStateKey) => void; onEdit: () => void; onDelete: () => void }) {
  const [menu, setMenu] = useState(false);
  const can = useCan();
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!menu) return;
    const off = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setMenu(false);
    document.addEventListener('mousedown', off);
    return () => document.removeEventListener('mousedown', off);
  }, [menu]);
  const w = r.state === 'COMPLETED' ? warranty(r) : null;
  return (
    <article className="lk-px-card">
      <div className="hd">
        <Dot p={r} />
        <Link href={`/proj/${r.id}`}>{r.name}</Link>
        <StateBadge state={r.state} labels={labels} disabled={!write} onPick={onState} />
      </div>
      <p>{[r.customerName || '고객 미정', r.areaText].filter(Boolean).join(' · ')}</p>
      <p>{r.address || '주소 없음'}</p>
      <p>{period(r) || '기간 미정'}</p>
      {r.situationMemo && <p className="now">{r.situationMemo}</p>}
      <div className="ft">
        <span className="who">{r.managers.map((m) => m.name).join(', ') || '담당자 없음'}</span>
        {w && <span className={`tag ${w.left < 0 ? '' : 'blu'}`}>A/S {w.left < 0 ? '만료' : w.left === 0 ? 'D-day' : `D-${w.left}`}</span>}
        <button className={`ic ${pinned ? 'pin' : ''}`} aria-label={pinned ? '홈 고정 풀기' : '홈에 고정'} title={pinned ? '홈 고정 풀기' : '홈에 고정'} aria-pressed={pinned} onClick={onPin}>
          <Icon name="star" size={18} />
        </button>
        {write && (
          <span className="lk-state" ref={ref}>
            <button className="ic" aria-label={`${r.name} 더보기`} aria-expanded={menu} aria-haspopup="menu" onClick={() => setMenu(!menu)}>
              <Icon name="settings" size={18} />
            </button>
            {menu && (
              <span className="lk-menu" role="menu" onClick={() => setMenu(false)}>
                <button role="menuitem" onClick={onEdit}>
                  편집
                </button>
                {can('proj.delete') && (
                  <button role="menuitem" className="red" onClick={onDelete}>
                    삭제
                  </button>
                )}
              </span>
            )}
          </span>
        )}
      </div>
    </article>
  );
}

function FilterDialog({ rows, staff, value, onClose, onDone }: { rows: Px[]; staff: { id: string; name: string }[]; value: Filter; onClose: () => void; onDone: (f: Filter) => void }) {
  const [f, setF] = useState(value);
  const years = [...new Set(rows.map((r) => r[f.basis]?.slice(0, 4)).filter((y): y is string => !!y))].sort().reverse();
  const chip = (on: boolean, label: string, go: () => void) => (
    <button key={label} type="button" className={`chip ${on ? 'on' : ''}`} aria-pressed={on} onClick={go}>
      {label}
    </button>
  );
  const none = rows.filter((r) => !r.managerIds.length).length;
  return (
    <Modal
      title="필터"
      onClose={onClose}
      foot={
        <>
          <button className="btn" onClick={() => setF(FILTER0)}>
            초기화
          </button>
          <button className="btn on" onClick={() => onDone(f)}>
            적용
          </button>
        </>
      }
    >
      <div className="fg" data-guard-skip>
        <div>
          <label>담당자</label>
          <div className="lk-chips">
            {chip(!f.manager, `전체 ${rows.length}`, () => setF({ ...f, manager: '' }))}
            {staff
              .map((u) => ({ ...u, n: rows.filter((r) => r.managerIds.includes(u.id)).length }))
              .filter((u) => u.n || u.id === f.manager)
              .map((u) => chip(f.manager === u.id, `${u.name} ${u.n}`, () => setF({ ...f, manager: u.id })))}
            {none > 0 && chip(f.manager === 'none', `담당자 없음 ${none}`, () => setF({ ...f, manager: 'none' }))}
          </div>
        </div>
        <div>
          <label>연도</label>
          <div className="seg lk-px-seg">
            {(
              [
                ['startDate', '착공일 기준'],
                ['contractDate', '계약일 기준'],
              ] as const
            ).map(([k, l]) => (
              <button key={k} type="button" className={f.basis === k ? 'on' : ''} onClick={() => setF({ ...f, basis: k, year: '' })}>
                {l}
              </button>
            ))}
          </div>
          <div className="lk-chips">
            {chip(!f.year, '전체', () => setF({ ...f, year: '' }))}
            {years.map((y) => chip(f.year === y, `${y}년 ${rows.filter((r) => r[f.basis]?.startsWith(y)).length}`, () => setF({ ...f, year: y })))}
          </div>
        </div>
        <div>
          <label>정렬</label>
          <div className="lk-chips">
            {(
              [
                ['createdAt', true, '최근 등록'],
                ['createdAt', false, '오래된 등록'],
                ['startDate', true, '최근 착공'],
                ['startDate', false, '이른 착공'],
                ['name', false, '이름 가나다'],
                ['name', true, '이름 거꾸로'],
              ] as const
            ).map(([by, desc, l]) => chip(f.by === by && f.desc === desc, l, () => setF({ ...f, by, desc })))}
          </div>
        </div>
      </div>
    </Modal>
  );
}

/** 상태 이름 바꾸기 (회사 공통) */
function LabelsDialog({ labels, onClose, onSaved }: { labels: Labels; onClose: () => void; onSaved: (l: Labels) => void }) {
  const [v, setV] = useState<Labels>(labels);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      onSaved(await api<Labels>('projx/config/labels', { method: 'PUT', body: { labels: v } }));
      toast('상태 이름을 바꿨어요.');
      onClose();
    } catch (e) {
      toast((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <Modal
      title="상태 이름 바꾸기"
      onClose={onClose}
      foot={
        <>
          <button className="btn" onClick={() => setV(Object.fromEntries(PROJECT_STATE_KEYS.map((k) => [k, PROJECT_STATES[k].label])) as Labels)}>
            기본 이름으로
          </button>
          <button className="btn acc" disabled={busy} onClick={save}>
            저장
          </button>
        </>
      }
    >
      <p className="sm mut">회사에서 쓰는 말로 바꿔 보세요. 모든 직원 화면에 같이 바뀌고, 10자까지 적을 수 있어요.</p>
      <div className="fg fg2">
        {PROJX_STATE_ORDER.map((k) => (
          <div key={k}>
            <label htmlFor={`st-${k}`}>{PROJECT_STATES[k].label}</label>
            <input id={`st-${k}`} value={v[k]} maxLength={10} placeholder={PROJECT_STATES[k].label} onChange={(e) => setV({ ...v, [k]: e.target.value })} />
          </div>
        ))}
      </div>
    </Modal>
  );
}

function TrashDialog({ onClose, onRestored }: { onClose: () => void; onRestored: (r: Px) => void }) {
  const [rows, setRows] = useState<Trash[] | null>(null);
  const [ask, setAsk] = useState<Trash | 'all' | null>(null);
  const [word, setWord] = useState('');
  useEffect(() => {
    api<Trash[]>('projx/trash')
      .then(setRows)
      .catch((e: Error) => toast(e.message));
  }, []);
  return (
    <>
      <Modal
        title="휴지통"
        onClose={onClose}
        foot={
          rows?.length ? (
            <button className="btn lk-danger" onClick={() => (setWord(''), setAsk('all'))}>
              휴지통 비우기
            </button>
          ) : undefined
        }
      >
        <p className="sm mut">지운 프로젝트는 30일 동안 여기에 있어요. 그 뒤에는 자료까지 저절로 지워져요.</p>
        {!rows && <p className="sm mut">불러오는 중…</p>}
        {rows?.length === 0 && <Empty>지운 프로젝트가 없어요.</Empty>}
        <div className="lk-px-trash">
          {rows?.map((r) => (
            <div key={r.id}>
              <div className="grow">
                <b>{r.name}</b>
                <small>{[r.customerName || '고객 미정', `${r.deletedAt?.slice(0, 10)} 삭제`, r.deletedBy, `${r.daysLeft}일 남음`].filter(Boolean).join(' · ')}</small>
              </div>
              <button
                className="btn sm"
                onClick={async () => {
                  try {
                    await api(`projx/${r.id}/restore`, { method: 'POST' });
                    setRows((a) => a!.filter((x) => x.id !== r.id));
                    onRestored(r);
                    toast('되살렸어요.');
                  } catch (e) {
                    toast((e as Error).message);
                  }
                }}
              >
                복구
              </button>
              <button className="btn sm lk-danger" onClick={() => setAsk(r)}>
                영구 삭제
              </button>
            </div>
          ))}
        </div>
      </Modal>
      {ask && (
        <Confirm
          title={ask === 'all' ? '휴지통을 비울까요?' : `${ask.name} 현장을 영구 삭제할까요?`}
          body={
            ask === 'all' ? (
              <>
                모든 현장과 자료가 지워지고 되살릴 수 없어요. 계속하려면 &lsquo;비우기&rsquo;라고 적어 주세요.
                <input aria-label="확인 글자" value={word} onChange={(e) => setWord(e.target.value)} placeholder="비우기" style={{ marginTop: 12 }} />
              </>
            ) : (
              '현장에 붙은 자료까지 지워지고 되살릴 수 없어요.'
            )
          }
          yes="영구 삭제"
          danger
          onClose={() => setAsk(null)}
          onYes={async () => {
            if (ask === 'all') {
              if (word.trim() !== '비우기') throw new Error("'비우기'라고 적어 주세요.");
              await api('projx/trash', { method: 'DELETE' });
              setRows([]);
            } else {
              await api(`projx/${ask.id}/purge`, { method: 'DELETE' });
              setRows((a) => a!.filter((x) => x.id !== ask.id));
            }
          }}
        />
      )}
    </>
  );
}
