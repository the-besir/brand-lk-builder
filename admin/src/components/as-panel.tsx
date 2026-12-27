'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { AS_STATUS, AS_STATUS_KEYS, WARRANTY_NOTE, type AsStatusKey } from '@the-besir/shared';
import { Card, Empty, Kpi, toast } from '@the-besir/ui';
import { api, useMe } from '@the-besir/web/client';
import { AsNewPanel, AsSide } from './as-side';
import { AS_TONE, md, mdt, today, type AsTicket } from './interior';

/**
 * A/S 목록 · 접수 · 처리. projectId 가 있으면 그 현장만(현장 상세 탭), 없으면 전체(A/S 메뉴).
 * 접수 → 방문 예정(방문 일시를 넣으면 저절로) → 처리 완료 / 취소. 보증은 준공일(현장 종료일) 기준 1년, 설비 · 욕실 2년.
 * 처리 비용은 원가 열람 권한이 있을 때만. 처리 내용과 사진은 고객 페이지에도 보인다.
 */
export function AsPanel({ projectId }: { projectId?: string }) {
  const { me } = useMe();
  const canWrite = me?.access.as === 'WRITE';
  const [rows, setRows] = useState<AsTicket[] | null>(null);
  const [status, setStatus] = useState<AsStatusKey | 'OPEN' | ''>('OPEN');
  const [q, setQ] = useState('');
  /** 옆 패널로 연 접수 */
  const [open, setOpen] = useState<string | null>(null);

  const reload = useCallback(() => {
    api<AsTicket[]>(`as${projectId ? `?projectId=${projectId}` : ''}`)
      .then(setRows)
      .catch((e: Error) => toast(e.message));
  }, [projectId]);
  useEffect(reload, [reload]);

  const isOpen = (r: AsTicket) => r.status === 'RECEIVED' || r.status === 'SCHEDULED';
  const shown = useMemo(() => {
    const s = q.trim();
    return (rows ?? []).filter(
      (r) =>
        // 패널에서 단계를 넘겨도 보던 줄은 목록에 남겨 둔다
        r.id === open ||
        ((status === '' || (status === 'OPEN' ? isOpen(r) : r.status === status)) &&
        (!s || [r.no, r.title, r.content, r.project.name, r.trade ?? '', r.vendor?.name ?? '', r.reporterName ?? ''].some((x) => x.includes(s)))),
    );
  }, [rows, status, q, open]);
  const count = (k: AsStatusKey | 'OPEN') => (rows ?? []).filter((r) => (k === 'OPEN' ? isOpen(r) : r.status === k)).length;
  const t = today();
  const weekEnd = new Date(Date.parse(`${t}T00:00:00`) + 7 * 86_400_000).toISOString();
  const monthDone = (rows ?? []).filter((r) => r.status === 'DONE' && r.doneAt && r.doneAt.slice(0, 7) === t.slice(0, 7)).length;

  const cur = rows?.find((r) => r.id === open);
  const at = shown.findIndex((r) => r.id === open);
  const next = [...shown.slice(at + 1), ...shown.slice(0, Math.max(0, at))].find(isOpen);
  const close = useCallback(() => setOpen(null), []);
  const filter = (k: typeof status) => {
    setStatus(k);
    if (open !== 'new') setOpen(null);
  };
  const saved = (x: AsTicket) => setRows((rs) => rs?.map((r) => (r.id === x.id ? x : r)) ?? null);

  return (
    <div className="col" style={{ gap: 14 }}>
      {!projectId && rows && (
        <div className="grid g4">
          <Kpi label="접수 대기" value={`${count('RECEIVED')}건`} sub="방문 일정 잡기 전" />
          <Kpi
            label="방문 예정"
            value={`${count('SCHEDULED')}건`}
            sub={`7일 안 ${(rows ?? []).filter((r) => r.status === 'SCHEDULED' && r.visitAt && r.visitAt < weekEnd).length}건`}
          />
          <Kpi label="이번 달 처리 완료" value={`${monthDone}건`} />
          <Kpi label="보증 지난 접수" value={`${(rows ?? []).filter((r) => isOpen(r) && r.warranty.inWarranty === false).length}건`} sub="유상인지 확인" />
        </div>
      )}
      <div className="row wrap" style={{ gap: 8 }}>
        <div className="seg">
          <button className={status === 'OPEN' ? 'on' : ''} data-leave onClick={() => filter('OPEN')}>
            처리 중 {count('OPEN')}
          </button>
          {AS_STATUS_KEYS.map((k) => (
            <button key={k} className={status === k ? 'on' : ''} data-leave onClick={() => filter(k)}>
              {AS_STATUS[k]} {count(k)}
            </button>
          ))}
          <button className={status === '' ? 'on' : ''} data-leave onClick={() => filter('')}>
            전체
          </button>
        </div>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="내용 · 현장 · 업체" aria-label="A/S 찾기" data-guard-skip style={{ flex: '1 1 140px', maxWidth: 220 }} />
        {canWrite && (
          <button className="btn sm acc" style={{ marginLeft: 'auto' }} data-leave onClick={() => setOpen('new')}>
            + A/S 접수
          </button>
        )}
      </div>

      <Card>
        {!rows ? (
          <Empty>불러오는 중…</Empty>
        ) : shown.length === 0 ? (
          <Empty>{rows.length ? '조건에 맞는 A/S 가 없어요.' : '접수된 A/S 가 없어요. 손님은 고객 페이지에서 사진과 함께 직접 접수할 수도 있어요.'}</Empty>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table className="lk-asl">
              <thead>
                <tr>
                  <th>접수</th>
                  {!projectId && <th className="site">현장</th>}
                  <th>내용</th>
                  <th className="opt">보증</th>
                  <th className="opt">방문 · 업체</th>
                  <th>상태</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.id} className={r.id === open ? 'cur' : ''} style={{ cursor: 'pointer' }} onClick={() => setOpen(r.id)}>
                    <td className="sm" style={{ whiteSpace: 'nowrap' }}>
                      {md(r.createdAt)}
                      <div className="xs mut">{r.no}</div>
                    </td>
                    {!projectId && (
                      <td className="site">{r.project.name}</td>
                    )}
                    <td className="what">
                      <button className="lk-rowbtn b" aria-current={r.id === open || undefined}>
                        {r.title}
                      </button>
                      {r.source === '고객 페이지' && (
                        <span className="tag yel" style={{ marginLeft: 6 }}>
                          고객 접수
                        </span>
                      )}
                      <div className="xs mut">
                        {!projectId && <span className="ph">{r.project.name} · </span>}
                        {[r.trade, r.reporterName, r.photos.length ? `사진 ${r.photos.length}` : null].filter(Boolean).join(' · ')}
                      </div>
                    </td>
                    <td className="sm opt">
                      <Warranty w={r.warranty} />
                    </td>
                    <td className="sm opt">
                      {r.visitAt ? <span className={r.status === 'SCHEDULED' && r.visitAt.slice(0, 10) <= t ? 'b' : ''}>{mdt(r.visitAt)}</span> : <span className="mut">–</span>}
                      {r.vendor && <div className="xs mut">{r.vendor.name}</div>}
                    </td>
                    <td>
                      <span className={`tag ${AS_TONE[r.status]}`}>{AS_STATUS[r.status]}</span>
                      {r.charged && <div className="xs mut">유상</div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <div className="xs mut">하자 보증: {WARRANTY_NOTE}. 준공일은 준공 확인한 날(없으면 공사 종료일)이에요. 처리 내용과 사진은 고객 페이지에도 보여요.</div>

      {open === 'new' && (
        <AsNewPanel
          projectId={projectId}
          onClose={close}
          onSaved={(x) => {
            setRows((rs) => [x, ...(rs ?? [])]);
            setOpen(x.id);
          }}
        />
      )}
      {cur && (
        <AsSide
          t={cur}
          showProject={!projectId}
          canWrite={canWrite}
          canSeeCost={me?.user.canSeeCost ?? false}
          nav={{ group: status === 'OPEN' ? '처리 중' : status ? AS_STATUS[status] : '전체', at, total: shown.length, onGo: (n) => setOpen(shown[at + n]?.id ?? open) }}
          next={next && { label: next.title, onGo: () => setOpen(next.id) }}
          onClose={close}
          onSaved={saved}
          onDeleted={(id) => {
            setRows((rs) => rs?.filter((r) => r.id !== id) ?? null);
            setOpen(null);
          }}
        />
      )}
    </div>
  );
}

function Warranty({ w }: { w: AsTicket['warranty'] }) {
  if (!w.end) return <span className="mut">준공일 없음</span>;
  return w.inWarranty ? <span>보증 ~{md(w.end)}</span> : <span className="red">보증 지남 ({md(w.end)})</span>;
}
