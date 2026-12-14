import Link from 'next/link';
import { ADMIN_MENU_GROUPS, ADMIN_MENUS } from '@the-besir/shared';
import { Icon, type IconName } from '@the-besir/ui';

/** 모바일 하단바 '더보기': 전체 메뉴. */
export default function MorePage() {
  return (
    <div className="col" style={{ gap: 14 }}>
      {ADMIN_MENU_GROUPS.map((g) => (
        <div key={g.label || 'top'} className="card">
          {g.label && <h3>{g.label}</h3>}
          {g.keys.map((k) => (
            <Link key={k} href={k === 'dash' ? '/' : `/${k}`} className="nav">
              <Icon name={k as IconName} />
              {ADMIN_MENUS[k].label}
            </Link>
          ))}
        </div>
      ))}
    </div>
  );
}
