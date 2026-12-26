/** 손님 화면이 쓰는 server API. 화면은 서버에서 그린다(주소 · 토큰이 브라우저에 드러나지 않게) */
export const apiBase = () => (process.env.API_URL || 'http://localhost:15080').replace(/\/$/, '');

/** 읽기. 없는 주소면 null */
export async function read<T>(path: string): Promise<T | null> {
  const r = await fetch(`${apiBase()}/api/v1/${path}`, { cache: 'no-store' });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`${path.split('/')[0]} ${r.status}`);
  return (await r.json()) as T;
}
