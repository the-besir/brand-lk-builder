import { MeProvider } from '@the-besir/web/client';
import { Shell } from '@/components/shell';
import { UnsavedGuard } from '@/components/unsaved-guard';
import { TopHeader } from '@/components/top-header';

export default function ConsoleLayout({ children }: { children: React.ReactNode }) {
  return (
    <MeProvider>
      <TopHeader />
      <Shell>{children}</Shell>
      <UnsavedGuard />
    </MeProvider>
  );
}
