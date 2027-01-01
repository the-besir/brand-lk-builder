'use client';

import { use, useEffect, useState } from 'react';
import { api } from '@the-besir/web/client';
import { full } from '@/components/interior';
import type { PxDetail } from '@/components/projx-kit';
import { PRINT_CSS, kDay, type Company } from '@/components/projx-print';
import { DateInput } from '@/components/date-field';

interface Money {
  paid: { id: string; date: string; label: string; amount: number; method: string | null }[];
  due: { id: string; date: string | null; label: string; amount: number }[];
}

/** 영수증 인쇄 · PDF. 받은 돈 가운데 고른 것만 찍는다 (처음에는 모두) */
export default function ReceiptPrint({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [p, setP] = useState<PxDetail | null>(null);
  const [m, setM] = useState<Money | null>(null);
  const [co, setCo] = useState<Company | null>(null);
  const [off, setOff] = useState<string[]>([]);
  const [due, setDue] = useState<string[]>([]);
  const [no, setNo] = useState('');
  const [on, setOn] = useState(() => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10));
  const [vat, setVat] = useState(true);
  const [seal, setSeal] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    Promise.all([api<PxDetail>(`projx/${id}`), api<Money>(`projx/${id}/money`), api<Company>('company')])
      .then(([p, m, c]) => {
        setP(p);
        setM(m);
        setCo(c);
      })
      .catch((x: Error) => setErr(x.message));
  }, [id]);
  useEffect(() => {
    if (p) document.title = `영수증 ${p.name}`;
  }, [p]);
  // 번호를 고치지 않으면 발행일로 만든다
  const auto = `${on.replaceAll('-', '')}-${id.slice(-4).toUpperCase()}`;

  if (err) return <div style={{ padding: 40 }}>{err}</div>;
  if (!p || !m || !co) return <div style={{ padding: 40 }}>불러오는 중</div>;

  const rows = m.paid.filter((x) => !off.includes(x.id));
  const later = m.due.filter((x) => due.includes(x.id));
  const total = rows.reduce((a, x) => a + x.amount, 0);
  const rest = later.reduce((a, x) => a + x.amount, 0);
  const supply = Math.round(total / 1.1);

  return (
    <div className="ct">
      <style>{PRINT_CSS}</style>
      <div className="no-print bar">
        {m.paid.length === 0 ? (
          <span>아직 받은 돈이 없어요.</span>
        ) : (
          m.paid.map((x) => (
            <label key={x.id}>
              <input type="checkbox" checked={!off.includes(x.id)} onChange={() => setOff((v) => (v.includes(x.id) ? v.filter((k) => k !== x.id) : [...v, x.id]))} />
              {x.label} {full(x.amount)}원
            </label>
          ))
        )}
        {m.due.map((x) => (
          <label key={x.id}>
            <input type="checkbox" checked={due.includes(x.id)} onChange={() => setDue((v) => (v.includes(x.id) ? v.filter((k) => k !== x.id) : [...v, x.id]))} />
            받을 돈 · {x.label} {full(x.amount)}원
          </label>
        ))}
        <label>
          번호
          <input value={no} placeholder={auto} maxLength={30} onChange={(e) => setNo(e.target.value)} style={{ width: 144, height: 32 }} />
        </label>
        <label>
          발행일
          <DateInput clearable={false} aria-label="발행일" value={on} onChange={(e) => setOn(e.target.value)} style={{ width: 168 }} />
        </label>
        <label>
          <input type="checkbox" checked={vat} onChange={(e) => setVat(e.target.checked)} />
          부가세 나눠 적기
        </label>
        <label>
          <input type="checkbox" checked={seal} onChange={(e) => setSeal(e.target.checked)} />
          회사 도장 모양 찍기
        </label>
        <button disabled={rows.length === 0 && later.length === 0} onClick={() => window.print()}>
          인쇄 · PDF로 저장
        </button>
      </div>

      <div className="page">
        <h1>{rows.length ? '영 수 증' : '청 구 서'}</h1>
        <p className="r sub" style={{ margin: '0 0 8px' }}>
          번호 {no.trim() || auto} · 발행일 {kDay(on)}
        </p>
        <table className="kv">
          <tbody>
            <tr>
              <th>받는 분</th>
              <td>{p.customerName ? `${p.customerName} 귀하` : ''}</td>
            </tr>
            <tr>
              <th>공사명</th>
              <td>{p.name}</td>
            </tr>
            <tr>
              <th>공사 장소</th>
              <td>{p.address}</td>
            </tr>
          </tbody>
        </table>
        <div className="sum">
          <span>
            {rows.length ? '받은 돈' : '받을 돈'} 합계 (부가가치세 포함)
            {vat && rows.length > 0 && (
              <span className="sub" style={{ display: 'block' }}>
                공급가액 {full(supply)}원 · 부가세 {full(total - supply)}원
              </span>
            )}
          </span>
          <b>{full(rows.length ? total : rest)}원</b>
        </div>
        <table className="lines">
          <thead>
            <tr>
              <th>{later.length ? '날짜' : '받은 날'}</th>
              <th>내용</th>
              <th>방법</th>
              <th className="r">금액</th>
            </tr>
          </thead>
          <tbody>
            {rows.length + later.length === 0 ? (
              <tr>
                <td colSpan={4} className="sub">
                  고른 내역이 없어요.
                </td>
              </tr>
            ) : (
              rows.map((x) => (
                <tr key={x.id}>
                  <td>{kDay(x.date)}</td>
                  <td>{x.label}</td>
                  <td>{x.method ?? ''}</td>
                  <td className="r">{full(x.amount)}원</td>
                </tr>
              ))
            )}
            {later.map((x) => (
              <tr key={x.id}>
                <td>{x.date ? `${kDay(x.date)}까지` : '날짜 미정'}</td>
                <td>{x.label}</td>
                <td>받을 돈</td>
                <td className="r">{full(x.amount)}원</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="lead" style={{ marginTop: 16 }}>
          {rows.length ? '위에 적은 받은 돈을 정히 영수합니다.' : '위 금액을 청구합니다.'}
          {rows.length > 0 && later.length > 0 && ` 앞으로 받을 돈은 ${full(rest)}원입니다.`}
        </p>
        <p className="date">{kDay(on)}</p>
        <table className="kv">
          <tbody>
            <tr>
              <th>상호</th>
              <td>
                {co.name} {co.ceo ?? ''} {seal ? <span style={{ display: 'inline-grid', placeItems: 'center', width: 52, height: 52, marginLeft: 10, border: '2px solid #b3261e', borderRadius: 6, color: '#b3261e', fontSize: 12, fontWeight: 700, lineHeight: 1.2, textAlign: 'center', wordBreak: 'break-all', verticalAlign: 'middle' }}>{co.name.replace(/\(주\)|주식회사/g, '').trim().slice(0, 6)}인</span> : <span className="seal">(인)</span>}
              </td>
            </tr>
            {co.bizNo && (
              <tr>
                <th>사업자번호</th>
                <td>{co.bizNo}</td>
              </tr>
            )}
            <tr>
              <th>주소</th>
              <td>{co.address}</td>
            </tr>
            <tr>
              <th>연락처</th>
              <td>{co.phone}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}
