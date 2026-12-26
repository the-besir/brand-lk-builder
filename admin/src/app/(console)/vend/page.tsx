'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

/** 협력업체 화면은 팀 관리의 협력팀 탭으로 옮겼다 */
export default function VendorsPage() {
  const router = useRouter();
  useEffect(() => router.replace('/team?tab=partner'), [router]);
  return null;
}
