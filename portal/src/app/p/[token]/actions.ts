'use server';

import { headers } from 'next/headers';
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

/** 계약서 서명. 손님 접속 IP · 브라우저를 같이 넘겨 기록한다 */
export async function signContract(token: string, d: { name: string; phone4?: string; agree: boolean; signature: string }) {
  const h = await headers();
  const clientIp = (h.get('x-forwarded-for') ?? '').split(',')[0].trim() || h.get('x-real-ip') || undefined;
  const clientUa = h.get('user-agent')?.slice(0, 300) || undefined;
  const r = await fetch(`${apiBase()}/api/v1/share/${encodeURIComponent(token)}/contract/sign`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...d, clientIp, clientUa }),
    cache: 'no-store',
  });
  const j = (await r.json().catch(() => ({}))) as { ok?: boolean; message?: string | string[] };
  if (!r.ok || !j.ok) return { ok: false as const, message: msg(j.message, '서명하지 못했어요. 잠시 뒤 다시 해 주세요.') };
  revalidatePath(`/p/${token}`);
  return { ok: true as const };
}

/** 변경 · 추가 공사 동의 서명 */
export async function signChange(token: string, cid: string, d: { name: string; phone4?: string; agree: boolean; signature: string }) {
  const h = await headers();
  const clientIp = (h.get('x-forwarded-for') ?? '').split(',')[0].trim() || h.get('x-real-ip') || undefined;
  const clientUa = h.get('user-agent')?.slice(0, 300) || undefined;
  const r = await fetch(`${apiBase()}/api/v1/share/${encodeURIComponent(token)}/changes/${encodeURIComponent(cid)}/sign`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...d, clientIp, clientUa }),
    cache: 'no-store',
  });
  const j = (await r.json().catch(() => ({}))) as { ok?: boolean; message?: string | string[] };
  if (!r.ok || !j.ok) return { ok: false as const, message: msg(j.message, '동의하지 못했어요. 잠시 뒤 다시 해 주세요.') };
  revalidatePath(`/p/${token}`);
  return { ok: true as const };
}

/** 준공 확인 서명 */
export async function signCompletion(token: string, d: { name: string; phone4?: string; agree: boolean; signature: string }) {
  const h = await headers();
  const clientIp = (h.get('x-forwarded-for') ?? '').split(',')[0].trim() || h.get('x-real-ip') || undefined;
  const clientUa = h.get('user-agent')?.slice(0, 300) || undefined;
  const r = await fetch(`${apiBase()}/api/v1/share/${encodeURIComponent(token)}/completion/sign`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...d, clientIp, clientUa }),
    cache: 'no-store',
  });
  const j = (await r.json().catch(() => ({}))) as { ok?: boolean; message?: string | string[] };
  if (!r.ok || !j.ok) return { ok: false as const, message: msg(j.message, '확인하지 못했어요. 잠시 뒤 다시 해 주세요.') };
  revalidatePath(`/p/${token}`);
  return { ok: true as const };
}

const msg = (m: string | string[] | undefined, fallback: string) => (Array.isArray(m) ? m[0] : m) || fallback;
