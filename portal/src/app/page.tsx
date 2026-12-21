/**
 * 엘케이빌더 고객(건축주) 포털 첫 화면. 손님은 담당자가 보낸 링크(/p/:token)로 우리 집 공사 현황을 본다.
 * 견적 열람 · A/S 접수 · 휴대폰 인증은 다음 단계.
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
        <h1 style={{ fontSize: 20, margin: '0 0 6px' }}>엘케이빌더 고객 포털</h1>
        <p className="mut sm" style={{ margin: 0 }}>
          담당자가 문자 · 카톡으로 보내 드린 링크로 들어오시면 공사 일정 · 현장 사진 · 마감재 · 결제 일정을 볼 수 있어요.
        </p>
      </div>
    </main>
  );
}
