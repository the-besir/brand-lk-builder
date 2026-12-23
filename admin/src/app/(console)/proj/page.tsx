'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { PROJECT_STATUS, PROJECT_STATUS_KEYS, type ProjectStatusKey } from '@the-besir/shared';
import { Card, Empty, Kpi, toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { PROJECT_TONE, elapsed, md, won, type Project } from '@/components/interior';

/** 현장 관리: 계약 이후 현장 목록. 문의 · 상담에서 계약 전환하면 여기 생긴다 */
export default function ProjectsPage() {
  const [filter, setFilter] = useState<ProjectStatusKey | 'ACTIVE' | ''>('ACTIVE');
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<Project[] | null>(null);

  const reload = useCallback(() => {
    api<Project[]>(`projects${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ''}`)
      .then(setRows)
      .catch((e: Error) => toast(e.message));
  }, [q]);
  useEffect(() => {
    const t = setTimeout(reload, q ? 250 : 0);
    return () => clearTimeout(t);
  }, [reload, q]);

  const shown = useMemo(
    () =>
      rows?.filter((r) =>
        filter === 'ACTIVE' ? ['CONTRACTED', 'STARTED', 'IN_PROGRESS'].includes(r.status) : !filter || r.status === filter,
      ) ?? null,
    [rows, filter],
  );
  const active = rows?.filter((r) => ['CONTRACTED', 'STARTED', 'IN_PROGRESS'].includes(r.status)) ?? [];

  return (
    <div className="col" style={{ gap: 14 }}>
      <div className="grid g3">
        <Kpi label="진행 현장" value={`${active.length}곳`} sub="계약 · 착공 · 시공중" />
        <Kpi label="진행 현장 계약액" value={won(active.reduce((a, r) => a + r.contractAmount, 0)) || '0'} sub="VAT 포함" />
        <Kpi
          label="이번 달 준공 예정"
          value={`${active.filter((r) => r.endDate && new Date(r.endDate).getMonth() === new Date().getMonth() && new Date(r.endDate).getFullYear() === new Date().getFullYear()).length}곳`}
        />
      </div>
      <div className="row wrap" style={{ gap: 8 }}>
        <div className="seg">
          {[{ k: 'ACTIVE' as const, l: '진행 중' }, ...PROJECT_STATUS_KEYS.map((k) => ({ k, l: PROJECT_STATUS[k] })), { k: '' as const, l: '전체' }].map((f) => (
            <button key={f.l} className={filter === f.k ? 'on' : ''} onClick={() => setFilter(f.k)}>
              {f.l}
            </button>
          ))}
        </div>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="현장 · 주소 · 고객" style={{ maxWidth: 240 }} />
        <span className="grow" />
        <Link href="/proj/today" className="btn sm acc" style={{ textDecoration: 'none' }}>
          오늘 현장
        </Link>
      </div>

      {!shown ? (
        <Card>
          <Empty>불러오는 중…</Empty>
        </Card>
      ) : shown.length === 0 ? (
        <Card>
          <Empty>
            현장이 없어요. 문의 · 상담에서 손님 상담 창의 &lsquo;계약 · 현장&rsquo; 탭으로 계약 전환하면 여기에 생겨요.
          </Empty>
        </Card>
      ) : (
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))' }}>
          {shown.map((p) => {
            const pct = elapsed(p);
            return (
              <Link key={p.id} href={`/proj/${p.id}`} className="card" style={{ display: 'block' }}>
                <div className="row" style={{ gap: 6 }}>
                  <span className={`tag ${PROJECT_TONE[p.status]}`}>{PROJECT_STATUS[p.status]}</span>
                  <span className="b" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {p.name}
                  </span>
                </div>
                <div className="xs mut" style={{ marginTop: 6 }}>
                  {p.address || '주소 없음'}
                </div>
                <div className="row sm" style={{ marginTop: 10, gap: 10 }}>
                  <span>{won(p.contractAmount) || '금액 없음'}</span>
                  <span className="mut">
                    {p.startDate ? `${md(p.startDate)} ~ ${md(p.endDate)}` : '착공일 미정'}
                  </span>
                  <span className="grow" />
                  <span className="xs mut">{p.manager?.name ?? ''}</span>
                </div>
                {pct != null && <Bar pct={pct} color="var(--acc)" label={`공기 ${pct}% 경과`} />}
                {p.contractAmount > 0 && (
                  <Bar
                    pct={Math.min(100, Math.round((p.paid / p.contractAmount) * 100))}
                    color="var(--grn)"
                    label={`수금 ${Math.round((p.paid / p.contractAmount) * 100)}% · 미수 ${won(Math.max(0, p.contractAmount - p.paid)) || '0'}`}
                  />
                )}
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Bar({ pct, color, label }: { pct: number; color: string; label: string }) {
  return (
    <div style={{ marginTop: 10 }}>
      <div style={{ height: 6, borderRadius: 6, background: 'var(--line)' }}>
        <div style={{ width: `${pct}%`, height: 6, borderRadius: 6, background: color }} />
      </div>
      <div className="xs mut" style={{ marginTop: 4 }}>
        {label}
      </div>
    </div>
  );
}
