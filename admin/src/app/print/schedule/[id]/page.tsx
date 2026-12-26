'use client';

import { use, useEffect, useMemo, useState } from 'react';
import { toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { BoardCalendar, swVars } from '@/components/board-calendar';
import { addDay, dayDiff, md, projectSwatch, tradeSwatch, useBoardMeta, weekOf, type BProject, type BTask } from '@/components/board-lib';
import { PRINT_CSS, kDay, type Company } from '@/components/projx-print';

/** 현장 한 곳의 공정표. 공사 기간 전체를 주 단위 달력으로 찍는다. 인쇄 창에서 PDF 로 저장한다 */
export default function SchedulePrint({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const meta = useBoardMeta();
  const [d, setD] = useState<{ project: BProject; tasks: BTask[] } | null>(null);
  const [co, setCo] = useState<Company | null>(null);
  const [open, setOpen] = useState(true);
  const [mono, setMono] = useState(false);
  const [wide, setWide] = useState(true);
  const [tags, setTags] = useState(false);

  useEffect(() => {
    api<{ project: BProject; tasks: BTask[] }>(`board/projects/${id}`)
      .then((r) => {
        setD(r);
        document.title = `${r.project.name} 공정표`;
      })
      .catch((e: Error) => toast(e.message));
    api<Company>('company')
      .then(setCo)
      .catch(() => undefined);
  }, [id]);

  const tasks = useMemo(() => (d?.tasks ?? []).filter((t) => !open || !t.hideFromClient).map((t) => ({ ...t, done: false })), [d, open]);
  const ws = meta?.prefs.weekStart ?? 0;
  const [from, to] = useMemo(() => {
    const days = [d?.project.startDate, d?.project.endDate, ...tasks.flatMap((t) => [t.startDate, t.endDate])].filter((x): x is string => !!x).sort();
    return [days[0] ?? '', days[days.length - 1] ?? ''];
  }, [d, tasks]);
  if (!d || !meta) return <div style={{ padding: 40 }}>불러오는 중…</div>;
  const p = d.project;
  const weeks: string[] = [];
  if (from) for (let w = weekOf(from, ws); w <= to && weeks.length < 60; w = addDay(w, 7)) weeks.push(w);
  const trades = [...new Set(tasks.map((t) => t.trade))];

  return (
    <div className="ct lk-ps">
      <style>{PRINT_CSS + `@page{size:A4 ${wide ? 'landscape' : 'portrait'};margin:10mm}.ct.lk-ps .page{width:${wide ? 297 : 210}mm;min-height:0;padding:12mm}@media print{.ct.lk-ps .page{width:auto;padding:0}}`}</style>
      <div className="no-print bar">
        <label>
          <input type="checkbox" checked={open} onChange={(e) => setOpen(e.target.checked)} />
          고객에게 숨긴 일정 빼기
        </label>
        <label>
          <input type="checkbox" checked={tags} onChange={(e) => setTags(e.target.checked)} />
          협력팀 · 담당 보이기
        </label>
        <label>
          <input type="checkbox" checked={mono} onChange={(e) => setMono(e.target.checked)} />
          한 가지 색으로
        </label>
        <label>
          <input type="checkbox" checked={!wide} onChange={(e) => setWide(!e.target.checked)} />
          세로 종이
        </label>
        <button disabled={!weeks.length} onClick={() => window.print()}>
          인쇄 · PDF로 저장
        </button>
      </div>
      <div className="page">
        <header className="lk-ps-hd">
          <div>
            <h1>{p.name} 공정표</h1>
            <p>
              {[p.address, from && `${kDay(from)} ~ ${kDay(to)} (${dayDiff(from, to) + 1}일)`].filter(Boolean).join(' · ')}
            </p>
          </div>
          <p>
            {co?.name}
            <br />
            {md(meta.today)} 기준
          </p>
        </header>
        {weeks.length === 0 ? (
          <p className="none">아직 잡힌 일정이 없어요.</p>
        ) : (
          <BoardCalendar
            meta={{ ...meta, today: '', prefs: { ...meta.prefs, align: true, showTags: tags, showProject: false } }}
            projects={[p]}
            tasks={tasks}
            pays={[]}
            office={[]}
            weeks={weeks}
            combined={false}
            swatchOf={(t) => (mono ? projectSwatch(p, meta.colors) : tradeSwatch(t.trade, meta))}
            cellClass={(x) => (x < from || x > to ? 'out' : '')}
          />
        )}
        {!mono && trades.length > 0 && (
          <div className="lk-ps-key">
            {trades.map((t) => (
              <span key={t} style={swVars(tradeSwatch(t, meta))}>
                <i />
                {t}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
