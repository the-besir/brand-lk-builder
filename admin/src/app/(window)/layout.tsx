import { MeProvider } from '@the-besir/web/client';
import { RouteTrail } from '@/components/came-from';
import { UnsavedGuard } from '@/components/unsaved-guard';

/** 콘솔 틀(옆 메뉴 · 머리말) 없이 창 하나를 다 쓰는 화면. 손님 상담 창처럼 손님과 함께 보는 곳 */
export default function WindowLayout({ children }: { children: React.ReactNode }) {
  return (
    <MeProvider>
      <RouteTrail />
      {children}
      <UnsavedGuard />
    </MeProvider>
  );
}
