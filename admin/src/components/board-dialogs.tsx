'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import {
  BOARD_COLORS_DEFAULT,
  BOARD_COLOR_STYLES,
  BOARD_COPY_DEFAULT,
  BOARD_COPY_ITEMS,
  BOARD_FONT_MAX,
  BOARD_FONT_MIN,
  BOARD_TEXT_TONES,
  BOARD_TRADES,
  PROJECT_COLORS,
  PROJECT_STATES,
  axisTone,
  boardSwatch,
  holidayName,
  projectColorIdx,
  tradeColorIdx,
  userColorIdx,
  weakCount,
  type BoardColorAxis,
  type BoardColorStyle,
  type BoardColors,
  type BoardCopy,
  type BoardCopyItem,
  type BoardTextTone,
  type BoardTrade,
} from '@the-besir/shared';
import { Icon, toast } from '@the-besir/ui';
import { api, useCan } from '@the-besir/web/client';
import { refreshCompanyTrades } from './company-trades';
import {
  BoardModal,
  Check,
  Seg2,
  WD,
  addDay,
  copyText,
  dayDiff,
  dow,
  hit,
  md,
  patchMeta,
  savePrefs,
  weekOf,
  type BProject,
  type BTask,
  type BVendor,
  type BoardMeta,
  type BoardOverview,
} from './board-lib';

const swStyle = (s: { bg: string; fg: string; line: string }) => ({ '--c-bg': s.bg, '--c-fg': s.fg, '--c-line': s.line }) as CSSProperties;
const HUES = ['빨강', '주황', '노랑', '연두', '초록', '청록', '하늘', '파랑', '남색', '보라', '자주', '갈색'];
const colorName = (i: number) => (i < 12 ? HUES[i]! : `진한 ${HUES[i - 12]!}`);

/* ───────── 공정 관리 ───────── */

/** 공정 관리 (회사 공통 공정 목록): 쓰는 공정 · 순서 · 짧은 이름 · 찾는 낱말 */
export function TradeManager({ meta, onClose, onSaved }: { meta: Pick<BoardMeta, 'trades' | 'colors'>; onClose: () => void; onSaved?: (trades: BoardTrade[]) => void }) {
  const can = useCan();
  const [list, setList] = useState<BoardTrade[]>(meta.trades);
  const [name, setName] = useState('');
  const [drag, setDrag] = useState<number | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (i: number, p: Partial<BoardTrade>) => setList((l) => l.map((t, k) => (k === i ? { ...t, ...p } : t)));
  const move = (from: number, to: number) =>
    setList((l) => {
      if (to < 0 || to >= l.length) return l;
      const n = [...l];
      const [x] = n.splice(from, 1);
      n.splice(to, 0, x!);
      return n;
    });
  const add = () => {
    const n = name.trim();
    if (!n) return;
    if (list.some((t) => t.name === n)) return toast('같은 이름의 공정이 이미 있어요.');
    setList((l) => [...l, { name: n, custom: true, words: [n] }]);
    setName('');
  };
  const save = async () => {
    setBusy(true);
    try {
      const trades = await api<BoardTrade[]>('board/trades', { method: 'PUT', body: { trades: list.map((t) => ({ ...t, words: (t.words ?? []).map((w) => w.trim()).filter(Boolean) })) } });
      patchMeta({ trades });
      refreshCompanyTrades();
      onSaved?.(trades);
      toast('공정 목록을 저장했어요.');
      onClose();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <BoardModal
      title="공정 관리"
      onClose={onClose}
      width={640}
      foot={
        <>
          <button className="btn ghost" onClick={() => setList(BOARD_TRADES)}>
            처음 상태로
          </button>
          <span className="grow" />
          <button className="btn" onClick={onClose}>
            닫기
          </button>
          <button className="btn acc" disabled={busy} onClick={save}>
            저장
          </button>
        </>
      }
    >
      <p className="sm mut lk-bd-lead">회사 모두가 같이 쓰는 공정 목록이에요. 순서는 시공 순서이고, 일정을 적으면 여기 낱말로 공정을 맞춰요. 꺼 둔 공정은 고르는 목록에서 빠져요.</p>
      <div className="row lk-bd-addrow">
        <input className="grow" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} placeholder="더할 공정 이름 (예: 에어컨 배관)" maxLength={30} />
        <button className="btn" onClick={add}>
          공정 더하기
        </button>
      </div>
      <div className="lk-bd-trades">
        {list.map((t, i) => (
          <div
            key={t.name}
            className={`lk-bd-trade ${t.off ? 'off' : ''} ${drag === i ? 'drag' : ''}`}
            draggable
            onDragStart={() => setDrag(i)}
            onDragOver={(e) => {
              e.preventDefault();
              if (drag !== null && drag !== i) {
                move(drag, i);
                setDrag(i);
              }
            }}
            onDragEnd={() => setDrag(null)}
          >
            <div className="row">
              <span className="lk-bd-grip" aria-hidden="true">
                <Icon name="grip" size={18} />
              </span>
              <i className="lk-bd-dot" style={swStyle(boardSwatch(tradeColorIdx(t.name, list, meta.colors), meta.colors))} />
              <button type="button" className="grow lk-bd-tname" onClick={() => setOpen(open === t.name ? null : t.name)} aria-expanded={open === t.name}>
                <b>{t.name}</b>
                <small>{t.hint ?? (t.custom ? '회사가 더한 공정' : (t.words ?? []).slice(0, 4).join(' · '))}</small>
              </button>
              <button className="btn xs ghost" onClick={() => move(i, i - 1)} disabled={i === 0} aria-label={`${t.name} 위로`}>
                <Icon name="chevD" size={16} style={{ transform: 'rotate(180deg)' }} />
              </button>
              <button className="btn xs ghost" onClick={() => move(i, i + 1)} disabled={i === list.length - 1} aria-label={`${t.name} 아래로`}>
                <Icon name="chevD" size={16} />
              </button>
              <label className="lk-bd-sw" title={t.off ? '안 쓰는 공정' : '쓰는 공정'}>
                <input type="checkbox" checked={!t.off} onChange={(e) => set(i, { off: !e.target.checked })} aria-label={`${t.name} 쓰기`} />
                <i />
              </label>
            </div>
            {open === t.name && (
              <div className="lk-bd-tedit">
                <div>
                  <label>짧은 이름 (휴대폰 칩)</label>
                  <input value={t.short ?? ''} disabled={!can('set.label')} onChange={(e) => set(i, { short: e.target.value })} maxLength={12} placeholder={t.name} />
                </div>
                <div>
                  <label>찾는 낱말 (쉼표로 나눠요)</label>
                  <input value={(t.words ?? []).join(', ')} disabled={!can('set.keyword')} onChange={(e) => set(i, { words: e.target.value.split(',').map((w) => w.trimStart()) })} placeholder="일정 글에 이 낱말이 있으면 이 공정으로" />
                </div>
                {t.custom && (
                  <button className="btn sm dan" onClick={() => setList((l) => l.filter((_, k) => k !== i))}>
                    <Icon name="trash" size={16} />이 공정 빼기
                  </button>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </BoardModal>
  );
}

/* ───────── 보기 설정 ───────── */

export function ViewSettings({
  meta,
  mode,
  onClose,
  onColors,
  onTrades,
}: {
  meta: BoardMeta;
  /** calendar: 모아 보기 달력 · list: 목록 · project: 현장 하나의 달력 */
  mode: 'calendar' | 'list' | 'project';
  onClose: () => void;
  onColors: () => void;
  /** 있으면 공정 관리로 가는 줄도 보인다 (현장 하나의 달력) */
  onTrades?: () => void;
}) {
  const can = useCan();
  const p = meta.prefs;
  const font = Math.min(BOARD_FONT_MAX, Math.max(BOARD_FONT_MIN, p.font));
  return (
    <BoardModal
      float title="보기 설정" onClose={onClose} width={440}>
      <div className="lk-bd-set" data-guard-skip>
        <section>
          <h4>
            글씨 크기 <small>모든 달력 · 내 계정에만 저장</small>
          </h4>
          <div className="row lk-bd-font">
            <button className="btn sm" onClick={() => savePrefs({ font: Math.max(BOARD_FONT_MIN, font - 1) })} aria-label="글씨 작게">
              <Icon name="minus" size={16} />
            </button>
            <input type="range" min={BOARD_FONT_MIN} max={BOARD_FONT_MAX} step={1} value={font} onChange={(e) => savePrefs({ font: Number(e.target.value) })} aria-label="글씨 크기" />
            <button className="btn sm" onClick={() => savePrefs({ font: Math.min(BOARD_FONT_MAX, font + 1) })} aria-label="글씨 크게">
              <Icon name="plus" size={16} />
            </button>
            <b>{font}px</b>
          </div>
        </section>
        {mode !== 'project' && (
          <section>
            <h4>
              색 기준 <small>막대를 무슨 색으로 칠할지</small>
            </h4>
            <Seg2
              label="색 기준"
              value={p.colorBy}
              onChange={(v) => savePrefs({ colorBy: v })}
              options={[
                ['project', '현장색'],
                ['owner', '담당자색'],
              ]}
            />
          </section>
        )}
        {mode === 'project' && (
          <section>
            <Check on={p.others} onChange={(v) => savePrefs({ others: v })} sub="같은 날 다른 현장 일정을 옅게 같이 보여요. 고칠 수는 없어요.">
              다른 현장 일정 같이 보기
            </Check>
            <Check on={p.mono} onChange={(v) => savePrefs({ mono: v })} sub="공정색 대신 이 현장 색 하나로 칠해요.">
              한 가지 색으로
            </Check>
          </section>
        )}
        {mode !== 'list' && (
          <section>
            <Check on={p.join} onChange={(v) => savePrefs({ join: v })} sub="며칠 이어지는 같은 공정을 막대 하나로 그려요.">
              이어지는 공정 한 줄로
            </Check>
            <div className="row lk-bd-line">
              <span className="grow sm">이어진 막대 글씨</span>
              <Seg2
                label="이어진 막대 글씨"
                value={p.joinText}
                onChange={(v) => savePrefs({ joinText: v })}
                options={[
                  ['center', '가운데'],
                  ['start', '앞쪽'],
                ]}
              />
            </div>
            {mode === 'calendar' && (
              <>
                <Check on={p.align} onChange={(v) => savePrefs({ align: v })} sub="같은 현장은 한 주 안에서 같은 줄에 놓아요.">
                  줄 맞춰 보기
                </Check>
                <Check on={p.showProject} onChange={(v) => savePrefs({ showProject: v })}>
                  현장명 보기
                </Check>
                <Check on={p.showTags} onChange={(v) => savePrefs({ showTags: v })} sub="막대에 협력팀 · 담당 직원을 같이 보여요.">
                  태그 표시
                </Check>
              </>
            )}
          </section>
        )}
        <section>
          <h4>
            주 시작 요일 <small>모든 달력 · 인쇄</small>
          </h4>
          <Seg2
            label="주 시작 요일"
            value={p.weekStart}
            onChange={(v) => savePrefs({ weekStart: v })}
            options={[
              [0, '일요일'],
              [1, '월요일'],
            ]}
          />
        </section>
        <section>
          <div className="row lk-bd-line">
            <span className="grow">
              <b className="sm">달력 색</b>
              <small className="xs mut lk-bd-block">현장 · 공정 · 팀 일정 색은 회사 모두에게 같이 적용돼요.</small>
            </span>
            {can('set.company') ? (
              <button className="btn sm" onClick={onColors}>
                색 설정 열기
              </button>
            ) : (
              <small className="xs mut">바꿀 권한이 없어요</small>
            )}
          </div>
          {onTrades && (
            <div className="row lk-bd-line">
              <span className="grow">
                <b className="sm">공정 목록</b>
                <small className="xs mut lk-bd-block">이름 · 순서 · 알아듣는 낱말을 회사 공통으로 정해요.</small>
              </span>
              <button className="btn sm" onClick={onTrades}>
                공정 관리 열기
              </button>
            </div>
          )}
        </section>
      </div>
    </BoardModal>
  );
}

/* ───────── 색 설정 (회사 공통) ───────── */

export function SwatchPick({ value, onChange, colors, auto, used }: { value: number | null; onChange: (v: number | null) => void; colors: Pick<BoardColors, 'style' | 'text'>; auto?: boolean; used?: Map<number, string> }) {
  return (
    <div className="lk-bd-swatches" role="radiogroup">
      {auto && (
        <button type="button" role="radio" aria-checked={value === null} className={`auto ${value === null ? 'on' : ''}`} onClick={() => onChange(null)}>
          자동
        </button>
      )}
      {PROJECT_COLORS.map((_, i) => (
        <button
          key={i}
          type="button"
          role="radio"
          aria-checked={value === i}
          aria-label={colorName(i)}
          title={used?.get(i) ? `${colorName(i)} — ${used.get(i)} 사용 중` : colorName(i)}
          className={`${value === i ? 'on' : ''} ${used?.has(i) ? 'used' : ''}`}
          style={swStyle(boardSwatch(i, colors))}
          onClick={() => onChange(i)}
        />
      ))}
    </div>
  );
}

export function ColorSettings({ meta, onClose, onTrades }: { meta: BoardMeta; onClose: () => void; onTrades: () => void }) {
  const [c, setC] = useState<BoardColors>(meta.colors);
  const [axis, setAxis] = useState<BoardColorAxis>('project');
  const [data, setData] = useState<BoardOverview | null>(null);
  /** 현장 id → 색 번호 (null 자동). 바꾼 것만 */
  const [pc, setPc] = useState<Record<string, number | null>>({});
  const [openRow, setOpenRow] = useState<string | null>(null);
  const [unused, setUnused] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<BoardOverview>(`board/overview?from=${addDay(meta.today, -200)}&to=${addDay(meta.today, 400)}&states=${Object.keys(PROJECT_STATES).join(',')}`)
      .then(setData)
      .catch((e: Error) => toast(e.message));
  }, [meta.today]);

  const projects = useMemo(() => (data?.projects ?? []).map((p) => (p.id in pc ? { ...p, colorKey: pc[p.id] == null ? null : String(pc[p.id]) } : p)), [data, pc]);
  const active = useMemo(() => projects.filter((p) => p.state === 'IN_PROGRESS' || p.state === 'PLANNED' || p.state === 'QUOTING'), [projects]);
  /** 색이 겹친 진행 현장 */
  const clash = useMemo(() => {
    const seen = new Map<number, BProject>();
    const bad = new Set<string>();
    let pairs = 0;
    for (const p of active) {
      const i = projectColorIdx(p);
      if (seen.has(i)) {
        bad.add(p.id);
        bad.add(seen.get(i)!.id);
        pairs++;
      } else seen.set(i, p);
    }
    return { bad, pairs };
  }, [active]);
  const usedBy = useMemo(() => new Map(active.map((p) => [projectColorIdx(p), p.name])), [active]);
  const autoAssign = () => {
    const taken = new Set<number>();
    const next: Record<string, number | null> = { ...pc };
    // 먼저 시작한 현장이 색을 지키고, 겹친 나중 현장만 빈 색으로 옮긴다 (목록은 착공일 순)
    for (const p of active) {
      let i = projectColorIdx(p);
      if (taken.has(i)) {
        i = PROJECT_COLORS.findIndex((_, k) => !taken.has(k));
        if (i < 0) continue;
        next[p.id] = i;
      }
      taken.add(i);
    }
    setPc(next);
    toast('겹친 현장 색을 나눠 놓았어요. 저장을 눌러야 적용돼요.');
  };
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const t of data?.tasks ?? []) m.set(t.trade, (m.get(t.trade) ?? 0) + 1);
    return m;
  }, [data]);
  const tradeRows = meta.trades.filter((t) => unused || (counts.get(t.name) ?? 0) > 0);
  const never = meta.trades.filter((t) => !(counts.get(t.name) ?? 0)).length;

  /** 지금 고른 축의 스타일 · 글씨색 */
  const tone = axisTone(c, axis);
  const setTone = (v: Partial<typeof tone>) => {
    const next = { ...tone, ...v };
    if (axis === 'project') {
      // 다른 축은 따로 정하지 않았으면 현장 축을 따라오므로, 여기서 바꿔도 그대로 있게 지금 값을 굳힌다
      setC({ ...c, ...next, axes: { trade: axisTone(c, 'trade'), team: axisTone(c, 'team') } });
    } else setC({ ...c, axes: { ...c.axes, [axis]: next } });
  };
  const weak = weakCount(tone);
  const same = (['project', 'trade', 'team'] as const).every((k) => axisTone(c, k).style === tone.style && axisTone(c, k).text === tone.text);

  const save = async () => {
    setBusy(true);
    try {
      const colors = await api<BoardColors>('board/colors', { method: 'PUT', body: { ...c, projects: pc } });
      patchMeta({ colors });
      toast('색 설정을 저장했어요.');
      window.dispatchEvent(new Event('board:reload'));
      onClose();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const preview = useMemo(() => {
    const ws = weekOf(meta.today, meta.prefs.weekStart);
    const we = addDay(ws, 6);
    return (data?.tasks ?? []).filter((t) => t.startDate <= we && t.endDate >= ws).slice(0, 6);
  }, [data, meta.today, meta.prefs.weekStart]);

  const Row = ({ id, idx, name, sub, warn, children }: { id: string; idx: number; name: string; sub: string; warn?: boolean; children: React.ReactNode }) => (
    <div className="lk-bd-crow">
      <button type="button" className="row" onClick={() => setOpenRow(openRow === id ? null : id)} aria-expanded={openRow === id}>
        <i className="lk-bd-dot" style={swStyle(boardSwatch(idx, tone))} />
        <span className="grow">
          <b>{name}</b>
          <small>{sub}</small>
        </span>
        {warn && (
          <span className="tag red">
            <Icon name="alert" size={14} />색 겹침
          </span>
        )}
        <Icon name="chevD" size={16} />
      </button>
      {openRow === id && children}
    </div>
  );

  return (
    <BoardModal
      title="달력 색"
      onClose={onClose}
      width={640}
      foot={
        <>
          <button
            className="btn ghost"
            onClick={() => {
              setC(BOARD_COLORS_DEFAULT);
              setPc(Object.fromEntries((data?.projects ?? []).map((p) => [p.id, null])));
            }}
          >
            처음 상태로
          </button>
          <span className="grow" />
          <button className="btn" onClick={onClose}>
            닫기
          </button>
          <button className="btn acc" disabled={busy} onClick={save}>
            저장
          </button>
        </>
      }
    >
      <p className="sm mut lk-bd-lead">회사 모두의 달력에 같이 적용돼요. 저장을 눌러야 바뀌어요.</p>
      <div className="lk-bd-preview" aria-label="이번 주 미리보기">
        <small className="xs mut">이번 주 일정 미리보기 · 아래를 바꾸면 바로 따라와요</small>
        <div>
          {preview.length === 0 && <span className="xs mut">이번 주에 잡힌 일정이 없어요.</span>}
          {preview.map((t) => {
            const p = projects.find((x) => x.id === t.projectId);
            const sw = boardSwatch(axis === 'trade' ? tradeColorIdx(t.trade, meta.trades, c) : axis === 'team' ? (t.userIds[0] ? userColorIdx(t.userIds[0], c) : c.office) : p ? projectColorIdx(p) : 0, tone);
            const line = axis === 'project' && p && ((p.state === 'QUOTING' && c.quoting === 'LINE') || (p.state === 'PLANNED' && c.planned === 'LINE'));
            return (
              <span key={t.id} className={`lk-cal-bar ${line ? 'line' : ''}`} style={swStyle(sw)}>
                <span className="t">{t.name}</span>
              </span>
            );
          })}
        </div>
      </div>

      <div className="tabs lk-bd-tabs" role="tablist">
        {(
          [
            ['project', '현장'],
            ['trade', '공정'],
            ['team', '팀 일정'],
          ] as const
        ).map(([k, l]) => (
          <button
            key={k}
            role="tab"
            aria-selected={axis === k}
            className={`tab ${axis === k ? 'on' : ''}`}
            onClick={() => {
              setAxis(k);
              setOpenRow(null);
            }}
          >
            {l}
          </button>
        ))}
      </div>

      <div className="lk-bd-set">
        <section>
          <h4>색 스타일</h4>
          <div className="lk-bd-styles" role="radiogroup" aria-label="색 스타일">
            {(Object.entries(BOARD_COLOR_STYLES) as [BoardColorStyle, string][]).map(([k, l]) => (
              <button key={k} type="button" role="radio" aria-checked={tone.style === k} className={tone.style === k ? 'on' : ''} onClick={() => setTone({ style: k })}>
                <span aria-hidden="true">
                  {[0, 2, 5, 7, 9].map((i) => (
                    <i key={i} style={swStyle(boardSwatch(i, { style: k, text: tone.text }))} />
                  ))}
                </span>
                {l}
              </button>
            ))}
          </div>
          <div className="row lk-bd-line">
            <span className="grow sm">
              글씨색
              {weak > 0 && (
                <small className="xs lk-bd-warn lk-bd-block">
                  흐린 색 {weak}/{PROJECT_COLORS.length} · 글씨가 잘 안 보일 수 있어요
                </small>
              )}
            </span>
            <Seg2 label="글씨색" value={tone.text} onChange={(v: BoardTextTone) => setTone({ text: v })} options={Object.entries(BOARD_TEXT_TONES) as [BoardTextTone, string][]} />
          </div>
          <button type="button" className="btn sm lk-bd-same" disabled={same} onClick={() => setC({ ...c, ...tone, axes: {} })}>
            {same && <Icon name="check" size={16} />}
            {same ? '3축이 같은 스타일이에요' : '3축 모두 이 스타일 · 글씨색으로'}
          </button>
        </section>
      </div>

      {axis === 'project' && (
        <div className="lk-bd-set">
          <section>
            <h4>
              막대 모양 <small>진행중은 늘 채움, 완료 · 중단 · 상담중은 회색</small>
            </h4>
            <div className="row lk-bd-line">
              <span className="grow sm">견적중</span>
              <Seg2
                label="견적중 막대"
                value={c.quoting}
                onChange={(v) => setC({ ...c, quoting: v })}
                options={[
                  ['FILL', '채움'],
                  ['LINE', '테두리'],
                ]}
              />
            </div>
            <div className="row lk-bd-line">
              <span className="grow sm">예정</span>
              <Seg2
                label="예정 막대"
                value={c.planned}
                onChange={(v) => setC({ ...c, planned: v })}
                options={[
                  ['FILL', '채움'],
                  ['LINE', '테두리'],
                ]}
              />
            </div>
          </section>
          <section>
            <div className="row lk-bd-line">
              <span className="grow sm">
                겹치는 색 {clash.pairs}쌍 · 활성 현장 {active.length}곳
              </span>
              <button className="btn sm" onClick={autoAssign} disabled={!clash.pairs}>
                자동 배정
              </button>
            </div>
            <div className="lk-bd-rows">
              {!data && <p className="sm mut">불러오는 중…</p>}
              {projects.map((p) => (
                <Row
                  key={p.id}
                  id={p.id}
                  idx={projectColorIdx(p)}
                  name={p.name}
                  sub={`${PROJECT_STATES[p.state].label}${p.colorKey == null ? ' · 자동' : ` · ${colorName(projectColorIdx(p))}`}`}
                  warn={clash.bad.has(p.id)}
                >
                  <SwatchPick value={p.colorKey == null ? null : projectColorIdx(p)} onChange={(v) => setPc({ ...pc, [p.id]: v })} colors={tone} auto used={usedBy} />
                </Row>
              ))}
            </div>
          </section>
        </div>
      )}

      {axis === 'trade' && (
        <div className="lk-bd-set">
          <section>
            <div className="row lk-bd-line">
              <span className="grow sm">현장 일정 달력의 공정색이에요.</span>
              <button className="btn sm" onClick={onTrades}>
                공정 관리
              </button>
            </div>
            <div className="lk-bd-rows">
              {tradeRows.length === 0 && <p className="sm mut">아직 쓰인 공정이 없어요.</p>}
              {tradeRows.map((t) => {
                const i = tradeColorIdx(t.name, meta.trades, c);
                return (
                  <Row key={t.name} id={t.name} idx={i} name={t.name} sub={`${counts.get(t.name) ?? 0}회 · ${t.name in c.trades ? colorName(i) : '자동'}`}>
                    <SwatchPick
                      value={t.name in c.trades ? i : null}
                      auto
                      colors={tone}
                      onChange={(v) => {
                        const trades = { ...c.trades };
                        if (v === null) delete trades[t.name];
                        else trades[t.name] = v;
                        setC({ ...c, trades });
                      }}
                    />
                  </Row>
                );
              })}
            </div>
            {never > 0 && (
              <button className="btn sm ghost" onClick={() => setUnused(!unused)}>
                {unused ? '쓰인 공정만 보기' : `한 번도 안 쓴 공정 ${never}개 보기`}
              </button>
            )}
          </section>
        </div>
      )}

      {axis === 'team' && (
        <div className="lk-bd-set">
          <section>
            <div className="lk-bd-rows">
              {(
                [
                  ['office', '팀 일정', '통합 탭에 같이 그려지는 사무실 일정'],
                  ['pay', '수금 일정', '통합 탭 · 목록의 수금 칩'],
                  ['as', 'A/S 방문 일정', 'A/S 방문으로 잡힌 팀 일정'],
                ] as const
              ).map(([k, l, s]) => (
                <Row key={k} id={k} idx={c[k]} name={l} sub={`${s} · ${colorName(c[k])}`}>
                  <SwatchPick value={c[k]} colors={tone} onChange={(v) => v !== null && setC({ ...c, [k]: v })} />
                </Row>
              ))}
            </div>
          </section>
          <section>
            <h4>
              담당자 색 <small>보기 설정에서 담당자색을 고르면 이 색으로 칠해요</small>
            </h4>
            <div className="lk-bd-rows">
              {meta.users.map((u) => {
                const i = userColorIdx(u.id, c);
                return (
                  <Row key={u.id} id={u.id} idx={i} name={u.name} sub={u.id in c.users ? colorName(i) : '자동'}>
                    <SwatchPick
                      value={u.id in c.users ? i : null}
                      auto
                      colors={tone}
                      onChange={(v) => {
                        const users = { ...c.users };
                        if (v === null) delete users[u.id];
                        else users[u.id] = v;
                        setC({ ...c, users });
                      }}
                    />
                  </Row>
                );
              })}
            </div>
          </section>
        </div>
      )}
    </BoardModal>
  );
}

/* ───────── 일정 복사 (협력업체 카톡용 글) ───────── */

function CopyConfig({ meta, onClose }: { meta: BoardMeta; onClose: () => void }) {
  const [c, setC] = useState<BoardCopy>(meta.copy);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      const copy = await api<BoardCopy>('board/copy', { method: 'PUT', body: c });
      patchMeta({ copy });
      toast('복사 문구를 저장했어요.');
      onClose();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const toggle = (k: BoardCopyItem) => setC({ ...c, items: c.items.includes(k) ? c.items.filter((x) => x !== k) : [...c.items, k] });
  return (
    <BoardModal
      title="일정 복사 문구 설정"
      onClose={onClose}
      width={480}
      foot={
        <>
          <button className="btn ghost" onClick={() => setC(BOARD_COPY_DEFAULT)}>
            기본값으로
          </button>
          <span className="grow" />
          <button className="btn acc" disabled={busy} onClick={save}>
            저장
          </button>
        </>
      }
    >
      <p className="sm mut lk-bd-lead">회사 모두가 같이 쓰는 문구예요.</p>
      <div className="fg">
        <div>
          <label htmlFor="bd-greet">인사말 (맨 앞)</label>
          <textarea id="bd-greet" value={c.greeting} onChange={(e) => setC({ ...c, greeting: e.target.value })} maxLength={400} />
        </div>
        <div>
          <label htmlFor="bd-close">맺음말 (마지막 줄)</label>
          <textarea id="bd-close" value={c.closing} onChange={(e) => setC({ ...c, closing: e.target.value })} maxLength={400} />
        </div>
        <div>
          <label>표시 항목</label>
          <div className="lk-bd-checks">
            {(Object.entries(BOARD_COPY_ITEMS) as [BoardCopyItem, string][]).map(([k, l]) => (
              <Check key={k} on={c.items.includes(k)} onChange={() => toggle(k)} sub={k === 'honor' ? '협력팀 하나만 골라 복사할 때' : k === 'link' ? '전부 한 협력팀 일정일 때만 붙어요' : undefined}>
                {l}
              </Check>
            ))}
          </div>
        </div>
      </div>
    </BoardModal>
  );
}

interface CopyInfo {
  id: string;
  door: string | null;
  managers: string[];
}

/** 복사 글 만들기 */
export function buildCopyText(tasks: BTask[], projects: BProject[], meta: BoardMeta, info: CopyInfo[], vendor: BVendor | null, link?: string | null) {
  const c = meta.copy;
  const has = (k: BoardCopyItem) => c.items.includes(k);
  const vname = (id: string) => meta.vendors.find((v) => v.id === id)?.name;
  const lines: string[] = [];
  if (vendor && has('honor')) lines.push(`${vendor.contactName || vendor.name}님,`);
  if (c.greeting) lines.push(c.greeting);
  const byProject = new Map<string, BTask[]>();
  for (const t of [...tasks].sort((a, b) => a.startDate.localeCompare(b.startDate))) byProject.set(t.projectId, [...(byProject.get(t.projectId) ?? []), t]);
  for (const [pid, ts] of byProject) {
    const p = projects.find((x) => x.id === pid);
    const i = info.find((x) => x.id === pid);
    const total = ts.reduce((a, t) => a + dayDiff(t.startDate, t.endDate) + 1, 0);
    lines.push('');
    lines.push(`■ ${p?.name ?? '현장'}${has('total') ? ` (총 ${total}일)` : ''}`);
    if (has('address') && p?.address) lines.push(`주소: ${p.address}`);
    if (has('area') && p?.areaPyeong) lines.push(`평수: ${p.areaPyeong}평`);
    if (has('door') && i?.door) lines.push(`출입번호: ${i.door}`);
    if (has('manager') && i?.managers.length) lines.push(`현장 담당: ${i.managers.join(', ')}`);
    if (has('siteInfo') && p?.siteInfo) lines.push(`특이사항: ${p.siteInfo}`);
    for (const t of ts) {
      const when = t.startDate === t.endDate ? `${md(t.startDate)}(${WD[dow(t.startDate)]})` : `${md(t.startDate)}(${WD[dow(t.startDate)]}) ~ ${md(t.endDate)}(${WD[dow(t.endDate)]})`;
      const who = t.vendorIds.map(vname).filter(Boolean).join(', ') || t.vendor || '';
      lines.push(`- ${when} ${t.startTime ? `${t.startTime} ` : ''}${t.name}${who && !vendor ? ` · ${who}` : ''}${t.tentative ? ' (미정)' : ''}`);
    }
  }
  if (c.closing) {
    lines.push('');
    lines.push(c.closing);
  }
  if (link && vendor && has('link')) {
    lines.push('');
    lines.push(`일정 모아보기: ${link}`);
  }
  return lines.join('\n').trim();
}

/**
 * 일정 복사: 오늘 이후 일정을 작은 달력에서 골라 현장 정보와 함께 글로 복사한다.
 * projectId 를 주면 그 현장 것만, 없으면 지금 보는 상태의 모든 현장.
 */
export function CopyDialog({ meta, onClose, projectId, states }: { meta: BoardMeta; onClose: () => void; projectId?: string; states?: string[] }) {
  const [data, setData] = useState<{ projects: BProject[]; tasks: BTask[] } | null>(null);
  const [q, setQ] = useState('');
  const [vendorId, setVendorId] = useState<string | null>(null);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [conf, setConf] = useState(false);
  const today = meta.today;
  const stateKey = (states ?? meta.prefs.states).join(',');

  useEffect(() => {
    const load = projectId
      ? api<{ project: BProject; tasks: BTask[] }>(`board/projects/${projectId}`).then((r) => ({ projects: [r.project], tasks: r.tasks.filter((t) => t.endDate >= today) }))
      : api<BoardOverview>(`board/overview?from=${today}&to=${addDay(today, 180)}&states=${stateKey}`).then((r) => ({ projects: r.projects, tasks: r.tasks }));
    load.then(setData).catch((e: Error) => toast(e.message));
  }, [projectId, today, stateKey]);

  const tasks = useMemo(() => data?.tasks ?? [], [data]);
  const vendors = useMemo(() => meta.vendors.filter((v) => tasks.some((t) => t.vendorIds.includes(v.id))), [meta.vendors, tasks]);
  const shown = useMemo(() => tasks.filter((t) => (!vendorId || t.vendorIds.includes(vendorId)) && (hit(q, t.name) || hit(q, t.trade))), [tasks, vendorId, q]);
  const picked = shown.filter((t) => sel.has(t.id));
  const target = picked.length ? picked : shown;
  const teams = new Set(target.flatMap((t) => t.vendorIds));
  const oneVendor = teams.size === 1 && target.every((t) => t.vendorIds.length === 1) ? (meta.vendors.find((v) => v.id === [...teams][0]) ?? null) : null;

  const weeks = useMemo(() => {
    const ws = weekOf(today, meta.prefs.weekStart);
    const last = shown.reduce((a, t) => (t.endDate > a ? t.endDate : a), addDay(today, 20));
    const n = Math.min(12, Math.max(3, Math.ceil((dayDiff(ws, last) + 1) / 7)));
    return Array.from({ length: n }, (_, i) => addDay(ws, i * 7));
  }, [today, shown, meta.prefs.weekStart]);

  const toggle = (ids: string[]) =>
    setSel((s) => {
      const n = new Set(s);
      const all = ids.every((id) => n.has(id));
      for (const id of ids) {
        if (all) n.delete(id);
        else n.add(id);
      }
      return n;
    });
  const doCopy = async () => {
    if (!target.length) return toast('복사할 일정이 없어요.');
    const wantLink = !!oneVendor && meta.copy.items.includes('link');
    const [info, link] = await Promise.all([
      api<CopyInfo[]>(`board/copy-info?ids=${[...new Set(target.map((t) => t.projectId))].join(',')}`).catch(() => [] as CopyInfo[]),
      // 협력팀 메뉴를 못 보는 직원이거나 링크를 꺼 두었으면 링크 없이 복사한다
      wantLink ? api<{ on: boolean; url: string | null }>(`team/vendors/${oneVendor.id}/link`).then((r) => (r.on ? r.url : null), () => null) : null,
    ]);
    await copyText(
      buildCopyText(target, data?.projects ?? [], meta, info, oneVendor, link),
      wantLink && !link ? `일정 ${target.length}건을 복사했어요. ${oneVendor.name}의 모아보기 링크는 꺼져 있거나 볼 권한이 없어 빠졌어요.` : `일정 ${target.length}건을 복사했어요. 카톡에 붙여 넣어 주세요.`,
    );
  };
  const pname = (id: string) => data?.projects.find((p) => p.id === id)?.alias ?? '';

  return (
    <BoardModal
      title="일정 복사"
      onClose={onClose}
      wide
      head={
        <button className="btn sm ghost" onClick={() => setConf(true)}>
          <Icon name="settings" size={16} />
          문구 설정
        </button>
      }
      foot={
        <>
          <span className="grow sm mut">{picked.length ? `${picked.length}건 골랐어요` : `골라 둔 게 없으면 오늘 이후 ${shown.length}건이 모두 복사돼요`}</span>
          <button className="btn" onClick={onClose}>
            닫기
          </button>
          <button className="btn acc" onClick={doCopy}>
            <Icon name="copy" size={18} />
            {picked.length ? '고른 일정 복사' : '전체 복사'}
          </button>
        </>
      }
    >
      <p className="sm mut lk-bd-lead">오늘 이후 일정을 달력에서 보고, 보낼 일정을 골라 현장 정보와 함께 복사해요. 일정을 누르면 고르고, 날짜를 누르면 그날 일정을 모두 골라요.</p>
      <input data-guard-skip value={q} onChange={(e) => setQ(e.target.value)} placeholder="일정 글자로 찾기 · 예: 목공, 도배 (비우면 오늘 이후 전체)" />
      {vendors.length > 0 && (
        <div className="lk-bd-chips" role="group" aria-label="협력팀" data-guard-skip>
          <span className="xs mut">협력팀</span>
          {vendors.map((v) => (
            <button key={v.id} className={`chip ${vendorId === v.id ? 'on' : ''}`} aria-pressed={vendorId === v.id} onClick={() => setVendorId(vendorId === v.id ? null : v.id)}>
              {v.name}
            </button>
          ))}
        </div>
      )}
      {!data ? (
        <p className="sm mut">불러오는 중…</p>
      ) : (
        <div className="lk-bd-mini" data-guard-skip>
          <div className="hd">
            {Array.from({ length: 7 }, (_, i) => (meta.prefs.weekStart + i) % 7).map((d) => (
              <span key={d} className={d === 0 ? 'sun' : d === 6 ? 'sat' : ''}>
                {WD[d]}
              </span>
            ))}
          </div>
          {weeks.map((ws) => (
            <div key={ws} className="wk">
              {Array.from({ length: 7 }, (_, i) => addDay(ws, i)).map((d) => {
                const day = shown.filter((t) => t.startDate <= d && t.endDate >= d && d >= today);
                const hol = holidayName(d);
                return (
                  <div key={d} className={`${d < today ? 'past' : ''} ${d === today ? 'today' : ''}`}>
                    <button type="button" className={`d ${dow(d) === 0 || hol ? 'sun' : dow(d) === 6 ? 'sat' : ''}`} disabled={!day.length} onClick={() => toggle(day.map((t) => t.id))} title={hol ?? undefined}>
                      {md(d)}
                    </button>
                    {day.map((t) => (
                      <button key={t.id} type="button" className={`it ${sel.has(t.id) ? 'on' : ''}`} aria-pressed={sel.has(t.id)} onClick={() => toggle([t.id])}>
                        {sel.has(t.id) && <Icon name="check" size={12} />}
                        <span>
                          {!projectId && <b>{pname(t.projectId)} </b>}
                          {t.name}
                          {t.vendorIds[0] && <em> · {meta.vendors.find((v) => v.id === t.vendorIds[0])?.name}</em>}
                        </span>
                      </button>
                    ))}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      )}
      {!oneVendor && teams.size > 0 && (meta.copy.items.includes('honor') || meta.copy.items.includes('link')) && (
        <p className="xs mut">
          한 협력팀 일정만 있는 게 아니라서{' '}
          {!meta.copy.items.includes('link') ? '받는 분 호칭은' : meta.copy.items.includes('honor') ? '받는 분 호칭과 모아보기 링크는' : '모아보기 링크는'} 붙지 않아요. 협력팀 칩으로 한 팀만 고르면 붙어요.
        </p>
      )}
      {conf && <CopyConfig meta={meta} onClose={() => setConf(false)} />}
    </BoardModal>
  );
}

/* ───────── 협력업체 · 직원 태그 ───────── */

export function TagDialog({ meta, task, onClose, onSave }: { meta: BoardMeta; task: BTask; onClose: () => void; onSave: (vendorIds: string[], userIds: string[]) => void }) {
  const [q, setQ] = useState('');
  const [vs, setVs] = useState<string[]>(task.vendorIds);
  const [us, setUs] = useState<string[]>(task.userIds);
  const flip = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const match = (v: BVendor) => hit(q, v.name) || hit(q, v.trade) || hit(q, v.contactName ?? '');
  const partners = meta.vendors.filter((v) => v.kind !== 'SUPPLIER' && match(v));
  const fits = (v: BVendor) => v.trade === task.trade || v.trades.includes(task.trade);
  const groups: [string, BVendor[]][] = [
    [`${task.trade} 협력팀`, partners.filter(fits)],
    ['다른 공정', partners.filter((v) => !fits(v))],
    ['거래처', meta.vendors.filter((v) => v.kind === 'SUPPLIER' && match(v))],
  ];
  const staff = meta.users.filter((u) => hit(q, u.name));
  const cur = vs.length + us.length;
  return (
    <BoardModal
      title="협력업체 · 직원 태그"
      onClose={onClose}
      width={460}
      foot={
        <>
          <button
            className="btn ghost"
            disabled={!cur}
            onClick={() => {
              setVs([]);
              setUs([]);
            }}
          >
            태그 모두 빼기
          </button>
          <span className="grow xs mut">{cur}곳 골랐어요</span>
          <button className="btn acc" onClick={() => onSave(vs, us)}>
            완료
          </button>
        </>
      }
    >
      <p className="sm mut lk-bd-lead">
        <b>{task.name}</b> 일정에 붙일 협력업체와 직원을 골라요.
      </p>
      <input data-guard-skip value={q} onChange={(e) => setQ(e.target.value)} placeholder={`‘${task.trade}’ 협력업체 · 직원 찾기`} autoFocus />
      <div className="lk-bd-picks" data-guard-skip>
        {groups.map(
          ([title, list]) =>
            list.length > 0 && (
              <div key={title} className="lk-bd-group">
                <h4>{title}</h4>
                {list.map((v) => (
                  <div key={v.id} className={`lk-bd-vrow ${vs.includes(v.id) ? 'on' : ''}`}>
                    <button type="button" aria-pressed={vs.includes(v.id)} onClick={() => setVs(flip(vs, v.id))}>
                      <span className="grow">
                        <b>{v.name}</b>
                        <small>{[v.trade, v.contactName].filter(Boolean).join(' · ')}</small>
                      </span>
                      {vs.includes(v.id) && <Icon name="check" size={18} />}
                    </button>
                    <Link href={`/sched?tab=list&vendor=${v.id}`} className="btn xs" target="_blank" title={`${v.name} 일정 모아 보기`}>
                      일정
                    </Link>
                  </div>
                ))}
              </div>
            ),
        )}
        {staff.length > 0 && (
          <div className="lk-bd-group">
            <h4>직원</h4>
            {staff.map((u) => (
              <div key={u.id} className={`lk-bd-vrow ${us.includes(u.id) ? 'on' : ''}`}>
                <button type="button" aria-pressed={us.includes(u.id)} onClick={() => setUs(flip(us, u.id))}>
                  <i className="lk-bd-face">{u.name.slice(0, 1)}</i>
                  <span className="grow">
                    <b>{u.name}</b>
                    {u.jobRole && <small>{u.jobRole}</small>}
                  </span>
                  {us.includes(u.id) && <Icon name="check" size={18} />}
                </button>
              </div>
            ))}
          </div>
        )}
        {groups.every(([, l]) => !l.length) && !staff.length && <p className="sm mut">찾는 곳이 없어요.</p>}
      </div>
    </BoardModal>
  );
}

/* ───────── 단축키 ───────── */

const KEYS: [string, string][] = [
  ['칸 누르기', '그 칸에 바로 적고 Enter 로 저장 (Esc 로 그만두기)'],
  ['일정 누르기', '고르기 · 두 번 누르면 글 고치기'],
  ['Ctrl 또는 Shift + 누르기', '일정 여러 개 잡기'],
  ['Shift + ← →', '여러 칸 잡기 (적으면 그 기간 일정이 돼요)'],
  ['Tab · ← → ↑ ↓', '칸 사이 옮겨 가기'],
  ['Ctrl + C', '고른 일정 복사 (칸을 잡고 있으면 그 칸의 일정)'],
  ['Ctrl + V', '잡은 칸에 붙여 넣기'],
  ['Delete', '고른 일정 지우기 (칸을 잡고 있으면 칸 비우기)'],
  ['Ctrl + Z', '되돌리기'],
  ['일정 끌기', '다른 날로 옮기기'],
  ['Ctrl + 끌기', '끌어서 복사'],
  ['오른쪽 모서리 끌기', '기간 늘리기 · 줄이기'],
  ['마우스 오른쪽', '확정 · 세모 · 고객에게 숨기기 · 태그 · 복사 · 지우기'],
];
export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  return (
    <BoardModal title="일정 달력 다루는 법" onClose={onClose} width={480}>
      <dl className="lk-bd-keys">
        {KEYS.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      <p className="xs mut">맥에서는 Ctrl 대신 ⌘ 를 써요.</p>
    </BoardModal>
  );
}
