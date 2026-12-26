'use client';

/**
 * 더비서 템플릿(tb) 그림 부품: 흐름 차트 · 작은 흐름선 · 나눔 막대.
 * 규칙: 선 2px · 점 지름 8px에 바탕색 테두리 2px · 눈금선은 실선 1px · 글자는 글자색(그림 색을 글자에 쓰지 않는다)
 */
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(Math.round(el.clientWidth)));
    ro.observe(el);
    setW(Math.round(el.clientWidth));
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/** 보기 좋은 눈금 (1 · 2 · 2.5 · 5 × 10ⁿ 간격) */
function niceTicks(lo: number, hi: number, want = 4) {
  if (!(hi > lo)) {
    const pad = Math.abs(hi) * 0.05 || 1;
    lo -= pad;
    hi += pad;
  }
  const raw = (hi - lo) / Math.max(1, want - 1);
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((k) => k * pow).find((s) => s >= raw) ?? 10 * pow;
  const min = Math.floor(lo / step) * step;
  const max = Math.ceil(hi / step) * step;
  const ticks: number[] = [];
  for (let v = min; v <= max + step / 2; v += step) ticks.push(Number(v.toFixed(6)));
  return { min, max, ticks };
}

type Pt = [number, number];
const f1 = (v: number) => v.toFixed(1);
/** 꺾은선 */
function straightPath(p: Pt[]) {
  return p.map(([a, b], i) => `${i ? 'L' : 'M'}${f1(a)} ${f1(b)}`).join('');
}
/**
 * 부드러운 곡선. 점과 점 사이를 둥글게 잇되 실제 값보다 높거나 낮게 넘치지 않는 방식(단조 보간)이라
 * 봉우리와 골짜기의 높이는 꺾은선과 똑같다.
 */
function smoothPath(p: Pt[]) {
  const n = p.length;
  if (n < 3) return straightPath(p);
  const dx: number[] = [];
  const s: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    dx[i] = p[i + 1][0] - p[i][0];
    s[i] = (p[i + 1][1] - p[i][1]) / dx[i];
  }
  const m: number[] = [s[0]];
  for (let i = 1; i < n - 1; i++) m[i] = s[i - 1] * s[i] <= 0 ? 0 : (s[i - 1] + s[i]) / 2;
  m[n - 1] = s[n - 2];
  for (let i = 0; i < n - 1; i++) {
    if (s[i] === 0) {
      m[i] = 0;
      m[i + 1] = 0;
      continue;
    }
    const a = m[i] / s[i];
    const b = m[i + 1] / s[i];
    const h = a * a + b * b;
    if (h > 9) {
      const k = 3 / Math.sqrt(h);
      m[i] = k * a * s[i];
      m[i + 1] = k * b * s[i];
    }
  }
  let d = `M${f1(p[0][0])} ${f1(p[0][1])}`;
  for (let i = 0; i < n - 1; i++) {
    const c = dx[i] / 3;
    d += `C${f1(p[i][0] + c)} ${f1(p[i][1] + m[i] * c)} ${f1(p[i + 1][0] - c)} ${f1(p[i + 1][1] - m[i + 1] * c)} ${f1(p[i + 1][0])} ${f1(p[i + 1][1])}`;
  }
  return d;
}

export interface TbTrendPoint {
  /** 가로축 이름 (예: 3월) */
  label: string;
  cur: number | null;
  prev: number | null;
  /** 아직 다 차지 않은 기간. 선에 잇지 않고 따로 표시한다 */
  partial?: boolean;
}

/**
 * 흐름 차트: 올해 선(강조색) + 전년 선(회색).
 * 달마다 값 차이가 작아서 세로축은 0에서 시작하지 않고 값이 있는 구간만 보여 준다 (선 차트라서 가능).
 * 올리면 세로 안내선과 두 해의 값이 뜨고, 누르면 그 기간이 골라진다.
 */
export function TbTrendChart({
  points,
  curName,
  prevName,
  selected,
  onSelect,
  format,
  formatAxis,
  delta,
  partialNote = '진행 중',
  height = 264,
  smooth,
}: {
  points: TbTrendPoint[];
  curName: string;
  prevName: string;
  selected: number;
  onSelect: (i: number) => void;
  /** 값 전체 표기 (말풍선) */
  format: (v: number) => string;
  /** 세로축 짧은 표기 */
  formatAxis: (v: number) => string;
  /** 말풍선 안 오르내림 표시 */
  delta?: (i: number) => ReactNode;
  partialNote?: string;
  height?: number;
  /** 선을 곡선으로 */
  smooth?: boolean;
}) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const n = points.length;
  const M = { l: 48, r: 8, t: 16, b: 48 };
  const pw = Math.max(0, w - M.l - M.r);
  const ph = height - M.t - M.b;
  const band = n ? pw / n : 0;
  const x = (i: number) => M.l + band * (i + 0.5);

  const solid = (p: TbTrendPoint) => (p.cur != null && !p.partial ? p.cur : null);
  const vals = points.flatMap((p) => [solid(p), p.prev]).filter((v): v is number => v != null);
  const { min, max, ticks } = niceTicks(vals.length ? Math.min(...vals) : 0, vals.length ? Math.max(...vals) : 1);
  const y = (v: number) => M.t + ph - ((v - min) / (max - min)) * ph;

  // 값이 이어지는 구간끼리만 선으로 잇는다
  const runs = (get: (p: TbTrendPoint) => number | null) => {
    const out: [number, number][][] = [];
    let cur: [number, number][] = [];
    points.forEach((p, i) => {
      const v = get(p);
      if (v == null) {
        if (cur.length) out.push(cur);
        cur = [];
      } else cur.push([x(i), y(v)]);
    });
    if (cur.length) out.push(cur);
    return out;
  };
  const line = smooth ? smoothPath : straightPath;
  const curRuns = runs(solid);
  const prevRuns = runs((p) => p.prev);
  const base = M.t + ph;
  const at = hover ?? selected;
  const tip = hover != null ? points[hover] : null;

  return (
    <div className="tb-trend" ref={ref} style={{ height }} onPointerLeave={() => setHover(null)}>
      {w > 0 && (
        <svg width={w} height={height} role="group" aria-label={`${curName} · ${prevName} 흐름`}>
          {/* 고른 기간 띠 */}
          {points[selected] ? <rect className="tb-trend-sel" x={M.l + band * selected + 2} y={M.t - 8} width={Math.max(0, band - 4)} height={ph + 8} rx={8} /> : null}
          {/* 눈금선 · 세로축 */}
          {ticks.map((t) => (
            <g key={t}>
              <line className="tb-trend-grid" x1={M.l} x2={w - M.r} y1={y(t)} y2={y(t)} />
              <text className="tb-trend-y" x={M.l - 12} y={y(t)} dy="4" textAnchor="end">
                {formatAxis(t)}
              </text>
            </g>
          ))}
          {/* 올해 선 아래 옅은 면 */}
          {curRuns.map((r, i) => (r.length > 1 ? <path key={i} className="tb-trend-area" d={`${line(r)}L${r[r.length - 1][0].toFixed(1)} ${base}L${r[0][0].toFixed(1)} ${base}Z`} /> : null))}
          {prevRuns.map((r, i) => (
            <path key={i} className="tb-trend-prev" d={line(r)} />
          ))}
          {curRuns.map((r, i) => (
            <path key={i} className="tb-trend-cur" d={line(r)} />
          ))}
          {/* 올렸을 때 세로 안내선 */}
          {hover != null ? <line className="tb-trend-cross" x1={x(hover)} x2={x(hover)} y1={M.t - 8} y2={base} /> : null}
          {points.map((p, i) => {
            const v = solid(p);
            return (
              <g key={i}>
                {p.prev != null && i === at ? <circle className="tb-trend-dot is-prev" cx={x(i)} cy={y(p.prev)} r={4} /> : null}
                {v != null ? <circle className={`tb-trend-dot ${i === at ? 'is-at' : ''}`} cx={x(i)} cy={y(v)} r={i === at ? 5 : 4} /> : null}
                <text className={`tb-trend-x ${i === selected ? 'is-sel' : ''}`} x={x(i)} y={base + 24} textAnchor="middle">
                  {p.label}
                </text>
                {p.partial ? (
                  <text className="tb-trend-note" x={x(i)} y={base + 42} textAnchor="middle">
                    {partialNote}
                  </text>
                ) : null}
              </g>
            );
          })}
          {/* 누르는 자리: 점이 아니라 기간 칸 전체 */}
          {points.map((p, i) => (
            <rect
              key={i}
              className="tb-trend-hit"
              x={M.l + band * i}
              y={0}
              width={band}
              height={height}
              role="button"
              tabIndex={0}
              aria-pressed={i === selected}
              aria-label={`${p.label} ${p.cur != null ? format(p.cur) : '기록 없음'}${p.partial ? ` (${partialNote})` : ''}${p.prev != null ? `, ${prevName} ${format(p.prev)}` : ''}`}
              onPointerEnter={() => setHover(i)}
              onFocus={() => setHover(i)}
              onBlur={() => setHover(null)}
              onClick={() => onSelect(i)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelect(i);
                }
              }}
            />
          ))}
        </svg>
      )}
      {tip && hover != null ? (
        <div className={`tb-tip ${hover > n / 2 ? 'is-left' : ''}`} style={{ left: x(hover) }} role="status">
          <div className="tb-tip-h">
            {tip.label}
            {tip.partial ? <span>{partialNote}</span> : null}
            {delta ? delta(hover) : null}
          </div>
          <div className="tb-tip-r">
            <i className="tb-key tb-key-cur" />
            <b>{tip.cur != null ? format(tip.cur) : '—'}</b>
            <span>{curName}</span>
          </div>
          <div className="tb-tip-r">
            <i className="tb-key tb-key-prev" />
            <b>{tip.prev != null ? format(tip.prev) : '—'}</b>
            <span>{prevName}</span>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/**
 * 작은 흐름선. 값이 없는 칸(null)은 잇지 않는다.
 *  - variant: plain(회색 선) · line(색 선) · area(색 선 + 아래로 옅어지는 면)
 *  - tone: brand(강조색) · up(오름 색) · down(내림 색)
 */
export function TbSpark({
  values,
  at,
  label,
  variant = 'plain',
  tone = 'brand',
  smooth,
  w = 104,
  h = 28,
}: {
  values: (number | null)[];
  /** 점을 찍을 칸 (고른 기간) */
  at?: number;
  label: string;
  variant?: 'plain' | 'line' | 'area';
  tone?: 'brand' | 'up' | 'down';
  smooth?: boolean;
  w?: number;
  h?: number;
}) {
  const gid = useId();
  const v = values.filter((x): x is number => x != null);
  if (v.length < 2) return <span className="tb-spark" />;
  const lo = Math.min(...v);
  const hi = Math.max(...v);
  const px = (i: number) => 5 + (i / (values.length - 1)) * (w - 10);
  const py = (val: number) => (hi > lo ? h - 5 - ((val - lo) / (hi - lo)) * (h - 10) : h / 2);
  const runs: Pt[][] = [];
  let cur: Pt[] = [];
  values.forEach((val, i) => {
    if (val == null) {
      if (cur.length) runs.push(cur);
      cur = [];
    } else cur.push([px(i), py(val)]);
  });
  if (cur.length) runs.push(cur);
  const path = smooth ? smoothPath : straightPath;
  const a = at != null ? values[at] : null;
  return (
    <svg className={`tb-spark is-${variant} is-${tone}`} width={w} height={h} role="img" aria-label={label}>
      {variant === 'area' ? (
        <>
          <defs>
            <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
              <stop className="tb-spark-g0" offset="0" />
              <stop className="tb-spark-g1" offset="1" />
            </linearGradient>
          </defs>
          {runs.map((r, i) => (r.length > 1 ? <path key={i} fill={`url(#${gid})`} d={`${path(r)}L${f1(r[r.length - 1][0])} ${h}L${f1(r[0][0])} ${h}Z`} /> : null))}
        </>
      ) : null}
      {runs.map((r, i) => (
        <path key={i} className="tb-spark-l" d={path(r)} />
      ))}
      {a != null && at != null ? <circle cx={px(at)} cy={py(a)} r={4} /> : null}
    </svg>
  );
}

/** 얇은 나눔 막대: 한 덩어리를 둘로. 숫자는 옆의 글자가 맡는다. scale(0~1)로 줄끼리 길이도 견줄 수 있다 */
export function TbSplit({ a, b, scale = 1, label }: { a: number; b: number; scale?: number; label: string }) {
  const t = a + b;
  if (!(t > 0)) return <span className="tb-split" />;
  return (
    <span className="tb-split" role="img" aria-label={label}>
      <span className="tb-split-in" style={{ width: `${Math.max(6, scale * 100).toFixed(1)}%` }}>
        {a > 0 ? <i className="a" style={{ flexGrow: a }} /> : null}
        {b > 0 ? <i className="b" style={{ flexGrow: b }} /> : null}
      </span>
    </span>
  );
}

/** 굵은 나눔 막대: 한 덩어리가 어떻게 갈리는지 한눈에. 몫(%)을 막대 안에 적는다 */
export function TbSplitTall({ parts }: { parts: { name: string; value: number; tone: 'a' | 'b' }[] }) {
  const t = parts.reduce((s, p) => s + p.value, 0);
  if (!(t > 0)) return null;
  return (
    <div className="tb-split-tall" role="img" aria-label={parts.map((p) => `${p.name} ${Math.round((p.value / t) * 100)}%`).join(', ')}>
      {parts.map((p) => (
        <span key={p.name} className={p.tone} style={{ flexGrow: p.value }}>
          {Math.round((p.value / t) * 100)}%
        </span>
      ))}
    </div>
  );
}
