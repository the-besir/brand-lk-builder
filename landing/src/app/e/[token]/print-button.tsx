'use client';

export function PrintButton() {
  return (
    <button
      onClick={() => window.print()}
      style={{ padding: '10px 16px', borderRadius: 12, border: '1px solid var(--line)', background: 'transparent', fontSize: 14, cursor: 'pointer' }}
    >
      PDF로 저장 · 인쇄
    </button>
  );
}
