import type { Metadata } from 'next';
import { INQUIRY_FORM_DEFAULT, type InquiryFormConfig } from '@the-besir/shared';
import { read } from '@/api';
import '../client.css';
import { InquiryForm } from './form';

export const metadata: Metadata = {
  title: '엘케이빌더 상담 문의',
  description: '인테리어 · 리모델링 상담을 남겨 주시면 담당자가 연락드려요.',
};

/**
 * 공개 상담 문의 폼. 홈페이지 · 인스타 · 스레드 프로필 · 카카오 채널 등에 링크로 걸고, 링크마다 ?ch= 코드로 들어온 곳을 남긴다.
 * ?embed=1 이면 홈페이지에 끼워 넣기(iframe) 용으로 로고 · 바깥 여백을 뺀다.
 */
export default async function InquiryPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const one = (k: string) => (Array.isArray(sp[k]) ? sp[k][0] : sp[k]);
  // 문의 폼 설정(제목 · 묻는 칸). 서버에 아직 없으면 기본 폼
  const cfg = (await read<InquiryFormConfig>('inquiry/form').catch(() => null)) ?? INQUIRY_FORM_DEFAULT;
  const ch = one('ch');
  const embed = one('embed') === '1';
  const utm = ['utm_source', 'utm_medium', 'utm_campaign']
    .map((k) => one(k) && `${k}=${one(k)}`)
    .filter(Boolean)
    .join('&');
  return (
    <main
      className="cl"
      style={{
        minHeight: embed ? undefined : '100vh',
        padding: embed ? 0 : '28px 16px 48px',
        display: 'flex',
        justifyContent: 'center',
      }}
    >
      <div style={{ maxWidth: 520, width: '100%' }}>
        {!embed && (
          <div style={{ textAlign: 'center', marginBottom: 18 }}>
            <a href="/" aria-label="엘케이빌더 홈페이지" style={{ display: 'inline-block' }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                className="blogo"
                src={'/logo/wide'}
                alt="엘케이빌더"
                style={{ height: 56, margin: '0 auto 12px' }}
              />
            </a>
            <h1 style={{ fontSize: 24, margin: '0 0 6px' }}>{cfg.title}</h1>
            <p className="mut sm" style={{ margin: 0 }}>
              {cfg.sub}
            </p>
          </div>
        )}
        <InquiryForm cfg={cfg} ch={ch} utm={utm || undefined} />
      </div>
    </main>
  );
}
