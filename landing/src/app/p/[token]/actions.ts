'use server';

import { headers } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { apiBase } from '@/api';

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

/** 만족도 조사 답 */
export async function answerSurvey(token: string, d: { score: number; trades: { trade: string; score: number }[]; good?: string; improve?: string }) {
  const r = await fetch(`${apiBase()}/api/v1/share/${encodeURIComponent(token)}/survey`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(d),
    cache: 'no-store',
  });
  const j = (await r.json().catch(() => ({}))) as { status?: string; message?: string | string[] };
  if (!r.ok || j.status !== 'DONE') return { ok: false as const, message: msg(j.message, '보내지 못했어요. 잠시 뒤 다시 해 주세요.') };
  revalidatePath(`/p/${token}`);
  return { ok: true as const };
}

/** 리뷰 쓰기 누름 (기록하고 주소를 받는다) */
export async function reviewSurvey(token: string) {
  const r = await fetch(`${apiBase()}/api/v1/share/${encodeURIComponent(token)}/survey/review`, { method: 'POST', cache: 'no-store' });
  const j = (await r.json().catch(() => ({}))) as { url?: string };
  return j.url && /^https:\/\//.test(j.url) ? j.url : null;
}

/** 손님이 손볼 곳 적기 (공사 중) */
export async function punchCreate(token: string, d: { location?: string; content: string; photoIds?: string[] }) {
  const r = await fetch(`${apiBase()}/api/v1/share/${encodeURIComponent(token)}/punch`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(d),
    cache: 'no-store',
  });
  const j = (await r.json().catch(() => ({}))) as { no?: number; message?: string | string[] };
  if (!r.ok || !j.no) return { ok: false as const, message: msg(j.message, '적지 못했어요. 잠시 뒤 다시 해 주세요.') };
  revalidatePath(`/p/${token}`);
  return { ok: true as const, no: j.no };
}

/** 가전 · 가구 적기 */
export async function addItem(token:string,body:{name:string;kind:string;model:string;size:string;url?:string}){
 const r=await fetch(`${apiBase()}/api/v1/share/${encodeURIComponent(token)}/items`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body),cache:'no-store'})
 if(r.ok)revalidatePath(`/p/${token}`)
 return r.ok
}

/** 현장 소식에 의견 남기기 */
export async function leaveComment(token: string, text: string, logId: string | null) {
  const r = await fetch(`${apiBase()}/api/v1/share/${encodeURIComponent(token)}/comments`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text, logId }),
    cache: 'no-store',
  });
  const j = (await r.json().catch(() => ({}))) as { message?: string | string[] };
  if (!r.ok) return { ok: false as const, message: msg(j.message, '보내지 못했어요. 잠시 뒤 다시 해 주세요.') };
  revalidatePath(`/p/${token}`);
  return { ok: true as const };
}

/** 안내 문자 받기 · 그만 받기 */
export async function setNotice(token: string, on: boolean) {
  const r = await fetch(`${apiBase()}/api/v1/share/${encodeURIComponent(token)}/notice`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ on }),
    cache: 'no-store',
  });
  if (!r.ok) return { ok: false as const, message: '바꾸지 못했어요. 잠시 뒤 다시 해 주세요.' };
  revalidatePath(`/p/${token}`);
  return { ok: true as const };
}
