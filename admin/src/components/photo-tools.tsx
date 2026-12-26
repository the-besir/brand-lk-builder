'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { zipNames, zipParts } from '@the-besir/shared';
import { Icon, toast } from '@the-besir/ui';
import { uploadPhoto } from './interior';

/** 사진 · 자료를 여러 개 다루는 도구: ZIP 으로 받기 · 기기 공유 · 사진에 그리기 */

export interface Take {
  name: string;
  url: string | null;
}
const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'application/pdf': 'pdf' };

/** 주소에서 파일을 읽어 온다. 못 읽은 것은 빼고 몇 개인지 알려 준다 */
async function grab(items: Take[], say?: (v: string) => void) {
  const out: { name: string; blob: Blob }[] = [];
  let lost = 0;
  for (const [i, it] of items.entries()) {
    say?.(`모으는 중 ${i + 1}/${items.length}`);
    try {
      if (!it.url) throw new Error('no url');
      const r = await fetch(it.url);
      if (!r.ok) throw new Error(String(r.status));
      const blob = await r.blob();
      const ext = EXT[blob.type];
      out.push({ name: /\.[A-Za-z0-9]{2,5}$/.test(it.name) || !ext ? it.name : `${it.name}.${ext}`, blob });
    } catch {
      lost++;
    }
  }
  return { out, lost };
}

const LIMIT = 500;
export async function saveZip(items: Take[], title: string, say?: (v: string) => void) {
  if (!items.length) return void toast('받을 파일이 없어요.');
  if (items.length > LIMIT) return void toast(`한 번에 ${LIMIT}개까지 받을 수 있어요. 나눠서 골라 주세요.`);
  try {
    const { out, lost } = await grab(items, say);
    if (!out.length) return void toast('파일을 읽지 못했어요. 저장소가 꺼져 있을 수 있어요.');
    say?.('묶는 중');
    const names = zipNames(out.map((o) => o.name));
    const files = await Promise.all(out.map(async (o, i) => ({ name: names[i]!, data: new Uint8Array(await o.blob.arrayBuffer()) })));
    const url = URL.createObjectURL(new Blob(zipParts(files) as BlobPart[], { type: 'application/zip' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${title.replace(/[\\/:*?"<>|]/g, ' ').trim() || '자료'}.zip`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    toast(lost ? `${out.length}개를 받았어요. ${lost}개는 읽지 못해 뺐어요.` : `${out.length}개를 ZIP 하나로 받았어요.`);
  } catch (e) {
    toast((e as Error).message);
  } finally {
    say?.('');
  }
}

/** 휴대폰의 공유 창으로 여러 장 보내기. 못 하는 기기에서는 ZIP 으로 받는다 */
export async function shareFiles(items: Take[], title: string, say?: (v: string) => void) {
  const { out } = await grab(items.slice(0, 30), say);
  say?.('');
  const names = zipNames(out.map((o) => o.name));
  const files = out.map((o, i) => new File([o.blob], names[i]!, { type: o.blob.type }));
  if (files.length && navigator.canShare?.({ files })) {
    if (items.length > 30) toast('한 번에 30장까지 공유해요. 앞의 30장을 보낼게요.');
    return void navigator.share({ files, title }).catch(() => undefined);
  }
  await saveZip(items, title, say);
}

type Tool = 'pen' | 'arrow' | 'rect' | 'text';
interface Mark {
  tool: Tool;
  color: string;
  size: number;
  pts: [number, number][];
  text?: string;
}
const TOOLS: [Tool, string][] = [
  ['pen', '펜'],
  ['arrow', '화살표'],
  ['rect', '네모'],
  ['text', '글자'],
];
const COLORS: [string, string][] = [
  ['--red-600', '빨강'],
  ['--orange-500', '주황'],
  ['--white', '흰색'],
  ['--cool-900', '검정'],
];

function paint(c: CanvasRenderingContext2D, m: Mark) {
  const [a, b] = [m.pts[0]!, m.pts[m.pts.length - 1]!];
  c.strokeStyle = c.fillStyle = m.color;
  c.lineWidth = m.size;
  c.lineCap = c.lineJoin = 'round';
  c.beginPath();
  if (m.tool === 'pen') {
    c.moveTo(...a);
    for (const p of m.pts) c.lineTo(...p);
    c.stroke();
  } else if (m.tool === 'rect') {
    c.strokeRect(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));
  } else if (m.tool === 'arrow') {
    const t = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const h = m.size * 5;
    c.moveTo(...a);
    c.lineTo(...b);
    for (const d of [-0.5, 0.5]) {
      c.moveTo(...b);
      c.lineTo(b[0] - h * Math.cos(t + d), b[1] - h * Math.sin(t + d));
    }
    c.stroke();
  } else {
    c.font = `600 ${m.size * 7}px Pretendard, sans-serif`;
    c.textBaseline = 'middle';
    c.fillText(m.text ?? '', ...a);
  }
}

/** 사진 위에 그리기. 원본은 그대로 두고 그린 사진을 새로 올려 fileId 를 돌려준다 */
export function DrawDialog({ url, onClose, onSaved }: { url: string; onClose: () => void; onSaved: (fileId: string) => Promise<void> }) {
  const cv = useRef<HTMLCanvasElement>(null);
  const img = useRef<ImageBitmap | null>(null);
  const live = useRef<Mark | null>(null);
  const [marks, setMarks] = useState<Mark[]>([]);
  const [tool, setTool] = useState<Tool>('pen');
  const [color, setColor] = useState(COLORS[0]![0]);
  const [bold, setBold] = useState(1);
  const [text, setText] = useState('');
  const [state, setState] = useState<'load' | 'ready' | 'fail' | 'busy'>('load');

  const draw = useCallback(() => {
    const c = cv.current?.getContext('2d');
    if (!c || !img.current) return;
    c.drawImage(img.current, 0, 0, c.canvas.width, c.canvas.height);
    for (const m of [...marks, ...(live.current ? [live.current] : [])]) paint(c, m);
  }, [marks]);
  useEffect(() => {
    let gone = false;
    fetch(url)
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error())))
      .then((b) => createImageBitmap(b))
      .then((b) => {
        if (gone || !cv.current) return;
        const k = Math.min(1, 2000 / Math.max(b.width, b.height));
        cv.current.width = Math.round(b.width * k);
        cv.current.height = Math.round(b.height * k);
        img.current = b;
        setState('ready');
      })
      .catch(() => !gone && setState('fail'));
    return () => {
      gone = true;
    };
  }, [url]);
  useEffect(draw, [draw, state]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopImmediatePropagation();
        if (!marks.length || confirm('그린 것을 버리고 닫을까요?')) onClose();
      } else if ((e.metaKey || e.ctrlKey) && e.key === 'z') {
        e.preventDefault();
        setMarks((m) => m.slice(0, -1));
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [marks.length, onClose]);

  const at = (e: React.PointerEvent): [number, number] => {
    const r = cv.current!.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * cv.current!.width, ((e.clientY - r.top) / r.height) * cv.current!.height];
  };
  const start = (e: React.PointerEvent) => {
    if (state !== 'ready') return;
    if (tool === 'text' && !text.trim()) return toast('넣을 글자를 먼저 적어 주세요.');
    const el = cv.current!;
    const m: Mark = { tool, color: getComputedStyle(el).getPropertyValue(color).trim(), size: (Math.max(el.width, el.height) / 240) * bold, pts: [at(e)], text: text.trim() };
    if (tool === 'text') return setMarks([...marks, m]);
    el.setPointerCapture(e.pointerId);
    live.current = m;
  };
  const go = (e: React.PointerEvent) => {
    if (!live.current) return;
    live.current.pts.push(at(e));
    draw();
  };
  const end = () => {
    const m = live.current;
    live.current = null;
    if (m && m.pts.length > 1) setMarks((v) => [...v, m]);
  };
  const save = async () => {
    setState('busy');
    try {
      const b = await new Promise<Blob | null>((ok) => cv.current!.toBlob(ok, 'image/jpeg', 0.9));
      if (!b) throw new Error('사진을 만들지 못했어요.');
      await onSaved(await uploadPhoto(new File([b], '표시한 사진.jpg', { type: 'image/jpeg' })));
      onClose();
    } catch (e) {
      toast((e as Error).message);
      setState('ready');
    }
  };
  return (
    <div className="lk-light lk-mk" role="dialog" aria-modal="true" aria-label="사진에 그리기">
      <div className="bar">
        <button className="btn sm" onClick={onClose} aria-label="닫기">
          <Icon name="x" size={16} />
        </button>
        {TOOLS.map(([k, l]) => (
          <button key={k} className={`btn sm ${tool === k ? 'pick' : ''}`} aria-pressed={tool === k} onClick={() => setTool(k)}>
            {l}
          </button>
        ))}
        {tool === 'text' && <input data-guard-skip value={text} maxLength={40} onChange={(e) => setText(e.target.value)} placeholder="적고 사진을 눌러 주세요" aria-label="넣을 글자" />}
        <span className="cs" role="radiogroup" aria-label="색">
          {COLORS.map(([k, l]) => (
            <button key={k} role="radio" aria-checked={color === k} aria-label={l} onClick={() => setColor(k)}>
              <i style={{ background: `var(${k})` }} />
            </button>
          ))}
        </span>
        <button className="btn sm" onClick={() => setBold(bold === 1 ? 2 : 1)}>
          {bold === 1 ? '가늘게' : '굵게'}
        </button>
        <span className="grow" />
        <button className="btn sm" disabled={!marks.length} onClick={() => setMarks(marks.slice(0, -1))}>
          <Icon name="undo" size={16} />
          되돌리기
        </button>
        <button className="btn sm save" disabled={!marks.length || state !== 'ready'} onClick={save}>
          {state === 'busy' ? '저장하는 중' : '새 사진으로 저장'}
        </button>
      </div>
      <div className="stage">
        {state === 'fail' ? <p className="none">사진을 불러오지 못했어요.</p> : <canvas ref={cv} onPointerDown={start} onPointerMove={go} onPointerUp={end} onPointerCancel={end} />}
      </div>
    </div>
  );
}
