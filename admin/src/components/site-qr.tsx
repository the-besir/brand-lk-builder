'use client';

import { useCallback, useEffect, useState } from 'react';
import { qrPath } from '@the-besir/shared';
import { Icon, toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { Confirm, Modal, copyText } from './projx-kit';
import { Switch } from './share-studio';

/** 출퇴근 QR: 켜고 끄기 · 붙일 QR 인쇄 · 작업자가 남긴 대기 기록을 확인해 출근부로 */

interface Stamp {
  id: string;
  date: string;
  name: string;
  trade: string | null;
  in: string | null;
  out: string | null;
}
interface Qr {
  on: boolean;
  label: string;
  url: string | null;
  portal: boolean;
  pending: Stamp[];
}
const hm = (v: string | null) => (v ? new Date(Date.parse(v) + 9 * 3600_000).toISOString().slice(11, 16) : '');
/** 5시간이 안 되면 반나절로 본다. 나간 시각이 없으면 하루 */
const guess = (s: Stamp) => (s.in && s.out && Date.parse(s.out) - Date.parse(s.in) < 5 * 3600_000 ? 0.5 : 1);

export function useSiteQr(projectId: string) {
  const [d, setD] = useState<Qr | null>(null);
  const load = useCallback(() => {
    api<Qr>(`projx/${projectId}/qr`)
      .then(setD)
      .catch(() => undefined);
  }, [projectId]);
  useEffect(load, [load]);
  return [d, setD] as const;
}

/** 확인을 기다리는 기록. 출근부와 QR 창이 같이 쓴다 */
export function QrPending({ projectId, d, canWrite, onChange }: { projectId: string; d: Qr; canWrite: boolean; onChange: (d: Qr) => void }) {
  const [units, setUnits] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const send = async (rows: { id: string; units: number }[]) => {
    setBusy(true);
    try {
      const r = await api<Qr & { failed: { why: string }[] }>(`projx/${projectId}/qr/confirm`, { body: { rows } });
      onChange(r);
      toast(r.failed.length ? `${r.failed.length}건은 넣지 못했어요. ${r.failed[0]!.why}` : rows[0]?.units ? `${rows.length}건을 출근부에 넣었어요.` : '대기에서 뺐어요.');
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  if (!d.pending.length) return null;
  const of = (s: Stamp) => units[s.id] ?? guess(s);
  return (
    <section className="lk-qr-wait" data-guard-skip>
      <div className="lk-bar">
        <h3 className="lk-sec">
          확인을 기다리는 출근 <span className="n">{d.pending.length}건</span>
        </h3>
        <span className="grow" />
        {canWrite && (
          <button className="btn sm on" disabled={busy} onClick={() => send(d.pending.slice(0, 300).map((s) => ({ id: s.id, units: of(s) })))}>
            모두 출근부에 넣기
          </button>
        )}
      </div>
      {d.pending.map((s) => (
        <div key={s.id} className="r">
          <span className="grow">
            <b>{s.name}</b>
            <small>
              {[`${Number(s.date.slice(5, 7))}월 ${Number(s.date.slice(8))}일`, s.trade, s.in ? `${hm(s.in)} 출근` : '출근 기록 없음', s.out && `${hm(s.out)} 퇴근`].filter(Boolean).join(' · ')}
            </small>
          </span>
          {canWrite && (
            <>
              <select data-guard-skip value={of(s)} aria-label={`${s.name} 공수`} onChange={(e) => setUnits({ ...units, [s.id]: Number(e.target.value) })}>
                {[0.5, 1, 1.5, 2].map((n) => (
                  <option key={n} value={n}>
                    {n}공수
                  </option>
                ))}
              </select>
              <button className="btn sm" disabled={busy} onClick={() => send([{ id: s.id, units: of(s) }])}>
                넣기
              </button>
              <button className="btn sm ghost" disabled={busy} aria-label={`${s.name} 기록 빼기`} onClick={() => send([{ id: s.id, units: 0 }])}>
                <Icon name="x" size={16} />
              </button>
            </>
          )}
        </div>
      ))}
    </section>
  );
}

export function QrDialog({ p, canWrite, onClose, onLabor }: { p: { id: string; name: string }; canWrite: boolean; onClose: () => void; onLabor?: () => void }) {
  const [d, setD] = useSiteQr(p.id);
  const [label, setLabel] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState(false);
  const save = async (body: object, msg: string) => {
    setBusy(true);
    try {
      setD(await api<Qr>(`projx/${p.id}/qr`, { method: 'PUT', body }));
      setLabel(null);
      toast(msg);
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const qr = d?.on && d.url ? qrPath(d.url) : null;
  const print = () => {
    if (!d || !qr) return;
    const w = window.open('', '_blank');
    if (!w) return toast('팝업이 막혀 있어요. 브라우저에서 허용해 주세요.');
    const safe = d.label.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);
    w.document.write(
      `<!doctype html><html lang="ko"><title>출퇴근 QR</title><style>@page{size:A4;margin:20mm}body{margin:0;font-family:Pretendard,'Apple SD Gothic Neo',sans-serif;text-align:center}h1{margin:24mm 0 4mm;font-size:40px}p{margin:0;font-size:22px;line-height:1.6}svg{width:120mm;height:120mm;margin:12mm 0}</style><h1>출근 · 퇴근 찍기</h1><p>${safe}</p><svg viewBox="0 0 ${qr.size} ${qr.size}" shape-rendering="crispEdges"><path d="${qr.d}"/></svg><p>휴대폰 카메라로 비추고<br>이름을 적은 뒤 출근 또는 퇴근을 눌러 주세요.</p></html>`,
    );
    w.document.close();
    setTimeout(() => w.print(), 300);
  };
  return (
    <Modal title="출퇴근 QR" onClose={onClose}>
      {!d ? (
        <p className="sm mut">불러오는 중…</p>
      ) : (
        <div className="lk-qr" data-guard-skip>
          <div className="ln">
            <span>
              <b>QR 켜기</b>
              <small>작업자가 앱 없이 휴대폰으로 찍어요. 남긴 기록은 여기서 확인해야 출근부에 들어가요.</small>
            </span>
            <Switch on={d.on} disabled={!canWrite || busy} label="출퇴근 QR 켜기" onChange={(on) => save({ on }, on ? 'QR 을 켰어요.' : 'QR 을 껐어요. 붙여 둔 QR 도 열리지 않아요.')} />
          </div>
          {!d.portal && <p className="note">손님 화면 주소가 아직 설정되지 않아 QR 을 만들 수 없어요. 관리자에게 알려 주세요.</p>}
          {qr && (
            <div className="card">
              <svg viewBox={`0 0 ${qr.size} ${qr.size}`} role="img" aria-label="출퇴근 QR" shapeRendering="crispEdges">
                <path d={qr.d} />
              </svg>
              <div className="col">
                <label htmlFor="qr-label">작업자에게 보일 현장 이름</label>
                <div className="lk-cs-add">
                  <input id="qr-label" data-guard-skip value={label ?? d.label} maxLength={40} disabled={!canWrite} onChange={(e) => setLabel(e.target.value)} />
                  {label !== null && label !== d.label && (
                    <button className="btn" disabled={busy} onClick={() => save({ label }, '이름을 바꿨어요.')}>
                      저장
                    </button>
                  )}
                </div>
                <small className="mut">누구나 볼 수 있으니 고객 이름은 넣지 마세요.</small>
                <div className="lk-bar">
                  <button className="btn acc" onClick={print}>
                    <Icon name="printer" size={16} />
                    A4 로 인쇄
                  </button>
                  <button className="btn" onClick={() => copyText(d.url!, '주소를 복사했어요.')}>
                    주소 복사
                  </button>
                  {canWrite && (
                    <button className="btn ghost" disabled={busy} onClick={() => setAsk(true)}>
                      새 QR 만들기
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
          <QrPending projectId={p.id} d={d} canWrite={canWrite} onChange={setD} />
          {d.on && !d.pending.length && <p className="sm mut">확인을 기다리는 기록이 없어요.</p>}
          {onLabor && (
            <button className="btn" style={{ alignSelf: 'flex-start' }} onClick={onLabor}>
              현장 출근부 열기
            </button>
          )}
        </div>
      )}
      {ask && <Confirm title="새 QR 을 만들까요?" body="현장에 붙여 둔 지금 QR 은 더 이상 열리지 않아요. 새로 인쇄해 바꿔 붙여 주세요." yes="새로 만들기" onClose={() => setAsk(false)} onYes={() => save({ regenerate: true }, '새 QR 을 만들었어요.')} />}
    </Modal>
  );
}
