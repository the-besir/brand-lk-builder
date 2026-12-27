'use client';

/** 자료를 기다리는 자리. 못 가져왔으면 '불러오는 중'에 멈춰 두지 않고 알린 뒤 다시 시도하게 한다 */
export function LoadState({ failed, onRetry }: { failed: boolean; onRetry: () => void }) {
  if (!failed) return <p className="empty">불러오는 중…</p>;
  return (
    <div className="empty" role="alert" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
      <span>내용을 가져오지 못했어요.</span>
      <button type="button" className="btn sm" onClick={onRetry}>
        다시 시도
      </button>
    </div>
  );
}
