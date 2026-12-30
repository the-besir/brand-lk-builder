'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { PROJECT_STATES, PROJECT_STATE_KEYS, type ProjectStateKey } from '@the-besir/shared';
import { Icon, toast, type IconName } from '@the-besir/ui';
import { api, useMe } from '@the-besir/web/client';
import { companyFileUrl, saveZip, useCompanyDrive, type CAsset, type CFolder } from './company-files';
import { useStored } from './office-lib';

interface DProject {
  id: string;
  name: string;
  alias: string | null;
  state: ProjectStateKey;
  year: number;
  docs: number;
  /** 현장 문서함 휴지통에 있는 자료 수 */
  trash?: number;
}
interface Doc {
  id: string;
  projectId: string;
  title: string;
  kind: string;
  sub?: string | null;
  updatedAt: string;
  shared: boolean;
  name: string;
  mime: string;
  size: number;
  url: string | null;
  byName: string | null;
}
/** 회사 폴더 파일과 현장 문서를 같은 줄로 */
interface Row {
  key: string;
  title: string;
  file: string;
  where: string;
  type: string;
  size: number;
  by: string;
  at: string;
  url: string | null;
  img: boolean;
  shared?: boolean;
  asset?: CAsset;
  projectId?: string;
}
/** 보고 있는 자리: '' 전체 · 'c:<폴더>' 회사 폴더('c:' 맨 위) · 'p:<현장>' 현장('p:' 모두) · 'trash' 휴지통 */
type Loc = '' | 'trash' | `c:${string}` | `p:${string}`;

const size = (n: number) => (n >= 1_048_576 ? `${(n / 1_048_576).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1024))}KB`);
const isImage = (name: string) => /\.(png|jpe?g|gif|webp|heic|avif)$/i.test(name);
const typeOf = (name: string, mime = '') => (mime === 'application/pdf' || /\.pdf$/i.test(name) ? 'PDF' : mime.startsWith('image/') || isImage(name) ? '사진' : name.includes('.') ? name.split('.').pop()!.toUpperCase().slice(0, 8) : '파일');
const ORDER: ProjectStateKey[] = ['IN_PROGRESS', 'PLANNED', 'QUOTING', 'COMPLETED', 'ON_HOLD', 'HALTED'];
const DRAG = 'application/x-lk-company';

/** 드라이브: 회사 폴더 · 모든 현장 문서함 · 휴지통을 나무 하나로 보고 한 번에 찾는다 (현장 자료 올리기는 그 현장 문서함에서) */
export function OfficeDrive() {
  const { me } = useMe();
  const write = me?.access.office === 'WRITE';
  const co = useCompanyDrive();
  const [data, setData] = useState<{ projects: DProject[]; docs: Doc[] } | null>(null);
  const [stack, setStack] = useState<{ items: Loc[]; i: number }>({ items: [''], i: 0 });
  const loc = stack.items[stack.i];
  const [q, setQ] = useState('');
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [sort, setSort] = useState<'at' | 'title' | 'size'>('at');
  const [mode, setMode] = useStored<'list' | 'grid'>('lk.office.driveView', 'list');
  const [guide, setGuide] = useStored<'open' | 'fold' | 'off'>('lk.office.driveGuide', 'open');
  const [openG, setOpenG] = useState<string[]>(['company', 'IN_PROGRESS']);
  const [menu, setMenu] = useState<{ x: number; y: number; folder?: CFolder; asset?: CAsset } | null>(null);
  const [over, setOver] = useState<string | null>(null);

  useEffect(() => {
    api<{ projects: DProject[]; docs: Doc[] }>('office/drive')
      .then(setData)
      .catch((e: Error) => toast(e.message));
  }, []);

  const go = (to: Loc) => {
    setQ('');
    setPicked([]);
    if (to !== loc) setStack({ items: [...stack.items.slice(0, stack.i + 1), to], i: stack.i + 1 });
  };
  const jump = (i: number) => {
    setQ('');
    setPicked([]);
    setStack({ ...stack, i });
  };

  const folders = co.data?.folders ?? [];
  const live = (co.data?.assets ?? []).filter((a) => !a.deleted);
  const gone = (co.data?.assets ?? []).filter((a) => a.deleted);
  /** 현장 문서함 휴지통 (현장마다 따로 있어 여기서는 개수와 가는 길만) */
  const binned = (data?.projects ?? []).filter((p) => (p.trash ?? 0) > 0);
  const binnedN = binned.reduce((n, p) => n + (p.trash ?? 0), 0);
  const inCompany = loc.startsWith('c:');
  const folderId = inCompany ? loc.slice(2) : '';
  const folder = folders.find((f) => f.id === folderId);
  const project = loc.startsWith('p:') ? data?.projects.find((p) => p.id === loc.slice(2)) : undefined;
  const bin = loc === 'trash';
  const term = q.trim().toLowerCase();

  const crumbs: { label: string; to: Loc }[] = [{ label: '드라이브', to: '' }];
  if (inCompany) {
    const up: CFolder[] = [];
    for (let f = folder; f; f = folders.find((x) => x.id === f!.parent)) up.unshift(f);
    crumbs.push({ label: '회사 폴더', to: 'c:' }, ...up.map((f) => ({ label: f.name, to: `c:${f.id}` as Loc })));
  } else if (loc.startsWith('p:')) {
    crumbs.push({ label: '프로젝트 드라이브', to: 'p:' });
    if (project) crumbs.push({ label: project.alias || project.name, to: loc });
  } else if (bin) crumbs.push({ label: '휴지통', to: 'trash' });

  const rows = useMemo<Row[]>(() => {
    const names = new Map((data?.projects ?? []).map((p) => [p.id, p.alias || p.name]));
    const fromCompany = (a: CAsset): Row => ({
      key: `c${a.id}`,
      title: a.name,
      file: a.name,
      where: co.path(a.folder).join(' › '),
      type: a.version > 1 ? `${typeOf(a.name)} · ${a.version}번째` : typeOf(a.name),
      size: a.size,
      by: a.by,
      at: a.at,
      url: a.deleted ? null : companyFileUrl(a.id),
      img: isImage(a.name),
      asset: a,
    });
    const fromDoc = (d: Doc): Row => ({
      key: `p${d.id}`,
      title: d.title,
      file: d.name,
      where: [names.get(d.projectId), d.kind, d.sub].filter(Boolean).join(' › '),
      type: typeOf(d.name, d.mime),
      size: d.size,
      by: d.byName ?? '',
      at: d.updatedAt,
      url: d.url,
      img: d.mime.startsWith('image/'),
      shared: d.shared,
      projectId: d.projectId,
    });
    const all = bin ? gone.map(fromCompany) : [...live.map(fromCompany), ...(data?.docs ?? []).map(fromDoc)];
    // 찾을 때는 보고 있는 자리와 상관없이 회사 폴더와 현장 자료를 함께 찾는다
    const list = term
      ? all.filter((r) => [r.title, r.file, r.where, r.by].join(' ').toLowerCase().includes(term))
      : all.filter((r) => bin || !loc || (inCompany ? r.asset?.folder === folderId : !!r.projectId && (loc === 'p:' || r.projectId === loc.slice(2))));
    return list.sort((a, b) => (sort === 'size' ? b.size - a.size : sort === 'title' ? a.title.localeCompare(b.title, 'ko') : b.at.localeCompare(a.at)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, co.data, loc, term, sort]);
  const subs = bin ? [] : term ? folders.filter((f) => f.name.toLowerCase().includes(term)) : inCompany ? folders.filter((f) => f.parent === folderId) : [];
  const countIn = (id: string) => live.filter((a) => a.folder === id).length;

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest('input,textarea,select,[contenteditable]') || document.querySelector('.modal.show')) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a' && !bin) {
        e.preventDefault();
        setSelecting(true);
        setPicked(rows.map((r) => r.key));
      } else if (e.key === 'Escape') {
        setSelecting(false);
        setPicked([]);
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [rows, bin]);

  const saveRows = async (list: Row[], as: string) => {
    if (list.some((r) => !r.url)) return toast('열 수 없는 파일은 빼고 골라 주세요.');
    setSaving(true);
    await saveZip(
      list.map((r, i) => ({ url: r.url!, size: r.size, name: r.asset ? co.zipName(r.asset, i) : `${i + 1}-${r.file.replace(/[\\/:*?"<>|]/g, '_')}` })),
      as,
    );
    setSaving(false);
  };

  const askName = (title: string, old = '') => {
    const v = prompt(title, old)?.trim();
    return v && v !== old ? v : null;
  };
  const addFolder = async (parent: string) => {
    const name = askName(parent ? '하위 폴더 이름' : '새 폴더 이름');
    if (name && (await co.change('add', parent, name))) setOpenG((g) => [...g, parent ? `f${parent}` : 'company']);
  };
  const folderMenu = (f: CFolder): MenuItem[] => {
    const peers = folders.filter((x) => x.parent === f.parent);
    return [
      {
        icon: 'pen',
        label: '이름 변경',
        run: () => {
          const name = askName('폴더 이름', f.name);
          if (name) void co.change('rename', f.id, name);
        },
      },
      { icon: 'arrowR', turn: -90, label: '위로 옮기기', off: peers[0] === f, run: () => void co.change('up', f.id) },
      { icon: 'arrowR', turn: 90, label: '아래로 옮기기', off: peers[peers.length - 1] === f, run: () => void co.change('down', f.id) },
      { icon: 'plus', label: '하위 폴더 만들기', run: () => void addFolder(f.id) },
      ...(co.data?.exec
        ? [
            {
              icon: 'lock' as IconName,
              label: f.locked ? '전용 잠금 풀기' : '대표 · 총괄 전용으로 잠그기',
              run: () => {
                if (!f.locked || confirm(`${f.name} 폴더의 잠금을 풀까요? 다른 직원도 안의 자료를 볼 수 있게 돼요.`)) void co.change('lock', f.id);
              },
            },
          ]
        : []),
      {
        icon: 'trash',
        label: '빈 폴더 삭제',
        run: async () => {
          if (confirm(`${f.name} 폴더를 지울까요? 비어 있는 폴더만 지울 수 있어요.`) && (await co.change('remove', f.id)) && folderId === f.id) go(`c:${f.parent}`);
        },
      },
    ];
  };
  const openMenu = (e: React.MouseEvent, m: { folder?: CFolder; asset?: CAsset }) => {
    if (!write) return;
    e.preventDefault();
    e.stopPropagation();
    const b = (e.currentTarget as HTMLElement).getBoundingClientRect();
    // 자판으로 열면 좌표가 0이라 단추 아래에 놓는다
    setMenu({ ...m, x: e.clientX || b.left, y: e.clientY || b.bottom });
  };
  const dropOn = (id: string) =>
    write
      ? {
          onDragOver: (e: React.DragEvent) => {
            if (!e.dataTransfer.types.includes(DRAG)) return;
            e.preventDefault();
            if (over !== id) setOver(id);
          },
          onDragLeave: () => setOver(null),
          onDrop: (e: React.DragEvent) => {
            e.preventDefault();
            setOver(null);
            const a = live.find((x) => x.id === e.dataTransfer.getData(DRAG));
            if (a && a.folder !== id) void co.change('move', a.id, id);
          },
        }
      : {};

  const groups = useMemo(() => {
    const out: { key: string; label: string; items: DProject[] }[] = [];
    for (const s of ORDER.filter((k) => PROJECT_STATE_KEYS.includes(k))) {
      const items = (data?.projects ?? []).filter((p) => p.state === s);
      if (!items.length) continue;
      if (s === 'COMPLETED' || s === 'ON_HOLD') {
        for (const y of [...new Set(items.map((p) => p.year))].sort((a, b) => b - a)) out.push({ key: `${s}${y}`, label: `${PROJECT_STATES[s].label} ${y}`, items: items.filter((p) => p.year === y) });
      } else out.push({ key: s, label: PROJECT_STATES[s].label, items });
    }
    return out;
  }, [data]);
  const toggle = (k: string) => setOpenG(openG.includes(k) ? openG.filter((x) => x !== k) : [...openG, k]);

  /** 회사 폴더 나무 (안쪽 폴더까지) */
  const branch = (parent: string, depth: number): React.ReactNode =>
    folders
      .filter((f) => f.parent === parent)
      .map((f) => {
        const kids = folders.some((x) => x.parent === f.id);
        const open = openG.includes(`f${f.id}`) || crumbs.some((c) => c.to === `c:${f.id}` && c.to !== loc);
        return (
          <div key={f.id}>
            <div className={`ln ${over === f.id ? 'over' : ''}`} onContextMenu={(e) => openMenu(e, { folder: f })} {...dropOn(f.id)}>
              <button type="button" className={`p ${loc === `c:${f.id}` ? 'on' : ''}`} style={{ paddingLeft: 12 + depth * 16 }} onClick={() => go(`c:${f.id}`)} onDoubleClick={() => kids && toggle(`f${f.id}`)}>
                <Icon name="folder" size={16} />
                <span className="grow">{f.name}</span>
                {f.locked && (
                  <span title="대표 · 총괄 전용">
                    <Icon name="lock" size={14} />
                  </span>
                )}
                <span className="n">{countIn(f.id)}</span>
              </button>
              {kids && (
                <button type="button" className="tw" aria-expanded={open} aria-label={`${f.name} 안쪽 폴더`} onClick={() => toggle(`f${f.id}`)}>
                  <Icon name="chevR" size={14} className={open ? 'down' : ''} />
                </button>
              )}
              {write && (
                <button type="button" className="tw" aria-label={`${f.name} 폴더 메뉴`} aria-haspopup="menu" onClick={(e) => openMenu(e, { folder: f })}>
                  <Icon name="more" size={16} />
                </button>
              )}
            </div>
            {kids && open && branch(f.id, depth + 1)}
          </div>
        );
      });

  const ready = !!data && (!!co.data || !!co.error);
  const openC = openG.includes('company');

  return (
    <div className="lk-of-drive">
      <div className="lk-of-head">
        <div>
          <h2>드라이브</h2>
          <p className="sm mut">회사 폴더와 모든 현장의 자료를 한 곳에서 찾아요.</p>
        </div>
        <span className="grow" />
        <button
          type="button"
          className="btn sm"
          disabled={saving || !live.length}
          onClick={async () => {
            setSaving(true);
            await saveZip(
              live.map((a, i) => ({ url: companyFileUrl(a.id), size: a.size, name: co.zipName(a, i) })),
              '회사자료.zip',
            );
            setSaving(false);
          }}
        >
          <Icon name="download" size={16} />
          회사 폴더 전체 저장 ({live.length})
        </button>
      </div>

      {guide !== 'off' && (
        <section className="guide" aria-label="사용법">
          <div className="row">
            <Icon name="info" size={16} />
            <b>드라이브 쓰는 법</b>
            <span className="grow" />
            <button type="button" className="btn xs ghost" aria-expanded={guide === 'open'} onClick={() => setGuide(guide === 'open' ? 'fold' : 'open')}>
              {guide === 'open' ? '접기' : '펼치기'}
            </button>
            <button type="button" className="btn xs ghost" onClick={() => setGuide('off')}>
              다시 보지 않기
            </button>
          </div>
          {guide === 'open' && (
            <ul>
              <li>회사 폴더는 오른쪽 클릭이나 점 세 개 단추로 이름 변경 · 순서 · 하위 폴더 · 잠금 · 삭제를 해요.</li>
              <li>파일을 왼쪽 폴더로 끌면 그 폴더로 옮겨져요.</li>
              <li>자물쇠가 있는 폴더는 대표 · 총괄만 봐요. ‘고객 공개’는 고객 페이지에도 보이는 자료예요.</li>
              <li>현장 자료는 여기서 찾아 열고, 올리기는 그 현장의 문서함에서 해요.</li>
            </ul>
          )}
        </section>
      )}

      <div className="lk-of-bar wrap">
        <button type="button" className="btn sm" aria-label="뒤로" disabled={!stack.i} onClick={() => jump(stack.i - 1)}>
          <Icon name="chevL" size={16} />
        </button>
        <button type="button" className="btn sm" aria-label="앞으로" disabled={stack.i === stack.items.length - 1} onClick={() => jump(stack.i + 1)}>
          <Icon name="chevR" size={16} />
        </button>
        <button type="button" className="btn sm" aria-label="위 폴더로" title="위 폴더로" disabled={!loc} onClick={() => go(crumbs[crumbs.length - 2]?.to ?? '')}>
          <Icon name="arrowR" size={16} style={{ transform: 'rotate(-90deg)' }} />
        </button>
        <nav className="crumb" aria-label="위치">
          {crumbs.map((c, i) => (
            <span key={c.to} className="c">
              {i > 0 && <Icon name="chevR" size={14} />}
              {i === crumbs.length - 1 ? (
                <b aria-current="page">{c.label}</b>
              ) : (
                <button type="button" onClick={() => go(c.to)}>
                  {c.label}
                </button>
              )}
            </span>
          ))}
        </nav>
        <span className="grow" />
        <span className="lk-of-search">
          <Icon name="search" size={16} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="이름 · 폴더 · 현장으로 찾기" aria-label="드라이브 전체에서 찾기" />
        </span>
      </div>
      <div className="lk-of-bar wrap">
        {inCompany && write && !term && (
          <>
            <label className={`btn sm acc ${co.busy ? 'off' : ''}`}>
              <Icon name="upload" size={16} />
              {co.busy ? '올리는 중' : '이 폴더에 올리기'}
              <input
                type="file"
                hidden
                multiple
                disabled={co.busy}
                onChange={(e) => {
                  const files = [...(e.target.files ?? [])];
                  e.target.value = '';
                  if (files.length) void co.upload(folderId, files);
                }}
              />
            </label>
            <button type="button" className="btn sm" disabled={co.busy} onClick={() => void addFolder(folderId)}>
              <Icon name="plus" size={16} />새 폴더
            </button>
          </>
        )}
        {project && (
          <Link className="btn sm acc" href={`/proj/${project.id}?tab=drive`}>
            <Icon name="upload" size={16} />이 현장 문서함에서 올리기
          </Link>
        )}
        <span className="sm mut">
          {term ? `‘${q.trim()}’ 찾은 자료 ${rows.length}개` : `자료 ${rows.length}개`}
        </span>
        <span className="grow" />
        {!bin && rows.length > 0 && (
          <button
            type="button"
            className="btn sm"
            onClick={() => {
              setPicked([]);
              setSelecting(!selecting);
            }}
          >
            {selecting ? '선택 끝내기' : '선택'}
          </button>
        )}
        {selecting && (
          <>
            <button type="button" className="btn sm" title="Ctrl(⌘) + A" onClick={() => setPicked(picked.length === rows.length ? [] : rows.map((r) => r.key))}>
              {picked.length === rows.length ? '전체 해제' : '전체 선택'}
            </button>
            <button type="button" className="btn sm acc" disabled={!picked.length || saving} onClick={() => void saveRows(rows.filter((r) => picked.includes(r.key)), '드라이브 자료.zip')}>
              {saving ? '모으는 중' : `${picked.length}개 저장`}
            </button>
          </>
        )}
        <select className="pick" aria-label="자료 정렬" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
          <option value="at">최근 수정순</option>
          <option value="title">이름순</option>
          <option value="size">크기순</option>
        </select>
        <div className="seg" role="radiogroup" aria-label="보기">
          <button type="button" role="radio" aria-checked={mode === 'list'} aria-label="줄로 보기" className={mode === 'list' ? 'on' : ''} onClick={() => setMode('list')}>
            <Icon name="list" size={16} />
          </button>
          <button type="button" role="radio" aria-checked={mode === 'grid'} aria-label="카드로 보기" className={mode === 'grid' ? 'on' : ''} onClick={() => setMode('grid')}>
            <Icon name="grid" size={16} />
          </button>
        </div>
      </div>

      {!ready ? (
        <p className="empty">불러오는 중이에요</p>
      ) : (
        <div className="two">
          <aside className="tree" aria-label="폴더">
            <button type="button" className={!loc ? 'on' : ''} onClick={() => go('')}>
              <Icon name="archive" size={16} />
              <span className="grow">전체 자료</span>
              <span className="n">{live.length + data.docs.length}</span>
            </button>
            <div>
              <div className={`ln head ${over === '' ? 'over' : ''}`} {...dropOn('')}>
                <button type="button" className={loc === 'c:' ? 'on' : ''} onClick={() => go('c:')}>
                  <span className="grow">회사 폴더</span>
                  <span className="n">{live.length}</span>
                </button>
                <button type="button" className="tw" aria-expanded={openC} aria-label="회사 폴더 펼치기" onClick={() => toggle('company')}>
                  <Icon name="chevR" size={14} className={openC ? 'down' : ''} />
                </button>
              </div>
              {openC && (co.error ? <p className="xs mut err">{co.error}</p> : branch('', 0))}
            </div>
            <div>
              <div className="ln head">
                <button type="button" className={loc === 'p:' ? 'on' : ''} onClick={() => go('p:')}>
                  <span className="grow">프로젝트 드라이브</span>
                  <span className="n">{data.docs.length}</span>
                </button>
              </div>
              {groups.map((g) => {
                const open = openG.includes(g.key) || g.items.some((p) => loc === `p:${p.id}`);
                return (
                  <div key={g.key}>
                    <button type="button" className="g" aria-expanded={open} onClick={() => toggle(g.key)}>
                      <Icon name="chevR" size={14} className={open ? 'down' : ''} />
                      <span className="grow">{g.label}</span>
                      <span className="n">{g.items.length}곳</span>
                    </button>
                    {open &&
                      g.items.map((p) => (
                        <button key={p.id} type="button" className={`p ${loc === `p:${p.id}` ? 'on' : ''}`} onClick={() => go(`p:${p.id}`)}>
                          <Icon name="folder" size={16} />
                          <span className="grow">{p.alias || p.name}</span>
                          <span className="n">{p.docs}</span>
                        </button>
                      ))}
                  </div>
                );
              })}
            </div>
            <button type="button" className={`bin ${bin ? 'on' : ''}`} onClick={() => go('trash')}>
              <Icon name="trash" size={16} />
              <span className="grow">휴지통</span>
              <span className="n">{gone.length + binnedN}</span>
            </button>
          </aside>

          <div className={`files ${mode}`}>
            {bin && !term && binned.length > 0 && (
              <div className="note" style={{ gridColumn: '1 / -1' }}>
                현장 문서함에서 지운 자료는 그 현장의 휴지통에 있어요.{' '}
                {binned.map((p, i) => (
                  <span key={p.id}>
                    {i > 0 && ' · '}
                    <Link href={`/proj/${p.id}?tab=drive`}>
                      {p.alias || p.name} {p.trash}개
                    </Link>
                  </span>
                ))}
              </div>
            )}
            {subs.map((f) => (
              <div key={f.id} className={`f dir ${over === f.id ? 'over' : ''}`} onContextMenu={(e) => openMenu(e, { folder: f })} {...dropOn(f.id)}>
                <button type="button" className="hit" onClick={() => go(`c:${f.id}`)}>
                  <span className="ic">
                    <Icon name="folder" size={mode === 'grid' ? 28 : 20} />
                  </span>
                  <span className="b">
                    <b>{f.name}</b>
                    <span className="xs mut">
                      {term ? `${co.path(f.parent).join(' › ')} · ` : ''}자료 {countIn(f.id)}개
                    </span>
                  </span>
                </button>
                {f.id.startsWith('base') && <span className="tag">회사 기본</span>}
                {f.locked && (
                  <span className="tag yel">
                    <Icon name="lock" size={12} /> 대표 · 총괄 전용
                  </span>
                )}
                {write && (
                  <button type="button" className="btn sm ghost mo" aria-label={`${f.name} 폴더 메뉴`} aria-haspopup="menu" onClick={(e) => openMenu(e, { folder: f })}>
                    <Icon name="more" size={16} />
                  </button>
                )}
              </div>
            ))}
            {rows.map((r) => {
              const on = picked.includes(r.key);
              const inner = (
                <>
                  {selecting && (
                    <span className={`pk ${on ? 'on' : ''}`} aria-hidden="true">
                      {on && <Icon name="check" size={14} />}
                    </span>
                  )}
                  <span className="ic">{mode === 'grid' && r.img && r.url && !r.asset ? <img src={r.url} alt="" loading="lazy" /> : <Icon name={r.img ? 'image' : 'file'} size={mode === 'grid' ? 28 : 20} />}</span>
                  <span className="b">
                    <b>{r.title}</b>
                    <span className="xs mut">
                      {(term || !loc || loc === 'p:' || project || bin) && `${r.where} · `}
                      {r.type} · {size(r.size)}
                    </span>
                  </span>
                  <span className="xs mut by">
                    {r.by && `${r.by} · `}
                    {r.at.slice(0, 10).replaceAll('-', '.')}
                  </span>
                </>
              );
              return (
                <div
                  key={r.key}
                  className={`f ${on ? 'sel' : ''}`}
                  draggable={write && !!r.asset && !bin && !selecting}
                  onDragStart={(e) => {
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData(DRAG, r.asset!.id);
                  }}
                  onContextMenu={(e) => r.asset && !bin && openMenu(e, { asset: r.asset })}
                >
                  {selecting ? (
                    <button type="button" className="hit" role="checkbox" aria-checked={on} aria-label={`${r.title} 고르기`} onClick={() => setPicked(on ? picked.filter((k) => k !== r.key) : [...picked, r.key])}>
                      {inner}
                    </button>
                  ) : r.url ? (
                    <a className="hit" href={r.url} draggable={false} {...(r.asset ? { download: r.file, title: '누르면 내려받아요' } : { target: '_blank', rel: 'noopener noreferrer', title: '새 탭에서 열어요' })}>
                      {inner}
                    </a>
                  ) : (
                    <div className="hit" title={bin ? undefined : '저장소가 꺼져 있어 열 수 없어요'}>
                      {inner}
                    </div>
                  )}
                  {r.shared && <span className="tag blu">고객 공개</span>}
                  {bin && write && (
                    <>
                      <button type="button" className="btn sm" disabled={co.busy} onClick={() => void co.change('restore', r.asset!.id)}>
                        되돌리기
                      </button>
                      {co.data?.exec && (
                        <button
                          type="button"
                          className="btn sm dan"
                          disabled={co.busy}
                          onClick={() => {
                            if (confirm(`${r.title} 파일을 완전히 지울까요? 다시 되돌릴 수 없어요.`)) void co.change('purge', r.asset!.id);
                          }}
                        >
                          완전히 지우기
                        </button>
                      )}
                    </>
                  )}
                  {!bin && !selecting && r.asset && write && (
                    <button type="button" className="btn sm ghost mo" aria-label={`${r.title} 메뉴`} aria-haspopup="menu" onClick={(e) => openMenu(e, { asset: r.asset })}>
                      <Icon name="more" size={16} />
                    </button>
                  )}
                </div>
              );
            })}
            {!rows.length && !subs.length && (
              <div className="empty">
                <p>{term ? '찾는 자료가 없어요.' : bin ? (binned.length ? '회사 폴더 휴지통은 비어 있어요.' : '휴지통이 비어 있어요.') : inCompany ? '아직 비어 있어요. [이 폴더에 올리기]로 첫 자료를 올려 보세요.' : '아직 올린 자료가 없어요. 현장의 문서함에서 도면 · 계약서 · 허가 서류를 올려 주세요.'}</p>
              </div>
            )}
          </div>
        </div>
      )}

      {menu && (
        <FloatMenu x={menu.x} y={menu.y} title={menu.folder?.name ?? menu.asset!.name} items={menu.folder ? folderMenu(menu.folder) : [{ icon: 'trash', label: '휴지통으로 보내기', run: () => void co.change('trash', menu.asset!.id) }]} onClose={() => setMenu(null)}>
          {menu.asset && (
            <label className="mv">
              <span>다른 폴더로 옮기기</span>
              <select
                value={menu.asset.folder}
                onChange={(e) => {
                  void co.change('move', menu.asset!.id, e.target.value);
                  setMenu(null);
                }}
              >
                <option value="">회사 폴더</option>
                {folders.map((f) => (
                  <option key={f.id} value={f.id}>
                    {co.path(f.id).slice(1).join(' › ')}
                  </option>
                ))}
              </select>
            </label>
          )}
        </FloatMenu>
      )}
    </div>
  );
}

interface MenuItem {
  icon: IconName;
  /** 아이콘 돌리기 (도) */
  turn?: number;
  label: string;
  off?: boolean;
  run: () => void;
}
/** 누른 자리에 뜨는 메뉴. 화면 밖으로 나가지 않게 밀어 넣는다 */
function FloatMenu({ x, y, title, items, onClose, children }: { x: number; y: number; title: string; items: MenuItem[]; onClose: () => void; children?: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState({ left: x, top: y });
  useEffect(() => {
    const b = ref.current!.getBoundingClientRect();
    setAt({ left: Math.max(8, Math.min(x, window.innerWidth - b.width - 8)), top: Math.max(8, Math.min(y, window.innerHeight - b.height - 8)) });
    ref.current!.querySelector<HTMLElement>('button:not(:disabled)')?.focus();
    const down = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && onClose();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') return onClose();
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      const list = [...ref.current!.querySelectorAll<HTMLElement>('button:not(:disabled)')];
      if (!list.length || (e.target as HTMLElement).tagName === 'SELECT') return;
      e.preventDefault();
      const i = list.indexOf(document.activeElement as HTMLElement);
      list[(i + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length].focus();
    };
    window.addEventListener('mousedown', down);
    window.addEventListener('keydown', key);
    window.addEventListener('resize', onClose);
    return () => {
      window.removeEventListener('mousedown', down);
      window.removeEventListener('keydown', key);
      window.removeEventListener('resize', onClose);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [x, y]);
  return (
    <div ref={ref} className="lk-of-menu" role="menu" aria-label={`${title} 메뉴`} style={at}>
      <p>{title}</p>
      {children}
      {items.map((m) => (
        <button
          key={m.label}
          type="button"
          role="menuitem"
          disabled={m.off}
          onClick={() => {
            onClose();
            m.run();
          }}
        >
          <Icon name={m.icon} size={16} style={m.turn ? { transform: `rotate(${m.turn}deg)` } : undefined} />
          {m.label}
        </button>
      ))}
    </div>
  );
}
