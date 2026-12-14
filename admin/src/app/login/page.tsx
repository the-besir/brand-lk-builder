'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Icon } from '@the-besir/ui';
import { api } from '@the-besir/web/client';

// 아이디 기억하기: 아이디만 이 브라우저에 남긴다. 비밀번호는 브라우저 비밀번호 저장 기능에 맡긴다
const SAVED_ID = 'lk_admin_login_id';

function readSavedId() {
  try {
    return localStorage.getItem(SAVED_ID) ?? '';
  } catch {
    return '';
  }
}

function writeSavedId(id: string | null) {
  try {
    if (id) localStorage.setItem(SAVED_ID, id);
    else localStorage.removeItem(SAVED_ID);
  } catch {
    // 사생활 보호 모드 등에서는 저장하지 않는다
  }
}

/** 콘솔 로그인 화면(왼쪽 소개 + 오른쪽 로그인 카드). 직원은 이메일, 기본 관리자는 admin 으로 들어온다 */
function LoginForm() {
  const next = useSearchParams().get('next') || '/';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [showPw, setShowPw] = useState(false);
  const [remember, setRemember] = useState(false);

  useEffect(() => {
    const saved = readSavedId();
    if (saved) {
      setEmail(saved);
      setRemember(true);
    }
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api('session/login', { body: { email, password } });
      writeSavedId(remember ? email.trim() : null);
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
          <label htmlFor="em">아이디(이메일)</label>
          <input
            id="em"
            type="text"
            inputMode="email"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            autoComplete="username"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
          <label htmlFor="pw">비밀번호</label>
          <div className="pw-field">
            <input
              id="pw"
              type={showPw ? 'text' : 'password'}
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
            <button
              type="button"
              className="pw-toggle"
              onClick={() => setShowPw((v) => !v)}
              aria-label={showPw ? '비밀번호 숨기기' : '비밀번호 보기'}
              aria-pressed={showPw}
            >
              <Icon name={showPw ? 'eyeOff' : 'eye'} size={18} />
            </button>
          </div>
          <label className="remember">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
            아이디 기억하기
          </label>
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
