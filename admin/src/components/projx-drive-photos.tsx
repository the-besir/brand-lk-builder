'use client';

import { useEffect, useMemo, useState } from 'react';
import { Icon, toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { Lightbox, Thumb, type PxDetail } from './projx-kit';
import { saveZip } from './photo-tools';

/** 드라이브의 '현장 사진' 칸: 일지 · 메모 · A/S · 채팅 · 도면 사진이 저절로 모여 공정 · 출처 · 달 폴더로 나뉜다 */
interface Pic {
  id: string;
  source: string;
  url: string | null;
  date: string;
  caption: string;
  trade: string | null;
}
const BY = { trade: '공정', source: '출처', month: '달' } as const;
type By = keyof typeof BY;

export function AutoPhotos({ p, onManage }: { p: PxDetail; onManage?: () => void }) {
  const [rows, setRows] = useState<Pic[] | null>(null);
  const [by, setBy] = useState<By>('trade');
  const [cur, setCur] = useState<string | null>(null);
  const [light, setLight] = useState<number | null>(null);
  const [busy, setBusy] = useState('');
  useEffect(() => {
    api<{ photos: Pic[] }>(`projx/${p.id}/photos`)
      .then((d) => setRows(d.photos))
      .catch((e: Error) => (toast(e.message), setRows([])));
  }, [p.id]);
  const groups = useMemo(() => {
    const m = new Map<string, Pic[]>();
    for (const x of rows ?? []) {
      const k = by === 'trade' ? (x.trade ?? '공정 없음') : by === 'source' ? x.source : `${x.date.slice(0, 4)}년 ${Number(x.date.slice(5, 7))}월`;
      m.set(k, [...(m.get(k) ?? []), x]);
    }
    return [...m.entries()].sort((a, b) => (by === 'month' ? 0 : b[1].length - a[1].length));
  }, [rows, by]);
  const list = cur ? (groups.find(([k]) => k === cur)?.[1] ?? []) : (rows ?? []);
  return (
    <>
      <div className="lk-bar">
        <h3 className="lk-sec">
          {cur ?? '현장 사진'} <span className="n">{list.length}장</span>
        </h3>
        <span className="grow" />
        <span className="seg" role="group" aria-label="나누는 기준">
          {(Object.keys(BY) as By[]).map((k) => (
            <button key={k} className={by === k ? 'on' : ''} aria-pressed={by === k} onClick={() => (setBy(k), setCur(null))}>
              {BY[k]}별
            </button>
          ))}
        </span>
        {onManage && (
          <button className="btn sm" onClick={onManage}>
            사진 탭에서 보기
          </button>
        )}
        <button className="btn sm" disabled={!!busy || !list.length} onClick={() => saveZip(list.map((x) => ({ url: x.url, name: [x.date, x.trade ?? x.source].join(' ') })), `${p.alias || p.name} ${cur ?? '현장 사진'}`, setBusy)}>
          <Icon name="download" size={16} />
          {busy || '모두 받기'}
        </button>
      </div>
      <p className="sm mut">현장일지 · 메모 · A/S · 채팅에 올린 사진이 저절로 모여요. 여기서는 지울 수 없고, 올린 자리에서 고쳐요.</p>
      {!rows && <p className="sm mut">불러오는 중…</p>}
      {rows?.length === 0 && (
        <div className="lk-dv-drop">
          <Icon name="image" size={28} />
          <b>아직 모인 사진이 없어요.</b>
          <span>현장일지에 사진을 붙이면 여기에 공정별로 나뉘어 보여요.</span>
        </div>
      )}
      {!!rows?.length && (
        <div className="lk-chips" role="group" aria-label="폴더">
          <button className={`chip ${cur === null ? 'on' : ''}`} onClick={() => setCur(null)}>
            전체 {rows.length}
          </button>
          {groups.map(([k, v]) => (
            <button key={k} className={`chip ${cur === k ? 'on' : ''}`} onClick={() => setCur(k)}>
              {k} {v.length}
            </button>
          ))}
        </div>
      )}
      <div className="lk-st-grid wide">
        {list.map((x, i) => (
          <Thumb key={x.source + x.id} url={x.url} alt={x.caption} onClick={() => setLight(i)}>
            <span className="lk-st-src">
              {Number(x.date.slice(5, 7))}.{Number(x.date.slice(8, 10))} {x.trade ?? x.source}
            </span>
          </Thumb>
        ))}
      </div>
      {light !== null && <Lightbox items={list.map((x) => ({ url: x.url, caption: [x.date, x.source, x.trade, x.caption].filter(Boolean).join(' · ') }))} index={light} onIndex={setLight} onClose={() => setLight(null)} />}
    </>
  );
}
