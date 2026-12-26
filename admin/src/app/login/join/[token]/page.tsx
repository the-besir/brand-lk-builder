'use client';

import { use, useEffect, useState } from 'react';
import { api } from '@the-besir/web/client';

interface Opened {
  name: string;
  jobRole: string | null;
  state: 'PENDING' | 'EXPIRED' | 'ACCEPTED';
  expiresAt: string;
}

/**
 * 초대받은 사람이 여는 화면 (로그인 없음). 팀 관리에서 보낸 초대 링크로 들어와
 * 이메일과 비밀번호를 직접 정하고 합류한다. 초대장 하나는 한 사람만 쓴다.
 */
export default function JoinPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const [inv, setInv] = useState<Opened | null>(null);
  const [gone, setGone] = useState('');
  const [f, setF] = useState({ email: '', password: '', again: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<Opened>(`team/invites/open/${token}`)
      .then(setInv)
      .catch((e: Error) => setGone(e.message));
  }, [token]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (f.password.length < 8) return setErr('비밀번호는 8자 이상이에요.');
    if (f.password !== f.again) return setErr('비밀번호 두 칸이 서로 달라요.');
    setBusy(true);
    setErr('');
    try {
      await api(`team/invites/open/${token}/accept`, { body: { email: f.email.trim(), password: f.password } });
      await api('session/login', { body: { email: f.email.trim(), password: f.password } });
      window.location.href = '/';
    } catch (e2) {
      setErr((e2 as Error).message);
      setBusy(false);
    }
  };

  const closed = gone || (inv && inv.state !== 'PENDING');
  return (
    <main className="lk-tj">
      <div className="panel">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="logo" src={'/logo.png'} alt="엘케이빌더" />
        {!inv && !gone ? (
          <p className="lead">초대장을 확인하고 있어요…</p>
        ) : closed ? (
          <>
            <h1>{inv?.state === 'ACCEPTED' ? '이미 쓴 초대장이에요' : inv?.state === 'EXPIRED' ? '기한이 지난 초대장이에요' : '초대장을 열 수 없어요'}</h1>
            <p className="lead">
              {inv?.state === 'ACCEPTED' ? '이미 합류하셨다면 로그인해 주세요.' : '주소가 바뀌었거나 닫혔어요. 초대한 분에게 새 초대장을 부탁해 주세요.'}
            </p>
            <a className="btn" href={'/login'}>
              로그인 화면으로
            </a>
          </>
        ) : (
          inv && (
            <>
              <div>
                <h1>{inv.name} 님, 반가워요</h1>
                <p className="lead">엘케이빌더 팀에 초대받으셨어요. 로그인에 쓸 이메일과 비밀번호를 정하면 바로 합류해요.</p>
              </div>
              <div className="who">
                <b>{inv.name}</b>
                {inv.jobRole && <span className="tag">{inv.jobRole}</span>}
              </div>
              <form onSubmit={submit}>
                <div className="lk-tm-f">
                  <label htmlFor="j-em">이메일</label>
                  <input id="j-em" type="email" required autoComplete="username" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} placeholder="name@example.com" />
                </div>
                <div className="lk-tm-f">
                  <label htmlFor="j-pw">비밀번호</label>
                  <input id="j-pw" type="password" required minLength={8} maxLength={72} autoComplete="new-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} placeholder="8자 이상" />
                </div>
                <div className="lk-tm-f">
                  <label htmlFor="j-pw2">비밀번호 한 번 더</label>
                  <input id="j-pw2" type="password" required maxLength={72} autoComplete="new-password" value={f.again} onChange={(e) => setF({ ...f, again: e.target.value })} />
                </div>
                {err && (
                  <p className="err" role="alert">
                    {err}
                  </p>
                )}
                <button className="btn acc" disabled={busy}>
                  {busy ? '합류하는 중…' : '합류하기'}
                </button>
              </form>
            </>
          )
        )}
      </div>
    </main>
  );
}
