import { apiBase } from '../../../api';

/**
 * 회사 로고 (콘솔 고객 페이지 탭 > 회사 로고 관리에서 올린 것).
 * square: 고객 페이지 · 링크 미리 보기, wide: 문의 폼. 그 모양이 없으면 서버가 다른 모양을 준다.
 * 둘 다 없거나 서버가 안 되면 기본 로고(public/logo.png)
 */
export async function GET(req: Request, { params }: { params: Promise<{ shape: string }> }) {
  const { shape } = await params;
  if (shape === 'square' || shape === 'wide') {
    try {
      const r = await fetch(`${apiBase()}/api/v1/home/logo/${shape}`, { next: { revalidate: 300 } });
      if (r.ok)
        return new Response(await r.arrayBuffer(), {
          headers: {
            'content-type': r.headers.get('content-type') ?? 'image/png',
            'cache-control': 'public, max-age=300, s-maxage=300',
          },
        });
    } catch {
      // 기본 로고로
    }
  }
  return new Response(null, {
    status: 302,
    headers: { location: new URL('/logo.png', req.url).toString(), 'cache-control': 'public, max-age=300' },
  });
}
