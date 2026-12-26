'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Icon, LoginShell } from '@the-besir/ui';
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
    <LoginShell
      logo={'/logo.png'}
      logoAlt="엘케이빌더"
      title={
        <>
          상담부터 준공까지
          <br />한 곳에서
        </>
      }
      desc="대표와 직원이 같은 화면을 권한에 맞게 봐요."
      tags={['문의 · 상담', '견적 스튜디오', '현장 · 공정', '수금 · 손익', 'A/S']}
      caption="(주)엘케이빌더"
    >
      <form onSubmit={submit}>
        <h2 className="tbl-t">로그인</h2>
        <p className="tbl-st">엘케이빌더 콘솔</p>
        <div className="tbl-fld">
          <label htmlFor="em">아이디(이메일)</label>
          <input
            id="em"
            className="tbl-in"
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
        </div>
        <div className="tbl-fld">
          <label htmlFor="pw">비밀번호</label>
          <div className="pw-wrap">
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
              className="pw-eye"
              onClick={() => setShowPw((v) => !v)}
              aria-label={showPw ? '비밀번호 숨기기' : '비밀번호 보기'}
              aria-pressed={showPw}
            >
              <Icon name={showPw ? 'eyeOff' : 'eye'} size={18} />
            </button>
          </div>
        </div>
        <label className="tbl-check">
          <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
          아이디 기억하기
        </label>
        {error && (
          <p className="tbl-err" role="alert">
            {error}
          </p>
        )}
        <button className="tbl-btn" disabled={busy}>
          {busy ? '확인하는 중' : '로그인'}
        </button>
        <p className="tbl-foot">계정이 없으면 대표님께 요청해 주세요</p>
      </form>
    </LoginShell>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
