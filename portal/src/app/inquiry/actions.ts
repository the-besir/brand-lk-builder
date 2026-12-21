'use server';

import { headers } from 'next/headers';
import { apiBase } from '../p/[token]/data';

export interface InquiryInput {
  name: string;
  phone: string;
  ch?: string;
  address?: string;
  areaPyeong?: number;
  scope?: string;
  desiredTiming?: string;
  budgetMan?: number;
  message?: string;
  consent: boolean;
  website?: string;
  ref?: string;
}

/** 문의 남기기. 들어온 곳(referer)을 함께 남긴다 */
export async function submitInquiry(d: InquiryInput) {
  const h = await headers();
  const ref = d.ref || h.get('referer') || undefined;
  try {
    const r = await fetch(`${apiBase()}/api/v1/inquiry`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...d, ref: ref?.slice(0, 300) }),
      cache: 'no-store',
    });
    if (r.ok) return { ok: true as const };
    const j = (await r.json().catch(() => ({}))) as {
      message?: string | string[];
    };
    const m = Array.isArray(j.message) ? j.message[0] : j.message;
    return {
      ok: false as const,
      message:
        r.status < 500 && m
          ? m
          : '문의를 보내지 못했어요. 잠시 뒤 다시 해 주세요.',
    };
  } catch {
    return {
      ok: false as const,
      message: '문의를 보내지 못했어요. 잠시 뒤 다시 해 주세요.',
    };
  }
}
