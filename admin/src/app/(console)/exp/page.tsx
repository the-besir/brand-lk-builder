'use client';

import { useEffect, useState } from 'react';
import { useMe } from '@the-besir/web/client';
import { ExpensePanel } from '@/components/expense-panel';
import { PayablesPanel } from '@/components/payables-panel';

/**
 * 발주 · 지출: 모든 현장의 발주 요청부터 결제 완료까지. 현장별로는 현장 상세 '발주 · 지출' 탭에서도 본다.
 * '지급 일정'(?tab=pay)은 원가 권한이 있는 사람만: 협력업체별 줄 돈 · 지급 예정일 · 한꺼번에 지급 · 월별 정산.
 */
export default function ExpensesPage() {
  const { me } = useMe();
  const canPay = !!me?.user.canSeeCost;
  const [tab, setTab] = useState<'exp' | 'pay'>('exp');
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('tab') === 'pay') setTab('pay');
  }, []);
  const go = (t: 'exp' | 'pay') => {
    setTab(t);
    window.history.replaceState(null, '', t === 'pay' ? '?tab=pay' : window.location.pathname);
  };
  if (!canPay) return <ExpensePanel />;
  return (
    <div className="col" style={{ gap: 14 }}>
      <div className="tabs">
        <button className={`tab ${tab === 'exp' ? 'on' : ''}`} onClick={() => go('exp')}>
          발주 · 지출
        </button>
        <button className={`tab ${tab === 'pay' ? 'on' : ''}`} onClick={() => go('pay')}>
          지급 일정 · 업체 정산
        </button>
      </div>
      {tab === 'exp' ? <ExpensePanel /> : <PayablesPanel canWrite={me?.access.exp === 'WRITE'} />}
    </div>
  );
}
