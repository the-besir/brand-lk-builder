import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  output: 'standalone',
  transpilePackages: ['@the-besir/ui', '@the-besir/web'],
};

export default nextConfig;
