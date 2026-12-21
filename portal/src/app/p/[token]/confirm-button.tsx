'use client';

import { useTransition } from 'react';
import { confirmFinish } from './actions';

/** 마감재 확정 버튼. 한 번 더 묻고 확정한다 */
export function ConfirmButton({ token, id, name }: { token: string; id: string; name: string }) {
  const [busy, start] = useTransition();
  return (
    <button
      className="btn"
      disabled={busy}
      style={{ padding: '6px 12px', fontSize: 13, whiteSpace: 'nowrap' }}
      onClick={() => {
        if (!confirm(`'${name}'(으)로 확정할까요?\n확정 뒤에 바꾸려면 담당자에게 말씀해 주세요.`)) return;
        start(async () => {
          const r = await confirmFinish(token, id);
          if (!r.ok) alert(r.message);
        });
      }}
    >
      {busy ? '확정 중…' : '이걸로 확정'}
    </button>
  );
}
