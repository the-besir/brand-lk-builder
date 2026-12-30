'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon, toast, type IconName } from '@the-besir/ui';
import { writeClipboard } from '@the-besir/web/client';

/** 사진을 파일로 공유한다. 파일 공유가 안 되는 브라우저에서는 주소를 복사한다 (주소는 7일 동안 열린다) */
export async function sharePhotos(list: { url: string; name: string }[], title: string) {
  try {
    const files = await Promise.all(
      list.map(async (p) => {
        const r = await fetch(p.url);
        if (!r.ok) throw Error();
        const b = await r.blob();
        return new File([b], p.name, { type: b.type || 'image/jpeg' });
      }),
    );
    if (navigator.canShare?.({ files })) return await navigator.share({ files, title });
  } catch (e) {
    if ((e as Error).name === 'AbortError') return;
  }
  try {
    await writeClipboard(list.map((p) => new URL(p.url, window.location.href).href).join('\n'));
    toast(`이 브라우저는 사진 공유를 못 해서 주소 ${list.length}개를 복사했어요.`);
  } catch {
    toast('공유하지 못했어요. 묶어서 저장한 뒤 보내 주세요.');
  }
}

type Tool = 'pen' | 'arrow' | 'rect' | 'text';
interface Mark {
  tool: Tool;
  color: string;
  w: number;
  pts: [number, number][];
  text?: string;
}
const TOOLS: { key: Tool; label: string; icon: IconName }[] = [
  { key: 'pen', label: '펜', icon: 'pen' },
  { key: 'arrow', label: '화살표', icon: 'arrowUR' },
  { key: 'rect', label: '네모', icon: 'rect' },
  { key: 'text', label: '글', icon: 'letter' },
];
// 사진 위에서 잘 보이는 색 (화면 색이 아니라 사진에 그려지는 잉크)
const INKS = [
  ['#e5352b', '빨강'],
  ['#ffd400', '노랑'],
  ['#ffffff', '흰색'],
  ['#111111', '검정'],
] as const;

function draw(g: CanvasRenderingContext2D, m: Mark) {
  const [a, b] = [m.pts[0], m.pts[m.pts.length - 1]];
  g.strokeStyle = g.fillStyle = m.color;
  g.lineWidth = m.w;
  g.lineCap = g.lineJoin = 'round';
  if (m.tool === 'text') {
    const px = m.w * 7;
    g.font = `600 ${px}px Pretendard, sans-serif`;
    g.textBaseline = 'top';
    g.lineWidth = px / 6;
    g.strokeStyle = m.color === '#111111' ? '#ffffff' : '#111111';
    g.strokeText(m.text ?? '', a[0], a[1]);
    g.fillText(m.text ?? '', a[0], a[1]);
    return;
  }
  g.beginPath();
  if (m.tool === 'rect') g.rect(a[0], a[1], b[0] - a[0], b[1] - a[1]);
  else {
    g.moveTo(a[0], a[1]);
    if (m.tool === 'pen') for (const p of m.pts) g.lineTo(p[0], p[1]);
    else {
      const t = Math.atan2(b[1] - a[1], b[0] - a[0]);
      const h = m.w * 5;
      g.lineTo(b[0], b[1]);
      for (const s of [-0.5, 0.5]) {
        g.moveTo(b[0], b[1]);
        g.lineTo(b[0] - h * Math.cos(t + s), b[1] - h * Math.sin(t + s));
      }
    }
  }
  g.stroke();
}

/** 사진 마크업: 펜 · 화살표 · 네모 · 글을 그려 인쇄 · 공유 · 내려받기. 원래 사진은 바뀌지 않는다 */
export function PhotoMarkup({ url, name, onClose }: { url: string; name: string; onClose: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [err, setErr] = useState(false);
  const [marks, setMarks] = useState<Mark[]>([]);
  const [now, setNow] = useState<Mark | null>(null);
  const [tool, setTool] = useState<Tool>('pen');
  const [color, setColor] = useState<string>(INKS[0][0]);

  useEffect(() => {
    let blobUrl = '';
    let gone = false;
    // 저장할 수 있게 파일로 받아 그린다 (다른 주소의 그림을 그대로 그리면 저장이 막힌다)
    fetch(url)
      .then((r) => (r.ok ? r.blob() : Promise.reject(Error())))
      .then((b) => {
        blobUrl = URL.createObjectURL(b);
        const i = new Image();
        i.onload = () => !gone && setImg(i);
        i.onerror = () => setErr(true);
        i.src = blobUrl;
      })
      .catch(() => setErr(true));
    return () => {
      gone = true;
      if (blobUrl) URL.revokeObjectURL(blobUrl);
    };
  }, [url]);

  const scale = img ? Math.min(1, 2400 / Math.max(img.naturalWidth, img.naturalHeight)) : 1;
  const paint = useCallback(() => {
    const c = ref.current;
    const g = c?.getContext('2d');
    if (!c || !g || !img) return;
    g.clearRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
    for (const m of now ? [...marks, now] : marks) draw(g, m);
  }, [img, marks, now]);
  useEffect(paint, [paint]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopImmediatePropagation();
        onClose();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        setMarks((m) => m.slice(0, -1));
      }
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [onClose]);

  const at = (e: React.PointerEvent): [number, number] => {
    const c = ref.current!;
    const b = c.getBoundingClientRect();
    return [((e.clientX - b.left) / b.width) * c.width, ((e.clientY - b.top) / b.height) * c.height];
  };
  const down = (e: React.PointerEvent) => {
    if (!img) return;
    const c = ref.current!;
    const p = at(e);
    const w = Math.max(3, Math.round(Math.max(c.width, c.height) / 220));
    if (tool === 'text') {
      const text = prompt('사진에 적을 글')?.trim();
      if (text) setMarks([...marks, { tool, color, w, pts: [p], text }]);
      return;
    }
    c.setPointerCapture(e.pointerId);
    setNow({ tool, color, w, pts: [p] });
  };
  const move = (e: React.PointerEvent) => {
    if (!now) return;
    const p = at(e);
    setNow({ ...now, pts: now.tool === 'pen' ? [...now.pts, p] : [now.pts[0], p] });
  };
  const up = () => {
    if (now && now.pts.length > 1) setMarks([...marks, now]);
    setNow(null);
  };

  const out = async (fn: (u: string) => void | Promise<void>) => {
    const b = await new Promise<Blob | null>((ok) => ref.current!.toBlob(ok, 'image/jpeg', 0.92));
    if (!b) return toast('사진을 만들지 못했어요.');
    const u = URL.createObjectURL(b);
    await fn(u);
    setTimeout(() => URL.revokeObjectURL(u), 60_000);
  };
  const file = name.replace(/\.\w+$/, '') + '_마크업.jpg';
  const save = () =>
    out((u) => {
      const a = document.createElement('a');
      a.href = u;
      a.download = file;
      a.click();
    });
  const print = () => {
    const w = window.open('', '_blank');
    if (!w) return toast('팝업이 막혀 있어요. 브라우저에서 허용해 주세요.');
    void out((u) => {
      w.document.title = file;
      const i = w.document.createElement('img');
      i.style.maxWidth = '100%';
      i.onload = () => w.print();
      i.src = u;
      w.document.body.append(i);
    });
  };

  return (
    <div className="lk-light lk-of-mark" role="dialog" aria-modal="true" aria-label="사진 마크업">
      <div className="bar">
        <button type="button" className="btn sm" onClick={onClose} aria-label="마크업 닫기">
          <Icon name="x" size={16} />
        </button>
        <div className="tl" role="radiogroup" aria-label="도구">
          {TOOLS.map((t) => (
            <button key={t.key} type="button" role="radio" aria-checked={tool === t.key} className={`btn sm ${tool === t.key ? 'on' : ''}`} onClick={() => setTool(t.key)}>
              <Icon name={t.icon} size={16} />
              {t.label}
            </button>
          ))}
        </div>
        <div className="tl" role="radiogroup" aria-label="색">
          {INKS.map(([v, l]) => (
            <button key={v} type="button" role="radio" aria-checked={color === v} aria-label={l} title={l} className={`ink ${color === v ? 'on' : ''}`} onClick={() => setColor(v)}>
              <i style={{ background: v }} />
            </button>
          ))}
        </div>
        <button type="button" className="btn sm" disabled={!marks.length} onClick={() => setMarks(marks.slice(0, -1))}>
          <Icon name="undo" size={16} />
          되돌리기
        </button>
        <span className="grow" />
        <button type="button" className="btn sm" disabled={!img} onClick={print}>
          인쇄
        </button>
        <button type="button" className="btn sm" disabled={!img} onClick={() => void out((u) => sharePhotos([{ url: u, name: file }], file))}>
          공유
        </button>
        <button type="button" className="btn sm" disabled={!img} onClick={() => void save()}>
          <Icon name="download" size={16} />
          내려받기
        </button>
      </div>
      <div className="stage">
        {err ? (
          <p className="none">사진을 불러오지 못해 그릴 수 없어요.</p>
        ) : !img ? (
          <p className="none">사진을 불러오는 중이에요</p>
        ) : (
          <canvas ref={ref} width={Math.round(img.naturalWidth * scale)} height={Math.round(img.naturalHeight * scale)} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => setNow(null)} />
        )}
      </div>
    </div>
  );
}
