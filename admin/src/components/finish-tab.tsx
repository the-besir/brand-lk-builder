'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MATERIAL_CATEGORIES, type FinishGroup, type FinishGroupKind, type StandardGroup } from '@the-besir/shared';
import { Empty, Icon, toast } from '@the-besir/ui';
import { api, useMe } from '@the-besir/web/client';
import { TradePicker, useOutside } from './board-lib';
import { TradeManager } from './board-dialogs';
import { useCompany, useTradeColor } from './company-trades';
import { uploadPhoto, type Finish } from './interior';
import { LoadState } from './load-state';
import { MaterialPicker } from './material-picker';
import { AskName, Cell, EstimateToFinish, splitUnit, useQuotes } from './projx-deal-kit';
import { Confirm, Lightbox, Modal, copyText } from './projx-kit';

type Config = Record<string, { trade?: string; hidden?: boolean }>;
type Mode = 'edit' | 'talk' | 'trade';
const NO_TRADE = '공정 미지정';
const size = (r: Finish) => {
  const v = [r.w, r.d, r.h];
  if (v.every((x) => x)) return `${v.join(' × ')}mm`;
  return v.map((x, i) => x && `${['가로', '깊이', '높이'][i]} ${x}mm`).filter(Boolean).join(' ');
};
const about = (r: Finish) => [r.brand, r.spec, r.model, size(r)].filter(Boolean).join(' · ');
const amount = (r: Finish) => (r.qty != null ? `${r.qty.toLocaleString('ko-KR')}${r.unit ?? ''}` : '');
const STATE = { CANDIDATE: '미정', CONFIRMED: '확정', ORDERED: '발주완료' } as const;

/**
 * 현장 마감재. 그룹(공간 · 이름)마다 품목을 두고, 행에서 바로 미정 ↔ 확정을 바꾼다.
 * 확정하면 발주 탭에 대기 품목이 생기고, 발주완료한 것은 여기서 미정으로 못 돌린다.
 */
export function FinishTab({ projectId: pid, projectName, canWrite }: { projectId: string; projectName: string; canWrite: boolean }) {
  const { me } = useMe();
  const company = useCompany();
  const dot = useTradeColor();
  const canOrder = me?.access.exp === 'WRITE';
  const canStudio = !!me?.access.studio && me.access.studio !== 'NONE';
  const [rows, setRows] = useState<Finish[] | null>(null);
  const [config, setConfig] = useState<Config>({});
  const [groups, setGroups] = useState<FinishGroup[]>([]);
  const [unordered, setUnordered] = useState(0);
  const [mode, setMode] = useState<Mode>('edit');
  const [q, setQ] = useState('');
  const [fold, setFold] = useState<string[]>([]);
  const [edit, setEdit] = useState<string | null>(null);
  const [busy, lock] = useState(false);
  const [drag, setDrag] = useState<string | null>(null);
  const [shot, setShot] = useState<Finish | null>(null);
  const [ask, setAsk] = useState<null | { t: 'group'; kind: FinishGroupKind } | { t: 'rename' | 'copy' | 'remove' | 'pick' | 'item'; g: string } | { t: 'std' | 'est' | 'manage' } | { t: 'trade'; ids: string[]; now: string | null } | { t: 'del'; r: Finish }>(null);
  const [quotes] = useQuotes(pid, canStudio && ask?.t === 'est');

  const loadGroups = useCallback(
    () =>
      api<{ groups: FinishGroup[]; unordered: number }>(`deal/${pid}/finish`).then((r) => {
        setGroups(r.groups);
        setUnordered(r.unordered);
      }),
    [pid],
  );
  const [failed, setFailed] = useState(false);
  const reload = useCallback(
    () =>
      Promise.all([api<Finish[]>(`projects/${pid}/finishes`).then(setRows), api<Config>(`home/materials/${pid}`).then(setConfig), loadGroups()])
        .then(() => undefined)
        .catch((e: Error) => (setFailed(true), void toast(e.message))),
    [pid, loadGroups],
  );
  useEffect(() => void reload(), [reload]);

  const act = async (fn: () => Promise<unknown>, msg?: string) => {
    lock(true);
    try {
      await fn();
      if (msg) toast(msg);
      return true;
    } catch (e) {
      toast((e as Error).message);
      return false;
    } finally {
      lock(false);
    }
  };
  /** 마감재 주소는 바뀐 목록을 그대로 돌려준다 */
  const run = (path: string, method: string, body?: Record<string, unknown>, msg?: string) =>
    act(async () => {
      setRows(await api<Finish[]>(`projects/${pid}/finishes${path}`, { method, body }));
      await loadGroups();
    }, msg);
  const deal = (path: string, method: string, body: Record<string, unknown> | undefined, msg?: string) =>
    act(async () => {
      await api(`deal/${pid}/finish${path}`, { method, body });
      await reload();
    }, msg);
  const setView = (ids: string[], p: { hidden?: boolean; trade?: string }, msg: string) => act(async () => setConfig(await api<Config>(`home/materials/${pid}`, { method: 'PATCH', body: { ids, ...p } })), msg);
  const attach = (r: Finish, f: File | undefined) => {
    if (!f) return;
    if (!f.type.startsWith('image/')) return toast('사진 파일을 골라 주세요.');
    void act(async () => {
      const photoId = await uploadPhoto(f);
      setRows(await api<Finish[]>(`projects/${pid}/finishes/${r.id}/extra`, { method: 'PATCH', body: { photoId } }));
    }, '사진을 붙였어요.');
  };

  const trade = (r: Finish) => config[r.id]?.trade || '';
  const list = rows ?? [];
  const term = q.trim().toLowerCase();
  const shown = list.filter((r) => (mode !== 'talk' || !config[r.id]?.hidden) && (!term || [r.name, r.space, about(r), trade(r), r.note].join(' ').toLowerCase().includes(term)));
  const keyOf = (r: Finish) => (mode === 'trade' ? trade(r) || NO_TRADE : r.space);
  const names = useMemo(() => {
    if (mode === 'trade') {
      const order = company.all.map((t) => t.name);
      const at = (n: string) => (order.includes(n) ? order.indexOf(n) : n === NO_TRADE ? 9999 : 999);
      return [...new Set(shown.map(keyOf))].sort((a, b) => at(a) - at(b));
    }
    const all = [...groups.map((g) => g.name), ...list.map((r) => r.space)].filter((n, i, a) => a.indexOf(n) === i);
    return mode === 'edit' && !term ? all : all.filter((n) => shown.some((r) => r.space === n));
  }, [mode, groups, rows, term, config, company.all]); // eslint-disable-line react-hooks/exhaustive-deps

  const move = (from: string, to: string) => {
    if (from === to || term || mode !== 'edit') return;
    const next = names.filter((n) => n !== from);
    next.splice(names.indexOf(to), 0, from);
    const g = next.map((n) => ({ name: n, kind: groups.find((x) => x.name === n)?.kind ?? ('MAT' as const) }));
    setGroups(g);
    void act(async () => {
      await api(`deal/${pid}/finish/groups`, { method: 'PUT', body: { groups: g } });
      const ids = next.flatMap((n) => list.filter((r) => r.space === n).map((r) => r.id));
      if (ids.length) setRows(await api<Finish[]>(`projects/${pid}/finishes/group`, { method: 'POST', body: { action: 'sort', ids } }));
    });
  };
  const saveGroups = (g: FinishGroup[]) => api(`deal/${pid}/finish/groups`, { method: 'PUT', body: { groups: g } });

  const line = (r: Finish, i: number) =>
    `${i + 1}. ${[trade(r) && `[${trade(r)}]`, r.name].filter(Boolean).join(' ')}${[about(r), amount(r), STATE[r.status], r.note]
      .filter(Boolean)
      .map((x) => ` · ${x}`)
      .join('')}`;
  const text = (ns: string[]) =>
    [`[${projectName}] 마감재 · 가전 ${shown.filter((r) => ns.includes(keyOf(r))).length}개`, ...ns.map((n) => ({ n, rs: shown.filter((r) => keyOf(r) === n) })).filter((x) => x.rs.length).map((x) => `■ ${x.n} (${x.rs.length}개)\n${x.rs.map(line).join('\n')}`)].join('\n\n');

  if (!rows) return <LoadState failed={failed} onRetry={() => (setFailed(false), void reload())} />;
  const done = list.filter((r) => r.status !== 'CANDIDATE').length;
  const writing = canWrite && mode === 'edit';
  const shots = shown.filter((r) => r.photoUrl);
  const adders = writing && (
    <>
      <button className="btn" onClick={() => setAsk({ t: 'group', kind: 'MAT' })}>
        <Icon name="plus" size={18} />
        마감재 그룹
      </button>
      <button className="btn" onClick={() => setAsk({ t: 'group', kind: 'APPL' })}>
        <Icon name="plus" size={18} />
        가전 그룹
      </button>
      <button className="btn" onClick={() => setAsk({ t: 'std' })}>
        표준 그룹
      </button>
      {canStudio && (
        <button className="btn" onClick={() => setAsk({ t: 'est' })}>
          견적서에서 가져오기
        </button>
      )}
    </>
  );

  return (
    <div className="lk-dl col">
      <div className="lk-dl-top">
        <div className="seg">
          {(
            [
              ['edit', '편집'],
              ['talk', '상담'],
              ['trade', '공정별'],
            ] as const
          ).map(([k, l]) => (
            <button key={k} className={mode === k ? 'on' : ''} aria-pressed={mode === k} onClick={() => (setMode(k), setFold([]), setEdit(null))}>
              {l}
            </button>
          ))}
        </div>
        <input type="search" data-guard-skip placeholder="품명 · 브랜드 · 공정" aria-label="마감재 찾기" value={q} onChange={(e) => setQ(e.target.value)} />
        <span className="grow" />
        {list.length > 0 && (
          <>
            <button className="btn" onClick={() => copyText(text(names), `마감재 ${shown.length}개를 복사했어요.`)}>
              <Icon name="copy" size={18} />
              복사
            </button>
            <a className="btn" href={`/print/finish/${pid}?view=spec`} target="_blank" rel="noreferrer">
              <Icon name="printer" size={18} />
              사양서
            </a>
            <a className="btn" href={`/print/finish/${pid}`} target="_blank" rel="noreferrer">
              고객 확인서
            </a>
          </>
        )}
      </div>
      {writing && canOrder && unordered > 0 && (
        <div className="lk-dl-note">
          <span>확정했지만 발주 목록에 없는 마감재가 {unordered}개 있어요.</span>
          <button className="btn sm" disabled={busy} onClick={() => act(async () => (await api(`deal/${pid}/orders/collect`, { method: 'POST' }), await reload()), '발주 대기로 넣었어요.')}>
            발주 대기로 넣기
          </button>
        </div>
      )}
      {names.length > 0 && <div className="lk-dl-acts">{adders}</div>}

      {!names.length ? (
        <div className="lk-dl-empty">
          <b>{term ? '찾는 마감재가 없어요' : mode === 'talk' ? '고객에게 보일 마감재가 없어요' : '아직 마감재가 없어요'}</b>
          {!term && writing && (
            <>
              <p>표준 그룹이나 견적서를 불러오면 빠르게 시작할 수 있어요.</p>
              <div className="lk-dl-acts">{adders}</div>
            </>
          )}
        </div>
      ) : (
        <div className="lk-dl-body">
          <nav className="lk-dl-toc" aria-label={mode === 'trade' ? '공정 목차' : '그룹 목차'}>
            {names.map((n) => {
              const rs = shown.filter((r) => keyOf(r) === n);
              const ok = rs.filter((r) => r.status !== 'CANDIDATE').length;
              return (
                <button
                  key={n}
                  draggable={writing && !term}
                  onDragStart={() => setDrag(n)}
                  onDragOver={(e) => drag && e.preventDefault()}
                  onDrop={() => (drag && move(drag, n), setDrag(null))}
                  onDragEnd={() => setDrag(null)}
                  className={drag === n ? 'drag' : ''}
                  onClick={() => {
                    setFold((f) => f.filter((x) => x !== n));
                    document.getElementById(`fin-${n}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }}
                >
                  {mode === 'trade' ? <i className="dot" style={{ background: dot(n) }} /> : writing && !term && <Icon name="grip" size={16} />}
                  <span>{n}</span>
                  <small className={rs.length && ok === rs.length ? 'ok' : ''}>
                    {ok}/{rs.length}
                  </small>
                </button>
              );
            })}
            <div className="ft">
              <span>
                확정 {done}/{list.length}
              </span>
              <button className="btn sm ghost" onClick={() => setFold(fold.length ? [] : names)}>
                {fold.length ? '모두 펼치기' : '모두 접기'}
              </button>
              {me?.access.mat && me.access.mat !== 'NONE' && (
                <a className="btn sm ghost" href={'/mat'} target="_blank" rel="noreferrer">
                  자재 라이브러리
                  <Icon name="ext" size={16} />
                </a>
              )}
            </div>
          </nav>
          <div className="lk-dl-main">
            {names.map((n) => {
              const rs = shown.filter((r) => keyOf(r) === n);
              const ok = rs.filter((r) => r.status !== 'CANDIDATE').length;
              const open = rs.filter((r) => !config[r.id]?.hidden).length;
              const mix = [...new Set(rs.map((r) => trade(r) || NO_TRADE))];
              const appl = groups.find((g) => g.name === n)?.kind === 'APPL';
              const closed = fold.includes(n);
              return (
                <section key={n} id={`fin-${n}`} className="lk-dl-grp">
                  <header>
                    <button className="nm" aria-expanded={!closed} onClick={() => setFold(closed ? fold.filter((x) => x !== n) : [...fold, n])}>
                      <Icon name={closed ? 'chevR' : 'chevD'} size={18} />
                      <h3>{n}</h3>
                      <span>{rs.length}개</span>
                    </button>
                    {mode === 'edit' && mix.length > 0 && (
                      <span className="cdots" title={`이 그룹의 공정: ${mix.join(', ')}`}>
                        {mix.slice(0, 6).map((m) => (
                          <i key={m} className="dot" style={{ background: m === NO_TRADE ? 'var(--cool-300)' : dot(m) }} />
                        ))}
                      </span>
                    )}
                    <span className="grow" />
                    {rs.length > 0 && (
                      <span className="prog">
                        <span>{ok === rs.length ? '모두 확정' : `확정 ${ok}/${rs.length}`}</span>
                        <i>
                          <b style={{ width: `${(ok / rs.length) * 100}%` }} />
                        </i>
                      </span>
                    )}
                    {writing && !term && (
                      <GroupMenu
                        n={n}
                        rows={rs}
                        open={open}
                        canOrder={canOrder}
                        onConfirm={() => run('/group', 'POST', { action: 'order', ids: rs.filter((r) => r.status === 'CANDIDATE').map((r) => r.id) }, '확정하고 발주 대기로 넣었어요.')}
                        onOpen={(hidden) => setView(rs.map((r) => r.id), { hidden }, hidden ? '고객 페이지에서 내렸어요.' : '고객 페이지에 공개했어요.')}
                        onTrade={() => setAsk({ t: 'trade', ids: rs.map((r) => r.id), now: mix.length === 1 && mix[0] !== NO_TRADE ? mix[0]! : null })}
                        onAsk={(t) => setAsk({ t, g: n })}
                        onCopy={() => copyText(text([n]))}
                      />
                    )}
                  </header>
                  {!closed && mode === 'talk' && (
                    <div className="lk-dl-gal">
                      {rs.map((r) => (
                        <article key={r.id}>
                          <button className="ph" disabled={!r.photoUrl} onClick={() => setShot(r)} aria-label={`${r.name} 크게 보기`}>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            {r.photoUrl ? <img src={r.photoUrl} alt="" loading="lazy" /> : <span>이미지 준비 중</span>}
                          </button>
                          <div>
                            <span className="sm mut">{trade(r)}</span>
                            <b>{r.name}</b>
                            <p>{[about(r), r.note].filter(Boolean).join(' · ')}</p>
                            <StateBtn r={r} write={canWrite} busy={busy} onSet={(status) => run(`/${r.id}`, 'PATCH', { status })} />
                          </div>
                        </article>
                      ))}
                    </div>
                  )}
                  {!closed && mode !== 'talk' && (
                    <div className="rows">
                      {rs.map((r) =>
                        writing && edit === r.id ? (
                          <RowEditor key={r.id} r={r} appl={appl} trade={trade(r)} onRun={run} onPhoto={(f) => attach(r, f)} onTrade={() => setAsk({ t: 'trade', ids: [r.id], now: trade(r) || null })} onClose={() => setEdit(null)} />
                        ) : (
                          <div key={r.id} className="it">
                            <Thumb r={r} write={writing} onOpen={() => setShot(r)} onFile={(f) => attach(r, f)} />
                            <button className="tx" disabled={!writing} onClick={() => setEdit(r.id)} aria-label={`${r.name} 고치기`}>
                              <b>{r.name}</b>
                              <span>{[about(r), amount(r)].filter(Boolean).join(' · ') || (writing ? '브랜드 · 규격 · 수량을 적어 주세요' : '')}</span>
                              {r.note && <small>{r.note}</small>}
                              {mode === 'trade' && <small>{r.space}</small>}
                            </button>
                            {mode === 'edit' && (
                              <button className="tr" disabled={!writing} onClick={() => setAsk({ t: 'trade', ids: [r.id], now: trade(r) || null })}>
                                <i className="dot" style={{ background: trade(r) ? dot(trade(r)) : 'var(--cool-300)' }} />
                                {trade(r) || '공정 고르기'}
                              </button>
                            )}
                            <StateBtn r={r} write={writing} busy={busy} onSet={(status) => run(`/${r.id}`, 'PATCH', { status }, status === 'CONFIRMED' ? (canOrder ? '확정했어요. 발주 대기에 넣었어요.' : '확정했어요.') : '미정으로 되돌렸어요.')} />
                            {mode === 'edit' && (
                              <button
                                className={`eye ${config[r.id]?.hidden ? '' : 'on'}`}
                                disabled={!writing || busy}
                                aria-pressed={!config[r.id]?.hidden}
                                title={config[r.id]?.hidden ? '고객 페이지에 안 보여요. 누르면 공개해요.' : '고객 페이지에 보여요. 누르면 내려요.'}
                                onClick={() => setView([r.id], { hidden: !config[r.id]?.hidden }, config[r.id]?.hidden ? '고객 페이지에 공개했어요.' : '고객 페이지에서 내렸어요.')}
                              >
                                <Icon name={config[r.id]?.hidden ? 'eyeOff' : 'eye'} size={18} />
                                <span>{config[r.id]?.hidden ? '비공개' : '공개'}</span>
                              </button>
                            )}
                            {writing && (
                              <span className="ac">
                                <button className="btn sm ghost" title="이 행 복제" aria-label={`${r.name} 복제`} disabled={busy} onClick={() => deal('/copy', 'POST', { ids: [r.id], space: r.space, dup: true }, '바로 아래에 복제했어요.')}>
                                  <Icon name="copy" size={18} />
                                </button>
                                <button className="btn sm ghost" title="지우기" aria-label={`${r.name} 지우기`} disabled={busy} onClick={() => setAsk({ t: 'del', r })}>
                                  <Icon name="trash" size={18} />
                                </button>
                              </span>
                            )}
                          </div>
                        ),
                      )}
                      {!rs.length && <p className="none">아직 비어 있어요.</p>}
                    </div>
                  )}
                  {!closed && writing && !term && (
                    <div className="add">
                      <button className="btn sm ghost" onClick={() => setAsk({ t: 'item', g: n })}>
                        <Icon name="plus" size={18} />
                        항목 추가
                      </button>
                      <button className="btn sm ghost" onClick={() => setAsk({ t: 'pick', g: n })}>
                        라이브러리에서 담기
                      </button>
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        </div>
      )}

      {ask?.t === 'group' && (
        <AskName
          title={ask.kind === 'APPL' ? '새 가전 그룹' : '새 마감재 그룹'}
          label="그룹 이름"
          value={ask.kind === 'APPL' && !names.includes('가전') ? '가전' : ''}
          yes="그룹 만들기"
          hint={ask.kind === 'APPL' ? '모델 번호와 가로 · 깊이 · 높이 칸이 함께 있어요.' : '거실, 1층 화장실처럼 위치 이름을 써도 돼요.'}
          onClose={() => setAsk(null)}
          onYes={async (v) => {
            if (groups.some((g) => g.name === v)) return toast('같은 이름의 그룹이 있어요.'), false;
            return act(async () => (await saveGroups([...groups, { name: v, kind: ask.kind }]), await loadGroups()), '그룹을 만들었어요.');
          }}
        />
      )}
      {ask?.t === 'rename' && (
        <AskName
          title="그룹 이름 바꾸기"
          label="그룹 이름"
          value={ask.g}
          yes="바꾸기"
          onClose={() => setAsk(null)}
          onYes={async (v) => {
            if (v === ask.g) return true;
            if (groups.some((g) => g.name === v)) return toast('같은 이름의 그룹이 있어요.'), false;
            return act(async () => {
              const ids = list.filter((r) => r.space === ask.g).map((r) => r.id);
              if (ids.length) await api(`projects/${pid}/finishes/group`, { method: 'POST', body: { action: 'rename', ids, space: v } });
              await saveGroups(groups.map((g) => (g.name === ask.g ? { ...g, name: v } : g)));
              await reload();
            }, '이름을 바꿨어요.');
          }}
        />
      )}
      {ask?.t === 'item' && (
        <AskName
          title={`${ask.g}에 항목 추가`}
          label="품명"
          max={80}
          yes="추가"
          hint="추가한 뒤 브랜드 · 규격 · 수량을 이어서 적어요."
          onClose={() => setAsk(null)}
          onYes={(v) =>
            act(async () => {
              const next = await api<Finish[]>(`projects/${pid}/finishes`, { method: 'POST', body: { space: ask.g, category: '기타', name: v } });
              setRows(next);
              setEdit(next.find((r) => !list.some((x) => x.id === r.id))?.id ?? null);
              await loadGroups();
            })
          }
        />
      )}
      {ask?.t === 'copy' && <CopyTo g={ask.g} rows={list.filter((r) => r.space === ask.g)} groups={names} busy={busy} onClose={() => setAsk(null)} onCopy={(b) => deal('/copy', 'POST', b, '복제했어요. 상태는 미정이에요.')} />}
      {ask?.t === 'remove' && (
        <Confirm
          title={`${ask.g} 그룹을 지울까요?`}
          body={`품목 ${list.filter((r) => r.space === ask.g).length}개와 발주 대기 줄이 함께 지워져요. 되돌릴 수 없어요.`}
          yes="그룹 지우기"
          danger
          onClose={() => setAsk(null)}
          onYes={async () => {
            const ids = list.filter((r) => r.space === ask.g).map((r) => r.id);
            if (ids.length) await api(`projects/${pid}/finishes/group`, { method: 'POST', body: { action: 'remove', ids } });
            await saveGroups(groups.filter((g) => g.name !== ask.g));
            await reload();
            toast('그룹을 지웠어요.');
          }}
        />
      )}
      {ask?.t === 'del' && (
        <Confirm
          title={`${ask.r.name}을(를) 지울까요?`}
          body={ask.r.order ? '발주 대기 줄도 함께 지워져요.' : '지운 항목은 되돌릴 수 없어요.'}
          yes="지우기"
          danger
          onClose={() => setAsk(null)}
          onYes={async () => {
            setRows(await api<Finish[]>(`projects/${pid}/finishes/${ask.r.id}`, { method: 'DELETE' }));
            await loadGroups();
            toast('지웠어요.');
          }}
        />
      )}
      {ask?.t === 'pick' && (
        <MaterialPicker
          space={ask.g}
          canSeeCost={false}
          onClose={() => setAsk(null)}
          onPick={async (ms) => {
            const g = ask.g;
            if (await deal('/pick', 'POST', { space: g, items: ms.map((m) => ({ materialId: m.materialId, qty: m.qty })) }, `${ms.length}개를 ${g}에 담았어요.`)) setAsk(null);
          }}
        />
      )}
      {ask?.t === 'std' && <Standard pid={pid} now={groups.map((g) => g.name)} onChanged={reload} onClose={() => setAsk(null)} />}
      {ask?.t === 'est' && quotes && <EstimateToFinish pid={pid} quotes={quotes.quotes} onDone={() => void reload()} onClose={() => setAsk(null)} />}
      {ask?.t === 'trade' && (
        <TradePicker
          trades={company.all}
          siteTrades={list.map(trade).filter(Boolean)}
          value={ask.now}
          onClose={() => setAsk(null)}
          onManage={me?.access.sched === 'WRITE' ? () => setAsk({ t: 'manage' }) : undefined}
          onPick={async (t) => {
            if (await setView(ask.ids, { trade: t ?? '' }, t ? `${t}(으)로 정했어요.` : '공정을 비웠어요.')) setAsk(null);
          }}
        />
      )}
      {ask?.t === 'manage' && <TradeManager meta={{ trades: company.all, colors: company.colors }} onClose={() => setAsk(null)} />}
      {shot && (
        <Lightbox
          items={shots.map((r) => ({ id: r.id, url: r.photoUrl, name: r.name, caption: r.name }))}
          index={Math.max(0, shots.findIndex((r) => r.id === shot.id))}
          onIndex={(i) => setShot(shots[i] ?? null)}
          onClose={() => setShot(null)}
        />
      )}
    </div>
  );
}

/** 미정 ↔ 확정. 발주완료면 잠긴다 */
function StateBtn({ r, write, busy, onSet }: { r: Finish; write: boolean; busy: boolean; onSet: (s: 'CONFIRMED' | 'CANDIDATE') => void }) {
  const on = r.status !== 'CANDIDATE';
  const locked = r.status === 'ORDERED';
  return (
    <button
      className={`lk-dl-st ${on ? 'on' : ''}`}
      disabled={!write || busy || locked}
      aria-pressed={on}
      title={locked ? '발주완료한 마감재예요. 발주 탭에서 대기로 되돌리면 바꿀 수 있어요.' : on ? '누르면 미정으로 돌아가요.' : '누르면 확정하고 발주 대기에 넣어요.'}
      onClick={() => onSet(on ? 'CANDIDATE' : 'CONFIRMED')}
    >
      {on && <Icon name={locked ? 'lock' : 'check'} size={16} />}
      {STATE[r.status]}
    </button>
  );
}

function Thumb({ r, write, onOpen, onFile }: { r: Finish; write: boolean; onOpen: () => void; onFile: (f: File | undefined) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <button
      className="th"
      disabled={!r.photoUrl && !write}
      aria-label={r.photoUrl ? `${r.name} 사진 보기` : `${r.name} 사진 붙이기`}
      title={r.photoUrl ? '누르면 크게 봐요. 새 사진을 끌어다 놓으면 바뀌어요.' : '사진 붙이기'}
      onClick={() => (r.photoUrl ? onOpen() : input.current?.click())}
      onDragOver={(e) => write && e.preventDefault()}
      onDrop={(e) => {
        if (!write) return;
        e.preventDefault();
        onFile(e.dataTransfer.files[0]);
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {r.photoUrl ? <img src={r.photoUrl} alt="" loading="lazy" /> : <Icon name={write ? 'camera' : 'image'} size={20} />}
      <input ref={input} type="file" accept="image/*" hidden onClick={(e) => e.stopPropagation()} onChange={(e) => (onFile(e.target.files?.[0]), (e.target.value = ''))} />
    </button>
  );
}

/** 한 줄 고치기. 칸을 벗어나면 저장된다 */
function RowEditor({ r, appl, trade, onRun, onPhoto, onTrade, onClose }: { r: Finish; appl: boolean; trade: string; onRun: (path: string, method: string, body?: Record<string, unknown>) => Promise<boolean>; onPhoto: (f: File | undefined) => void; onTrade: () => void; onClose: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const save = (k: string) => (v: string) => {
    if (k === 'name' && !v) return toast('품명은 비울 수 없어요.'), false;
    if (k === 'unit') {
      const m = splitUnit(v);
      if (m) return onRun(`/${r.id}`, 'PATCH', m);
    }
    return onRun(`/${r.id}`, 'PATCH', { [k]: v ? (k === 'qty' ? Number(v) : v) : null });
  };
  const more = (k: string, n?: boolean) => (v: string) => onRun(`/${r.id}/extra`, 'PATCH', { [k]: n ? (v ? Number(v) : null) : v });
  return (
    <div className="ed">
      <Cell cls="w2" label="품명" value={r.name} max={80} onSave={save('name')} hint="예: 강마루" />
      <Cell label="브랜드" value={r.brand} max={40} onSave={more('brand')} />
      <Cell label="규격 · 색상" value={r.spec} onSave={save('spec')} />
      {appl && (
        <>
          <Cell label="모델 번호" value={r.model} max={60} onSave={more('model')} />
          <Cell label="가로 (mm)" value={r.w} number max={7} onSave={more('w', true)} />
          <Cell label="깊이 (mm)" value={r.d} number max={7} onSave={more('d', true)} />
          <Cell label="높이 (mm)" value={r.h} number max={7} onSave={more('h', true)} />
        </>
      )}
      <Cell label="수량" value={r.qty} number max={10} onSave={save('qty')} />
      <Cell label="단위" value={r.unit} max={14} onSave={save('unit')} hint="예: 5박스" />
      <label>
        분류
        <select value={r.category} onChange={(e) => void onRun(`/${r.id}`, 'PATCH', { category: e.target.value })}>
          {MATERIAL_CATEGORIES.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </label>
      <label>
        공정
        <button type="button" className="btn" onClick={onTrade}>
          {trade || '공정 고르기'}
        </button>
      </label>
      <Cell cls="w4" label="비고 (위치 · 요청)" value={r.note} max={500} onSave={save('note')} />
      <div className="foot">
        <button className="btn sm" onClick={() => input.current?.click()}>
          <Icon name="camera" size={18} />
          {r.photoUrl ? '사진 바꾸기' : '사진 붙이기'}
        </button>
        {r.ownPhoto && (
          <button className="btn sm ghost" onClick={() => onRun(`/${r.id}/extra`, 'PATCH', { photoId: null })}>
            붙인 사진 빼기
          </button>
        )}
        <input ref={input} type="file" accept="image/*" hidden onChange={(e) => (onPhoto(e.target.files?.[0]), (e.target.value = ''))} />
        <span className="grow" />
        <button className="btn sm on" onClick={onClose}>
          닫기
        </button>
      </div>
    </div>
  );
}

function GroupMenu({ n, rows, open, canOrder, onConfirm, onOpen, onTrade, onAsk, onCopy }: { n: string; rows: Finish[]; open: number; canOrder: boolean; onConfirm: () => void; onOpen: (hidden: boolean) => void; onTrade: () => void; onAsk: (t: 'rename' | 'copy' | 'remove') => void; onCopy: () => void }) {
  const [on, set] = useState(false);
  const box = useOutside(on, () => set(false));
  const wait = rows.filter((r) => r.status === 'CANDIDATE').length;
  const go = (f: () => void) => () => (set(false), f());
  return (
    <>
      {wait > 0 && canOrder && (
        <button className="btn sm" onClick={onConfirm}>
          모두 확정 ({wait})
        </button>
      )}
      <span className="lk-dl-menu" ref={box}>
        <button className="btn sm ghost" aria-label={`${n} 그룹 메뉴`} aria-expanded={on} onClick={() => set(!on)}>
          <Icon name="more" size={18} />
        </button>
        {on && (
          <div className="pop" role="menu">
            {rows.length > 0 && (
              <>
                <button onClick={go(() => onOpen(open > 0 && open === rows.length))}>
                  {open === rows.length ? '모두 비공개로' : '고객에게 모두 공개'}
                  <small>
                    공개 {open}/{rows.length}
                  </small>
                </button>
                <button onClick={go(onTrade)}>공정 한꺼번에 정하기</button>
                <button onClick={go(onCopy)}>이 그룹 글로 복사</button>
                <button onClick={go(() => onAsk('copy'))}>다른 그룹으로 복제</button>
              </>
            )}
            <button onClick={go(() => onAsk('rename'))}>이름 바꾸기</button>
            <button className="dan" onClick={go(() => onAsk('remove'))}>
              그룹 지우기
            </button>
          </div>
        )}
      </span>
    </>
  );
}

/** 다른 그룹으로 복제: 항목과 사진을 고르고, 있는 그룹이나 새 그룹으로 */
function CopyTo({ g, rows, groups, busy, onCopy, onClose }: { g: string; rows: Finish[]; groups: string[]; busy: boolean; onCopy: (b: Record<string, unknown>) => Promise<boolean>; onClose: () => void }) {
  const [sel, setSel] = useState(rows.map((r) => r.id));
  const [to, setTo] = useState('');
  const [photo, setPhoto] = useState(true);
  return (
    <Modal
      title={`${g} 복제`}
      onClose={onClose}
      foot={
        <button className="btn acc" disabled={busy || !sel.length || !to.trim()} onClick={async () => (await onCopy({ ids: sel, space: to.trim(), photo })) && onClose()}>
          {sel.length}개 복제
        </button>
      }
    >
      <p className="sm mut">공정 · 브랜드 · 규격 · 수량 · 비고를 그대로 가져가고, 상태는 미정으로 새로 만들어요.</p>
      <div className="row">
        <b className="sm">복제할 항목</b>
        <span className="grow" />
        <button className="btn sm ghost" onClick={() => setSel(sel.length ? [] : rows.map((r) => r.id))}>
          {sel.length ? '모두 해제' : '모두 선택'}
        </button>
      </div>
      <div className="lk-dl-picks">
        <div className="g">
          {rows.map((r) => (
            <label key={r.id} className="it">
              <input type="checkbox" checked={sel.includes(r.id)} onChange={(e) => setSel(e.target.checked ? [...sel, r.id] : sel.filter((x) => x !== r.id))} />
              <span>
                {r.name}
                <small>{about(r)}</small>
              </span>
            </label>
          ))}
        </div>
      </div>
      <div className="lk-dl-f">
        <span>넣을 그룹</span>
        <div className="lk-chips">
          {groups.map((x) => (
            <button key={x} type="button" className={`chip ${to === x ? 'on' : ''}`} aria-pressed={to === x} onClick={() => setTo(x)}>
              {x}
            </button>
          ))}
        </div>
        <input value={groups.includes(to) ? '' : to} maxLength={20} placeholder="새 그룹 이름" aria-label="새 그룹 이름" onChange={(e) => setTo(e.target.value)} />
      </div>
      <label className="lk-dl-ck">
        <input type="checkbox" checked={photo} onChange={(e) => setPhoto(e.target.checked)} />
        사진도 함께 가져가기
      </label>
    </Modal>
  );
}

/** 회사 표준 그룹: 이 현장에 불러오기 · 표준 고치기 · 지금 구성 저장 */
function Standard({ pid, now, onChanged, onClose }: { pid: string; now: string[]; onChanged: () => void; onClose: () => void }) {
  const [list, set] = useState<StandardGroup[] | null>(null);
  const [tab, setTab] = useState<'load' | 'set'>('load');
  const [sel, setSel] = useState<string[]>([]);
  const [name, setName] = useState('');
  const [pick, setPick] = useState<string | null>(null);
  const [busy, lock] = useState(false);
  useEffect(() => {
    api<StandardGroup[]>('deal/standard')
      .then(set)
      .catch((e: Error) => toast(e.message));
  }, []);
  const go = async (fn: () => Promise<void>) => {
    lock(true);
    try {
      await fn();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      lock(false);
    }
  };
  const save = (groups: StandardGroup[]) => go(async () => set(await api<StandardGroup[]>('deal/standard', { method: 'PUT', body: { groups } })));
  const add = (kind: FinishGroupKind) => {
    const n = name.trim();
    if (!n) return toast('그룹 이름을 적어 주세요.');
    if (list?.some((g) => g.name === n)) return toast('같은 이름의 표준 그룹이 있어요.');
    setName('');
    void save([...(list ?? []), { id: crypto.randomUUID(), name: n, kind, items: [] }]);
  };
  return (
    <>
      <Modal
        title="표준 그룹"
        onClose={onClose}
        foot={
          tab === 'load' ? (
            <button
              className="btn acc"
              disabled={busy || !sel.length}
              onClick={() =>
                go(async () => {
                  const r = await api<{ groups: number; added: number }>(`deal/${pid}/finish/standard`, { method: 'POST', body: { ids: sel } });
                  toast(`그룹 ${r.groups}개와 품목 ${r.added}개를 불러왔어요.`);
                  onChanged();
                  onClose();
                })
              }
            >
              {sel.length}개 불러오기
            </button>
          ) : (
            <button
              className="btn"
              disabled={busy || !now.length}
              onClick={() =>
                go(async () => {
                  set(await api<StandardGroup[]>(`deal/${pid}/finish/standard/save`, { method: 'POST' }));
                  toast('이 현장 구성을 회사 표준으로 저장했어요.');
                })
              }
            >
              이 현장 구성을 표준으로 저장
            </button>
          )
        }
      >
        <div className="seg" data-guard-skip>
          <button className={tab === 'load' ? 'on' : ''} onClick={() => setTab('load')}>
            이 현장에 불러오기
          </button>
          <button className={tab === 'set' ? 'on' : ''} onClick={() => setTab('set')}>
            표준 정하기
          </button>
        </div>
        {!list ? (
          <Empty>불러오는 중…</Empty>
        ) : tab === 'load' ? (
          list.length ? (
            <div className="lk-dl-picks">
              <div className="g">
                {list.map((g) => {
                  const has = now.includes(g.name);
                  return (
                    <label key={g.id} className="it">
                      <input type="checkbox" disabled={has} checked={sel.includes(g.id)} onChange={(e) => setSel(e.target.checked ? [...sel, g.id] : sel.filter((x) => x !== g.id))} />
                      <span>
                        {g.name}
                        <small>{has ? '이 현장에 이미 있어요' : g.items.length ? `${g.items.length}개 · ${g.items.slice(0, 3).map((i) => i.name).join(', ')}` : '빈 그룹으로 들어가요'}</small>
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          ) : (
            <Empty>아직 표준 그룹이 없어요. &lsquo;표준 정하기&rsquo;에서 만들거나 이 현장 구성을 저장해 두세요.</Empty>
          )
        ) : (
          <>
            <p className="sm mut">회사 모두가 같이 써요. 새 현장에서 불러오면 정해 둔 자재까지 같이 들어가요.</p>
            <div className="row wrap" style={{ gap: 8 }}>
              <input className="grow" value={name} maxLength={20} placeholder="그룹 이름 (예: 욕실)" aria-label="표준 그룹 이름" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && add('MAT')} />
              <button className="btn" disabled={busy} onClick={() => add('MAT')}>
                마감재 그룹
              </button>
              <button className="btn" disabled={busy} onClick={() => add('APPL')}>
                가전 그룹
              </button>
            </div>
            <div className="lk-dl-picks">
              {list.map((g, i) => (
                <div key={g.id} className="g">
                  <div className="hd">
                    <b>{g.name}</b>
                    <small>{g.kind === 'APPL' ? '가전' : ''}</small>
                    <span className="grow" />
                    <button className="btn sm ghost" disabled={busy || i === 0} aria-label={`${g.name} 위로`} onClick={() => save(list.map((x, k) => (k === i - 1 ? g : k === i ? list[i - 1]! : x)))}>
                      <Icon name="up" size={16} />
                    </button>
                    <button className="btn sm ghost" onClick={() => setPick(g.id)}>
                      자재 담기
                    </button>
                    <button className="btn sm ghost" disabled={busy} aria-label={`${g.name} 표준에서 빼기`} onClick={() => save(list.filter((x) => x.id !== g.id))}>
                      <Icon name="trash" size={16} />
                    </button>
                  </div>
                  {g.items.map((it, k) => (
                    <div key={k} className="it">
                      <span>
                        {it.name}
                        <small>{[it.trade, it.brand, it.spec].filter(Boolean).join(' · ')}</small>
                      </span>
                      <button className="btn sm ghost" disabled={busy} aria-label={`${it.name} 빼기`} onClick={() => save(list.map((x) => (x.id === g.id ? { ...x, items: x.items.filter((_, j) => j !== k) } : x)))}>
                        <Icon name="x" size={16} />
                      </button>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </>
        )}
      </Modal>
      {pick && list && (
        <MaterialPicker
          space="표준 그룹"
          canSeeCost={false}
          onClose={() => setPick(null)}
          onPick={(ms) =>
            go(async () => {
              const all = await api<{ id: string; category: string; name: string; brand: string | null; spec: string | null; unit: string }[]>('materials/options');
              const items = ms.flatMap((m) => {
                const x = all.find((a) => a.id === m.materialId);
                return x ? [{ name: x.name, materialId: x.id, category: x.category, trade: m.trade, brand: x.brand ?? '', spec: x.spec ?? '', unit: x.unit }] : [];
              });
              set(await api<StandardGroup[]>('deal/standard', { method: 'PUT', body: { groups: list.map((g) => (g.id === pick ? { ...g, items: [...g.items, ...items] } : g)) } }));
              setPick(null);
            })
          }
        />
      )}
    </>
  );
}
