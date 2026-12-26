'use client';

import { use, useEffect, useRef, useState } from 'react';
import { PRINT_CSS } from '@/components/projx-print';

/** 공정표 달력처럼 공용 스타일을 쓰는 문서도 있어, 이 앱의 lk- 규칙을 감싼 곳 안에도 넣는다 */
const sharedCss = () =>
  [...document.styleSheets]
    .flatMap((s) => {
      try {
        return [...s.cssRules].map((r) => r.cssText);
      } catch {
        return []; // 다른 주소의 스타일은 읽을 수 없다
      }
    })
    .filter((t) => t.includes('.lk-'))
    .join('\n');

/**
 * 현장 문서 묶음 인쇄 · PDF. ?docs=/print/contract/…,/print/completion/… 로 받은 인쇄 화면을 차례로 불러
 * 한 화면에 이어 붙인다. 문서마다 모양이 섞이지 않게 따로 감싸(shadow) 넣는다.
 */
export default function BundlePrint({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [docs, setDocs] = useState<string[] | null>(null);
  const [done, setDone] = useState(0);
  const [failed, setFailed] = useState<string[]>([]);
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const raw = new URLSearchParams(window.location.search).get('docs') ?? '';
    // 우리 인쇄 화면 주소만 받는다
    setDocs([...new Set(raw.split(',').filter((u) => /^\/print\/[a-z-]+\/[\w-]+(\/[\w-]+)?$/.test(u) && !u.startsWith('/print/bundle')))].slice(0, 12));
    document.title = '현장 문서 묶음';
  }, [id]);

  useEffect(() => {
    if (!docs || !host.current) return;
    const root = host.current;
    root.replaceChildren();
    let live = true;
    const frames: HTMLIFrameElement[] = [];
    docs.forEach((url) => {
      const slot = document.createElement('div');
      slot.className = 'doc';
      root.appendChild(slot);
      const fr = document.createElement('iframe');
      fr.src = url;
      fr.style.cssText = 'position:fixed;left:-9999px;top:0;width:900px;height:1200px;border:0;visibility:hidden';
      document.body.appendChild(fr);
      frames.push(fr);
      let tries = 0;
      const poll = () => {
        if (!live) return;
        const d = fr.contentDocument;
        const ct = d?.querySelector('.ct');
        if (ct && ct.querySelector('.page')) {
          const sh = slot.shadowRoot ?? slot.attachShadow({ mode: 'open' });
          const css = [...d!.querySelectorAll('.ct style')].map((s) => s.textContent ?? '').join('\n');
          const st = document.createElement('style');
          st.textContent = `${sharedCss()}\n${css}\n.ct .no-print{display:none!important}\n.ct a{color:inherit;text-decoration:none}\n:host{display:block}`;
          const copy = ct.cloneNode(true) as HTMLElement;
          copy.querySelectorAll('style').forEach((s) => s.remove());
          sh.replaceChildren(st, copy);
          fr.remove();
          setDone((n) => n + 1);
        } else if (++tries > 60) {
          fr.remove();
          setFailed((v) => [...v, url]);
          setDone((n) => n + 1);
        } else setTimeout(poll, 250);
      };
      fr.addEventListener('load', () => setTimeout(poll, 250));
    });
    return () => {
      live = false;
      frames.forEach((f) => f.remove());
    };
  }, [docs]);

  if (!docs) return <div style={{ padding: 40 }}>불러오는 중…</div>;
  if (docs.length === 0) return <div style={{ padding: 40 }}>묶을 문서가 없어요. 현장의 편의기능 &gt; 현장 문서 묶어 PDF 에서 다시 골라 주세요.</div>;
  const ready = done >= docs.length;

  return (
    <div className="ct">
      <style>{PRINT_CSS}</style>
      <style>{`.bundle .doc{display:block}@media print{.bundle .doc{break-after:page}.bundle .doc:last-child{break-after:auto}}`}</style>
      <div className="no-print bar">
        <span>
          {ready ? `문서 ${docs.length - failed.length}개를 이어 붙였어요.` : `문서를 불러오는 중… ${done}/${docs.length}`}
          {failed.length > 0 && ` (${failed.length}개는 열지 못해 뺐어요)`}
        </span>
        <button disabled={!ready || failed.length === docs.length} onClick={() => window.print()}>
          인쇄 · PDF로 저장
        </button>
      </div>
      <div className="bundle" ref={host} />
    </div>
  );
}
