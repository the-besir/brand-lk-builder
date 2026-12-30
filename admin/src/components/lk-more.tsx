'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ADMIN_MENU_GROUPS, ADMIN_MENUS, isCostMenu, type AdminMenuKey } from '@the-besir/shared';
import { Icon, type IconName } from '@the-besir/ui';
import { api, logout, useMe, type Me } from '@the-besir/web/client';
import { FeedbackDialog } from './lk-pulse';

/** 더보기(휴대폰): 아래에서 올라오는 판과 /more 화면이 같이 쓰는 메뉴 격자, 화면 끝 바닥글 */

export const menuHref = (k: AdminMenuKey) => (k === 'dash' ? '/' : `/${k}`);
/** 권한이 없는 메뉴와, 원가 열람 권한이 없으면 원가 메뉴를 숨긴다. 서버도 같은 규칙으로 막는다 */
export const canSeeOne = (me: Me | null, k: AdminMenuKey) =>
  !!me && (me.access[k] ?? 'NONE') !== 'NONE' && (!isCostMenu(k) || me.user.canSeeCost);
/** 마케팅 설정(conn)은 연결이나 인스타 권한 중 하나만 있어도 보인다. 안에서 볼 수 있는 칸만 나온다 */
export const canSeeMenu = (me: Me | null, k: AdminMenuKey) => canSeeOne(me, k) || (k === 'conn' && canSeeOne(me, 'insta'));

export function MenuGrid({ onGo }: { onGo?: () => void }) {
  const { me } = useMe();
  const [talk, setTalk] = useState(false);
  return (
    <div className="lk-more">
      {ADMIN_MENU_GROUPS.map((g) => {
        const keys = g.keys.filter((k) => canSeeMenu(me, k));
        if (!keys.length) return null;
        return (
          <section key={g.label || 'top'}>
            {g.label && <h3>{g.label}</h3>}
            <div className="g">
              {keys.map((k) => (
                <Link key={k} href={menuHref(k)} onClick={onGo}>
                  <Icon name={k as IconName} size={22} />
                  {ADMIN_MENUS[k].label}
                </Link>
              ))}
            </div>
          </section>
        );
      })}
      <div className="end">
        <button type="button" className="btn" onClick={() => setTalk(true)}>
          피드백
        </button>
        <button type="button" className="btn" onClick={() => void logout()}>
          <Icon name="logout" size={18} />
          로그아웃
        </button>
      </div>
      {talk && <FeedbackDialog onClose={() => setTalk(false)} />}
    </div>
  );
}

export function MoreSheet({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && document.querySelectorAll('.modal.show').length === 1 && onClose();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);
  return (
    <div className="modal show lk-more-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="box col" role="dialog" aria-modal="true" aria-label="전체 메뉴">
        <div className="row lk-mhead">
          <h2>전체 메뉴</h2>
          <span className="grow" />
          <button className="btn sm ghost" onClick={onClose}>
            닫기
          </button>
        </div>
        <MenuGrid onGo={onClose} />
      </div>
    </div>
  );
}

interface Company {
  name?: string;
  ceo?: string;
  bizNo?: string;
  address?: string;
  phone?: string;
}
const DOCS = {
  terms: { title: '이용약관', body: '이 콘솔은 엘케이빌더 구성원이 현장과 업무를 관리하는 데 써요.\n계정은 본인만 쓰고, 고객 정보는 업무에 필요한 만큼만 봐 주세요.\n\n정식 약관은 회사가 확정하면 여기에 실어요.' },
  privacy: { title: '개인정보 처리방침', body: '고객 이름 · 연락처 · 주소는 견적과 공사, A/S 에만 써요.\n연락처와 출입 비밀번호는 암호로 바꿔 보관해요.\n\n정식 방침은 회사가 확정하면 여기에 실어요.' },
  leave: { title: '계정 삭제 요청', body: '계정을 지우려면 대표나 관리자에게 말해 주세요.\n팀 메뉴에서 계정을 끄면 바로 로그인할 수 없고, 남긴 업무 기록은 회사에 남아요.' },
  biz: { title: '사업자 정보', body: '' },
};
export function Footer() {
  const [open, setOpen] = useState<keyof typeof DOCS | null>(null);
  const [co, setCo] = useState<Company | null>(null);
  const show = (k: keyof typeof DOCS) => {
    setOpen(k);
    if (k === 'biz' && !co)
      api<Company>('company')
        .then(setCo)
        .catch(() => setCo({}));
  };
  const biz = co && [['상호', co.name || '엘케이빌더'], ['대표', co.ceo], ['사업자등록번호', co.bizNo], ['주소', co.address], ['전화', co.phone]];
  return (
    <footer className="lk-foot">
      {(Object.keys(DOCS) as (keyof typeof DOCS)[]).map((k) => (
        <button key={k} type="button" onClick={() => show(k)}>
          {DOCS[k].title}
        </button>
      ))}
      {open && (
        <div className="modal show" onMouseDown={(e) => e.target === e.currentTarget && setOpen(null)}>
          <div className="box col" role="dialog" aria-modal="true" aria-label={DOCS[open].title}>
            <div className="row lk-mhead">
              <h2>{DOCS[open].title}</h2>
              <span className="grow" />
              <button className="btn sm ghost" onClick={() => setOpen(null)}>
                닫기
              </button>
            </div>
            {open === 'biz' ? (
              <dl className="kv">
                {(biz || []).map(([k, v]) => (
                  <div key={k} style={{ display: 'contents' }}>
                    <dt>{k}</dt>
                    <dd>{v || '아직 적지 않았어요'}</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className="lk-notice-body">{DOCS[open].body}</p>
            )}
          </div>
        </div>
      )}
    </footer>
  );
}
