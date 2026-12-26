'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon, toast, type IconName } from '@the-besir/ui';
import { api, useMe } from '@the-besir/web/client';
import { CopyDialog } from './board-dialogs';
import { useBoardMeta } from './board-lib';
import { uploadProjectDoc, type Expense } from './interior';
import { CalcDialog } from './projx-calc';
import { ContractDialog } from './projx-contract-terms';
import { Modal, ymd, type PxConfig, type PxDetail } from './projx-kit';
import { NoticeDialog, noticeKey } from './project-notice';
import { LaborDialog } from './projx-site';
import { QrDialog } from './site-qr';

/** 편의기능: 자주 쓰는 도구 8가지와, 여기저기 흩어진 인쇄 문서를 한곳에 */

interface Official {
  key: string;
  label: string;
  state: string | null;
  tone: 'grn' | 'yel' | 'w';
  date: string | null;
  href: string;
}
type ToolKey = 'copy' | 'notice' | 'calc' | 'qr' | 'bundle' | 'contract';

export function ToolsTab({ p, canWrite, onTab }: { p: PxDetail; canWrite: boolean; cfg: PxConfig; onTab: (tab: string, sub?: string) => void }) {
  const { me } = useMe();
  const meta = useBoardMeta();
  const [open, setOpen] = useState<ToolKey | 'labor' | null>(null);
  const [official, setOfficial] = useState<Official[]>([]);
  const [orders, setOrders] = useState<Expense[]>([]);
  const canExp = (me?.access.exp ?? 'NONE') !== 'NONE';

  useEffect(() => {
    api<{ official: Official[] }>(`projects/${p.id}/docs`)
      .then((x) => setOfficial(x.official))
      .catch(() => undefined);
  }, [p.id]);
  useEffect(() => {
    if (!canExp) return;
    api<Expense[]>(`expenses?projectId=${p.id}`)
      .then((rows) => setOrders(rows.filter((e) => e.vendor).slice(0, 30)))
      .catch(() => undefined);
  }, [p.id, canExp]);

  const month = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 7);
  const tools: { key: string; icon: IconName; title: string; desc: string; act: string; href?: string; on?: () => void }[] = [
    { key: 'copy', icon: 'copy', title: '일정 복사', desc: '공정 일정을 글로 만들어 문자 · 메신저에 붙여 넣어요.', act: '글 만들기', on: () => setOpen('copy') },
    { key: 'notice', icon: 'bell', title: '입주민 안내문', desc: '공사 기간과 소음이 큰 날을 적어 엘리베이터에 붙일 안내문을 뽑아요.', act: '안내문 만들기', on: () => setOpen('notice') },
    { key: 'calc', icon: 'area', title: '자재 산출 계산기', desc: '타일 · 욕실 · 도배 · 바닥 · 페인트가 부자재까지 얼마나 필요한지 셈해요.', act: '계산하기', on: () => setOpen('calc') },
    { key: 'qr', icon: 'clock', title: '출퇴근 QR', desc: '현장에 붙여 두고 작업자가 찍어 출근을 남기는 QR 이에요.', act: 'QR 만들기', on: () => setOpen('qr') },
    { key: 'contract', icon: 'contract', title: '표준계약서 출력', desc: '대금 나누기를 확인하고, 이 현장에 맞게 조항과 붙임 문서를 정해 뽑아요.', act: '계약서 보기', on: () => setOpen('contract') },
    { key: 'receipt', icon: 'coin', title: '영수증', desc: '받은 돈 · 받을 돈을 골라 손님께 드릴 영수증을 뽑아요.', act: '영수증 열기', href: `/print/receipt/${p.id}` },
    { key: 'bundle', icon: 'printer', title: '현장 문서 묶어 PDF', desc: '계약서 · 견적 차수 · 공정표 · 안내문을 골라 한 번에 인쇄해요.', act: '문서 고르기', on: () => setOpen('bundle') },
    { key: 'book', icon: 'file', title: '프로젝트 자료집', desc: '정보 · 일정 · 마감재 · 수금 · 일지 · 사진 · A/S 를 한 권으로 묶어요.', act: '자료집 열기', href: `/print/book/${p.id}` },
  ];

  return (
    <div className="col lk-tl">
      <div className="lk-tl-grid">
        {tools.map((t) => {
          const inner = (
            <>
              <span className="ico">
                <Icon name={t.icon} size={20} />
              </span>
              <b>{t.title}</b>
              <p>{t.desc}</p>
              <span className="go">
                {t.act}
                <Icon name={t.href ? 'ext' : 'chevR'} size={16} />
              </span>
            </>
          );
          return t.href ? (
            <a key={t.key} className="lk-tl-card" href={t.href} target="_blank" rel="noreferrer">
              {inner}
            </a>
          ) : (
            <button key={t.key} className="lk-tl-card" onClick={t.on}>
              {inner}
            </button>
          );
        })}
      </div>

      <section className="lk-tl-docs">
        <h3 className="lk-sec">인쇄 문서 모음</h3>
        <p className="sm mut">열어서 &lsquo;인쇄 · PDF로 저장&rsquo;을 누르면 돼요. 이 현장에 해당하는 문서만 보여요.</p>
        <div className="lk-tl-links">
          {official.map((o) => (
            <DocLink key={o.key} href={o.href} label={o.label} sub={o.date ? ymd(o.date) : ''} tag={o.state} tone={o.tone} />
          ))}
          <DocLink href={`/print/receipt/${p.id}`} label="영수증" sub="받은 돈 기준" />
          <DocLink href={`/print/book/${p.id}`} label="프로젝트 자료집" sub="현장 한 권" />
          {orders.map((e) => (
            <DocLink key={e.id} href={`/print/order/${e.id}`} label={`발주서 · ${e.item}`} sub={[e.vendor?.name, e.date ? ymd(e.date) : ''].filter(Boolean).join(' · ')} />
          ))}
        </div>
        <h3 className="lk-sec">회사 전체 문서</h3>
        <div className="lk-tl-links">
          {(me?.access.fin ?? 'NONE') !== 'NONE' && <DocLink href={`/print/month/${month}`} label="월간 보고서" sub={`${month.replace('-', '년 ')}월`} />}
          {canExp && <DocLink href={`/print/vendor-pay/none?month=${month}`} label="협력업체 지급 명세서" sub="업체별 명세는 지급 화면에서 열어요" />}
        </div>
      </section>

      {open === 'copy' && meta && <CopyDialog meta={meta} projectId={p.id} onClose={() => setOpen(null)} />}
      {open === 'contract' && <ContractDialog projectId={p.id} canWrite={canWrite} onClose={() => setOpen(null)} onTab={() => (setOpen(null), onTab('pay'))} />}
      {open === 'notice' && <NoticeDialog projectId={p.id} onClose={() => setOpen(null)} />}
      {open === 'calc' && <CalcDialog p={p} onClose={() => setOpen(null)} />}
      {open === 'bundle' && <BundleDialog p={p} official={official} orders={orders} canWrite={canWrite} onClose={() => setOpen(null)} />}
      {open === 'qr' && (
        <QrDialog p={p} canWrite={canWrite} onClose={() => setOpen(null)} onLabor={() => setOpen('labor')} />
      )}
      {open === 'labor' && <LaborDialog p={p} canWrite={canWrite} onClose={() => setOpen(null)} />}
    </div>
  );
}

function DocLink({ href, label, sub, tag, tone }: { href: string; label: string; sub?: string; tag?: string | null; tone?: string }) {
  return (
    <a className="lk-tl-link" href={href} target="_blank" rel="noreferrer">
      <Icon name="printer" size={18} />
      <span className="grow">
        <b>{label}</b>
        {sub && <small>{sub}</small>}
      </span>
      {tag && <span className={`tag ${tone === 'w' ? '' : (tone ?? '')}`}>{tag}</span>}
      <Icon name="ext" size={16} />
    </a>
  );
}

/* ───────── ⑦ 현장 문서 묶어 PDF ───────── */

function BundleDialog({ p, official, orders, canWrite, onClose }: { p: PxDetail; official: Official[]; orders: Expense[]; canWrite: boolean; onClose: () => void }) {
  const [est, setEst] = useState<{ id: string; no: string; version: number }[]>([]);
  const [busy, setBusy] = useState('');
  // 안내문은 이 브라우저에서 만든 것이 있어야 열린다
  const [noticed] = useState(() => !!localStorage.getItem(noticeKey(p.id)));
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => {
    api<{ estimates: { id: string; no: string; version: number }[] }>(`projects/${p.id}/share/extra`)
      .then((x) => setEst(x.estimates))
      .catch(() => undefined);
  }, [p.id]);
  const items = useMemo(() => {
    const all: { key: string; label: string; href: string; sub?: string | null; off?: boolean }[] = [
      ...official.map((o) => ({ key: o.key, label: o.label, href: o.href, sub: o.state })),
      ...est.map((e) => ({ key: `est${e.id}`, label: `견적서 ${e.version}차`, href: `/print/estimate/${e.id}`, sub: e.no })),
      { key: 'contract', label: '공사 계약서', href: `/print/contract/${p.id}` },
      { key: 'schedule', label: '공정표', href: `/print/schedule/${p.id}` },
      { key: 'notice', label: '입주민 안내문', href: `/print/notice/${p.id}`, off: !noticed, sub: noticed ? null : '안내문을 먼저 만들어 주세요' },
      { key: 'finish', label: '마감재 확인서', href: `/print/finish/${p.id}` },
      { key: 'receipt', label: '영수증', href: `/print/receipt/${p.id}` },
      { key: 'book', label: '프로젝트 자료집', href: `/print/book/${p.id}` },
      ...orders.map((e) => ({ key: e.id, label: `발주서 · ${e.item}`, href: `/print/order/${e.id}`, sub: e.vendor?.name })),
    ];
    return all.filter((x, i) => all.findIndex((y) => y.href === x.href) === i);
  }, [official, est, orders, p.id, noticed]);
  const [sel, setSel] = useState<string[]>(() => official.filter((o) => o.tone === 'grn').map((o) => o.href));
  const go = () => {
    if (!sel.length) return toast('묶을 문서를 골라 주세요.');
    window.open(`/print/bundle/${p.id}?docs=${encodeURIComponent(sel.join(','))}`, '_blank');
  };
  const keep = async (f: File) => {
    setBusy('올리는 중');
    try {
      await api(`projx/${p.id}/drive`, { body: { fileId: await uploadProjectDoc(f), folder: '계약·스펙', title: f.name.replace(/\.[^.]+$/, '').slice(0, 100) || '문서 묶음' } });
      toast("드라이브 '계약·스펙' 칸에 넣었어요.");
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy('');
    }
  };
  return (
    <Modal
      title="현장 문서 묶어 PDF"
      onClose={onClose}
      foot={
        <>
          <span className="sm mut">{sel.length}개 고름</span>
          <button className="btn acc" onClick={go}>
            <Icon name="printer" size={16} />
            묶어서 열기
          </button>
        </>
      }
    >
      <p className="sm mut">고른 차례대로 이어 붙여요. 인쇄 창에서 &lsquo;PDF로 저장&rsquo;을 고르면 파일 하나로 받아져요. 한 번에 12개까지예요.</p>
      <div className="lk-tl-pick" data-guard-skip>
        {items.map((i) => {
          const at = sel.indexOf(i.href);
          return (
            <div key={i.key}>
              <label>
                <input type="checkbox" checked={at >= 0} disabled={i.off || (at < 0 && sel.length >= 12)} onChange={() => setSel((v) => (at >= 0 ? v.filter((x) => x !== i.href) : [...v, i.href]))} />
                <b>{i.label}</b>
                {i.sub && <span className="sm mut">{i.sub}</span>}
                {at >= 0 && <span className="tag">{at + 1}번째</span>}
              </label>
              {!i.off && (
                <a className="btn xs ghost" href={i.href} target="_blank" rel="noreferrer">
                  따로 열기
                </a>
              )}
            </div>
          );
        })}
      </div>
      {canWrite && (
        <div className="lk-bar" style={{ marginTop: 12 }} data-guard-skip>
          <span className="sm mut grow">저장한 PDF 를 이 현장 드라이브에도 넣어 둘 수 있어요.</span>
          <button className="btn sm" disabled={!!busy} onClick={() => file.current?.click()}>
            <Icon name="upload" size={16} />
            {busy || '드라이브에 넣기'}
          </button>
          <input ref={file} type="file" hidden accept="application/pdf" onChange={(e) => (e.target.files?.[0] && void keep(e.target.files[0]), (e.target.value = ''))} />
        </div>
      )}
    </Modal>
  );
}
