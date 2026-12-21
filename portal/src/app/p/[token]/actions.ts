'use server';

import { revalidatePath } from 'next/cache';
import { apiBase } from './data';

/** 손님이 후보 마감재를 확정 */
export async function confirmFinish(token: string, fid: string) {
  const r = await fetch(`${apiBase()}/api/v1/share/${encodeURIComponent(token)}/finishes/${encodeURIComponent(fid)}/confirm`, {
    method: 'POST',
    cache: 'no-store',
  });
  if (!r.ok) return { ok: false as const, message: '확정하지 못했어요. 잠시 뒤 다시 눌러 주세요.' };
  revalidatePath(`/p/${token}`);
  return { ok: true as const };
}

/** A/S 사진 올릴 자리 받기 (브라우저가 이 주소로 바로 올린다) */
export async function asUploadSign(token: string, d: { name: string; mime: string; size: number; width?: number; height?: number }) {
  const r = await fetch(`${apiBase()}/api/v1/share/${encodeURIComponent(token)}/upload`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(d),
    cache: 'no-store',
  });
  const j = (await r.json().catch(() => ({}))) as { id?: string; uploadUrl?: string; message?: string | string[] };
  if (!r.ok || !j.id || !j.uploadUrl) return { ok: false as const, message: msg(j.message, '사진을 올리지 못했어요.') };
  return { ok: true as const, id: j.id, uploadUrl: j.uploadUrl };
}

/** A/S 접수 */
export async function asCreate(
  token: string,
  d: { title: string; content?: string; trade?: string; reporterName?: string; reporterPhone?: string; photoIds?: string[] },
) {
  const r = await fetch(`${apiBase()}/api/v1/share/${encodeURIComponent(token)}/as`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(d),
    cache: 'no-store',
  });
  const j = (await r.json().catch(() => ({}))) as { no?: string; message?: string | string[] };
  if (!r.ok || !j.no) return { ok: false as const, message: msg(j.message, '접수하지 못했어요. 잠시 뒤 다시 해 주세요.') };
  revalidatePath(`/p/${token}`);
  return { ok: true as const, no: j.no };
}

const msg = (m: string | string[] | undefined, fallback: string) => (Array.isArray(m) ? m[0] : m) || fallback;
