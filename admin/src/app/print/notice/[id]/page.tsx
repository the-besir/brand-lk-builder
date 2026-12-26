'use client';

import { use, useEffect, useState } from 'react';
import { api } from '@the-besir/web/client';
import { NoticeSheet, noticeKey, type NoticeForm } from '@/components/project-notice';
import { PRINT_CSS, type Company } from '@/components/projx-print';

/** 입주민 공사 안내문 (A4 한 장). 안내문 창에서 적은 값을 이 브라우저 저장소에서 읽는다 */
export default function NoticePrint({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [f, setF] = useState<NoticeForm | null | undefined>(undefined);
  const [co, setCo] = useState<Company | null>(null);

  useEffect(() => {
    try {
      const v = JSON.parse(localStorage.getItem(noticeKey(id)) ?? 'null') as NoticeForm | null;
      setF(v?.v === 2 ? v : null);
    } catch {
      setF(null);
    }
    api<Company>('company')
      .then(setCo)
      .catch(() => undefined);
    document.title = '공사 안내문';
  }, [id]);

  if (f === undefined) return <div style={{ padding: 40 }}>불러오는 중…</div>;
  if (!f) return <div style={{ padding: 40 }}>안내문 내용이 없어요. 현장 일정의 인쇄 &gt; 입주민 안내문에서 다시 만들어 주세요.</div>;

  return (
    <div className="ct">
      <style>{PRINT_CSS}</style>
      <div className="no-print bar">
        <span>엘리베이터 · 게시판에 붙이는 A4 한 장이에요. 색이 안 나오면 인쇄 창에서 &lsquo;배경 그래픽&rsquo;을 켜 주세요.</span>
        <button onClick={() => window.print()}>인쇄 · PDF로 저장</button>
      </div>
      <div className="page">
        <NoticeSheet f={f} company={co?.name ?? ''} />
      </div>
    </div>
  );
}
