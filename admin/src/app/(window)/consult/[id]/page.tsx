'use client';

import { Suspense, use, useCallback } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { LeadWindow, type LeadTabKey } from '@/components/lead-window';
import { tellLeadChanged } from '@/components/consult-open';

const TAB_KEYS: LeadTabKey[] = ['info', 'log', 'ask', 'sched', 'est', 'contract', 'page', '3d', 'chat'];

/** 손님 상담 창 (새 창). 콘솔에서 '상담 창'을 누르면 이 주소가 새 브라우저 창으로 열린다 */
export default function ConsultPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <Suspense>
      <Consult id={id} />
    </Suspense>
  );
}

function Consult({ id }: { id: string }) {
  const router = useRouter();
  const q = useSearchParams();
  const tab = TAB_KEYS.find((t) => t === q.get('tab')) ?? 'info';
  const ret = q.get('ret');
  const changed = useCallback(() => tellLeadChanged(id), [id]);
  /** 닫기: 견적서에서 넘어왔으면 그 견적서로, 콘솔이 연 창이면 창을 닫고, 아니면 문의 · 상담 목록으로 */
  const close = useCallback(() => {
    if (ret?.startsWith('/studio/est/')) return router.push(ret);
    if (window.opener) return window.close();
    router.replace(`/lead?open=${id}`);
  }, [ret, router, id]);
  const gone = useCallback(() => {
    tellLeadChanged(id);
    if (window.opener) return window.close();
    router.replace('/lead');
  }, [router, id]);
  return <LeadWindow key={id} id={id} page initialTab={tab} estimateId={q.get('est') ?? undefined} onClose={close} onGone={gone} onChanged={changed} />;
}
