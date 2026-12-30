import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  output: 'standalone',
  transpilePackages: ['@the-besir/ui', '@the-besir/web'],
  // 승인함 · 루틴 메뉴는 2026-12-30 뺐다. 예전 알림 링크는 사무실로
  async redirects() {
    return [
      { source: '/approvals', destination: '/office?view=requests', permanent: false },
      { source: '/routines', destination: '/', permanent: false },
    ];
  },
};

export default nextConfig;
