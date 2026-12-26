import type { ReactNode } from 'react';

/**
 * 로그인 화면 틀 (본사 · 점주 공통, 2026-12-21 사용자 고름: A 노을 · 유리 카드 · 1280 안에 · 움직임 · 칩 있음).
 * 화면 전체에 한 장으로 깔린 노을 빛(천천히 떠다님) 위에 왼쪽 소개, 오른쪽 유리 카드.
 * 1180 아래는 위아래로 쌓고, 640 아래는 폰 크기. 스타일은 tb-login.css.
 * 브랜드가 바뀌면 logo · 글 · tags 만 넘기면 되고, 빛 색은 --brand-* 를 따른다.
 */
export function LoginShell({
  logo,
  logoAlt,
  title,
  desc,
  tags,
  caption,
  children,
}: {
  logo: string;
  logoAlt: string;
  title: ReactNode;
  desc: ReactNode;
  tags?: string[];
  caption?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="tbl">
      <div className="tbl-bg" aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
      </div>
      <div className="tbl-page">
        <section className="tbl-intro">
          <img className="tbl-logo" src={logo} alt={logoAlt} />
          <div className="tbl-mid">
            <h1 className="tbl-h">{title}</h1>
            <p className="tbl-p">{desc}</p>
            {tags && tags.length > 0 && (
              <ul className="tbl-tags">
                {tags.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
            )}
          </div>
          {caption && <p className="tbl-cap">{caption}</p>}
        </section>
        <div className="tbl-card">{children}</div>
        {caption && <p className="tbl-cap is-under">{caption}</p>}
      </div>
    </div>
  );
}
