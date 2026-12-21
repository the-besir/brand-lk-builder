'use client';

import { useEffect, useState } from 'react';
import type {
  DueRuleKey,
  EstimateStatusKey,
  EstimateTotals,
  LeadLogKindKey,
  LeadStatusKey,
  MilestoneStateKey,
  ProjectStatusKey,
} from '@the-besir/shared';
import { api } from '@the-besir/web/client';

/** 문의 · 현장 화면 공용 타입과 표시 함수. 서버 응답(server/src/interior) 모양과 같다 */

export interface Ref {
  id: string;
  name: string;
}

export interface Lead {
  id: string;
  name: string;
  phone: string | null;
  address: string;
  siteName: string | null;
  areaPyeong: number | null;
  budget: number | null;
  source: string;
  status: LeadStatusKey;
  receivedAt: string;
  appointmentAt: string | null;
  managerId: string | null;
  manager: Ref | null;
  memo: string | null;
  preferredStyle: string | null;
  desiredTiming: string | null;
  projects: { id: string; name: string; status: ProjectStatusKey }[];
  createdAt: string;
}

export interface LeadLog {
  id: string;
  kind: LeadLogKindKey;
  content: string;
  scheduledAt: string | null;
  done: boolean;
  by: string | null;
  byName: string | null;
  createdAt: string;
}

export interface LeadEvent {
  id: string;
  kind: string;
  from: string | null;
  to: string | null;
  byName: string | null;
  at: string;
}

export interface LeadDetail extends Lead {
  logs: LeadLog[];
  events: LeadEvent[];
}

export interface Project {
  id: string;
  leadId: string | null;
  name: string;
  address: string;
  areaPyeong: number | null;
  contractAmount: number;
  contractDate: string | null;
  startDate: string | null;
  endDate: string | null;
  status: ProjectStatusKey;
  managerId: string | null;
  manager: Ref | null;
  memo: string | null;
  lead: { id: string; name: string; source: string; phone: string | null } | null;
  estimate: { id: string; no: string; version: number } | null;
  /** 입금 합계 (VAT 포함) */
  paid: number;
  createdAt: string;
}

export interface Milestone {
  id: string;
  sort: number;
  label: string;
  ratio: number | null;
  amount: number;
  dueDate: string | null;
  dueRule: DueRuleKey | null;
  memo: string | null;
  paid: number;
  state: MilestoneStateKey;
}

export interface PaymentRow {
  id: string;
  milestoneId: string | null;
  amount: number;
  paidAt: string;
  method: string;
  memo: string | null;
  byName: string | null;
}

export interface Billing {
  projectId: string;
  contractAmount: number;
  milestones: Milestone[];
  payments: PaymentRow[];
  totals: { contract: number; scheduled: number; paid: number; outstanding: number; overdue: number; gap: number };
}

export const MILESTONE_TONE: Record<MilestoneStateKey, string> = {
  PAID: 'grn',
  PARTIAL: 'yel',
  OVERDUE: 'red',
  DUE: '',
};

/** 견적 목록 줄 (줄 없이 합계만) */
export interface EstimateSummary {
  id: string;
  no: string;
  leadId: string;
  version: number;
  title: string;
  date: string;
  discountPct: number;
  status: EstimateStatusKey;
  memo: string | null;
  itemCount: number;
  totals: EstimateTotals;
  lead: { id: string; name: string; siteName: string | null; address: string };
  updatedAt: string;
}

export interface EstimateItem {
  id?: string;
  space: string;
  trade: string;
  name: string;
  spec: string | null;
  unit: string;
  qty: number;
  price: number;
  /** 원가 열람 권한이 없으면 서버가 빼고 준다 */
  cost?: number;
}

export interface Estimate extends Omit<EstimateSummary, 'itemCount' | 'lead'> {
  lead: { id: string; name: string; siteName: string | null; address: string; areaPyeong: number | null };
  items: EstimateItem[];
  projects: Ref[];
  byName: string | null;
}

export const ESTIMATE_TONE: Record<EstimateStatusKey, string> = {
  DRAFT: '',
  SENT: 'blu',
  CONTRACTED: 'grn',
};

/** 12,345,000 (원 단위 그대로) */
export const full = (n: number | null | undefined) => (n == null ? '' : n.toLocaleString('ko-KR'));

/** 2026-12-21 → 12.21 (올해가 아니면 26.12.21) */
export function md(iso: string | null | undefined) {
  if (!iso) return '';
  const d = new Date(iso);
  const s = `${d.getMonth() + 1}.${d.getDate()}`;
  return d.getFullYear() === new Date().getFullYear() ? s : `${String(d.getFullYear()).slice(2)}.${s}`;
}

/** 날짜+시각: 12.21 (일) 14:00 */
export function mdt(iso: string | null | undefined) {
  if (!iso) return '';
  const d = new Date(iso);
  const w = '일월화수목금토'[d.getDay()];
  const hm = d.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false });
  return `${md(iso)} (${w}) ${hm}`;
}

/** input[type=date] 값 */
export const dateInput = (iso: string | null | undefined) => (iso ? iso.slice(0, 10) : '');

/** input[type=datetime-local] 값 (브라우저 시간대) */
export function dateTimeInput(iso: string | null | undefined) {
  if (!iso) return '';
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

export const today = () => dateInput(new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString());

/** 1,234만 원 · 1.2억 */
export function won(n: number | null | undefined) {
  if (n == null) return '';
  if (n >= 100_000_000) return `${(n / 100_000_000).toFixed(n % 100_000_000 === 0 ? 0 : 2).replace(/\.?0+$/, '')}억`;
  if (n >= 10_000) return `${Math.round(n / 10_000).toLocaleString()}만`;
  return `${n.toLocaleString()}원`;
}

/** "1,234" 같은 입력 → 숫자 (비면 null) */
export function num(v: string): number | null {
  const d = v.replace(/[^\d]/g, '');
  return d ? Number(d) : null;
}

/** 담당자 고르기용 계정 목록 (한 번만 부른다) */
let managersCache: Promise<Ref[]> | null = null;
export function useManagers() {
  const [list, setList] = useState<Ref[]>([]);
  useEffect(() => {
    managersCache ??= api<Ref[]>('leads/managers').catch(() => {
      managersCache = null;
      return [];
    });
    managersCache.then(setList);
  }, []);
  return list;
}

export const PROJECT_TONE: Record<ProjectStatusKey, string> = {
  CONTRACTED: 'blu',
  STARTED: 'yel',
  IN_PROGRESS: 'yel',
  COMPLETED: 'grn',
  AFTER_SERVICE: '',
};

/** 공기 경과율(%) — 공정표가 붙기 전까지 착공 ~ 준공 예정일 기준 */
export function elapsed(p: Pick<Project, 'startDate' | 'endDate' | 'status'>) {
  if (p.status === 'COMPLETED' || p.status === 'AFTER_SERVICE') return 100;
  if (!p.startDate || !p.endDate) return null;
  const s = +new Date(p.startDate);
  const e = +new Date(p.endDate);
  if (e <= s) return null;
  return Math.max(0, Math.min(100, Math.round(((Date.now() - s) / (e - s)) * 100)));
}


/** 01012345678 → 010-1234-5678 */
export function tel(p: string | null | undefined) {
  if (!p) return '';
  const d = p.replace(/\D/g, '');
  if (d.length === 11) return `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}`;
  if (d.length === 10) return d.startsWith('02') ? `${d.slice(0, 2)}-${d.slice(2, 6)}-${d.slice(6)}` : `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`;
  return p;
}
