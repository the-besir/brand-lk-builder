'use client';

import { useCallback, useEffect, useState } from 'react';
import { HOLIDAYS, PROJECT_COLORS, projectColor, type MilestoneStateKey, type ProjectStateKey } from '@the-besir/shared';
import { api } from '@the-besir/web/client';

/** 사무실 화면 공용 타입과 도우미. 서버 응답(server/src/work/office.service.ts) 모양과 같다 */

export interface OfMember {
  id: string;
  name: string;
  jobRole: string | null;
  orgRole: string;
  joinedOn: string | null;
}
export interface OfProject {
  id: string;
  name: string;
  alias: string | null;
  colorKey: string | null;
  state: ProjectStateKey;
  address: string;
  customerName: string | null;
  customerPhone: string | null;
}
export interface OfBase {
  me: { id: string; name: string; exec: boolean };
  members: OfMember[];
  projects: OfProject[];
  tags: string[];
  todoOpen: number;
}
export interface OfEvent {
  id: string;
  /** 반복 일정은 날마다 다른 key (id@날짜) */
  key: string;
  title: string;
  date: string;
  endDate: string | null;
  /** 반복 일정의 첫 날 */
  baseDate: string;
  time: string | null;
  alarm: string | null;
  assigneeIds: string[];
  allStaff: boolean;
  tag: string | null;
  leaveDays: number | null;
  memo: string | null;
  projectId: string | null;
  place: string | null;
  repeat: string | null;
  repeatUntil: string | null;
  isPrivate: boolean;
  by: string | null;
}
export interface OfPay {
  id: string;
  projectId: string;
  label: string;
  amount: number;
  paid: number;
  dueDate: string;
  state: MilestoneStateKey;
  method: string | null;
  payments: { id: string; amount: number; paidAt: string }[];
}
export interface OfTodo {
  id: string;
  title: string;
  detail: string | null;
  startDate: string | null;
  dueDate: string | null;
  dueTime: string | null;
  assigneeIds: string[];
  tag: string | null;
  visibility: string;
  important: boolean;
  doneAt: string | null;
  by: string | null;
  createdAt: string;
}
/** 현장 체크리스트 항목. 할 일과 같은 모양에 현장 · 공정이 붙는다 */
export interface OfCheck extends OfTodo {
  projectId: string;
  /** 현장 이름 */
  project?: string;
  trade: string | null;
  /** 마감이 따라가는 공정 이름 */
  dueTask: string | null;
}
/** 다른 메뉴에서 잡은 약속 (읽기 전용): 문의 상담 약속 · A/S 방문 */
export interface OfVisit {
  kind: 'lead' | 'as';
  id: string;
  title: string;
  date: string;
  time: string | null;
  done: boolean;
  /** 고치러 가는 곳 */
  href: string;
}
export interface OfCalendar {
  events: OfEvent[];
  pays: OfPay[];
  /** 서버가 예전 버전이면 없을 수 있다 */
  visits?: OfVisit[];
  /** 중요 표시한 할 일. 현장 체크리스트 항목은 projectId 가 있다 */
  todos: (OfTodo & Partial<Pick<OfCheck, 'projectId' | 'trade' | 'dueTask'>>)[];
}

export const WD = ['일', '월', '화', '수', '목', '금', '토'];
const z = (n: number) => String(n).padStart(2, '0');
export const isoOf = (d: Date) => `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
export const dateOf = (s: string) => {
  const [y, m, d] = s.slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d);
};
export const todayIso = () => isoOf(new Date());
export const addDays = (s: string, n: number) => {
  const d = dateOf(s);
  d.setDate(d.getDate() + n);
  return isoOf(d);
};
export const addMonths = (s: string, n: number) => {
  const d = dateOf(s);
  const t = new Date(d.getFullYear(), d.getMonth() + n, 1);
  const last = new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate();
  t.setDate(Math.min(d.getDate(), last));
  return isoOf(t);
};
/** 그 주의 첫 날 (weekStart: 0 일요일 · 1 월요일) */
export const weekStartOf = (s: string, weekStart: number) => addDays(s, -((dateOf(s).getDay() - weekStart + 7) % 7));
/** 12/23 */
export const mdShort = (s: string) => `${Number(s.slice(5, 7))}/${Number(s.slice(8, 10))}`;
/** 12월 22일 (화) */
export const mdLong = (s: string) => `${Number(s.slice(5, 7))}월 ${Number(s.slice(8, 10))}일 (${WD[dateOf(s).getDay()]})`;
export const holidayOf = (s: string): string | undefined => HOLIDAYS[s];
export const won = (n: number) => `${n.toLocaleString('ko-KR')}원`;
/** 14:00 → 오후 2시, 14:30 → 오후 2:30 */
export const timeLabel = (t: string | null | undefined) => {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  const hh = h % 12 === 0 ? 12 : h % 12;
  return `${h < 12 ? '오전' : '오후'} ${hh}${m ? `:${z(m)}` : '시'}`;
};

/** 한글 초성 (이름 · 초성 찾기) */
const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
export const chosung = (s: string) =>
  [...s].map((c) => {
    const n = c.charCodeAt(0) - 0xac00;
    return n >= 0 && n <= 11171 ? CHO[Math.floor(n / 588)] : c;
  }).join('');
export const nameMatch = (name: string, q: string) => {
  const w = q.trim().toLowerCase();
  return !w || name.toLowerCase().includes(w) || chosung(name).includes(w);
};

/** 현장 색 (바탕 · 글자). 현장이 없으면 undefined */
export const projectTone = (p: OfProject | undefined) => (p ? projectColor(p) : undefined);
/** 사람마다 다른 색 (담당자 색 기준). 팀원 순서로 현장 색 24가지에서 고른다 */
export const memberTone = (members: OfMember[], id: string | undefined) => {
  const i = members.findIndex((m) => m.id === id);
  if (i < 0) return undefined;
  const c = PROJECT_COLORS[(i * 5 + 4) % PROJECT_COLORS.length]!;
  return { bg: c[0], fg: c[1] };
};
export const projectLabel = (p: OfProject | undefined) => (p ? p.alias || p.name : '');

/** 사무실 공통 정보 (나 · 팀원 · 현장 · 태그) */
export function useOfficeBase() {
  const [base, setBase] = useState<OfBase | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(() => {
    api<OfBase>('office/base')
      .then((b) => {
        setBase(b);
        setError(null);
      })
      .catch((e: Error) => setError(e.message));
  }, []);
  useEffect(reload, [reload]);
  return { base, error, reload };
}

/** 브라우저에 남기는 보기 설정 */
export function useStored<T>(key: string, initial: T) {
  const [v, setV] = useState<T>(initial);
  useEffect(() => {
    try {
      const s = window.localStorage.getItem(key);
      if (s != null) setV(JSON.parse(s) as T);
    } catch {}
  }, [key]);
  const set = useCallback(
    (n: T) => {
      setV(n);
      try {
        window.localStorage.setItem(key, JSON.stringify(n));
      } catch {}
    },
    [key],
  );
  return [v, set] as const;
}

/** 좁은 화면(휴대폰)인지 */
export function usePhone() {
  const [p, setP] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 860px)');
    const f = () => setP(mq.matches);
    f();
    mq.addEventListener('change', f);
    return () => mq.removeEventListener('change', f);
  }, []);
  return p;
}

/** 길찾기 주소. 지도 앱은 처음 누를 때 고른다 */
export const MAP_APPS = { kakao: '카카오맵', naver: '네이버 지도' } as const;
export type MapApp = keyof typeof MAP_APPS;
export const mapUrl = (app: MapApp, place: string) =>
  app === 'naver' ? `https://map.naver.com/p/search/${encodeURIComponent(place)}` : `https://map.kakao.com/link/search/${encodeURIComponent(place)}`;
