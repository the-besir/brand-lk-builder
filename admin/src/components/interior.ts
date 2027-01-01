'use client';

import { useEffect, useState } from 'react';
import type {
  AsStatusKey,
  DueRuleKey,
  EstimateStatusKey,
  EstimateTotals,
  ExpenseStatusKey,
  FinishStatusKey,
  LeadLogKindKey,
  LeadStatusKey,
  MilestoneStateKey,
  ProjectStatusKey,
  ReceiptStateKey,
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
  /** 계약한 현장 */
  projects: { id: string; name: string; status: ProjectStatusKey }[];
  /** 계약 전 채팅 · 고객 페이지를 담는 상담 현장 (계약하면 이 현장이 계약 현장이 된다) */
  consultProject: { id: string; name: string; status: ProjectStatusKey } | null;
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
  /** 현장 '상담' 탭에서 적은 기록 (같은 상담 기록으로 함께 보인다) */
  consultLogs: { id: string; projectId: string; kind: string; who: string; content: string; photos: number; byName: string | null; createdAt: string }[];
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
  /** 매출 증빙 SALES_EVIDENCE (없으면 발행 필요) */
  evidence?: string | null;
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
  /** 마감재 라이브러리에서 넣은 줄 */
  materialId?: string | null;
  /** 견적 단가표 · 템플릿에서 넣은 새 줄 (저장 때 서버가 원가를 채운다) */
  priceItemId?: string;
}

export interface Estimate extends Omit<EstimateSummary, 'itemCount' | 'lead'> {
  lead: { id: string; name: string; siteName: string | null; address: string; areaPyeong: number | null };
  items: EstimateItem[];
  projects: Ref[];
  byName: string | null;
  /** 차수 이름 · 부가세 방식 · 단수 조정 · 요율 (estimateExtra 로 읽는다) */
  externalRef?: unknown;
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

/** 평형 칸 입력 → 평 (비면 null). 첫 숫자만 읽고 소수는 반올림, ㎡·m2 로만 적었으면 평으로 바꾼다. 2000 넘으면 오류 */
export function pyeongNum(v: string): number | null {
  const t = v.replace(/,/g, '').trim();
  const m = t.match(/\d+(?:\.\d+)?/);
  if (!m) return null;
  let n = Number(m[0]);
  const rest = t.slice(m.index! + m[0].length).trimStart();
  if (/^(㎡|m2|m²|제곱|헤베)/i.test(rest)) n = n / 3.3058;
  n = Math.round(n);
  if (n > 2000) throw new Error('평형은 2000 이하로 넣어 주세요.');
  return n;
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
  QUOTING: 'pur',
  CONTRACTED: 'blu',
  STARTED: 'yel',
  IN_PROGRESS: 'yel',
  HALTED: 'red',
  ON_HOLD: '',
  COMPLETED: 'grn',
  AFTER_SERVICE: 'grn',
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

/** 공정 (공정표 한 줄) */
export interface Task {
  id: string;
  sort: number;
  trade: string;
  name: string;
  startDate: string;
  endDate: string;
  done: boolean;
  vendor: string | null;
  memo: string | null;
}

export interface SitePhoto {
  id: string;
  logId: string | null;
  fileId: string;
  trade: string | null;
  caption: string | null;
  /** 고객 페이지에서 숨김 */
  hidden: boolean;
  takenAt: string;
  name: string;
  width: number | null;
  height: number | null;
  /** 비공개 저장소의 서명된 주소 (7일). 저장소가 꺼져 있으면 null */
  url: string | null;
  byName: string | null;
}

export interface SiteLog {
  id: string;
  date: string;
  weather: string | null;
  workers: string | null;
  content: string;
  byName: string | null;
  createdAt: string;
}

/** YYYY-MM-DD 끼리 날짜 차이(일) */
export const dayDiff = (a: string, b: string) => Math.round((Date.parse(b.slice(0, 10)) - Date.parse(a.slice(0, 10))) / 86_400_000);
export const addDay = (v: string, n: number) => new Date(Date.parse(`${v.slice(0, 10)}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** 사진 올리기: 긴 변 2000px JPEG 로 줄여(실패하면 원본) 서버에서 받은 서명 주소로 바로 올린다. 돌려주는 값: fileId */
export async function uploadPhoto(file: File): Promise<string> {
  return uploadFile(file, 'files/upload');
}

/** A/S 사진 (접수 · 처리 전 · 처리 후) */
export async function uploadAsPhoto(file: File): Promise<string> {
  return uploadFile(file, 'files/upload/as');
}

/** 마감재 라이브러리 사진 */
export async function uploadMaterialPhoto(file: File): Promise<string> {
  return uploadFile(file, 'files/upload/material');
}

/**
 * 인스타 · 스레드 게시물 사진 · 영상: 사진은 긴 변 2000px JPEG 로 줄이고, 영상은 원본(50MB 까지)을 올린다.
 * 서버가 게시물을 만들 때 영상은 mp4 로, 큰 사진은 한 번 더 압축한다 (server/src/interior/sns-media.ts)
 */
export async function uploadSnsMedia(file: File): Promise<string> {
  const video = file.type.startsWith('video/') || /\.(mov|mp4|m4v)$/i.test(file.name);
  if (!video) return uploadFile(file, 'files/upload/sns');
  const mime = file.type === 'video/mp4' || /\.(mp4|m4v)$/i.test(file.name) ? 'video/mp4' : 'video/quicktime';
  if (file.size > 50 * 1024 * 1024) throw new Error('영상은 50MB 까지 올릴 수 있어요. 휴대폰에서 줄이거나 잘라서 올려 주세요.');
  return uploadFile(file.type === mime ? file : new File([file], file.name, { type: mime }), 'files/upload/sns', true);
}

/** 3D 상담 스튜디오 캡처 (jpeg) */
export async function uploadDesignShot(blob: Blob): Promise<string> {
  return uploadFile(new File([blob], '3d.jpg', { type: 'image/jpeg' }), 'files/upload/design');
}

/** 360° 실사: 줄이지 않고 그대로 (2048 × 1024) */
export async function uploadDesignPano(blob: Blob): Promise<string> {
  return uploadFile(new File([blob], 'pano.jpg', { type: 'image/jpeg' }), 'files/upload/design', true);
}

/** 평면도 사진: 글씨 · 치수가 뭉개지지 않게 원본 그대로 */
export async function uploadPlanPhoto(file: File): Promise<string> {
  return uploadFile(file, 'files/upload/design', true);
}

/** AI 비서에 붙일 그림 (영수증 · 메모 · 도면 사진): 긴 변 2000px JPEG 로 줄인다 */
export async function uploadAssistantImage(file: File): Promise<string> {
  return uploadFile(file, 'assistant/upload');
}

/** 지출 첨부(영수증 · 세금계산서): 사진은 줄이고 PDF 는 그대로 */
export async function uploadDoc(file: File): Promise<string> {
  return uploadFile(file, 'files/upload/expense');
}

/** 현장 문서함 (도면 · 허가 등): 글씨가 뭉개지지 않게 사진도 줄이지 않고 원본 그대로 */
export async function uploadProjectDoc(file: File): Promise<string> {
  return uploadFile(file, 'files/upload/doc', true);
}

/**
 * 사진 · PDF 를 AI 로 읽는다 (저장소에 올리지 않고 본문으로 바로 보낸다).
 * 사진은 긴 변 2000px JPEG 로 줄여 보내고, PDF 는 그대로(4MB 까지)
 */
export async function readDoc<T>(file: File, path: string): Promise<T> {
  let blob: Blob = file;
  if (file.type !== 'application/pdf') {
    try {
      const bmp = await createImageBitmap(file);
      const k = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
      const c = document.createElement('canvas');
      c.width = Math.round(bmp.width * k);
      c.height = Math.round(bmp.height * k);
      c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
      const b = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/jpeg', 0.85));
      if (b) blob = b;
    } catch {
      // 브라우저가 못 여는 형식(예: heic)은 그대로 보내고 서버가 알려 준다
    }
  }
  if (blob.size > 4 * 1024 * 1024) throw new Error('파일은 4MB까지 읽을 수 있어요.');
  const r = await fetch(`/api/${path}${path.includes('?') ? '&' : '?'}name=${encodeURIComponent(file.name)}`, {
    method: 'POST',
    headers: { 'content-type': 'application/octet-stream' },
    body: blob,
    cache: 'no-store',
  });
  if (!r.ok) {
    let msg = '파일을 읽지 못했어요. 직접 적어 주세요.';
    try {
      const j = (await r.json()) as { message?: string | string[] };
      if (j.message) msg = Array.isArray(j.message) ? j.message[0]! : j.message;
    } catch {}
    throw new Error(msg);
  }
  return (await r.json()) as T;
}

async function uploadFile(file: File, path: string, raw = false): Promise<string> {
  if (file.type === 'application/pdf' || raw) {
    const r = await api<{ id: string; uploadUrl: string }>(path, { body: { name: file.name, mime: file.type || 'application/octet-stream', size: file.size } });
    const fd = new FormData();
    fd.append('cacheControl', '3600');
    fd.append('', file, file.name);
    let up: Response;
    try {
      up = await fetch(r.uploadUrl, { method: 'PUT', body: fd });
    } catch (e) {
      // 저장소에 닿지도 못함 (연결 끊김 · 막힘)
      void reportUploadFail(r.id, 0, String((e as Error).message));
      throw new Error(`파일을 올리지 못했어요 (저장소에 닿지 않음: ${(e as Error).message})`);
    }
    if (!up.ok) {
      // 저장소가 준 이유를 화면 · 서버 기록에 같이 (이 올리기는 서버를 거치지 않아 원래는 흔적이 없다)
      const body = (await up.text().catch(() => '')).slice(0, 400);
      console.warn('저장소 올리기 실패', up.status, body);
      void reportUploadFail(r.id, up.status, body);
      const why = (() => {
        try {
          const j = JSON.parse(body) as { message?: string; error?: string };
          return j.message ?? j.error ?? '';
        } catch {
          return body.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
        }
      })();
      throw new Error(`파일을 올리지 못했어요 (저장소 ${up.status}${why ? ` · ${why}` : ''})`);
    }
    return r.id;
  }
  let blob: Blob = file;
  let mime = file.type || 'image/jpeg';
  let width: number | undefined;
  let height: number | undefined;
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
    width = Math.round(bmp.width * k);
    height = Math.round(bmp.height * k);
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    c.getContext('2d')!.drawImage(bmp, 0, 0, width, height);
    const b = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/jpeg', 0.85));
    if (b) {
      blob = b;
      mime = 'image/jpeg';
    }
  } catch {
    // 브라우저가 못 읽는 형식(예: heic)이면 원본 그대로
  }
  const name = file.name.replace(/\.[^.]+$/, '') + (mime === 'image/jpeg' ? '.jpg' : '');
  const r = await api<{ id: string; uploadUrl: string }>(path, { body: { name, mime, size: blob.size, width, height } });
  const fd = new FormData();
  fd.append('cacheControl', '3600');
  fd.append('', blob, name);
  const up = await fetch(r.uploadUrl, { method: 'PUT', body: fd });
  if (!up.ok) throw new Error(`사진을 올리지 못했어요 (저장소 ${up.status})`);
  return r.id;
}

export interface VendorOption {
  id: string;
  name: string;
  trade: string;
}

export interface Vendor extends VendorOption {
  contactName: string | null;
  phone: string | null;
  rating: number;
  memo: string | null;
  active: boolean;
  hasBankAccount: boolean;
  /** 원가 열람 권한이 있을 때만 */
  bankAccount?: string | null;
  /** 결제 조건 VENDOR_PAY_TERMS (없으면 바로) */
  payTerm: string | null;
  activeProjects: number;
  /** 평가 · 입고 문제 · A/S 를 합친 점수 (vendor-review.tsx) */
  score: import('./vendor-review').VendorScore | null;
}

export interface ExpenseFile {
  id: string;
  kind: string;
  fileId: string;
  name: string;
  mime: string;
  url: string | null;
}

export interface Expense {
  id: string;
  projectId: string;
  project: { id: string; name: string; status: ProjectStatusKey };
  date: string;
  trade: string;
  vendorId: string | null;
  vendor: { id: string; name: string } | null;
  item: string;
  /** 원가 열람 권한이 없으면 자기가 요청한 건만 보인다 */
  amount: number | null;
  status: ExpenseStatusKey;
  needBy: string | null;
  paidAt: string | null;
  method: string | null;
  memo: string | null;
  requestedBy: string | null;
  requestedByName: string | null;
  /** 견적으로 만든 발주 줄 (cost 는 금액을 못 보면 null) */
  lines: { ref: string; name: string; spec: string | null; unit: string; qty: number; cost: number | null }[] | null;
  /** 입고 확인 (줄마다 정상으로 받은 수량 · 문제) */
  receipt: {
    at: string;
    byName: string;
    note: string | null;
    lines: { ref: string; name: string; spec: string | null; unit: string; ordered: number; qty: number; state: ReceiptStateKey; note: string | null }[];
    resolved?: { at: string; byName: string; note: string | null; reorderId: string | null };
  } | null;
  /** 처리 안 한 입고 문제 */
  receiptIssue: boolean;
  files: ExpenseFile[];
}

export const EXPENSE_TONE: Record<ExpenseStatusKey, string> = {
  REQUESTED: 'yel',
  ORDERED: 'blu',
  RECEIVED: '',
  PAID: 'grn',
};

/** 업체 고르기용 목록 (한 화면에서 한 번만 부른다) */
export function useVendorOptions() {
  const [list, setList] = useState<VendorOption[]>([]);
  useEffect(() => {
    api<VendorOption[]>('vendors/options')
      .then(setList)
      .catch(() => setList([]));
  }, []);
  return list;
}

export interface Material {
  id: string;
  category: string;
  brand: string | null;
  name: string;
  spec: string | null;
  unit: string;
  /** 판매 단가 (VAT 포함) */
  price: number;
  /** 원가. 원가 열람 권한이 있을 때만 */
  cost?: number | null;
  vendorId: string | null;
  vendor: { id: string; name: string } | null;
  photoId: string | null;
  photoUrl: string | null;
  memo: string | null;
  active: boolean;
  /** 견적 · 현장 선택에 쓰인 횟수 */
  used: number;
}

export interface Finish {
  id: string;
  projectId: string;
  sort: number;
  space: string;
  category: string;
  materialId: string | null;
  material: { id: string; brand: string | null; price: number; cost?: number | null; vendorId: string | null; active: boolean } | null;
  name: string;
  spec: string | null;
  qty: number | null;
  unit: string | null;
  note: string | null;
  status: FinishStatusKey;
  confirmedAt: string | null;
  expenseId: string | null;
  expense: { id: string; status: ExpenseStatusKey } | null;
  /** 발주 목록에서 이 마감재가 있는 자리 */
  order: { expenseId: string; status: ExpenseStatusKey; state: 'WAIT' | 'DONE' } | null;
  brand: string | null;
  model: string | null;
  w: number | null;
  d: number | null;
  h: number | null;
  /** 이 행에 직접 붙인 사진 (없으면 라이브러리 사진) */
  ownPhoto: boolean;
  photoUrl: string | null;
}

export const FINISH_TONE: Record<FinishStatusKey, string> = {
  CANDIDATE: 'yel',
  CONFIRMED: 'grn',
  ORDERED: 'blu',
};

/** 고객 페이지 링크 상태 (projects/:id/share) */
export interface ShareStatus {
  on: boolean;
  token: string | null;
  sections: string[];
  viewedAt: string | null;
  views: number;
  /** 서버가 아는 손님 포털 주소와 30분짜리 미리 보기 토큰 */
  portal?: string | null;
  peek?: string;
}

/** 손님 포털 주소. Vercel 환경변수 NEXT_PUBLIC_PORTAL_URL, 없으면 기본 배포 주소 */
export const PORTAL_URL = (process.env.NEXT_PUBLIC_PORTAL_URL || 'https://lk-builder-landing.vercel.app').replace(/\/$/, '');

export interface AsTicket {
  id: string;
  no: string;
  projectId: string;
  project: { id: string; name: string; status: ProjectStatusKey; endDate: string | null; address: string };
  trade: string | null;
  title: string;
  content: string;
  source: string;
  reporterName: string | null;
  reporterPhone: string | null;
  status: AsStatusKey;
  visitAt: string | null;
  vendorId: string | null;
  vendor: { id: string; name: string } | null;
  assigneeId: string | null;
  assigneeName: string | null;
  charged: boolean;
  /** 원가 열람 권한이 있을 때만 */
  cost?: number | null;
  resolution: string | null;
  doneAt: string | null;
  by: string | null;
  byName: string | null;
  createdAt: string;
  /** 보증 끝나는 날 · 접수일이 보증 안인지 (준공일이 없으면 null) */
  warranty: { end: string | null; inWarranty: boolean | null };
  photos: { id: string; kind: string; fileId: string; url: string | null }[];
}

export const AS_TONE: Record<AsStatusKey, string> = {
  RECEIVED: 'yel',
  SCHEDULED: 'blu',
  DONE: 'grn',
  CANCELED: '',
};

/** 브라우저 → 저장소 올리기 실패를 서버 기록에 남긴다 (실패해도 조용히) */
async function reportUploadFail(id: string, status: number, body: string) {
  try {
    await api(`files/${id}/failed`, { body: { status, body: body.slice(0, 500) } });
  } catch {
    // 기록 실패는 무시
  }
}
