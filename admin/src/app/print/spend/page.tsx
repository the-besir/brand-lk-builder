'use client';

import { useEffect, useState } from 'react';
import type { PrintDoc } from '@/components/spend-lib';

const PREFIX = 'spend-print-';
/** 하루가 지난 인쇄 내용은 지운다 (금액이 브라우저에 오래 남지 않게) */
function sweep() {
  for (const k of Object.keys(localStorage)) if (k.startsWith(PREFIX) && Date.now() - Number(k.slice(PREFIX.length)) > 86_400_000) localStorage.removeItem(k);
}

/** 지출 내역서 · 정산 내역서 · 손익보고 인쇄. 내용은 부른 화면이 이 브라우저에 담아 둔 것(openPrint)을 읽는다 */
export default function SpendPrint() {
  const [doc, setDoc] = useState<PrintDoc | null>(null);
  const [none, setNone] = useState(false);

  useEffect(() => {
    try {
      const key = new URLSearchParams(window.location.search).get('k') ?? '';
      const raw = key.startsWith(PREFIX) ? localStorage.getItem(key) : null;
      const d = raw ? (JSON.parse(raw) as PrintDoc) : null;
      sweep();
      if (!d) return setNone(true);
      setDoc(d);
      document.title = d.title;
    } catch {
      setNone(true);
    }
  }, []);

  if (none) return <div style={{ padding: 40 }}>인쇄할 내용을 찾지 못했어요. 지출 관리에서 다시 인쇄를 눌러 주세요.</div>;
  if (!doc) return <div style={{ padding: 40 }}>불러오는 중…</div>;
  return (
    <div className="spp">
      <style>{CSS}</style>
      <div className="no-print bar">
        <span>인쇄 창에서 대상을 PDF로 고르면 파일로 저장돼요.</span>
        <button onClick={() => window.print()}>인쇄 · PDF로 저장</button>
      </div>
      <div className="page">
        <header>
          <h1>{doc.title}</h1>
          {doc.sub && <p className="lead">{doc.sub}</p>}
        </header>
        {!!doc.totals?.length && (
          <dl className="tot">
            {doc.totals.map((t) => (
              <div key={t.label}>
                <dt>{t.label}</dt>
                <dd>{t.value}</dd>
              </div>
            ))}
          </dl>
        )}
        {doc.sections.map((s, i) => (
          <section key={i}>
            <h2>
              {s.heading}
              {s.note && <small>{s.note}</small>}
            </h2>
            <table>
              <thead>
                <tr>
                  {s.head.map((h, c) => (
                    <th key={c} className={s.right?.includes(c) ? 'r' : ''}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {!s.rows.length && (
                  <tr>
                    <td colSpan={s.head.length}>내역이 없어요.</td>
                  </tr>
                )}
                {s.rows.map((r, j) => (
                  <tr key={j}>
                    {r.map((v, c) => (
                      <td key={c} className={s.right?.includes(c) ? 'r' : ''}>
                        {v}
                      </td>
                    ))}
                  </tr>
                ))}
                {s.foot && (
                  <tr className="ft">
                    {s.foot.map((v, c) => (
                      <td key={c} className={s.right?.includes(c) ? 'r' : ''}>
                        {v}
                      </td>
                    ))}
                  </tr>
                )}
              </tbody>
            </table>
          </section>
        ))}
        {doc.note && <p className="note">{doc.note}</p>}
      </div>
    </div>
  );
}

const CSS = `
  .spp { background: var(--tb-ctl-bg); min-height: 100vh; padding: 20px; color: var(--tb-text); }
  .spp .bar { max-width: 210mm; margin: 0 auto 12px; display: flex; gap: 12px; align-items: center; justify-content: space-between; font-size: 14px; }
  .spp .bar button { height: 40px; padding: 0 16px; border: 0; border-radius: 12px; background: var(--tb-text); color: var(--white); font: inherit; font-weight: 500; cursor: pointer; white-space: nowrap; }
  .spp .page { max-width: 210mm; margin: 0 auto; background: var(--white); padding: 16mm 14mm; border-radius: 16px; font-size: 12px; line-height: 1.5; }
  .spp h1 { font-size: 24px; font-weight: 600; margin: 0; }
  .spp .lead { margin: 4px 0 0; color: var(--tb-text-2); font-size: 13px; }
  .spp .tot { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 8px; margin: 20px 0 0; }
  .spp .tot div { background: var(--tb-ctl-bg); border-radius: 12px; padding: 12px; }
  .spp .tot dt { color: var(--tb-text-2); }
  .spp .tot dd { margin: 4px 0 0; font-size: 16px; font-weight: 600; font-variant-numeric: tabular-nums; }
  .spp section { margin-top: 24px; }
  .spp h2 { font-size: 14px; font-weight: 600; margin: 0 0 8px; display: flex; gap: 8px; align-items: baseline; flex-wrap: wrap; }
  .spp h2 small { font-size: 12px; font-weight: 400; color: var(--tb-text-2); }
  .spp table { width: 100%; border-collapse: collapse; }
  .spp th, .spp td { padding: 6px 8px; text-align: left; vertical-align: top; overflow-wrap: anywhere; }
  .spp thead { display: table-header-group; }
  .spp thead th { background: var(--tb-ctl-bg); font-weight: 500; white-space: nowrap; }
  .spp tbody tr + tr td { border-top: 1px solid var(--tb-line, var(--cool-100)); }
  .spp tr { break-inside: avoid; }
  .spp .r { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .spp .ft td { font-weight: 600; background: var(--tb-ctl-bg); }
  .spp .note { margin-top: 24px; color: var(--tb-text-2); }
  @media (max-width: 860px) {
    .spp { padding: 16px; }
    .spp .bar { flex-wrap: wrap; }
    .spp .bar button { height: 44px; }
    .spp .page { padding: 16px; }
    .spp section { overflow-x: auto; }
  }
  @media print {
    .spp { background: none; padding: 0; }
    .spp .page { padding: 0; max-width: none; border-radius: 0; }
    .spp thead th, .spp .tot div, .spp .ft td { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  }
  @page { size: A4; margin: 12mm; }
`;
