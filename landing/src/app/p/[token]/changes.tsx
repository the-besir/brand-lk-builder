'use client';

import { useState, useTransition } from 'react';
import { signChange } from './actions';
import { SignPad } from './contract';
import type { ShareChange } from './data';

const n = (v: number) => `${v < 0 ? '−' : ''}${Math.abs(v).toLocaleString('ko-KR')}`;
const kst = (v: string) => new Date(v).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

/** 변경 · 추가 공사: 동의 대기 건은 읽고 서명, 합의된 건은 기록 */
export function ChangesSection({ token, c, customerName }: { token: string; c: { needsPhone: boolean; orders: ShareChange[] }; customerName: string | null }) {
  const sum = c.orders.filter((o) => o.status === 'APPROVED').reduce((a, o) => a + o.total, 0);
  return (
    <section id="changes" className="card" style={{ padding: 18, scrollMarginTop: 60 }}>
      <div className="cl-head">
        <h2>변경 · 추가 공사</h2>
        {sum !== 0 && <span className="mut" style={{ fontSize: 13 }}>합의된 변경 <span className="nb">{sum > 0 ? '+' : ''}{n(sum)}원</span></span>}
      </div>
      <p className="mut" style={{ fontSize: 13, margin: '0 0 12px' }}>공사 중 늘거나 빠진 공사예요. 동의하시면 계약 금액과 결제 일정에 반영돼요.</p>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {c.orders.map((o) => (
          <ChangeCard key={o.id} token={token} o={o} needsPhone={c.needsPhone} customerName={customerName} />
        ))}
      </div>
    </section>
  );
}

function ChangeCard({ token, o, needsPhone, customerName }: { token: string; o: ShareChange; needsPhone: boolean; customerName: string | null }) {
  const req = o.status === 'REQUESTED';
  const [name, setName] = useState(customerName ?? '');
  const [phone4, setPhone4] = useState('');
  const [agree, setAgree] = useState(false);
  const [sig, setSig] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const [pending, start] = useTransition();

  const submit = () => {
    setErr('');
    if (!agree) return setErr('변경 내용을 읽고 동의에 표시해 주세요.');
    if (!name.trim()) return setErr('이름을 적어 주세요.');
    if (needsPhone && !/^\d{4}$/.test(phone4)) return setErr('휴대폰 번호 뒤 4자리를 적어 주세요.');
    if (!sig) return setErr('서명 칸에 서명해 주세요.');
    start(async () => {
      const r = await signChange(token, o.id, { name: name.trim(), phone4: needsPhone ? phone4 : undefined, agree, signature: sig });
      if (!r.ok) setErr(r.message);
    });
  };

  return (
    <div style={{ border: `1px solid ${req ? 'var(--red)' : 'var(--line)'}`, borderRadius: 12, padding: 14 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: '4px 8px' }}>
        <span className="mut" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>
          변경 {o.seq}
        </span>
        <b style={{ fontSize: 15, flex: '1 1 120px', minWidth: 0 }}>{o.title}</b>
        <span style={{ fontSize: 13, fontWeight: 600, whiteSpace: 'nowrap', color: req ? 'var(--red)' : 'var(--acc)' }}>{req ? '동의를 기다려요' : '합의 완료'}</span>
      </div>
      {o.reason && <div style={{ fontSize: 13, marginTop: 4 }}>사유: {o.reason}</div>}
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, marginTop: 10 }}>
        <tbody>
          {o.items.map((it, k) => (
            <tr key={k} style={{ borderTop: '1px solid var(--line)' }}>
              <td style={{ padding: '6px 0' }}>
                {it.name}
                {it.spec && <span className="mut"> · {it.spec}</span>}
                <div className="mut" style={{ fontSize: 12 }}>
                  <span className="nb">{it.qty} {it.unit}</span> × <span className="nb">{n(it.price)}원</span>
                </div>
              </td>
              <td style={{ padding: '6px 0 6px 10px', textAlign: 'right', whiteSpace: 'nowrap' }}>{n(Math.round(it.qty * it.price))}원</td>
            </tr>
          ))}
          <tr style={{ borderTop: '1px solid var(--line)' }}>
            <td className="mut" style={{ padding: '6px 0' }}>
              공급가 {n(o.supply)} <span className="nb">· 부가세 {n(o.vat)}</span>
            </td>
            <td style={{ padding: '6px 0 6px 10px', textAlign: 'right', fontWeight: 600, fontSize: 15, whiteSpace: 'nowrap' }}>
              {o.total > 0 ? '+' : ''}
              {n(o.total)}원
            </td>
          </tr>
        </tbody>
      </table>

      {!req && (
        <div className="mut" style={{ fontSize: 12, marginTop: 6, display: 'flex', alignItems: 'center', gap: 10 }}>
          {o.signImage && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={o.signImage} alt="서명" style={{ width: 90, height: 'auto', border: '1px solid var(--line)', borderRadius: 12, background: '#fff' }} />
          )}
          <span>
            {o.approvedVia === 'CUSTOMER' ? `${o.signerName}님 서명` : '담당자와 협의해 합의'} · {o.approvedAt ? kst(o.approvedAt) : ''}
          </span>
        </div>
      )}

      {req && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 12 }}>
          <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 14 }}>
            <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} style={{ width: 20, height: 20, flex: 'none', marginTop: 2 }} />
            위 변경 내용과 금액({o.total > 0 ? '+' : ''}
            {n(o.total)}원, 부가세 포함)에 동의하여 전자 서명합니다.
          </label>
          <div style={{ display: 'flex', gap: 8 }}>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="이름" maxLength={30} style={{ flex: 1 }} />
            {needsPhone && (
              <input value={phone4} onChange={(e) => setPhone4(e.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="휴대폰 뒤 4자리" inputMode="numeric" style={{ width: 140 }} />
            )}
          </div>
          <SignPad onChange={setSig} />
          {err && <div style={{ color: 'var(--red)', fontSize: 14 }}>{err}</div>}
          <button type="button" className="btn acc" disabled={pending} onClick={submit} style={{ minHeight: 48, fontSize: 15, fontWeight: 600 }}>
            {pending ? '동의하는 중…' : '동의하고 서명하기'}
          </button>
          <div className="mut" style={{ fontSize: 12 }}>궁금한 점은 서명 전에 담당자에게 물어봐 주세요. 서명 시각과 접속 기록이 함께 보관돼요.</div>
        </div>
      )}
    </div>
  );
}
