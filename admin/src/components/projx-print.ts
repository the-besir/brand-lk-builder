/** projx 인쇄 화면(영수증 · 자료집 · 안내문 · 묶음)이 같이 쓰는 종이 모양. 기존 print 화면과 같은 틀(.ct .page) */
export const PRINT_CSS = `
html[data-mood],html[data-mood] body{background:#eff3f8!important;color:#111!important}
.ct{font-size:13px;line-height:1.6;color:#111}
.ct .bar{position:sticky;top:0;display:flex;flex-wrap:wrap;gap:8px 16px;align-items:center;justify-content:center;padding:10px;background:#fff;color:#505966;font-size:13px;z-index:2}
.ct .bar button{background:#2f5d2a;color:#fff;border:0;border-radius:12px;min-height:40px;padding:0 16px;font-weight:600;cursor:pointer}
.ct .bar button.tb-df{color:var(--tb-text)}
.ct .bar button:disabled{opacity:.4;cursor:default}
.ct .bar label{display:inline-flex;align-items:center;gap:6px;min-height:32px}
.ct .page{background:#fff;width:210mm;max-width:100%;min-height:297mm;margin:16px auto;padding:16mm 16mm;box-shadow:0 1px 3px rgba(16,24,40,.08);box-sizing:border-box}
.ct h1{text-align:center;font-size:22px;letter-spacing:0;margin:0 0 16px}
.ct h2{font-size:14px;margin:20px 0 8px}
.ct .lead{margin:0 0 12px}
.ct table{width:100%;border-collapse:collapse}
.ct table th,.ct table td{border:0;border-bottom:1px solid #dcdfe4;padding:6px 8px;text-align:left;vertical-align:top;color:#111;background:#fff;height:auto}
.ct table.kv th{width:96px;background:#f8faff;font-weight:600;white-space:nowrap}
.ct table.lines thead th{background:#f8faff;font-weight:600}
.ct table th{position:static!important;backdrop-filter:none!important}
.ct .r{text-align:right!important;white-space:nowrap}
.ct .sub{font-size:12px;color:#505966}
.ct .none{margin:0;color:#505966}
.ct .date{text-align:center;font-size:14px;margin:24px 0 16px}
.ct .sum{margin:16px 0;padding:14px 16px;background:#f8faff;border-radius:8px;display:flex;justify-content:space-between;align-items:baseline}
.ct .sum{gap:12px}
.ct .sum b{font-size:20px;white-space:nowrap}
.ct .seal{color:#6b7482;margin-left:10px}
.ct .cover{display:flex;flex-direction:column;justify-content:center;min-height:240mm}
.ct .cover h1{text-align:left;font-size:32px;line-height:1.3;margin:0 0 12px}
.ct .cover p{margin:0 0 4px;font-size:15px;color:#505966}
.ct .cover .co{margin-top:auto;font-size:14px;color:#111;font-weight:600}
.ct .logs{margin:0;padding:0;list-style:none}
.ct .logs li{padding:8px 0;border-bottom:1px solid #dcdfe4;break-inside:avoid;white-space:pre-wrap}
.ct .logs li b{display:inline-block;min-width:96px}
.ct .shots{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
.ct .shots figure{margin:0;break-inside:avoid}
.ct .shots img{width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:6px;display:block}
.ct .shots figcaption{font-size:12px;color:#505966;margin-top:2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ct .nt h1{font-size:34px;margin:8mm 0 10mm}
.ct .nt .lead{font-size:17px;line-height:1.7;margin-bottom:10mm}
.ct .nt table.kv th,.ct .nt table.kv td{font-size:17px;padding:12px 10px}
.ct .nt table.kv th{width:120px}
.ct .nt .bye{font-size:17px;line-height:1.7;margin-top:10mm}
.ct .nt .who{text-align:right;font-size:17px;font-weight:600;margin-top:14mm}
@page{size:A4;margin:12mm}
@media (max-width:860px){.ct .page{padding:20px 16px;min-height:0;margin:8px auto}.ct .shots{grid-template-columns:repeat(2,1fr)}.ct{overflow-x:auto}}
@media print{
  html[data-mood],html[data-mood] body{background:#fff!important}
  .ct .no-print{display:none}
  .ct .page{width:auto;min-height:0;margin:0;padding:0;box-shadow:none;break-after:page}
  .ct .page:last-child{break-after:auto}
  .ct .cover{min-height:250mm}
}
`;

// 시각이 붙은 값(접수 시각 등)은 한국 날짜로 바꿔 찍어요. 날짜만 있는 값은 UTC 자정이라 9시간을 더해도 같은 날이에요.
const kstYmd = (v: string) => (v.length > 10 && !Number.isNaN(Date.parse(v)) ? new Date(Date.parse(v) + 9 * 3600_000).toISOString().slice(0, 10) : v);
export const kDay = (v: string | null | undefined) => {
  if (!v) return '';
  const d = kstYmd(v);
  return `${d.slice(0, 4)}년 ${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일`;
};
export interface Company {
  name: string;
  ceo?: string;
  phone: string;
  address: string;
  bizNo?: string;
}
