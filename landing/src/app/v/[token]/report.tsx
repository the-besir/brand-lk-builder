'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { shrink } from '../../p/[token]/as-form';
import { reportUploadSign, sendReport } from './actions';

export interface Report {
  by: string;
  text: string | null;
  done: boolean;
  photos: number;
  at: string;
}

const NAME_KEY = 'lk-vv-name';
const when = (iso: string) => {
  const d = new Date(new Date(iso).getTime() + 9 * 3600_000);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
};

/**
 * 공정 카드 아래: 보낸 보고 목록과 '작업 완료 보고' · '메모 남기기'.
 * 가입이 없어 이름만 받고 이 휴대폰에 기억해 둔다. 사진은 현장 담당만 본다.
 */
export function ReportBox({ token, taskId, done, reports }: { token: string; taskId: string; done: boolean; reports: Report[] }) {
  const [open, setOpen] = useState<null | 'done' | 'memo'>(null);
  const [sent, setSent] = useState<string | null>(null);
  return (
    <div className="lk-vv-rep">
      {reports.length > 0 && (
        <ul className="list">
          {reports.map((r, i) => (
            <li key={i}>
              <span className="who">
                {r.by} · {when(r.at)}
                {r.done && <span className="tag grn">작업 완료</span>}
                {r.photos > 0 && <span className="tag">사진 {r.photos}장</span>}
              </span>
              {r.text && <span className="txt">{r.text}</span>}
            </li>
          ))}
        </ul>
      )}
      {sent && <p className="ok">{sent}</p>}
      {open ? (
        <ReportForm
          token={token}
          taskId={taskId}
          mode={open}
          onClose={(m) => {
            setOpen(null);
            if (m) setSent(m);
          }}
        />
      ) : (
        <div className="acts">
          {!done && (
            <button type="button" onClick={() => (setSent(null), setOpen('done'))}>
              작업 완료 보고
            </button>
          )}
          <button type="button" onClick={() => (setSent(null), setOpen('memo'))}>
            사진 · 메모 남기기
          </button>
        </div>
      )}
    </div>
  );
}

function ReportForm({ token, taskId, mode, onClose }: { token: string; taskId: string; mode: 'done' | 'memo'; onClose: (sent?: string) => void }) {
  const [by, setBy] = useState('');
  const [text, setText] = useState('');
  const [photos, setPhotos] = useState<{ id: string; preview: string }[]>([]);
  const [uploading, setUploading] = useState(false);
  const [busy, start] = useTransition();
  const [err, setErr] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    setBy(localStorage.getItem(NAME_KEY) ?? '');
  }, []);

  const pick = async (files: FileList | null) => {
    if (!files?.length) return;
    setErr('');
    setUploading(true);
    try {
      for (const file of Array.from(files).slice(0, 10 - photos.length)) {
        const s = await shrink(file);
        const r = await reportUploadSign(token, { name: s.name, mime: s.mime, size: s.blob.size, width: s.width, height: s.height });
        if (!r.ok) {
          setErr(r.message);
          break;
        }
        const fd = new FormData();
        fd.append('cacheControl', '3600');
        fd.append('', s.blob, s.name);
        const up = await fetch(r.uploadUrl, { method: 'PUT', body: fd });
        if (!up.ok) {
          setErr('사진을 올리지 못했어요. 잠시 뒤 다시 해 주세요.');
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
    const name = by.trim();
    if (!name) return setErr('보내는 분 이름을 적어 주세요.');
    if (mode === 'memo' && !text.trim() && !photos.length) return setErr('메모를 적거나 사진을 넣어 주세요.');
    setErr('');
    start(async () => {
      const r = await sendReport(token, taskId, { by: name, text: text.trim() || undefined, done: mode === 'done', photoIds: photos.map((p) => p.id) });
      if (!r.ok) return setErr(r.message);
      localStorage.setItem(NAME_KEY, name);
      onClose(mode === 'done' ? '작업 완료를 현장 담당에게 알렸어요.' : '현장 담당에게 보냈어요.');
    });
  };

  return (
    <div className="form">
      <b>{mode === 'done' ? '작업 완료 보고' : '사진 · 메모 남기기'}</b>
      <label>
        보내는 분
        <input value={by} onChange={(e) => setBy(e.target.value)} placeholder="예: 김반장" maxLength={30} />
      </label>
      <label>
        {mode === 'done' ? '메모 (선택)' : '메모'}
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={1000} placeholder={mode === 'done' ? '예: 몰딩까지 마감했어요. 내일 도배 들어가도 돼요.' : '예: 거실 벽 한쪽이 휘어 있어 보강했어요.'} />
      </label>
      <div className="photos">
        {photos.map((p) => (
          <div key={p.id} className="ph">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={p.preview} alt="" />
            <button type="button" aria-label="사진 빼기" onClick={() => setPhotos((ps) => ps.filter((x) => x.id !== p.id))}>
              ×
            </button>
          </div>
        ))}
        {photos.length < 10 && (
          <button type="button" className="add" onClick={() => fileRef.current?.click()} disabled={uploading}>
            {uploading ? '올리는 중' : '+ 사진'}
          </button>
        )}
        <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => pick(e.target.files)} />
      </div>
      <p className="hint">사진은 현장 담당만 봐요. 손님에게 보일지는 담당이 정해요.</p>
      {err && (
        <p className="err" role="alert">
          {err}
        </p>
      )}
      <div className="row">
        <button type="button" onClick={() => onClose()}>
          취소
        </button>
        <button type="button" className="go" onClick={submit} disabled={busy || uploading}>
          {busy ? '보내는 중' : mode === 'done' ? '완료 보고 보내기' : '보내기'}
        </button>
      </div>
    </div>
  );
}
