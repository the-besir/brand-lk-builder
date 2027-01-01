'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  ACCOUNT_STATUS,
  type AccountStatusKey,
  type ExternalAccountKind,
} from '@the-besir/shared';
import { Card, Empty, toast } from '@the-besir/ui';
import { api, useMe, writeClipboard } from '@the-besir/web/client';
import { mdt } from '@/components/interior';
import { BrandMark, ChannelMark } from '@/components/channel-mark';
import { canSeeOne } from '@/components/lk-more';
import { MktSettings } from '@/components/mkt-settings';
import { NaverCard } from './naver-card';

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
  litly: LitlyStatus;
  accounts: Account[];
}
interface LitlyStatus {
  keyReady: boolean;
  envKey: string;
  serviceEmail: string | null;
  url: string | null;
  title: string | null;
  tab: string | null;
  rows: number | null;
  /** 시트 머리줄 */
  head: string[];
  /** 자리마다 자동으로 찾은 칸 · 지금 쓰는 칸 · 직접 고쳤는지 */
  fields: { key: LitlyField; auto: string | null; now: string | null; fixed: boolean }[];
}
type LitlyField = 'time' | 'phone' | 'name' | 'address' | 'area' | 'budget' | 'timing' | 'message';
const LITLY_FIELD_LABEL: Record<LitlyField, string> = {
  time: '제출 일시',
  phone: '연락처',
  name: '이름',
  address: '주소 · 현장',
  area: '평수',
  budget: '예산',
  timing: '희망 시기',
  message: '문의 내용',
};
/** 시트 주소를 넣거나 지금 가져오기 한 결과. added 는 새 문의, merged 는 기존 문의에 붙인 것 */
type WithResult = Overview & { result?: { added: number; merged?: number; error?: string } };
const resultText = (r: WithResult['result'], none = '새 문의가 없어요.') =>
  r?.error
    ? r.error
    : [r?.added ? `새 문의 ${r.added}건을 넣었어요.` : '', r?.merged ? `기존 문의에 ${r.merged}건을 붙였어요.` : '']
        .filter(Boolean)
        .join(' ') || none;

const TONE: Record<AccountStatusKey, string> = {
  not_set: '',
  checking: 'yel',
  connected: 'grn',
  login_failed: 'red',
  no_access: 'red',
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
  // 연결은 '연결' 권한, 답글 · 해시태그는 '인스타' 권한. 원래 나뉘어 있던 그대로 지킨다
  const seeConn = canSeeOne(me, 'conn');
  const seeInsta = canSeeOne(me, 'insta');
  const [o, setO] = useState<Overview | null>(null);
  const [login, setLogin] = useState<null | 'ohou' | 'naver_place'>(null);
  const [nvKey, setNvKey] = useState(0);
  const [sheet, setSheet] = useState(false);

  const reload = useCallback(() => {
    api<Overview>('conn')
      .then(setO)
      .catch((e: Error) => toast(e.message));
  }, []);
  useEffect(() => {
    if (seeConn) reload();
  }, [reload, seeConn]);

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

  if (me && !seeConn && seeInsta)
    return (
      <div className="lk-mset">
        <div className="lk-mset-b">
          <MktSettings />
        </div>
      </div>
    );
  if (!o)
    return (
      <Card title="연결">
        <Empty>불러오는 중</Empty>
      </Card>
    );
  const offline =
    !!o.agentSeenAt && Date.now() - Date.parse(o.agentSeenAt) > 3_600_000;

  return (
    <div className="lk-mset">
      <div className="lk-mset-b">
      <section id="acct">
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
        onLogin={() => setLogin('ohou')}
        litly={o.accounts.find((a) => a.kind === 'litly') ?? null}
        litlyInfo={o.litly}
        onSheet={() => setSheet(true)}
      />
      </section>
      <section id="naver">
        <NaverCard key={nvKey} canWrite={canWrite} onLogin={() => setLogin('naver_place')} />
      </section>
      {seeInsta && <MktSettings />}
      </div>

      {sheet && (
        <SheetDialog
          info={o.litly}
          onClose={() => setSheet(false)}
          onSaved={(x) => {
            setO(x);
            if (!x.result?.error) setSheet(false);
          }}
        />
      )}

      {login && (
        <LoginDialog
          kind={login}
          onClose={() => setLogin(null)}
          onSaved={(x) => (setO(x), setLogin(null), setNvKey((k) => k + 1))}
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
  litly,
  litlyInfo,
  onSheet,
}: {
  meta: Record<MetaCh, MetaStatus>;
  canWrite: boolean;
  onChange: (o: Overview) => void;
  ohou: Account | null;
  collector: string | null;
  onLogin: () => void;
  litly: Account | null;
  litlyInfo: LitlyStatus;
  onSheet: () => void;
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
    <Card title="계정 연결">
      <p className="lk-mset-p">여기서 연결한 곳에 게시물을 올리고, 댓글과 상담 신청을 가져와요.</p>
      <table className="lk-mtable lk-dense">
        <tbody>
          {(['ig', 'th'] as const).map((ch) => {
            const m = meta[ch];
            const left = m.expiresAt ? daysLeft(m.expiresAt) : null;
            return (
              <tr key={ch}>
                <td className="b">
                <span className="lk-conn-nm">
                  <ChannelMark ch={ch} size={24} />
                  {META_LABEL[ch]}
                </span>
              </td>
                <td style={{ width: 28 }}>
                  <span
                    className={`tag ${m.error ? 'red' : m.via ? 'grn' : ''}`}
                  >
                    {m.error ? '다시 연결' : m.via ? '연결됨' : '연결 전'}
                  </span>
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
                    <span className="mut" title="로그인으로 연결하면 그 토큰을 먼저 써요">
                      서버 토큰으로 올리는 중
                    </span>
                  ) : m.configured ? (
                    <span className="mut">연결하면 자동 게시가 켜져요</span>
                  ) : (
                    <span
                      className="mut"
                      title={`서버 환경변수 ${ch === 'ig' ? 'META_IG_APP_ID · META_IG_APP_SECRET (· META_IG_CONFIG_ID)' : 'META_TH_APP_ID · META_TH_APP_SECRET'}`}
                    >
                      서버 환경변수를 넣어야 연결할 수 있어요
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
              <td className="b">
                <span className="lk-conn-nm">
                  <BrandMark name="ohou" size={24} />
                  오늘의집
                </span>
              </td>
              <td style={{ width: 28 }}>
                <span className={`tag ${TONE[ohou.status]}`}>
                  {ACCOUNT_STATUS[ohou.status] ?? ohou.status}
                </span>
              </td>
              <td className="sm lk-m-full">
                {ohou.hasLogin ? (
                  <>
                    {ohou.username}
                    <span className="mut">
                      {ohou.status === 'checking'
                        ? ' · 맥미니가 로그인해 보는 중'
                        : ohou.status === 'login_failed'
                          ? ''
                          : ' · 3분마다 가져옴 (08~22시)'}
                      {ohou.status !== 'checking' &&
                        ohou.checkedAt &&
                        ` · 확인 ${mdt(ohou.checkedAt)}`}
                    </span>
                    {ohou.status === 'login_failed' && (
                      <div className="xs red">
                        {ohou.message ?? '로그인하지 못했어요'} · 아이디 ·
                        비밀번호를 확인해 주세요
                      </div>
                    )}
                  </>
                ) : (
                  <span className="mut">
                    아이디 · 비밀번호로 연결하면 상담 신청을 가져와요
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
          {litly && (
            <LitlyRow
              a={litly}
              info={litlyInfo}
              canWrite={canWrite}
              onChange={onChange}
              onSheet={onSheet}
            />
          )}
        </tbody>
      </table>
    </Card>
  );
}

/** 리틀리: 문의가 적히는 구글 시트를 서버가 3분마다 읽는다. 막히면 공유할 이메일을 보여 준다 */
function LitlyRow({
  a,
  info,
  canWrite,
  onChange,
  onSheet,
}: {
  a: Account;
  info: LitlyStatus;
  canWrite: boolean;
  onChange: (o: Overview) => void;
  onSheet: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  const found = info.fields.filter((f) => f.now);
  const fetchNow = async () => {
    setBusy(true);
    try {
      const x = await api<WithResult>('conn/litly/fetch', { method: 'POST', body: {} });
      onChange(x);
      toast(resultText(x.result));
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const off = async () => {
    if (!confirm('리틀리 시트 연결을 끊을까요? 이미 들어온 문의는 그대로 두고, 새 문의 가져오기만 멈춰요.')) return;
    try {
      onChange(await api<Overview>('conn/litly/sheet', { method: 'DELETE' }));
      toast('연결을 끊었어요.');
    } catch (e) {
      toast((e as Error).message);
    }
  };
  return (
    <tr>
      <td className="b">
                <span className="lk-conn-nm">
                  <BrandMark name="litly" size={24} />
                  리틀리
                </span>
              </td>
      <td style={{ width: 28 }}>
        <span className={`tag ${TONE[a.status] ?? ''}`}>{ACCOUNT_STATUS[a.status] ?? a.status}</span>
      </td>
      <td className="sm lk-m-full">
        {info.url ? (
          <>
            <a href={info.url} target="_blank" rel="noreferrer">
              {info.title ?? '구글 시트'}
              {info.tab ? ` · ${info.tab}` : ''}
            </a>
            <span className="mut">
              {a.status === 'connected' && ' · 3분마다 가져옴'}
              {a.checkedAt && ` · 확인 ${mdt(a.checkedAt)}`}
              {info.head.length > 0 && (
                <span title={found.length ? found.map((f) => `${LITLY_FIELD_LABEL[f.key]} ← ${f.now}`).join('\n') : undefined}>
                  {found.length ? ` · 칸 ${found.length}개 맞춤` : ' · 찾은 칸 없음'}
                </span>
              )}
            </span>
            {a.status === 'connected' && a.message && <div className="xs mut">{a.message}</div>}
            {a.status !== 'connected' && a.status !== 'checking' && a.message && (
              <div className="xs red">{a.message}</div>
            )}
          </>
        ) : (
          <span className="mut">구글 시트 주소를 넣으면 3분마다 새 문의를 가져와요</span>
        )}
        {a.status === 'no_access' && info.serviceEmail && <ShareHint email={info.serviceEmail} />}
        {mapOpen && (
          <MapDialog
            info={info}
            onClose={() => setMapOpen(false)}
            onSaved={(x) => {
              onChange(x);
              if (!x.result?.error) setMapOpen(false);
            }}
          />
        )}
        {!info.keyReady && (
          <div className="xs red" title={`서버 환경변수 ${info.envKey} (구글 서비스 계정 키)`}>
            서버 환경변수(구글 서비스 계정 키)를 넣어야 시트를 읽을 수 있어요
          </div>
        )}
      </td>
      <td className="lk-m-end" style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
        {canWrite && (
          <button className={`btn sm ${info.url && a.status === 'connected' ? '' : 'acc'}`} onClick={onSheet}>
            {info.url ? '시트 바꾸기' : '연결'}
          </button>
        )}
        {canWrite && info.url && info.head.length > 0 && (
          <button className="btn sm" style={{ marginLeft: 6 }} onClick={() => setMapOpen(true)}>
            칸 맞추기
          </button>
        )}
        {canWrite && info.url && (
          <button className="btn sm" style={{ marginLeft: 6 }} disabled={busy} onClick={() => void fetchNow()}>
            지금 가져오기
          </button>
        )}
        {canWrite && info.url && (
          <button className="btn sm ghost" style={{ marginLeft: 6 }} onClick={() => void off()}>
            끊기
          </button>
        )}
      </td>
    </tr>
  );
}

/** 시트 권한을 열어 달라는 안내: 이 이메일을 뷰어로 공유 */
function CopyEmail({ email }: { email: string }) {
  return (
    <button
          type="button"
          className="btn xs ghost"
          onClick={() =>
            void writeClipboard(email).then(
              () => toast('이메일을 복사했어요.'),
              () => toast('복사하지 못했어요. 직접 골라 복사해 주세요.'),
            )
          }
        >
          복사
        </button>
  );
}
function ShareHint({ email }: { email: string }) {
  return (
    <div className="xs" style={{ marginTop: 6, padding: '8px 10px', borderRadius: 10, background: 'var(--tb-warning-bg)' }}>
      시트 권한을 열어 주세요. 구글 시트 오른쪽 위 <b>공유</b>에서 아래 이메일을 <b>뷰어</b>로 추가하면 돼요.
      <div className="row" style={{ gap: 6, marginTop: 4 }}>
        <code style={{ wordBreak: 'break-all' }}>{email}</code>
        <CopyEmail email={email} />
      </div>
    </div>
  );
}

/** 리틀리 시트 주소 넣기. 구글 시트에는 비밀번호가 없어서, 권한은 공유로 연다 */
function SheetDialog({
  info,
  onClose,
  onSaved,
}: {
  info: LitlyStatus;
  onClose: () => void;
  onSaved: (o: WithResult) => void;
}) {
  const [url, setUrl] = useState(info.url ?? '');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!url.trim()) {
      toast('시트 주소를 넣어 주세요.');
      return;
    }
    setBusy(true);
    try {
      const x = await api<WithResult>('conn/litly/sheet', { method: 'PUT', body: { url: url.trim() } });
      onSaved(x);
      toast(
        x.result?.error ? x.result.error : `연결했어요. ${resultText(x.result, '최근 30일 새 문의는 없어요.')}`,
      );
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="modal show" onClick={onClose}>
      <div className="box lk-conn-dlg mid" onClick={(e) => e.stopPropagation()}>
        <h3>리틀리 연결</h3>
        <ol>
          <li>리틀리 관리자에서 구글 시트 연동을 켜요 (프로 플랜)</li>
          <li>
            만들어진 시트의 <b>공유</b>에서 아래 이메일을 <b>뷰어</b>로 추가해요
          </li>
          <li>시트 주소를 아래에 붙여 넣어요. 최근 30일 문의부터 가져와요</li>
        </ol>
        {info.serviceEmail ? (
          <div className="mail">
            <code>{info.serviceEmail}</code>
            <CopyEmail email={info.serviceEmail} />
          </div>
        ) : (
          <p className="xs red">
            공유할 이메일이 아직 없어요. 서버 환경변수 {info.envKey}에 구글 서비스 계정 키를 먼저 넣어 주세요.
          </p>
        )}
        <label className="f">
          구글 시트 주소
          <input
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void save()}
            placeholder="https://docs.google.com/spreadsheets/d/시트주소"
            maxLength={500}
            autoComplete="off"
            autoFocus
          />
        </label>
        <div className="row end">
          <button className="btn ghost" onClick={onClose}>
            닫기
          </button>
          <button className="btn acc" disabled={busy} onClick={() => void save()}>
            {busy ? '읽어 보는 중' : '저장하고 읽어 보기'}
          </button>
        </div>
      </div>
    </div>
  );
}

/** 오늘의집 아이디 · 비밀번호. 서버가 암호화해 두고 다시 보여 주지 않는다 */
function LoginDialog({
  kind,
  onClose,
  onSaved,
}: {
  kind: 'ohou' | 'naver_place';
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
        await api<Overview>(`conn/accounts/${kind}/login`, {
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
      <div className="box lk-conn-dlg" onClick={(e) => e.stopPropagation()}>
        <h3>{kind === 'ohou' ? '오늘의집 연결' : '네이버 플레이스 연결'}</h3>
        <p className="d">
          {kind === 'ohou'
            ? '시공 파트너센터 계정을 넣어 주세요.'
            : '개발사 네이버 계정을 넣어 주세요. 매장(플레이스)마다 이 계정을 주인 또는 관리자로 초대받아야 해요.'}
          <br />
          암호화해 저장하고, 자동 로그인에 써요.
        </p>
        <label className="f">
          아이디
          <input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            maxLength={100}
            autoComplete="off"
            autoFocus
          />
        </label>
        <label className="f">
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
        <div className="row end">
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

/**
 * 칸 맞추기: 시트의 어느 칸을 문의의 어느 자리에 넣을지 고른다. '자동'은 서버가 칸 이름으로 찾은 것,
 * '없음'은 그 자리를 비운다. 고르지 않은 칸은 메모에 '칸 이름: 값'으로 남는다. 이미 들어온 문의는 그대로다
 */
function MapDialog({
  info,
  onClose,
  onSaved,
}: {
  info: LitlyStatus;
  onClose: () => void;
  onSaved: (o: WithResult) => void;
}) {
  const AUTO = '__auto__';
  const [pick, setPick] = useState<Record<LitlyField, string>>(
    () =>
      Object.fromEntries(
        info.fields.map((f) => [f.key, f.fixed ? (f.now ?? '') : AUTO]),
      ) as Record<LitlyField, string>,
  );
  const [busy, setBusy] = useState(false);
  const used = Object.entries(pick).filter(([, v]) => v && v !== AUTO);
  const dup = used.length !== new Set(used.map(([, v]) => v)).size;
  const save = async () => {
    if (dup) {
      toast('한 칸을 두 자리에 고를 수 없어요.');
      return;
    }
    setBusy(true);
    try {
      const body = Object.fromEntries(Object.entries(pick).filter(([, v]) => v !== AUTO));
      const x = await api<WithResult>('conn/litly/map', { method: 'PUT', body });
      onSaved(x);
      toast(x.result?.error ? x.result.error : `저장했어요. ${resultText(x.result)}`);
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="modal show" onClick={onClose}>
      <div className="box lk-conn-dlg mid" onClick={(e) => e.stopPropagation()}>
        <h3>칸 맞추기</h3>
        <p className="d">
          시트의 어느 칸을 문의의 어느 자리에 넣을지 골라요. 고르지 않은 칸은 메모에 &lsquo;칸 이름: 값&rsquo;으로 남아요.
          이미 들어온 문의는 바뀌지 않고, 저장한 뒤 새로 들어오는 문의부터 적용돼요.
        </p>
        <div className="col" style={{ gap: 8 }}>
          {info.fields.map((f) => (
            <label key={f.key} className="row sm" style={{ gap: 10 }}>
              <span style={{ width: 84, flex: 'none' }}>{LITLY_FIELD_LABEL[f.key]}</span>
              <select
                className="grow"
                value={pick[f.key]}
                onChange={(e) => setPick((p) => ({ ...p, [f.key]: e.target.value }))}
              >
                <option value={AUTO}>자동{f.auto ? ` (${f.auto})` : ' (못 찾음)'}</option>
                <option value="">없음</option>
                {info.head
                  .filter((h) => h)
                  .map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
              </select>
            </label>
          ))}
        </div>
        {dup && <p className="xs red">같은 칸을 두 자리에 골랐어요.</p>}
        <div className="row end">
          <button className="btn ghost" onClick={onClose}>
            닫기
          </button>
          <button className="btn acc" disabled={busy || dup} onClick={() => void save()}>
            {busy ? '저장 중' : '저장하고 읽어 보기'}
          </button>
        </div>
      </div>
    </div>
  );
}
