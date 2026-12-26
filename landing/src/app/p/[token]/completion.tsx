'use client';

import { Account } from './soft';
import { useState, useTransition } from 'react';
import { signCompletion } from './actions';
import { SignPad } from './contract';
import type { ShareCompletion } from './data';

const n = (v: number) => v.toLocaleString('ko-KR');
const ymd = (v: string | null) => (v ? `${v.slice(0, 4)}년 ${Number(v.slice(5, 7))}월 ${Number(v.slice(8, 10))}일` : '–');

/** 준공 확인 · 하자 보증: 확인 대기면 읽고 서명, 확인됐으면 보증 기간 안내 */
export function CompletionSection({ token, c, customerName }: { token: string; c: ShareCompletion; customerName: string | null }) {
  const s = c.snapshot;
  const req = c.status === 'REQUESTED';
  const [name, setName] = useState(customerName ?? '');
  const [phone4, setPhone4] = useState('');
  const [agree, setAgree] = useState(false);
  const [sig, setSig] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const [pending, start] = useTransition();

  const submit = () => {
    setErr('');
    if (!agree) return setErr('내용을 확인하고 동의에 표시해 주세요.');
    if (!name.trim()) return setErr('이름을 적어 주세요.');
    if (c.needsPhone && !/^\d{4}$/.test(phone4)) return setErr('휴대폰 번호 뒤 4자리를 적어 주세요.');
    if (!sig) return setErr('서명 칸에 서명해 주세요.');
    start(async () => {
      const r = await signCompletion(token, { name: name.trim(), phone4: c.needsPhone ? phone4 : undefined, agree, signature: sig });
      if (!r.ok) setErr(r.message);
    });
  };

  return (
    <section id="completion" className="card" style={{ padding: 18, scrollMarginTop: 60, border: req ? '1px solid var(--red)' : undefined }}>
      <div className="cl-head">
        <h2>{req ? '준공 확인' : '준공 · 하자 보증'}</h2>
        <span style={{ fontSize: 13, fontWeight: 600, color: req ? 'var(--red)' : 'var(--acc)' }}>{req ? '확인을 기다려요' : `${ymd(s.completedOn)} 준공`}</span>
      </div>

      {req && <p style={{ fontSize: 14, margin: '0 0 10px' }}>공사를 마쳤어요. 아래 내용을 확인하시고 서명해 주세요. 서명하신 날이 아닌 준공일부터 하자 보증이 시작돼요.</p>}

      <dl className="cp">
        <dt>준공일</dt>
        <dd>
          <b>{ymd(s.completedOn)}</b>
        </dd>
        <dt>계약 금액</dt>
        <dd>
          <span className="nb">{n(s.contractAmount)}원</span>
          {s.changes ? <span className="nb"> (변경 {s.changes}건 포함)</span> : null}
        </dd>
        <dt>남은 금액</dt>
        <dd>
          <b>{n(s.outstanding)}원</b>
          {s.unpaid.map((u, k) => (
            <div key={k} className="mut" style={{ fontSize: 12 }}>
              {u.label} <span className="nb">{n(u.amount)}원</span>
              {u.dueDate ? <span className="nb"> ({ymd(u.dueDate)}까지)</span> : null}
            </div>
          ))}
          {s.outstanding > 0 && s.account && (
            <div className="mut" style={{ fontSize: 12 }}>
              <Account t={s.account} />
            </div>
          )}
        </dd>
        <dt>남은 손볼 곳</dt>
        <dd>
          {s.punch.length ? (
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              {s.punch.map((x, k) => (
                <li key={k}>{x}</li>
              ))}
            </ul>
          ) : (
            '없음'
          )}
        </dd>
      </dl>

      <div style={{ marginTop: 12, padding: 12, borderRadius: 12, background: 'var(--soft, #f4f6f1)' }}>
        <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 6 }}>하자 보증</div>
        {s.warranty.map((w) => (
          <div key={w.years} style={{ fontSize: 14, marginBottom: 4 }}>
            <b>
              {ymd(w.until)}까지 ({w.years}년)
            </b>
            <div className="mut" style={{ fontSize: 12 }}>
              {w.trades.join(' · ')}
            </div>
          </div>
        ))}
        <div className="mut" style={{ fontSize: 12, marginTop: 6 }}>
          하자가 보이면 사진과 함께 아래 &lsquo;A/S 접수&rsquo;나 <span className="nb">{s.company.phone || '담당자'}</span>로 알려 주세요. 사용 부주의 · 소모품은 보증에서 빠져요.
        </div>
      </div>

      {!req && (
        <div className="mut" style={{ fontSize: 12, marginTop: 10, display: 'flex', alignItems: 'center', gap: 10 }}>
          {c.signImage && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={c.signImage} alt="서명" style={{ width: 90, height: 'auto', border: '1px solid var(--line)', borderRadius: 12, background: '#fff' }} />
          )}
          <span>
            {c.status === 'SIGNED' ? `${c.signerName}님이 ${c.signedAt ? new Date(c.signedAt).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' }) : ''}에 확인했어요` : '담당자와 함께 준공을 확인했어요'}
          </span>
        </div>
      )}

      {req && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 14 }}>
          <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 14 }}>
            <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} style={{ width: 20, height: 20, flex: 'none', marginTop: 2 }} />
            공사가 끝났음을 확인했고, 남은 손볼 곳과 하자 보증 내용에 동의하여 전자 서명합니다.
          </label>
          <div style={{ display: 'flex', gap: 8 }}>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="이름" maxLength={30} style={{ flex: 1 }} />
            {c.needsPhone && (
              <input value={phone4} onChange={(e) => setPhone4(e.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="휴대폰 뒤 4자리" inputMode="numeric" style={{ width: 140 }} />
            )}
          </div>
          <SignPad onChange={setSig} />
          {err && <div style={{ color: 'var(--red)', fontSize: 14 }}>{err}</div>}
          <button type="button" className="btn acc" disabled={pending} onClick={submit} style={{ minHeight: 48, fontSize: 15, fontWeight: 600 }}>
            {pending ? '확인하는 중…' : '준공 확인하고 서명하기'}
          </button>
          <div className="mut" style={{ fontSize: 12 }}>손볼 곳이 더 있으면 서명 전에 담당자에게 알려 주세요. 서명 시각과 접속 기록이 함께 보관돼요.</div>
        </div>
      )}
      <style>{`.cp{display:grid;grid-template-columns:auto minmax(0,1fr);gap:6px 12px;margin:0;font-size:14px}.cp dt{color:var(--mut,#777);white-space:nowrap}.cp dd{margin:0}`}</style>
    </section>
  );
}
