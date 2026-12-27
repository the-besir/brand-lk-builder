'use client';
import { useEffect, useState } from 'react';
import { Card, Icon, toast } from '@the-besir/ui';
import { api, useMe } from '@the-besir/web/client';
import Link from 'next/link';
import { LoadState } from './load-state';
import { ago, copyText } from './projx-kit';
interface Item {
  id: string;
  project: string;
  projectId: string;
  customer?: string | null;
  kind: string;
  name: string;
  model: string | null;
  size: string | null;
  url: string | null;
  checked: boolean;
  createdAt: string;
}
/** 사흘 안에 등록했고 아직 확인하지 않은 것 */
const isNew = (r: Item) =>
  !r.checked && Date.now() - Date.parse(r.createdAt) < 3 * 86_400_000;

/** 고객이 고객 페이지에서 등록한 가전 · 가구. 홈에서는 현장마다 접히는 줄, 현장 안에서는 그 현장 것만 */
export function ClientItems({ projectId }: { projectId?: string }) {
  const { me } = useMe();
  const [rows, set] = useState<Item[] | null>(null),
    [hit, setHit] = useState(''),
    [rev, bump] = useState(0),
    [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    setFailed(false);
    api<Item[]>('home/items' + (projectId ? '?projectId=' + projectId : ''))
      .then((r) => live && set(r))
      .catch((e) => live && (setFailed(true), toast(e.message)));
    return () => {
      live = false;
    };
  }, [projectId, rev]);
  useEffect(() => {
    const id = new URLSearchParams(location.search).get('clientItem');
    if (id && rows?.length) {
      setHit(id);
      document
        .getElementById('item-' + id)
        ?.scrollIntoView({ block: 'center' });
    }
  }, [rows]);
  const list = rows ?? [];
  const sites = new Map<string, Item[]>();
  for (const r of list) sites.set(r.projectId, [...(sites.get(r.projectId) ?? []), r]);
  const copy = (items: Item[]) =>
    void copyText(
      items
        .map((r) =>
          [r.project, r.name, r.model, r.size, r.url]
            .filter(Boolean)
            .join(' · '),
        )
        .join('\n'),
    );
  const row = (r: Item) => (
    <div id={'item-' + r.id} className={`lk-ci ${hit === r.id ? 'hit' : ''}`} key={r.id}>
      <div className="tx">
        <b>
          {r.name}
          {isNew(r) && <span className="tag blu">NEW</span>}
        </b>
        <span className="sm mut">
          {[
            r.kind === 'APPLIANCE' ? '가전' : '가구',
            r.model,
            r.size,
            ago(r.createdAt),
          ]
            .filter(Boolean)
            .join(' · ')}
        </span>
      </div>
      {r.url && /^https?:\/\//i.test(r.url) && (
        <a className="btn sm" target="_blank" rel="noreferrer" href={r.url}>
          모델 페이지
          <Icon name="link" size={14} />
        </a>
      )}
      <button
        className="btn sm"
        aria-pressed={r.checked}
        disabled={me?.access.proj !== 'WRITE'}
        onClick={async () => {
          try {
            await api('home/items/' + r.id, {
              method: 'PATCH',
              body: { checked: !r.checked },
            });
            bump((x) => x + 1);
          } catch (e) {
            toast((e as Error).message);
          }
        }}
      >
        {r.checked && <Icon name="check" size={14} />}
        {r.checked ? '확인함' : '확인'}
      </button>
    </div>
  );
  return (
    <Card>
      <div className="lk-bar">
        <h3 className="lk-sec">고객이 등록한 가전 · 가구</h3>
        {!!list.length && (
          <span className="sm mut">
            {projectId ? '' : `진행 중 현장 ${sites.size}곳 · `}확인{' '}
            {list.filter((r) => r.checked).length}/{list.length}
          </span>
        )}
        <span className="grow" />
        {!!list.length && (
          <button className="btn sm ghost" onClick={() => copy(list)}>
            목록 복사
          </button>
        )}
      </div>
      {!rows && <LoadState failed={failed} onRetry={() => bump((x) => x + 1)} />}
      {rows && !rows.length && (
        <p className="sm mut">
          {projectId
            ? '고객 페이지에서 마감재를 공개하면 고객이 제품을 등록할 수 있어요.'
            : '아직 등록된 제품이 없어요. 고객이 고객 페이지에서 가전 · 가구를 적으면 현장별로 모여요.'}
        </p>
      )}
      {projectId
        ? (['APPLIANCE', 'FURNITURE'] as const).map((k) => {
            const items = list.filter((x) => (x.kind === 'APPLIANCE') === (k === 'APPLIANCE'));
            const left = items.filter((x) => !x.checked).length;
            return items.length ? (
              <section key={k}>
                <h4 className="lk-ci-h">
                  {k === 'APPLIANCE' ? '가전' : '가구'} {items.length}
                  {!!left && <span className="sm mut">확인 전 {left}</span>}
                </h4>
                {items.map(row)}
              </section>
            ) : null;
          })
        : [...sites].map(([id, items], i) => {
            const n = (k: string) => items.filter((x) => x.kind === k).length;
            const ap = n('APPLIANCE');
            return (
              <details key={id} className="lk-cis" open={i === 0}>
                <summary>
                  <Icon name="chevD" size={16} />
                  <span className="tx">
                    <b>
                      {items[0].project}
                      {items.some(isNew) && <span className="tag blu">NEW</span>}
                    </b>
                    <span className="sm mut">
                      {[
                        ap && `가전 ${ap}`,
                        items.length - ap && `가구 ${items.length - ap}`,
                        `마지막 등록 ${ago(items[0].createdAt)}`,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </span>
                </summary>
                {items.map(row)}
                <Link className="btn sm ghost" href={`/proj/${id}?tab=finish`}>
                  마감재 탭에서 보기
                  <Icon name="chevR" size={14} />
                </Link>
              </details>
            );
          })}
    </Card>
  );
}
