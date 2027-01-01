'use client';

import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { LEAD_SOURCES, LEAD_STATUS, LEAD_STATUS_KEYS, type LeadStatusKey } from '@the-besir/shared';
import { Card, Empty, Icon, toast } from '@the-besir/ui';
import { api, useMe } from '@the-besir/web/client';
import { dayDiff, md, mdt, num, pyeongNum, tel, today, useManagers, won, type Lead } from '@/components/interior';
import { LeadPanel } from '@/components/lead-panel';
import { type LeadTabKey } from '@/components/lead-window';
import { consultUrl, onLeadChanged, openConsult } from '@/components/consult-open';
import { SidePanel } from '@/components/side-panel';
import { SalesPanel } from '@/components/sales-panel';
import { DateInput } from '@/components/date-field';

const STATUS_TONE: Record<LeadStatusKey, string> = {
  NEW: 'blu',
  APPOINTMENT: 'yel',
  SURVEY: 'yel',
  QUOTED: '',
  CONTRACTED: 'grn',
  ON_HOLD: 'mut',
};

/** 문의 · 상담 관리: 상태별 칸반(끌어서 이동) · 전체 목록. 카드를 누르면 옆 패널, 더 깊은 일은 손님 상담 창(새 브라우저 창 /consult/:id) */
export default function LeadPage() {
  return (
    <Suspense>
      <Leads />
    </Suspense>
  );
}

function Leads() {
  const { me } = useMe();
  const canWrite = me?.access.lead === 'WRITE';
  const router = useRouter();
  const params = useSearchParams();
  // 옆 패널은 화면 안 상태로 바로 여닫고, 주소(?open=)는 따라 적기만 한다. 다른 화면 링크로 들어오면 주소를 따른다
  const urlOpen = params.get('open');
  const [openId, setOpenId] = useState(urlOpen);
  useEffect(() => setOpenId(urlOpen), [urlOpen]);
  const markOpen = (id: string | null) => {
    setOpenId(id);
    window.history.replaceState(null, '', id ? `/lead?open=${id}` : '/lead');
  };
  const [view, setView] = useState<'board' | 'list' | 'sales'>(params.get('view') === 'sales' ? 'sales' : 'board');
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<Lead[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [ver, setVer] = useState(0);

  const reload = useCallback(() => {
    api<Lead[]>(`leads${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ''}`)
      .then(setRows)
      .catch((e: Error) => toast(e.message));
  }, [q]);
  useEffect(() => {
    const t = setTimeout(reload, q ? 250 : 0);
    return () => clearTimeout(t);
  }, [reload, q]);

  /** tab 이 있으면 손님 상담 창을 새 창으로 열고, 여기는 그 손님의 옆 패널을 띄워 둔다 */
  const open = (id: string, tab?: LeadTabKey, est?: string) => {
    setAdding(false);
    if (tab) openConsult(id, { tab, est });
    markOpen(id);
  };
  // 예전 주소(/lead?open=&tab=)로 오면 상담 창 주소로 보낸다
  const oldTab = (['info', 'log', 'ask', 'sched', 'est', 'contract', 'page', '3d', 'chat'] as const).find((t) => t === params.get('tab'));
  useEffect(() => {
    if (openId && oldTab) router.replace(consultUrl(openId, { tab: oldTab, est: params.get('est') ?? undefined, ret: params.get('ret') ?? undefined }));
  }, [openId, oldTab, params, router]);
  const status = rows?.find((r) => r.id === openId)?.status;
  // 단계별은 같은 단계 안에서, 목록은 보이는 순서대로 넘긴다
  const ids = (rows ?? []).filter((r) => view === 'list' || r.status === status).map((r) => r.id);
  const close = useCallback(() => {
    setOpenId(null);
    window.history.replaceState(null, '', '/lead');
  }, []);

  const changed = useCallback(() => {
    reload();
    setVer((v) => v + 1);
  }, [reload]);
  // 새 창으로 연 상담 창에서 바꾼 것을 목록 · 옆 패널에 반영한다
  useEffect(() => onLeadChanged(changed), [changed]);

  const move = async (id: string, status: LeadStatusKey) => {
    const cur = rows?.find((r) => r.id === id);
    if (!cur || cur.status === status) return;
    if (status === 'CONTRACTED' && cur.projects.length === 0) {
      toast('계약은 현장을 만들면서 바꿔요.');
      return open(id, 'contract');
    }
    setRows((rs) => rs?.map((r) => (r.id === id ? { ...r, status } : r)) ?? null);
    try {
      await api(`leads/${id}`, { method: 'PATCH', body: { status } });
    } catch (e) {
      toast((e as Error).message);
      reload();
    }
  };

  return (
    <div className="col" style={{ gap: 14 }}>
      <div className="row wrap" style={{ gap: 8 }}>
        <div className="seg">
          <button className={view === 'board' ? 'on' : ''} onClick={() => setView('board')}>
            단계별
          </button>
          <button className={view === 'list' ? 'on' : ''} onClick={() => setView('list')}>
            전체 목록
          </button>
          <button className={view === 'sales' ? 'on' : ''} onClick={() => setView('sales')}>
            영업 현황
          </button>
        </div>
        {view !== 'sales' && (
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="이름 · 주소 · 단지 · 전화번호"
          className="lk-find"
          aria-label="손님 찾기"
        />
        )}
        <span className="grow" />
        {canWrite && (
          <button
            className="btn acc"
            data-leave
            onClick={() => {
              close();
              setAdding(true);
            }}
          >
            + 새 문의
          </button>
        )}
      </div>

      {adding && (
        <NewLead
          onClose={() => setAdding(false)}
          onDone={(id) => {
            reload();
            open(id);
          }}
        />
      )}

      {view === 'sales' ? (
        <SalesPanel ver={ver} onOpen={(id) => open(id)} />
      ) : !rows ? (
        <Card>
          <Empty>불러오는 중</Empty>
        </Card>
      ) : view === 'board' ? (
        <Board rows={rows} canWrite={canWrite} openId={openId} onOpen={(id) => open(id)} onMove={move} />
      ) : rows.length === 0 ? (
        <Card>
          <Empty>문의가 없어요.</Empty>
        </Card>
      ) : (
        <Card>
          <div style={{ overflowX: 'auto' }}>
            <table className="lk-leads">
              <thead>
                <tr>
                  <th>접수</th>
                  <th>상태</th>
                  <th>성함</th>
                  <th>연락처</th>
                  <th>현장</th>
                  <th className="opt">평형</th>
                  <th className="opt">예산</th>
                  <th className="opt">채널</th>
                  <th className="opt">담당</th>
                  <th>다음 약속</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className={r.id === openId ? 'cur' : ''} onClick={() => open(r.id)} style={{ cursor: 'pointer' }}>
                    <td>{md(r.receivedAt)}</td>
                    <td>
                      <span className={`tag ${STATUS_TONE[r.status]}`}>{LEAD_STATUS[r.status]}</span>
                    </td>
                    <td className="b">{r.name}</td>
                    <td>{tel(r.phone)}</td>
                    <td style={{ maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.siteName || r.address}</td>
                    <td className="opt">{r.areaPyeong ? `${r.areaPyeong}평` : ''}</td>
                    <td className="opt">{won(r.budget)}</td>
                    <td className="opt">{r.source}</td>
                    <td className="opt">{r.manager?.name ?? ''}</td>
                    <td>{mdt(r.appointmentAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {openId && !oldTab && (
        <LeadPanel id={openId} ids={ids} group={view === 'list' ? '전체' : undefined} onGo={(id) => open(id)} onFull={(tab, est) => open(openId, tab, est)} onClose={close} onChanged={changed} />
      )}
    </div>
  );
}

const ACTIVE: LeadStatusKey[] = LEAD_STATUS_KEYS.filter((s) => s !== 'CONTRACTED' && s !== 'ON_HOLD');
const CLOSED: LeadStatusKey[] = LEAD_STATUS_KEYS.filter((s) => s === 'CONTRACTED' || s === 'ON_HOLD');

/** 단계 칸. 끝난 단계(계약 · 보류)는 접어 두고 누르면 펼친다. 휴대폰은 단계 하나씩 보고 버튼으로 옮긴다 */
function Board({ rows, canWrite, openId, onOpen, onMove }: { rows: Lead[]; canWrite: boolean; openId: string | null; onOpen: (id: string) => void; onMove: (id: string, s: LeadStatusKey) => Promise<void> }) {
  const [on, setOn] = useState<LeadStatusKey>('NEW');
  const [wide, setWide] = useState(false);
  const [over, setOver] = useState<LeadStatusKey | null>(null);
  const kb = useRef<HTMLDivElement>(null);
  // 접은 칸을 펼치면 그 칸이 보이게 끝으로 민다
  useEffect(() => {
    if (wide) kb.current?.scrollTo({ left: 9999 });
  }, [wide]);
  // 옆 패널로 연 손님의 칸을 보이게 한다
  const openStatus = rows.find((r) => r.id === openId)?.status;
  useEffect(() => {
    if (!openStatus) return;
    setOn(openStatus);
    if (CLOSED.includes(openStatus)) setWide(true);
    const t = setTimeout(() => {
      const card = kb.current?.querySelector<HTMLElement>('.lk-lead.cur');
      card?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }, 50);
    return () => clearTimeout(t);
  }, [openId, openStatus]);
  const of = (s: LeadStatusKey) => rows.filter((r) => r.status === s);
  const drop = (s: LeadStatusKey) => ({
    onDragOver: (e: React.DragEvent) => {
      if (!canWrite) return;
      e.preventDefault();
      setOver(s);
    },
    onDragLeave: () => setOver(null),
    onDrop: (e: React.DragEvent) => {
      setOver(null);
      const id = e.dataTransfer.getData('text/lead');
      if (id) void onMove(id, s);
    },
  });
  const lane = (s: LeadStatusKey) => {
    const l = of(s);
    const sum = l.reduce((a, r) => a + (r.budget ?? 0), 0);
    const next = LEAD_STATUS_KEYS[LEAD_STATUS_KEYS.indexOf(s) + 1];
    return (
      <section key={s} className={`lane ${on === s ? 'on' : ''} ${over === s ? 'over' : ''}`} {...drop(s)}>
        <header>
          <div className="row" style={{ gap: 6 }}>
            <b>{LEAD_STATUS[s]}</b> <span className="mut">{l.length}</span>
            <span className="grow" />
            {CLOSED.includes(s) && (
              <button className="btn xs ghost shutit" onClick={() => setWide(false)}>
                접기
              </button>
            )}
          </div>
          <div className="sm mut">{sum ? `예산 ${won(sum)}` : '\u00a0'}</div>
        </header>
        {l.map((r) => (
          <LeadCard key={r.id} lead={r} current={r.id === openId} draggable={canWrite} onClick={() => onOpen(r.id)} onNext={canWrite && next && ACTIVE.includes(s) ? () => void onMove(r.id, next).then(() => next !== 'CONTRACTED' && setOn(next)) : undefined} />
        ))}
        {l.length === 0 && <p className="sm mut none">손님이 없어요</p>}
      </section>
    );
  };
  return (
    <>
      <div className="lk-stages" role="group" aria-label="단계">
        {LEAD_STATUS_KEYS.map((s) => (
          <button key={s} className={`chip ${on === s ? 'on' : ''}`} aria-pressed={on === s} onClick={() => setOn(s)}>
            {LEAD_STATUS[s]} {of(s).length}
          </button>
        ))}
      </div>
      <div ref={kb} className={`lk-kb ${wide ? 'wide' : ''}`}>
        {ACTIVE.map(lane)}
        <div className="shut">
          {CLOSED.map((s) => (
            <button key={s} className={`fold ${over === s ? 'over' : ''}`} aria-expanded={wide} onClick={() => setWide(!wide)} {...drop(s)}>
              {LEAD_STATUS[s]}
              <b>{of(s).length}</b>
            </button>
          ))}
        </div>
        {CLOSED.map(lane)}
      </div>
    </>
  );
}

function LeadCard({ lead, current, draggable, onClick, onNext }: { lead: Lead; current: boolean; draggable: boolean; onClick: () => void; onNext?: () => void }) {
  const soon = lead.appointmentAt && +new Date(lead.appointmentAt) > Date.now();
  const days = dayDiff(lead.receivedAt, today());
  const active = ACTIVE.includes(lead.status);
  return (
    <article className={`lk-lead ${current ? 'cur' : ''}`} aria-current={current || undefined} draggable={draggable} onDragStart={(e) => e.dataTransfer.setData('text/lead', lead.id)} onClick={onClick}>
      <button className="nm" onClick={(e) => (e.stopPropagation(), onClick())}>
        {lead.name}
      </button>
      <span>{[lead.siteName || lead.address, lead.areaPyeong && !(lead.siteName || lead.address || '').includes(`${lead.areaPyeong}평`) ? `${lead.areaPyeong}평` : ''].filter(Boolean).join(' ')}</span>
      <span className="sm mut">{[lead.budget ? won(lead.budget) : '', lead.source, lead.manager?.name].filter(Boolean).join(' · ')}</span>
      {soon ? (
        <span className="nx acc">
          <Icon name="sched" size={16} />
          {mdt(lead.appointmentAt)}
        </span>
      ) : active && days >= 7 ? (
        <span className="nx yel">
          <Icon name="alert" size={16} />
          약속 없음 · 접수 {days}일째
        </span>
      ) : active ? (
        <span className="nx mut">
          <Icon name="clock" size={16} />
          {days <= 0 ? '오늘 들어왔어요' : days === 1 ? '어제 들어왔어요' : `${days}일 전에 들어왔어요`}
        </span>
      ) : (
        <span className="sm mut">접수 {md(lead.receivedAt)}</span>
      )}
      {onNext && (
        <button className="btn next" onClick={(e) => (e.stopPropagation(), onNext())}>
          다음 단계로 옮기기
        </button>
      )}
    </article>
  );
}

function NewLead({ onDone, onClose }: { onDone: (id: string) => void; onClose: () => void }) {
  const managers = useManagers();
  const [f, setF] = useState({
    name: '',
    phone: '',
    address: '',
    areaPyeong: '',
    budget: '',
    source: '전화',
    receivedAt: today(),
    managerId: '',
    memo: '',
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const submit = async () => {
    if (!f.name.trim()) return toast('성함을 넣어 주세요.');
    const budget = num(f.budget);
    try {
      const l = await api<Lead>('leads', {
        body: {
          name: f.name,
          phone: f.phone || undefined,
          address: f.address || undefined,
          areaPyeong: pyeongNum(f.areaPyeong) ?? undefined,
          budget: budget == null ? undefined : budget * 10_000,
          source: f.source,
          receivedAt: f.receivedAt || undefined,
          managerId: f.managerId || undefined,
          memo: f.memo || undefined,
        },
      });
      toast('문의를 넣었어요.');
      onDone(l.id);
    } catch (e) {
      toast((e as Error).message);
    }
  };
  return (
    <SidePanel
      label="새 문의"
      onClose={onClose}
      footer={
        <button className="btn acc" onClick={submit}>
          넣기
        </button>
      }
    >
      <h2>새 문의</h2>
      <div className="fg fg2">
        <div>
          <label>성함</label>
          <input value={f.name} onChange={set('name')} autoFocus />
        </div>
        <div>
          <label>연락처</label>
          <input value={f.phone} onChange={set('phone')} inputMode="tel" placeholder="010-0000-0000" />
        </div>
        <div>
          <label>유입 채널</label>
          <select value={f.source} onChange={set('source')}>
            {LEAD_SOURCES.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </div>
        <div>
          <label>접수일</label>
          <DateInput value={f.receivedAt} onChange={set('receivedAt')} />
        </div>
        <div style={{ gridColumn: '1 / -1' }}>
          <label>현장 주소 · 단지</label>
          <input value={f.address} onChange={set('address')} />
        </div>
        <div>
          <label>평형</label>
          <input value={f.areaPyeong} onChange={set('areaPyeong')} inputMode="numeric" />
        </div>
        <div>
          <label>예산 (만 원)</label>
          <input value={f.budget} onChange={set('budget')} inputMode="numeric" />
        </div>
        <div style={{ gridColumn: '1 / -1' }}>
          <label>담당자</label>
          <select value={f.managerId} onChange={set('managerId')}>
            <option value="">담당자 없음</option>
            {managers.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </div>
        <div style={{ gridColumn: '1 / -1' }}>
          <label>요청사항</label>
          <textarea rows={2} value={f.memo} onChange={set('memo')} />
        </div>
      </div>
    </SidePanel>
  );
}
