'use client';

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { LEAD_SOURCES, LEAD_STATUS, LEAD_STATUS_KEYS, type LeadStatusKey } from '@the-besir/shared';
import { Card, Empty, toast } from '@the-besir/ui';
import { api, useMe } from '@the-besir/web/client';
import { md, mdt, num, tel, today, useManagers, won, type Lead } from '@/components/interior';
import { LeadWindow } from '@/components/lead-window';
import { SalesPanel } from '@/components/sales-panel';

const STATUS_TONE: Record<LeadStatusKey, string> = {
  NEW: 'blu',
  APPOINTMENT: 'yel',
  SURVEY: 'yel',
  QUOTED: '',
  CONTRACTED: 'grn',
  ON_HOLD: 'mut',
};

/** 문의 · 상담 관리: 상태별 칸반(끌어서 이동) · 전체 목록. 카드를 누르면 손님 상담 창 */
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
  const openId = params.get('open');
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

  const open = (id: string | null) => router.replace(id ? `/lead?open=${id}` : '/lead', { scroll: false });
  const close = useCallback(() => router.replace('/lead', { scroll: false }), [router]);

  const move = async (id: string, status: LeadStatusKey) => {
    const cur = rows?.find((r) => r.id === id);
    if (!cur || cur.status === status) return;
    if (status === 'CONTRACTED' && cur.projects.length === 0) {
      toast('계약은 손님 상담 창의 ‘계약 · 현장’에서 현장을 만들면서 바꿔요.');
      return open(id);
    }
    setRows((rs) => rs?.map((r) => (r.id === id ? { ...r, status } : r)) ?? null);
    try {
      await api(`leads/${id}`, { method: 'PATCH', body: { status } });
    } catch (e) {
      toast((e as Error).message);
      reload();
    }
  };

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    rows?.forEach((r) => (c[r.status] = (c[r.status] ?? 0) + 1));
    return c;
  }, [rows]);

  return (
    <div className="col" style={{ gap: 14 }}>
      <div className="row wrap" style={{ gap: 8 }}>
        <div className="seg">
          <button className={view === 'board' ? 'on' : ''} onClick={() => setView('board')}>
            칸반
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
          style={{ maxWidth: 260 }}
        />
        )}
        <span className="grow" />
        {canWrite && (
          <button className="btn acc" onClick={() => setAdding((v) => !v)}>
            {adding ? '닫기' : '+ 새 문의'}
          </button>
        )}
      </div>

      {adding && (
        <NewLead
          onDone={(id) => {
            setAdding(false);
            reload();
            open(id);
          }}
        />
      )}

      {view === 'sales' ? (
        <SalesPanel ver={ver} onOpen={(id) => open(id)} />
      ) : !rows ? (
        <Card>
          <Empty>불러오는 중…</Empty>
        </Card>
      ) : view === 'board' ? (
        <div style={{ display: 'grid', gridAutoFlow: 'column', gridAutoColumns: 'minmax(230px, 1fr)', gap: 12, overflowX: 'auto', paddingBottom: 6 }}>
          {LEAD_STATUS_KEYS.map((s) => (
            <div
              key={s}
              className="card"
              style={{ padding: 10, minHeight: 240, display: 'flex', flexDirection: 'column', gap: 8 }}
              onDragOver={(e) => canWrite && e.preventDefault()}
              onDrop={(e) => {
                const id = e.dataTransfer.getData('text/lead');
                if (id) void move(id, s);
              }}
            >
              <div className="row sm b" style={{ padding: '2px 4px' }}>
                {LEAD_STATUS[s]}
                <span className="grow" />
                <span className="xs mut">{counts[s] ?? 0}</span>
              </div>
              {rows
                .filter((r) => r.status === s)
                .map((r) => (
                  <LeadCard key={r.id} lead={r} draggable={canWrite} onClick={() => open(r.id)} />
                ))}
            </div>
          ))}
        </div>
      ) : rows.length === 0 ? (
        <Card>
          <Empty>문의가 없어요.</Empty>
        </Card>
      ) : (
        <Card>
          <div style={{ overflowX: 'auto' }}>
            <table>
              <thead>
                <tr>
                  <th>접수</th>
                  <th>상태</th>
                  <th>성함</th>
                  <th>연락처</th>
                  <th>현장</th>
                  <th>평형</th>
                  <th>예산</th>
                  <th>채널</th>
                  <th>담당</th>
                  <th>다음 약속</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} onClick={() => open(r.id)} style={{ cursor: 'pointer' }}>
                    <td>{md(r.receivedAt)}</td>
                    <td>
                      <span className={`tag ${STATUS_TONE[r.status]}`}>{LEAD_STATUS[r.status]}</span>
                    </td>
                    <td className="b">{r.name}</td>
                    <td>{tel(r.phone)}</td>
                    <td style={{ maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.siteName || r.address}</td>
                    <td>{r.areaPyeong ? `${r.areaPyeong}평` : ''}</td>
                    <td>{won(r.budget)}</td>
                    <td>{r.source}</td>
                    <td>{r.manager?.name ?? ''}</td>
                    <td>{mdt(r.appointmentAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {openId && (
        <LeadWindow
          id={openId}
          initialTab={(['info', 'log', 'sched', 'est', 'contract', '3d'] as const).find((t) => t === params.get('tab'))}
          estimateId={params.get('est') ?? undefined}
          onClose={() => {
            close();
            setVer((v) => v + 1);
          }}
          onChanged={() => {
            reload();
            setVer((v) => v + 1);
          }}
        />
      )}
    </div>
  );
}

function LeadCard({ lead, draggable, onClick }: { lead: Lead; draggable: boolean; onClick: () => void }) {
  const soon = lead.appointmentAt && +new Date(lead.appointmentAt) > Date.now();
  return (
    <div
      draggable={draggable}
      onDragStart={(e) => e.dataTransfer.setData('text/lead', lead.id)}
      onClick={onClick}
      style={{
        cursor: 'pointer',
        border: '1px solid var(--line2)',
        borderRadius: 12,
        padding: '9px 10px',
        background: 'var(--bg3)',
      }}
    >
      <div className="row" style={{ gap: 6 }}>
        <span className="b">{lead.name}</span>
        {lead.areaPyeong ? <span className="xs mut">{lead.areaPyeong}평</span> : null}
        <span className="grow" />
        <span className="xs mut">{md(lead.receivedAt)}</span>
      </div>
      {(lead.siteName || lead.address) && (
        <div className="xs mut" style={{ marginTop: 3, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {lead.siteName || lead.address}
        </div>
      )}
      <div className="row wrap" style={{ gap: 4, marginTop: 6 }}>
        <span className="tag">{lead.source}</span>
        {lead.budget ? <span className="tag">{won(lead.budget)}</span> : null}
        {lead.manager && <span className="tag">{lead.manager.name}</span>}
        {soon && <span className="tag yel">{mdt(lead.appointmentAt)}</span>}
      </div>
    </div>
  );
}

function NewLead({ onDone }: { onDone: (id: string) => void }) {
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
          areaPyeong: num(f.areaPyeong) ?? undefined,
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
    <Card title="새 문의">
      <div className="fg fg3">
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
        <div style={{ gridColumn: 'span 2' }}>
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
        <div>
          <label>접수일</label>
          <input type="date" value={f.receivedAt} onChange={set('receivedAt')} />
        </div>
        <div>
          <label>담당자</label>
          <select value={f.managerId} onChange={set('managerId')}>
            <option value="">–</option>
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
      <div className="row" style={{ marginTop: 10 }}>
        <span className="grow" />
        <button className="btn acc" onClick={submit}>
          넣기
        </button>
      </div>
    </Card>
  );
}
