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
