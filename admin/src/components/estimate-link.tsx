'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { MessageModal } from './message';

interface LinkState {
  on: boolean;
  url: string | null;
  portal: boolean;
  views: number;
  viewedAt: string | null;
}
const dt = (iso: string) =>
  new Date(iso).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

/** 견적서 머리의 '손님 링크' 버튼 + 창: 링크 켜기 · 복사 · 문자로 보내기 · 열람 횟수 */
export function EstimateLinkButton({ estimateId, canWrite, dirty }: { estimateId: string; canWrite: boolean; dirty: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="btn sm" onClick={() => setOpen(true)}>
        손님 링크
      </button>
      {open && <EstimateLinkModal estimateId={estimateId} canWrite={canWrite} dirty={dirty} onClose={() => setOpen(false)} />}
    </>
  );
}

function EstimateLinkModal({ estimateId, canWrite, dirty, onClose }: { estimateId: string; canWrite: boolean; dirty: boolean; onClose: () => void }) {
  const [s, setS] = useState<LinkState | null>(null);
  const [msg, setMsg] = useState(false);
  const load = useCallback(() => {
    api<LinkState>(`estimates/${estimateId}/link`)
      .then(setS)
      .catch((e: Error) => toast(e.message));
  }, [estimateId]);
  useEffect(load, [load]);
  const put = async (body: { on?: boolean; regenerate?: boolean }, done: string) => {
    try {
      setS(await api<LinkState>(`estimates/${estimateId}/link`, { method: 'PUT', body }));
      toast(done);
    } catch (e) {
      toast((e as Error).message);
    }
  };
  const copy = async () => {
    if (!s?.url) return;
    await navigator.clipboard.writeText(s.url);
    toast('링크를 복사했어요.');
  };

  return (
    <div className="modal show" style={{ zIndex: 150, paddingTop: 72 }} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="box col" style={{ gap: 12, width: 'min(560px, 94vw)' }}>
        <div className="row" style={{ gap: 8 }}>
          <h2 style={{ margin: 0 }}>손님 견적 링크</h2>
          {s && <span className={`tag ${s.on ? 'grn' : ''}`}>{s.on ? '열림' : '닫힘'}</span>}
          <span className="grow" />
          <button className="btn sm ghost" onClick={onClose}>
            닫기
          </button>
        </div>
        <div className="sm mut">손님이 로그인 없이 휴대폰으로 이 견적서를 봐요. 원가 · 내부 메모는 나가지 않고, 손님이 처음 열면 알려 드려요.</div>
        {dirty && <div className="note sm">저장하지 않은 수정이 있어요. 손님에게는 저장된 내용이 보여요.</div>}
        {!s ? null : !s.portal ? (
          <div className="note red sm">서버에 PORTAL_URL 이 없어 링크를 만들 수 없어요. 연결 화면을 확인해 주세요.</div>
        ) : (
          <>
            {s.on && s.url && (
              <>
                <div className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
                  <input readOnly value={s.url} onFocus={(e) => e.target.select()} style={{ flex: 1, fontSize: 13 }} />
                  <button className="btn sm acc" onClick={copy}>
                    복사
                  </button>
                  <a className="btn sm ghost" href={s.url} target="_blank" rel="noreferrer">
                    열어 보기
                  </a>
                </div>
                <div className="sm">{s.views ? `손님이 ${s.views}번 열어 봤어요 · 마지막 ${dt(s.viewedAt!)}` : <span className="mut">아직 열어 보지 않았어요</span>}</div>
              </>
            )}
            {canWrite && (
              <div className="row wrap" style={{ gap: 8 }}>
                <button className={`btn sm ${s.on ? 'ghost' : 'acc'}`} onClick={() => put({ on: !s.on }, s.on ? '링크를 닫았어요. 손님이 더 열 수 없어요.' : '링크를 열었어요.')}>
                  {s.on ? '링크 닫기' : '링크 열기'}
                </button>
                {s.on && (
                  <button
                    className="btn sm ghost"
                    onClick={() => confirm('새 링크를 만들면 지금 링크는 바로 막혀요. 만들까요?') && put({ regenerate: true, on: true }, '새 링크를 만들었어요. 전 링크는 막혔어요.')}
                  >
                    새 링크 만들기
                  </button>
                )}
                <span className="grow" />
                {s.on && (
                  <button className="btn sm acc" onClick={() => setMsg(true)}>
                    문자로 보내기
                  </button>
                )}
              </div>
            )}
            {s.on && <div className="xs mut">문자를 보내면 작성중인 견적은 &lsquo;발송&rsquo;이 되고 문의도 &lsquo;견적 발송&rsquo;으로 바뀌어요.</div>}
          </>
        )}
      </div>
      {msg && (
        <MessageModal
          kind="estimate.link"
          refId={estimateId}
          onClose={() => {
            setMsg(false);
            load();
          }}
        />
      )}
    </div>
  );
}
