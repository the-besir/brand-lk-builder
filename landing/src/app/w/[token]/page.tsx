import type { Metadata } from 'next';
import { read } from '@/api';
import '../../client.css';
import { StampForm } from './stamp-form';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: '출근 · 퇴근 찍기',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

/** 작업자 출퇴근 화면. 현장에 붙인 QR 로 들어온다(로그인 없음). 현장 이름 말고는 아무것도 보여 주지 않는다 */

export default async function WorkerPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const d = await read<{ label: string; date: string }>(`site-qr/${encodeURIComponent(token)}`);
  return (
    <main className="cl" style={{ maxWidth: 440, margin: '0 auto', padding: '24px 16px 48px' }}>
      <div className="card" style={{ padding: 24 }}>
        {d ? (
          <>
            <p className="mut" style={{ margin: 0, fontSize: 14 }}>
              {Number(d.date.slice(5, 7))}월 {Number(d.date.slice(8))}일
            </p>
            <h1 style={{ margin: '4px 0 20px', fontSize: 24, lineHeight: '32px', overflowWrap: 'anywhere' }}>{d.label}</h1>
            <StampForm token={token} />
          </>
        ) : (
          <>
            <h1 style={{ margin: '0 0 8px', fontSize: 20 }}>지금은 쓸 수 없는 QR 이에요</h1>
            <p className="mut" style={{ margin: 0, fontSize: 14, lineHeight: 1.6 }}>
              현장 담당자에게 새 QR 이 있는지 물어봐 주세요.
            </p>
          </>
        )}
      </div>
    </main>
  );
}
