'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import {
  INQUIRY_CHANNELS,
  LEAD_STATUS,
  type InquiryChannelKey,
  type LeadStatusKey,
} from '@the-besir/shared';
import { Card, Empty, toast } from '@the-besir/ui';
import { api, useMe } from '@the-besir/web/client';
import { PORTAL_URL, mdt } from '@/components/interior';
import { FormDialog } from '@/components/projx-inquiry';

interface Recent {
  recent: {
    id: string;
    at: string;
    channel: string | null;
    lead: { id: string; name: string; status: LeadStatusKey };
  }[];
  month: Record<string, number>;
}

/** 링크마다 어디에 붙이는지 */
const WHERE: Record<InquiryChannelKey, string> = {
  home: '홈페이지 상담 버튼 · 메뉴',
  litly: '리틀리 링크 목록',
  insta: '인스타그램 프로필 링크 · 하이라이트',
  threads: '스레드 프로필 링크',
  place: '네이버 플레이스 홈 · 예약 · 소식',
  talk: '네이버 톡톡 자동 응답',
  kakao: '카카오 채널 메뉴 · 자동 응답',
  ohou: '오늘의집 프로필 · 시공 사례 소개글',
  etc: '전단 · 현수막 QR 등 그 밖',
};
const KEYS = Object.keys(INQUIRY_CHANNELS) as InquiryChannelKey[];

async function copy(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast(`${what} 복사했어요.`);
  } catch {
    window.prompt('복사해서 쓰세요', text);
  }
}

/**
 * 문의 폼 링크(메뉴 chan, 옛 이름 채널 연동): 공개 상담 문의 폼 링크를 채널마다 따로 만들어(?ch=) 붙이면, 손님이 남긴 문의가
 * 그 채널로 표시돼 문의 · 상담에 바로 들어온다(마케팅 대시보드 채널별 숫자에도 잡힌다).
 * 톡톡 · 카카오 대화 자동 수신은 계정 연결 뒤에 붙인다.
 */
export default function ChannelsPage() {
  const [r, setR] = useState<Recent | null>(null);
  const { me } = useMe();
  const [editing, setEditing] = useState(false);
  // 문의 폼은 고객 사이트(landing)의 /inquiry
  const base = PORTAL_URL;
  const linkOf = (k: InquiryChannelKey) => `${base}/inquiry?ch=${k}`;
  const EMBED = `<iframe src="${base}/inquiry?ch=home&embed=1" style="width:100%;max-width:560px;height:960px;border:0" title="상담 문의"></iframe>`;
  useEffect(() => {
    api<Recent>('inquiry/recent')
      .then(setR)
      .catch((e: Error) => toast(e.message));
  }, []);

  return (
    <div className="col" style={{ gap: 14 }}>
      <Card
        title="상담 문의 폼 링크"
        right={
          <div className="row" style={{ gap: 6 }}>
            {me?.access.chan === 'WRITE' && (
              <button type="button" className="btn sm" onClick={() => setEditing(true)}>
                폼 고치기
              </button>
            )}
            <a
              className="btn sm ghost"
              href={linkOf('home')}
              target="_blank"
              rel="noreferrer"
            >
              폼 열어 보기
            </a>
          </div>
        }
      >
        <div className="note" style={{ marginBottom: 12 }}>
          채널마다 아래 링크를 따로 붙여 주세요. 손님이 그 링크로 문의를 남기면{' '}
          <b>문의 · 상담</b>에 그 채널로 들어오고, 대표와 문의 담당 직원에게
          알림이 가요. 같은 번호로 60일 안에 다시 남기면 새로 만들지 않고 원래
          문의의 상담 기록에 붙어요.
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table className="lk-mtable">
            <thead>
              <tr>
                <th>채널</th>
                <th>붙일 곳</th>
                <th>링크</th>
                <th style={{ textAlign: 'right' }}>이번 달</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {KEYS.map((k) => (
                <tr key={k}>
                  <td className="b">{INQUIRY_CHANNELS[k]}</td>
                  <td className="sm mut">{WHERE[k]}</td>
                  <td className="sm lk-m-full" style={{ wordBreak: 'break-all' }}>
                    <a href={linkOf(k)} target="_blank" rel="noreferrer" style={{ color: 'inherit', textDecoration: 'underline', textUnderlineOffset: 3 }}>
                      {linkOf(k)}
                    </a>
                  </td>
                  <td className="mut" style={{ textAlign: 'right' }}>
                    <span className="lk-m-only">이번 달 </span>
                    {r ? (r.month[INQUIRY_CHANNELS[k]] ?? 0) : ''}
                  </td>
                  <td className="lk-m-end" style={{ textAlign: 'right' }}>
                    <button
                      className="btn sm"
                      onClick={() =>
                        void copy(linkOf(k), `${INQUIRY_CHANNELS[k]} 링크를`)
                      }
                    >
                      복사
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="grid g2">
        <Card title="최근 문의 폼 접수">
          {!r ? (
            <Empty>불러오는 중…</Empty>
          ) : r.recent.length === 0 ? (
            <Empty>아직 문의 폼으로 들어온 문의가 없어요.</Empty>
          ) : (
            <table>
              <tbody>
                {r.recent.map((e) => (
                  <tr key={e.id}>
                    <td className="sm mut" style={{ whiteSpace: 'nowrap' }}>
                      {mdt(e.at)}
                    </td>
                    <td>
                      <Link href={`/lead?open=${e.lead.id}`} className="b">
                        {e.lead.name}
                      </Link>
                    </td>
                    <td className="sm">{e.channel}</td>
                    <td style={{ textAlign: 'right' }}>
                      <span className="tag">{LEAD_STATUS[e.lead.status]}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
        <Card
          title="홈페이지에 폼 바로 넣기"
          right={
            <button
              className="btn sm"
              onClick={() => void copy(EMBED, '삽입 코드를')}
            >
              코드 복사
            </button>
          }
        >
          <p className="sm" style={{ marginTop: 0 }}>
            홈페이지 편집기(아임웹 · 카페24 · 워드프레스 등)의 <b>HTML 넣기</b>{' '}
            칸에 아래 코드를 붙이면 페이지 안에 문의 폼이 보여요. 링크로 걸어도
            괜찮아요.
          </p>
          <pre
            className="sm"
            style={{
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-all',
              padding: 12,
              borderRadius: 10,
              background: 'var(--bg2, rgba(0,0,0,.04))',
              margin: 0,
            }}
          >
            {EMBED}
          </pre>
          <div className="note" style={{ marginTop: 12 }}>
            네이버 톡톡 · 카카오 채널 대화를 자동으로 문의에 넣는 건 그 계정을
            연결한 뒤에 붙여요. 그 전에는 자동 응답 메시지에 위 링크를 넣어 두면
            돼요.
          </div>
        </Card>
      </div>
      {editing && <FormDialog onClose={() => setEditing(false)} />}
    </div>
  );
}
