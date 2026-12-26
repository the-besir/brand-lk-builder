'use client';

import { createContext, useCallback, useContext, useEffect, useState } from 'react';

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** 저장(쓰기) 호출이 성공할 때마다 window 에 보내는 신호 */
export const SAVED_EVENT = 'app:saved';

/**
 * 브라우저에서 server API 를 부른다(같은 주소의 /api/* 중계를 거친다).
 * 실패하면 서버가 준 한국어 메시지로 ApiError 를 던지고, 로그인이 풀렸으면 로그인 화면으로 보낸다.
 */
export async function api<T = unknown>(
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<T> {
  const r = await fetch(`/api/${path.replace(/^\//, '')}`, {
    method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
    headers: init.body === undefined ? undefined : { 'content-type': 'application/json' },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    cache: 'no-store',
  });
  if (r.status === 401 && !path.startsWith('session/') && typeof window !== 'undefined') {
    window.location.href = `/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`;
  }
  if (!r.ok) {
    let msg = '요청을 처리하지 못했어요.';
    try {
      const j = (await r.json()) as { message?: string | string[] };
      if (j.message) msg = Array.isArray(j.message) ? j.message[0] : j.message;
      // 화면은 있는데 서버에 아직 없는 기능 (Nest 의 'Cannot GET /api/v1/…')
      if (r.status === 404 && /^Cannot [A-Z]+ \//.test(msg)) msg = '아직 준비 중인 기능이에요.';
    } catch {}
    throw new ApiError(msg, r.status);
  }
  const data = (r.status === 204 ? undefined : await r.json()) as T;
  if (typeof window !== 'undefined' && (init.method ?? (init.body === undefined ? 'GET' : 'POST')) !== 'GET') window.dispatchEvent(new Event(SAVED_EVENT));
  return data;
}

export interface Me {
  user: {
    id: string;
    kind: 'OPERATOR' | 'ADMIN' | 'STAFF' | 'CUSTOMER';
    name: string;
    email: string | null;
    canApprove: boolean;
    /** 원가·이익·업체 계좌 열람 */
    canSeeCost: boolean;
  };
  access: Record<string, 'NONE' | 'READ' | 'WRITE'>;
  /** 팀 관리의 권한 항목 (TEAM_PERMS) */
  perms?: Record<string, boolean>;
}

const MeContext = createContext<{ me: Me | null; reload: () => void }>({
  me: null,
  reload: () => {},
});

/** 로그인 사용자 정보를 한 번 불러와 화면 전체에 나눠 준다 */
export function MeProvider({ children }: { children: React.ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const reload = useCallback(() => {
    api<Me>('auth/me')
      .then(setMe)
      .catch(() => setMe(null));
  }, []);
  useEffect(reload, [reload]);
  return <MeContext.Provider value={{ me, reload }}>{children}</MeContext.Provider>;
}

export const useMe = () => useContext(MeContext);
/** 팀 관리의 권한 항목 확인. 아직 못 읽었으면 막지 않는다(서버가 한 번 더 막는다) */
export function useCan() {
  const { me } = useMe();
  return (key: string) => me?.perms?.[key] !== false;
}

export async function logout() {
  await api('session/logout', { method: 'POST' }).catch(() => undefined);
  window.location.href = '/login';
}
