'use client';

import Link from 'next/link';
import { Suspense, useCallback, useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import { Empty, Icon, toast } from '@the-besir/ui';
import { api, useCan, useMe } from '@the-besir/web/client';
import { useCameFrom } from '@/components/came-from';
import { EstimateTab } from '@/components/estimate-editor';
import { tel, won, type Estimate, type LeadDetail } from '@/components/interior';
import { useHoldPage } from '@/components/unsaved-guard';
import { consultUrl } from '@/components/consult-open';

/**
 * 견적서 화면: 견적마다 주소가 있다 (/studio/est/견적id).
 * 아직 견적이 없는 손님은 /studio/est/new?lead=손님id 로 연다. from=lead 면 뒤로 버튼이 상담으로 돌아간다.
 */
export default function EstimatePage() {
  return (
    <Suspense>
      <Page />
    </Suspense>
  );
}

type Who = { id: string; name: string; siteName: string | null; address: string | null; areaPyeong: number | null };

function Page() {
  const { me } = useMe();
  const can = useCan();
  const params = useSearchParams();
  const { id } = useParams<{ id: string }>();
  // 차수를 바꾸면 주소만 바뀐다. 처음 연 것만 기억한다
  const [first] = useState(id === 'new' ? null : id);
  const [askLead] = useState(params.get('lead'));
  const [fromLead] = useState(params.get('from') === 'lead');
  const [who, setWho] = useState<Who | null>(null);
  const [lead, setLead] = useState<LeadDetail | null>(null);
  const [gone, setGone] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  /** 지금 보는 차수의 주소. 3D 시안 창을 닫으면 여기로 돌아온다 */
  const [here, setHere] = useState(`/studio/est/${id}`);
  useHoldPage(dirty);

  const access = me?.access.studio ?? 'NONE';
  const seesLead = !!me?.access.lead && me.access.lead !== 'NONE';

  useEffect(() => {
    if (!me || access === 'NONE') return;
    let off = false;
    const miss = (e: Error) => !off && setGone(e.message);
    if (first) api<Estimate>(`estimates/${first}`).then((e) => !off && setWho(e.lead)).catch(miss);
    else if (askLead) api<LeadDetail>(`leads/${askLead}`).then((l) => !off && setWho(l)).catch(miss);
    else setGone('견적을 찾을 수 없어요.');
    return () => {
      off = true;
    };
  }, [me, access, first, askLead]);

  const loadLead = useCallback(() => {
    if (!who || !seesLead) return;
    api<LeadDetail>(`leads/${who.id}`)
      .then(setLead)
      .catch((e: Error) => toast(e.message));
  }, [who, seesLead]);
  useEffect(loadLead, [loadLead]);

  const onSel = useCallback(
    (sel: string | null) => {
      if (!who) return;
      const q = new URLSearchParams();
      if (!sel) q.set('lead', who.id);
      if (fromLead) q.set('from', 'lead');
      const url = `/studio/est/${sel ?? 'new'}${q.size ? `?${q}` : ''}`;
      setHere(url);
      if (url !== location.pathname + location.search) window.history.replaceState(null, '', url);
    },
    [who, fromLead],
  );

  const from = useCameFrom(['/studio', '/lead', '/consult/*', '/studio/design']);
  const toLead = who && `/lead?open=${who.id}`;
  const toConsult = who && consultUrl(who.id);
  const back = from
    ? { href: from, label: from.startsWith('/lead') || from.startsWith('/consult/') ? '상담으로' : from.startsWith('/studio/design/') ? '3D 시안으로' : '견적 목록' }
    : fromLead && toConsult && seesLead ? { href: toConsult, label: '상담으로' } : { href: '/studio', label: '견적 목록' };

  return (
    <div className="lk-ep">
      <div className="bar">
        <Link href={back.href} className="btn sm ghost">
          <Icon name="chevL" size={18} />
          {back.label}
        </Link>
        <span className="grow" />
        {toLead && seesLead && can('est.studio') && (
          <Link href={consultUrl(who.id, { tab: '3d', ret: here })} className="btn sm">
            3D 시안
          </Link>
        )}
        {toLead && seesLead && !back.href.startsWith('/lead') && !back.href.startsWith('/consult/') && (
          <Link href={toLead} className="btn sm">
            상담 보기
          </Link>
        )}
      </div>
      {me && access === 'NONE' ? (
        <Empty>견적서는 &lsquo;견적 · 상담 스튜디오&rsquo; 메뉴 권한이 있어야 볼 수 있어요.</Empty>
      ) : gone ? (
        <Empty>{gone}</Empty>
      ) : !me || !who ? (
        <Empty>불러오는 중…</Empty>
      ) : (
        <>
          <header>
            <h1>{who.name} 견적서</h1>
            <p>
              {[
                who.siteName || who.address,
                who.areaPyeong ? `${who.areaPyeong}평` : '',
                lead?.budget ? `예산 ${won(lead.budget)}` : '',
                lead?.manager ? `담당 ${lead.manager.name}` : '',
              ]
                .filter(Boolean)
                .join(' · ')}
              {lead?.phone && <a href={`tel:${lead.phone}`}>{tel(lead.phone)}</a>}
            </p>
          </header>
          <EstimateTab
            leadId={who.id}
            canWrite={access === 'WRITE'}
            canSeeCost={me.user.canSeeCost ?? false}
            initialId={first ?? undefined}
            onSel={onSel}
            onDirty={setDirty}
            onChanged={loadLead}
          />
        </>
      )}
    </div>
  );
}
