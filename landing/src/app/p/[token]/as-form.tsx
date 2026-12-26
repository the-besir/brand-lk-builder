'use client';

import { useRef, useState, useTransition } from 'react';
import { asCreate, asUploadSign } from './actions';

/** 손님이 고르는 부위 (서버에는 공종으로 들어간다) */
const PARTS: [string, string][] = [
  ['', '잘 모르겠어요'],
  ['욕실', '욕실 · 방수'],
  ['설비', '수도 · 배관 · 보일러'],
  ['전기·조명', '전기 · 조명'],
  ['목공', '문 · 몰딩 · 목공'],
  ['창호·중문', '창호 · 중문'],
  ['도배', '도배'],
  ['바닥', '바닥'],
  ['타일', '타일'],
  ['주방가구', '주방 · 싱크대'],
  ['맞춤가구', '붙박이장 · 가구'],
  ['도장·필름', '페인트 · 필름'],
  ['기타·관리', '기타'],
];

/** 긴 변 2000px JPEG 로 줄여 올린다(실패하면 원본) */
export async function shrink(file: File) {
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k);
    c.height = Math.round(bmp.height * k);
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
    const b = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/jpeg', 0.85));
    if (b) return { blob: b, mime: 'image/jpeg', width: c.width, height: c.height, name: file.name.replace(/\.[^.]+$/, '') + '.jpg' };
  } catch {
    // 브라우저가 못 읽는 형식이면 원본
  }
  return { blob: file as Blob, mime: file.type || 'image/jpeg', width: undefined, height: undefined, name: file.name };
}

/** A/S 접수 폼 (고객 페이지) */
export function AsForm({ token, customerName }: { token: string; customerName: string | null }) {
  const [open, setOpen] = useState(false);
  const [busy, start] = useTransition();
  const [uploading, setUploading] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [photos, setPhotos] = useState<{ id: string; preview: string }[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  const [f, setF] = useState({ trade: '', title: '', content: '', reporterName: customerName ?? '', reporterPhone: '' });

  const pick = async (files: FileList | null) => {
    if (!files?.length) return;
    setUploading(true);
    try {
      for (const file of Array.from(files).slice(0, 10 - photos.length)) {
        const s = await shrink(file);
        const r = await asUploadSign(token, { name: s.name, mime: s.mime, size: s.blob.size, width: s.width, height: s.height });
        if (!r.ok) {
          alert(r.message);
          break;
        }
        const fd = new FormData();
        fd.append('cacheControl', '3600');
        fd.append('', s.blob, s.name);
        const up = await fetch(r.uploadUrl, { method: 'PUT', body: fd });
        if (!up.ok) {
          alert('사진을 올리지 못했어요. 잠시 뒤 다시 해 주세요.');
          break;
        }
        setPhotos((ps) => [...ps, { id: r.id, preview: URL.createObjectURL(file) }]);
      }
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const submit = () => {
    if (!f.title.trim()) return alert('어떤 문제인지 한 줄로 적어 주세요.');
    start(async () => {
      const r = await asCreate(token, {
        title: f.title.trim(),
        content: f.content.trim() || undefined,
        trade: f.trade || undefined,
        reporterName: f.reporterName.trim() || undefined,
        reporterPhone: f.reporterPhone.trim() || undefined,
        photoIds: photos.map((p) => p.id),
      });
      if (!r.ok) return alert(r.message);
      setDone(r.no);
      setOpen(false);
      setPhotos([]);
      setF({ ...f, trade: '', title: '', content: '' });
    });
  };

  const input = { width: '100%', padding: '10px 12px', borderRadius: 12, border: '1px solid var(--line)', fontSize: 15, background: 'var(--bg)', color: 'inherit' } as const;

  if (!open) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {done && (
          <div style={{ padding: 12, borderRadius: 12, background: 'color-mix(in srgb, var(--acc) 12%, transparent)', fontSize: 14 }}>
            <b>{done}</b> 로 접수했어요. 담당자가 확인하고 연락드릴게요.
          </div>
        )}
        <button className="btn" onClick={() => setOpen(true)} style={{ padding: '12px', fontSize: 15, fontWeight: 600 }}>
          A/S 접수하기
        </button>
      </div>
    );
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <label style={{ fontSize: 13 }}>
        어디인가요
        <select value={f.trade} onChange={(e) => setF({ ...f, trade: e.target.value })} style={input}>
          {PARTS.map(([v, l]) => (
            <option key={l} value={v}>
              {l}
            </option>
          ))}
        </select>
      </label>
      <label style={{ fontSize: 13 }}>
        어떤 문제인가요
        <input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="예: 욕실 실리콘에 곰팡이가 생겼어요" style={input} maxLength={100} />
      </label>
      <label style={{ fontSize: 13 }}>
        자세히 (선택)
        <textarea value={f.content} onChange={(e) => setF({ ...f, content: e.target.value })} rows={3} placeholder="위치, 언제부터, 방문 가능한 시간" style={input} maxLength={2000} />
      </label>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(168px, 1fr))', gap: '10px 8px' }}>
        <label style={{ fontSize: 13 }}>
          이름
          <input value={f.reporterName} onChange={(e) => setF({ ...f, reporterName: e.target.value })} style={input} maxLength={30} />
        </label>
        <label style={{ fontSize: 13 }}>
          연락처
          <input value={f.reporterPhone} onChange={(e) => setF({ ...f, reporterPhone: e.target.value })} inputMode="tel" placeholder="010-0000-0000" style={input} maxLength={20} />
        </label>
      </div>
      <div>
        <div style={{ fontSize: 13, marginBottom: 6 }}>사진 (10장까지)</div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {photos.map((p) => (
            <div key={p.id} style={{ width: 72, height: 72, borderRadius: 12, overflow: 'hidden', position: 'relative' }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.preview} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              <button
                onClick={() => setPhotos((ps) => ps.filter((x) => x.id !== p.id))}
                style={{ position: 'absolute', right: 2, top: 2, border: 0, borderRadius: 99, width: 20, height: 20, background: 'rgba(0,0,0,.6)', color: '#fff' }}
              >
                ×
              </button>
            </div>
          ))}
          {photos.length < 10 && (
            <button
              onClick={() => fileRef.current?.click()}
              disabled={uploading}
              style={{ width: 72, height: 72, borderRadius: 12, border: '1px dashed var(--line)', background: 'transparent', color: 'inherit', fontSize: 13 }}
            >
              {uploading ? '올리는 중' : '+ 사진'}
            </button>
          )}
          <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => pick(e.target.files)} />
        </div>
      </div>
      <div style={{ display: 'flex', gap: 8 }}>
        <button className="btn" onClick={() => setOpen(false)} style={{ flex: 1, padding: 12, background: 'transparent' }}>
          취소
        </button>
        <button className="btn acc" onClick={submit} disabled={busy || uploading} style={{ flex: 2, minHeight: 48, fontWeight: 600 }}>
          {busy ? '접수 중…' : '접수하기'}
        </button>
      </div>
    </div>
  );
}
