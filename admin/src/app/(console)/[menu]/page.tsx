import { notFound } from 'next/navigation';
import { ADMIN_MENUS, type AdminMenuKey } from '@the-besir/shared';
import { Card, Empty } from '@the-besir/ui';

export const dynamicParams = false;
export function generateStaticParams() {
  return [{ menu: 'ohou' }];
}

/** 메뉴별 화면 자리. 단계마다 실제 화면으로 바꾼다(명세 "단계"). 승인함·설정은 따로 있다. */
export default async function MenuPage({ params }: { params: Promise<{ menu: string }> }) {
  const { menu } = await params;
  if (!(menu in ADMIN_MENUS) || menu === 'dash') notFound();
  const m = ADMIN_MENUS[menu as AdminMenuKey];
  return (
    <Card title={m.title}>
      <Empty>
        준비 중이에요.
        <br />
        <span className="sm">{m.sub}</span>
      </Empty>
    </Card>
  );
}
