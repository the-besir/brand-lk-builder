'use client';

import { useCallback, useEffect, useState } from 'react';
import { CUSTOMER_NOTICES, CUSTOMER_NOTICE_KEYS, MSG_KINDS, MSG_STATUS, SHARE_SECTION_LABEL, type CustomerNoticeKind } from '@the-besir/shared';
import { Card, Empty, toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { PORTAL_URL, mdt, type ShareStatus } from './interior';
import { MessageButton } from './message';

const KEYS = Object.keys(SHARE_SECTION_LABEL) as (keyof typeof SHARE_SECTION_LABEL)[];

/**
 * 현장 상세 '고객 페이지' 탭: 손님에게 보낼 링크를 켜고 끄고, 보여 줄 묶음을 고른다.
 * 손님은 로그인 없이 링크로 공정 · 사진 · 마감재(후보 확정) · 결제 일정을 본다. 원가 · 업체 · 내부 메모는 나가지 않는다.
 */
export function ShareTab({ projectId, canWrite }: { projectId: string; canWrite: boolean }) {
  const [s, setS] = useState<ShareStatus | null>(null);

  const reload = useCallback(() => {
    api<ShareStatus>(`projects/${projectId}/share`)
      .then(setS)
      .catch((e: Error) => toast(e.message));
  }, [projectId]);
  useEffect(reload, [reload]);

  const put = async (body: Record<string, unknown>, msg: string) => {
    try {
      setS(await api<ShareStatus>(`projects/${projectId}/share`, { method: 'PUT', body }));
      toast(msg);
    } catch (e) {
      toast((e as Error).message);
    }
  };

  if (!s) {
    return (
      <Card>
        <Empty>불러오는 중…</Empty>
      </Card>
    );
  }
  const url = s.token ? `${PORTAL_URL}/p/${s.token}` : null;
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
              링크를 열면 손님이 로그인 없이 공정 · 현장 사진 · 마감재 · 결제 일정을 볼 수 있어요. 후보 마감재는 손님이 직접 &lsquo;확정&rsquo;할 수도 있어요.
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
            <div className="row" style={{ gap: 8 }}>
              <input readOnly value={url ?? ''} onFocus={(e) => e.target.select()} style={{ flex: 1, fontSize: 13 }} />
              <button className="btn sm acc" onClick={copy}>
                복사
              </button>
              <a className="btn sm ghost" href={url ?? '#'} target="_blank" rel="noreferrer">
                열어 보기
              </a>
              {canWrite && <MessageButton kind="share.link" refId={projectId} label="문자로 보내기" />}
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

      <Card title="손님에게 보여 줄 것">
        <div className="row wrap" style={{ gap: 16 }}>
          {KEYS.map((k) => (
            <label key={k} className="row" style={{ gap: 6, width: 'auto', margin: 0 }}>
              <input
                type="checkbox"
                disabled={!canWrite}
                checked={s.sections.includes(k)}
                onChange={(e) => {
                  const next = e.target.checked ? [...s.sections, k] : s.sections.filter((x) => x !== k);
                  void put({ sections: KEYS.filter((x) => next.includes(x)) }, '바꿨어요.');
                }}
                style={{ width: 'auto' }}
              />
              {SHARE_SECTION_LABEL[k]}
            </label>
          ))}
        </div>
        <div className="xs mut" style={{ marginTop: 10 }}>
          공정은 공정명과 날짜만, 사진은 &lsquo;고객 페이지에서 숨김&rsquo;을 켜지 않은 것만(현장일지 · 사진 탭에서 사진을 눌러 바꿔요), 결제 일정은 회차 · 금액 · 입금 여부만 보여요. 업체 · 원가 · 지출 · 현장일지 글은 보이지 않아요.
        </div>
      </Card>

      <NoticeCard projectId={projectId} canWrite={canWrite} shareOn={s.on} />
    </div>
  );
}

interface NoticeState {
  notifyOn: boolean;
  notifyKinds: CustomerNoticeKind[];
  shareOn: boolean;
  toName: string | null;
  toMask: string | null;
  ready: boolean;
  recent: { id: string; kind: string; text: string; status: keyof typeof MSG_STATUS; createdAt: string; sentAt: string | null }[];
}

const NOTICE_TAG: Record<string, string> = { PENDING: 'yel', APPROVED: 'blu', SENT: 'grn', FAILED: 'red', REJECTED: '' };

/** 손님 자동 안내: 공정 시작 전날 · 점검 끝 · 손볼 곳 처리 · 준공 확인 요청 때 문자 초안을 승인함에 올린다(승인해야 나감) */
function NoticeCard({ projectId, canWrite, shareOn }: { projectId: string; canWrite: boolean; shareOn: boolean }) {
  const [n, setN] = useState<NoticeState | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    api<NoticeState>(`projects/${projectId}/notice`)
      .then(setN)
      .catch((e: Error) => toast(e.message));
  }, [projectId, shareOn]);

  const patch = async (body: Partial<Pick<NoticeState, 'notifyOn' | 'notifyKinds'>>, msg: string) => {
    try {
      setN(await api<NoticeState>(`projects/${projectId}/notice`, { method: 'PATCH', body }));
      toast(msg);
    } catch (e) {
      toast((e as Error).message);
    }
  };
  if (!n) return null;
  const warn = !n.toMask ? '손님 전화번호가 없어 초안을 만들 수 없어요. 현장 정보에서 손님 연락처를 넣어 주세요.' : !n.ready ? '문자 보내기(솔라피)가 아직 연결되지 않았어요. 회사 정보에서 연결하면 초안이 만들어져요.' : !n.shareOn ? '고객 페이지 링크가 닫혀 있으면 안내에 링크가 빠지고, 준공 확인 요청 안내는 만들지 않아요.' : null;

  return (
    <Card
      title="손님 자동 안내"
      right={
        canWrite ? (
          <button className={`btn sm ${n.notifyOn ? 'ghost' : 'acc'}`} onClick={() => patch({ notifyOn: !n.notifyOn }, n.notifyOn ? '자동 안내를 껐어요.' : '자동 안내를 켰어요. 초안은 승인함에서 승인해야 나가요.')}>
            {n.notifyOn ? '끄기' : '켜기'}
          </button>
        ) : undefined
      }
    >
      <div className="col" style={{ gap: 10 }}>
        <div className="row wrap" style={{ gap: 8 }}>
          <span className={`tag ${n.notifyOn ? 'grn' : ''}`}>{n.notifyOn ? '켜짐' : '꺼짐'}</span>
          <span className="sm mut">
            받는 사람 {n.toName ?? '손님'} {n.toMask ?? '(번호 없음)'} · 문자 초안을 승인함에 올리고, 승인하면 보내요
          </span>
        </div>
        <div className="col" style={{ gap: 6 }}>
          {CUSTOMER_NOTICE_KEYS.map((k) => (
            <label key={k} className="row" style={{ gap: 8, width: 'auto', margin: 0, alignItems: 'flex-start' }}>
              <input
                type="checkbox"
                disabled={!canWrite || !n.notifyOn}
                checked={n.notifyKinds.includes(k)}
                onChange={(e) => {
                  const next = e.target.checked ? [...n.notifyKinds, k] : n.notifyKinds.filter((x) => x !== k);
                  void patch({ notifyKinds: CUSTOMER_NOTICE_KEYS.filter((x) => next.includes(x)) }, '바꿨어요.');
                }}
                style={{ width: 'auto', marginTop: 3 }}
              />
              <span>
                <b className="sm">{CUSTOMER_NOTICES[k].label}</b> <span className="xs mut">{CUSTOMER_NOTICES[k].desc}</span>
              </span>
            </label>
          ))}
        </div>
        {n.notifyOn && warn && <div className="note">{warn}</div>}
        {n.recent.length > 0 && (
          <div className="col" style={{ gap: 4 }}>
            <div className="xs mut">최근 안내</div>
            {n.recent.map((m) => (
              <div key={m.id}>
                <button className="row" style={{ gap: 8, width: '100%', background: 'none', border: 0, padding: '4px 0', cursor: 'pointer', textAlign: 'left' }} onClick={() => setOpen(open === m.id ? null : m.id)}>
                  <span className={`tag ${NOTICE_TAG[m.status] ?? ''}`}>{MSG_STATUS[m.status] ?? m.status}</span>
                  <span className="sm grow">{MSG_KINDS[m.kind as keyof typeof MSG_KINDS]?.label ?? m.kind}</span>
                  <span className="xs mut">{mdt(m.sentAt ?? m.createdAt)}</span>
                </button>
                {open === m.id && (
                  <pre className="sm" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontFamily: 'inherit', margin: '4px 0 6px', padding: 10, borderRadius: 10, border: '1px solid var(--line)' }}>
                    {m.text}
                  </pre>
                )}
              </div>
            ))}
            {n.recent.some((m) => m.status === 'PENDING') && (
              <a className="xs b" href="/approvals">
                승인함에서 보내기 →
              </a>
            )}
          </div>
        )}
      </div>
    </Card>
  );
}
