'use client';

import { useRef, useState } from 'react';
import { VENDOR_KINDS, type VendorKind } from '@the-besir/shared';
import { Icon, toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { tel } from './interior';
import { Modal, errMsg, saveFile, type TeamVendor } from './team-kit';

/** 명단 한 줄 (서버 ImportRowDto) */
export interface ImportRow {
  name: string;
  alias?: string;
  trades?: string;
  contactName?: string;
  phone?: string;
  unitPrice?: string;
  bankAccount?: string;
  memo?: string;
  address?: string;
  homepage?: string;
}

/** 양식의 열. 내려받은 명단을 고쳐 다시 올릴 수 있게 순서와 이름이 같다 */
const COLS: [keyof ImportRow, string, string[]][] = [
  ['name', '업체명', ['업체명', '업체', '상호', '이름', '거래처', '거래처명', '팀명']],
  ['alias', '별칭', ['별칭', '별명']],
  ['trades', '공정 · 품목', ['공정', '공종', '품목', '취급품목', '분야', '공정·품목']],
  ['contactName', '담당자', ['담당자', '담당', '대표', '대표자']],
  ['phone', '전화', ['전화', '전화번호', '연락처', '휴대폰', '핸드폰']],
  ['unitPrice', '단가', ['단가', '일당']],
  ['bankAccount', '계좌', ['계좌', '계좌번호']],
  ['memo', '메모', ['메모', '비고']],
  ['address', '주소', ['주소']],
  ['homepage', '홈페이지', ['홈페이지', '사이트', '웹사이트']],
];
const PHONE = /^(\+?82[-\s]?)?0?1[016789][-\s.]?\d{3,4}[-\s.]?\d{4}$|^0\d{1,2}[-\s.]?\d{3,4}[-\s.]?\d{4}$/;
const norm = (s: string) => s.replace(/[\s·.()/]/g, '').toLowerCase();

/* ───────── 읽기 ───────── */

/** 쉼표 · 탭으로 나눈 글 → 칸 배열 (따옴표 안의 쉼표 · 줄바꿈을 지킨다) */
function parseCsv(text: string): string[][] {
  const sep = text.includes('\t') && !text.split('\n')[0]!.includes(',') ? '\t' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  row.push(cell);
  rows.push(row);
  return rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some(Boolean));
}

/** 표(첫 줄이 열 이름이면 이름으로, 아니면 양식 순서로) → 명단 */
function tableToRows(table: string[][]): ImportRow[] {
  if (!table.length) return [];
  const head = table[0]!.map(norm);
  const map = COLS.map(([, , names]) => head.findIndex((h) => names.some((n) => norm(n) === h)));
  const hasHead = map[0]! >= 0;
  const body = hasHead ? table.slice(1) : table;
  return body
    .map((r) => {
      const o: ImportRow = { name: '' };
      COLS.forEach(([key], i) => {
        const v = (hasHead ? (map[i]! >= 0 ? r[map[i]!] : '') : r[i]) ?? '';
        if (v) o[key] = v;
      });
      return o;
    })
    .filter((o) => o.name);
}

/** 붙여넣은 목록. 한 줄에 "업체명 담당자 전화" */
export function parsePaste(text: string): ImportRow[] {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return [];
  if (lines.some((l) => l.includes('\t')) || lines.every((l) => l.split(',').length >= 3)) return tableToRows(parseCsv(lines.join('\n')));
  return lines
    .map((l) => {
      // 전화번호를 먼저 떼어 낸다 (띄어 쓴 번호도)
      const m = l.match(/(\+?82[-\s]?)?0\d{1,2}[-\s.]?\d{3,4}[-\s.]?\d{4}/);
      const rest = (m ? l.replace(m[0], ' ') : l).split(/\s{2,}|\s*[,/|]\s*|\s+/).filter(Boolean);
      const o: ImportRow = { name: rest[0] ?? '' };
      if (rest.length > 1) o.contactName = rest.slice(1).join(' ');
      if (m) o.phone = m[0];
      return o;
    })
    .filter((o) => o.name);
}

/** 폰 주소록(.vcf) */
export function parseVcf(text: string): ImportRow[] {
  const out: ImportRow[] = [];
  // 접힌 줄(다음 줄이 빈칸으로 시작)을 편다
  const cards = text.replace(/\r?\n[ \t]/g, '').split(/BEGIN:VCARD/i).slice(1);
  for (const c of cards) {
    const get = (k: string) => {
      const m = c.match(new RegExp(`^${k}(?:;[^:\\n]*)?:(.*)$`, 'im'));
      return m ? m[1]!.replace(/\\([,;])/g, '$1').replace(/\\n/gi, ' ').trim() : '';
    };
    const fn = get('FN') || get('N').split(';').filter(Boolean).reverse().join('');
    const org = get('ORG').replace(/;+$/, '').replace(/;/g, ' ');
    const name = org || fn;
    if (!name) continue;
    const o: ImportRow = { name };
    if (org && fn && fn !== org) o.contactName = fn;
    const phone = get('TEL');
    if (phone) o.phone = phone;
    const note = get('NOTE');
    if (note) o.memo = note.slice(0, 200);
    const title = get('TITLE');
    if (title) o.trades = title;
    out.push(o);
  }
  return out;
}

/** 엑셀(.xlsx) 첫 시트 → 표. 압축을 브라우저 기능으로 풀어 읽는다 */
async function readXlsx(buf: ArrayBuffer): Promise<string[][]> {
  const u8 = new Uint8Array(buf);
  const dv = new DataView(buf);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 66_000); i--)
    if (dv.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  if (eocd < 0) throw new Error('엑셀 파일을 읽지 못했어요.');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const files = new Map<string, { method: number; size: number; at: number }>();
  const dec = new TextDecoder();
  for (let i = 0; i < count; i++) {
    const method = dv.getUint16(p + 10, true);
    const size = dv.getUint32(p + 20, true);
    const n = dv.getUint16(p + 28, true);
    const x = dv.getUint16(p + 30, true);
    const c = dv.getUint16(p + 32, true);
    const at = dv.getUint32(p + 42, true);
    files.set(dec.decode(u8.subarray(p + 46, p + 46 + n)), { method, size, at });
    p += 46 + n + x + c;
  }
  const read = async (name: string) => {
    const f = files.get(name);
    if (!f) return '';
    const start = f.at + 30 + dv.getUint16(f.at + 26, true) + dv.getUint16(f.at + 28, true);
    const raw = u8.subarray(start, start + f.size);
    if (f.method === 0) return dec.decode(raw);
    const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Response(stream).text();
  };
  const xml = (s: string) => new DOMParser().parseFromString(s, 'application/xml');
  const shared = [...xml(await read('xl/sharedStrings.xml')).getElementsByTagName('si')].map((si) => [...si.getElementsByTagName('t')].map((t) => t.textContent ?? '').join(''));
  const sheetName = [...files.keys()].filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort()[0];
  if (!sheetName) throw new Error('엑셀 파일에 시트가 없어요.');
  const table: string[][] = [];
  for (const r of xml(await read(sheetName)).getElementsByTagName('row')) {
    const row: string[] = [];
    for (const c of r.getElementsByTagName('c')) {
      const ref = c.getAttribute('r') ?? '';
      const letters = ref.replace(/\d/g, '');
      let col = 0;
      for (const ch of letters) col = col * 26 + (ch.charCodeAt(0) - 64);
      const t = c.getAttribute('t');
      const v = c.getElementsByTagName('v')[0]?.textContent ?? '';
      const val = t === 's' ? (shared[Number(v)] ?? '') : t === 'inlineStr' ? (c.getElementsByTagName('t')[0]?.textContent ?? '') : v;
      row[(col || row.length + 1) - 1] = val.trim();
    }
    table.push(Array.from(row, (x) => x ?? ''));
  }
  return table.filter((r) => r.some(Boolean));
}

export async function readFile(file: File): Promise<ImportRow[]> {
  const n = file.name.toLowerCase();
  if (n.endsWith('.vcf')) return parseVcf(await file.text());
  if (n.endsWith('.xlsx')) return tableToRows(await readXlsx(await file.arrayBuffer()));
  if (n.endsWith('.xls')) throw new Error('옛 엑셀(.xls)은 읽지 못해요. 엑셀에서 .xlsx 나 CSV 로 저장해 올려 주세요.');
  return tableToRows(parseCsv((await file.text()).replace(/^\uFEFF/, '')));
}

/* ───────── 내려받기 ───────── */

const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
const csv = (rows: string[][]) => `\uFEFF${rows.map((r) => r.map(esc).join(',')).join('\r\n')}\r\n`;

export const downloadBlank = (kind: VendorKind) => saveFile(`${VENDOR_KINDS[kind]}-명단-양식.csv`, csv([COLS.map(([, label]) => label)]), 'text/csv;charset=utf-8');

export function downloadList(kind: VendorKind, list: TeamVendor[]) {
  const rows = list.map((v) => [v.name, v.alias, v.trades.join(', '), v.contactName ?? '', tel(v.phone), v.unitPrice ? String(v.unitPrice) : '', v.bankAccount ?? '', v.memo ?? '', v.address, v.homepage]);
  saveFile(`${VENDOR_KINDS[kind]}-명단.csv`, csv([COLS.map(([, label]) => label), ...rows]), 'text/csv;charset=utf-8');
}

/** 연락처 파일(.vcf) 만들기 */
export function downloadVcf(list: TeamVendor[]) {
  const e = (s: string) => s.replace(/([,;\\])/g, '\\$1').replace(/\n/g, '\\n');
  const text = list
    .map((v) =>
      [
        'BEGIN:VCARD',
        'VERSION:3.0',
        `FN:${e(v.contactName ? `${v.contactName} (${v.name})` : v.name)}`,
        `N:${e(v.contactName ?? v.name)};;;;`,
        `ORG:${e(v.name)}`,
        v.trades.length ? `TITLE:${e(v.trades.join(' · '))}` : '',
        v.phone ? `TEL;TYPE=CELL:${v.phone}` : '',
        ...v.members.filter((m) => m.phone).map((m) => `TEL;TYPE=WORK:${m.phone}`),
        v.address ? `ADR;TYPE=WORK:;;${e(v.address)};;;;` : '',
        v.homepage ? `URL:${e(v.homepage)}` : '',
        'END:VCARD',
      ]
        .filter(Boolean)
        .join('\r\n'),
    )
    .join('\r\n');
  saveFile(list.length === 1 ? `${list[0]!.name}.vcf` : `연락처-${list.length}곳.vcf`, `${text}\r\n`, 'text/vcard;charset=utf-8');
}

/* ───────── 창 ───────── */

export function ImportModal({ kind, list, onClose, onDone }: { kind: VendorKind; list: TeamVendor[]; onClose: () => void; onDone: () => void }) {
  const [rows, setRows] = useState<ImportRow[] | null>(null);
  const [paste, setPaste] = useState('');
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const have = new Set(list.map((v) => v.name));
  const fresh = (rows ?? []).filter((r) => !have.has(r.name.trim())).length;
  const fix = (rows ?? []).length - fresh;

  const take = (r: ImportRow[]) => {
    if (!r.length) return toast('읽을 수 있는 줄이 없어요. 첫 칸에 업체 이름이 있는지 봐 주세요.');
    setRows(r.slice(0, 500));
  };
  const pick = async (f: File | undefined) => {
    if (!f) return;
    try {
      take(await readFile(f));
    } catch (e) {
      toast(errMsg(e));
    }
    if (file.current) file.current.value = '';
  };
  const save = async () => {
    if (!rows?.length) return toast('올릴 곳이 없어요.');
    setBusy(true);
    try {
      const r = await api<{ created: number; updated: string[] }>('team/vendors/import', {
        body: { kind, rows: rows.map((x) => ({ ...x, name: x.name.trim().slice(0, 60), phone: x.phone?.slice(0, 30), memo: x.memo?.slice(0, 1000) })) },
      });
      toast([r.created && `${r.created}곳을 등록했어요.`, r.updated.length && `${r.updated.length}곳을 고쳤어요.`].filter(Boolean).join(' ') || '바뀐 내용이 없어요.', 3500);
      onDone();
    } catch (e) {
      toast(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="명단 가져오기"
      sub="엑셀 · CSV 파일, 폰 주소록(.vcf), 또는 복사한 목록을 그대로 붙여넣어 한 번에 등록해요."
      onClose={onClose}
      foot={
        rows ? (
          <>
            <button className="btn ghost" data-guard-skip onClick={() => setRows(null)}>
              다시 고르기
            </button>
            <span className="grow" />
            <button className="btn ghost" onClick={onClose}>
              취소
            </button>
            <button className="btn acc" disabled={busy || !rows.length} onClick={() => void save()}>
              {[fresh && `${fresh}곳 등록`, fix && `${fix}곳 고치기`].filter(Boolean).join(' · ') || '저장'}
            </button>
          </>
        ) : undefined
      }
    >
      {!rows ? (
        <>
          <input ref={file} type="file" accept=".xlsx,.csv,.tsv,.txt,.vcf,text/csv,text/vcard" hidden data-guard-skip onChange={(e) => void pick(e.target.files?.[0])} />
          <div className="lk-tm-imp">
            <button type="button" className="big" onClick={() => file.current?.click()}>
              <Icon name="upload" size={20} />
              <b>파일 고르기</b>
              <small>엑셀(.xlsx) · CSV · 주소록(.vcf)</small>
            </button>
            <div className="col" style={{ gap: 8 }}>
              <button type="button" className="btn" onClick={() => downloadBlank(kind)}>
                <Icon name="download" size={16} />빈 양식 내려받기
              </button>
              <button type="button" className="btn" disabled={!list.length} onClick={() => downloadList(kind, list)}>
                <Icon name="download" size={16} />
                현재 명단 내려받기
              </button>
              <small className="xs mut">양식과 모양이 같아서, 내려받아 고친 뒤 다시 올릴 수 있어요. 엑셀에서 바로 열려요.</small>
            </div>
          </div>
          <div className="lk-tm-f full">
            <label htmlFor="lk-tm-paste">붙여넣기</label>
            <textarea id="lk-tm-paste" rows={5} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder={'한 줄에 한 곳씩 "업체명 담당자 전화" 순서로 적어요.\n예: 한빛목공 김반장 010-0000-0000'} />
            <div className="row">
              <span className="grow" />
              <button type="button" className="btn" disabled={!paste.trim()} onClick={() => take(parsePaste(paste))}>
                붙여넣은 내용 읽기
              </button>
            </div>
          </div>
        </>
      ) : (
        <>
          <p className="sm mut">
            {rows.length}줄을 읽었어요. 새로 등록 <b>{fresh}곳</b>
            {fix > 0 && ` · 이미 있어 내용만 고치는 곳 ${fix}곳. 비어 있는 칸은 지금 값을 그대로 둬요.`}
          </p>
          <ul className="lk-tm-prev">
            {rows.map((r, i) => {
              const dup = have.has(r.name.trim());
              return (
                <li key={i}>
                  <div className="col" style={{ gap: 2 }}>
                    <span className="row wrap" style={{ gap: 6 }}>
                      <b>{r.name}</b>
                      {r.alias && <span className="mut">{r.alias}</span>}
                      {r.trades && <span className="tag">{r.trades}</span>}
                      {dup && <span className="tag yel">고치기</span>}
                    </span>
                    <span className="sm mut">{[r.contactName, r.phone && (PHONE.test(r.phone.trim()) ? tel(r.phone) : r.phone), r.unitPrice && `단가 ${r.unitPrice}`, r.memo].filter(Boolean).join(' · ') || '연락처 없음'}</span>
                  </div>
                  <button type="button" className="lk-tm-ib" data-guard-skip aria-label={`${r.name} 빼기`} title="빼기" onClick={() => setRows(rows.filter((_, j) => j !== i))}>
                    <Icon name="x" size={16} />
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </Modal>
  );
}
