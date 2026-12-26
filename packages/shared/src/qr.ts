/**
 * QR 코드 만들기 (바이트 방식 · 오류 정정 M · 1~10판). 출퇴근 QR 처럼 짧은 주소만 담는다.
 * 돌려주는 값은 true 가 검은 칸인 네모 표.
 */
const TOTAL = [0, 26, 44, 70, 100, 134, 172, 196, 242, 292, 346];
const ECC = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26];
const BLOCKS = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5];
const ALIGN = [[], [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];

const mul = (x: number, y: number) => {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z & 0xff;
};
function ecc(data: number[], n: number) {
  const div = Array<number>(n - 1).fill(0).concat(1);
  let root = 1;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      div[j] = mul(div[j]!, root);
      if (j + 1 < n) div[j]! ^= div[j + 1]!;
    }
    root = mul(root, 2);
  }
  const out = Array<number>(n).fill(0);
  for (const b of data) {
    const f = b ^ out.shift()!;
    out.push(0);
    div.forEach((c, i) => (out[i]! ^= mul(c, f)));
  }
  return out;
}
const MASK = [
  (x: number, y: number) => (x + y) % 2 === 0,
  (_: number, y: number) => y % 2 === 0,
  (x: number) => x % 3 === 0,
  (x: number, y: number) => (x + y) % 3 === 0,
  (x: number, y: number) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x: number, y: number) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x: number, y: number) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x: number, y: number) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

export function qrMatrix(text: string): boolean[][] {
  const bytes = [...unescape(encodeURIComponent(text))].map((c) => c.charCodeAt(0));
  let v = 1;
  const room = (n: number) => TOTAL[n]! - ECC[n]! * BLOCKS[n]!;
  while (v <= 10 && bytes.length + (v > 9 ? 3 : 2) > room(v)) v++;
  if (v > 10) throw new Error('QR 에 담기에는 글이 너무 길어요.');
  // 데이터 비트: 방식(0100) + 길이 + 글 + 끝 + 채움
  const bits: number[] = [];
  const put = (val: number, n: number) => {
    for (let i = n - 1; i >= 0; i--) bits.push((val >>> i) & 1);
  };
  put(4, 4);
  put(bytes.length, v > 9 ? 16 : 8);
  bytes.forEach((b) => put(b, 8));
  const cap = room(v) * 8;
  put(0, Math.min(4, cap - bits.length));
  while (bits.length % 8) bits.push(0);
  for (let p = 0xec; bits.length < cap; p ^= 0xec ^ 0x11) put(p, 8);
  const data = Array.from({ length: cap / 8 }, (_, i) => bits.slice(i * 8, i * 8 + 8).reduce((a, b) => a * 2 + b, 0));
  // 묶음으로 나눠 오류 정정 값을 붙이고 섞는다
  const nb = BLOCKS[v]!;
  const short = Math.floor(data.length / nb);
  const longs = data.length % nb;
  const blocks: number[][] = [];
  for (let i = 0, k = 0; i < nb; i++) {
    const len = short + (i >= nb - longs ? 1 : 0);
    blocks.push(data.slice(k, k + len));
    k += len;
  }
  const eccs = blocks.map((b) => ecc(b, ECC[v]!));
  const all: number[] = [];
  for (let i = 0; i <= short; i++) for (const b of blocks) if (i < b.length) all.push(b[i]!);
  for (let i = 0; i < ECC[v]!; i++) for (const e of eccs) all.push(e[i]!);

  const n = v * 4 + 17;
  const m = Array.from({ length: n }, () => Array<boolean>(n).fill(false));
  const fixed = Array.from({ length: n }, () => Array<boolean>(n).fill(false));
  const set = (x: number, y: number, on: boolean) => {
    m[y]![x] = on;
    fixed[y]![x] = true;
  };
  for (let i = 0; i < n; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]] as const)
    for (let dy = -4; dy <= 4; dy++)
      for (let dx = -4; dx <= 4; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        const d = Math.max(Math.abs(dx), Math.abs(dy));
        if (x >= 0 && x < n && y >= 0 && y < n) set(x, y, d !== 2 && d !== 4);
      }
  const al = ALIGN[v]!;
  al.forEach((ax, i) =>
    al.forEach((ay, j) => {
      const last = al.length - 1;
      if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }),
  );
  const format = (mask: number) => {
    // 오류 정정 M 은 0
    let rem = mask;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const f = ((mask << 10) | rem) ^ 0x5412;
    const bit = (i: number) => ((f >>> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) set(8, i, bit(i));
    set(8, 7, bit(6));
    set(8, 8, bit(7));
    set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(n - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, n - 15 + i, bit(i));
    set(8, n - 8, true);
  };
  format(0);
  if (v >= 7) {
    let rem = v;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const f = (v << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const a = n - 11 + (i % 3);
      const b = Math.floor(i / 3);
      const on = ((f >>> i) & 1) === 1;
      set(a, b, on);
      set(b, a, on);
    }
  }
  let k = 0;
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let q = 0; q < n; q++)
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const y = ((right + 1) & 2) === 0 ? n - 1 - q : q;
        if (!fixed[y]![x] && k < all.length * 8) {
          m[y]![x] = ((all[k >>> 3]! >>> (7 - (k & 7))) & 1) === 1;
          k++;
        }
      }
  }
  // 덮개 8가지 가운데 벌점이 가장 적은 것
  const flip = (mask: number) => {
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (!fixed[y]![x] && MASK[mask]!(x, y)) m[y]![x] = !m[y]![x];
  };
  const score = () => {
    let s = 0;
    let dark = 0;
    for (let a = 0; a < n; a++)
      for (const at of [(i: number) => m[a]![i]!, (i: number) => m[i]![a]!]) {
        let run = 0;
        let line = '';
        for (let i = 0; i < n; i++) {
          run = i && at(i) === at(i - 1) ? run + 1 : 1;
          if (run === 5) s += 3;
          else if (run > 5) s++;
          line += at(i) ? '1' : '0';
        }
        for (let i = 0; i + 11 <= n; i++) if (['10111010000', '00001011101'].includes(line.slice(i, i + 11))) s += 40;
      }
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        if (m[y]![x]) dark++;
        if (x + 1 < n && y + 1 < n && m[y]![x] === m[y]![x + 1] && m[y]![x] === m[y + 1]![x] && m[y]![x] === m[y + 1]![x + 1]) s += 3;
      }
    return s + Math.floor(Math.abs((dark * 100) / (n * n) - 50) / 5) * 10;
  };
  let best = 0;
  let low = Infinity;
  for (let i = 0; i < 8; i++) {
    flip(i);
    format(i);
    const s = score();
    if (s < low) {
      low = s;
      best = i;
    }
    flip(i);
  }
  flip(best);
  format(best);
  return m;
}

/** QR 을 한 줄 SVG 길로 (여백 4칸 포함). viewBox 는 0 0 size size */
export function qrPath(text: string) {
  const m = qrMatrix(text);
  let d = '';
  m.forEach((row, y) => row.forEach((on, x) => on && (d += `M${x + 4} ${y + 4}h1v1h-1z`)));
  return { d, size: m.length + 8 };
}
