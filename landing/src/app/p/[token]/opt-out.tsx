'use client';

import { useTransition } from 'react';
import { setNotice } from './actions';

/** 안내 문자 그만 받기 · 다시 받기 */
export function OptOut({ token, off, peek }: { token: string; off: boolean; peek: boolean }) {
  const [busy, start] = useTransition();
  return (
    <div style={{ marginTop: 12 }}>
      {off ? '공사 안내 문자를 받지 않고 있어요. ' : ''}
      <button
        type="button"
        disabled={busy || peek}
        onClick={() => {
          if (!off && !confirm('공사 안내 문자를 그만 받을까요?\n이 페이지는 그대로 보실 수 있어요.')) return;
          start(async () => {
            const r = await setNotice(token, off);
            if (!r.ok) alert(r.message);
          });
        }}
        style={{ minHeight: 44, border: 0, background: 'none', font: 'inherit', color: 'inherit', textDecoration: 'underline', textUnderlineOffset: 3, cursor: 'pointer' }}
      >
        {off ? '다시 받기' : '안내 문자 그만 받기'}
      </button>
    </div>
  );
}
