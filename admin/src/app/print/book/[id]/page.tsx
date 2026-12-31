'use client';

import { use, useEffect, useState } from 'react';
import { api } from '@the-besir/web/client';
import { full, tel, type AsTicket, type Expense, type Task } from '@/components/interior';
import { AS_STATUS } from '@the-besir/shared';
import { period, type PxDetail } from '@/components/projx-kit';
import { PRINT_CSS, kDay, type Company } from '@/components/projx-print';

interface Money {
  paid: { id: string; date: string; label: string; amount: number; method: string | null }[];
  due: { id: string; date: string | null; label: string; amount: number }[];
}
interface Site {
  logs: { id: string; date: string; content: string; trades: string[]; byName: string | null }[];
}
interface Gallery {
  photos: { id: string; url: string | null; date: string; caption: string; trade: string | null; source: string }[];
}

interface Fin {
  id: string;
  space: string;
  category: string;
  name: string;
  brand: string | null;
  spec: string | null;
  status: string;
}
interface Settle {
  contract: number;
  budget: number;
  spent: number;
  left: number;
  trades: { trade: string; estimate: number; spent: number; diff: number }[];
}

/** 프로젝트 자료집 인쇄 · PDF: 표지 → 현장 정보 · 일정 → 수금 → 현장일지 → 사진. 출입번호 같은 민감한 값은 싣지 않는다 */
export default function BookPrint({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [p, setP] = useState<PxDetail | null>(null);
  const [co, setCo] = useState<Company | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [m, setM] = useState<Money | null>(null);
  const [site, setSite] = useState<Site | null>(null);
  const [g, setG] = useState<Gallery | null>(null);
  const [on, setOn] = useState({ toc: true, sched: true, finish: true, money: true, logs: true, photos: true, as: true, exp: false, settle: false });
  const [fin, setFin] = useState<Fin[]>([]);
  const [exp, setExp] = useState<Expense[]>([]);
  const [as, setAs] = useState<AsTicket[]>([]);
  const [st, setSt] = useState<Settle | null>(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    Promise.all([api<PxDetail>(`projx/${id}`), api<Company>('company')])
      .then(([p, c]) => {
        setP(p);
        setCo(c);
      })
      .catch((x: Error) => setErr(x.message));
    // 없는 자료 · 권한 없는 자료는 그 장만 비운다
    api<Task[]>(`projects/${id}/tasks`).then(setTasks).catch(() => undefined);
    api<Money>(`projx/${id}/money`).then(setM).catch(() => undefined);
    api<Site>(`projx/${id}/site`).then(setSite).catch(() => undefined);
    api<Gallery>(`projx/${id}/photos`).then(setG).catch(() => undefined);
    api<Fin[]>(`projects/${id}/finishes`).then(setFin).catch(() => undefined);
    api<Expense[]>(`expenses?projectId=${id}`).then(setExp).catch(() => undefined);
    api<AsTicket[]>(`as?projectId=${id}`).then(setAs).catch(() => undefined);
    api<Settle>(`spend/settle/${id}`).then(setSt).catch(() => undefined);
  }, [id]);
  useEffect(() => {
    if (p) document.title = `자료집 ${p.name}`;
  }, [p]);

  if (err) return <div style={{ padding: 40 }}>{err}</div>;
  if (!p || !co) return <div style={{ padding: 40 }}>불러오는 중</div>;

  const sorted = [...tasks].sort((a, b) => a.startDate.localeCompare(b.startDate));
  const logs = [...(site?.logs ?? [])].sort((a, b) => a.date.localeCompare(b.date));
  const shots = (g?.photos ?? []).filter((x) => x.url).slice(0, 200);
  const paid = m?.paid.reduce((a, x) => a + x.amount, 0) ?? 0;
  const due = m?.due.reduce((a, x) => a + x.amount, 0) ?? 0;
  const parts: [keyof typeof on, string, number][] = [
    ['toc', '차례', 1],
    ['sched', '일정', sorted.length],
    ['finish', '마감재', fin.length],
    ['money', '수금', (m?.paid.length ?? 0) + (m?.due.length ?? 0)],
    ['logs', '현장일지', logs.length],
    ['photos', '사진', shots.length],
    ['as', 'A/S', as.length],
    ['exp', '발주 · 지출 (내부용)', exp.length],
    ['settle', '정산 (내부용)', st ? st.trades.length : 0],
  ];
  const inside = (on.exp && exp.length > 0) || (on.settle && !!st);

  return (
    <div className="ct">
      <style>{PRINT_CSS}</style>
      <div className="no-print bar">
        {parts.map(([k, label, n]) => (
          <label key={k}>
            <input type="checkbox" checked={on[k]} onChange={(e) => setOn({ ...on, [k]: e.target.checked })} />
            {label} {n}
          </label>
        ))}
        {inside && <b style={{ color: '#b3261e' }}>원가가 들어 있어요. 회사 밖으로 보내지 마세요.</b>}
        <button onClick={() => window.print()}>인쇄 · PDF로 저장</button>
      </div>

      <div className="page">
        <div className="cover">
          <p>프로젝트 자료집</p>
          <h1>{p.name}</h1>
          <p>{p.address}</p>
          <p>{period(p)}</p>
          <p className="co">
            {[co.name, co.phone].filter(Boolean).join(' · ')}
          </p>
          {inside && <p style={{ color: '#b3261e' }}>회사 내부용 (원가 포함)</p>}
        </div>
      </div>

      {on.toc && (
        <div className="page">
          <h1>차례</h1>
          <table className="lines">
            <tbody>
              <tr>
                <td>현장 정보</td>
                <td className="r" />
              </tr>
              {parts
                .filter(([k, , n]) => k !== 'toc' && on[k] && n > 0)
                .map(([k, label, n]) => (
                  <tr key={k}>
                    <td>{label.replace(' (내부용)', '')}</td>
                    <td className="r">{k === 'photos' ? `${n}장` : `${n}건`}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="page">
        <h1>현장 정보</h1>
        <table className="kv">
          <tbody>
            <tr>
              <th>공사명</th>
              <td>{p.name}</td>
            </tr>
            <tr>
              <th>고객</th>
              <td>
                {p.customerName ?? ''}
                {p.customerPhone ? ` · ${tel(p.customerPhone)}` : ''}
              </td>
            </tr>
            <tr>
              <th>주소</th>
              <td>{p.address}</td>
            </tr>
            <tr>
              <th>면적</th>
              <td>{p.areaText ?? ''}</td>
            </tr>
            <tr>
              <th>공사 기간</th>
              <td>{period(p)}</td>
            </tr>
            {p.completedOn && (
              <tr>
                <th>준공일</th>
                <td>{kDay(p.completedOn)}</td>
              </tr>
            )}
            <tr>
              <th>계약 금액</th>
              <td>{p.contractAmount ? `${full(p.contractAmount)}원 (부가가치세 포함)` : ''}</td>
            </tr>
            {p.managers.length > 0 && (
              <tr>
                <th>현장 담당</th>
                <td>{p.managers.map((x) => x.name).join(', ')}</td>
              </tr>
            )}
            {p.siteInfo && (
              <tr>
                <th>현장 메모</th>
                <td style={{ whiteSpace: 'pre-wrap' }}>{p.siteInfo}</td>
              </tr>
            )}
          </tbody>
        </table>

        {on.sched && (
          <>
            <h2>일정</h2>
            {sorted.length === 0 ? (
              <p className="none">잡힌 공정이 없어요.</p>
            ) : (
              <table className="lines">
                <thead>
                  <tr>
                    <th>공종</th>
                    <th>작업</th>
                    <th>기간</th>
                    <th>업체</th>
                    <th>상태</th>
                  </tr>
                </thead>
                <tbody>
                  {sorted.map((t) => (
                    <tr key={t.id}>
                      <td>{t.trade}</td>
                      <td>{t.name}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        {t.startDate.slice(5, 10).replace('-', '.')} ~ {t.endDate.slice(5, 10).replace('-', '.')}
                      </td>
                      <td>{t.vendor ?? ''}</td>
                      <td>{t.done ? '끝남' : ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </>
        )}

        {on.money && m && (
          <>
            <h2>수금</h2>
            <div className="sum">
              <span>
                받은 돈 {full(paid)}원 · 받을 돈 {full(due)}원
              </span>
              <b>{full(paid + due)}원</b>
            </div>
            {m.paid.length + m.due.length > 0 && (
              <table className="lines">
                <thead>
                  <tr>
                    <th>구분</th>
                    <th>내용</th>
                    <th>날짜</th>
                    <th className="r">금액</th>
                  </tr>
                </thead>
                <tbody>
                  {m.paid.map((x) => (
                    <tr key={x.id}>
                      <td>받음</td>
                      <td>{x.label}</td>
                      <td>{kDay(x.date)}</td>
                      <td className="r">{full(x.amount)}원</td>
                    </tr>
                  ))}
                  {m.due.map((x) => (
                    <tr key={x.id}>
                      <td>받을 돈</td>
                      <td>{x.label}</td>
                      <td>{x.date ? `${kDay(x.date)}까지` : ''}</td>
                      <td className="r">{full(x.amount)}원</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </>
        )}
      </div>

      {on.finish && fin.length > 0 && (
        <div className="page">
          <h1>마감재</h1>
          <table className="lines">
            <thead>
              <tr>
                <th>공간</th>
                <th>구분</th>
                <th>제품</th>
                <th>규격</th>
                <th>상태</th>
              </tr>
            </thead>
            <tbody>
              {fin.map((x) => (
                <tr key={x.id}>
                  <td>{x.space}</td>
                  <td>{x.category}</td>
                  <td>{[x.brand, x.name].filter(Boolean).join(' ')}</td>
                  <td>{x.spec ?? ''}</td>
                  <td>{x.status === 'CANDIDATE' ? '고르는 중' : '확정'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {on.logs && logs.length > 0 && (
        <div className="page">
          <h1>현장일지</h1>
          <ul className="logs">
            {logs.map((l) => (
              <li key={l.id}>
                <b>{kDay(l.date)}</b>
                {l.trades.length > 0 && <span className="sub"> {l.trades.join(' · ')}</span>}
                {'\n'}
                {l.content}
              </li>
            ))}
          </ul>
        </div>
      )}

      {on.photos && shots.length > 0 && (
        <div className="page">
          <h1>사진</h1>
          <div className="shots">
            {shots.map((s) => (
              <figure key={s.id}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={s.url!} alt="" />
                <figcaption>
                  {s.date.slice(5).replace('-', '.')} {s.trade ?? ''} {s.caption}
                </figcaption>
              </figure>
            ))}
          </div>
        </div>
      )}

      {on.as && as.length > 0 && (
        <div className="page">
          <h1>A/S</h1>
          <table className="lines">
            <thead>
              <tr>
                <th>접수일</th>
                <th>증상</th>
                <th>공정</th>
                <th>상태</th>
                <th>처리한 내용</th>
              </tr>
            </thead>
            <tbody>
              {as.map((t) => (
                <tr key={t.id}>
                  <td style={{ whiteSpace: 'nowrap' }}>{kDay(t.createdAt)}</td>
                  <td>{t.title}</td>
                  <td>{t.trade ?? ''}</td>
                  <td>{AS_STATUS[t.status]}</td>
                  <td>{t.resolution ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {on.exp && exp.length > 0 && (
        <div className="page">
          <h1>발주 · 지출 (내부용)</h1>
          <table className="lines">
            <thead>
              <tr>
                <th>날짜</th>
                <th>공정</th>
                <th>내용</th>
                <th>업체</th>
                <th className="r">금액</th>
              </tr>
            </thead>
            <tbody>
              {exp.map((e) => (
                <tr key={e.id}>
                  <td style={{ whiteSpace: 'nowrap' }}>{e.date ? kDay(e.date) : ''}</td>
                  <td>{e.trade}</td>
                  <td>{e.item}</td>
                  <td>{e.vendor?.name ?? ''}</td>
                  <td className="r">{full(e.amount)}원</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {on.settle && st && (
        <div className="page">
          <h1>정산 (내부용)</h1>
          <div className="sum">
            <span>
              계약 {full(st.contract)}원 · 쓴 돈 {full(st.spent)}원
            </span>
            <b>남은 돈 {full(st.left)}원</b>
          </div>
          <table className="lines">
            <thead>
              <tr>
                <th>공정</th>
                <th className="r">견적</th>
                <th className="r">쓴 돈</th>
                <th className="r">차이</th>
              </tr>
            </thead>
            <tbody>
              {st.trades.map((t) => (
                <tr key={t.trade}>
                  <td>{t.trade}</td>
                  <td className="r">{full(t.estimate)}원</td>
                  <td className="r">{full(t.spent)}원</td>
                  <td className="r">{full(t.diff)}원</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
