'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  ACCOUNT_STATUS,
  type AccountStatusKey,
  type ExternalAccountKind,
} from '@the-besir/shared';
import { Card, Empty, toast } from '@the-besir/ui';
import { api, useMe } from '@the-besir/web/client';
import { mdt } from '@/components/interior';

interface Account {
  kind: ExternalAccountKind;
  label: string;
  use: string;
  at: 'macmini' | 'server';
  status: AccountStatusKey;
  username: string | null;
  note: string | null;
  message: string | null;
  checkedAt: string | null;
  hasLogin?: boolean;
}
interface MetaStatus {
  configured: boolean;
  via: 'oauth' | 'env' | null;
  username: string | null;
  connectedAt: string | null;
  expiresAt: string | null;
  error: string | null;
}
type MetaCh = 'ig' | 'th';
const META_LABEL: Record<MetaCh, string> = { ig: '인스타그램', th: '스레드' };
interface Overview {
  meta: Record<MetaCh, MetaStatus>;
  server: { key: string; label: string; ok: boolean; message: string }[];
  agentSeenAt: string | null;
  agent: {
    worker?: string;
    version?: string | null;
    profiles?: string[];
  } | null;
  collector: boolean;
  accounts: Account[];
}

const TONE: Record<AccountStatusKey, string> = {
  not_set: '',
  checking: 'yel',
  connected: 'grn',
  login_failed: 'red',
  expired: 'yel',
  revoked: 'red',
};

/**
 * 연결: 인스타그램 · 스레드 · 오늘의집 연결 상태를 한 표로. 서버 상태 카드 · 안내 문구는 2026-12-28 뺐다.
 * 비밀번호 · 토큰은 여기서 받지 않는다. 로그인 계정은 맥미니에만, 공식 API 키는 서버 환경변수에만 둔다.
 * 인스타 · 스레드는 '연결' 버튼으로 Meta 로그인(OAuth)을 거쳐 서버가 토큰을 받아 암호화해 둔다.
 */

export default function ConnPage() {
  const { me } = useMe();
  const canWrite = me?.access.conn === 'WRITE';
  const [o, setO] = useState<Overview | null>(null);
  const [login, setLogin] = useState(false);

  const reload = useCallback(() => {
    api<Overview>('conn')
      .then(setO)
      .catch((e: Error) => toast(e.message));
  }, []);
  useEffect(reload, [reload]);

  // Meta 로그인에서 돌아왔을 때 (?meta_ok=ig · ?meta_error=…&ch=th)
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const ok = q.get('meta_ok') as MetaCh | null;
    const err = q.get('meta_error');
    if (!ok && !err) return;
    const ch = (ok ?? q.get('ch')) as MetaCh | null;
    const name = ch && META_LABEL[ch] ? META_LABEL[ch] : '인스타 · 스레드';
    if (ok) toast(`${name} 연결했어요.`);
    else
      toast(
        err === 'denied' || err === 'access_denied'
          ? `${name} 연결을 취소했어요.`
          : err === 'state'
            ? '연결 시간이 지났어요. 다시 눌러 주세요.'
            : `${name} 연결에 실패했어요. ${err}`,
      );
    window.history.replaceState(null, '', window.location.pathname);
  }, []);

  if (!o)
    return (
      <Card title="연결">
        <Empty>불러오는 중…</Empty>
      </Card>
    );
  const offline =
    !!o.agentSeenAt && Date.now() - Date.parse(o.agentSeenAt) > 3_600_000;

  return (
    <div className="col" style={{ gap: 14 }}>
      <AccountsCard
        meta={o.meta}
        canWrite={canWrite}
        onChange={setO}
        ohou={o.accounts.find((a) => a.kind === 'ohou') ?? null}
        collector={
          !o.collector
            ? '맥미니 수집기가 꺼져 있어요 (서버 환경변수 COLLECTOR_TOKEN 필요)'
            : !o.agentSeenAt
              ? '맥미니 수집기에서 아직 연락이 없어요'
              : offline
                ? `맥미니 수집기 연락 끊김 · 마지막 ${mdt(o.agentSeenAt)}`
                : null
        }
        onLogin={() => setLogin(true)}
      />

      {login && (
        <LoginDialog
          onClose={() => setLogin(false)}
          onSaved={(x) => (setO(x), setLogin(false))}
        />
      )}
    </div>
  );
}

const ymd = (v: string) => v.slice(0, 10).replaceAll('-', '.');
const daysLeft = (v: string) =>
  Math.ceil((Date.parse(v) - Date.now()) / 86_400_000);

/** 인스타 · 스레드(Meta 로그인으로 연결 · 다시 연결 · 끊기)와 오늘의집(맥미니 로그인 상태)을 한 표로 */
function AccountsCard({
  meta,
  canWrite,
  onChange,
  ohou,
  collector,
  onLogin,
}: {
  meta: Record<MetaCh, MetaStatus>;
  canWrite: boolean;
  onChange: (o: Overview) => void;
  ohou: Account | null;
  collector: string | null;
  onLogin: () => void;
}) {
  const [busy, setBusy] = useState<MetaCh | null>(null);
  const connect = async (ch: MetaCh) => {
    setBusy(ch);
    try {
      const { url } = await api<{ url: string }>(`meta-oauth/${ch}/start`, {
        method: 'POST',
        body: {},
      });
      window.location.href = url;
    } catch (e) {
      toast((e as Error).message);
      setBusy(null);
    }
  };
  const disconnect = async (ch: MetaCh) => {
    if (
      !confirm(
        `${META_LABEL[ch]} 연결을 끊을까요? 끊으면 자동 게시가 멈추고, 직접 올리기만 돼요.`,
      )
    )
      return;
    setBusy(ch);
    try {
      onChange(await api<Overview>(`meta-oauth/${ch}`, { method: 'DELETE' }));
      toast('연결을 끊었어요.');
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const logout = async () => {
    if (
      !confirm(
        '오늘의집 연결을 끊을까요? 저장한 아이디 · 비밀번호를 지우고 상담 신청 수집을 멈춰요.',
      )
    )
      return;
    try {
      onChange(
        await api<Overview>('conn/accounts/ohou/login', { method: 'DELETE' }),
      );
      toast('연결을 끊었어요.');
    } catch (e) {
      toast((e as Error).message);
    }
  };
  return (
    <Card title="연결">
      <table className="lk-mtable">
        <tbody>
          {(['ig', 'th'] as const).map((ch) => {
            const m = meta[ch];
            const left = m.expiresAt ? daysLeft(m.expiresAt) : null;
            return (
              <tr key={ch}>
                <td style={{ width: 28 }}>
                  <span
                    className={`tag ${m.error ? 'red' : m.via ? 'grn' : ''}`}
                  >
                    {m.error ? '다시 연결' : m.via ? '연결됨' : '연결 전'}
                  </span>
                </td>
                <td className="b" style={{ whiteSpace: 'nowrap' }}>
                  {META_LABEL[ch]}
                </td>
                <td className="sm lk-m-full">
                  {m.via === 'oauth' ? (
                    <>
                      {m.username}
                      <span className="mut">
                        {m.connectedAt && ` · ${ymd(m.connectedAt)} 연결`}
                        {m.expiresAt
                          ? ` · ${ymd(m.expiresAt)}까지${left != null && left <= 14 ? ` (${left}일 남음)` : ''}`
                          : ' · 만료 없음'}
                      </span>
                    </>
                  ) : m.via === 'env' ? (
                    <span className="mut">
                      서버 환경변수 토큰으로 올리는 중 (로그인으로 연결하면 그걸
                      먼저 써요)
                    </span>
                  ) : m.configured ? (
                    <span className="mut">연결하면 자동 게시가 켜져요</span>
                  ) : (
                    <span className="mut">
                      서버 환경변수{' '}
                      {ch === 'ig'
                        ? 'META_IG_APP_ID · META_IG_APP_SECRET (· META_IG_CONFIG_ID)'
                        : 'META_TH_APP_ID · META_TH_APP_SECRET'}
                      가 있어야 연결할 수 있어요
                    </span>
                  )}
                  {m.error && <div className="xs red">{m.error}</div>}
                </td>
                <td className="lk-m-end" style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                  {canWrite && m.configured && (
                    <button
                      className={`btn sm ${m.via === 'oauth' && !m.error ? '' : 'acc'}`}
                      disabled={busy === ch}
                      onClick={() => void connect(ch)}
                    >
                      {m.via === 'oauth' ? '다시 연결' : '연결'}
                    </button>
                  )}
                  {canWrite && m.via === 'oauth' && (
                    <button
                      className="btn sm ghost"
                      style={{ marginLeft: 6 }}
                      disabled={busy === ch}
                      onClick={() => void disconnect(ch)}
                    >
                      끊기
                    </button>
                  )}
                </td>
              </tr>
            );
          })}
          {ohou && (
            <tr>
              <td style={{ width: 28 }}>
                <span className={`tag ${TONE[ohou.status]}`}>
                  {ACCOUNT_STATUS[ohou.status] ?? ohou.status}
                </span>
              </td>
              <td className="b" style={{ whiteSpace: 'nowrap' }}>
                오늘의집
              </td>
              <td className="sm lk-m-full">
                {ohou.hasLogin ? (
                  <>
                    {ohou.username}
                    <span className="mut">
                      {ohou.status === 'checking'
                        ? ' · 맥미니가 로그인해 보는 중이에요'
                        : ohou.status === 'login_failed'
                          ? ''
                          : ' · 상담 신청 3분마다 가져옴 (08~22시)'}
                      {ohou.status !== 'checking' &&
                        ohou.checkedAt &&
                        ` · 확인 ${mdt(ohou.checkedAt)}`}
                    </span>
                    {ohou.status === 'login_failed' && (
                      <div className="xs red">
                        {ohou.message ?? '로그인하지 못했어요'} · 아이디 ·
                        비밀번호를 확인하고 다시 연결해 주세요
                      </div>
                    )}
                  </>
                ) : (
                  <span className="mut">
                    아이디 · 비밀번호를 넣으면 맥미니가 로그인해서 상담 신청을
                    가져와요
                  </span>
                )}
                {collector && <div className="xs red">{collector}</div>}
              </td>
              <td className="lk-m-end" style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                {canWrite && (
                  <button
                    className={`btn sm ${ohou.hasLogin && ohou.status !== 'login_failed' ? '' : 'acc'}`}
                    onClick={onLogin}
                  >
                    {ohou.hasLogin ? '다시 연결' : '연결'}
                  </button>
                )}
                {canWrite && ohou.hasLogin && (
                  <button
                    className="btn sm ghost"
                    style={{ marginLeft: 6 }}
                    onClick={() => void logout()}
                  >
                    끊기
                  </button>
                )}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </Card>
  );
}

/** 오늘의집 아이디 · 비밀번호. 서버가 암호화해 두고 다시 보여 주지 않는다 */
function LoginDialog({
  onClose,
  onSaved,
}: {
  onClose: () => void;
  onSaved: (o: Overview) => void;
}) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!username.trim() || !password) {
      toast('아이디와 비밀번호를 넣어 주세요.');
      return;
    }
    setBusy(true);
    try {
      onSaved(
        await api<Overview>('conn/accounts/ohou/login', {
          method: 'PUT',
          body: { username: username.trim(), password },
        }),
      );
      toast('저장했어요. 맥미니가 곧 로그인해 봐요.');
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="modal show" onClick={onClose}>
      <div className="box" onClick={(e) => e.stopPropagation()}>
        <h3 style={{ marginTop: 0 }}>오늘의집 연결</h3>
        <p className="sm mut" style={{ marginTop: 0 }}>
          오늘의집 시공 파트너센터 아이디 · 비밀번호예요. 암호화해서 저장하고,
          로그인이 풀리면 맥미니가 이걸로 다시 로그인해요.
        </p>
        <label className="sm">
          아이디
          <input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            maxLength={100}
            autoComplete="off"
            autoFocus
          />
        </label>
        <label className="sm" style={{ display: 'block', marginTop: 10 }}>
          비밀번호
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void save()}
            maxLength={200}
            autoComplete="new-password"
          />
        </label>
        <div
          className="row"
          style={{ gap: 8, marginTop: 14, justifyContent: 'flex-end' }}
        >
          <button className="btn ghost" onClick={onClose}>
            닫기
          </button>
          <button
            className="btn acc"
            disabled={busy}
            onClick={() => void save()}
          >
            저장
          </button>
        </div>
      </div>
    </div>
  );
}
