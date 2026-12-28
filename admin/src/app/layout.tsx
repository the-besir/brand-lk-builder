import type { Metadata, Viewport } from 'next';
import '@the-besir/ui/styles/tb-tokens.css';
import '@the-besir/ui/styles/tb.css';
import '@the-besir/ui/styles/tb-krea.css';
import '@the-besir/ui/styles/tb-login.css';
import '@the-besir/ui/styles/lk.css';
import '@the-besir/ui/styles/lk-office.css';
import '@the-besir/ui/styles/lk-chat.css';
import '@the-besir/ui/styles/lk-team.css';
import '@the-besir/ui/styles/lk-board.css';
import '@the-besir/ui/styles/lk-home.css';
import '@the-besir/ui/styles/lk-projx.css';
import '@the-besir/ui/styles/lk-spend.css';

export const metadata: Metadata = {
  title: '엘케이빌더 콘솔',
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
        {/* 손님 상담 창(openConsult 가 연 창, 이름 lk-consult-손님id)이면 그 안에서 연 콘솔 화면도 틀 없이 (lk.css html[data-win]) */}
        <script
          dangerouslySetInnerHTML={{
            __html: "try{if(/^lk-consult-/.test(window.name))document.documentElement.dataset.win='1'}catch(e){}",
          }}
        />
        <link
          rel="stylesheet"
          href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css"
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
