'use client';

import { useState } from 'react';
import { zipNames, zipParts } from '@the-besir/shared';

const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic' };

/** 사진을 한 번에 받기 (ZIP). 손님 브라우저에서 묶는다 */
export function SaveAll({ files, name }: { files: { name: string; url: string }[]; name: string }) {
  const [msg, say] = useState('');
  const [busy, set] = useState(false);
  const run = async () => {
    set(true);
    const got: { name: string; data: Uint8Array }[] = [];
    let miss = 0;
    for (const [i, f] of files.entries()) {
      say(`${i + 1} / ${files.length} 받는 중`);
      try {
        const r = await fetch(f.url);
        if (!r.ok) throw new Error();
        const b = await r.blob();
        const ext = EXT[b.type] ?? 'jpg';
        got.push({ name: /\.\w{3,4}$/.test(f.name) ? f.name : `${f.name}.${ext}`, data: new Uint8Array(await b.arrayBuffer()) });
      } catch {
        miss++;
      }
    }
    if (got.length) {
      const names = zipNames(got.map((g) => g.name));
      const url = URL.createObjectURL(new Blob(zipParts(got.map((g, i) => ({ name: names[i]!, data: g.data }))) as BlobPart[], { type: 'application/zip' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `${name}.zip`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    }
    say(!got.length ? '받지 못했어요. 연결을 확인해 주세요.' : miss ? `${got.length}장을 받았어요. ${miss}장은 받지 못했어요.` : `${got.length}장을 받았어요.`);
    set(false);
  };
  return (
    <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginTop: 12 }}>
      <button type="button" className="btn" disabled={busy} onClick={run} style={{ minHeight: 44 }}>
        {name} 모두 받기
      </button>
      <span role="status" className="mut" style={{ fontSize: 13 }}>
        {msg}
      </span>
    </div>
  );
}
