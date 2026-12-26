import type { Metadata, Viewport } from 'next';
import '@the-besir/ui/styles/tb-tokens.css';
import '@the-besir/ui/styles/tb.css';
import '@the-besir/ui/styles/tb-krea.css';
import '@the-besir/ui/styles/lk.css';

export const metadata: Metadata = {
  title: '엘케이빌더 고객 포털',
  manifest: '/manifest.json',
  icons: { icon: '/icon-192.png', apple: '/apple-touch-icon.png' },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#ffffff',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko" data-theme="light" data-tb="n" data-mood="krea" suppressHydrationWarning>
      <head>
        <link
          rel="stylesheet"
          href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css"
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
