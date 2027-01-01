'use client';

import { useCallback, useEffect, useState } from 'react';
import { ACCOUNT_STATUS, type AccountStatusKey } from '@the-besir/shared';
import { Card, toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { mdt } from '@/components/interior';
import { ChannelMark } from '@/components/channel-mark';

interface NvStatus {
  account: {
    username: string | null;
    status: AccountStatusKey;
    message: string | null;
    checkedAt: string | null;
  } | null;
  checkedAt: string | null;
  bizes: { placeId: string; bizId: string; name: string }[];
  last: { kind: string; status: string; error: string | null; finishedAt: string | null } | null;
  places: { placeId: string; url: string; name: string | null; linked: boolean | null }[];
}

const TONE: Partial<Record<AccountStatusKey, string>> = {
  checking: 'yel',
  connected: 'grn',
  login_failed: 'red',
  expired: 'yel',
};

/**
 * 네이버 플레이스 (2027-01-01, 안성깍두기와 같은 방식): 개발사 네이버 계정 하나만 넣고,
 * 플레이스 주소(아이디)를 넣으면 그 계정이 스마트플레이스에서 가져올 수 있는 플레이스인지 보고 '연동됨'으로 보여 준다.
 * 방문자 리뷰는 인스타 › 댓글에 같이 모이고 답글도 거기서 단다
 */
export function NaverCard({ canWrite, onLogin }: { canWrite: boolean; onLogin: () => void }) {
  const [d, setD] = useState<NvStatus | null>(null);
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState<'' | 'add' | 'check' | 'del'>('');
  const reload = useCallback(() => {
    api<NvStatus>('naver-place')
      .then(setD)
      .catch((e: Error) => toast(e.message));
  }, []);
  useEffect(reload, [reload]);
  // 맥미니가 로그인 · 확인하는 동안에는 자주 다시 본다
  useEffect(() => {
    const t = setInterval(reload, d?.account?.status === 'checking' || busy === 'check' ? 4000 : 30_000);
    return () => clearInterval(t);
  }, [reload, d?.account?.status, busy]);

  const save = async (urls: string[], k: 'add' | 'del') => {
    setBusy(k);
    try {
      setD(await api<NvStatus>('naver-place/places', { method: 'PUT', body: { urls } }));
      if (k === 'add') {
        setUrl('');
        toast('넣었어요. 맥미니가 곧 리뷰를 가져와요.');
      }
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy('');
    }
  };
  const check = async () => {
    setBusy('check');
    try {
      const { jobId } = await api<{ jobId: string }>('naver-place/check', { method: 'POST', body: {} });
      for (let i = 0; i < 60; i++) {
        await new Promise((r) => setTimeout(r, 2000));
        const j = await api<{ status: string; error: string | null; result: { bizes?: unknown[] } | null }>(`naver-place/jobs/${jobId}`).catch(() => null);
        if (!j || ['QUEUED', 'LEASED', 'RUNNING'].includes(j.status)) continue;
        toast(j.status === 'DONE' ? '연동을 확인했어요.' : `연동 확인 실패: ${j.error ?? '맥미니가 답하지 않았어요'}`);
        reload();
        return;
      }
      toast('맥미니가 아직 확인하지 못했어요. 잠시 뒤 다시 눌러 주세요.');
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy('');
    }
  };
  const logout = async () => {
    if (!confirm('네이버 플레이스 연결을 끊을까요? 저장한 아이디 · 비밀번호를 지워요. 리뷰는 계속 가져오지만 답글은 못 달아요.')) return;
    try {
      await api('conn/accounts/naver_place/login', { method: 'DELETE' });
      toast('연결을 끊었어요.');
      reload();
    } catch (e) {
      toast((e as Error).message);
    }
  };

  const a = d?.account ?? null;
  const urls = d?.places.map((p) => p.url) ?? [];
  return (
    <Card
      title={
        <span className="lk-conn-nm">
          <ChannelMark ch="nv" size={24} />
          네이버 플레이스
        </span>
      }
    >
      <p className="lk-mset-p">
        개발사 네이버 계정 하나로 리뷰 답글을 달아요. 플레이스 주소를 넣고, 사장님이 스마트플레이스에서 개발사 계정을 주인 또는 관리자로 초대하면 연동돼요.
      </p>
      <table className="lk-mtable lk-dense">
        <tbody>
          <tr>
            <td className="b">개발사 계정</td>
            <td style={{ width: 28 }}>
              <span className={`tag ${a ? (TONE[a.status] ?? '') : ''}`}>{a ? (ACCOUNT_STATUS[a.status] ?? a.status) : '연결 전'}</span>
            </td>
            <td className="sm lk-m-full">
              {a ? (
                <>
                  {a.username}
                  <span className="mut">
                    {a.status === 'checking' ? ' · 맥미니가 로그인해 보는 중' : a.message ? ` · ${a.message}` : ''}
                    {a.status !== 'checking' && a.checkedAt && ` · ${mdt(a.checkedAt)}`}
                  </span>
                  {(a.status === 'login_failed' || a.status === 'expired') && (
                    <div className="xs red">네이버가 추가 인증을 물으면 맥미니 화면에서 마쳐 주세요. 아이디 · 비밀번호가 틀렸으면 다시 연결해 주세요.</div>
                  )}
                </>
              ) : (
                <span className="mut">개발사 네이버 아이디 · 비밀번호로 연결해요</span>
              )}
            </td>
            <td className="lk-m-end" style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
              {canWrite && (
                <button className={`btn sm ${a && a.status === 'connected' ? '' : 'acc'}`} onClick={onLogin}>
                  {a ? '다시 연결' : '연결'}
                </button>
              )}
              {canWrite && a && (
                <button className="btn sm ghost" style={{ marginLeft: 6 }} onClick={() => void logout()}>
                  끊기
                </button>
              )}
            </td>
          </tr>
          {d?.places.map((p) => (
            <tr key={p.placeId}>
              <td className="b">{p.name ?? '플레이스'}</td>
              <td style={{ width: 28 }}>
                <span className={`tag ${p.linked === true ? 'grn' : p.linked === false ? 'red' : 'yel'}`}>
                  {p.linked === true ? '연동됨' : p.linked === false ? '연동 안 됨' : '확인 전'}
                </span>
              </td>
              <td className="sm lk-m-full">
                <a href={p.url} target="_blank" rel="noreferrer">
                  플레이스 {p.placeId}
                </a>
                {p.linked === false && <div className="xs red">개발사 계정이 이 플레이스를 관리하지 않아요. 스마트플레이스에서 개발사 계정을 초대해 주세요.</div>}
              </td>
              <td className="lk-m-end" style={{ textAlign: 'right' }}>
                {canWrite && (
                  <button
                    className="btn sm ghost"
                    disabled={!!busy}
                    onClick={() => {
                      if (confirm('이 플레이스를 뺄까요? 가져온 리뷰는 그대로 둬요.'))
                        void save(
                          urls.filter((u) => u !== p.url),
                          'del',
                        );
                    }}
                  >
                    빼기
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {canWrite && (
        <div className="row" style={{ gap: 8, marginTop: 10 }}>
          <input
            className="grow"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && url.trim() && void save([...urls, url.trim()], 'add')}
            placeholder="네이버 지도 · 플레이스 주소 (map.naver.com/p/entry/place/…)"
            maxLength={300}
          />
          <button className="btn sm" disabled={!!busy || !url.trim()} onClick={() => void save([...urls, url.trim()], 'add')}>
            넣기
          </button>
          <button className="btn sm" disabled={!!busy || !a} onClick={() => void check()} title="개발사 계정이 스마트플레이스에서 가져올 수 있는 플레이스인지 맥미니가 확인해요">
            {busy === 'check' ? '확인하는 중' : '연동 확인'}
          </button>
        </div>
      )}
      {d?.checkedAt && (
        <p className="xs mut" style={{ marginTop: 6 }}>
          {mdt(d.checkedAt)} 확인 · 개발사 계정이 관리하는 플레이스 {d.bizes.length}곳
          {d.last?.status === 'FAILED' && d.last.error ? <span className="red"> · 마지막 확인 실패: {d.last.error}</span> : null}
        </p>
      )}
    </Card>
  );
}
