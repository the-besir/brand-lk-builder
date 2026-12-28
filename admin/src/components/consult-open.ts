'use client';

import type { LeadTabKey } from './lead-window';

/** 손님 상담 창 주소. 콘솔 틀(옆 메뉴) 없이 창 하나를 다 쓴다 */
export function consultUrl(id: string, q: { tab?: LeadTabKey; est?: string; ret?: string } = {}) {
  const s = new URLSearchParams();
  if (q.tab && q.tab !== 'info') s.set('tab', q.tab);
  if (q.est) s.set('est', q.est);
  if (q.ret) s.set('ret', q.ret);
  return `/consult/${id}${s.size ? `?${s}` : ''}`;
}

/**
 * 손님 상담 창을 새 브라우저 창으로 연다. 같은 손님은 같은 창을 다시 쓴다.
 * 팝업이 막힌 브라우저면 지금 창에서 연다.
 */
export function openConsult(id: string, q: { tab?: LeadTabKey; est?: string } = {}) {
  const url = consultUrl(id, q);
  const w = Math.min(1280, screen.availWidth);
  const h = Math.min(960, screen.availHeight);
  const win = window.open(url, `lk-consult-${id}`, `popup,width=${w},height=${h},left=${Math.max(0, (screen.availWidth - w) / 2)},top=${Math.max(0, (screen.availHeight - h) / 2)}`);
  if (win) win.focus();
  else location.href = url;
}

/** 상담 창에서 바꾼 것을 콘솔(문의 · 상담 목록)에 알린다 */
const CHANNEL = 'lk-lead';
export function tellLeadChanged(id: string) {
  try {
    const c = new BroadcastChannel(CHANNEL);
    c.postMessage({ id });
    c.close();
  } catch {
    /* 알림을 못 보내는 브라우저는 목록을 새로 고칠 때 반영된다 */
  }
}
export function onLeadChanged(fn: (id: string) => void) {
  let c: BroadcastChannel | null = null;
  try {
    c = new BroadcastChannel(CHANNEL);
    c.onmessage = (e: MessageEvent<{ id: string }>) => fn(e.data.id);
  } catch {
    return () => {};
  }
  return () => c?.close();
}
