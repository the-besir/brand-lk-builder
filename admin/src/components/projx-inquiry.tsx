'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { INQUIRY_CHANNELS, INQUIRY_FIELDS, LEAD_STATUS, type InquiryFormConfig, type InquiryNeed, type LeadStatusKey } from '@the-besir/shared';
import { Empty, Icon, toast } from '@the-besir/ui';
import { api, useMe } from '@the-besir/web/client';
import { PORTAL_URL } from './interior';
import { Modal, ago, copyText } from './projx-kit';

/** 프로젝트 화면의 견적 문의 탭: 공개 문의 폼으로 들어온 접수, 폼 주소, 통계, 폼 설정 */

interface Recent {
  recent: { id: string; at: string; channel: string | null; lead: { id: string; name: string; status: LeadStatusKey } }[];
  month: Record<string, number>;
}
interface Stats {
  months: { month: string; n: number }[];
  channels: { name: string; n: number; won: number }[];
}

export function InquiryTab() {
  const { me } = useMe();
  const [r, setR] = useState<Recent | null>(null);
  const [open, setOpen] = useState<'stats' | 'form' | null>(null);
  const load = useCallback(() => {
    api<Recent>('inquiry/recent')
      .then(setR)
      .catch((e: Error) => toast(e.message));
  }, []);
  useEffect(load, [load]);
  const url = `${PORTAL_URL}/inquiry?ch=home`;
  const n = Object.values(r?.month ?? {}).reduce((a, x) => a + x, 0);
  return (
    <div className="lk-px">
      <div className="lk-bar">
        <h3 className="lk-sec">
          받은 문의 <span className="n">{r ? `이번 달 ${n}건` : ''}</span>
        </h3>
        <span className="grow" />
        <button className="btn" onClick={() => setOpen('stats')}>
          통계
        </button>
        {me?.access.chan === 'WRITE' && (
          <button className="btn" onClick={() => setOpen('form')}>
            <Icon name="settings" size={16} />
            문의 폼 설정
          </button>
        )}
      </div>
      <div className="lk-px-url">
        <div className="grow">
          <b>우리 회사 문의 주소</b>
          <span>{url}</span>
        </div>
        <a className="btn" href={url} target="_blank" rel="noreferrer">
          열어 보기
        </a>
        <button className="btn acc" onClick={() => copyText(url, '문의 주소를 복사했어요.')}>
          <Icon name="copy" size={16} />
          주소 복사
        </button>
      </div>
      {!r ? (
        <Empty>불러오는 중…</Empty>
      ) : r.recent.length === 0 ? (
        <Empty>아직 들어온 문의가 없어요. 주소를 홈페이지나 블로그에 걸어 두면 여기로 모여요.</Empty>
      ) : (
        <div className="lk-px-grid">
          {r.recent.map((e) => (
            <article key={e.id} className="lk-px-card">
              <div className="hd">
                <Link href={`/lead?open=${e.lead.id}`}>{e.lead.name}</Link>
                <span className="tag">{LEAD_STATUS[e.lead.status] ?? e.lead.status}</span>
              </div>
              <p>
                {e.channel ?? '홈페이지'} · {ago(e.at)}
              </p>
            </article>
          ))}
        </div>
      )}
      {open === 'stats' && <StatsDialog onClose={() => setOpen(null)} />}
      {open === 'form' && <FormDialog onClose={() => setOpen(null)} />}
    </div>
  );
}

function StatsDialog({ onClose }: { onClose: () => void }) {
  const [s, setS] = useState<Stats | null>(null);
  useEffect(() => {
    api<Stats>('inquiry/stats')
      .then(setS)
      .catch((e: Error) => toast(e.message));
  }, []);
  const max = Math.max(1, ...(s?.months.map((m) => m.n) ?? []));
  return (
    <Modal title="문의 통계" onClose={onClose}>
      {!s ? (
        <p className="sm mut">불러오는 중…</p>
      ) : (
        <>
          <h3 className="lk-sec">달마다 받은 문의</h3>
          <div className="lk-px-bars">
            {s.months.map((m) => (
              <div key={m.month}>
                <b>{m.n}</b>
                <i style={{ height: `${Math.max(4, (m.n / max) * 96)}px` }} />
                <span>{Number(m.month.slice(5))}월</span>
              </div>
            ))}
          </div>
          <h3 className="lk-sec">들어온 곳 (최근 6달)</h3>
          {s.channels.length === 0 && <p className="sm mut">아직 받은 문의가 없어요.</p>}
          <div className="lk-px-ch">
            {s.channels.map((c) => (
              <div key={c.name}>
                <span className="grow">{c.name || INQUIRY_CHANNELS.home}</span>
                <b>{c.n}건</b>
                <span className="mut">계약 {c.won}명</span>
              </div>
            ))}
          </div>
        </>
      )}
    </Modal>
  );
}

/** 문의 폼 설정 창 (프로젝트 > 견적 문의, 문의 폼 메뉴에서 같이 쓴다) */
export function FormDialog({ onClose }: { onClose: () => void }) {
  const [v, setV] = useState<InquiryFormConfig | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api<InquiryFormConfig>('inquiry/form')
      .then(setV)
      .catch((e: Error) => toast(e.message));
  }, []);
  const save = async () => {
    if (!v?.title.trim()) return toast('제목을 적어 주세요.');
    setBusy(true);
    try {
      await api('inquiry/form', { method: 'PUT', body: v });
      toast('문의 폼에 바로 반영했어요.');
      onClose();
    } catch (e) {
      toast((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <Modal
      title="문의 폼 설정"
      onClose={onClose}
      foot={
        <button className="btn acc" disabled={busy || !v} onClick={save}>
          저장
        </button>
      }
    >
      {!v ? (
        <p className="sm mut">불러오는 중…</p>
      ) : (
        <div className="fg">
          <label className="lk-px-check">
            <input type="checkbox" checked={v.open} onChange={(e) => setV({ ...v, open: e.target.checked })} />
            문의 받기
          </label>
          <div>
            <label htmlFor="iq-title">제목</label>
            <input id="iq-title" value={v.title} maxLength={30} onChange={(e) => setV({ ...v, title: e.target.value })} />
          </div>
          <div>
            <label htmlFor="iq-sub">안내 글</label>
            <input id="iq-sub" value={v.sub} maxLength={100} onChange={(e) => setV({ ...v, sub: e.target.value })} />
          </div>
          <div>
            <label htmlFor="iq-done">보낸 뒤 보이는 글</label>
            <input id="iq-done" value={v.done} maxLength={200} onChange={(e) => setV({ ...v, done: e.target.value })} />
          </div>
          <div>
            <label>받을 내용</label>
            <p className="sm mut">이름 · 연락처 · 개인정보 동의는 늘 받아요.</p>
            {INQUIRY_FIELDS.map(([k, l]) => (
              <div key={k} className="lk-px-need">
                <span className="grow">{l}</span>
                <div className="seg" role="radiogroup" aria-label={l}>
                  {(
                    [
                      ['off', '안 받기'],
                      ['on', '선택'],
                      ['must', '필수'],
                    ] as [InquiryNeed, string][]
                  ).map(([n, t]) => (
                    <button key={n} type="button" role="radio" aria-checked={v.fields[k] === n} className={v.fields[k] === n ? 'on' : ''} onClick={() => setV({ ...v, fields: { ...v.fields, [k]: n } })}>
                      {t}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </Modal>
  );
}
