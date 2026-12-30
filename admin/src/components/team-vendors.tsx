'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LINK_PHONE_MODES, PAY_METHODS, PAY_TYPES, PAY_TYPE_KEYS, PRICE_UNITS, TRADES, VENDOR_KINDS, VENDOR_PAY_TERMS, VENDOR_PAY_TERM_KEYS, type LinkPhoneMode, type PayType, type VendorKind, type VendorPayTerm } from '@the-besir/shared';
import { Empty, Icon, toast } from '@the-besir/ui';
import { api, useCan, useMe } from '@the-besir/web/client';
import { tel, type Vendor } from './interior';
import { ImportModal, downloadVcf, parseVcf } from './team-import';
import { Confirm, Field, IconBtn, ManageMenu, Modal, Switch, copyText, dateTime, errMsg, won, type TeamVendor, type VendorMember } from './team-kit';
import { ReviewCard, ScoreCell, VendorHistory, type VendorScore } from './vendor-review';

interface ListRes {
  vendors: TeamVendor[];
  phoneMode: LinkPhoneMode;
  canSeeCost: boolean;
}

const WORDS = {
  PARTNER: {
    title: '협력팀 목록',
    sub: '시공 · 인력 파트너(목공팀 · 전기팀 등)를 등록해 두면 일정 · 인건비 등록에서 골라 쓸 수 있어요.',
    add: '협력팀 추가',
    trade: '공정',
    empty: '아직 협력팀이 없어요. [협력팀 추가]로 첫 팀을 등록해 보세요.',
    people: '팀원 관리',
  },
  SUPPLIER: {
    title: '거래처 목록',
    sub: '자재 · 결제처를 등록해 두면 지출 · 발주에서 골라 쓸 수 있어요.',
    add: '거래처 추가',
    trade: '취급 품목',
    empty: "아직 거래처가 없어요. 협력팀 탭에서 업체를 수정해 '거래처'로 바꾸거나, [거래처 추가]로 새로 등록해 주세요.",
    people: '담당자 관리',
  },
} as const;

const linkWord = (v: TeamVendor) => (!v.link.has ? '링크 없음' : !v.link.on ? '꺼짐' : v.link.opens ? `켜짐 · ${v.link.opens}회` : '켜짐 · 안 열림');

/** 협력팀 · 거래처 탭 (kind 로 나눈다) */
export function TeamVendors({ kind }: { kind: VendorKind }) {
  const { me } = useMe();
  const canWrite = me?.access.team === 'WRITE';
  const w = WORDS[kind];
  const [res, setRes] = useState<ListRes | null>(null);
  const [scores, setScores] = useState<Map<string, VendorScore | null>>(new Map());
  const [fail, setFail] = useState('');
  const [chip, setChip] = useState('');
  const [q, setQ] = useState('');
  const [showOff, setShowOff] = useState(false);
  const [sort, setSort] = useState<'base' | 'score'>('base');
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [win, setWin] = useState<null | { t: 'form'; v?: TeamVendor } | { t: 'people'; v: TeamVendor } | { t: 'link'; v: TeamVendor } | { t: 'hist'; v: TeamVendor } | { t: 'del'; ids: string[]; name?: string } | { t: 'import' }>(null);

  const reload = useCallback(() => {
    api<ListRes>('team/vendors')
      .then(setRes)
      .catch((e: Error) => setFail(e.message));
    // 점수는 기존 협력업체 평가에서 가져온다 (권한이 없으면 비워 둔다)
    api<Vendor[]>('vendors?all=1')
      .then((rows) => setScores(new Map(rows.map((r) => [r.id, r.score]))))
      .catch(() => undefined);
  }, []);
  useEffect(reload, [reload]);

  const all = useMemo(() => (res?.vendors ?? []).filter((v) => v.kind === kind), [res, kind]);
  const chips = useMemo(() => {
    const used = new Set(all.flatMap((v) => v.trades));
    const known = TRADES.filter((t) => used.has(t)) as string[];
    return [...known, ...[...used].filter((t) => !known.includes(t)).sort()];
  }, [all]);
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    const list = all.filter(
      (v) =>
        (showOff || v.active) &&
        (!chip || v.trades.includes(chip)) &&
        (!s || [v.name, v.alias, v.trades.join(' '), v.contactName ?? '', v.phone ?? '', tel(v.phone), v.bankAccount ?? '', v.memo ?? '', v.address??'', ...v.members.flatMap(m=>[m.name,m.phone??'',tel(m.phone),m.role??''])].some(x=>x.toLowerCase().includes(s)||(/^[0-9 -]+$/.test(s)&&!!s.replace(/\D/g,'')&&x.replace(/\D/g,'').includes(s.replace(/\D/g,''))))),
    );
    const sc = (v: TeamVendor) => scores.get(v.id)?.score ?? 0;
    return [...list].sort(
      (a, b) =>
        Number(b.active) - Number(a.active) ||
        Number(b.favorite) - Number(a.favorite) ||
        (sort === 'score' ? sc(b) - sc(a) : TRADES.indexOf(a.trade as never) - TRADES.indexOf(b.trade as never)) ||
        a.name.localeCompare(b.name, 'ko'),
    );
  }, [all, chip, q, showOff, sort, scores]);

  if (fail) return <Empty>{fail}</Empty>;
  if (!res) return <Empty>불러오는 중</Empty>;
  const canSeeCost = res.canSeeCost;

  const patch = async (v: TeamVendor, body: Record<string, unknown>, ok?: string) => {
    try {
      const next = await api<TeamVendor>(`team/vendors/${v.id}`, { method: 'PATCH', body });
      setRes((r) => (r ? { ...r, vendors: r.vendors.map((x) => (x.id === v.id ? next : x)) } : r));
      if (ok) toast(ok);
    } catch (e) {
      toast(errMsg(e));
    }
  };
  const toggle = (id: string) =>
    setPicked((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const pickedList = all.filter((v) => picked.has(v.id));
  const stopPick = () => {
    setPicking(false);
    setPicked(new Set());
  };

  return (
    <div className="lk-tm">
      {kind === 'PARTNER' && (
        <div className="lk-tm-band">
          <Icon name="info" size={18} />
          <span>
            <b>시공팀 연결</b> · 협력팀마다 &lsquo;일정 모아보기 링크&rsquo;를 켜서 보내 주세요. 협력팀은 가입 없이 그 링크로 맡은 일정을 보고, 일정마다 작업 완료 · 사진 · 메모를 보내요. 보고는 현장 담당 알림과 현장 일정의 공정 상세로 와요.
          </span>
        </div>
      )}
      {kind === 'PARTNER' && (
        <div className="lk-tm-rev">
          <ReviewCard onChanged={reload} />
        </div>
      )}

      <section className="lk-tm-sec">
        <div className="lk-tm-sechd">
          <div>
            <h2>
              {w.title} <span className="n">{all.filter((v) => v.active).length}곳</span>
            </h2>
            <p>{w.sub}</p>
          </div>
          {canWrite && (
            <div className="row wrap acts">
              <button className="btn" onClick={() => setWin({ t: 'import' })}>
                <Icon name="upload" size={16} />
                명단 가져오기
              </button>
              <button className={`btn ${picking ? 'on' : ''}`} aria-pressed={picking} onClick={() => (picking ? stopPick() : setPicking(true))}>
                선택
              </button>
              <button className="btn acc lk-tm-addbtn" onClick={() => setWin({ t: 'form' })}>
                <Icon name="plus" size={18} />
                {w.add}
              </button>
            </div>
          )}
        </div>

        <div className="lk-tm-chips" role="group" aria-label={w.trade}>
          <button className={`chip ${chip === '' ? 'on' : ''}`} onClick={() => setChip('')}>
            전체
          </button>
          {chips.map((t) => (
            <button key={t} className={`chip ${chip === t ? 'on' : ''}`} onClick={() => setChip(chip === t ? '' : t)}>
              {t}
            </button>
          ))}
        </div>
        <div className="lk-tm-find">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`이름 · ${w.trade} · 담당자 · 전화 · 계좌 · 메모 검색`} aria-label="검색" />
          <span className="sm mut cnt">{chip || q.trim() ? `${shown.length}곳` : `전체 ${shown.length}곳`}</span>
          {kind === 'PARTNER' && (
            <div className="seg">
              <button className={sort === 'base' ? 'on' : ''} onClick={() => setSort('base')}>
                공정순
              </button>
              <button className={sort === 'score' ? 'on' : ''} onClick={() => setSort('score')}>
                점수순
              </button>
            </div>
          )}
          <label className="lk-tm-inl">
            <input type="checkbox" checked={showOff} onChange={(e) => setShowOff(e.target.checked)} />
            거래 중지도 보기
          </label>
        </div>
        {kind === 'PARTNER' && <p className="lk-tm-foot">협력팀을 등록하면 일정 링크가 함께 만들어져요. 주소는 보내기 전에는 아무도 몰라요.</p>}

        {picking && (
          <div className="lk-tm-pickbar">
            <b>{picked.size}곳 선택</b>
            <button className="btn sm" onClick={() => setPicked(new Set(shown.every(v=>picked.has(v.id))?[...picked].filter(id=>!shown.some(v=>v.id===id)):[...picked,...shown.map(v=>v.id)]))}>
              {shown.length && shown.every(v=>picked.has(v.id)) ? '검색 결과 선택 해제' : '검색 결과 모두 선택'}
            </button>
            <span className="grow" />
            <button className="btn sm" disabled={!picked.size} onClick={() => downloadVcf(pickedList)}>
              <Icon name="download" size={16} />
              주소록에 저장
            </button>
            <button className="btn sm lk-tm-danger" disabled={!picked.size} onClick={() => setWin({ t: 'del', ids: [...picked] })}>
              삭제
            </button>
            <button className="btn sm ghost" onClick={stopPick}>
              선택 끝내기
            </button>
          </div>
        )}

        {shown.length === 0 ? (
          <div className="lk-tm-none">{all.length ? '조건에 맞는 곳이 없어요.' : w.empty}</div>
        ) : (
          <ul className={`lk-tm-vlist ${kind === 'SUPPLIER' ? 'sup' : ''}`}>
            {shown.map((v) => (
              <li key={v.id} className={`lk-tm-vrow ${v.active ? '' : 'off'} ${picked.has(v.id) ? 'sel' : ''}`}>
                {picking ? (
                  <label className="pick">
                    <input type="checkbox" checked={picked.has(v.id)} onChange={() => toggle(v.id)} aria-label={`${v.name} 선택`} />
                  </label>
                ) : (
                  <button
                    type="button"
                    className={`star ${v.favorite ? 'on' : ''}`}
                    aria-pressed={v.favorite}
                    aria-label={v.favorite ? `${v.name} 즐겨찾기 풀기` : `${v.name} 즐겨찾기`}
                    title="즐겨찾기 — 목록 맨 위로"
                    disabled={!canWrite}
                    onClick={() => void patch(v, { favorite: !v.favorite })}
                  >
                    <Icon name="star" size={18} />
                  </button>
                )}
                <div className="c name">
                  <span className="l1">
                    <b>{v.name}</b>
                    {v.alias && <span className="mut">{v.alias}</span>}
                    {!v.active && <span className="tag">거래 중지</span>}
                  </span>
                  <span className="row wrap" style={{ gap: 4 }}>
                    {v.trades.map((t) => (
                      <span key={t} className="tag">
                        {t}
                      </span>
                    ))}
                  </span>
                  {v.memo && <span className="sm mut memo">{v.memo}</span>}
                </div>
                <div className="cells">
                <div className="c who">
                  <span className="l1">
                    {v.contactName || <span className="none">담당자 없음</span>}
                    {v.members.length > 0 && (
                      <button type="button" className="lk-tm-a" onClick={() => setWin({ t: 'people', v })}>
                        {kind === 'PARTNER' ? `팀원 ${v.members.length}명` : `담당자 ${v.members.length}명`}
                      </button>
                    )}
                  </span>
                  {v.phone ? (
                    <span className="row" style={{ gap: 2 }}>
                      <a href={`tel:${v.phone}`}>{tel(v.phone)}</a>
                      <IconBtn icon="copy" label="전화번호 복사" onClick={() => void copyText(tel(v.phone))} />
                    </span>
                  ) : (
                    <span className="none">전화 없음</span>
                  )}
                </div>
                {kind === 'PARTNER' && (
                  <div className="c pay">
                    <span className="lab">단가</span>
                    <span className="l1">{v.unitPrice ? `${won(v.unitPrice)} / ${v.unit}` : <span className="none">단가 없음</span>}</span>
                    {v.payType && PAY_TYPES[v.payType as PayType] && (
                      <span className="sm mut">
                        {PAY_TYPES[v.payType as PayType].label} · {PAY_TYPES[v.payType as PayType].sub}
                      </span>
                    )}
                  </div>
                )}
                <div className="c bank">
                  <span className="lab">계좌</span>
                  {canSeeCost ? (
                    v.bankAccount ? (
                      <span className="row" style={{ gap: 2 }}>
                        <span className="l1 acct">{v.bankAccount}</span>
                        <IconBtn icon="copy" label="계좌 복사" onClick={() => void copyText(v.bankAccount!, '계좌를 복사했어요.')} />
                      </span>
                    ) : (
                      <span className="none">계좌 없음</span>
                    )
                  ) : (
                    <span className={v.hasBankAccount ? 'l1' : 'none'}>{v.hasBankAccount ? '등록됨' : '계좌 없음'}</span>
                  )}
                  {v.payTerm && v.payTerm !== 'ON_ORDER' && <span className="sm mut">{VENDOR_PAY_TERMS[v.payTerm as VendorPayTerm]}</span>}
                </div>
                {kind === 'PARTNER' ? (
                  <>
                    <div className="c score">
                      <span className="lab">평가</span>
                      <button type="button" className="lk-tm-plain" onClick={() => setWin({ t: 'hist', v })} title="평가 기록 보기">
                        <ScoreCell s={scores.get(v.id) ?? null} />
                      </button>
                      <span className="sm mut">{v.activeProjects ? `진행 현장 ${v.activeProjects}곳` : '진행 현장 없음'}</span>
                    </div>
                    <div className="c link">
                      <span className="lab">일정 링크</span>
                      <button type="button" className={`lk-tm-linkbtn ${v.link.on ? 'on' : ''}`} onClick={() => setWin({ t: 'link', v })}>
                        <Icon name="link" size={16} />
                        {linkWord(v)}
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="c home">
                    <span className="lab">홈페이지</span>
                    {v.homepage ? (
                      <a className="l1 url" href={/^https?:\/\//.test(v.homepage) ? v.homepage : `https://${v.homepage}`} target="_blank" rel="noreferrer noopener">
                        {v.homepage.replace(/^https?:\/\//, '')}
                      </a>
                    ) : (
                      <span className="none">홈페이지 없음</span>
                    )}
                    {v.address && <span className="sm mut">{v.address}</span>}
                  </div>
                )}
                </div>
                <ManageMenu
                  label={`${v.name} 관리`}
                  items={[
                    { label: '연락처 저장', icon: 'download', onClick: () => downloadVcf([v]) },
                    { label: w.people, icon: 'users', onClick: () => setWin({ t: 'people', v }) },
                    kind === 'PARTNER' && { label: '일정 모아보기 링크', icon: 'link', onClick: () => setWin({ t: 'link', v }) },
                    kind === 'PARTNER' && { label: '평가 기록', icon: 'star', onClick: () => setWin({ t: 'hist', v }) },
                    canWrite && { label: '수정', icon: 'pen', onClick: () => setWin({ t: 'form', v }) },
                    canWrite && { label: '삭제', icon: 'trash', danger: true, onClick: () => setWin({ t: 'del', ids: [v.id], name: v.name }) },
                  ]}
                />
              </li>
            ))}
          </ul>
        )}
        {kind === 'PARTNER' && (
          <p className="lk-tm-foot">
            점수 = 현장 평가 평균(없으면 기본 별점) − 입고 문제 비율 × 2(최대 1) − 최근 2년 A/S 건당 0.25(최대 1). 발주 업체 추천은 점수 높은 순이에요. 계좌는 원가 열람 권한이 있는 사람만 봐요.
          </p>
        )}
      </section>

      {win?.t === 'form' && (
        <VendorForm
          v={win.v}
          kind={kind}
          canSeeCost={canSeeCost}
          suggest={chips}
          onClose={() => setWin(null)}
          onSaved={() => {
            setWin(null);
            reload();
          }}
        />
      )}
      {win?.t === 'people' && (
        <PeopleModal
          v={win.v}
          canWrite={!!canWrite}
          canSeeCost={canSeeCost}
          onClose={() => setWin(null)}
          onSaved={(next) => {
            setRes((r) => (r ? { ...r, vendors: r.vendors.map((x) => (x.id === next.id ? next : x)) } : r));
            setWin(null);
          }}
        />
      )}
      {win?.t === 'link' && (
        <LinkModal
          v={win.v}
          canWrite={!!canWrite}
          phoneMode={res.phoneMode}
          onPhoneMode={(phoneMode) => setRes({ ...res, phoneMode })}
          onClose={() => {
            setWin(null);
            reload();
          }}
        />
      )}
      {win?.t === 'hist' && <VendorHistory id={win.v.id} name={win.v.name} score={scores.get(win.v.id) ?? null} onClose={() => setWin(null)} />}
      {win?.t === 'import' && (
        <ImportModal
          kind={kind}
          list={all}
          onClose={() => setWin(null)}
          onDone={() => {
            setWin(null);
            reload();
          }}
        />
      )}
      {win?.t === 'del' && (
        <Confirm
          title={win.name ? `${win.name}을(를) 지울까요?` : `${win.ids.length}곳을 지울까요?`}
          yes="지우기"
          danger
          onClose={() => setWin(null)}
          onYes={async () => {
            try {
              const r = await api<{ removed: number }>('team/vendors/remove', { body: { ids: win.ids } });
              toast(`${r.removed}곳을 지웠어요.`);
              setWin(null);
              stopPick();
              reload();
            } catch (e) {
              toast(errMsg(e));
            }
          }}
        >
          {kind === 'PARTNER' ? '지우면 이 팀의 일정 모아보기 링크도 함께 꺼지고, 남긴 평가도 사라져요. ' : ''}
          관련 일정 · 지출 기록은 그대로 남아요. 잠시 거래를 쉬는 것이라면 [수정]에서 '거래 중지'로 바꿔 주세요.
        </Confirm>
      )}
    </div>
  );
}

/* ───────── 추가 · 수정 창 ───────── */

const digitsOnly = (s: string) => s.replace(/\D/g, '');
const comma = (s: string) => (digitsOnly(s) ? Number(digitsOnly(s)).toLocaleString('ko-KR') : '');

function VendorForm({ v, kind: tabKind, canSeeCost, suggest, onClose, onSaved }: { v?: TeamVendor; kind: VendorKind; canSeeCost: boolean; suggest: string[]; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({
    kind: v?.kind ?? tabKind,
    name: v?.name ?? '',
    alias: v?.alias ?? '',
    trades: v?.trades ?? ([] as string[]),
    contactName: v?.contactName ?? '',
    phone: tel(v?.phone),
    payType: v?.payType ?? '',
    unitPrice: v?.unitPrice ? v.unitPrice.toLocaleString('ko-KR') : '',
    unit: v?.unit ?? '일',
    taxOnUs: v?.taxOnUs ?? false,
    bankAccount: v?.bankAccount ?? '',
    payMethod: v?.payMethod ?? '',
    payTerm: v?.payTerm ?? '',
    rating: v?.rating ?? 4,
    memo: v?.memo ?? '',
    address: v?.address ?? '',
    homepage: v?.homepage ?? '',
    active: v?.active ?? true,
  });
  const [custom, setCustom] = useState('');
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const partner = f.kind === 'PARTNER';
  const options = useMemo(() => {
    const base = partner ? (TRADES as readonly string[]) : suggest;
    return [...new Set([...base, ...f.trades])];
  }, [partner, suggest, f.trades]);
  const flip = (t: string) => setF((x) => ({ ...x, trades: x.trades.includes(t) ? x.trades.filter((y) => y !== t) : [...x.trades, t] }));
  const addCustom = () => {
    const t = custom.trim();
    if (!t) return;
    if (!f.trades.includes(t)) setF((x) => ({ ...x, trades: [...x.trades, t] }));
    setCustom('');
  };
  const fromVcf = async (file0: File | undefined) => {
    if (!file0) return;
    const [c] = parseVcf(await file0.text());
    if (!c) return toast('연락처를 읽지 못했어요.');
    setF((x) => ({ ...x, name: x.name || c.name, contactName: c.contactName ?? x.contactName, phone: c.phone ? tel(c.phone) : x.phone }));
    toast('연락처에서 이름과 전화를 채웠어요.');
  };
  const save = async () => {
    if (!f.name.trim()) return toast('업체 이름을 적어 주세요.');
    if (partner && !f.trades.length) return toast('공정을 하나 이상 골라 주세요.');
    const body: Record<string, unknown> = {
      kind: f.kind,
      name: f.name.trim(),
      alias: f.alias,
      trades: f.trades,
      contactName: f.contactName,
      phone: f.phone,
      payType: partner ? f.payType || null : null,
      unitPrice: partner && digitsOnly(f.unitPrice) ? Number(digitsOnly(f.unitPrice)) : null,
      unit: f.unit,
      taxOnUs: partner && f.taxOnUs,
      payMethod: f.payMethod,
      payTerm: f.payTerm,
      rating: f.rating,
      memo: f.memo,
      address: f.address,
      homepage: f.homepage,
    };
    if (canSeeCost) body.bankAccount = f.bankAccount;
    if (v) body.active = f.active;
    setBusy(true);
    try {
      await api(v ? `team/vendors/${v.id}` : 'team/vendors', { method: v ? 'PATCH' : 'POST', body });
      toast(v ? '고쳤어요.' : `${VENDOR_KINDS[f.kind]}을 더했어요.`);
      onSaved();
    } catch (e) {
      toast(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={v ? `${v.name} 수정` : `${VENDOR_KINDS[f.kind]} 추가`}
      onClose={onClose}
      foot={
        <>
          {v && (
            <label className="lk-tm-inl">
              <input type="checkbox" checked={!f.active} onChange={(e) => setF({ ...f, active: !e.target.checked })} />
              거래 중지
            </label>
          )}
          <span className="grow" />
          <button className="btn ghost" onClick={onClose}>
            취소
          </button>
          <button className="btn acc" disabled={busy} onClick={() => void save()}>
            {v ? '저장' : '추가'}
          </button>
        </>
      }
    >
      <div className="lk-tm-form">
        <Field label="종류" full>
          <div className="lk-tm-kinds" role="radiogroup" aria-label="종류">
            {(Object.keys(VENDOR_KINDS) as VendorKind[]).map((k) => (
              <button key={k} type="button" role="radio" aria-checked={f.kind === k} className={f.kind === k ? 'on' : ''} onClick={() => setF({ ...f, kind: k })}>
                <b>{VENDOR_KINDS[k]}</b>
                <small>{k === 'PARTNER' ? '시공 · 인력 파트너' : '자재 · 결제처'}</small>
              </button>
            ))}
          </div>
        </Field>
        <Field label="업체명" need>
          <input value={f.name} maxLength={60} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder={partner ? '예: 한빛목공' : '예: 새봄타일'} />
        </Field>
        <Field label="별칭">
          <input value={f.alias} maxLength={30} onChange={(e) => setF({ ...f, alias: e.target.value })} placeholder="예: 김 반장님" />
        </Field>
        <Field label={partner ? '공정' : '취급 품목'} need={partner} full hint={partner ? '여러 개 고를 수 있어요. 첫 번째가 대표 공정이에요.' : '타일, 조명, 수전처럼 적어 주세요.'}>
          <div className="lk-tm-pickchips">
            {options.map((t) => (
              <button key={t} type="button" className={`chip ${f.trades.includes(t) ? 'on' : ''}`} aria-pressed={f.trades.includes(t)} onClick={() => flip(t)}>
                {t}
              </button>
            ))}
            <span className="addc">
              <input
                value={custom}
                maxLength={30}
                onChange={(e) => setCustom(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addCustom();
                  }
                }}
                placeholder="직접 입력"
                aria-label={`${partner ? '공정' : '취급 품목'} 직접 입력`}
              />
              <button type="button" className="btn sm" onClick={addCustom}>
                더하기
              </button>
            </span>
          </div>
        </Field>
        <Field label="담당자">
          <input value={f.contactName} maxLength={30} onChange={(e) => setF({ ...f, contactName: e.target.value })} />
        </Field>
        <Field label="전화">
          <input value={f.phone} inputMode="tel" maxLength={20} onChange={(e) => setF({ ...f, phone: e.target.value })} placeholder="010-0000-0000" />
        </Field>
        <div className="full">
          <input ref={file} type="file" accept=".vcf,text/vcard" hidden onChange={(e) => void fromVcf(e.target.files?.[0])} />
          <button type="button" className="btn sm" onClick={() => file.current?.click()}>
            <Icon name="upload" size={16} />
            연락처 파일(.vcf) 가져오기
          </button>
        </div>

        {partner && (
          <>
            <Field label="지급 형태" full>
              <div className="lk-tm-pays" role="radiogroup" aria-label="지급 형태">
                {PAY_TYPE_KEYS.map((k) => (
                  <button key={k} type="button" role="radio" aria-checked={f.payType === k} className={f.payType === k ? 'on' : ''} onClick={() => setF({ ...f, payType: f.payType === k ? '' : k })}>
                    <b>
                      {PAY_TYPES[k].label} <span>{PAY_TYPES[k].sub}</span>
                    </b>
                    <small>{PAY_TYPES[k].desc}</small>
                  </button>
                ))}
              </div>
            </Field>
            <Field label="일당 (단가)">
              <div className="lk-tm-unit">
                <input value={f.unitPrice} inputMode="numeric" maxLength={12} onChange={(e) => setF({ ...f, unitPrice: comma(e.target.value) })} placeholder="예: 250,000" />
                <span>원</span>
              </div>
            </Field>
            <Field label="단위">
              <select value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })}>
                {[...new Set([...PRICE_UNITS, f.unit])].map((u) => (
                  <option key={u}>{u}</option>
                ))}
              </select>
            </Field>
            <label className="lk-tm-check full">
              <input type="checkbox" checked={f.taxOnUs} onChange={(e) => setF({ ...f, taxOnUs: e.target.checked })} />
              <span>
                <b>세금은 우리가 부담</b>
                <small>일당이 받는 분 실수령액이 되도록, 떼는 만큼 지급 총액을 올려요.</small>
              </span>
            </label>
          </>
        )}

        {canSeeCost ? (
          <Field label="계좌" full hint="인건비를 등록할 때 복사해 쓰기 좋게 한 줄로 적어요. 원가 열람 권한이 있는 사람만 봐요.">
            <input value={f.bankAccount} maxLength={100} onChange={(e) => setF({ ...f, bankAccount: e.target.value })} placeholder="예: 국민 123-45-678901 김OO" />
          </Field>
        ) : (
          <p className="lk-tm-hint full">계좌는 원가 열람 권한이 있는 사람만 보고 고쳐요.</p>
        )}
        <Field label="주로 쓰는 결제수단">
          <select value={f.payMethod} onChange={(e) => setF({ ...f, payMethod: e.target.value })}>
            <option value="">지정 안 함</option>
            {PAY_METHODS.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </Field>
        <Field label="결제 조건" hint="지급 예정일을 셈할 때 써요.">
          <select value={f.payTerm} onChange={(e) => setF({ ...f, payTerm: e.target.value })}>
            <option value="">{VENDOR_PAY_TERMS.ON_ORDER} · 기본</option>
            {VENDOR_PAY_TERM_KEYS.filter((k) => k !== 'ON_ORDER').map((k) => (
              <option key={k} value={k}>
                {VENDOR_PAY_TERMS[k]}
              </option>
            ))}
          </select>
        </Field>
        {!partner && (
          <>
            <Field label="주소">
              <input value={f.address} maxLength={120} onChange={(e) => setF({ ...f, address: e.target.value })} />
            </Field>
            <Field label="홈페이지">
              <input value={f.homepage} maxLength={200} inputMode="url" onChange={(e) => setF({ ...f, homepage: e.target.value })} placeholder="예: example.com" />
            </Field>
          </>
        )}
        {partner && (
          <Field label="기본 별점" full hint="현장 평가가 쌓이기 전까지 이 별점으로 점수를 매겨요.">
            <span className="lk-tm-stars" role="radiogroup" aria-label="기본 별점">
              {[1, 2, 3, 4, 5].map((i) => (
                <button key={i} type="button" role="radio" aria-checked={f.rating === i} aria-label={`${i}점`} className={i <= f.rating ? 'on' : ''} onClick={() => setF({ ...f, rating: i })}>
                  <Icon name="star" size={24} />
                </button>
              ))}
            </span>
          </Field>
        )}
        <Field label="메모" full>
          <textarea rows={2} value={f.memo} maxLength={1000} onChange={(e) => setF({ ...f, memo: e.target.value })} placeholder="예: 주말 작업 가능, 자재 직접 가져옴" />
        </Field>
      </div>
    </Modal>
  );
}

/* ───────── 팀원 관리 · 담당자 관리 ───────── */

interface Draft {
  key: string;
  id?: string;
  name: string;
  phone: string;
  role: string;
  dayPay: string;
  account: string;
  hasAccount: boolean;
  tax33: boolean;
  lead: boolean;
}
const draftOf = (m: VendorMember): Draft => ({ key: m.id, id: m.id, name: m.name, phone: tel(m.phone), role: m.role ?? '', dayPay: m.dayPay ? m.dayPay.toLocaleString('ko-KR') : '', account: m.account ?? '', hasAccount: m.hasAccount, tax33: m.tax33, lead: m.lead });

function PeopleModal({ v, canWrite, canSeeCost, onClose, onSaved }: { v: TeamVendor; canWrite: boolean; canSeeCost: boolean; onClose: () => void; onSaved: (v: TeamVendor) => void }) {
  const partner = v.kind === 'PARTNER';
  const [rows, setRows] = useState<Draft[]>(() => v.members.map(draftOf));
  const [busy, setBusy] = useState(false);
  const set = (key: string, p: Partial<Draft>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...p } : p.lead ? { ...r, lead: false } : r)));
  const add = () => setRows((rs) => [...rs, { key: `n${Date.now()}`, name: '', phone: '', role: '', dayPay: v.unitPrice ? v.unitPrice.toLocaleString('ko-KR') : '', account: '', hasAccount: false, tax33: v.payType === 'FREELANCE', lead: partner && rs.length === 0 }]);
  const save = async () => {
    const list = rows.filter((r) => r.name.trim());
    setBusy(true);
    try {
      const next = await api<TeamVendor>(`team/vendors/${v.id}/members`, {
        method: 'PUT',
        body: {
          members: list.map((r) => ({
            id: r.id,
            name: r.name.trim(),
            phone: r.phone,
            role: r.role,
            dayPay: partner && digitsOnly(r.dayPay) ? Number(digitsOnly(r.dayPay)) : null,
            ...(canSeeCost ? { account: r.account } : {}),
            tax33: partner && r.tax33,
            lead: partner && r.lead,
          })),
        },
      });
      toast('저장했어요.');
      onSaved(next);
    } catch (e) {
      toast(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title={`${v.name} ${partner ? '팀원' : '담당자'}`}
      sub={partner ? '팀원별로 일당 · 계좌 · 3.3% 기본값과 연락처를 관리해요. 혼자 일하는 분은 팀원 한 명(본인)인 팀이에요.' : '이 거래처의 담당자를 여러 명 등록할 수 있어요.'}
      onClose={onClose}
      foot={
        canWrite ? (
          <>
            <button className="btn" data-guard-skip onClick={add}>
              <Icon name="plus" size={16} />
              {partner ? '팀원 추가' : '담당자 추가'}
            </button>
            <span className="grow" />
            <button className="btn ghost" onClick={onClose}>
              취소
            </button>
            <button className="btn acc" disabled={busy} onClick={() => void save()}>
              저장
            </button>
          </>
        ) : undefined
      }
    >
      {rows.length === 0 && <div className="lk-tm-none">아직 등록한 {partner ? '팀원이' : '담당자가'} 없어요.</div>}
      <ul className="lk-tm-people">
        {rows.map((r) => (
          <li key={r.key}>
            <div className="grid2">
              <Field label="이름">
                <input value={r.name} maxLength={30} disabled={!canWrite} onChange={(e) => set(r.key, { name: e.target.value })} />
              </Field>
              <Field label="전화">
                <input value={r.phone} inputMode="tel" maxLength={20} disabled={!canWrite} onChange={(e) => set(r.key, { phone: e.target.value })} placeholder="010-0000-0000" />
              </Field>
              {partner ? (
                <>
                  <Field label="일당">
                    <div className="lk-tm-unit">
                      <input value={r.dayPay} inputMode="numeric" maxLength={12} disabled={!canWrite} onChange={(e) => set(r.key, { dayPay: comma(e.target.value) })} />
                      <span>원</span>
                    </div>
                  </Field>
                  <Field label="계좌">{canSeeCost ? <input value={r.account} maxLength={100} disabled={!canWrite} onChange={(e) => set(r.key, { account: e.target.value })} placeholder="은행 · 번호 · 예금주" /> : <input value={r.hasAccount ? '등록됨' : ''} disabled placeholder="원가 열람 권한 필요" />}</Field>
                </>
              ) : (
                <Field label="직함" full>
                  <input value={r.role} maxLength={20} disabled={!canWrite} onChange={(e) => set(r.key, { role: e.target.value })} placeholder="예: 영업 과장" />
                </Field>
              )}
            </div>
            <div className="row wrap opts">
              {partner && (
                <>
                  <label className="lk-tm-inl">
                    <input type="checkbox" checked={r.tax33} disabled={!canWrite} onChange={(e) => set(r.key, { tax33: e.target.checked })} />
                    3.3% 기본
                  </label>
                  <label className="lk-tm-inl">
                    <input type="radio" name={`lead-${v.id}`} checked={r.lead} disabled={!canWrite} onChange={() => set(r.key, { lead: true })} />
                    반장
                  </label>
                </>
              )}
              <span className="grow" />
              {canWrite && (
                <button type="button" className="btn sm ghost" data-guard-skip onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}>
                  <Icon name="trash" size={16} />
                  빼기
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </Modal>
  );
}

/* ───────── 일정 모아보기 링크 ───────── */

interface LinkRes {
  on: boolean;
  url: string | null;
  opens: number;
  lastAt: string | null;
  hasPhone: boolean;
  /** 보낼 번호 (가린 것) */
  to?: string | null;
}

function LinkModal({ v, canWrite, phoneMode, onPhoneMode, onClose }: { v: TeamVendor; canWrite: boolean; phoneMode: LinkPhoneMode; onPhoneMode: (m: LinkPhoneMode) => void; onClose: () => void }) {
  const can = useCan();
  const [l, setL] = useState<LinkRes | null>(null);
  const [ask, setAsk] = useState(false);
  const [sent, setSent] = useState<{ example: boolean; sent: 'alimtalk' | 'sms' | null } | null>(null);
  useEffect(() => {
    api<LinkRes>(`team/vendors/${v.id}/link`)
      .then(setL)
      .catch((e: Error) => toast(e.message));
  }, [v.id]);
  const put = async (body: Record<string, unknown>, ok: string) => {
    try {
      setL(await api<LinkRes>(`team/vendors/${v.id}/link`, { method: 'PUT', body }));
      toast(ok);
    } catch (e) {
      toast(errMsg(e));
    }
  };
  const send = async () => {
    try {
      setSent(await api<{ example: boolean; sent: 'alimtalk' | 'sms' | null }>(`team/vendors/${v.id}/link/send`, { method: 'POST' }));
    } catch (e) {
      toast(errMsg(e));
    }
  };
  const mode = async (m: LinkPhoneMode) => {
    try {
      await api('team/vendors/link-setting', { method: 'PUT', body: { phoneMode: m } });
      onPhoneMode(m);
    } catch (e) {
      toast(errMsg(e));
    }
  };
  return (
    <Modal title="일정 모아보기 링크" sub={`${v.name} · 로그인 없이 이 팀이 태그된 일정만 보여요.`} onClose={onClose}>
      {!l ? (
        <Empty>불러오는 중</Empty>
      ) : (
        <div className="col" style={{ gap: 16 }}>
          <div className="lk-tm-onoff">
            <div>
              <b>{l.on ? '링크가 켜져 있어요' : '링크가 꺼져 있어요'}</b>
              <small>{l.on ? '일정에 이 팀을 태그하면 링크에 바로 반영돼요. 주소를 다시 보낼 필요가 없어요.' : '끄면 주소를 알아도 열 수 없어요. 다시 켜면 같은 주소로 열려요.'}</small>
            </div>
            <Switch on={l.on} label="일정 링크" disabled={!canWrite} onChange={(on) => void put({ on }, on ? '링크를 켰어요.' : '링크를 껐어요.')} />
          </div>
          {l.url ? (
            <div className={`lk-tm-link ${l.on ? '' : 'off'}`}>
              <span>{l.url}</span>
              <button className="btn sm" data-guard-skip disabled={!l.on} onClick={() => void copyText(l.url!, '주소를 복사했어요.')}>
                <Icon name="copy" size={16} />
                복사
              </button>
              <a className="btn sm" href={l.on ? l.url : undefined} target="_blank" rel="noreferrer noopener" aria-disabled={!l.on}>
                <Icon name="ext" size={16} />
                열기
              </a>
            </div>
          ) : (
            <div className="lk-tm-none">아직 주소가 없어요. 켜면 주소가 만들어져요.</div>
          )}
          <dl className="lk-tm-stat">
            <div>
              <dt>열린 횟수</dt>
              <dd>{l.opens}회</dd>
            </div>
            <div>
              <dt>마지막으로 연 시각</dt>
              <dd>{l.lastAt ? dateTime(l.lastAt) : '아직 안 열림'}</dd>
            </div>
          </dl>
          {canWrite && (
            <div className="row wrap">
              <button className="btn" data-guard-skip disabled={!l.on || !l.hasPhone || !can('client.alimtalk')} onClick={() => confirm(`${l.to ?? '등록된 번호'} 로 일정 링크를 보낼까요?`) && void send()} title={!can('client.alimtalk') ? '알림톡 발송 권한이 있어야 보낼 수 있어요' : l.hasPhone ? undefined : '전화번호를 먼저 넣어 주세요'}>
                <Icon name="send" size={16} />
                협력팀에게 일정 링크 보내기
              </button>
              <button className="btn ghost" data-guard-skip onClick={() => setAsk(true)}>
                <Icon name="refresh" size={16} />새 주소 만들기
              </button>
            </div>
          )}
          {l.hasPhone && l.to && canWrite && <p className="sm mut">받는 번호 {l.to}</p>}
          {!l.hasPhone && canWrite && <p className="sm mut">전화번호가 없어 보낼 수 없어요. [수정]에서 전화를 넣거나 주소를 복사해 전해 주세요.</p>}
          {sent && (
            <div className="note">
              {sent.example
                ? '문자 서비스 키가 서버에 아직 없어 보내지 않았어요. 주소를 복사해 직접 전해 주세요.'
                : sent.sent === 'alimtalk'
                  ? '카카오 알림톡으로 일정 링크를 보냈어요.'
                  : '알림톡 템플릿이 아직 승인 전이라 문자로 일정 링크를 보냈어요.'}
            </div>
          )}
          <div className="lk-tm-f full">
            <label>링크 화면의 전화 버튼</label>
            <div className="seg" data-guard-skip>
              {(Object.keys(LINK_PHONE_MODES) as LinkPhoneMode[]).map((k) => (
                <button key={k} type="button" className={phoneMode === k ? 'on' : ''} disabled={!canWrite} onClick={() => void mode(k)}>
                  {LINK_PHONE_MODES[k]}
                </button>
              ))}
            </div>
            <p className="hint">모든 협력팀 링크에 똑같이 적용돼요. 대표 · 총괄매니저만 바꿀 수 있어요.</p>
          </div>
        </div>
      )}
      {ask && (
        <Confirm
          title="새 주소를 만들까요?"
          yes="새 주소 만들기"
          onClose={() => setAsk(false)}
          onYes={async () => {
            await put({ regenerate: true, on: true }, '새 주소를 만들었어요. 전 주소는 이제 열리지 않아요.');
            setAsk(false);
          }}
        >
          지금 주소는 바로 막혀요. 이미 보낸 협력팀에게는 새 주소를 다시 보내야 해요.
        </Confirm>
      )}
    </Modal>
  );
}
