'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { VENDOR_REVIEW_ITEMS, VENDOR_REVIEW_ITEM_KEYS, VENDOR_SCORE_WARN, type VendorReviewItem } from '@the-besir/shared';
import { Empty, toast } from '@the-besir/ui';
import { api, useMe } from '@the-besir/web/client';
import { md } from './interior';

export interface VendorScore {
  score: number;
  basis: 'review' | 'rating';
  base: number;
  reviews: number;
  reviewAvg: number | null;
  items: Record<VendorReviewItem, number | null>;
  received: number;
  issues: number;
  issuePenalty: number;
  as: number;
  asPenalty: number;
}
export interface PendingReview {
  vendorId: string;
  vendorName: string;
  projectId: string;
  projectName: string;
  trade: string;
  endDate: string;
  mine: boolean;
}
export interface VendorReview {
  id: string;
  vendorId: string;
  projectId: string;
  trade: string;
  schedule: number;
  quality: number;
  manner: number;
  note: string | null;
  by: string | null;
  byName: string | null;
  vendorName: string;
  projectName: string;
  updatedAt: string;
}
type Target = { vendorId: string; vendorName: string; projectId: string; projectName: string; trade: string };

const avg3 = (r: { schedule: number; quality: number; manner: number }) => Math.round(((r.schedule + r.quality + r.manner) / 3) * 10) / 10;
const tone = (n: number) => (n < VENDOR_SCORE_WARN ? 'red' : n < 4 ? 'yel' : 'grn');

export const useCanReview = () => {
  const { me } = useMe();
  return me?.access.proj === 'WRITE' || me?.access.vend === 'WRITE';
};

/** 점수 칸: 큰 숫자 + 무엇으로 정했는지 */
export function ScoreCell({ s }: { s: VendorScore | null }) {
  if (!s) return <span className="mut">–</span>;
  const parts = [
    s.basis === 'review' ? `평가 ${s.reviews}건 평균 ${s.reviewAvg}` : '평가 없음 · 기본 별점',
    s.issuePenalty ? `입고 문제 ${s.issues}/${s.received} −${s.issuePenalty}` : null,
    s.asPenalty ? `A/S ${s.as}건 −${s.asPenalty}` : null,
  ].filter(Boolean);
  return (
    <span className="col" style={{ gap: 2 }}>
      <span className="row" style={{ gap: 6 }}>
        <span className={`tag ${tone(s.score)}`} style={{ fontWeight: 700 }}>
          {s.score.toFixed(1)}
        </span>
        {s.score < VENDOR_SCORE_WARN && <span className="xs red b">주의</span>}
      </span>
      <span className="xs mut">{parts.join(' · ')}</span>
    </span>
  );
}

function Pick({ v, onPick, label }: { v: number; onPick: (n: number) => void; label: string }) {
  return (
    <span role="radiogroup" aria-label={label} style={{ whiteSpace: 'nowrap' }}>
      {[1, 2, 3, 4, 5].map((i) => (
        <button
          key={i}
          type="button"
          aria-label={`${i}점`}
          onClick={() => onPick(i)}
          style={{ border: 'none', background: 'none', padding: '0 2px', fontSize: 24, cursor: 'pointer', color: i <= v ? '#d99a1e' : 'var(--line)' }}
        >
          ★
        </button>
      ))}
    </span>
  );
}

/** 평가 매기기 창 (같은 현장 · 공종 · 업체면 고치기) */
export function ReviewDialog({ t, prev, onClose, onSaved }: { t: Target; prev?: VendorReview | null; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({
    schedule: prev?.schedule ?? 0,
    quality: prev?.quality ?? 0,
    manner: prev?.manner ?? 0,
    note: prev?.note ?? '',
  });
  const [busy, setBusy] = useState(false);
  const ready = VENDOR_REVIEW_ITEM_KEYS.every((k) => f[k] > 0);
  const save = async () => {
    setBusy(true);
    try {
      await api('vendor-reviews', {
        method: 'POST',
        body: { vendorId: t.vendorId, projectId: t.projectId, trade: t.trade, schedule: f.schedule, quality: f.quality, manner: f.manner, note: f.note.trim() || undefined },
      });
      toast(prev ? '평가를 고쳤어요.' : '평가를 남겼어요.');
      onSaved();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="modal show" style={{ zIndex: 150, paddingTop: 72 }} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="box col" style={{ gap: 12, width: 'min(480px, 96vw)' }}>
        <div className="col" style={{ gap: 2 }}>
          <h2 style={{ margin: 0 }}>{t.vendorName} 평가</h2>
          <span className="sm mut">
            {t.projectName} · {t.trade}
          </span>
        </div>
        {VENDOR_REVIEW_ITEM_KEYS.map((k) => (
          <div key={k} className="row" style={{ gap: 10, justifyContent: 'space-between' }}>
            <span className="b sm">{VENDOR_REVIEW_ITEMS[k]}</span>
            <Pick v={f[k]} label={VENDOR_REVIEW_ITEMS[k]} onPick={(n) => setF({ ...f, [k]: n })} />
          </div>
        ))}
        <textarea rows={3} value={f.note} maxLength={300} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="메모 (선택) 예: 일정 하루 늦음, 마감 깔끔" />
        <div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}>
          <button className="btn ghost" onClick={onClose}>
            닫기
          </button>
          <button className="btn acc" disabled={!ready || busy} onClick={save}>
            {ready ? '저장' : '세 항목을 모두 골라 주세요'}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * 업체 평가 카드. projectId 가 있으면 그 현장(공정표 탭 아래), 없으면 전체(협력업체 화면 위)의 '평가 기다림'.
 * 현장 카드에는 이미 남긴 평가도 보이고 누르면 고친다.
 */
export function ReviewCard({ projectId, ver, onChanged }: { projectId?: string; ver?: unknown; onChanged?: () => void }) {
  const canWrite = useCanReview();
  const [pending, setPending] = useState<PendingReview[] | null>(null);
  const [done, setDone] = useState<VendorReview[]>([]);
  const [target, setTarget] = useState<{ t: Target; prev: VendorReview | null } | null>(null);
  const [all, setAll] = useState(false);
  const load = useCallback(() => {
    api<PendingReview[]>(`vendor-reviews/pending${projectId ? `?projectId=${projectId}` : ''}`)
      .then(setPending)
      .catch(() => setPending([]));
    if (projectId)
      api<VendorReview[]>(`vendor-reviews?projectId=${projectId}`)
        .then(setDone)
        .catch(() => setDone([]));
    // ver: 공정을 바꾸면 다시 불러온다
  }, [projectId, ver]);
  useEffect(load, [load]);

  if (!pending) return null;
  if (!projectId && pending.length === 0) return null;
  if (projectId && pending.length === 0 && done.length === 0) return null;
  const mineFirst = [...pending].sort((a, b) => Number(b.mine) - Number(a.mine));
  const shown = all ? mineFirst : mineFirst.slice(0, 8);

  return (
    <div className="card col" style={{ gap: 8 }}>
      <div className="row wrap" style={{ gap: 8 }}>
        <span className="b">업체 평가</span>
        {pending.length > 0 && <span className="tag yel">평가 기다림 {pending.length}</span>}
        <span className="grow" />
        <span className="xs mut">공정이 끝나면 일정 · 품질 · 소통을 매겨 주세요. 발주 업체 추천에 쓰여요.</span>
      </div>
      {shown.map((p) => (
        <div key={`${p.vendorId}|${p.projectId}|${p.trade}`} className="row wrap" style={{ gap: 8, padding: '6px 0', borderTop: '1px solid var(--line)' }}>
          <span className="b">{p.vendorName}</span>
          <span className="tag">{p.trade}</span>
          {!projectId && (
            <Link href={`/proj/${p.projectId}?tab=sched`} className="sm">
              {p.projectName}
            </Link>
          )}
          <span className="xs mut">{md(p.endDate)} 끝남</span>
          {p.mine && !projectId && <span className="tag blu">내 현장</span>}
          <span className="grow" />
          {canWrite && (
            <button className="btn sm acc" onClick={() => setTarget({ t: p, prev: null })}>
              평가하기
            </button>
          )}
        </div>
      ))}
      {pending.length > 8 && (
        <button className="btn sm ghost" style={{ alignSelf: 'center' }} onClick={() => setAll((v) => !v)}>
          {all ? '접기' : `${pending.length - 8}건 더 보기`}
        </button>
      )}
      {done.map((r) => (
        <div key={r.id} className="row wrap" style={{ gap: 8, padding: '6px 0', borderTop: '1px solid var(--line)' }}>
          <span className="b">{r.vendorName}</span>
          <span className="tag">{r.trade}</span>
          <span className={`tag ${tone(avg3(r))}`}>{avg3(r).toFixed(1)}</span>
          <span className="xs mut">
            일정 {r.schedule} · 품질 {r.quality} · 소통 {r.manner}
            {r.byName ? ` · ${r.byName}` : ''}
          </span>
          {r.note && <span className="sm">“{r.note}”</span>}
          <span className="grow" />
          {canWrite && (
            <button className="btn sm ghost" onClick={() => setTarget({ t: r, prev: r })}>
              고치기
            </button>
          )}
        </div>
      ))}
      {target && (
        <ReviewDialog
          t={target.t}
          prev={target.prev}
          onClose={() => setTarget(null)}
          onSaved={() => {
            setTarget(null);
            load();
            onChanged?.();
          }}
        />
      )}
    </div>
  );
}

/** 업체 하나의 평가 기록 창 */
export function VendorHistory({ id, name, score, onClose }: { id: string; name: string; score: VendorScore | null; onClose: () => void }) {
  const { me } = useMe();
  const [rows, setRows] = useState<VendorReview[] | null>(null);
  const load = useCallback(() => {
    api<VendorReview[]>(`vendor-reviews?vendorId=${id}`)
      .then(setRows)
      .catch((e: Error) => toast(e.message));
  }, [id]);
  useEffect(load, [load]);
  const remove = async (r: VendorReview) => {
    if (!confirm(`${r.projectName} ${r.trade} 평가를 지울까요?`)) return;
    try {
      await api(`vendor-reviews/${r.id}`, { method: 'DELETE' });
      load();
    } catch (e) {
      toast((e as Error).message);
    }
  };
  return (
    <div className="modal show" style={{ zIndex: 150, paddingTop: 72 }} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="box col" style={{ gap: 12, width: 'min(640px, 96vw)', maxHeight: '80vh', overflowY: 'auto' }}>
        <div className="row" style={{ gap: 8 }}>
          <h2 style={{ margin: 0 }}>{name}</h2>
          <span className="grow" />
          <button className="btn sm ghost" onClick={onClose}>
            닫기
          </button>
        </div>
        {score && (
          <div className="grid g4">
            <div className="col" style={{ gap: 2 }}>
              <span className="xs mut">점수</span>
              <span className={`b ${score.score < VENDOR_SCORE_WARN ? 'red' : ''}`} style={{ fontSize: 22 }}>
                {score.score.toFixed(1)}
              </span>
            </div>
            {VENDOR_REVIEW_ITEM_KEYS.map((k) => (
              <div key={k} className="col" style={{ gap: 2 }}>
                <span className="xs mut">{VENDOR_REVIEW_ITEMS[k]}</span>
                <span className="b" style={{ fontSize: 22 }}>
                  {score.items[k] ?? '–'}
                </span>
              </div>
            ))}
          </div>
        )}
        {score && (
          <div className="note">
            {[
              score.basis === 'review' ? `평가 ${score.reviews}건 평균 ${score.reviewAvg}` : `평가가 없어 기본 별점 ${score.base}`,
              score.issuePenalty ? `입고 문제 ${score.issues}/${score.received}건 −${score.issuePenalty}` : null,
              score.asPenalty ? `최근 2년 A/S ${score.as}건 −${score.asPenalty}` : null,
            ]
              .filter(Boolean)
              .join(' · ')}
            {` → 점수 ${score.score.toFixed(1)}`}
            {score.received ? ` (입고 확인 ${score.received}건 중 문제 ${score.issues}건)` : ''}
          </div>
        )}
        {!rows ? (
          <Empty>불러오는 중…</Empty>
        ) : rows.length === 0 ? (
          <Empty>아직 평가가 없어요. 현장 공정표에서 공정이 끝나면 평가할 수 있어요.</Empty>
        ) : (
          rows.map((r) => (
            <div key={r.id} className="row wrap" style={{ gap: 8, padding: '6px 0', borderTop: '1px solid var(--line)' }}>
              <Link href={`/proj/${r.projectId}?tab=sched`} className="b sm">
                {r.projectName}
              </Link>
              <span className="tag">{r.trade}</span>
              <span className={`tag ${tone(avg3(r))}`}>{avg3(r).toFixed(1)}</span>
              <span className="xs mut">
                일정 {r.schedule} · 품질 {r.quality} · 소통 {r.manner} · {md(r.updatedAt.slice(0, 10))}
                {r.byName ? ` · ${r.byName}` : ''}
              </span>
              {r.note && <span className="sm">“{r.note}”</span>}
              <span className="grow" />
              {(r.by === me?.user.id || me?.access.vend === 'WRITE') && (
                <button className="btn sm ghost" onClick={() => remove(r)}>
                  지우기
                </button>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
