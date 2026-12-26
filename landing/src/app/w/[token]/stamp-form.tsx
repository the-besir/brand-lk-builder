'use client';

import { useEffect, useState, useTransition } from 'react';
import { stamp } from './actions';

const KEY = 'lk-worker';
const hm = (v: string) => new Date(Date.parse(v) + 9 * 3600_000).toISOString().slice(11, 16);
const input = { width: '100%', height: 52, padding: '0 16px', borderRadius: 12, border: '1px solid var(--line)', background: 'var(--white)', font: 'inherit', fontSize: 16, boxSizing: 'border-box' } as const;

/** 이름과 공정은 이 휴대폰에만 기억해 다음 날에는 누르기만 하면 된다 */
export function StampForm({ token }: { token: string }) {
  const [name, setName] = useState('');
  const [trade, setTrade] = useState('');
  const [done, setDone] = useState<{ act: 'in' | 'out'; at: string } | null>(null);
  const [err, setErr] = useState('');
  const [busy, start] = useTransition();
  useEffect(() => {
    try {
      const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as { name?: string; trade?: string };
      setName(v.name ?? '');
      setTrade(v.trade ?? '');
    } catch {
      /* 저장이 막힌 휴대폰에서는 매번 적는다 */
    }
  }, []);
  const go = (act: 'in' | 'out') => {
    setErr('');
    if (!name.trim()) return setErr('이름을 적어 주세요.');
    start(async () => {
      const r = await stamp(token, { name: name.trim(), trade: trade.trim() || undefined, act });
      if (!r.ok) return setErr(r.message);
      setDone({ act, at: r.at });
      try {
        localStorage.setItem(KEY, JSON.stringify({ name: name.trim(), trade: trade.trim() }));
      } catch {
        /* 기억만 못 할 뿐 출근은 남았다 */
      }
    });
  };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <label style={{ fontSize: 14, fontWeight: 500 }}>
        이름
        <input value={name} maxLength={30} autoComplete="name" onChange={(e) => (setName(e.target.value), setDone(null))} style={{ ...input, marginTop: 8 }} />
      </label>
      <label style={{ fontSize: 14, fontWeight: 500 }}>
        하는 일
        <input value={trade} maxLength={30} placeholder="예) 타일" onChange={(e) => setTrade(e.target.value)} style={{ ...input, marginTop: 8 }} />
      </label>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
        <button type="button" className="btn acc" disabled={busy} onClick={() => go('in')} style={{ minHeight: 64, fontSize: 18 }}>
          출근
        </button>
        <button type="button" className="btn" disabled={busy} onClick={() => go('out')} style={{ minHeight: 64, fontSize: 18 }}>
          퇴근
        </button>
      </div>
      <p role="status" style={{ margin: 0, minHeight: 24, fontSize: 15, lineHeight: '24px', color: err ? 'var(--red)' : undefined }}>
        {err || (done ? `${name.trim()} 님, ${hm(done.at)} ${done.act === 'in' ? '출근' : '퇴근'}으로 남겼어요.` : '')}
      </p>
      <p className="mut" style={{ margin: 0, fontSize: 13, lineHeight: 1.6 }}>
        이름과 시각은 이 현장의 출근 확인에만 써요. 잘못 눌렀으면 현장 담당자에게 말해 주세요.
      </p>
    </div>
  );
}
