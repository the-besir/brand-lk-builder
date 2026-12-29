'use server';

import { revalidatePath } from 'next/cache';
import { apiBase } from '@/api';

const msg = (m: string | string[] | undefined, fallback: string) => (Array.isArray(m) ? m[0] : m) || fallback;
const base = (token: string) => `${apiBase()}/api/v1/team/vendor-view/${encodeURIComponent(token)}`;

/** 보고에 붙일 사진 올릴 자리 받기 (브라우저가 이 주소로 바로 올린다) */
export async function reportUploadSign(token: string, d: { name: string; mime: string; size: number; width?: number; height?: number }) {
  const r = await fetch(`${base(token)}/upload`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(d),
    cache: 'no-store',
  });
  const j = (await r.json().catch(() => ({}))) as { id?: string; uploadUrl?: string; message?: string | string[] };
  if (!r.ok || !j.id || !j.uploadUrl) return { ok: false as const, message: msg(j.message, '사진을 올리지 못했어요.') };
  return { ok: true as const, id: j.id, uploadUrl: j.uploadUrl };
}

/** 협력팀 보고: 작업 완료 · 사진 · 메모 */
export async function sendReport(token: string, taskId: string, d: { by: string; text?: string; done?: boolean; photoIds?: string[] }) {
  const r = await fetch(`${base(token)}/tasks/${encodeURIComponent(taskId)}/report`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(d),
    cache: 'no-store',
  });
  const j = (await r.json().catch(() => ({}))) as { id?: string; message?: string | string[] };
  if (!r.ok || !j.id) return { ok: false as const, message: msg(j.message, '보내지 못했어요. 잠시 뒤 다시 해 주세요.') };
  revalidatePath(`/v/${token}`);
  return { ok: true as const };
}
