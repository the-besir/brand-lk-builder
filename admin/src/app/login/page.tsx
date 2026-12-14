'use client';

import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { api } from '@the-besir/web/client';

/** 콘솔 로그인 화면(왼쪽 소개 + 오른쪽 로그인 카드). 직원은 이메일 + 비밀번호로 들어온다 */
function LoginForm() {
  const next = useSearchParams().get('next') || '/';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api('session/login', { body: { email, password } });
      window.location.href = next.startsWith('/') ? next : '/';
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="auth">
      <div className="orb" />
      <div className="auth-hero">
        <img className="blogo" src="/logo.png" alt="엘케이빌더" />
        <h1>
          상담부터 준공까지
          <br />
          <em>한 곳에서</em>
        </h1>
        <p>문의 · 견적 · 현장 · 공정 · 수금 · A/S를 서버 하나로. 대표와 직원이 같은 화면을 권한에 맞게 봐요.</p>
        <div className="auth-feat">
          <span>📋 문의 · 상담</span>
          <span>🧾 견적 스튜디오</span>
          <span>🏗️ 현장 · 공정</span>
          <span>💰 수금 · 손익</span>
          <span>🛠️ A/S</span>
        </div>
      </div>
      <form className="login card" onSubmit={submit}>
        <h2>로그인</h2>
        <div className="lsub">엘케이빌더 콘솔</div>
        <div className="brand">
          <img className="blogo" src="/logo.png" alt="엘케이빌더" />
          <div>
            <b>엘케이빌더</b>
            <small>(주)엘케이빌더 · LK BUILDER</small>
          </div>
        </div>
        <div className="col">
          <label htmlFor="em">이메일</label>
          <input id="em" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
          <label htmlFor="pw">비밀번호</label>
          <input id="pw" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          <button className="btn pri" style={{ width: '100%', marginTop: 8 }} disabled={busy}>
            {busy ? '확인 중…' : '로그인'}
          </button>
          {error && <div className="red sm">{error}</div>}
          <div className="xs mut">계정이 없으면 대표님께 요청해 주세요.</div>
        </div>
      </form>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
