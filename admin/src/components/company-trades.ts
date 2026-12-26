'use client';

import { createElement, useEffect, useMemo, useReducer } from 'react';
import { BOARD_COLORS_DEFAULT, BOARD_TRADES, TRADES, type BoardColors, type BoardTrade } from '@the-besir/shared';
import { api } from '@the-besir/web/client';
import { tradeSwatch } from './board-lib';

/**
 * 회사 공통 공정 목록. 일정 · 견적 · 마감재 · 발주 · 지출 · 상담이 모두 이 목록 하나를 읽는다.
 * 이름 · 순서 · 숨김은 '공정 관리' 창에서 바꾼다.
 */
interface Company {
  all: BoardTrade[];
  colors: BoardColors;
}
let cache: Company | null = null;
let pending = false;
const subs = new Set<() => void>();

export function refreshCompanyTrades() {
  pending = true;
  api<Company>('deal/trades')
    .then((r) => {
      cache = { all: r.all, colors: { ...BOARD_COLORS_DEFAULT, ...r.colors } };
      subs.forEach((f) => f());
    })
    .catch(() => undefined)
    .finally(() => {
      pending = false;
    });
}
export function useCompany() {
  const [, force] = useReducer((x: number) => x + 1, 0);
  useEffect(() => {
    subs.add(force);
    if (!cache && !pending) refreshCompanyTrades();
    return () => {
      subs.delete(force);
    };
  }, []);
  return cache ?? { all: BOARD_TRADES, colors: BOARD_COLORS_DEFAULT };
}
/** 고르는 목록에 보일 공정 이름 (숨긴 것은 빼고, 시공 순). keep 은 이미 고른 값이라 꼭 보여야 하는 것 */
export function useCompanyTrades(keep?: string | null): string[] {
  const { all } = useCompany();
  return useMemo(() => {
    const on = all.filter((t) => !t.off).map((t) => t.name);
    const list = on.length ? on : [...TRADES];
    return keep && !list.includes(keep) ? [keep, ...list] : list;
  }, [all, keep]);
}
/** 공정 색점 */
export function useTradeColor() {
  const c = useCompany();
  return (trade: string) => tradeSwatch(trade, { trades: c.all, colors: c.colors }).line;
}

/** 고르는 상자(select · datalist)에 넣는 공정 목록 */
export function TradeOptions({ keep }: { keep?: string | null }) {
  return useCompanyTrades(keep).map((t) => createElement('option', { key: t, value: t }, t));
}
