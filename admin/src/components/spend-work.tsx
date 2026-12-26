'use client';

import { useCallback, useEffect, useState } from 'react';
import { Card } from '@the-besir/ui';
import { api, useCan, useMe } from '@the-besir/web/client';
import { IncomeReport } from './spend-income';
import { Check, SpanPick, spanLabel, spanRange, useBoot, type Span } from './spend-lib';
import { SpendPanel } from './spend-list';
import { LedgerReport, SettlementReport, type Ledger, type Settlement } from './spend-reports';
import { SiteSettleView, type SiteSettle } from './spend-settle';

type Report = Settlement | SiteSettle | Ledger;

export function SpendWork(props: { mode: string; projectId?: string }) {
  const can = useCan();
  const { me } = useMe();
  if (!me) return null;
  if (!can('exp.view') || (me.access.exp ?? 'NONE') === 'NONE') return <Card>지출을 볼 권한이 없어요. 대표나 총괄매니저에게 요청해 주세요.</Card>;
  return <SpendInner {...props} />;
}

function SpendInner({ mode, projectId }: { mode: string; projectId?: string }) {
  const { boot, setBoot } = useBoot();
  const { me } = useMe();
  if (!boot) return <Card>지출 정보를 불러오는 중이에요…</Card>;
  if (mode === 'spend') return <SpendPanel boot={boot} onBoot={setBoot} fixedProjectId={projectId} />;
  // 정산은 '정산 탭 보기' 권한으로, 수입 · 손익은 원가 열람으로 연다
  if (mode === 'settle' ? me?.perms?.['settle.tab'] === false : !boot.canSeeCost) return <Card>{mode === 'settle' ? '정산 탭을 볼 권한이 없어요.' : '원가 열람 권한이 필요해요.'}</Card>;
  if (mode === 'incomes') return <IncomeReport today={boot.today} write={boot.canWrite} />;
  return <ReportView key={mode + (projectId || '')} mode={mode} projectId={projectId} today={boot.today} write={boot.canWrite} />;
}

function ReportView({ mode, projectId, today, write }: { mode: string; projectId?: string; today: string; write: boolean }) {
  const [span, setSpan] = useState<Span>({ unit: 'all', ym: today.slice(0, 7) });
  const [supply, setSupply] = useState(false);
  const [data, setData] = useState<{ path: string; r: Report } | null>(null);
  const [err, setErr] = useState('');
  const [rev, bump] = useState(0);
  const [basis, setBasis] = useState('');
  const [q, setQ] = useState('');
  const path = `spend/${mode}${projectId ? `/${projectId}` : ''}?${new URLSearchParams({ ...spanRange(span), ...(basis ? { basis } : {}), ...(supply ? { vat: 'supply' } : {}) })}`;
  useEffect(() => {
    let live = true;
    setErr('');
    api<Report>(path)
      .then((r) => live && setData({ path, r }))
      .catch((e: Error) => live && setErr(e.message));
    return () => {
      live = false;
    };
  }, [path, rev]);
  const reload = useCallback(() => bump((v) => v + 1), []);
  if (err)
    return (
      <Card>
        {err}{' '}
        <button className="btn" onClick={reload}>
          다시 시도
        </button>
      </Card>
    );
  const d = data?.path === path ? data.r : null;
  const bases =
    mode === 'ledger'
      ? ([
          ['', '거래한 날'],
          ['done', '준공일'],
        ] as const)
      : ([
          ['', '착공일'],
          ['contract', '계약일'],
          ['done', '준공일'],
        ] as const);
  return (
    <div className="lk-sp">
      <div className="lk-sp-bar">
        {!projectId && (
          <>
            <SpanPick value={span} onChange={setSpan} />
            <div className="seg" role="group" aria-label="기간을 셈하는 날짜">
              {bases.map(([k, l]) => (
                <button key={k} className={basis === k ? 'on' : ''} onClick={() => setBasis(k)}>
                  {l}
                </button>
              ))}
            </div>
          </>
        )}
        <Check checked={supply} onChange={setSupply}>
          공급가액 기준
        </Check>
        <span className="grow" />
        {!projectId && <input type="search" className="lk-sp-q" aria-label="찾기" placeholder={mode === 'ledger' ? '내역 · 거래처 찾기' : '현장 · 담당자 찾기'} value={q} onChange={(e) => setQ(e.target.value)} />}
      </div>
      {!d ? (
        <p className="empty">불러오는 중이에요…</p>
      ) : 'cards' in d ? (
        <LedgerReport
          data={d}
          q={q}
          supply={supply}
          period={spanLabel(span)}
          write={write}
          reload={reload}
          month={(ym) => {
            setBasis('');
            setSpan({ unit: 'month', ym });
          }}
        />
      ) : 'trades' in d ? (
        <SiteSettleView d={d} supply={supply} write={write} reload={reload} />
      ) : (
        <SettlementReport data={d} q={q} supply={supply} period={spanLabel(span)} write={write} reload={reload} />
      )}
    </div>
  );
}
