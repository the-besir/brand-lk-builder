import { MeProvider } from '@the-besir/web/client';
import { AssistantButton } from '@/components/lk-assistant';
import { RouteTrail } from '@/components/came-from';
import { Shell } from '@/components/shell';
import { UnsavedGuard } from '@/components/unsaved-guard';
import { TopHeader } from '@/components/top-header';

export default function ConsoleLayout({ children }: { children: React.ReactNode }) {
  return (
    <MeProvider>
      <RouteTrail />
      <TopHeader />
      <Shell>{children}</Shell>
      <UnsavedGuard />
      <AssistantButton />
    </MeProvider>
  );
}
