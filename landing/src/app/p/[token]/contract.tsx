'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { Account } from './soft';
import { signContract } from './actions';
import type { ContractSnapshot, ShareContract } from './data';

const ymd = (v: string | null) => (v ? `${v.slice(0, 4)}년 ${Number(v.slice(5, 7))}월 ${Number(v.slice(8, 10))}일` : '–');
const n = (v: number) => v.toLocaleString('ko-KR');

/** 계약서 본문 (서명 요청 때 굳힌 내용 그대로) */
export function ContractBody({ s }: { s: ContractSnapshot }) {
  return (
    <div style={{ fontSize: 14, lineHeight: 1.7 }}>
      <p style={{ margin: '0 0 10px' }}>
        발주자 <b>{s.customer}</b>와 시공자 <b>{s.company.name}</b>는 아래 공사에 관하여 다음과 같이 계약합니다.
      </p>
      <dl className="ck">
        <dt>공사명</dt>
        <dd>{s.projectName}</dd>
        <dt>공사 장소</dt>
        <dd>
          {s.address || '–'}
          {s.areaPyeong ? ` (${s.areaPyeong}평)` : ''}
        </dd>
        <dt>공사 기간</dt>
        <dd>
          {ymd(s.startDate)} ~ {ymd(s.endDate)}
        </dd>
        <dt>계약 금액</dt>
        <dd>
          <b>
            금 {s.amountKo}
            <wbr />
            <span className="nb">원정</span> <span className="nb">({n(s.amount)}원)</span>
          </b>
          <div className="mut" style={{ fontSize: 12 }}>
            부가가치세 포함 <span className="nb">· 공급가 {n(s.supply)}원</span> <span className="nb">· 부가세 {n(s.vat)}원</span>
          </div>
        </dd>
        {s.estimate && (
          <>
            <dt>공사 내용</dt>
            <dd>계약 견적서 <span className="nb">{s.estimate}</span> 및 마감재 확인서에 따름</dd>
          </>
        )}
      </dl>
      <h3 style={{ fontSize: 15, margin: '16px 0 6px' }}>대금 지급 일정</h3>
      {s.milestones.map((m, k) => (
        <div key={k} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '8px 0', borderTop: '1px solid var(--line)' }}>
          <span>
            {m.label}
            {m.ratio ? ` (${m.ratio}%)` : ''}
            <span className="mut" style={{ display: 'block', fontSize: 12 }}>
              {m.dueDate ? `${ymd(m.dueDate)}까지` : ''}
            </span>
          </span>
          <b className="nb">{n(m.amount)}원</b>
        </div>
      ))}
      {s.account && (
        <div className="mut" style={{ fontSize: 13, marginTop: 6 }}>
          입금 계좌: <Account t={s.account} />
        </div>
      )}
      <h3 style={{ fontSize: 15, margin: '16px 0 6px' }}>계약 조항</h3>
      {s.terms.map((t, k) => (
        <p key={k} style={{ margin: '0 0 8px' }}>
          <b>
            제{k + 1}조{t.title ? ` (${t.title})` : ''}
          </b>{' '}
          {t.body}
        </p>
      ))}
      <div className="mut" style={{ fontSize: 12, marginTop: 10 }}>
        시공자: {s.company.name}
        {s.company.ceo ? ` · 대표 ${s.company.ceo}` : ''}
        {s.company.bizNo ? <> · 사업자등록번호 <span className="nb">{s.company.bizNo}</span></> : null}
        {s.company.address ? ` · ${s.company.address}` : ''}
        {s.company.phone ? <span className="nb"> · {s.company.phone}</span> : null}
      </div>
    </div>
  );
}

/** 손가락 · 마우스 서명 칸 */
export function SignPad({ onChange }: { onChange: (dataUrl: string | null) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const strokes = useRef(0);
  useEffect(() => {
    const c = ref.current!;
    const r = c.getBoundingClientRect();
    c.width = Math.round(r.width * 2);
    c.height = Math.round(r.height * 2);
    const g = c.getContext('2d')!;
    g.scale(2, 2);
    g.lineWidth = 2.6;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.strokeStyle = '#111';
  }, []);
  const pos = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top] as const;
  };
  const down = (e: React.PointerEvent) => {
    e.preventDefault();
    ref.current!.setPointerCapture(e.pointerId);
    drawing.current = true;
    const g = ref.current!.getContext('2d')!;
    const [x, y] = pos(e);
    g.beginPath();
    g.moveTo(x, y);
  };
  const move = (e: React.PointerEvent) => {
    if (!drawing.current) return;
    const g = ref.current!.getContext('2d')!;
    const [x, y] = pos(e);
    g.lineTo(x, y);
    g.stroke();
  };
  const up = () => {
    if (!drawing.current) return;
    drawing.current = false;
    strokes.current += 1;
    // 저장은 가로 600px 로 줄여 용량을 줄인다
    const src = ref.current!;
    const out = document.createElement('canvas');
    out.width = 600;
    out.height = Math.round((600 * src.height) / src.width);
    out.getContext('2d')!.drawImage(src, 0, 0, out.width, out.height);
    onChange(out.toDataURL('image/png'));
  };
  const clear = () => {
    const c = ref.current!;
    c.getContext('2d')!.clearRect(0, 0, c.width, c.height);
    strokes.current = 0;
    onChange(null);
  };
  return (
    <div>
      <canvas
        ref={ref}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        style={{ width: '100%', height: 160, border: '1px dashed var(--line)', borderRadius: 12, background: '#fff', touchAction: 'none', display: 'block' }}
      />
      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 4 }}>
        <span className="mut" style={{ fontSize: 12 }}>
          위 칸에 손가락으로 서명해 주세요
        </span>
        <button type="button" className="nb" onClick={clear} style={{ fontSize: 13, background: 'none', border: 0, textDecoration: 'underline', cursor: 'pointer', color: 'inherit' }}>
          다시 쓰기
        </button>
      </div>
    </div>
  );
}

/** 계약서 묶음: 서명 대기면 읽고 서명, 서명했으면 서명 내역 */
export function ContractSection({ token, c, customerName }: { token: string; c: ShareContract; customerName: string | null }) {
  const [open, setOpen] = useState(c.status === 'REQUESTED');
  const [name, setName] = useState(customerName ?? '');
  const [phone4, setPhone4] = useState('');
  const [agree, setAgree] = useState(false);
  const [sig, setSig] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const [pending, start] = useTransition();

  const submit = () => {
    setErr('');
    if (!agree) return setErr('계약 내용을 읽고 동의에 표시해 주세요.');
    if (!name.trim()) return setErr('이름을 적어 주세요.');
    if (c.needsPhone && !/^\d{4}$/.test(phone4)) return setErr('휴대폰 번호 뒤 4자리를 적어 주세요.');
    if (!sig) return setErr('서명 칸에 서명해 주세요.');
    start(async () => {
      const r = await signContract(token, { name: name.trim(), phone4: c.needsPhone ? phone4 : undefined, agree, signature: sig });
      if (!r.ok) setErr(r.message);
    });
  };

  return (
    <section id="contract" className="card" style={{ padding: 18, scrollMarginTop: 60 }}>
      <style>{CSS}</style>
      <div className="cl-head">
        <h2>공사 계약서</h2>
        <span style={{ fontSize: 13, color: c.status === 'SIGNED' ? 'var(--acc)' : 'var(--red)', fontWeight: 600 }}>
          {c.status === 'SIGNED' ? '서명 완료' : '서명을 기다려요'}
        </span>
      </div>
      {c.status === 'SIGNED' && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', marginBottom: 12 }}>
          {c.signImage && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={c.signImage} alt="서명" style={{ width: 120, height: 'auto', border: '1px solid var(--line)', borderRadius: 12, background: '#fff' }} />
          )}
          <div style={{ fontSize: 13 }}>
            <div>
              <b>{c.signerName}</b>님이 <span className="nb">서명했어요</span>
            </div>
            <div className="mut">{c.signedAt ? new Date(c.signedAt).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' }) : ''}</div>
            <div className="mut" style={{ fontSize: 12 }}>문서 확인 번호 <span className="nb">{c.hash.slice(0, 16)}</span></div>
          </div>
        </div>
      )}
      <button type="button" onClick={() => setOpen((x) => !x)} className="mut" style={{ fontSize: 13, background: 'none', border: 0, padding: 0, textDecoration: 'underline', cursor: 'pointer', marginBottom: 8 }}>
        {open ? '계약서 접기' : '계약서 보기'}
      </button>
      {open && (
        <div style={{ maxHeight: c.status === 'REQUESTED' ? 420 : undefined, overflowY: 'auto', padding: 12, border: '1px solid var(--line)', borderRadius: 12 }}>
          <ContractBody s={c.snapshot} />
        </div>
      )}
      {c.status === 'REQUESTED' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 14 }}>
          <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 14 }}>
            <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} style={{ width: 20, height: 20, flex: 'none', marginTop: 2 }} />
            위 계약 내용을 모두 읽었고, 이에 동의하여 전자 서명합니다.
          </label>
          <div style={{ display: 'flex', gap: 8 }}>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="이름" maxLength={30} style={{ flex: 1 }} />
            {c.needsPhone && (
              <input
                value={phone4}
                onChange={(e) => setPhone4(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder="휴대폰 뒤 4자리"
                inputMode="numeric"
                style={{ width: 140 }}
              />
            )}
          </div>
          <SignPad onChange={setSig} />
          {err && <div style={{ color: 'var(--red)', fontSize: 14 }}>{err}</div>}
          <button type="button" className="btn acc" disabled={pending} onClick={submit} style={{ minHeight: 48, fontSize: 15, fontWeight: 600 }}>
            {pending ? '서명하는 중…' : '서명하고 계약하기'}
          </button>
          <div className="mut" style={{ fontSize: 12 }}>서명하면 서명 시각과 접속 기록이 계약서와 함께 보관돼요.</div>
        </div>
      )}
    </section>
  );
}

const CSS = `.ck{display:grid;grid-template-columns:auto minmax(0,1fr);gap:6px 12px;margin:0}.ck dt{color:var(--mut,#777);white-space:nowrap}.ck dd{margin:0}`;
