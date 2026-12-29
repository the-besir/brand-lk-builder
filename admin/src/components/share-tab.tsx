'use client';

import { useCallback, useEffect, useState } from 'react';
import { Card, Empty, toast } from '@the-besir/ui';
import {Logos} from './lk-logos';
import { api, useMe } from '@the-besir/web/client';
import { PORTAL_URL, mdt, type ShareStatus } from './interior';
import { MessageButton } from './message';
import { ShareStudio } from './share-studio';

/**
 * 현장 상세 '고객 페이지' 탭: 손님에게 보낼 링크를 켜고 끄고, 보여 줄 묶음을 고른다.
 * 손님은 로그인 없이 링크로 켜 둔 구획을 본다. 구획마다의 내용 · 순서 · 미리 보기는 ShareStudio. 원가 · 업체 · 내부 메모는 나가지 않는다.
 */
export function ShareTab({ projectId, canWrite }: { projectId: string; canWrite: boolean }) {
  const {me}=useMe();
  const [s, setS] = useState<ShareStatus | null>(null);

  const reload = useCallback(() => {
    api<ShareStatus>(`projects/${projectId}/share`)
      .then(setS)
      .catch((e: Error) => toast(e.message));
  }, [projectId]);
  useEffect(reload, [reload]);

  const [saving,lock]=useState(false)
  const put = async (body: Record<string, unknown>, msg: string) => {
    if(saving)return;lock(true);try {
      setS(await api<ShareStatus>(`projects/${projectId}/share`, { method: 'PUT', body }));
      toast(msg);
    } catch (e) {
      toast((e as Error).message);
    }finally{lock(false)}
  };

  if (!s) {
    return (
      <Card>
        <Empty>불러오는 중…</Empty>
      </Card>
    );
  }
  const base = s.portal ?? PORTAL_URL;
  const url = s.token ? `${base}/p/${s.token}` : null;
  const copy = async () => {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      toast('링크를 복사했어요. 문자 · 카톡으로 손님에게 보내 주세요.');
    } catch {
      toast('복사하지 못했어요. 링크를 길게 눌러 복사해 주세요.');
    }
  };

  return (
    <div className="col" style={{ gap: 12 }}>
      <Card
        title="고객 페이지"
        right={
          canWrite ? (
            <button className={`btn sm ${s.on ? 'ghost' : 'acc'}`} onClick={() => put({ on: !s.on }, s.on ? '링크를 닫았어요. 손님이 더 열 수 없어요.' : '링크를 열었어요.')}>
              {s.on ? '링크 닫기' : '링크 열기'}
            </button>
          ) : undefined
        }
      >
        {!s.on ? (
          <div className="col" style={{ gap: 6 }}>
            <div>
              <span className="tag">닫힘</span>
            </div>
            <div className="sm mut">
              링크를 열면 손님이 로그인 없이 아래에서 켠 내용을 볼 수 있어요. 열기 전에 미리 보기로 먼저 확인해 보세요.
            </div>
          </div>
        ) : (
          <div className="col" style={{ gap: 10 }}>
            <div className="row wrap" style={{ gap: 8 }}>
              <span className="tag grn">열림</span>
              <span className="sm mut">
                {s.views ? `손님이 ${s.views}번 열어 봤어요 · 마지막 ${mdt(s.viewedAt)}` : '아직 열어 보지 않았어요'}
              </span>
            </div>
            <div className="lk-bar lk-sh-url">
              <input readOnly value={url ?? ''} onFocus={(e) => e.target.select()} style={{ flex: 1, fontSize: 13 }} />
              <button className="btn sm acc" onClick={copy}>
                복사
              </button>
              {typeof navigator !== 'undefined' && 'share' in navigator && url && (
                <button className="btn sm ghost" onClick={() => void navigator.share({ title: '공사 현황', url }).catch(() => undefined)}>
                  공유
                </button>
              )}
              <a className="btn sm ghost" href={s.peek ? `${base}/p/${s.peek}` : (url ?? '#')} target="_blank" rel="noreferrer" title="회사에서 연 것은 손님이 연 횟수에 세지 않아요">
                열어 보기
              </a>
              {canWrite && <MessageButton kind="share.link" refId={projectId} label="손님에게 보내기" />}
            </div>
            {canWrite && (
              <div>
                <button
                  className="btn sm ghost"
                  onClick={() =>
                    confirm('새 링크를 만들면 지금 링크는 바로 막혀요. 손님에게 새 링크를 다시 보내야 해요. 만들까요?') &&
                    put({ regenerate: true, on: true }, '새 링크를 만들었어요. 전 링크는 막혔어요.')
                  }
                >
                  새 링크 만들기
                </button>
                <span className="xs mut" style={{ marginLeft: 8 }}>
                  링크가 다른 사람에게 퍼졌을 때 써요
                </span>
              </div>
            )}
          </div>
        )}
      </Card>

      {me?.access.settings === 'WRITE' && <Logos />}
      <ShareStudio projectId={projectId} s={s} canWrite={canWrite} onStatus={setS} />
    </div>
  );
}
