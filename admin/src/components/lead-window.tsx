'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import {
  DESIRED_TIMING,
  ESTIMATE_STATUS,
  LEAD_LOG_KIND,
  LEAD_SOURCES,
  LEAD_STATUS,
  LEAD_STATUS_KEYS,
  PROJECT_STATUS,
  type LeadLogKindKey,
  type LeadStatusKey,
} from '@the-besir/shared';
import { clearToast, Empty, toast } from '@the-besir/ui';
import { api, useCan, useMe } from '@the-besir/web/client';
import { DesignTab } from './design-tab';
import { EstimateView } from './estimate-view';
import { ProjectChat } from './chat-room';
import { ShareTab } from './share-tab';
import { ClientItems } from './client-items';
import { AskTab } from './ask-tab';
import { ConsultTab } from './projx-consult';
import { usePxConfig, type PxDetail } from './projx-kit';
import { MessageButton } from './message';
import {
  dateInput,
  full,
  md,
  mdt,
  num,
  pyeongNum,
  tel,
  today,
  useManagers,
  won,
  type EstimateSummary,
  type LeadDetail,
} from './interior';
import { DateInput, DateTimeInput } from '@/components/date-field';

/**
 * 손님 상담 창 (수플렉스 프로젝트 화면처럼 손님 한 명의 모든 것을 한 창에). 손님과 함께 보는 화면이라 새 브라우저 창(/consult/:id)으로 연다.
 * 탭: 개요 · 상담 기록 · 일정 · 견적서(공간별) · 계약 · 현장 · 고객 페이지 · 3D 렌더링 · 채팅.
 * 고객 페이지 · 채팅은 프로젝트 화면과 같은 것을 보여 준다(현장에 달려 있다). 계약 전이면 '상담중' 현장을 만들어 쓰고, 계약하면 그 현장이 계약 현장이 된다.
 */
const TABS = [
  { key: 'info', label: '개요' },
  { key: 'log', label: '상담 기록' },
  { key: 'ask', label: '요청 체크' },
  { key: 'sched', label: '일정' },
  { key: 'est', label: '견적서' },
  { key: 'contract', label: '계약 · 현장' },
  { key: 'page', label: '고객 페이지' },
  { key: '3d', label: '3D 렌더링' },
  { key: 'chat', label: '채팅' },
] as const;
export type LeadTabKey = (typeof TABS)[number]['key'];

export function LeadWindow({
  id,
  onClose,
  onChanged,
  initialTab = 'info',
  estimateId,
  onGone,
  page = false,
}: {
  id: string;
  /** 새 창으로 열었을 때: 모달 대신 창 전체를 쓴다 */
  page?: boolean;
  onClose: () => void;
  onChanged: () => void;
  initialTab?: LeadTabKey;
  /** 견적서 탭에서 처음 열어 둘 버전 */
  estimateId?: string;
  /** 문의를 지운 뒤. 없으면 onClose */
  onGone?: () => void;
}) {
  const { me } = useMe();
  const can = useCan();
  const canWrite = me?.access.lead === 'WRITE';
  const canConvert = me?.access.proj === 'WRITE';
  const estAccess = me?.access.studio ?? 'NONE';
  const canSeeCost = me?.user.canSeeCost ?? false;
  const managers = useManagers();
  const [lead, setLead] = useState<LeadDetail | null>(null);
  const [tab, setTab] = useState<LeadTabKey>(initialTab);
  /** 탭을 주소에도 남긴다. 3D 시안에 들어갔다 나오면 보던 탭으로 돌아온다 */
  const pick = (k: LeadTabKey) => {
    clearToast();
    setTab(k);
    const u = new URL(location.href);
    u.searchParams.set('tab', k);
    window.history.replaceState(null, '', u.pathname + u.search);
  };

  const reload = useCallback(() => {
    api<LeadDetail>(`leads/${id}`)
      .then(setLead)
      .catch((e: Error) => {
        toast(e.message);
        onClose();
      });
  }, [id, onClose]);
  useEffect(reload, [reload]);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);

  const patch = async (body: Record<string, unknown>, msg = '저장했어요.') => {
    try {
      await api(`leads/${id}`, { method: 'PATCH', body });
      toast(msg);
      reload();
      onChanged();
    } catch (e) {
      toast((e as Error).message);
    }
  };

  const upcoming =
    lead?.logs.filter((l) => l.scheduledAt && !l.done).length ?? 0;

  if (!me) return null;
  return (
    <div
      className={`modal show${page ? ' lk-win' : ''}`}
      onMouseDown={(e) => !page && e.target === e.currentTarget && onClose()}
    >
      <div className="box wide" style={{ maxWidth: 980 }}>
        {!lead ? (
          <Empty>불러오는 중</Empty>
        ) : (
          <>
            <div className="row wrap" style={{ gap: 10, marginBottom: 6 }}>
              <h2 style={{ margin: 0 }}>{lead.name}</h2>
              {lead.phone && (
                <a className="tag" href={`tel:${lead.phone}`}>
                  {tel(lead.phone)}
                </a>
              )}
              <span className="tag">{lead.source}</span>
              <span className="grow" />
              <select
                data-guard-skip
                value={lead.status}
                disabled={!canWrite}
                onChange={(e) =>
                  patch({ status: e.target.value }, '상태를 바꿨어요.')
                }
                style={{ width: 'auto' }}
              >
                {LEAD_STATUS_KEYS.map((k) => (
                  <option key={k} value={k}>
                    {LEAD_STATUS[k]}
                  </option>
                ))}
              </select>
              <select
                data-guard-skip
                value={lead.managerId ?? ''}
                disabled={!canWrite}
                onChange={(e) =>
                  patch(
                    { managerId: e.target.value || null },
                    '담당자를 바꿨어요.',
                  )
                }
                style={{ width: 'auto' }}
              >
                <option value="">담당자 없음</option>
                {managers.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
              <button className="btn sm ghost" onClick={onClose}>
                닫기
              </button>
            </div>
            <div className="row wrap xs mut" style={{ gap: 8, marginBottom: 12 }}>
              {[
                lead.address,
                lead.areaPyeong ? `${lead.areaPyeong}평` : '',
                lead.budget ? `예산 ${won(lead.budget)}` : '',
                `접수 ${md(lead.receivedAt)}`,
              ]
                .filter(Boolean)
                .join(' · ')}
              <span className="grow" />
              {canWrite && lead.status === 'NEW' && <MessageButton kind="lead.received" refId={lead.id} label="접수 안내" />}
              {canWrite && lead.status !== 'CONTRACTED' && <MessageButton kind="lead.decline" refId={lead.id} label="거절 안내" />}
            </div>
            <div className="tabs">
              {TABS.filter((t) => t.key !== '3d' || can('est.studio')).map((t) => (
                <button
                  key={t.key}
                  className={`tab ${tab === t.key ? 'on' : ''}`}
                  onClick={() => pick(t.key)}
                >
                  {t.label}
                  {t.key === 'log' && lead.logs.length > 0 && (
                    <span className="c">{lead.logs.length}</span>
                  )}
                  {t.key === 'sched' && upcoming > 0 && (
                    <span className="c">{upcoming}</span>
                  )}
                </button>
              ))}
            </div>
            {tab === 'info' && (
              <InfoTab
                lead={lead}
                canWrite={canWrite}
                onSave={patch}
                onDeleted={() => {
                  onChanged();
                  (onGone ?? onClose)();
                }}
              />
            )}
            {tab === 'log' && (lead.consultProject ?? lead.projects[0]) && me.access.proj !== 'NONE' ? (
              <LeadConsultLog
                projectId={(lead.consultProject ?? lead.projects[0])!.id}
                canWrite={me.access.proj === 'WRITE'}
                onChanged={() => {
                  reload();
                  onChanged();
                }}
              />
            ) : tab === 'log' && (
              <LogTab
                lead={lead}
                canWrite={canWrite}
                onChanged={() => {
                  reload();
                  onChanged();
                }}
              />
            )}
            {tab === 'sched' && (
              <SchedTab
                lead={lead}
                canWrite={canWrite}
                onChanged={() => {
                  reload();
                  onChanged();
                }}
              />
            )}
            {tab === 'est' && estAccess !== 'NONE' && <EstimateView leadId={lead.id} firstId={estimateId} canWrite={estAccess === 'WRITE'} />}
            {tab === 'est' &&
              estAccess === 'NONE' && (
                <Empty>
                  견적서는 &lsquo;견적 · 상담 스튜디오&rsquo; 메뉴 권한이 있어야
                  볼 수 있어요.
                </Empty>
              )}
            {tab === 'contract' && (
              <ContractTab
                lead={lead}
                canConvert={canConvert}
                canSeeEstimates={estAccess !== 'NONE'}
                onConverted={() => {
                  reload();
                  onChanged();
                }}
              />
            )}
            {tab === '3d' &&
              (estAccess === 'NONE' ? (
                <Empty>3D 시안은 &lsquo;견적 · 상담 스튜디오&rsquo; 메뉴 권한이 있어야 볼 수 있어요.</Empty>
              ) : (
                <DesignTab leadId={lead.id} areaPyeong={lead.areaPyeong} canWrite={estAccess === 'WRITE'} />
              ))}
            {(tab === 'page' || tab === 'chat' || tab === 'ask') && (
              <LeadProjectTab
                lead={lead}
                tab={tab}
                canWrite={canWrite}
                onMade={() => {
                  reload();
                  onChanged();
                }}
              />
            )}
          </>
        )}
      </div>
    </div>
  );
}

/* ───────────── 상담 기록 (현장이 있으면 프로젝트 화면과 같은 것) ───────────── */

/** 현장이 생긴 손님은 상담 기록도 프로젝트 화면 '상담' 탭과 같은 화면 · 같은 기록을 본다 (문의 때 적은 기록도 함께) */
function LeadConsultLog({ projectId, canWrite, onChanged }: { projectId: string; canWrite: boolean; onChanged: () => void }) {
  const [px, setPx] = useState<PxDetail | null>(null);
  const [cfg] = usePxConfig();
  useEffect(() => {
    api<PxDetail>(`projx/${projectId}`)
      .then(setPx)
      .catch((e: Error) => toast(e.message));
  }, [projectId]);
  if (!px) return <Empty>불러오는 중</Empty>;
  return <ConsultTab p={px} canWrite={canWrite} staff={cfg.staff} sub="log" onChanged={onChanged} />;
}

/* ───────────── 고객 페이지 · 채팅 (프로젝트 화면과 같은 것) ───────────── */

/**
 * 고객 페이지 · 채팅은 현장에 달려 있다. 계약한 현장이 있으면 그 현장, 없으면 상담 현장(상담중)을 보여 준다.
 * 둘 다 없으면 상담 현장을 만들고 시작한다.
 */
function LeadProjectTab({
  lead,
  tab,
  canWrite,
  onMade,
}: {
  lead: LeadDetail;
  tab: 'page' | 'chat' | 'ask';
  canWrite: boolean;
  onMade: () => void;
}) {
  const { me } = useMe();
  const [busy, setBusy] = useState(false);
  const project = lead.consultProject ?? lead.projects[0] ?? null;
  const what = tab === 'page' ? '고객 페이지' : tab === 'ask' ? '요청 체크' : '채팅';

  const make = async () => {
    setBusy(true);
    try {
      await api(`leads/${lead.id}/project`, { method: 'POST' });
      toast('상담 현장을 만들었어요.');
      onMade();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!project)
    return (
      <Empty>
        {what}는 현장에 달려 있어요. 상담 현장을 만들면 프로젝트 목록에
        &lsquo;상담중&rsquo;으로 들어가고, 계약하면 그 현장이 그대로 계약 현장이
        돼요.
        {canWrite && (
          <div style={{ marginTop: 12 }}>
            <button className="btn acc" disabled={busy} onClick={make}>
              상담 현장 만들고 {what} 쓰기
            </button>
          </div>
        )}
      </Empty>
    );
  if (tab === 'ask')
    return (me?.access.proj ?? 'NONE') === 'NONE' ? (
      <Empty>요청 체크는 현장 관리 권한이 있어야 볼 수 있어요.</Empty>
    ) : (
      <AskTab projectId={project.id} canWrite={me?.access.proj === 'WRITE'} />
    );
  if (tab === 'chat')
    return (me?.access.chat ?? 'NONE') === 'NONE' ? (
      <Empty>채팅 권한이 있어야 볼 수 있어요.</Empty>
    ) : (
      <ProjectChat projectId={project.id} />
    );
  return (me?.access.proj ?? 'NONE') === 'NONE' ? (
    <Empty>고객 페이지는 현장 관리 권한이 있어야 볼 수 있어요.</Empty>
  ) : (
    <>
      <ClientItems projectId={project.id} />
      <ShareTab projectId={project.id} canWrite={me?.access.proj === 'WRITE'} />
    </>
  );
}

/* ───────────── 개요 ───────────── */

export function InfoTab({
  lead,
  canWrite,
  onSave,
  onDeleted,
}: {
  lead: LeadDetail;
  canWrite: boolean;
  onSave: (b: Record<string, unknown>) => Promise<void>;
  onDeleted: () => void;
}) {
  const init = () => ({
    name: lead.name,
    phone: tel(lead.phone),
    address: lead.address,
    siteName: lead.siteName ?? '',
    areaPyeong: lead.areaPyeong?.toString() ?? '',
    budget: lead.budget ? String(lead.budget / 10_000) : '',
    source: lead.source,
    receivedAt: dateInput(lead.receivedAt),
    desiredTiming: lead.desiredTiming ?? '',
    preferredStyle: lead.preferredStyle ?? '',
    memo: lead.memo ?? '',
  });
  const [f, setF] = useState(init);
  // 다른 문의를 열 때만 다시 채운다. 상태 · 담당자를 바꿔 새로 불러와도 적던 내용은 그대로 둔다
  useEffect(() => setF(init()), [lead.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) =>
    setF({ ...f, [k]: e.target.value });

  const save = () => {
    if (!f.name.trim()) return toast('성함을 넣어 주세요.');
    let area: number | null;
    try {
      area = pyeongNum(f.areaPyeong);
    } catch (e) {
      return toast((e as Error).message);
    }
    const budget = num(f.budget);
    return onSave({
      name: f.name,
      phone: f.phone || null,
      address: f.address,
      siteName: f.siteName || null,
      areaPyeong: area,
      budget: budget == null ? null : budget * 10_000,
      source: f.source,
      receivedAt: f.receivedAt || undefined,
      desiredTiming: f.desiredTiming || null,
      preferredStyle: f.preferredStyle || null,
      memo: f.memo || null,
    });
  };
  const remove = async () => {
    if (!confirm(`${lead.name} 문의를 지울까요? 상담 기록도 함께 지워져요.`))
      return;
    try {
      await api(`leads/${lead.id}`, { method: 'DELETE' });
      toast('지웠어요.');
      onDeleted();
    } catch (e) {
      toast((e as Error).message);
    }
  };

  return (
    <div className="col" style={{ gap: 12 }}>
      <div className="fg fg2">
        <div>
          <label>성함</label>
          <input value={f.name} onChange={set('name')} disabled={!canWrite} />
        </div>
        <div>
          <label>연락처</label>
          <input
            value={f.phone}
            onChange={set('phone')}
            disabled={!canWrite}
            inputMode="tel"
            placeholder="010-0000-0000"
          />
        </div>
        <div style={{ gridColumn: '1 / -1' }}>
          <label>현장 주소</label>
          <input
            value={f.address}
            onChange={set('address')}
            disabled={!canWrite}
            placeholder="예: 전주시 완산구 OO아파트 101동 1001호"
          />
        </div>
        <div>
          <label>단지명</label>
          <input
            value={f.siteName}
            onChange={set('siteName')}
            disabled={!canWrite}
          />
        </div>
        <div>
          <label>평형</label>
          <input
            value={f.areaPyeong}
            onChange={set('areaPyeong')}
            disabled={!canWrite}
            inputMode="numeric"
            placeholder="34"
          />
        </div>
        <div>
          <label>예산 (만 원)</label>
          <input
            value={f.budget}
            onChange={set('budget')}
            disabled={!canWrite}
            inputMode="numeric"
            placeholder="5000"
          />
        </div>
        <div>
          <label>희망 시기</label>
          <select
            value={f.desiredTiming}
            onChange={set('desiredTiming')}
            disabled={!canWrite}
          >
            <option value="">–</option>
            {DESIRED_TIMING.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </div>
        <div>
          <label>유입 채널</label>
          <select
            value={f.source}
            onChange={set('source')}
            disabled={!canWrite}
          >
            {LEAD_SOURCES.map((s) => (
              <option key={s}>{s}</option>
            ))}
            {!(LEAD_SOURCES as readonly string[]).includes(f.source) && f.source && (
              <option value={f.source}>{f.source} (지금은 안 씀)</option>
            )}
          </select>
        </div>
        <div>
          <label>접수일</label>
          <DateInput
            value={f.receivedAt}
            onChange={set('receivedAt')}
            disabled={!canWrite}
          />
        </div>
        <div style={{ gridColumn: '1 / -1' }}>
          <label>희망 스타일</label>
          <input
            value={f.preferredStyle}
            onChange={set('preferredStyle')}
            disabled={!canWrite}
            placeholder="모던 화이트, 내추럴 우드 등"
          />
        </div>
        <div style={{ gridColumn: '1 / -1' }}>
          <label>메모 (요청사항)</label>
          <textarea
            rows={3}
            value={f.memo}
            onChange={set('memo')}
            disabled={!canWrite}
          />
        </div>
      </div>
      {canWrite && (
        <div className="row">
          {lead.projects.length === 0 && (
            <button className="btn sm ghost dan" onClick={remove}>
              문의 지우기
            </button>
          )}
          <span className="grow" />
          <button className="btn acc" onClick={save}>
            저장
          </button>
        </div>
      )}
      {lead.events.length > 0 && (
        <div className="xs mut" style={{ marginTop: 4 }}>
          {lead.events.slice(0, 6).map((ev) => (
            <div key={ev.id}>
              {md(ev.at)} {ev.byName ?? ''} ·{' '}
              {ev.kind === 'web'
                ? `문의 폼으로 문의 (${ev.to ?? ''})`
                : ev.kind === 'manager'
                  ? '담당자 변경'
                  : ev.kind === 'convert'
                    ? '계약 전환'
                    : `${LEAD_STATUS[ev.from as LeadStatusKey] ?? ev.from} → ${LEAD_STATUS[ev.to as LeadStatusKey] ?? ev.to}`}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ───────────── 상담 기록 ───────────── */

const LOG_KINDS = Object.keys(LEAD_LOG_KIND) as LeadLogKindKey[];

export function LogComposer({
  leadId,
  defaultKind,
  needDate,
  onAdded,
}: {
  leadId: string;
  defaultKind: LeadLogKindKey;
  needDate?: boolean;
  onAdded: () => void;
}) {
  const [kind, setKind] = useState<LeadLogKindKey>(defaultKind);
  const [content, setContent] = useState('');
  const [at, setAt] = useState('');
  const add = async () => {
    if (!content.trim()) return toast('내용을 적어 주세요.');
    if (needDate && !at) return toast('날짜와 시간을 골라 주세요.');
    try {
      await api(`leads/${leadId}/logs`, {
        body: {
          kind,
          content,
          scheduledAt: at ? new Date(at).toISOString() : undefined,
        },
      });
      setContent('');
      setAt('');
      toast(needDate ? '일정을 넣었어요.' : '기록했어요.');
      onAdded();
    } catch (e) {
      toast((e as Error).message);
    }
  };
  return (
    <div className="note col" style={{ gap: 8 }}>
      <div className="row wrap" style={{ gap: 8 }}>
        <select
          value={kind}
          onChange={(e) => setKind(e.target.value as LeadLogKindKey)}
          style={{ width: 'auto' }}
        >
          {LOG_KINDS.map((k) => (
            <option key={k} value={k}>
              {LEAD_LOG_KIND[k]}
            </option>
          ))}
        </select>
        <DateTimeInput
          value={at}
          onChange={(e) => setAt(e.target.value)}
          style={{ width: 'auto' }}
          title="약속 일시 (선택)"
        />
        {!needDate && (
          <span className="xs mut">약속 일시를 넣으면 일정 탭에도 보여요</span>
        )}
      </div>
      <textarea
        rows={3}
        value={content}
        onChange={(e) => setContent(e.target.value)}
        placeholder={
          needDate
            ? '예: 현장 실측 방문 (관리사무소 주차 등록 필요)'
            : '상담 내용, 손님 요청, 다음에 할 일'
        }
      />
      <div className="row">
        <span className="grow" />
        <button className="btn sm acc" onClick={add}>
          {needDate ? '일정 넣기' : '기록 남기기'}
        </button>
      </div>
    </div>
  );
}

function LogTab({
  lead,
  canWrite,
  onChanged,
}: {
  lead: LeadDetail;
  canWrite: boolean;
  onChanged: () => void;
}) {
  const remove = async (logId: string) => {
    if (!confirm('이 기록을 지울까요?')) return;
    try {
      await api(`leads/${lead.id}/logs/${logId}`, { method: 'DELETE' });
      onChanged();
    } catch (e) {
      toast((e as Error).message);
    }
  };
  return (
    <div className="col" style={{ gap: 12 }}>
      {canWrite && (
        <LogComposer leadId={lead.id} defaultKind="CALL" onAdded={onChanged} />
      )}
      {lead.logs.length === 0 ? (
        <Empty>
          아직 상담 기록이 없어요. 통화 · 방문 상담 · 실측 내용을 날짜별로 남겨
          두세요.
        </Empty>
      ) : (
        lead.logs.map((l) => (
          <div
            key={l.id}
            className="list-row"
            style={{
              alignItems: 'flex-start',
              gap: 10,
              padding: '10px 0',
              borderBottom: '1px solid var(--line)',
            }}
          >
            <div style={{ minWidth: 92 }}>
              <div className="sm b">{md(l.createdAt)}</div>
              <span className="tag" style={{ marginTop: 4 }}>
                {LEAD_LOG_KIND[l.kind]}
              </span>
            </div>
            <div className="grow" style={{ whiteSpace: 'pre-wrap' }}>
              {l.content}
              <div className="xs mut" style={{ marginTop: 4 }}>
                {l.byName ?? ''}
                {l.scheduledAt ? ` · 약속 ${mdt(l.scheduledAt)}` : ''}
              </div>
            </div>
            {canWrite && (
              <button className="btn sm ghost" onClick={() => remove(l.id)}>
                지우기
              </button>
            )}
          </div>
        ))
      )}
    </div>
  );
}

/* ───────────── 일정 ───────────── */

function SchedTab({
  lead,
  canWrite,
  onChanged,
}: {
  lead: LeadDetail;
  canWrite: boolean;
  onChanged: () => void;
}) {
  const items = lead.logs
    .filter((l) => l.scheduledAt)
    .sort((a, b) => +new Date(a.scheduledAt!) - +new Date(b.scheduledAt!));
  const toggle = async (logId: string, done: boolean) => {
    try {
      await api(`leads/${lead.id}/logs/${logId}`, {
        method: 'PATCH',
        body: { done },
      });
      onChanged();
    } catch (e) {
      toast((e as Error).message);
    }
  };
  const now = Date.now();
  return (
    <div className="col" style={{ gap: 12 }}>
      {canWrite && (
        <LogComposer
          leadId={lead.id}
          defaultKind="VISIT"
          needDate
          onAdded={onChanged}
        />
      )}
      {items.length === 0 ? (
        <Empty>
          잡힌 일정이 없어요. 방문 상담 · 실측 약속을 넣으면 문의 카드에 다음
          약속이 보여요.
        </Empty>
      ) : (
        <table>
          <thead>
            <tr>
              <th style={{ width: 36 }}>완료</th>
              <th>일시</th>
              <th>종류</th>
              <th>내용</th>
            </tr>
          </thead>
          <tbody>
            {items.map((l) => {
              const past = +new Date(l.scheduledAt!) < now;
              return (
                <tr key={l.id} style={{ opacity: l.done ? 0.5 : 1 }}>
                  <td>
                    <input
                      type="checkbox"
                      checked={l.done}
                      disabled={!canWrite}
                      onChange={(e) => toggle(l.id, e.target.checked)}
                    />
                  </td>
                  <td className={!l.done && past ? 'red' : ''}>
                    {mdt(l.scheduledAt)}
                  </td>
                  <td>{LEAD_LOG_KIND[l.kind]}</td>
                  <td style={{ whiteSpace: 'normal' }}>{l.content}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}

/* ───────────── 계약 · 현장 ───────────── */

function ContractTab({
  lead,
  canConvert,
  canSeeEstimates,
  onConverted,
}: {
  lead: LeadDetail;
  canConvert: boolean;
  canSeeEstimates: boolean;
  onConverted: () => void;
}) {
  const managers = useManagers();
  const [estimates, setEstimates] = useState<EstimateSummary[]>([]);
  const [estimateId, setEstimateId] = useState('');
  const [f, setF] = useState({
    name: [
      lead.siteName,
      lead.areaPyeong ? `${lead.areaPyeong}평` : '',
      lead.name,
    ]
      .filter(Boolean)
      .join(' '),
    address: lead.address,
    contractAmount: '',
    contractDate: today(),
    startDate: '',
    endDate: '',
    managerId: lead.managerId ?? '',
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) =>
    setF({ ...f, [k]: e.target.value });

  // 계약할 견적 고르기: 발송한 최신 버전을 먼저 고르고 금액(VAT 포함)을 채운다
  useEffect(() => {
    if (!canSeeEstimates || !canConvert) return;
    api<EstimateSummary[]>(`estimates?leadId=${lead.id}`)
      .then((l) => {
        const open = l.filter((e) => e.status !== 'CONTRACTED');
        setEstimates(open);
        const pick = open.find((e) => e.status === 'SENT') ?? open[0];
        if (pick) {
          setEstimateId(pick.id);
          setF((x) => ({ ...x, contractAmount: full(pick.totals.total) }));
        }
      })
      .catch(() => setEstimates([]));
  }, [lead.id, canSeeEstimates, canConvert]);
  const pickEstimate = (eid: string) => {
    setEstimateId(eid);
    const e = estimates.find((x) => x.id === eid);
    if (e) setF((x) => ({ ...x, contractAmount: full(e.totals.total) }));
  };

  // 이미 현장이 있으면 폼을 접어 둔다 (그대로 두면 한 번 더 눌러 현장이 두 개 생긴다)
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const convert = async () => {
    const amount = num(f.contractAmount);
    if (!f.name.trim()) return toast('현장 이름을 넣어 주세요.');
    if (amount == null) return toast('계약 금액을 넣어 주세요.');
    if (busy) return;
    setBusy(true);
    try {
      await api(`leads/${lead.id}/convert`, {
        body: {
          name: f.name,
          address: f.address,
          contractAmount: amount,
          estimateId: estimateId || undefined,
          contractDate: f.contractDate || undefined,
          startDate: f.startDate || undefined,
          endDate: f.endDate || undefined,
          managerId: f.managerId || undefined,
        },
      });
      toast('현장을 만들었어요. 현장 관리에서 볼 수 있어요.', 3200);
      setMore(false);
      onConverted();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="col" style={{ gap: 12 }}>
      {lead.projects.map((p) => (
        <Link
          key={p.id}
          href={`/proj/${p.id}`}
          className="note row"
          style={{ gap: 10 }}
        >
          <span className="tag grn">{PROJECT_STATUS[p.status]}</span>
          <span className="b">{p.name}</span>
          <span className="grow" />
          <span className="sm mut">현장 열기 →</span>
        </Link>
      ))}
      {lead.projects.length === 0 && !canConvert && (
        <Empty>
          아직 계약 전이에요. 계약 전환은 현장 관리 수정 권한이 있는 사람이
          해요.
        </Empty>
      )}
      {canConvert && lead.projects.length > 0 && !more && (
        <div className="row">
          <button className="btn sm ghost" onClick={() => setMore(true)}>
            + 현장 하나 더 만들기
          </button>
        </div>
      )}
      {canConvert && (lead.projects.length === 0 || more) && (
        <div className="note col" style={{ gap: 10 }}>
          <div className="b">
            {lead.projects.length ? '현장 하나 더 만들기' : '계약 전환'}
          </div>
          <div className="xs mut">
            현장을 만들고 문의 상태를 &lsquo;계약&rsquo;으로 바꿔요. 견적을
            고르면 그 견적도 &lsquo;계약&rsquo;이 되고 더는 고칠 수 없어요. 수금
            일정(계약금 10% · 착공금 30% · 중도금 30% · 잔금 30%)도 함께
            만들어져요.
          </div>
          <div className="fg fg2">
            <div style={{ gridColumn: '1 / -1' }}>
              <label>현장 이름</label>
              <input value={f.name} onChange={set('name')} />
            </div>
            <div style={{ gridColumn: '1 / -1' }}>
              <label>현장 주소</label>
              <input value={f.address} onChange={set('address')} />
            </div>
            {estimates.length > 0 && (
              <div style={{ gridColumn: '1 / -1' }}>
                <label>계약할 견적</label>
                <select
                  value={estimateId}
                  onChange={(e) => pickEstimate(e.target.value)}
                >
                  <option value="">견적 없이 계약</option>
                  {estimates.map((e) => (
                    <option key={e.id} value={e.id}>
                      v{e.version} {e.no} · {ESTIMATE_STATUS[e.status]} · 합계{' '}
                      {full(e.totals.total)}원
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <label>계약 금액 (원, VAT 포함)</label>
              <input
                value={f.contractAmount}
                onChange={(e) =>
                  setF({ ...f, contractAmount: full(num(e.target.value)) })
                }
                inputMode="numeric"
                placeholder="48,000,000"
              />
            </div>
            <div>
              <label>계약일</label>
              <DateInput
                value={f.contractDate}
                onChange={set('contractDate')}
              />
            </div>
            <div>
              <label>착공 예정일</label>
              <DateInput
                value={f.startDate}
                onChange={set('startDate')}
              />
            </div>
            <div>
              <label>준공 예정일</label>
              <DateInput value={f.endDate} onChange={set('endDate')} />
            </div>
            <div>
              <label>현장 담당</label>
              <select value={f.managerId} onChange={set('managerId')}>
                <option value="">–</option>
                {managers.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="row">
            <span className="grow" />
            {more && (
              <button className="btn ghost" onClick={() => setMore(false)}>
                접기
              </button>
            )}
            <button className="btn acc" disabled={busy} onClick={convert}>
              계약 전환 · 현장 만들기
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
