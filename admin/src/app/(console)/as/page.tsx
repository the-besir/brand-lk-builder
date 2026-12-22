'use client';

import { useEffect, useState } from 'react';
import { AsPanel } from '@/components/as-panel';
import { CarePanel } from '@/components/care-panel';
import { SurveyPanel } from '@/components/survey-panel';

/** A/S 관리: 전체 현장의 A/S 접수 · 방문 일정 · 처리, 그리고 준공 뒤 사후 관리 연락 (?tab=care) */
export default function AsPage() {
  const [tab, setTab] = useState<'as' | 'care' | 'survey'>('as');
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get('tab');
    if (t === 'care' || t === 'survey') setTab(t);
  }, []);
  const go = (t: 'as' | 'care' | 'survey') => {
    setTab(t);
    window.history.replaceState(null, '', t === 'as' ? window.location.pathname : `?tab=${t}`);
  };
  return (
    <div className="col" style={{ gap: 14 }}>
      <div className="tabs">
        <button className={`tab ${tab === 'as' ? 'on' : ''}`} onClick={() => go('as')}>
          A/S 접수 · 처리
        </button>
        <button className={`tab ${tab === 'care' ? 'on' : ''}`} onClick={() => go('care')}>
          사후 관리
        </button>
        <button className={`tab ${tab === 'survey' ? 'on' : ''}`} onClick={() => go('survey')}>
          만족도 조사
        </button>
      </div>
      {tab === 'as' ? <AsPanel /> : tab === 'care' ? <CarePanel /> : <SurveyPanel />}
    </div>
  );
}
