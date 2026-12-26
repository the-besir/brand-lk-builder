'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { won } from './interior';

type Level = 'OK' | 'WARN' | 'OVER' | 'NOBUDGET';
interface Line {
  key: string;
  label: string;
  planned: number;
  spent: number;
  committed: number;
  pct: number | null;
  level: Level;
}
interface Budget {
  plan: boolean;
  lines: Line[];
  total: Line;
  labor: number;
  alerts: { id: string; key: string; level: string; pct: number | null; at: string }[];
}

const COLOR: Record<Level, string> = { OK: 'var(--acc2)', WARN: 'var(--tb-warning)', OVER: 'var(--tb-danger-text)', NOBUDGET: 'var(--tb-danger-text)' };
const TAG: Record<Level, string> = { OK: '', WARN: 'yel', OVER: 'red', NOBUDGET: 'red' };
const LABEL: Record<Level, string> = { OK: '', WARN: '90% 넘음', OVER: '예산 초과', NOBUDGET: '견적에 없음' };

function Bar({ l }: { l: Line }) {
  const base = Math.max(l.planned, l.committed, 1);
  return (
    <div className="row sm" style={{ gap: 8 }}>
      <span style={{ width: 110 }} className={l.key === 'total' ? 'b' : 'mut'}>
        {l.key === 'total' ? '전체' : l.label}
      </span>
      <div className="grow" style={{ position: 'relative', height: 12, borderRadius: 6, background: 'var(--line)' }}>
        <div style={{ position: 'absolute', inset: 0, width: `${(l.spent / base) * 100}%`, borderRadius: 6, background: COLOR[l.level] }} />
        <div
          style={{
            position: 'absolute',
            inset: 0,
            width: `${(l.committed / base) * 100}%`,
            borderRadius: 6,
            background: COLOR[l.level],
            opacity: 0.35,
          }}
        />
        {l.planned > 0 && l.committed > l.planned && (
          <div style={{ position: 'absolute', top: -3, bottom: -3, left: `${(l.planned / base) * 100}%`, width: 2, background: 'var(--ink)' }} title="예산" />
        )}
      </div>
      <span style={{ width: 150, textAlign: 'right' }}>
        {won(l.committed)} / {l.planned ? won(l.planned) : '–'}
      </span>
      <span style={{ width: 92, textAlign: 'right' }}>
        {l.level !== 'OK' ? <span className={`tag ${TAG[l.level]}`}>{l.pct != null ? `${l.pct}%` : LABEL[l.level]}</span> : <span className="mut">{l.pct != null ? `${l.pct}%` : ''}</span>}
      </span>
    </div>
  );
}

/**
 * 현장 공종별 예산 소진 (원가 권한). 예산 = 견적 원가 × 1.1 (+ 승인된 변경 공사 원가는 기타·관리).
 * 진한 막대는 발주 완료 이후 지출, 옅은 막대는 발주 요청까지. 90% · 100% 를 넘으면 담당에게 알림이 간다.
 */
export function BudgetCard({ projectId, version }: { projectId: string; version: number }) {
  const [b, setB] = useState<Budget | null>(null);
  useEffect(() => {
    api<Budget>(`budget/${projectId}`)
      .then(setB)
      .catch((e: Error) => toast(e.message));
  }, [projectId, version]);
  if (!b || (!b.lines.length && !b.labor)) return null;
  const bad = b.lines.filter((l) => l.level !== 'OK').length;
  return (
    <div className="card col" style={{ gap: 6 }}>
      <div className="row" style={{ gap: 8 }}>
        <span className="b sm">공종별 예산</span>
        {bad > 0 && <span className="tag red">경고 {bad}</span>}
        <span className="grow" />
        <span className="xs mut">예산 = 견적 원가 × 1.1 · 진한 막대 발주 완료 이후 · 옅은 막대 발주 요청 포함</span>
      </div>
      {!b.plan && <div className="xs mut">견적에 원가가 없어 예산 비교 · 경고를 하지 않아요. 견적 줄에 원가 단가를 넣으면 켜져요.</div>}
      {b.lines.map((l) => (
        <Bar key={l.key} l={l} />
      ))}
      {b.labor > 0 && (
        <div className="row xs mut" style={{ gap: 8 }}>
          <span style={{ width: 110 }}>인건비 (출역)</span>
          <span>{won(b.labor)} · 전체에만 들어가요</span>
        </div>
      )}
      {b.plan && (
        <div style={{ borderTop: '1px solid var(--line)', paddingTop: 6 }}>
          <Bar l={b.total} />
        </div>
      )}
    </div>
  );
}

/** 원가 경고 현장 모음 (발주 · 지출 메뉴, 원가 권한) */
export function BudgetOverview() {
  const [rows, setRows] = useState<{ id: string; name: string; total: Line; lines: Line[] }[] | null>(null);
  useEffect(() => {
    api<{ id: string; name: string; total: Line; lines: Line[] }[]>('budget')
      .then(setRows)
      .catch(() => setRows([]));
  }, []);
  if (!rows?.length) return null;
  return (
    <div className="card col" style={{ gap: 6 }}>
      <div className="row" style={{ gap: 8 }}>
        <span className="b sm">원가 경고 현장</span>
        <span className="tag red">{rows.length}</span>
        <span className="grow" />
        <span className="xs mut">견적 원가의 90%를 넘었거나 견적에 없는 공종에 돈이 나간 현장</span>
      </div>
      {rows.slice(0, 8).map((p) => (
        <div key={p.id} className="row wrap sm" style={{ gap: 6 }}>
          <Link href={`/proj/${p.id}?tab=exp`} className="b" style={{ minWidth: 160 }}>
            {p.name}
          </Link>
          {p.lines.map((l) => (
            <span key={l.key} className={`tag ${TAG[l.level]}`}>
              {l.label} {l.pct != null ? `${l.pct}%` : LABEL[l.level]}
            </span>
          ))}
          <span className="grow" />
          <span className={`xs ${p.total.level === 'OK' ? 'mut' : 'red'}`}>전체 {p.total.pct ?? '–'}%</span>
        </div>
      ))}
    </div>
  );
}
