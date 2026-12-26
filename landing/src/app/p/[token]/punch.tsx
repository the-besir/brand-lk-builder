'use client';

import { useRef, useState, useTransition } from 'react';
import { PUNCH_LOCATIONS } from '@the-besir/shared';
import { asUploadSign, punchCreate } from './actions';
import { shrink } from './as-form';
import type { SharePunch } from './data';

const md = (v: string) => `${Number(v.slice(5, 7))}/${Number(v.slice(8, 10))}`;

/** 손볼 곳 목록 (남은 것 먼저, 처리한 것은 접어 둔다) + 공사 중이면 손님이 적는 폼 */
export function PunchList({ token, p }: { token: string; p: SharePunch }) {
  const [showDone, setShowDone] = useState(false);
  const open = p.items.filter((i) => i.status === 'OPEN');
  const done = p.items.filter((i) => i.status === 'DONE');
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {p.items.length === 0 && (
        <p className="mut" style={{ margin: 0, fontSize: 14, lineHeight: 1.6 }}>
          현장에서 눈에 띄는 마무리 거리 · 하자가 있으면 사진과 함께 남겨 주세요. 담당자가 보고 준공 전에 처리해 드려요.
        </p>
      )}
      {open.map((i) => (
        <Item key={i.id} i={i} />
      ))}
      {done.length > 0 && (
        <button
          onClick={() => setShowDone((v) => !v)}
          style={{ alignSelf: 'flex-start', border: 'none', background: 'none', padding: 0, color: 'inherit', textDecoration: 'underline', fontSize: 14, cursor: 'pointer' }}
        >
          {showDone ? '처리한 것 접기' : `처리한 것 ${done.length}건 보기`}
        </button>
      )}
      {showDone && done.map((i) => <Item key={i.id} i={i} />)}
      {p.canAdd && <PunchForm token={token} />}
    </div>
  );
}

function Item({ i }: { i: SharePunch['items'][number] }) {
  const ok = i.status === 'DONE';
  return (
    <div style={{ padding: 12, borderRadius: 12, border: '1px solid var(--line)', display: 'flex', flexDirection: 'column', gap: 8, opacity: ok ? 0.8 : 1 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap' }}>
        <span className="mut" style={{ fontSize: 13 }}>
          #{i.no}
        </span>
        {i.location && <b style={{ fontSize: 15 }}>{i.location}</b>}
        <span style={{ fontSize: 15, flex: 1, minWidth: 160 }}>{i.content}</span>
        <span
          style={{
            fontSize: 12,
            padding: '2px 8px',
            borderRadius: 999,
            whiteSpace: 'nowrap',
            background: ok ? 'color-mix(in srgb, #2f7d4a 15%, transparent)' : 'color-mix(in srgb, #e7a520 18%, transparent)',
          }}
        >
          {ok ? `처리했어요${i.doneAt ? ` · ${md(i.doneAt.slice(0, 10))}` : ''}` : i.dueDate ? `${md(i.dueDate)}까지 처리 예정` : '처리 예정'}
        </span>
      </div>
      {i.source === 'customer' && !ok && (
        <span className="mut" style={{ fontSize: 12 }}>
          남겨 주신 내용이에요
        </span>
      )}
      {ok && i.doneNote && <span style={{ fontSize: 13 }}>처리: {i.doneNote}</span>}
      {i.photos.some((ph) => ph.url) && (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {i.photos
            .filter((ph) => ph.url)
            .map((ph) => (
              <a key={ph.id} href={ph.url!} target="_blank" rel="noreferrer" style={{ position: 'relative' }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={ph.url!} alt={`${ph.kind} 사진`} style={{ width: 72, height: 72, objectFit: 'cover', borderRadius: 12 }} />
                <span style={{ position: 'absolute', left: 4, top: 4, fontSize: 12, padding: '0 5px', borderRadius: 12, color: '#fff', background: ph.kind === '후' ? 'var(--tb-success-text)' : 'rgba(0,0,0,.6)' }}>
                  {ph.kind === '후' ? '처리 후' : '처리 전'}
                </span>
              </a>
            ))}
        </div>
      )}
    </div>
  );
}

function PunchForm({ token }: { token: string }) {
  const [open, setOpen] = useState(false);
  const [busy, start] = useTransition();
  const [uploading, setUploading] = useState(false);
  const [done, setDone] = useState<number | null>(null);
  const [photos, setPhotos] = useState<{ id: string; preview: string }[]>([]);
  const [f, setF] = useState({ location: '', content: '' });
  const fileRef = useRef<HTMLInputElement>(null);

  const pick = async (files: FileList | null) => {
    if (!files?.length) return;
    setUploading(true);
    try {
      for (const file of Array.from(files).slice(0, 5 - photos.length)) {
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
    if (f.content.trim().length < 2) return alert('어떤 곳을 손봐야 하는지 적어 주세요.');
    start(async () => {
      const r = await punchCreate(token, { location: f.location || undefined, content: f.content.trim(), photoIds: photos.map((p) => p.id) });
      if (!r.ok) return alert(r.message);
      setDone(r.no);
      setOpen(false);
      setPhotos([]);
      setF({ location: '', content: '' });
    });
  };

  const input = { width: '100%', padding: '10px 12px', borderRadius: 12, border: '1px solid var(--line)', fontSize: 15, background: 'var(--bg)', color: 'inherit' } as const;

  if (!open)
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {done && (
          <div style={{ padding: 12, borderRadius: 12, background: 'color-mix(in srgb, var(--acc) 12%, transparent)', fontSize: 14 }}>
            <b>#{done}</b> 로 남겼어요. 담당자가 확인하고 처리할게요.
          </div>
        )}
        <button className="btn" onClick={() => setOpen(true)} style={{ padding: 12, fontSize: 15, fontWeight: 600 }}>
          손볼 곳 남기기
        </button>
      </div>
    );
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div role="group" aria-label="위치" style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {PUNCH_LOCATIONS.map((l) => (
          <button
            key={l}
            type="button"
            onClick={() => setF({ ...f, location: f.location === l ? '' : l })}
            style={{
              padding: '6px 12px',
              borderRadius: 999,
              fontSize: 14,
              border: '1px solid var(--line)',
              background: f.location === l ? 'var(--fg, #222)' : 'transparent',
              color: f.location === l ? 'var(--bg, #fff)' : 'inherit',
              cursor: 'pointer',
            }}
          >
            {l}
          </button>
        ))}
      </div>
      <textarea
        rows={3}
        value={f.content}
        maxLength={300}
        onChange={(e) => setF({ ...f, content: e.target.value })}
        placeholder="예: 안방 문이 끝까지 안 닫혀요"
        style={{ ...input, resize: 'vertical' }}
      />
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => pick(e.target.files)} />
        {photos.map((p) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={p.id} src={p.preview} alt="" style={{ width: 56, height: 56, objectFit: 'cover', borderRadius: 12 }} />
        ))}
        {photos.length < 5 && (
          <button type="button" className="btn" onClick={() => fileRef.current?.click()} disabled={uploading} style={{ padding: '8px 14px' }}>
            {uploading ? '올리는 중' : '+ 사진'}
          </button>
        )}
      </div>
      <div style={{ display: 'flex', gap: 8 }}>
        <button className="btn" onClick={() => setOpen(false)} style={{ flex: 1, padding: 12 }}>
          닫기
        </button>
        <button className="btn acc" onClick={submit} disabled={busy || uploading} style={{ flex: 2, minHeight: 48, fontWeight: 600 }}>
          {busy ? '보내는 중' : '남기기'}
        </button>
      </div>
    </div>
  );
}
