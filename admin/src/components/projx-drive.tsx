'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DRIVE_SHOW, DRIVE_SHOW_KEYS, TRASH_DAYS, type DriveShow } from '@the-besir/shared';
import { Card, Empty, Icon, toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { uploadProjectDoc } from './interior';
import { Confirm, Lightbox, Modal, ago, fileSize, hit, ymd, type PxDetail } from './projx-kit';
import { AutoPhotos } from './projx-drive-photos';
import { saveZip } from './photo-tools';

/** 드라이브: 칸(폴더)마다 자료를 모으고, 고객 공개 · 새 버전 · 휴지통(30일)을 다룬다. 계약서 같은 자동 문서는 '공식 문서' 칸에 */

interface Version {
  id: string;
  no: number;
  url: string | null;
  byName: string | null;
  createdAt: string;
  size: number;
}
interface Doc {
  id: string;
  folder: string;
  sub: string | null;
  title: string;
  name: string;
  mime: string;
  size: number;
  url: string | null;
  shared: boolean;
  linked: boolean;
  byName: string | null;
  createdAt: string;
  root: string;
  deletedAt: string | null;
  deletedBy: string | null;
}
interface Folder {
  name: string;
  base: boolean;
  open: boolean;
  show: DriveShow;
  lock: boolean;
  subs: string[];
  count: number;
}
interface Drive {
  canManage: boolean;
  folders: Folder[];
  docs: (Doc & { versions: Version[] })[];
  trash: (Doc & { daysLeft: number })[];
  photoCount: number;
}
interface Official {
  key: string;
  label: string;
  state: string | null;
  tone: 'grn' | 'yel' | 'w';
  date: string | null;
  href: string;
}

const ACCEPT = '.jpg,.jpeg,.png,.webp,.heic,.pdf,.dwg,.dxf,.skp,.3dm,.rvt,.ifc,.hwp,.hwpx,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.csv,.txt,.zip,.7z,.ai,.psd,.mp4,.mov,.m4a,.mp3';
const ALL = '\u0000all';
const PHOTO = '\u0000photo';
const OFFICIAL = '\u0000official';
const TRASH = '\u0000trash';
const kindOf = (x: { mime: string; name: string }) => (x.mime.startsWith('image/') ? '사진' : (x.name.match(/\.([A-Za-z0-9]{2,5})$/)?.[1]?.toUpperCase() ?? '파일'));
const extOf = (n: string) => n.match(/\.[A-Za-z0-9]{2,5}$/)?.[0] ?? '';
const SORTS = { new: '최근 올린 순', name: '이름순', size: '큰 파일부터' } as const;
type Sort = keyof typeof SORTS;
const VIEW = 'lk-drive-view';

export function DriveTab({ p, canWrite, onTab }: { p: PxDetail; canWrite: boolean; onTab?: (tab: string, sub?: string) => void }) {
  const [d, setD] = useState<Drive | null>(null);
  const [official, setOfficial] = useState<Official[]>([]);
  const [cur, setCur] = useState<string>(()=>typeof window==='undefined'?ALL:new URLSearchParams(location.search).get('folder')||ALL);
  const [sub, setSub] = useState<string | null>(null);
  const [trail, setTrail] = useState<{ list: { cur: string; sub: string | null }[]; at: number }>(() => ({ list: [{ cur, sub: null }], at: 0 }));
  const [mode, setMode] = useState<'icon' | 'list'>(() => (typeof window !== 'undefined' && localStorage.getItem(VIEW) === 'list' ? 'list' : 'icon'));
  const [sort, setSort] = useState<Sort>('new');
  const [menu, setMenu] = useState<{ x: number; y: number; id: string } | null>(null);
  const [place, setPlace] = useState(false);
  const [help, setHelp] = useState(false);
  const [q, setQ] = useState('');
  const [sel, setSel] = useState<string[]>([]);
  const [view, setView] = useState<number | null>(null);
  const [edit, setEdit] = useState<string | null>(null);
  const [folders, setFolders] = useState(false);
  const [ask, setAsk] = useState<'trash' | 'empty' | { purge: Doc } | null>(null);
  const [busy, setBusy] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const base = `projx/${p.id}/drive`;

  const reload = useCallback(() => {
    api<Drive>(base)
      .then(setD)
      .catch((e: Error) => toast(e.message));
  }, [base]);
  useEffect(reload, [reload]);
  useEffect(() => {
    api<{ official: Official[] }>(`projects/${p.id}/docs`)
      .then((x) => setOfficial(x.official))
      .catch(() => undefined);
  }, [p.id]);

  const run = async (path: string, method: string, body?: object, msg?: string) => {
    try {
      setD(await api<Drive>(`${base}${path}`, { method, body }));
      if (msg) toast(msg);
      return true;
    } catch (e) {
      toast((e as Error).message);
      return false;
    }
  };

  // 고른 칸이 없어졌으면(이름 바꿈 · 삭제) 첫 칸으로
  const folder = d?.folders.find((f) => f.name === cur) ?? null;
  useEffect(() => {
    if (d && cur !== OFFICIAL && cur !== TRASH && cur !== ALL && cur !== PHOTO && !d.folders.some((f) => f.name === cur)) setCur(ALL);
  }, [d, cur]);
  useEffect(() => setSel([]), [cur, sub]);
  /** 칸 옮기기. 앞뒤로 오갈 수 있게 지나온 길을 남긴다 */
  const go = (c: string, s: string | null = null) => {
    if (c === cur && s === sub) return;
    setQ('');
    setCur(c);
    setSub(s);
    setTrail((t) => ({ list: [...t.list.slice(0, t.at + 1), { cur: c, sub: s }].slice(-50), at: Math.min(t.at + 1, 49) }));
  };
  const step = (by: number) => {
    const to = trail.list[trail.at + by];
    if (!to) return;
    setCur(to.cur);
    setSub(to.sub);
    setTrail({ ...trail, at: trail.at + by });
  };

  const list = useMemo(() => {
    if (!d) return [];
    const s = q.trim();
    // 찾을 때는 모든 칸에서 찾는다
    const rows = s ? d.docs.filter((x) => hit(x.title, s) || hit(x.name, s)) : d.docs.filter((x) => x.folder === cur && (sub === null || (x.sub ?? '') === sub));
    return [...rows].sort((a, b) => (sort === 'name' ? a.title.localeCompare(b.title, 'ko', { numeric: true }) : sort === 'size' ? b.size - a.size : b.createdAt.localeCompare(a.createdAt)));
  }, [d, q, cur, sub, sort]);

  // Ctrl+A 모두 고르기 · Delete 휴지통 · Esc 고르기 풀기 (창이 떠 있거나 글을 쓰는 중에는 쉬기)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest('input, textarea, select, [contenteditable]') || document.querySelector('[role="dialog"]')) return;
      if ((e.metaKey || e.ctrlKey) && e.key === 'a' && list.length) {
        e.preventDefault();
        setSel(list.map((x) => x.id));
      } else if (e.key === 'Escape') {
        setMenu(null);
        setSel([]);
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && canWrite && sel.length) setAsk('trash');
    };
    const shut = () => setMenu(null);
    window.addEventListener('keydown', onKey);
    window.addEventListener('click', shut);
    window.addEventListener('scroll', shut, true);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('click', shut);
      window.removeEventListener('scroll', shut, true);
    };
  }, [list, sel, canWrite]);

  const upload = async (files: File[], versionOf?: Doc) => {
    if (!files.length || !folder) return;
    let ok = 0;
    for (const [i, f] of files.entries()) {
      setBusy(`올리는 중 ${i + 1}/${files.length}`);
      try {
        if (f.size > 50 * 1024 * 1024) throw new Error('파일 하나는 50MB 까지 올릴 수 있어요.');
        const fileId = await uploadProjectDoc(f);
        const body = versionOf
          ? { fileId, folder: versionOf.folder, sub: versionOf.sub ?? undefined, title: versionOf.title, versionOf: versionOf.id }
          : { fileId, folder: folder.name, sub: sub || undefined, title: f.name.replace(/\.[^.]+$/, '').slice(0, 100) || '이름 없는 자료' };
        setD(await api<Drive>(base, { method: 'POST', body }));
        ok++;
      } catch (e) {
        toast((e as Error).message);
        break;
      }
    }
    setBusy('');
    if (ok) toast(versionOf ? '새 버전을 올렸어요.' : `${ok}개 올렸어요.`);
  };

  if (!d) return <Empty>불러오는 중…</Empty>;
  const editing = edit ? (d.docs.find((x) => x.id === edit) ?? null) : null;
  const searching = !!q.trim();
  const subs = folder ? [...new Set([...folder.subs, ...d.docs.filter((x) => x.folder === folder.name && x.sub).map((x) => x.sub!)])] : [];
  const total = (rows: { size: number }[]) => fileSize(rows.reduce((a, x) => a + x.size, 0));
  const chosen = d.docs.filter((x) => sel.includes(x.id));
  const zip = (rows: Doc[], name: string) => saveZip(rows.map((x) => ({ url: x.url, name: [cur === ALL ? x.folder : '', x.sub, x.title.toLowerCase().endsWith(extOf(x.name).toLowerCase()) ? x.title : `${x.title}${extOf(x.name)}`].filter(Boolean).join(' - ') })), `${p.alias || p.name} ${name}`, setBusy);
  const nameOf = (c: string) => (c === ALL ? '전체' : c === PHOTO ? '현장 사진 (자동)' : c === OFFICIAL ? '공식 문서' : c === TRASH ? '휴지통' : c);
  const openMenu = (e: React.MouseEvent, id: string) => {
    e.preventDefault();
    if (!sel.includes(id)) setSel([id]);
    setMenu({ x: Math.min(e.clientX, window.innerWidth - 200), y: Math.min(e.clientY, window.innerHeight - 240), id });
  };
  const setView2 = (m: 'icon' | 'list') => {
    setMode(m);
    try {
      localStorage.setItem(VIEW, m);
    } catch {
      /* 기억만 못 한다 */
    }
  };
  const toggle = (id: string) => setSel((v) => (v.includes(id) ? v.filter((x) => x !== id) : [...v, id]));

  return (
    <div className="lk-dv">
      <nav className="lk-dv-side" aria-label="칸">
        <button className={cur === ALL ? 'on' : ''} onClick={() => go(ALL)}>
          <Icon name="grid" size={18} />
          <span>전체</span>
          <i>{d.docs.length}</i>
        </button>
        <button className={cur === OFFICIAL ? 'on' : ''} onClick={() => go(OFFICIAL)}>
          <Icon name="file" size={18} />
          <span>공식 문서</span>
          <i>{official.length}</i>
        </button>
        <button className={cur === PHOTO ? 'on' : ''} onClick={() => go(PHOTO)}>
          <Icon name="image" size={18} />
          <span>현장 사진</span>
          <i>{d.photoCount}</i>
        </button>
        {d.folders.map((f) => (
          <button key={f.name} className={cur === f.name ? 'on' : ''} onClick={() => go(f.name)}>
            <Icon name="folder" size={18} />
            <span>{f.name}</span>
            {f.open && <Icon name="eye" size={14} />}
            {f.lock && <Icon name="lock" size={14} />}
            <i>{f.count}</i>
          </button>
        ))}
        <button className={cur === TRASH ? 'on' : ''} onClick={() => go(TRASH)}>
          <Icon name="trash" size={18} />
          <span>휴지통</span>
          <i>{d.trash.length}</i>
        </button>
        {d.canManage && canWrite && (
          <button className="set" onClick={() => setFolders(true)}>
            <Icon name="settings" size={18} />
            <span>칸 정리</span>
          </button>
        )}
        <p>올린 자료 {total(d.docs)}</p>
      </nav>

      <div className="lk-dv-main">
        <div className="lk-dv-path">
          <button className="btn sm" disabled={trail.at === 0} onClick={() => step(-1)} aria-label="뒤로">
            <Icon name="chevL" size={16} />
          </button>
          <button className="btn sm" disabled={trail.at >= trail.list.length - 1} onClick={() => step(1)} aria-label="앞으로">
            <Icon name="chevR" size={16} />
          </button>
          <button className="btn sm" disabled={cur === ALL} onClick={() => (sub !== null ? go(cur) : go(ALL))} aria-label="위 칸으로">
            <Icon name="chevD" size={16} style={{ transform: 'rotate(180deg)' }} />
          </button>
          <nav aria-label="지금 위치">
            <button onClick={() => go(ALL)}>전체</button>
            {cur !== ALL && (
              <>
                <Icon name="chevR" size={14} />
                <button onClick={() => go(cur)}>{nameOf(cur)}</button>
              </>
            )}
            {sub && (
              <>
                <Icon name="chevR" size={14} />
                <button onClick={() => undefined}>{sub}</button>
              </>
            )}
          </nav>
          <span className="grow" />
          <button className="btn sm ghost" onClick={() => setHelp(true)}>
            사용법
          </button>
        </div>
        {cur === ALL && !searching ? (
          <>
            <div className="lk-bar">
              <h3 className="lk-sec">
                전체 <span className="n">{d.docs.length}개 · {total(d.docs)}</span>
              </h3>
              <span className="grow" />
              <label className="lk-find">
                <Icon name="search" size={16} />
                <input data-guard-skip value={q} onChange={(e) => setQ(e.target.value)} placeholder="모든 칸에서 찾기" aria-label="자료 찾기" />
              </label>
              <button className="btn sm" disabled={!!busy || !d.docs.length} onClick={() => zip(d.docs, '자료 전체')}>
                <Icon name="download" size={16} />
                {busy || '모두 받기'}
              </button>
            </div>
            <div className="lk-dv-zones">
              <button onClick={() => go(OFFICIAL)}>
                <Icon name="file" size={24} />
                <b>공식 문서</b>
                <span>{official.length}개</span>
              </button>
              <button onClick={() => go(PHOTO)}>
                <Icon name="image" size={24} />
                <b>현장 사진</b>
                <span>{d.photoCount}장 · 저절로 모여요</span>
              </button>
              {d.folders.map((f) => {
                const rows = d.docs.filter((x) => x.folder === f.name);
                return (
                  <button key={f.name} onClick={() => go(f.name)}>
                    <Icon name={f.lock ? 'lock' : 'folder'} size={24} />
                    <b>{f.name}</b>
                    <span>{rows.length ? `${rows.length}개 · ${total(rows)}` : '비어 있어요'}</span>
                    {f.show !== 'off' && <span className="tag blu">{f.show === 'all' ? '고객 공개' : `${DRIVE_SHOW[f.show]} 공개`}</span>}
                  </button>
                );
              })}
            </div>
          </>
        ) : cur === PHOTO && !searching ? (
          <AutoPhotos p={p} onManage={onTab ? () => onTab('site', 'photo') : undefined} />
        ) : cur === OFFICIAL && !searching ? (
          <>
            <h3 className="lk-sec">
              공식 문서 <span className="n">{official.length}</span>
            </h3>
            <p className="sm mut">견적 · 계약 · 준공처럼 일하면서 저절로 만들어지는 문서예요. 열어서 &lsquo;인쇄 · PDF로 저장&rsquo;을 누르면 내려받을 수 있어요.</p>
            {official.length === 0 ? (
              <Card>
                <Empty>아직 만들어진 문서가 없어요.</Empty>
              </Card>
            ) : (
              <div className="lk-dv-list">
                {official.map((o) => (
                  <a key={o.key} className="lk-dv-row" href={o.href} target="_blank" rel="noreferrer">
                    <span className="ico">
                      <Icon name="printer" size={20} />
                    </span>
                    <span className="grow">
                      <b>{o.label}</b>
                      <small>{o.date ? ymd(o.date) : '날짜 없음'}</small>
                    </span>
                    {o.state && <span className={`tag ${o.tone === 'w' ? '' : o.tone}`}>{o.state}</span>}
                    <Icon name="ext" size={16} />
                  </a>
                ))}
              </div>
            )}
          </>
        ) : cur === TRASH && !searching ? (
          <>
            <div className="lk-bar">
              <h3 className="lk-sec">
                휴지통 <span className="n">{d.trash.length}</span>
              </h3>
              <span className="grow" />
              {canWrite && d.trash.length > 0 && (
                <button className="btn sm lk-danger" onClick={() => setAsk('empty')}>
                  휴지통 비우기
                </button>
              )}
            </div>
            <p className="sm mut">지운 자료는 {TRASH_DAYS}일 동안 여기 있다가 저절로 없어져요. 휴지통에 있는 동안은 고객 페이지에서도 안 보여요.</p>
            {d.trash.length === 0 ? (
              <Card>
                <Empty>휴지통이 비어 있어요.</Empty>
              </Card>
            ) : (
              <div className="lk-dv-list">
                {d.trash.map((x) => (
                  <div key={x.id} className="lk-dv-row">
                    <span className="ico">
                      <Icon name={x.mime.startsWith('image/') ? 'image' : 'file'} size={20} />
                    </span>
                    <span className="grow">
                      <b>{x.title}</b>
                      <small>
                        {x.folder}
                        {x.sub ? ` / ${x.sub}` : ''} · {x.deletedBy ?? ''} 님이 지움 · {x.daysLeft}일 남음
                      </small>
                    </span>
                    {canWrite && (
                      <>
                        <button className="btn sm" onClick={() => run(`/${x.id}/restore`, 'POST', undefined, '되살렸어요.')}>
                          복구
                        </button>
                        <button className="btn sm lk-danger" onClick={() => setAsk({ purge: x })}>
                          영구삭제
                        </button>
                      </>
                    )}
                  </div>
                ))}
              </div>
            )}
          </>
        ) : (
          <>
            <div className="lk-bar">
              <h3 className="lk-sec">
                {searching ? '찾은 자료' : (folder?.name ?? '')} <span className="n">{list.length}개 · {total(list)}</span>
              </h3>
              {!searching && folder && folder.show !== 'off' && <span className="tag blu">{folder.show === 'all' ? '고객 공개' : `${DRIVE_SHOW[folder.show]} 공개`}</span>}
              {!searching && folder?.lock && <span className="tag">대표 · 총괄 전용</span>}
              <span className="grow" />
              <label className="lk-find">
                <Icon name="search" size={16} />
                <input data-guard-skip value={q} onChange={(e) => setQ(e.target.value)} placeholder="자료 이름으로 찾기" aria-label="자료 찾기" />
              </label>
              <select data-guard-skip className="lk-st-sel" value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="줄 세우기">
                {Object.entries(SORTS).map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </select>
              <span className="seg" role="group" aria-label="보기 모양">
                <button className={mode === 'icon' ? 'on' : ''} aria-pressed={mode === 'icon'} aria-label="그림으로 보기" onClick={() => setView2('icon')}>
                  <Icon name="grid" size={16} />
                </button>
                <button className={mode === 'list' ? 'on' : ''} aria-pressed={mode === 'list'} aria-label="줄로 보기" onClick={() => setView2('list')}>
                  <Icon name="list" size={16} />
                </button>
              </span>
              {list.length > 0 && !sel.length && (
                <button className="btn sm" disabled={!!busy} onClick={() => zip(list, searching ? '찾은 자료' : (sub || nameOf(cur)))}>
                  <Icon name="download" size={16} />
                  모두 받기
                </button>
              )}
              {canWrite && !searching && folder && (
                <button className="btn sm acc" disabled={!!busy} onClick={() => input.current?.click()}>
                  <Icon name="upload" size={16} />
                  {busy || '자료 올리기'}
                </button>
              )}
            </div>
            {sel.length > 0 && (
              <div className="lk-dv-sel" role="status">
                <b>
                  {sel.length}개 고름 · {total(chosen)}
                </b>
                <span className="grow" />
                <button className="btn sm" onClick={() => setSel(sel.length === list.length ? [] : list.map((x) => x.id))}>
                  {sel.length === list.length ? '모두 풀기' : '모두 고르기'}
                </button>
                <button className="btn sm" disabled={!!busy} onClick={() => zip(chosen, '고른 자료')}>
                  <Icon name="download" size={16} />
                  {busy || 'ZIP 으로 받기'}
                </button>
                {canWrite && (
                  <>
                    <button className="btn sm" onClick={() => setPlace(true)}>
                      옮기기 · 복사
                    </button>
                    <button className="btn sm lk-danger" onClick={() => setAsk('trash')}>
                      <Icon name="trash" size={16} />
                      휴지통으로
                    </button>
                  </>
                )}
              </div>
            )}
            {!searching && subs.length > 0 && (
              <div className="lk-chips" role="group" aria-label="하위 폴더">
                <button className={`chip ${sub === null ? 'on' : ''}`} onClick={() => go(cur)}>
                  전체
                </button>
                <button className={`chip ${sub === '' ? 'on' : ''}`} onClick={() => go(cur, '')}>
                  바로 아래
                </button>
                {subs.map((s) => (
                  <button key={s} className={`chip ${sub === s ? 'on' : ''}`} onClick={() => go(cur, s)}>
                    {s}
                  </button>
                ))}
              </div>
            )}
            {folder && folder.show !== 'off' && !searching && <p className="note">이 칸에 올린 {folder.show === 'photo' ? '사진' : folder.show === 'file' ? '파일(사진 빼고)' : '자료'}은 고객 페이지에 바로 보여요. 자료마다 따로 끌 수 있어요.</p>}
            {list.length === 0 ? (
              <div
                className="lk-dv-drop"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  if (canWrite && !searching) void upload([...e.dataTransfer.files]);
                }}
              >
                <Icon name="folder" size={28} />
                <b>{searching ? '찾는 자료가 없어요.' : '아직 자료가 없어요.'}</b>
                {!searching && canWrite && <span>사진 · PDF · 도면 · 한글 · 엑셀 파일을 여기에 끌어다 놓거나 &lsquo;자료 올리기&rsquo;를 눌러 주세요.</span>}
              </div>
            ) : mode === 'list' ? (
              <div className="lk-dv-tbl" onDragOver={(e) => e.preventDefault()} onDrop={(e) => (e.preventDefault(), canWrite && !searching && void upload([...e.dataTransfer.files]))}>
                <div className="hd">
                  <input type="checkbox" aria-label="모두 고르기" checked={sel.length === list.length} onChange={() => setSel(sel.length === list.length ? [] : list.map((x) => x.id))} />
                  <span>이름</span>
                  <span>종류</span>
                  <span>크기</span>
                  <span>올린 사람</span>
                  <span>올린 날</span>
                  <span />
                </div>
                {list.map((x, i) => (
                  <div key={x.id} className={sel.includes(x.id) ? 'on' : ''} onContextMenu={(e) => openMenu(e, x.id)}>
                    <input type="checkbox" aria-label={`${x.title} 고르기`} checked={sel.includes(x.id)} onChange={() => toggle(x.id)} />
                    <button className="nm" onClick={() => setView(i)}>
                      <Icon name={x.mime.startsWith('image/') ? 'image' : 'file'} size={18} />
                      <b title={x.title}>{x.title}</b>
                      {(searching || x.sub) && <small>{searching ? x.folder : x.sub}</small>}
                      {x.shared && <Icon name="eye" size={14} />}
                    </button>
                    <span>{kindOf(x)}</span>
                    <span>{fileSize(x.size)}</span>
                    <span>{x.byName ?? '알 수 없음'}</span>
                    <span>{ymd(x.createdAt)}</span>
                    <button className="btn xs" onClick={() => setEdit(x.id)}>
                      {canWrite ? '관리' : '자세히'}
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <div
                className="lk-dv-grid"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  if (canWrite && !searching) void upload([...e.dataTransfer.files]);
                }}
              >
                {list.map((x, i) => (
                  <div key={x.id} className={`lk-dv-card ${sel.includes(x.id) ? 'on' : ''}`} onContextMenu={(e) => openMenu(e, x.id)}>
                    <button className="pv" onClick={() => setView(i)} aria-label={`${x.title} 미리보기`}>
                      {x.url && x.mime.startsWith('image/') ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={x.url} alt="" loading="lazy" />
                      ) : (
                        <span className="ft">
                          <Icon name={x.mime.startsWith('image/') ? 'image' : 'file'} size={28} />
                          {kindOf(x)}
                        </span>
                      )}
                    </button>
                    <label className="ck" aria-label={`${x.title} 고르기`}>
                      <input type="checkbox" checked={sel.includes(x.id)} onChange={() => toggle(x.id)} />
                    </label>
                    <div className="tx">
                      <b title={x.title}>{x.title}</b>
                      <small>
                        {fileSize(x.size)} · {x.byName ?? '알 수 없음'} · {ago(x.createdAt)}
                      </small>
                      <div className="row">
                        {searching && <span className="tag">{x.folder}</span>}
                        {x.sub && <span className="tag">{x.sub}</span>}
                        {x.versions.length > 1 && <span className="tag">버전 {x.versions.length}</span>}
                        {x.shared && <span className="tag blu">고객 공개</span>}
                        <span className="grow" />
                        <button className="btn xs" onClick={() => setEdit(x.id)}>
                          {canWrite ? '관리' : '자세히'}
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>

      <input
        ref={input}
        type="file"
        accept={ACCEPT}
        multiple
        hidden
        onChange={(e) => {
          void upload([...(e.target.files ?? [])]);
          e.target.value = '';
        }}
      />
      {menu && (
        <div className="lk-menu lk-dv-ctx" role="menu" style={{ left: menu.x, top: menu.y }} onClick={(e) => e.stopPropagation()}>
          <button role="menuitem" onClick={() => (setView(list.findIndex((x) => x.id === menu.id)), setMenu(null))}>
            열어 보기
          </button>
          <button role="menuitem" onClick={() => (void zip(chosen, '고른 자료'), setMenu(null))}>
            {sel.length > 1 ? `${sel.length}개 받기` : '받기'}
          </button>
          {canWrite && (
            <>
              <button role="menuitem" onClick={() => (setPlace(true), setMenu(null))}>
                옮기기 · 복사
              </button>
              <button role="menuitem" onClick={() => (setEdit(menu.id), setMenu(null))}>
                이름 · 공개 고치기
              </button>
              <button role="menuitem" className="red" onClick={() => (setAsk('trash'), setMenu(null))}>
                휴지통으로
              </button>
            </>
          )}
        </div>
      )}
      {place && (
        <PlaceDialog
          docs={chosen}
          folders={d.folders}
          onClose={() => setPlace(false)}
          onGo={async (how, to, toSub) => {
            if (how === 'copy') {
              if (!(await run('/copy', 'POST', { ids: sel, folder: to, sub: toSub || undefined }, `${sel.length}개를 '${to}' 칸에 복사했어요.`))) return;
            } else {
              for (const x of chosen) if (!(await run(`/${x.id}`, 'PATCH', { folder: to, sub: toSub || null }))) return;
              toast(`${chosen.length}개를 '${to}' 칸으로 옮겼어요.`);
            }
            setPlace(false);
            setSel([]);
          }}
        />
      )}
      {help && (
        <Modal title="드라이브 사용법" onClose={() => setHelp(false)}>
          <dl className="kv lk-dv-help">
            <dt>올리기</dt>
            <dd>칸을 열고 파일을 끌어다 놓거나 &lsquo;자료 올리기&rsquo;를 눌러요. 파일 하나는 50MB 까지예요.</dd>
            <dt>여러 개 고르기</dt>
            <dd>왼쪽 위 네모를 누르거나 Ctrl(⌘)+A 로 모두 골라요. Esc 로 풀어요.</dd>
            <dt>옮기기 · 복사 · 받기</dt>
            <dd>고른 뒤 위 단추를 누르거나, 자료 위에서 오른쪽 단추를 눌러요.</dd>
            <dt>새 버전</dt>
            <dd>&lsquo;관리&rsquo;에서 새 버전을 올리면 옛 판도 남아 언제든 열 수 있어요.</dd>
            <dt>지우기</dt>
            <dd>휴지통에서 {TRASH_DAYS}일 동안 되살릴 수 있어요.</dd>
            <dt>고객 공개</dt>
            <dd>&lsquo;칸 정리&rsquo;에서 칸마다 사진만 · 파일만 · 모두 가운데 골라요. 눈 그림이 있는 것이 손님에게 보여요.</dd>
          </dl>
        </Modal>
      )}
      {view !== null && list[view] && <Lightbox items={list.map((x) => ({ url: x.url, caption: x.title, name: x.name, mime: x.mime }))} index={view} onIndex={setView} onClose={() => setView(null)} />}
      {editing && (
        <DocDialog
          doc={editing}
          folders={d.folders}
          canWrite={canWrite}
          busy={busy}
          onClose={() => setEdit(null)}
          onSave={async (b) => (await run(`/${editing.id}`, 'PATCH', b, '저장했어요.')) && setEdit(null)}
          onVersion={(f) => upload([f], editing)}
          onTrash={async () => (await run('/trash', 'POST', { ids: [editing.id] }, '휴지통으로 옮겼어요.')) && setEdit(null)}
        />
      )}
      {folders && <FolderDialog folders={d.folders} onClose={() => setFolders(false)} onSave={async (b) => (await run('/folders', 'PUT', b, '칸을 정리했어요.')) && setFolders(false)} />}
      {ask === 'trash' && (
        <Confirm
          title={`${sel.length}개를 휴지통으로 옮길까요?`}
          body={`${TRASH_DAYS}일 안에는 휴지통에서 되살릴 수 있어요. 옛 버전도 같이 옮겨져요.`}
          yes="휴지통으로"
          danger
          onClose={() => setAsk(null)}
          onYes={async () => {
            if (await run('/trash', 'POST', { ids: sel }, '휴지통으로 옮겼어요.')) setSel([]);
          }}
        />
      )}
      {ask === 'empty' && (
        <Confirm title="휴지통을 비울까요?" body={`자료 ${d.trash.length}개가 완전히 지워져요. 되돌릴 수 없어요.`} yes="모두 영구삭제" danger onClose={() => setAsk(null)} onYes={async () => void (await run('/trash', 'DELETE', undefined, '휴지통을 비웠어요.'))} />
      )}
      {ask && typeof ask === 'object' && (
        <Confirm
          title="영구삭제할까요?"
          body={`'${ask.purge.title}' 자료가 완전히 지워져요. 되돌릴 수 없어요.`}
          yes="영구삭제"
          danger
          onClose={() => setAsk(null)}
          onYes={async () => void (await run(`/${ask.purge.id}`, 'DELETE', undefined, '지웠어요.'))}
        />
      )}
    </div>
  );
}

/** 자료 하나: 이름 · 칸 · 고객 공개 · 버전 이력 · 새 버전 · 휴지통 */
function DocDialog({
  doc,
  folders,
  canWrite,
  busy,
  onClose,
  onSave,
  onVersion,
  onTrash,
}: {
  doc: Doc & { versions: Version[] };
  folders: Folder[];
  canWrite: boolean;
  busy: string;
  onClose: () => void;
  onSave: (b: { title: string; folder: string; sub: string | null; shared: boolean }) => void;
  onVersion: (f: File) => void;
  onTrash: () => void;
}) {
  const [f, setF] = useState({ title: doc.title, folder: doc.folder, sub: doc.sub ?? '', shared: doc.shared });
  const input = useRef<HTMLInputElement>(null);
  const subs = folders.find((x) => x.name === f.folder)?.subs ?? [];
  const subList = [...new Set([...subs, ...(f.sub ? [f.sub] : [])])];
  return (
    <Modal
      title="자료 관리"
      onClose={onClose}
      foot={
        canWrite && (
          <>
            <button className="btn lk-danger" onClick={onTrash}>
              휴지통으로
            </button>
            <button className="btn acc" disabled={!f.title.trim()} onClick={() => onSave({ title: f.title.trim(), folder: f.folder, sub: f.sub || null, shared: f.shared })}>
              저장
            </button>
          </>
        )
      }
    >
      <div className="fg fg2">
        <div style={{ gridColumn: '1 / -1' }}>
          <label htmlFor="dv-title">자료 이름</label>
          <input id="dv-title" value={f.title} maxLength={100} disabled={!canWrite} onChange={(e) => setF({ ...f, title: e.target.value })} />
        </div>
        <div>
          <label htmlFor="dv-folder">칸</label>
          <select id="dv-folder" value={f.folder} disabled={!canWrite} onChange={(e) => setF({ ...f, folder: e.target.value, sub: '' })}>
            {folders.map((x) => (
              <option key={x.name}>{x.name}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="dv-sub">하위 폴더</label>
          <select id="dv-sub" value={f.sub} disabled={!canWrite || subList.length === 0} onChange={(e) => setF({ ...f, sub: e.target.value })}>
            <option value="">없음</option>
            {subList.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </div>
      </div>
      <label className="lk-dv-sw">
        <input type="checkbox" checked={f.shared} disabled={!canWrite} onChange={(e) => setF({ ...f, shared: e.target.checked })} />
        <span>
          <b>고객 페이지에 보이기</b>
          <small>켜면 손님이 고객 페이지 &lsquo;문서&rsquo;에서 이 자료를 볼 수 있어요.</small>
        </span>
      </label>
      {doc.linked && <p className="note">현장일지 사진과 이어진 자료예요. 여기서 지워도 일지의 사진은 남아요.</p>}

      <div className="lk-bar">
        <h3 className="lk-sec">
          버전 이력 <span className="n">{doc.versions.length}</span>
        </h3>
        <span className="grow" />
        {canWrite && (
          <button className="btn sm" data-guard-skip disabled={!!busy} onClick={() => input.current?.click()}>
            <Icon name="upload" size={16} />
            {busy || '새 버전 올리기'}
          </button>
        )}
      </div>
      <div className="lk-dv-list" data-guard-skip>
        {doc.versions.map((v, i) => (
          <div key={v.id} className="lk-dv-row">
            <span className="ico">v{v.no}</span>
            <span className="grow">
              <b>{i === 0 ? '지금 쓰는 판' : `옛 판 ${v.no}`}</b>
              <small>
                {fileSize(v.size)} · {v.byName ?? '알 수 없음'} · {ymd(v.createdAt)}
              </small>
            </span>
            {v.url ? (
              <a className="btn sm" href={v.url} target="_blank" rel="noreferrer">
                열기
              </a>
            ) : (
              <span className="sm mut">저장소가 꺼져 있어요</span>
            )}
          </div>
        ))}
      </div>
      <input
        ref={input}
        type="file"
        accept={ACCEPT}
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onVersion(file);
          e.target.value = '';
        }}
      />
    </Modal>
  );
}

interface FRow {
  key: number;
  was: string | null;
  name: string;
  show: DriveShow;
  lock: boolean;
  subs: string;
  count: number;
}
/** 칸 정리: 순서 · 이름 · 하위 폴더 · 고객 공개 · 전용 잠금. 대표 · 총괄만 */
function FolderDialog({ folders, onClose, onSave }: { folders: Folder[]; onClose: () => void; onSave: (b: { folders: { name: string; show: DriveShow; lock: boolean; subs: string[] }[]; rename: Record<string, string>; saveBase: boolean }) => void }) {
  const [rows, setRows] = useState<FRow[]>(() => folders.map((f, i) => ({ key: i, was: f.name, name: f.name, show: f.show, lock: f.lock, subs: f.subs.join(', '), count: f.count })));
  const [saveBase, setSaveBase] = useState(false);
  const set = (key: number, v: Partial<FRow>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...v } : r)));
  const move = (i: number, by: number) =>
    setRows((rs) => {
      const out = [...rs];
      const [it] = out.splice(i, 1);
      out.splice(i + by, 0, it!);
      return out;
    });
  const save = () => {
    const names = rows.map((r) => r.name.trim());
    if (names.some((n) => !n)) return toast('칸 이름을 적어 주세요.');
    if (new Set(names).size !== names.length) return toast('같은 이름의 칸이 있어요.');
    onSave({
      folders: rows.map((r) => ({
        name: r.name.trim(),
        show: r.lock ? 'off' : r.show,
        lock: r.lock,
        subs: [...new Set(r.subs.split(',').map((s) => s.trim()).filter(Boolean))].slice(0, 30),
      })),
      rename: Object.fromEntries(rows.filter((r) => r.was && r.was !== r.name.trim()).map((r) => [r.was!, r.name.trim()])),
      saveBase,
    });
  };
  return (
    <Modal
      title="칸 정리"
      wide
      onClose={onClose}
      foot={
        <>
          <button className="btn" onClick={() => setRows((rs) => [...rs, { key: Date.now(), was: null, name: '', show: 'off', lock: false, subs: '', count: 0 }])}>
            <Icon name="plus" size={16} />칸 추가
          </button>
          <button className="btn acc" onClick={save}>
            저장
          </button>
        </>
      }
    >
      <p className="sm mut">위아래 화살표로 순서를 바꿔요. &lsquo;시안&rsquo; 칸은 고객 페이지와 이어져 있어 이름을 바꾸거나 지울 수 없어요. 자료가 든 칸은 먼저 비워야 지울 수 있어요.</p>
      <div className="lk-dv-frows">
        {rows.map((r, i) => {
          const fixed = r.was === '시안';
          return (
            <div key={r.key} className="lk-dv-frow">
              <div className="ord">
                <button className="btn xs" disabled={i === 0} onClick={() => move(i, -1)} aria-label="위로">
                  <Icon name="chevD" size={14} style={{ transform: 'rotate(180deg)' }} />
                </button>
                <button className="btn xs" disabled={i === rows.length - 1} onClick={() => move(i, 1)} aria-label="아래로">
                  <Icon name="chevD" size={14} />
                </button>
              </div>
              <div className="nm">
                <input value={r.name} maxLength={40} disabled={fixed} placeholder="칸 이름" aria-label="칸 이름" onChange={(e) => set(r.key, { name: e.target.value })} />
                <input value={r.subs} placeholder="하위 폴더 (쉼표로 나눠 적기)" aria-label={`${r.name || '새 칸'} 하위 폴더`} onChange={(e) => set(r.key, { subs: e.target.value })} />
              </div>
              <div className="op">
                <select value={r.lock ? 'off' : r.show} disabled={r.lock} aria-label={`${r.name || '새 칸'} 고객 공개`} onChange={(e) => set(r.key, { show: e.target.value as DriveShow })}>
                  {DRIVE_SHOW_KEYS.map((k) => (
                    <option key={k} value={k}>
                      {k === 'off' ? '고객에게 비공개' : k === 'all' ? '고객에게 모두 공개' : `고객에게 ${DRIVE_SHOW[k]}`}
                    </option>
                  ))}
                </select>
                <label>
                  <input type="checkbox" checked={r.lock} onChange={(e) => set(r.key, { lock: e.target.checked })} />
                  대표 · 총괄 전용
                </label>
              </div>
              <button className="btn xs ghost" disabled={fixed || r.count > 0} title={r.count > 0 ? `자료 ${r.count}개가 있어 지울 수 없어요` : ''} onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))} aria-label={`${r.name || '새 칸'} 지우기`}>
                <Icon name="trash" size={16} />
              </button>
            </div>
          );
        })}
      </div>
      <label className="lk-st-open" style={{ marginTop: 12 }}>
        <input type="checkbox" checked={saveBase} onChange={(e) => setSaveBase(e.target.checked)} />
        <span>
          <b>새 현장도 이 구성으로 시작하기</b>
          <span className="sm mut">칸 이름 · 순서 · 하위 폴더 · 공개 설정을 회사 기본으로 저장해요. 이미 있는 현장은 그대로예요.</span>
        </span>
      </label>
    </Modal>
  );
}

/** 고른 자료를 다른 칸으로 옮기거나 복사 */
function PlaceDialog({ docs, folders, onClose, onGo }: { docs: Doc[]; folders: Folder[]; onClose: () => void; onGo: (how: 'move' | 'copy', folder: string, sub: string) => Promise<void> }) {
  const [to, setTo] = useState(docs[0]?.folder ?? '');
  const [sub, setSub] = useState('');
  const [busy, setBusy] = useState(false);
  const f = folders.find((x) => x.name === to);
  // 이미 다 그 자리에 있으면 옮길 것이 없다
  const same = docs.every((x) => x.folder === to && (x.sub ?? '') === sub);
  const act = async (how: 'move' | 'copy') => {
    setBusy(true);
    await onGo(how, to, sub);
    setBusy(false);
  };
  return (
    <Modal
      title={`${docs.length}개 옮기기 · 복사`}
      onClose={onClose}
      foot={
        <>
          <button className="btn" disabled={busy || docs.length > 50} onClick={() => act('copy')}>
            복사하기
          </button>
          <button className="btn acc" disabled={busy || same} onClick={() => act('move')}>
            옮기기
          </button>
        </>
      }
    >
      <div className="lk-chips" role="radiogroup" aria-label="보낼 칸" data-guard-skip>
        {folders.map((x) => (
          <button key={x.name} role="radio" aria-checked={to === x.name} className={`chip ${to === x.name ? 'on' : ''}`} onClick={() => (setTo(x.name), setSub(''))}>
            {x.name}
          </button>
        ))}
      </div>
      {!!f?.subs.length && (
        <select data-guard-skip value={sub} onChange={(e) => setSub(e.target.value)} aria-label="하위 폴더" style={{ marginTop: 12 }}>
          <option value="">칸 바로 아래</option>
          {f.subs.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      )}
      {f && f.show !== 'off' && <p className="note">&lsquo;{f.name}&rsquo; 칸은 고객에게 공개하는 칸이에요. 옮긴 뒤 공개 여부를 확인해 주세요.</p>}
    </Modal>
  );
}
