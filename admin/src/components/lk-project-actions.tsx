'use client';
import { useEffect, useState, type ReactNode } from 'react';
import { api, useCan, useMe } from '@the-besir/web/client';
import Link from 'next/link';
import { Icon, toast } from '@the-besir/ui';
import { COPY_SITE_ITEMS, PROJX_COPY_DEFAULT, vatSplit } from '@the-besir/shared';
import {
  type PxDetail,
  type PxConfig,
  StaffPicker,
  Modal,
  copyText,
} from './projx-kit';
import { SiteLogDialog, ProjectPick, seeSite } from './projx-site';
import { LaborDialog } from './projx-site-labor';
import { CopyDialog } from './board-dialogs';
import { useBoardMeta } from './board-lib';
import { md, tel } from './interior';
import { HeadMenu, ProjBack, type HeadAct } from './proj-head';
import { Create } from './lk-work';
function ScheduleCopy({ id, close }: { id: string; close: () => void }) {
  const meta = useBoardMeta();
  return meta ? (
    <CopyDialog meta={meta} projectId={id} onClose={close} />
  ) : (
    <Modal title="일정 복사" onClose={close}>
      일정을 불러오는 중…
    </Modal>
  );
}
/** 현장 머리: 이름 줄(상태 · 자주 쓰는 일 · ⋯) + 정보 칸(고객 · 기간 · 메모 · 금액) */
export function ProjectActions({
  p,
  cfg,
  refresh,
  tab,
  onPay,
  photo,
  state,
  completion,
  contract,
  overview,
}: {
  p: PxDetail;
  cfg: PxConfig;
  refresh: () => void;
  tab: string;
  /** 계약 · 수금 탭으로 */
  onPay?: () => void;
  photo: string | null;
  /** 머리에 함께 놓는 버튼: 상태 · 준공 · 계약서 · 진행 현황 */
  state: ReactNode;
  completion: ReactNode;
  contract: ReactNode;
  overview: ReactNode;
}) {
  const { me } = useMe();
  const can = useCan();
  const seeAmount = can('con.amount');
  const seePay = can('con.billing');
  const [mode, open] = useState(''),
    [site, update] = useState(cfg.copy.site);
  // 휴대폰에서는 금액 · 현장 정보 · 메모를 접어 달력이 빨리 보이게 한다
  const [more, setMore] = useState(false);
  /** 현장 정보를 다 펼쳐 볼지 */
  const [full, setFull] = useState(false);
  const [memo, edit] = useState(p.situationMemo || '');
  const close = () => open('');
  // 휴대폰 맨 위 줄(top-header)이 현장 이름과 전환 버튼을 보여 준다
  useEffect(() => {
    seeSite(p.id);
    const show = () => open('switch');
    window.dispatchEvent(new CustomEvent('lk:site', { detail: p.name }));
    window.addEventListener('lk:site-switch', show);
    return () => {
      window.removeEventListener('lk:site-switch', show);
      window.dispatchEvent(new CustomEvent('lk:site', { detail: '' }));
    };
  }, [p.id, p.name]);
  const write = me?.access.proj === 'WRITE';
  async function patch(body: Record<string, unknown>) {
    try {
      await api('projx/' + p.id, { method: 'PATCH', body });
      refresh();
      close();
      toast('저장했어요.');
    } catch (e) {
      toast((e as Error).message);
    }
  }
  const fields = {
    address: p.address,
    area: p.areaText || (p.areaPyeong ? p.areaPyeong + '평' : ''),
    door: p.doorCode,
    manager: p.managers.map((m) => m.name).join(', '),
    info: p.siteInfo,
  };
  const text = [
    site.hello,
    p.name,
    ...COPY_SITE_ITEMS.filter(([k]) => site.show.includes(k) && fields[k]).map(
      ([k, label]) => label + ' ' + fields[k],
    ),
    site.bye,
  ]
    .filter(Boolean)
    .join('\n');
  const go = (r: { id: string }) =>
    location.assign('/proj/' + r.id + '?tab=' + encodeURIComponent(tab));
  const est = p.latestEstimate;
  const money = p.contractAmount
    ? { label: '계약 금액', total: p.contractAmount }
    : est?.total
      ? {
          label: `견적 ${est.version}차 · ${{ DRAFT: '작성 중', SENT: '보냄', CONTRACTED: '계약' }[est.status]}`,
          total: est.total,
        }
      : null;
  const plan = !money && p.expectedAmount ? p.expectedAmount : 0;
  const quote = p.contractAmount ? (p.estimate ?? est) : est;
  const people = [
    { name: p.customerName ?? '', phone: p.customerPhone ?? '' },
    ...p.extraCustomers,
  ].filter((c) => c.name || c.phone);
  const info = () =>
    copyText(
      text,
      fields.door && site.show.includes('door')
        ? '복사했어요. 출입번호도 들어 있으니 보낼 곳을 확인해 주세요.'
        : '현장 정보를 복사했어요.',
    );
  const seesSched = !!me?.access.sched && me.access.sched !== 'NONE';
  const acts: HeadAct[] = [
    ...(write ? [{ key: 'edit', icon: 'pen' as const, label: '현장 편집', phone: true, run: () => open('edit') }] : []),
    { key: 'switch', icon: 'repeat', label: '현장 전환', run: () => open('switch') },
    ...(write ? [{ key: 'staff', icon: 'users' as const, label: '담당자 변경', run: () => open('staff') }] : []),
    { key: 'labor', icon: 'checkbox', label: '현장 출근부', run: () => open('labor') },
    ...(seesSched ? [{ key: 'schedule', icon: 'cal' as const, label: '일정 복사', run: () => open('schedule') }] : []),
    { key: 'info', icon: 'copy', label: '현장 정보 복사', run: () => void info() },
    {
      key: 'copy',
      icon: 'settings',
      label: '복사할 내용 정하기',
      run: () => {
        update(cfg.copy.site);
        open('copy');
      },
    },
  ];
  const long = !!p.siteInfo && (p.siteInfo.length > 60 || p.siteInfo.includes('\n'));
  return (
    <>
      <header className="lk-ph has">
        <ProjBack />
        {photo && <img className="ph-img" src={photo} alt="" />}
        <h1>
          <button type="button" title="다른 현장으로 바꾸기" onClick={() => open('switch')}>
            <span>{p.name}</span>
            <Icon name="chevD" size={20} />
          </button>
        </h1>
        {state}
        <span className="grow" />
        {completion}
        {write && (
          <button className="btn" onClick={() => open('log')}>
            <Icon name="camera" size={16} />
            현장일지 작성
          </button>
        )}
        {write && (
          <button className="btn pc" onClick={() => open('edit')}>
            <Icon name="pen" size={16} />
            현장 편집
          </button>
        )}
        <HeadMenu acts={acts} label="현장 메뉴 더보기" />
      </header>
      <section className={`lk-px-info lk-ph-info ${more ? '' : 'less'}`}>
        <div className="line">
          <dl>
            <div>
              <dt>고객</dt>
              <dd>
                {people.length === 0 && <span className="mut">고객 미정</span>}
                {people.map((c, i) => (
                  <span key={i} className="cust">
                    {c.name || '이름 없음'}
                    {c.phone && (
                      <a className="btn sm" href={`tel:${c.phone.replace(/[^\d+]/g, '')}`} aria-label={`${c.name || '고객'} 전화 걸기`}>
                        <Icon name="tel" size={16} />
                        {tel(c.phone)}
                      </a>
                    )}
                  </span>
                ))}
              </dd>
            </div>
            {p.startDate && (
              <div>
                <dt>기간</dt>
                <dd>
                  {md(p.startDate)} ~ {md(p.endDate)}
                </dd>
              </div>
            )}
            {p.managers.length > 0 && (
              <div>
                <dt>담당</dt>
                <dd>{p.managers.map((m) => m.name).join(', ')}</dd>
              </div>
            )}
            {(fields.address || fields.area) && (
              <div>
                <dt>주소</dt>
                <dd>{[fields.address, fields.area].filter(Boolean).join(' · ')}</dd>
              </div>
            )}
            {p.doorCode && (
              <div>
                <dt>출입번호</dt>
                <dd>
                  <button className="btn sm" title="눌러서 복사" onClick={() => copyText(p.doorCode!, '출입번호를 복사했어요.')}>
                    {p.doorCode}
                    <Icon name="copy" size={14} />
                  </button>
                </dd>
              </div>
            )}
          </dl>
          {overview}
        </div>
        {p.siteInfo && (
          <div className="site">
            <span className="dt">현장 정보</span>
            <p className={full ? 'all' : ''}>{p.siteInfo}</p>
            {long && (
              <button type="button" className="btn sm" aria-expanded={full} onClick={() => setFull(!full)}>
                {full ? '접기' : '펼치기'}
              </button>
            )}
          </div>
        )}
        <button className="btn fold" aria-expanded={more} onClick={() => setMore(!more)}>
          {more ? '접기' : seeAmount ? '금액 · 현장 정보 · 메모' : '현장 정보 · 메모'}
          <Icon name="chevD" size={16} style={{ transform: more ? 'rotate(180deg)' : undefined }} />
        </button>
        <div className="line two">
          {write ? (
            <form
              className="memo"
              onSubmit={(e) => {
                e.preventDefault();
                void patch({ situationMemo: memo.trim() || null });
              }}
            >
              <input
                aria-label="상황 메모"
                placeholder="지금 상황을 한 줄로 남겨 주세요."
                value={memo}
                maxLength={200}
                onChange={(e) => edit(e.target.value)}
              />
              {memo.trim() !== (p.situationMemo || '') && <button className="btn on">저장</button>}
            </form>
          ) : (
            <span className="grow" />
          )}
          <div className="money">
            {!seeAmount ? (
              <span>계약 금액은 볼 권한이 있는 사람에게만 보여요.</span>
            ) : money ? (
              <span className="sum" title={`합계 ${money.total.toLocaleString('ko-KR')}원 (부가세 포함)`}>
                <span>{money.label}</span>
                <b>{vatSplit(money.total).supply.toLocaleString('ko-KR')}원</b>
                <small>부가세 별도 · 합계 {money.total.toLocaleString('ko-KR')}원</small>
              </span>
            ) : (
              <span className="sum">
                <span>{plan ? '예정 금액' : '아직 견적 · 계약 금액이 없어요.'}</span>
                {plan > 0 && <b>{plan.toLocaleString('ko-KR')}원</b>}
                {plan > 0 && <small>부가세 별도</small>}
              </span>
            )}
            {quote && money && can('est.view') && (
              <a className="btn sm" href={`/print/estimate/${quote.id}`} target="_blank" rel="noreferrer">
                견적서 보기
                <Icon name="ext" size={14} />
              </a>
            )}
            {contract}
            {onPay && seePay && (
              <button className="btn sm" onClick={onPay}>
                계약 · 수금
                <Icon name="chevR" size={14} />
              </button>
            )}
          </div>
        </div>
      </section>
      {mode === 'switch' && (
        <Modal title="현장 전환" onClose={close}>
          <ProjectPick value={p.id} onPick={go} />
          <Link className="btn" href="/proj">
            전체 목록 보기
          </Link>
        </Modal>
      )}
      {mode === 'edit' && <Create row={p} close={close} changed={refresh} />}
      {mode === 'staff' && (
        <StaffPicker
          staff={cfg.staff}
          value={p.managerIds}
          onDone={(managerIds) => patch({ managerIds })}
          onClose={close}
        />
      )}
      {mode === 'log' && (
        <SiteLogDialog
          p={p}
          onClose={close}
          onSaved={() => {
            close();
            refresh();
          }}
        />
      )}
      {mode === 'labor' && (
        <LaborDialog p={p} canWrite={write} onClose={close} />
      )}
      {mode === 'schedule' && <ScheduleCopy id={p.id} close={close} />}
      {mode === 'copy' && (
        <Modal title="현장 정보 복사" onClose={close}>
          <div className="col" style={{ gap: 12 }}>
            <textarea
              aria-label="인사말"
              maxLength={1000}
              value={site.hello}
              onChange={(e) => update({ ...site, hello: e.target.value })}
            />
            <div className="lk-bar">
              {COPY_SITE_ITEMS.map(([k, label]) => (
                <label key={k}>
                  <input
                    type="checkbox"
                    checked={site.show.includes(k)}
                    onChange={(e) =>
                      update({
                        ...site,
                        show: e.target.checked
                          ? [...site.show, k]
                          : site.show.filter((x) => x !== k),
                      })
                    }
                  />
                  {label}
                </label>
              ))}
            </div>
            <textarea
              aria-label="끝인사"
              maxLength={1000}
              value={site.bye}
              onChange={(e) => update({ ...site, bye: e.target.value })}
            />
            <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
              {text}
            </p>
            {fields.door && site.show.includes('door') && (
              <b>출입번호가 포함돼요. 공유할 대상을 확인해 주세요.</b>
            )}
            <div className="lk-bar">
              <button
                className="btn"
                onClick={() => update(PROJX_COPY_DEFAULT.site)}
              >
                처음 문구로
              </button>
              {write && (
                <button
                  className="btn"
                  onClick={async () => {
                    try {
                      await api('projx/config/copy', {
                        method: 'PUT',
                        body: { site },
                      });
                      toast('회사 기본 문구를 저장했어요.');
                      location.reload();
                    } catch (e) {
                      toast((e as Error).message);
                    }
                  }}
                >
                  회사 기본값으로 저장
                </button>
              )}
              <button
                className="btn acc"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(text);
                    toast('복사했어요.');
                    close();
                  } catch {
                    toast('클립보드 권한을 확인해 주세요.');
                  }
                }}
              >
                내용 복사
              </button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
