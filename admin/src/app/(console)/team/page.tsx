'use client';

import { Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { TeamMembers } from '@/components/team-members';
import { TeamVendors } from '@/components/team-vendors';

const TABS = [
  { key: 'member', label: '팀원' },
  { key: 'partner', label: '협력팀' },
  { key: 'supplier', label: '거래처' },
] as const;
type TabKey = (typeof TABS)[number]['key'];

/**
 * 팀 관리: 팀원(로그인하는 직원) · 협력팀(시공 · 인력 파트너) · 거래처(자재 · 결제처).
 * 탭은 주소의 ?tab= 으로 기억한다(옛 /vend 는 ?tab=partner 로 넘어온다).
 */
export default function TeamPage() {
  return (
    <Suspense>
      <Team />
    </Suspense>
  );
}

function Team() {
  const router = useRouter();
  const raw = useSearchParams().get('tab');
  const tab: TabKey = TABS.some((t) => t.key === raw) ? (raw as TabKey) : 'member';
  return (
    <>
      <div className="tabs lk-tm-tabs" role="tablist" aria-label="팀 관리">
        {TABS.map((t) => (
          <button key={t.key} role="tab" aria-selected={tab === t.key} className={`tab ${tab === t.key ? 'on' : ''}`} onClick={() => router.replace(t.key === 'member' ? '/team' : `/team?tab=${t.key}`, { scroll: false })}>
            {t.label}
          </button>
        ))}
      </div>
      {tab === 'member' && <TeamMembers />}
      {tab === 'partner' && <TeamVendors key="p" kind="PARTNER" />}
      {tab === 'supplier' && <TeamVendors key="s" kind="SUPPLIER" />}
    </>
  );
}
