'use client';

import styles from './menu.module.css';
import Link from 'next/link';
import { use, useCallback, useEffect, useRef, useState } from 'react';
import { Card, Empty, Icon, toast } from '@the-besir/ui';
import { api, useCan, useMe } from '@the-besir/web/client';
import { BillingTab } from '@/components/billing-tab';
import { ExpensePanel } from '@/components/expense-panel';
import { FinishTab } from '@/components/finish-tab';
import { ShareTab } from '@/components/share-tab';
import { AskTab } from '@/components/ask-tab';
import { ScheduleTab } from '@/components/schedule-tab';
import { SiteTab } from '@/components/site-tab';
import { DocsTab } from '@/components/docs-tab';
import { WeekTab } from '@/components/week-tab';
import { PunchTab } from '@/components/punch-tab';
import { InspectTab } from '@/components/inspect-tab';
import {
  ProjectHero,
  ProjectOverview,
  useProjectData,
} from '@/components/project-overview';
import {
  dateInput,
  full,
  md,
  num,
  pyeongNum,
  useManagers,
  type Project,
} from '@/components/interior';
import { ContractButton } from '@/components/contract';
import { CompletionButton } from '@/components/completion';
import { DateInput } from '@/components/date-field';

/** 현장 상세 탭. 개요 · 공정표 · 수금 · 발주 · 지출 · 마감재 · 현장일지 · 사진 · A/S · 고객 페이지가 지금 있고, 나머지는 시공 · 재무 단계에서 붙인다(수플렉스 프로젝트 탭 구성 참고) */
import { StateBadge, usePxConfig, type PxDetail } from '@/components/projx-kit';
import { ConsultTab } from '@/components/projx-consult';
import { MemoTab } from '@/components/projx-site-memo';
import { PhotoTab, SiteLogTab } from '@/components/projx-site';
import { DriveTab } from '@/components/projx-drive';
import { OrderBoard } from '@/components/projx-order';
import { ToolsTab } from '@/components/projx-tools';
import { AsTab } from '@/components/projx-as';
import { ProjectChat } from '@/components/chat-room';

import { EstimateTab } from '@/components/estimate-editor';
import { ClientItems } from '@/components/client-items';
import { SpendWork } from '@/components/spend-work';
import { ProjectChecklist } from '@/components/board-checklist';
import { DesignTab } from '@/components/design-tab';
import { PROJX_TABS, type ProjxTabConfig } from '@the-besir/shared';
import { ProjectCalendar } from '@/components/project-calendar';
import { ProjectActions } from '@/components/lk-project-actions';
import { ProjBack, ProjTabs } from '@/components/proj-head';
const TABS = [
  { key: 'legacy', label: '공정표' },
  { key: 'design', label: '3D 시안' },
  { key: 'spend', label: '지출' },
  { key: 'settle', label: '정산' },
  { key: 'list', label: '체크리스트' },
  { key: 'estimate', label: '견적 · 계약' },
  { key: 'info', label: '개요' },
  { key: 'consult', label: '상담 기록' },
  { key: 'ask', label: '요청 체크' },
  { key: 'quote', label: '견적 상담' },
  { key: 'site', label: '현장일지' },
  { key: 'memo', label: '메모' },
  { key: 'photo', label: '사진' },
  { key: 'drive', label: '드라이브' },
  { key: 'tools', label: '편의 기능' },
  { key: 'care', label: 'A/S 관리' },
  { key: 'sched', label: '달력' },
  { key: 'pay', label: '수금' },
  { key: 'exp', label: '발주 · 입고' },
  { key: 'finish', label: '마감재' },
  { key: 'log', label: '현장 기록 보관함' },
  { key: 'week', label: '주간 보고' },
  { key: 'check', label: '품질 점검' },
  { key: 'punch', label: '손볼 곳' },
  { key: 'chat', label: '현장 채팅' },
  { key: 'docs', label: '문서함' },
  { key: 'page', label: '고객 페이지' },
] as const;
type TabKey = (typeof TABS)[number]['key'];

const groups: Record<string, TabKey[]> = {
  sched: ['sched', 'list', 'legacy'],
  consult: ['consult', 'ask', 'quote', 'design'],
  page: ['page'],
  deal: ['estimate', 'pay'],
  finish: ['finish'],
  order: ['exp'],
  site: ['site', 'memo', 'photo', 'check', 'punch', 'week', 'log'],
  drive: ['drive', 'docs'],
  spend: ['spend'],
  tools: ['tools'],
  as: ['care'],
  chat: ['chat'],
  settle: ['settle'],
};
const groupName = (k: string) =>
  PROJX_TABS.find((t) => t.key === k)?.label ?? k;
const title = (k: TabKey) => TABS.find((t) => t.key === k)?.label;
function arranged(key: string, tabs: ProjxTabConfig) {
  const defaults = groups[key] ?? [];
  const saved = tabs.sub[key] ?? [];
  return [
    ...new Set([
      ...saved.filter((v): v is TabKey => defaults.includes(v as TabKey)),
      ...defaults,
    ]),
  ];
}
function Settings({
  initial,
  close,
  done,
}: {
  initial: ProjxTabConfig;
  close: () => void;
  done: (v: ProjxTabConfig) => void;
}) {
  const [v, set] = useState(initial),
    [busy, lock] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const [expanded, expand] = useState('sched');
  const drag = useRef<{ parent: string; index: number } | null>(null);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  const label = (key: string) =>
    key === 'chat' ? '현장 채팅' : groupName(key);
  const visible = v.order.filter((k) => !v.off.includes(k));
  function move(parent: string, from: number, to: number) {
    const items = parent ? arranged(parent, v) : [...v.order];
    if (from === to || to < 0 || to >= items.length) return;
    items.splice(to, 0, ...items.splice(from, 1));
    set(
      parent
        ? { ...v, sub: { ...v.sub, [parent]: items } }
        : { ...v, order: items },
    );
  }
  function list(parent = '') {
    const items = parent ? arranged(parent, v) : v.order;
    return items.map((key, i) => {
      const name = parent ? title(key as TabKey) : label(key);
      const children = !parent && groups[key]?.length > 1;
      const hidden = !parent && v.off.includes(key);
      const open = children && expanded === key;
      return (
        <div key={key}>
          <div
            className={styles.row}
            data-hidden={hidden}
            onDragOver={(e) => {
              if (drag.current?.parent === parent) {
                e.preventDefault();
                e.currentTarget.dataset.over = 'true';
              }
            }}
            onDragLeave={(e) => {
              delete e.currentTarget.dataset.over;
            }}
            onDrop={(e) => {
              e.preventDefault();
              delete e.currentTarget.dataset.over;
              if (drag.current?.parent === parent)
                move(parent, drag.current.index, i);
              drag.current = null;
            }}
          >
            <span
              className={styles.grip}
              draggable
              title="드래그로 순서 변경"
              onDragStart={(e) => {
                drag.current = { parent, index: i };
                e.dataTransfer.setData('text/plain', key);
                e.dataTransfer.effectAllowed = 'move';
              }}
              onDragEnd={() => {
                drag.current = null;
              }}
            >
              <Icon name="grip" size={16} />
            </span>
            {children ? (
              <button
                className={styles.name}
                aria-expanded={open}
                onClick={() => expand(open ? '' : key)}
              >
                {name}
                <small>
                  하위 {groups[key].length}개{' '}
                  <Icon
                    name="chevD"
                    size={14}
                    style={{ transform: open ? 'rotate(180deg)' : undefined }}
                  />
                </small>
              </button>
            ) : (
              <span className={styles.name}>{name}</span>
            )}
            {!parent &&
              (key === 'sched' ? (
                <small>항상 표시</small>
              ) : (
                <button
                  className={styles.toggle}
                  role="switch"
                  aria-checked={!hidden}
                  aria-label={name + ' 표시'}
                  onClick={() =>
                    set({
                      ...v,
                      off: hidden
                        ? v.off.filter((x) => x !== key)
                        : [...v.off, key],
                    })
                  }
                />
              ))}
            <div className={styles.arrows}>
              {[-1, 1].map((d) => (
                <button
                  key={d}
                  aria-label={name + (d < 0 ? ' 위로' : ' 아래로')}
                  disabled={d < 0 ? !i : i === items.length - 1}
                  onClick={() => move(parent, i, i + d)}
                >
                  <Icon
                    name="chevD"
                    size={16}
                    style={{ transform: d < 0 ? 'rotate(180deg)' : undefined }}
                  />
                </button>
              ))}
            </div>
          </div>
          {open && <div className={styles.sub}>{list(key)}</div>}
        </div>
      );
    });
  }
  return (
    <dialog
      className={styles.editor}
      ref={dialog}
      aria-label="프로젝트 메뉴 설정"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <header>
        <h2>프로젝트 메뉴 설정</h2>
        <p>
          스위치로 메뉴를 표시하거나 숨기고, 드래그하거나 화살표를 눌러 순서를
          바꾸세요. 이 순서대로 한 줄에 모두 보이고, 넘치면 옆으로 밀어서 봐요.
        </p>
        <div className={styles.preview}>
          <b>상단 메뉴 미리보기</b> · {visible.length}개
          <div>
            {visible.map((k) => (
              <span key={k}>{label(k)}</span>
            ))}
          </div>
          {expanded && visible.includes(expanded) && (
            <section>
              <b>{label(expanded)}</b>　
              {arranged(expanded, v).map(title).join('　·　')}
            </section>
          )}
        </div>
      </header>
      <div className={styles.scroll}>
        <div className={styles.heading}>
          <b>메뉴 이름</b>
          <span>표시</span>
          <span>순서</span>
        </div>
        {list()}
      </div>
      <footer>
        <small>저장하면 회사 전체에 적용됩니다.</small>
        <button className="btn" disabled={busy} onClick={close}>
          취소
        </button>
        <button
          className="btn acc"
          disabled={busy || JSON.stringify(initial) === JSON.stringify(v)}
          onClick={async () => {
            lock(true);
            try {
              done(
                await api<ProjxTabConfig>('projx/config/tabs', {
                  method: 'PUT',
                  body: v,
                }),
              );
              close();
            } catch (e) {
              toast((e as Error).message);
            } finally {
              lock(false);
            }
          }}
        >
          {busy ? '저장 중' : '변경사항 저장'}
        </button>
      </footer>
    </dialog>
  );
}

export default function ProjectPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const { me } = useMe();
  const canWrite = me?.access.proj === 'WRITE';
  const can = useCan();
  const [p, setP] = useState<Project | null>(null);
  const [tab, setTab] = useState<TabKey>('sched');
  const [editing, setEditing] = useState(false);
  const [cfg, setCfg] = usePxConfig();
  const [settings, configure] = useState(false);
  const active =
    Object.keys(groups).find((k) => groups[k].includes(tab)) ?? 'sched';
  const subTabs = arranged(active, cfg.tabs).filter(
    (k) =>
      (k !== 'estimate' || can('est.view')) &&
      (k !== 'design' || can('est.studio')) &&
      (k !== 'pay' || can('con.billing')),
  );

  const [px, setPx] = useState<PxDetail | null>(null);
  const [failed, setFailed] = useState(false);
  /** 현장 자체를 못 불러온 까닭 (다른 팀 현장 · 지운 현장) */
  const [blocked, setBlocked] = useState('');
  const d = useProjectData(id, `${tab}${p?.status ?? ''}`);
  const pickTab = (k: TabKey) => {
    window.history.replaceState(null, '', '?tab=' + k);
    setTab(k);
    setEditing(false);
  };
  // 다른 화면에서 ?tab=pay 처럼 탭을 골라 들어올 수 있다
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get('tab');
    if (t) {
      const sub = new URLSearchParams(window.location.search).get('sub');
      const alias: Record<string, TabKey> = {
        deal: sub === 'contract' ? 'pay' : 'estimate',
        site:
          (
            {
              memo: 'memo',
              photo: 'photo',
              inspect: 'check',
              week: 'week',
              punch: 'punch',
            } as Record<string, TabKey>
          )[sub ?? ''] ?? 'site',
        consult:
          sub === 'quote' ? 'quote' : sub === 'design' ? 'design' : 'consult',
        order: 'exp',
        // 옛 A/S 주소도 새 A/S 화면으로
        as: 'care',
      };
      if (alias[t]) setTab(alias[t]);
      else if (TABS.some((x) => x.key === t)) setTab(t as TabKey);
    }
  }, []);

  const reload = useCallback(() => {
    setFailed(false);
    api<PxDetail>('projx/' + id)
      .then(setPx)
      .catch(() => setFailed(true));
    api<Project>(`projects/${id}`)
      .then((x) => {
        setBlocked('');
        setP(x);
      })
      .catch((e: Error) => setBlocked(e.message));
  }, [id]);
  useEffect(reload, [reload]);

  const patch = async (body: Record<string, unknown>, msg = '저장했어요.') => {
    try {
      setP(await api<Project>(`projects/${id}`, { method: 'PATCH', body }));
      toast(msg);
      return true;
    } catch (e) {
      toast((e as Error).message);
      return false;
    }
  };

  if (!p) {
    return (
      <Card>
        {blocked ? (
          <Empty>
            <p>{blocked}</p>
            <Link href="/proj" className="btn" style={{ marginTop: 12 }}>
              현장 목록으로
            </Link>
          </Empty>
        ) : (
          <Empty>불러오는 중</Empty>
        )}
      </Card>
    );
  }

  const photo = d.site?.photos.find((x) => x.url && !x.hidden) ?? null;
  const completion = <CompletionButton projectId={p.id} canWrite={canWrite} onChanged={reload} />;
  const contract = can('con.amount') ? <ContractButton projectId={p.id} canWrite={canWrite} /> : null;
  const overview = (
    <button className="btn sm" onClick={() => pickTab(tab === 'info' ? 'sched' : 'info')}>
      {tab === 'info' ? '달력으로 돌아가기' : '진행 현황'}
      {tab !== 'info' && <Icon name="chevR" size={14} />}
    </button>
  );

  return (
    <div className="col lk-proj" style={{ gap: 16 }}>
      {px && px.id === p.id ? (
        <ProjectActions
          key={px.id + (px.situationMemo || '')}
          p={px}
          cfg={cfg}
          refresh={reload}
          tab={tab}
          onPay={() => pickTab('pay')}
          photo={tab === 'info' ? null : (photo?.url ?? null)}
          state={
            <StateBadge
              big
              state={px.state}
              labels={cfg.labels}
              disabled={!canWrite}
              onPick={async (state) => {
                try {
                  setPx(
                    await api<PxDetail>('projx/' + p.id, {
                      method: 'PATCH',
                      body: { state },
                    }),
                  );
                  reload();
                  toast('상태를 변경했어요.');
                } catch (e) {
                  toast((e as Error).message);
                }
              }}
            />
          }
          completion={completion}
          contract={contract}
          overview={overview}
        />
      ) : (
        // 현장 정보를 아직 못 받았을 때도 이름과 버튼은 보인다
        <header className="lk-ph">
          <ProjBack />
          <h1>{p.name}</h1>
          <span className="sm mut">
            {[p.manager ? `${p.manager.name} 담당` : '', p.startDate ? `${md(p.startDate)} ~ ${md(p.endDate)}` : ''].filter(Boolean).join(' · ')}
          </span>
          <span className="grow" />
          {overview}
          {contract}
          {completion}
        </header>
      )}
      {tab === 'info' && photo && <ProjectHero p={p} photo={photo} small={false} />}
      <ProjTabs
        active={active}
        tabs={cfg.tabs.order
          .filter((k) => k === active || !cfg.tabs.off.includes(k))
          .filter(
            (k) =>
              !!groups[k] &&
              !(k === 'chat' && (me?.access.chat ?? 'NONE') === 'NONE') &&
              !(k === 'settle' && !can('settle.tab')) &&
              !(k === 'spend' && !can('exp.view')) &&
              !(k === 'deal' && !can('est.view') && !can('con.billing')),
          )
          .map((k) => ({ key: k, label: groupName(k), lock: k === 'settle' }))}
        onPick={(k) => pickTab(k === 'deal' && !can('est.view') ? 'pay' : arranged(k, cfg.tabs)[0]!)}
        settings={
          canWrite && (
            <button type="button" className="btn ghost ic" aria-label="메뉴 설정" title="메뉴 설정" onClick={() => configure(true)}>
              <Icon name="settings" size={18} />
            </button>
          )
        }
      />
      {subTabs.length > 1 && (
        <div className="lk-bar lk-subtabs">
          {subTabs.map((k) => (
            <button
              key={k}
              className={tab === k ? 'btn on' : 'btn'}
              aria-pressed={tab === k}
              onClick={() => pickTab(k)}
            >
              {title(k)}
            </button>
          ))}
        </div>
      )}
      {settings && (
        <Settings
          initial={cfg.tabs}
          close={() => configure(false)}
          done={(tabs) => setCfg({ ...cfg, tabs })}
        />
      )}
      {[
        'consult',
        'quote',
        'site',
        'memo',
        'photo',
        'drive',
        'tools',
        'care',
      ].includes(tab) ? (
        !px || px.id !== id ? (
          <Card>
            {failed ? (
              <button className="btn" onClick={reload}>
                다시 불러오기
              </button>
            ) : (
              '불러오는 중'
            )}
          </Card>
        ) : tab === 'site' ? (
          <SiteLogTab p={px} canWrite={canWrite} />
        ) : tab === 'memo' ? (
          <MemoTab p={px} canWrite={canWrite} onChanged={reload} />
        ) : tab === 'photo' ? (
          <PhotoTab p={px} canWrite={canWrite} />
        ) : tab === 'care' ? (
          <AsTab p={px} canWrite={me?.access.as === 'WRITE'} />
        ) : tab === 'drive' ? (
          <DriveTab
            p={px}
            canWrite={canWrite}
            onTab={(k, sub) =>
              pickTab(
                sub === 'photo' ? 'photo' : k === 'site' ? 'site' : 'docs',
              )
            }
          />
        ) : tab === 'tools' ? (
          <ToolsTab
            p={px}
            canWrite={canWrite}
            cfg={cfg}
            onTab={() => pickTab('site')}
          />
        ) : (
          <ConsultTab
            key={tab}
            p={px}
            canWrite={canWrite}
            staff={cfg.staff}
            sub={tab === 'quote' ? 'quote' : 'log'}
            onChanged={reload}
          />
        )
      ) : tab === 'info' ? (
        editing ? (
          <InfoTab
            p={p}
            canWrite={canWrite}
            onCancel={() => setEditing(false)}
            onSave={async (b) => {
              if (await patch(b)) setEditing(false);
            }}
          />
        ) : (
          <ProjectOverview
            p={p}
            d={d}
            onTab={(k) => pickTab(k as TabKey)}
            onEdit={canWrite ? () => setEditing(true) : undefined}
          />
        )
      ) : tab === 'design' ? (
        p.leadId && me?.access.studio && me.access.studio !== 'NONE' ? (
          <DesignTab
            leadId={p.leadId}
            areaPyeong={p.areaPyeong}
            canWrite={me.access.studio === 'WRITE'}
          />
        ) : (
          <Card>연결된 상담과 3D 시안 권한이 필요해요.</Card>
        )
      ) : tab === 'estimate' ? (
        <div className="col">
          {me?.access.studio && me.access.studio !== 'NONE' ? (
            <EstimateTab
              leadId={p.leadId ?? null}
              projectId={p.id}
              contract={can('con.amount') ? <ContractButton projectId={p.id} canWrite={canWrite} /> : null}
              onMoved={() => pickTab('finish')}
              canWrite={me.access.studio === 'WRITE'}
              canSeeCost={me.user.canSeeCost}
              onChanged={reload}
            />
          ) : (
            <>
              {can('con.amount') && (
                <div className="lk-bar">
                  <ContractButton projectId={p.id} canWrite={canWrite} />
                </div>
              )}
              <Card>견적 권한이 필요해요.</Card>
            </>
          )}
        </div>
      ) : tab === 'pay' ? (
        <BillingTab
          // 계약 · 착공 · 준공일을 바꾸면 서버가 예정일을 다시 맞추니 새로 불러온다
          key={`${p.contractDate ?? ''}|${p.startDate ?? ''}|${p.endDate ?? ''}`}
          projectId={p.id}
          projectName={p.name}
          canWrite={canWrite && can('con.billing.edit')}
          onChanged={reload}
        />
      ) : tab === 'sched' && me?.access.sched && me.access.sched !== 'NONE' ? (
        <ProjectCalendar
          id={p.id}
          start={p.startDate?.slice(0, 10) ?? null}
          end={p.endDate?.slice(0, 10) ?? null}
          write={canWrite}
          changed={reload}
        />
      ) : tab === 'legacy' || tab === 'sched' ? (
        <ScheduleTab
          projectId={p.id}
          startDate={p.startDate}
          endDate={p.endDate}
          canWrite={canWrite}
          onChanged={reload}
        />
      ) : tab === 'ask' ? (
        <AskTab projectId={p.id} canWrite={canWrite} />
      ) : tab === 'chat' ? (
        (me?.access.chat ?? 'NONE') === 'NONE' ? (
          <Card>
            <Empty>채팅 권한이 있어야 볼 수 있어요.</Empty>
          </Card>
        ) : (
          <ProjectChat projectId={p.id} />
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
        <>
          <ClientItems projectId={p.id} />
          <ShareTab projectId={p.id} canWrite={canWrite} />
        </>
      ) : tab === 'finish' ? (
        <>
          <ClientItems projectId={p.id} />
          <FinishTab projectId={p.id} projectName={p.name} canWrite={canWrite} />
        </>
      ) : tab === 'log' ? (
        <SiteTab projectId={p.id} canWrite={canWrite} />
      ) : tab === 'list' ? (
        <ProjectChecklist projectId={p.id} />
      ) : tab === 'spend' || tab === 'settle' ? (
        me?.access.exp && me.access.exp !== 'NONE' ? (
          <SpendWork key={tab} mode={tab} projectId={p.id} />
        ) : (
          <Card>지출 권한이 필요해요.</Card>
        )
      ) : tab === 'exp' ? (
        can('exp.view') ? (
          <ExpensePanel projectId={p.id} />
        ) : (
          <OrderBoard projectId={p.id} version={0} onChanged={reload} />
        )
      ) : (
        <Card>
          <Empty>준비 중이에요.</Empty>
        </Card>
      )}
    </div>
  );
}

function InfoTab({
  p,
  canWrite,
  onSave,
  onCancel,
}: {
  p: Project;
  canWrite: boolean;
  onSave: (b: Record<string, unknown>) => Promise<void>;
  onCancel: () => void;
}) {
  const managers = useManagers();
  const can = useCan();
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
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) =>
    setF({ ...f, [k]: e.target.value });
  const save = () => {
    if (!f.name.trim()) return toast('현장 이름을 넣어 주세요.');
    let area: number | null;
    try {
      area = pyeongNum(f.areaPyeong);
    } catch (e) {
      return toast((e as Error).message);
    }
    return onSave({
      name: f.name,
      address: f.address,
      areaPyeong: area,
      contractAmount: num(f.contractAmount) ?? 0,
      contractDate: f.contractDate || null,
      startDate: f.startDate || null,
      endDate: f.endDate || null,
      managerId: f.managerId || null,
      memo: f.memo || null,
    });
  };
  const managerOptions = managers.length
    ? managers
    : p.manager
      ? [p.manager]
      : [];
  return (
    <Card>
      <div className="fg fg3">
        <div style={{ gridColumn: 'span 2' }}>
          <label>현장 이름</label>
          <input value={f.name} onChange={set('name')} disabled={!canWrite} />
        </div>
        <div>
          <label>평형</label>
          <input
            value={f.areaPyeong}
            onChange={set('areaPyeong')}
            disabled={!canWrite}
            inputMode="numeric"
          />
        </div>
        <div style={{ gridColumn: '1 / -1' }}>
          <label>현장 주소</label>
          <input
            value={f.address}
            onChange={set('address')}
            disabled={!canWrite}
          />
        </div>
        <div>
          <label>계약 금액 (원, VAT 포함)</label>
          <input
            value={can('con.amount') ? f.contractAmount : '볼 권한이 없어요'}
            onChange={(e) =>
              setF({ ...f, contractAmount: full(num(e.target.value)) })
            }
            disabled={!canWrite || !can('con.amount')}
            inputMode="numeric"
          />
        </div>
        <div>
          <label>계약일</label>
          <DateInput
            value={f.contractDate}
            onChange={set('contractDate')}
            disabled={!canWrite}
          />
        </div>
        <div>
          <label>현장 담당</label>
          <select
            value={f.managerId}
            onChange={set('managerId')}
            disabled={!canWrite}
          >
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
          <DateInput
            value={f.startDate}
            onChange={set('startDate')}
            disabled={!canWrite}
          />
        </div>
        <div>
          <label>준공 예정일</label>
          <DateInput
            value={f.endDate}
            onChange={set('endDate')}
            disabled={!canWrite}
          />
        </div>
        <div style={{ gridColumn: '1 / -1' }}>
          <label>현장 메모</label>
          <textarea
            rows={4}
            value={f.memo}
            onChange={set('memo')}
            disabled={!canWrite}
            placeholder="비밀번호 · 주차 · 관리사무소 연락처 · 공사 시간 제한 등"
          />
        </div>
      </div>
      {canWrite && (
        <div className="row" style={{ marginTop: 12 }}>
          <span className="grow" />
          <button className="btn" onClick={onCancel}>
            취소
          </button>
          <button className="btn acc" onClick={save}>
            저장
          </button>
        </div>
      )}
    </Card>
  );
}
