import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  output: 'standalone',
  transpilePackages: ['@the-besir/ui'],
  // 첫 화면(/)은 회사 홈페이지(public/index.html · public/img). 고객 링크 /p · /e · 문의 폼 /inquiry 는 앱 라우트
  async rewrites() {
    return { beforeFiles: [{ source: '/', destination: '/index.html' }], afterFiles: [], fallback: [] };
  },
};

export default nextConfig;
