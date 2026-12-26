'use client';

import { useState, useTransition } from 'react';
import { leaveComment } from './actions';
import type { ShareExtra } from './data';

const at = (v: string) => {
  const d = new Date(Date.parse(v) + 9 * 3600_000);
  return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일`;
};

/** 소식마다 남기는 의견. 담당자에게 알림이 가고, 답글이 여기에 같이 보인다 */
export function Comments({ token, logId, list, peek, open: wide }: { token: string; logId: string | null; list: NonNullable<ShareExtra['news']>['comments']; peek: boolean; open?: boolean }) {
  const [open, setOpen] = useState(!!wide);
  const [text, setText] = useState('');
  const [msg, say] = useState('');
  const [busy, start] = useTransition();
  const send = () => {
    if (peek) return say('미리 보기에서는 보낼 수 없어요.');
    if (!text.trim()) return say('의견을 적어 주세요.');
    start(async () => {
      const r = await leaveComment(token, text, logId);
      if (!r.ok) return say(r.message);
      setText('');
      say('보냈어요. 담당자가 확인하고 답을 남길게요.');
      if (!wide) setOpen(false);
    });
  };
  return (
    <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 8 }}>
      {list.map((c) => (
        <div key={c.id} style={{ fontSize: 14, lineHeight: 1.6 }}>
          <b style={{ fontWeight: 600 }}>{c.from === 'staff' ? `${c.name} (담당)` : c.name}</b>
          <span className="mut" style={{ fontSize: 12, marginLeft: 6 }}>
            {at(c.at)}
          </span>
          <div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{c.text}</div>
        </div>
      ))}
      {open ? (
        <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={1000}
            rows={2}
            aria-label="의견"
            placeholder="궁금한 점이나 의견을 적어 주세요"
            style={{ flex: 1, minWidth: 0, padding: 12, borderRadius: 12, border: '1px solid var(--line)', background: 'var(--white)', font: 'inherit', fontSize: 16, resize: 'vertical' }}
          />
          <button type="button" className="btn" disabled={busy} onClick={send} style={{ minHeight: 44, whiteSpace: 'nowrap' }}>
            {busy ? '보내는 중' : '보내기'}
          </button>
        </div>
      ) : (
        <button type="button" onClick={() => setOpen(true)} style={{ alignSelf: 'flex-start', minHeight: 44, padding: 0, border: 0, background: 'none', font: 'inherit', fontSize: 14, fontWeight: 500, color: 'var(--acc)', cursor: 'pointer' }}>
          의견 남기기
        </button>
      )}
      {msg && (
        <span role="status" className="mut" style={{ fontSize: 13 }}>
          {msg}
        </span>
      )}
    </div>
  );
}
