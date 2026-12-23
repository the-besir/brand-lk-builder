'use client';

import Link from 'next/link';
import { use, useCallback, useEffect, useState } from 'react';
import { PROJECT_STATUS, PROJECT_STATUS_KEYS } from '@the-besir/shared';
import { Card, Empty, toast } from '@the-besir/ui';
import { api, useMe } from '@the-besir/web/client';
import { BillingTab } from '@/components/billing-tab';
import { ExpensePanel } from '@/components/expense-panel';
import { AsPanel } from '@/components/as-panel';
import { FinishTab } from '@/components/finish-tab';
import { ShareTab } from '@/components/share-tab';
import { ScheduleTab } from '@/components/schedule-tab';
import { SiteTab } from '@/components/site-tab';
import { DocsTab } from '@/components/docs-tab';
import { WeekTab } from '@/components/week-tab';
import { PunchTab } from '@/components/punch-tab';
import { InspectTab } from '@/components/inspect-tab';
import { PROJECT_TONE, dateInput, full, elapsed, md, num, tel, useManagers, won, type Project } from '@/components/interior';
import { ContractButton } from '@/components/contract';
import { CompletionButton } from '@/components/completion';

/** 현장 상세 탭. 개요 · 공정표 · 수금 · 발주 · 지출 · 마감재 · 현장일지 · 사진 · A/S · 고객 페이지가 지금 있고, 나머지는 시공 · 재무 단계에서 붙인다(수플렉스 프로젝트 탭 구성 참고) */
const TABS = [
  { key: 'info', label: '개요' },
  { key: 'sched', label: '공정표' },
  { key: 'pay', label: '수금' },
  { key: 'exp', label: '발주 · 지출' },
  { key: 'finish', label: '마감재' },
  { key: 'log', label: '현장일지 · 사진' },
  { key: 'week', label: '주간 보고' },
  { key: 'check', label: '품질 점검' },
  { key: 'punch', label: '손볼 곳' },
  { key: 'as', label: 'A/S' },
  { key: 'docs', label: '문서함' },
  { key: 'page', label: '고객 페이지' },
] as const;
type TabKey = (typeof TABS)[number]['key'];

export default function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { me } = useMe();
  const canWrite = me?.access.proj === 'WRITE';
  const [p, setP] = useState<Project | null>(null);
  const [tab, setTab] = useState<TabKey>('info');
  // 다른 화면에서 ?tab=pay 처럼 탭을 골라 들어올 수 있다
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get('tab');
    if (t && TABS.some((x) => x.key === t)) setTab(t as TabKey);
  }, []);

  const reload = useCallback(() => {
    api<Project>(`projects/${id}`)
      .then(setP)
      .catch((e: Error) => toast(e.message));
  }, [id]);
  useEffect(reload, [reload]);

  const patch = async (body: Record<string, unknown>, msg = '저장했어요.') => {
    try {
      setP(await api<Project>(`projects/${id}`, { method: 'PATCH', body }));
      toast(msg);
    } catch (e) {
      toast((e as Error).message);
    }
  };

  if (!p) {
    return (
      <Card>
        <Empty>불러오는 중…</Empty>
      </Card>
    );
  }
  const pct = elapsed(p);

  return (
    <div className="col" style={{ gap: 14 }}>
      <div className="row wrap" style={{ gap: 10 }}>
        <Link href="/proj" className="btn sm ghost">
          ← 현장 목록
        </Link>
        <span className={`tag ${PROJECT_TONE[p.status]}`}>{PROJECT_STATUS[p.status]}</span>
        <h2 style={{ margin: 0, fontSize: 19 }}>{p.name}</h2>
        <span className="grow" />
        <ContractButton projectId={p.id} canWrite={canWrite} />
        <CompletionButton projectId={p.id} canWrite={canWrite} onChanged={reload} />
        <select
          value={p.status}
          disabled={!canWrite}
          onChange={(e) => patch({ status: e.target.value }, '상태를 바꿨어요.')}
          style={{ width: 'auto' }}
        >
          {PROJECT_STATUS_KEYS.map((k) => (
            <option key={k} value={k}>
              {PROJECT_STATUS[k]}
            </option>
          ))}
        </select>
      </div>
      <div className="grid g4">
        <Info
          label="계약 금액"
          value={
            <>
              {won(p.contractAmount) || '–'}
              {p.estimate && (
                <a href={`/print/estimate/${p.estimate.id}`} target="_blank" rel="noreferrer" className="xs acc" style={{ marginLeft: 8 }}>
                  견적 {p.estimate.no} v{p.estimate.version}
                </a>
              )}
            </>
          }
        />
        <Info label="공사 기간" value={p.startDate ? `${md(p.startDate)} ~ ${md(p.endDate)}` : '미정'} />
        <Info label="공기 경과" value={pct == null ? '–' : `${pct}%`} />
        <Info
          label="고객"
          value={
            p.lead ? (
              <Link href={`/lead?open=${p.lead.id}`} className="acc">
                {p.lead.name} {p.lead.phone ? `· ${tel(p.lead.phone)}` : ''}
              </Link>
            ) : (
              '–'
            )
          }
        />
      </div>
      <div className="tabs">
        {TABS.map((t) => (
          <button
            key={t.key}
            className={`tab ${tab === t.key ? 'on' : ''}`}
            onClick={() => setTab(t.key)}
            style={'soon' in t ? { opacity: 0.45 } : undefined}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tab === 'info' ? (
        <InfoTab p={p} canWrite={canWrite} onSave={patch} />
      ) : tab === 'pay' ? (
        <BillingTab projectId={p.id} canWrite={canWrite} onChanged={reload} />
      ) : tab === 'sched' ? (
        <ScheduleTab projectId={p.id} startDate={p.startDate} endDate={p.endDate} canWrite={canWrite} onChanged={reload} />
      ) : tab === 'as' ? (
        (me?.access.as ?? 'NONE') === 'NONE' ? (
          <Card>
            <Empty>A/S 는 &lsquo;A/S&rsquo; 메뉴 권한이 있어야 볼 수 있어요.</Empty>
          </Card>
        ) : (
          <AsPanel projectId={p.id} />
        )
      ) : tab === 'week' ? (
        <WeekTab projectId={p.id} canWrite={canWrite} />
      ) : tab === 'check' ? (
        <InspectTab projectId={p.id} canWrite={canWrite} />
      ) : tab === 'punch' ? (
        <PunchTab projectId={p.id} canWrite={canWrite} />
      ) : tab === 'docs' ? (
        <DocsTab projectId={p.id} canWrite={canWrite} />
      ) : tab === 'page' ? (
        <ShareTab projectId={p.id} canWrite={canWrite} />
      ) : tab === 'finish' ? (
        <FinishTab projectId={p.id} canWrite={canWrite} />
      ) : tab === 'log' ? (
        <SiteTab projectId={p.id} canWrite={canWrite} />
      ) : tab === 'exp' ? (
        (me?.access.exp ?? 'NONE') === 'NONE' ? (
          <Card>
            <Empty>발주 · 지출은 &lsquo;발주 · 지출&rsquo; 메뉴 권한이 있어야 볼 수 있어요.</Empty>
          </Card>
        ) : (
          <ExpensePanel projectId={p.id} />
        )
      ) : (
        <Card>
          <Empty>준비 중이에요.</Empty>
        </Card>
      )}
    </div>
  );
}

function Info({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="card kpi">
      <div className="l">{label}</div>
      <div className="v" style={{ fontSize: 17 }}>
        {value}
      </div>
    </div>
  );
}

function InfoTab({ p, canWrite, onSave }: { p: Project; canWrite: boolean; onSave: (b: Record<string, unknown>) => Promise<void> }) {
  const managers = useManagers();
  const init = () => ({
    name: p.name,
    address: p.address,
    areaPyeong: p.areaPyeong?.toString() ?? '',
    contractAmount: p.contractAmount ? full(p.contractAmount) : '',
    contractDate: dateInput(p.contractDate),
    startDate: dateInput(p.startDate),
    endDate: dateInput(p.endDate),
    managerId: p.managerId ?? '',
    memo: p.memo ?? '',
  });
  const [f, setF] = useState(init);
  useEffect(() => setF(init()), [p]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const save = () => {
    if (!f.name.trim()) return toast('현장 이름을 넣어 주세요.');
    return onSave({
      name: f.name,
      address: f.address,
      areaPyeong: num(f.areaPyeong),
      contractAmount: num(f.contractAmount) ?? 0,
      contractDate: f.contractDate || null,
      startDate: f.startDate || null,
      endDate: f.endDate || null,
      managerId: f.managerId || null,
      memo: f.memo || null,
    });
  };
  const managerOptions = managers.length ? managers : p.manager ? [p.manager] : [];
  return (
    <Card>
      <div className="fg fg3">
        <div style={{ gridColumn: 'span 2' }}>
          <label>현장 이름</label>
          <input value={f.name} onChange={set('name')} disabled={!canWrite} />
        </div>
        <div>
          <label>평형</label>
          <input value={f.areaPyeong} onChange={set('areaPyeong')} disabled={!canWrite} inputMode="numeric" />
        </div>
        <div style={{ gridColumn: '1 / -1' }}>
          <label>현장 주소</label>
          <input value={f.address} onChange={set('address')} disabled={!canWrite} />
        </div>
        <div>
          <label>계약 금액 (원, VAT 포함)</label>
          <input value={f.contractAmount} onChange={(e) => setF({ ...f, contractAmount: full(num(e.target.value)) })} disabled={!canWrite} inputMode="numeric" />
        </div>
        <div>
          <label>계약일</label>
          <input type="date" value={f.contractDate} onChange={set('contractDate')} disabled={!canWrite} />
        </div>
        <div>
          <label>현장 담당</label>
          <select value={f.managerId} onChange={set('managerId')} disabled={!canWrite}>
            <option value="">–</option>
            {managerOptions.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label>착공일</label>
          <input type="date" value={f.startDate} onChange={set('startDate')} disabled={!canWrite} />
        </div>
        <div>
          <label>준공 예정일</label>
          <input type="date" value={f.endDate} onChange={set('endDate')} disabled={!canWrite} />
        </div>
        <div style={{ gridColumn: '1 / -1' }}>
          <label>현장 메모</label>
          <textarea rows={4} value={f.memo} onChange={set('memo')} disabled={!canWrite} placeholder="비밀번호 · 주차 · 관리사무소 연락처 · 공사 시간 제한 …" />
        </div>
      </div>
      {canWrite && (
        <div className="row" style={{ marginTop: 12 }}>
          <span className="grow" />
          <button className="btn acc" onClick={save}>
            저장
          </button>
        </div>
      )}
    </Card>
  );
}
