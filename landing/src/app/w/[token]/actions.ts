'use server';

import { apiBase } from '@/api';

/** 출근 · 퇴근 남기기 */
export async function stamp(token: string, d: { name: string; trade?: string; act: 'in' | 'out' }) {
  const r = await fetch(`${apiBase()}/api/v1/site-qr/${encodeURIComponent(token)}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(d),
    cache: 'no-store',
  });
  const j = (await r.json().catch(() => ({}))) as { at?: string; message?: string | string[] };
  const why = Array.isArray(j.message) ? j.message[0] : j.message;
  return r.ok && j.at ? { ok: true as const, at: j.at } : { ok: false as const, message: why ?? '남기지 못했어요. 잠시 뒤 다시 눌러 주세요.' };
}
