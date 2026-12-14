import { MeProvider } from '@the-besir/web/client';
import { Shell } from '@/components/shell';
import { TopHeader } from '@/components/top-header';

export default function ConsoleLayout({ children }: { children: React.ReactNode }) {
  return (
    <MeProvider>
      <TopHeader />
      <Shell>{children}</Shell>
    </MeProvider>
  );
}
