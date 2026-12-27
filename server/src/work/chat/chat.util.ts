/** 채팅에서 쓰는 작은 계산들 (DB 없이 시험할 수 있게 따로 둔다) */

const DOW = ['일', '월', '화', '수', '목', '금', '토'];

/** 한국 시각으로 본 날짜 · 시각 조각 */
const kst = (d: Date) => {
  const k = new Date(d.getTime() + 9 * 3600_000);
  return {
    y: k.getUTCFullYear(),
    m: k.getUTCMonth() + 1,
    d: k.getUTCDate(),
    dow: DOW[k.getUTCDay()],
    h: k.getUTCHours(),
    min: k.getUTCMinutes(),
  };
};

/** 2026.12.22 (월) */
export const kstDay = (d: Date) => {
  const k = kst(d);
  return `${k.y}.${k.m}.${k.d} (${k.dow})`;
};

/** 오전 9:05 */
export const kstTime = (d: Date) => {
  const k = kst(d);
  return `${k.h < 12 ? '오전' : '오후'} ${k.h % 12 || 12}:${String(k.min).padStart(2, '0')}`;
};

/** 20261222 */
export const kstStamp = (d: Date) => {
  const k = kst(d);
  return `${k.y}${String(k.m).padStart(2, '0')}${String(k.d).padStart(2, '0')}`;
};

/**
 * 말 안의 '@이름' 으로 부른 사람 찾기. 긴 이름부터 맞춰 본다(박실장 · 박실장님 같은 겹침).
 * 이름 뒤에는 빈칸 · 문장 끝 · 문장부호가 와야 한다
 */
export function parseMentions(
  text: string,
  people: { id: string; name: string }[],
) {
  const out = new Set<string>();
  if (!text.includes('@')) return [];
  const sorted = [...people]
    .filter((p) => p.name.trim())
    .sort((a, b) => b.name.length - a.name.length);
  let rest = text;
  for (const p of sorted) {
    const at = `@${p.name}`;
    let i = rest.indexOf(at);
    while (i >= 0) {
      const next = rest[i + at.length];
      if (next === undefined || /[\s.,!?·:;)]/.test(next)) {
        out.add(p.id);
        // 같은 자리를 짧은 이름이 다시 잡지 않게 지운다
        rest =
          rest.slice(0, i) + ' '.repeat(at.length) + rest.slice(i + at.length);
      }
      i = rest.indexOf(at, i + 1);
    }
  }
  return [...out];
}

/** 목록 · 알림에 보일 한 줄: 글이 없으면 붙인 것으로 */
export function previewText(
  text: string,
  files: { image: boolean }[] | { count: number; images: number },
) {
  const t = text.trim().replace(/\s+/g, ' ');
  if (t) return t.length > 80 ? `${t.slice(0, 80)} (생략)` : t;
  const n = Array.isArray(files) ? files.length : files.count;
  const img = Array.isArray(files)
    ? files.filter((f) => f.image).length
    : files.images;
  if (!n) return '';
  if (img === n) return `사진 ${n}장`;
  if (!img) return `파일 ${n}개`;
  return `사진 · 파일 ${n}개`;
}

export interface ExportRow {
  at: Date;
  name: string | null;
  text: string;
  files: string[];
  deleted: boolean;
  redacted: boolean;
  edited: boolean;
}

/** 대화 내보내기 글 (날짜마다 구분선) */
export function exportText(roomName: string, rows: ExportRow[], now: Date) {
  const lines = [
    `${roomName} 대화`,
    `내보낸 때: ${kstDay(now)} ${kstTime(now)} · 대화 ${rows.length}개`,
    '',
  ];
  let day = '';
  for (const r of rows) {
    const d = kstDay(r.at);
    if (d !== day) {
      if (day) lines.push('');
      lines.push(`---------- ${d} ----------`);
      day = d;
    }
    const who = r.redacted ? '이름 지움' : (r.name ?? '알 수 없음');
    let body: string;
    if (r.redacted) body = '(파기된 말이에요)';
    else if (r.deleted) body = '(지운 말이에요)';
    else {
      body = r.text;
      if (r.files.length)
        body += `${body ? ' ' : ''}[첨부: ${r.files.join(', ')}]`;
      if (r.edited) body += ' (수정됨)';
    }
    lines.push(`[${kstTime(r.at)}] ${who}: ${body}`);
  }
  return lines.join('\r\n');
}

/** 내려받을 파일 이름: 쓸 수 없는 글자는 빼고 */
export const exportName = (roomName: string, now: Date) =>
  `${
    roomName
      .replace(/[\\/:*?"<>|\r\n\t]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 60) || '채팅방'
  }-대화-${kstStamp(now)}.txt`;
