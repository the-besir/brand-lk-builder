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
    window.location.href = `/login?next=${encodeURIComponent(window.location.pathname)}`;
  }
  if (!r.ok) {
    let msg = '요청을 처리하지 못했어요.';
    try {
      const j = (await r.json()) as { message?: string | string[] };
      if (j.message) msg = Array.isArray(j.message) ? j.message[0] : j.message;
    } catch {}
    throw new ApiError(msg, r.status);
  }
  return (r.status === 204 ? undefined : await r.json()) as T;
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

export async function logout() {
  await api('session/logout', { method: 'POST' }).catch(() => undefined);
  window.location.href = '/login';
}
