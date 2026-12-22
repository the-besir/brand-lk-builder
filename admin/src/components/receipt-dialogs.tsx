'use client';

import { useRef, useState } from 'react';
import { RECEIPT_STATES, RECEIPT_STATE_KEYS, type ReceiptStateKey } from '@the-besir/shared';
import { toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { md, uploadDoc, type Expense } from './interior';

const q = (n: number) => String(+n.toFixed(2));

/** 받을 줄: 견적으로 만든 발주는 그 줄, 아니면 품목 하나 */
function orderedLines(e: Expense) {
  return e.lines?.length ? e.lines.map((l) => ({ ref: l.ref, name: l.name, spec: l.spec, unit: l.unit, qty: l.qty })) : [{ ref: 'item', name: e.item, spec: null, unit: '식', qty: 1 }];
}

/** 입고 문제 요약 "타일 부족 2박스 · 줄눈 파손 1박스" */
export function receiptSummary(e: Expense) {
  return (e.receipt?.lines ?? [])
    .filter((l) => l.state !== 'OK')
    .map((l) => `${l.name} ${RECEIPT_STATES[l.state]} ${q(l.ordered - l.qty)}${l.unit}`)
    .join(' · ');
}

/**
 * 입고 확인 (현장에서 휴대폰으로). 줄마다 '정상으로 받은 수량'과 문제를 적고 사진을 남긴다.
 * 모자라면 부족으로 저장되고, 문제가 있으면 발주 · 지출 담당에게 알림이 간다.
 */
export function ReceiveDialog({ e, onClose, onDone }: { e: Expense; onClose: () => void; onDone: () => void }) {
  const lines = orderedLines(e);
  const prev = new Map((e.receipt?.lines ?? []).map((l) => [l.ref, l]));
  const [rows, setRows] = useState(() =>
    lines.map((l) => {
      const p = prev.get(l.ref);
      return { ref: l.ref, qty: q(p ? p.qty : l.qty), state: (p?.state ?? 'OK') as ReceiptStateKey, note: p?.note ?? '' };
    }),
  );
  const [note, setNote] = useState('');
  const [photos, setPhotos] = useState<File[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const set = (i: number, p: Partial<(typeof rows)[number]>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...p } : r)));
  const allOk = () => setRows(lines.map((l) => ({ ref: l.ref, qty: q(l.qty), state: 'OK' as ReceiptStateKey, note: '' })));
  const issues = rows.filter((r, i) => r.state !== 'OK' || Number(r.qty) < lines[i].qty).length;

  const save = async () => {
    for (const [i, r] of rows.entries()) {
      const n = Number(r.qty);
      if (r.qty === '' || !Number.isFinite(n) || n < 0) return toast(`${lines[i].name} 받은 수량을 적어 주세요.`);
      if (r.state !== 'OK' && n >= lines[i].qty) return toast(`${lines[i].name}: ${RECEIPT_STATES[r.state]}이면 정상으로 받은 수량을 발주 수량보다 적게 적어 주세요.`);
    }
    try {
      const files: { fileId: string; kind: string }[] = [];
      for (const f of photos) {
        setBusy(`사진 올리는 중 ${files.length + 1}/${photos.length}`);
        files.push({ fileId: await uploadDoc(f), kind: f.type === 'application/pdf' ? '거래명세서' : '입고 사진' });
      }
      setBusy('저장 중…');
      const r = await api<{ issue: boolean }>(`expenses/${e.id}/receive`, {
        method: 'POST',
        body: { lines: rows.map((x) => ({ ref: x.ref, qty: Number(x.qty), state: x.state, note: x.note.trim() || undefined })), note: note.trim() || undefined, files },
      });
      toast(r.issue ? '입고 문제로 남기고 담당자에게 알렸어요.' : '입고 확인했어요.');
      onDone();
    } catch (err) {
      toast((err as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="modal show" style={{ zIndex: 150, paddingTop: 72 }} onMouseDown={(ev) => ev.target === ev.currentTarget && onClose()}>
      <div className="box col" style={{ gap: 10, width: 'min(680px, 96vw)', maxHeight: 'calc(100vh - 110px)', overflow: 'auto' }}>
        <div className="row" style={{ gap: 8 }}>
          <h2 style={{ margin: 0 }}>입고 확인</h2>
          <span className="grow" />
          <button className="btn sm ghost" onClick={onClose}>
            닫기
          </button>
        </div>
        <div className="sm mut">
          {e.project.name} · {e.vendor?.name ?? '업체 없음'} · {e.item}
          {e.needBy ? ` · 필요한 날 ${md(e.needBy)}` : ''}
        </div>
        <div className="row" style={{ gap: 8 }}>
          <span className="xs mut grow">수량은 &lsquo;정상으로 받은 수량&rsquo;이에요. 모자라거나 깨진 만큼 빼고 적어 주세요.</span>
          <button className="btn sm" onClick={allOk}>
            모두 정상
          </button>
        </div>
        {lines.map((l, i) => {
          const r = rows[i];
          const short = r.state === 'OK' && r.qty !== '' && Number(r.qty) < l.qty;
          return (
            <div key={l.ref} className="card col" style={{ gap: 6, padding: 12 }}>
              <div className="row" style={{ gap: 8 }}>
                <span className="b grow">
                  {l.name} {l.spec && <span className="xs mut">{l.spec}</span>}
                </span>
                <span className="xs mut">
                  발주 {q(l.qty)}
                  {l.unit}
                </span>
              </div>
              <div className="row wrap" style={{ gap: 6 }}>
                <input
                  inputMode="decimal"
                  value={r.qty}
                  onChange={(ev) => set(i, { qty: ev.target.value.replace(/[^0-9.]/g, '') })}
                  style={{ width: 90, textAlign: 'right' }}
                  aria-label="받은 수량"
                />
                <span className="sm mut">{l.unit}</span>
                <div className="seg">
                  {RECEIPT_STATE_KEYS.map((k) => (
                    <button key={k} className={r.state === k ? 'on' : ''} onClick={() => set(i, { state: k })}>
                      {RECEIPT_STATES[k]}
                    </button>
                  ))}
                </div>
                {short && <span className="tag yel">부족 {q(l.qty - Number(r.qty))}</span>}
              </div>
              {(r.state !== 'OK' || short || r.note) && (
                <input value={r.note} maxLength={200} onChange={(ev) => set(i, { note: ev.target.value })} placeholder="무엇이 어땠는지 (예: 모서리 깨짐 3장)" />
              )}
            </div>
          );
        })}
        <textarea value={note} maxLength={1000} rows={2} onChange={(ev) => setNote(ev.target.value)} placeholder="메모 (받은 사람 · 보관 위치 등)" />
        <div className="row wrap" style={{ gap: 8 }}>
          <input
            ref={input}
            type="file"
            accept="image/*,application/pdf"
            multiple
            capture="environment"
            hidden
            onChange={(ev) => {
              setPhotos((ps) => [...ps, ...[...(ev.target.files ?? [])]].slice(0, 10));
              ev.target.value = '';
            }}
          />
          <button className="btn sm" onClick={() => input.current?.click()}>
            사진 · 거래명세서 찍기
          </button>
          {photos.map((p, i) => (
            <span key={i} className="tag">
              {p.name.slice(0, 18)}{' '}
              <button className="btn sm ghost" style={{ padding: 0, minHeight: 0 }} onClick={() => setPhotos((ps) => ps.filter((_, j) => j !== i))}>
                ×
              </button>
            </span>
          ))}
        </div>
        <div className="row" style={{ gap: 8 }}>
          <span className={`sm ${issues ? 'red' : 'mut'}`}>{issues ? `문제 ${issues}줄 · 담당자에게 알림이 가요` : '모두 정상'}</span>
          <span className="grow" />
          <button className="btn ghost" onClick={onClose}>
            닫기
          </button>
          <button className="btn acc" disabled={!!busy} onClick={save}>
            {busy ?? '입고 확인 저장'}
          </button>
        </div>
      </div>
    </div>
  );
}

/** 입고 문제 처리: 모자란 만큼 재요청(금액 0원)을 만들거나, 메모만 남기고 닫는다 */
export function ResolveDialog({ e, onClose, onDone }: { e: Expense; onClose: () => void; onDone: () => void }) {
  const [reorder, setReorder] = useState(true);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const bad = (e.receipt?.lines ?? []).filter((l) => l.state !== 'OK');
  const save = async () => {
    if (!reorder && !note.trim()) return toast('재요청을 안 만들면 어떻게 처리했는지 적어 주세요.');
    setBusy(true);
    try {
      await api(`expenses/${e.id}/receive/resolve`, { method: 'POST', body: { reorder, note: note.trim() || undefined } });
      toast(reorder ? '재요청을 만들고 문제를 닫았어요.' : '문제를 닫았어요.');
      onDone();
    } catch (err) {
      toast((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="modal show" style={{ zIndex: 150, paddingTop: 72 }} onMouseDown={(ev) => ev.target === ev.currentTarget && onClose()}>
      <div className="box col" style={{ gap: 10, width: 'min(560px, 96vw)' }}>
        <h2 style={{ margin: 0 }}>입고 문제 처리</h2>
        <div className="sm mut">
          {e.project.name} · {e.vendor?.name ?? '업체 없음'} · {e.item}
          {e.receipt && ` · ${md(e.receipt.at)} ${e.receipt.byName} 확인`}
        </div>
        <table className="sm">
          <tbody>
            {bad.map((l) => (
              <tr key={l.ref}>
                <td>{l.name}</td>
                <td>
                  <span className="tag red">{RECEIPT_STATES[l.state]}</span>
                </td>
                <td style={{ textAlign: 'right' }}>
                  {q(l.ordered - l.qty)}
                  {l.unit} 모자람
                </td>
                <td className="xs mut" style={{ whiteSpace: 'normal' }}>
                  {l.note}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <label className="sm" style={{ display: 'flex', flexDirection: 'row', flexWrap: 'nowrap', alignItems: 'flex-start', gap: 8, margin: 0, color: 'var(--ink)' }}>
          <input type="checkbox" style={{ width: 'auto', margin: '3px 0 0', flex: 'none' }} checked={reorder} onChange={(ev) => setReorder(ev.target.checked)} />
          <span>모자란 만큼 같은 업체에 재요청 만들기 (금액 0원, 교체 · 추가 납품)</span>
        </label>
        <input value={note} maxLength={500} onChange={(ev) => setNote(ev.target.value)} placeholder={reorder ? '메모 (예: 업체 내일 오전 추가 납품)' : '어떻게 처리했는지 (예: 반품하고 금액 차감)'} />
        <div className="row" style={{ gap: 8 }}>
          <span className="grow" />
          <button className="btn ghost" onClick={onClose}>
            닫기
          </button>
          <button className="btn acc" disabled={busy} onClick={save}>
            {reorder ? '재요청 만들고 닫기' : '문제 닫기'}
          </button>
        </div>
      </div>
    </div>
  );
}
