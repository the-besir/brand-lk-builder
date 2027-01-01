'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { ESTIMATE_STATUS, LEAD_LOG_KIND, LEAD_STATUS, LEAD_STATUS_KEYS, type LeadStatusKey } from '@the-besir/shared';
import { Empty, Icon, toast } from '@the-besir/ui';
import { api, useMe } from '@the-besir/web/client';
import { DesignImport, Working, useDesignTasks, type DesignAiStatus } from './design-import';
import type { DesignRow } from './design-tab';
import { dayDiff, full, md, mdt, tel, today, useManagers, won, type EstimateSummary, type LeadDetail } from './interior';
import { InfoTab, LogComposer, type LeadTabKey } from './lead-window';
import { MessageButton } from './message';
import { SidePanel } from './side-panel';

const LOGS = 3;

/** 문의 목록 옆에서 보는 손님 한 명. 읽기가 먼저고, 적는 칸은 누를 때만 나온다. 견적 편집 · 계약 전환은 상담 창(onFull)에서 한다 */
export function LeadPanel({
  id,
  ids,
  group,
  onGo,
  onFull,
  onClose,
  onChanged,
}: {
  id: string;
  /** 같은 묶음(단계)의 순서. 앞뒤로 넘길 때 쓴다 */
  ids: string[];
  /** 묶음 이름. 없으면 손님의 단계 */
  group?: string;
  onGo: (id: string) => void;
  onFull: (tab: LeadTabKey, estimateId?: string) => void;
  onClose: () => void;
  onChanged: () => void;
}) {
  const router = useRouter();
  const { me } = useMe();
  const canWrite = me?.access.lead === 'WRITE';
  const canConvert = me?.access.proj === 'WRITE';
  const estAccess = me?.access.studio ?? 'NONE';
  const managers = useManagers();
  const [data, setData] = useState<LeadDetail | null>(null);
  const [ests, setEsts] = useState<EstimateSummary[] | null>(null);
  const [mode, setMode] = useState<'read' | 'edit' | 'plan' | 'log' | 'floor'>('read');
  const [ver, setVer] = useState(0);
  const lead = data?.id === id ? data : null;
  const plans = (lead?.logs ?? []).filter((l) => l.scheduledAt && !l.done).sort((a, b) => +new Date(a.scheduledAt!) - +new Date(b.scheduledAt!));

  useEffect(() => setMode('read'), [id]);
  useEffect(() => {
    let off = false;
    api<LeadDetail>(`leads/${id}`)
      .then((l) => !off && setData(l))
      .catch((e: Error) => {
        if (off) return;
        toast(e.message);
        onClose();
      });
    return () => {
      off = true;
    };
  }, [id, ver, onClose]);
  useEffect(() => {
    if (estAccess === 'NONE') return;
    let off = false;
    setEsts(null);
    api<EstimateSummary[]>(`estimates?leadId=${id}`)
      .then((l) => !off && setEsts(l))
      .catch((e: Error) => !off && toast(e.message));
    return () => {
      off = true;
    };
  }, [id, estAccess]);

  // 3D 시안: 이 손님 시안 목록 · 평면도 읽기 진행
  const [designs, setDesigns] = useState<DesignRow[] | null>(null);
  /** 누른 시안: 3D 화면이 뜨기까지 몇 초 걸려서 '여는 중'을 보여 준다 */
  const [opening, setOpening] = useState<string | null>(null);
  const loadDesigns = useCallback(() => {
    if (estAccess === 'NONE') return;
    api<DesignRow[]>(`designs?leadId=${id}`)
      .then(setDesigns)
      .catch(() => undefined);
  }, [id, estAccess]);
  useEffect(() => {
    setDesigns(null);
    loadDesigns();
  }, [loadDesigns]);
  const [aiStatus, setAiStatus] = useState<DesignAiStatus | null>(null);
  useEffect(() => {
    if (estAccess === 'WRITE')
      api<DesignAiStatus>('designs/ai/status')
        .then(setAiStatus)
        .catch(() => undefined);
  }, [estAccess]);
  const { tasks: designTasks, reload: reloadDesignTasks } = useDesignTasks(`leadId=${id}`, loadDesigns);
  const planTasks = designTasks.filter((t) => t.kind === 'plan' && t.status !== 'done' && (t.status === 'running' || Date.now() - Date.parse(t.createdAt) < 3_600_000)).slice(0, 3);

  const changed = useCallback(() => {
    setVer((v) => v + 1);
    onChanged();
  }, [onChanged]);
  const patch = async (body: Record<string, unknown>, msg: string) => {
    try {
      await api(`leads/${id}`, { method: 'PATCH', body });
      toast(msg);
      changed();
      return true;
    } catch (e) {
      toast((e as Error).message);
      return false;
    }
  };
  const setStatus = (status: LeadStatusKey) => {
    if (status === 'CONTRACTED' && lead?.projects.length === 0) {
      toast('계약은 현장을 만들면서 바꿔요.');
      return onFull('contract');
    }
    void patch({ status }, '상태를 바꿨어요.');
  };
  const [busy, setBusy] = useState(false);
  const finish = async (logId: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await api(`leads/${id}/logs/${logId}`, { method: 'PATCH', body: { done: true } });
      // 카드에 보이는 다음 약속도 남은 것 중 가장 빠른 것으로 맞춘다
      const rest = plans.find((l) => l.id !== logId);
      await api(`leads/${id}`, { method: 'PATCH', body: { appointmentAt: rest?.scheduledAt ?? null } });
      toast('약속을 마쳤어요.');
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
      changed();
    }
  };

  const at = ids.indexOf(id);
  const active = !!lead && lead.status !== 'CONTRACTED' && lead.status !== 'ON_HOLD';
  const next = plans[0];
  const late = !!next && +new Date(next.scheduledAt!) < Date.now();
  const step = lead && active ? LEAD_STATUS_KEYS[LEAD_STATUS_KEYS.indexOf(lead.status) + 1] : undefined;
  const project = lead?.projects[0];
  // 문의 · 상담 기록과 현장 '상담' 탭 기록을 한 줄로 (최근 것부터)
  const history = [
    ...(lead?.logs ?? []).map((l) => ({
      id: l.id,
      at: l.createdAt,
      content: l.content,
      meta: [md(l.createdAt), LEAD_LOG_KIND[l.kind], l.byName, l.scheduledAt ? `약속 ${mdt(l.scheduledAt)}` : ''].filter(Boolean).join(' · '),
    })),
    ...(lead?.consultLogs ?? []).map((l) => ({
      id: l.id,
      at: l.createdAt,
      content: l.content,
      meta: [md(l.createdAt), l.kind, l.who ? `${l.who} 님` : '', l.byName, l.photos ? `사진 ${l.photos}장` : ''].filter(Boolean).join(' · '),
    })),
  ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));

  const footer =
    !lead || mode !== 'read' ? null : project ? (
      <Link className="btn acc" href={`/proj/${project.id}`}>
        현장 열기
      </Link>
    ) : lead.status === 'QUOTED' && canConvert ? (
      <button className="btn acc" onClick={() => onFull('contract')}>
        계약으로 넘기기
      </button>
    ) : canWrite && step && step !== 'CONTRACTED' ? (
      <button className="btn acc" onClick={() => setStatus(step)}>
        {LEAD_STATUS[step]} 단계로 넘기기
      </button>
    ) : null;

  return (
    <SidePanel
      label="손님 상담"
      nav={lead ? { group: group ?? LEAD_STATUS[lead.status], at, total: ids.length, onGo: (s) => onGo(ids[at + s]!) } : undefined}
      actions={
        <button className="btn sm ghost" data-leave onClick={() => onFull('info')}>
          <Icon name="ext" size={16} />
          상담 창
        </button>
      }
      footer={footer}
      onClose={onClose}
    >
      {!lead ? (
        <Empty>불러오는 중</Empty>
      ) : (
        <>
          <div>
            <div className="nm">
              <h2>{lead.name}</h2>
              <span className="tag">{lead.source}</span>
            </div>
            <p className="sub">
              {[lead.siteName || lead.address, lead.areaPyeong && !(lead.siteName || lead.address).includes(`${lead.areaPyeong}평`) ? `${lead.areaPyeong}평` : '', lead.budget ? `예산 ${won(lead.budget)}` : '']
                .filter(Boolean)
                .join(' · ')}
            </p>
          </div>

          {mode === 'edit' ? (
            <section>
              <div className="st">
                <h3>고객 정보 고치기</h3>
                <button className="btn sm ghost" onClick={() => setMode('read')}>
                  취소
                </button>
              </div>
              <InfoTab
                lead={lead}
                canWrite={canWrite}
                onSave={async (b) => {
                  if (await patch(b, '저장했어요.')) setMode('read');
                }}
                onDeleted={() => {
                  onChanged();
                  onClose();
                }}
              />
            </section>
          ) : (
            <>
              <div className="pair">
                <select data-guard-skip aria-label="상태" value={lead.status} disabled={!canWrite} onChange={(e) => setStatus(e.target.value as LeadStatusKey)}>
                  {LEAD_STATUS_KEYS.map((k) => (
                    <option key={k} value={k}>
                      {LEAD_STATUS[k]}
                    </option>
                  ))}
                </select>
                <select data-guard-skip aria-label="담당자" value={lead.managerId ?? ''} disabled={!canWrite} onChange={(e) => void patch({ managerId: e.target.value || null }, '담당자를 바꿨어요.')}>
                  <option value="">담당자 없음</option>
                  {managers.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </div>

              {mode === 'plan' || mode === 'log' ? (
                <section>
                  <div className="st">
                    <h3>{mode === 'plan' ? '약속 잡기' : '상담 기록 남기기'}</h3>
                    <button className="btn sm ghost" onClick={() => setMode('read')}>
                      취소
                    </button>
                  </div>
                  <LogComposer
                    key={mode}
                    leadId={lead.id}
                    defaultKind={mode === 'plan' ? 'VISIT' : 'CALL'}
                    needDate={mode === 'plan'}
                    onAdded={() => {
                      setMode('read');
                      changed();
                    }}
                  />
                </section>
              ) : next ? (
                <div className={`now ${late ? 'warn' : ''}`}>
                  <b>
                    <Icon name={late ? 'alert' : 'sched'} size={16} />
                    {late ? '지난 약속이 남아 있어요' : '다음 약속'}
                  </b>
                  <p>
                    {mdt(next.scheduledAt)} · {LEAD_LOG_KIND[next.kind]}
                    <br />
                    {next.content}
                  </p>
                  {canWrite && (
                    <div className="row">
                      <button className="btn sm pri" disabled={busy} onClick={() => void finish(next.id)}>
                        약속 마침
                      </button>
                      <button className="btn sm" onClick={() => setMode('log')}>
                        상담 기록 남기기
                      </button>
                    </div>
                  )}
                </div>
              ) : active ? (
                <div className="now warn">
                  <b>
                    <Icon name="alert" size={16} />
                    다음 약속이 없어요
                  </b>
                  <p>{dayDiff(lead.receivedAt, today()) <= 0 ? '오늘 들어온 문의예요.' : `문의가 들어온 지 ${dayDiff(lead.receivedAt, today())}일 됐어요.`}</p>
                  {canWrite && (
                    <div className="row">
                      <button className="btn sm pri" onClick={() => setMode('plan')}>
                        약속 잡기
                      </button>
                      <button className="btn sm" onClick={() => setMode('log')}>
                        상담 기록 남기기
                      </button>
                    </div>
                  )}
                </div>
              ) : null}

              {estAccess !== 'NONE' && designs && (
                <section>
                  <div className="st">
                    <h3>3D 시안 {designs.length || ''}</h3>
                    {estAccess === 'WRITE' && mode !== 'floor' && (
                      <button className="btn sm ghost" onClick={() => setMode('floor')}>
                        평면도 가져오기
                      </button>
                    )}
                    {mode === 'floor' && (
                      <button className="btn sm ghost" onClick={() => setMode('read')}>
                        닫기
                      </button>
                    )}
                  </div>
                  {mode === 'floor' && (
                    <DesignImport
                      leadId={lead.id}
                      defaultQuery={lead.siteName || lead.address || ''}
                      status={aiStatus}
                      onStarted={() => {
                        setMode('read');
                        reloadDesignTasks();
                      }}
                    />
                  )}
                  {planTasks.map((t) =>
                    t.status === 'running' ? (
                      <Working key={t.id} title={`평면도를 읽고 있어요 · ${String(t.input.label ?? '평면도')}`} detail="Claude 가 방 · 문 · 창을 읽어 시안을 만들어요. 보통 1~2분 걸려요." since={Date.parse(t.createdAt)} />
                    ) : (
                      <div key={t.id} className="lk-load err">
                        평면도 읽기 실패 ({String(t.input.label ?? '')}): {t.error ?? ''}
                      </div>
                    ),
                  )}
                  {designs.length === 0 && !planTasks.length && mode !== 'floor' && <p className="mut">아직 3D 시안이 없어요.</p>}
                  {designs.map((d) => (
                    <button
                      key={d.id}
                      className="est"
                      data-leave
                      disabled={!!opening}
                      aria-busy={opening === d.id}
                      onClick={() => {
                        setOpening(d.id);
                        router.push(`/studio/design/${d.id}`);
                      }}
                    >
                      <span className="grow">
                        <b>{d.name}</b>
                        <span className="sm mut">
                          {d.innerPyeong}평 · 방 {d.rooms} · 캡처 {d.shots} · {md(d.updatedAt)} 고침
                        </span>
                      </span>
                      {opening === d.id ? <span className="lk-spin" aria-hidden /> : <Icon name="chevR" size={16} />}
                      {opening === d.id && <span className="sm mut">여는 중</span>}
                    </button>
                  ))}
                </section>
              )}

              {estAccess !== 'NONE' && ests && (
                <section>
                  <div className="st">
                    <h3>견적서</h3>
                    {ests.length === 0 && estAccess === 'WRITE' && (
                      <button className="btn sm ghost" data-leave onClick={() => router.push(`/studio/est/new?lead=${id}&from=lead`)}>
                        견적서 만들기
                      </button>
                    )}
                  </div>
                  {ests.length === 0 ? (
                    <p className="mut">아직 견적서가 없어요.</p>
                  ) : (
                    ests.map((e) => (
                      <button key={e.id} className="est" data-leave onClick={() => router.push(`/studio/est/${e.id}?from=lead`)}>
                        <span className="grow">
                          <b>{full(e.totals.total)}원</b>
                          <span className="sm mut">
                            {e.no} v{e.version} · {md(e.date)}
                          </span>
                        </span>
                        <span className={`tag ${e.status === 'CONTRACTED' ? 'grn' : e.status === 'SENT' ? 'blu' : ''}`}>{ESTIMATE_STATUS[e.status]}</span>
                        <Icon name="chevR" size={16} />
                      </button>
                    ))
                  )}
                </section>
              )}

              <section>
                <div className="st">
                  <h3>고객 정보</h3>
                  {canWrite && (
                    <button className="btn sm ghost" data-leave onClick={() => setMode('edit')}>
                      <Icon name="pen" size={16} />
                      고치기
                    </button>
                  )}
                </div>
                <dl className="kv">
                  <dt>연락처</dt>
                  <dd>{lead.phone ? <a href={`tel:${lead.phone}`}>{tel(lead.phone)}</a> : <span className="mut">아직 없어요</span>}</dd>
                  {(
                    [
                      ['주소', lead.address],
                      ['희망 시기', lead.desiredTiming],
                      ['희망 스타일', lead.preferredStyle],
                      ['접수', md(lead.receivedAt)],
                      ['요청사항', lead.memo],
                    ] as const
                  )
                    .filter(([, v]) => v)
                    .map(([k, v]) => (
                      <div key={k} style={{ display: 'contents' }}>
                        <dt>{k}</dt>
                        <dd style={{ whiteSpace: 'pre-wrap' }}>{v}</dd>
                      </div>
                    ))}
                </dl>
                {canWrite && lead.status !== 'CONTRACTED' && (
                  <div className="row msgs">
                    {lead.status === 'NEW' && <MessageButton kind="lead.received" refId={lead.id} label="접수 안내" className="btn sm" />}
                    <MessageButton kind="lead.decline" refId={lead.id} label="거절 안내" className="btn sm" />
                  </div>
                )}
              </section>

              <section>
                <div className="st">
                  <h3>상담 기록 {history.length || ''}</h3>
                  {canWrite && mode === 'read' && (
                    <button className="btn sm ghost" onClick={() => setMode('log')}>
                      <Icon name="plus" size={16} />
                      남기기
                    </button>
                  )}
                </div>
                {history.length === 0 && <p className="mut">아직 기록이 없어요.</p>}
                {history.slice(0, LOGS).map((l) => (
                  <div key={l.id} className="log">
                    <p>{l.content}</p>
                    <span className="sm mut">{l.meta}</span>
                  </div>
                ))}
                {history.length > LOGS && (
                  <button className="btn sm ghost" data-leave onClick={() => onFull('log')}>
                    기록 {history.length}개 모두 보기
                  </button>
                )}
              </section>
            </>
          )}
        </>
      )}
    </SidePanel>
  );
}
