'use client';

import dynamic from 'next/dynamic';

// 맥미니 수집기(design.pano)가 여는 굽기 페이지. 로그인 없이 작업 열쇠로만 움직인다 (proxy 에서 /bake 는 로그인 확인을 건너뛴다)
const Baker = dynamic(() => import('./baker'), { ssr: false });

export default function BakePage() {
  return <Baker />;
}
