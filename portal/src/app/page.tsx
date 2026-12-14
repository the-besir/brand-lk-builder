/**
 * 엘케이빌더 고객(건축주) 포털 자리. 현장 페이지 · 견적 열람 · A/S 접수와 휴대폰 인증은 5단계에서 만든다.
 * 지금은 로그인 없이 안내 화면 하나만 둔다.
 */
export default function PortalHome() {
  return (
    <main
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 24,
      }}
    >
      <div className="card" style={{ maxWidth: 360, width: '100%', textAlign: 'center', padding: 28 }}>
        <img className="blogo" src="/logo.png" alt="엘케이빌더" style={{ height: 64, margin: '0 auto 16px' }} />
        <h1 style={{ fontSize: 20, margin: '0 0 6px' }}>엘케이빌더 고객 포털 준비 중</h1>
        <p className="mut sm" style={{ margin: 0 }}>
          공사 일정 · 결제 일정 · 마감재 · A/S 접수를 여기서 확인할 수 있게 준비하고 있어요.
        </p>
      </div>
    </main>
  );
}
