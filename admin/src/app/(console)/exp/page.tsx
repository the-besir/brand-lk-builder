'use client';
import { useState, useEffect, useRef } from 'react';
import { useCan, useMe } from '@the-besir/web/client';
import { SpendWork } from '@/components/spend-work';
import { ExpensePanel } from '@/components/expense-panel';
import { PayablesPanel } from '@/components/payables-panel';
export default function ExpensesPage() {
  const { me } = useMe();
  const can = useCan();
  const [tab, pick] = useState('spend');
  useEffect(() => {
    pick(new URLSearchParams(location.search).get('tab') || 'spend');
  }, []);
  const tabs: Record<string, string> = {
    spend: '지출 관리',
    exp: '발주 · 입고',
  };
  if (me?.user.canSeeCost)
    Object.assign(tabs, { pay: '지급 일정', incomes: '수입 관리' });
  if (me?.perms ? me.perms['settle.tab'] : me?.user.canSeeCost)
    tabs.settle = '현장 정산';
  if (me?.user.canSeeCost) tabs.ledger = '손익 보고';
  const mode = Object.hasOwn(tabs, tab) ? tab : 'spend';
  // 휴대폰에서 고른 탭이 옆에 가려 있으면 보이는 자리로 민다
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const on = bar.current?.querySelector<HTMLElement>('.on');
    if (on)
      bar.current!.scrollLeft =
        on.offsetLeft - bar.current!.offsetLeft - 16;
  }, [mode, me]);
  if (me && (!can('exp.view') || (me.access.exp ?? 'NONE') === 'NONE')) return <SpendWork mode="spend" />;
  return (
    <div className="col" style={{ gap: 14 }}>
      <div className="lk-sp-head">
      <div ref={bar} className="lk-sp-tabs" role="tablist" aria-label="지출 관리">
        {Object.entries(tabs).map(([k, v]) => (
          <button
            key={k}
            role="tab"
            aria-selected={mode === k}
            className={mode === k ? 'chip on' : 'chip'}
            onClick={() => {
              pick(k);
              window.history.replaceState(null, '', '?tab=' + k);
            }}
          >
            {v}
          </button>
        ))}
      </div>
      {/* 지출 목록이 추가 버튼을 여기에 둔다 */}
      <div id="lk-sp-acts" />
      </div>
      {mode === 'exp' ? (
        <ExpensePanel />
      ) : mode === 'pay' ? (
        <PayablesPanel canWrite={me?.access.exp === 'WRITE'} />
      ) : (
        <SpendWork key={mode} mode={mode} />
      )}
    </div>
  );
}
