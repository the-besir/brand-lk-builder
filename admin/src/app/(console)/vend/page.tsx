'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { TRADES, VENDOR_PAY_TERMS, VENDOR_PAY_TERM_KEYS, type VendorPayTerm } from '@the-besir/shared';
import { Card, Empty, toast } from '@the-besir/ui';
import { api, useMe } from '@the-besir/web/client';
import { tel, type Vendor } from '@/components/interior';
import { ReviewCard, ScoreCell, VendorHistory } from '@/components/vendor-review';

/**
 * 협력업체: 공종 · 담당 · 연락처 · 평가(별 5) · 진행 현장 수 · 계좌.
 * 계좌는 원가 열람 권한이 있을 때만 보이고 고칠 수 있다(서버도 그때만 준다).
 * 공정표 업체 칸에 같은 이름을 쓰면 이 업체와 이어진다.
 */
export default function VendorsPage() {
  const { me } = useMe();
  const canWrite = me?.access.vend === 'WRITE';
  const canSeeCost = me?.user.canSeeCost ?? false;
  const [rows, setRows] = useState<Vendor[] | null>(null);
  const [trade, setTrade] = useState('');
  const [q, setQ] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const [hist, setHist] = useState<Vendor | null>(null);
  const [sort, setSort] = useState<'trade' | 'score'>('trade');

  const reload = useCallback(() => {
    api<Vendor[]>(`vendors${showAll ? '?all=1' : ''}`)
      .then(setRows)
      .catch((e: Error) => toast(e.message));
  }, [showAll]);
  useEffect(reload, [reload]);

  const shown = useMemo(() => {
    const s = q.trim();
    const list = (rows ?? []).filter(
      (v) => (!trade || v.trade === trade) && (!s || [v.name, v.contactName ?? '', v.memo ?? '', v.phone ?? ''].some((x) => x.includes(s))),
    );
    return sort === 'score' ? [...list].sort((a, b) => Number(b.active) - Number(a.active) || (b.score?.score ?? 0) - (a.score?.score ?? 0)) : list;
  }, [rows, trade, q, sort]);
  const trades = useMemo(() => TRADES.filter((t) => rows?.some((v) => v.trade === t)), [rows]);

  const save = async (id: string | 'new', body: Record<string, unknown>) => {
    try {
      const v = await api<Vendor>(id === 'new' ? 'vendors' : `vendors/${id}`, { method: id === 'new' ? 'POST' : 'PATCH', body });
      setRows((rs) => (id === 'new' ? [v, ...(rs ?? [])] : (rs?.map((r) => (r.id === id ? v : r)) ?? null)));
      setEditing(null);
      toast(id === 'new' ? '업체를 더했어요.' : '고쳤어요.');
    } catch (e) {
      toast((e as Error).message);
    }
  };

  return (
    <div className="col" style={{ gap: 14 }}>
      <div className="row wrap" style={{ gap: 8 }}>
        <select value={trade} onChange={(e) => setTrade(e.target.value)} style={{ width: 'auto' }}>
          <option value="">전체 공종</option>
          {trades.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="업체 · 담당 · 연락처" style={{ maxWidth: 220 }} />
        <label className="row sm" style={{ gap: 4, width: 'auto', margin: 0 }}>
          <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} style={{ width: 'auto' }} />
          거래 중지 업체도 보기
        </label>
        <div className="seg">
          <button className={sort === 'trade' ? 'on' : ''} onClick={() => setSort('trade')}>
            공종순
          </button>
          <button className={sort === 'score' ? 'on' : ''} onClick={() => setSort('score')}>
            점수순
          </button>
        </div>
        <span className="grow" />
        {canWrite && (
          <button className="btn sm acc" onClick={() => setEditing(editing === 'new' ? null : 'new')}>
            {editing === 'new' ? '닫기' : '+ 업체'}
          </button>
        )}
      </div>
      <ReviewCard onChanged={reload} />
      {editing === 'new' && <VendorForm canSeeCost={canSeeCost} onCancel={() => setEditing(null)} onSave={(b) => save('new', b)} />}

      <Card>
        {!rows ? (
          <Empty>불러오는 중…</Empty>
        ) : shown.length === 0 ? (
          <Empty>{rows.length ? '조건에 맞는 업체가 없어요.' : '협력업체가 없어요. 철거 · 설비 · 목공 · 타일 업체를 넣어 두면 공정표와 발주에서 골라 쓸 수 있어요.'}</Empty>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ minWidth: 760 }}>
              <thead>
                <tr>
                  <th>업체</th>
                  <th>공종</th>
                  <th>담당 · 연락처</th>
                  <th>점수</th>
                  <th>기본 별점</th>
                  <th style={{ textAlign: 'right' }}>진행 현장</th>
                  <th>계좌</th>
                  {canWrite && <th />}
                </tr>
              </thead>
              <tbody>
                {shown.map((v) =>
                  editing === v.id ? (
                    <tr key={v.id}>
                      <td colSpan={canWrite ? 8 : 7}>
                        <VendorForm v={v} canSeeCost={canSeeCost} onCancel={() => setEditing(null)} onSave={(b) => save(v.id, b)} />
                      </td>
                    </tr>
                  ) : (
                    <tr key={v.id} style={{ opacity: v.active ? 1 : 0.5 }}>
                      <td>
                        <button className="b" onClick={() => setHist(v)} style={{ border: 'none', background: 'none', padding: 0, cursor: 'pointer', color: 'inherit', textDecoration: 'underline', textUnderlineOffset: 3 }}>
                          {v.name}
                        </button>
                        {!v.active && <span className="tag" style={{ marginLeft: 6 }}>거래 중지</span>}
                        {v.memo && <div className="xs mut">{v.memo}</div>}
                      </td>
                      <td>{v.trade}</td>
                      <td>
                        {v.contactName ?? ''}
                        {v.phone && (
                          <div>
                            <a href={`tel:${v.phone}`} className="sm acc">
                              {tel(v.phone)}
                            </a>
                          </div>
                        )}
                      </td>
                      <td>
                        <ScoreCell s={v.score} />
                      </td>
                      <td>
                        <Stars n={v.rating} onPick={canWrite ? (n) => save(v.id, { rating: n }) : undefined} />
                      </td>
                      <td style={{ textAlign: 'right' }}>{v.activeProjects ? `${v.activeProjects}곳` : <span className="mut">–</span>}</td>
                      <td className="sm">
                        {canSeeCost ? (v.bankAccount ?? <span className="mut">–</span>) : v.hasBankAccount ? <span className="mut">등록됨</span> : <span className="mut">–</span>}
                        {v.payTerm && v.payTerm !== 'ON_ORDER' && <div className="xs mut">{VENDOR_PAY_TERMS[v.payTerm as VendorPayTerm]}</div>}
                      </td>
                      {canWrite && (
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                          <button className="btn sm ghost" onClick={() => setEditing(v.id)}>
                            고치기
                          </button>
                        </td>
                      )}
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {hist && <VendorHistory id={hist.id} name={hist.name} score={hist.score} onClose={() => setHist(null)} />}
      <div className="xs mut">점수 = 현장 평가 평균(없으면 기본 별점) − 입고 문제 비율 × 2(최대 1) − 최근 2년 A/S 건당 0.25(최대 1). 발주 업체 추천은 점수 높은 순이에요. 업체 이름을 누르면 평가 기록이 보여요.</div>
      <div className="xs mut">공정표의 업체 칸에 여기 업체 이름을 그대로 쓰면 이 업체와 이어져 진행 현장 수에 잡혀요. 계좌는 원가 열람 권한이 있는 사람만 봐요.</div>
    </div>
  );
}

function Stars({ n, onPick }: { n: number; onPick?: (n: number) => void }) {
  return (
    <span style={{ whiteSpace: 'nowrap', color: 'var(--yel)' }}>
      {[1, 2, 3, 4, 5].map((i) => (
        <span
          key={i}
          onClick={onPick ? () => onPick(i) : undefined}
          style={{ cursor: onPick ? 'pointer' : 'default', opacity: i <= n ? 1 : 0.25 }}
          title={onPick ? `${i}점` : undefined}
        >
          ★
        </span>
      ))}
    </span>
  );
}

function VendorForm({
  v,
  canSeeCost,
  onSave,
  onCancel,
}: {
  v?: Vendor;
  canSeeCost: boolean;
  onSave: (b: Record<string, unknown>) => void;
  onCancel: () => void;
}) {
  const [f, setF] = useState({
    name: v?.name ?? '',
    trade: v?.trade ?? (TRADES[0] as string),
    contactName: v?.contactName ?? '',
    phone: tel(v?.phone),
    rating: v?.rating ?? 4,
    bankAccount: v?.bankAccount ?? '',
    payTerm: v?.payTerm ?? '',
    memo: v?.memo ?? '',
    active: v?.active ?? true,
  });
  const submit = () => {
    if (!f.name.trim()) return toast('업체 이름을 넣어 주세요.');
    const b: Record<string, unknown> = {
      name: f.name,
      trade: f.trade,
      contactName: f.contactName || (v ? null : undefined),
      phone: f.phone || (v ? null : undefined),
      rating: f.rating,
      memo: f.memo || (v ? null : undefined),
    };
    if (canSeeCost) b.bankAccount = f.bankAccount || (v ? null : undefined);
    b.payTerm = f.payTerm || (v ? null : undefined);
    if (v) b.active = f.active;
    onSave(b);
  };
  return (
    <div className="note col" style={{ gap: 8 }}>
      <div className="fg fg2">
        <div>
          <label>업체 이름</label>
          <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </div>
        <div>
          <label>공종</label>
          <select value={f.trade} onChange={(e) => setF({ ...f, trade: e.target.value })}>
            {TRADES.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </div>
        <div>
          <label>담당자</label>
          <input value={f.contactName} onChange={(e) => setF({ ...f, contactName: e.target.value })} />
        </div>
        <div>
          <label>연락처</label>
          <input value={f.phone} inputMode="tel" onChange={(e) => setF({ ...f, phone: e.target.value })} placeholder="010-0000-0000" />
        </div>
        <div>
          <label>평가</label>
          <div style={{ fontSize: 20 }}>
            <Stars n={f.rating} onPick={(n) => setF({ ...f, rating: n })} />
          </div>
        </div>
        {canSeeCost && (
          <div>
            <label>계좌 (은행 · 번호 · 예금주)</label>
            <input value={f.bankAccount} onChange={(e) => setF({ ...f, bankAccount: e.target.value })} placeholder="전북은행 123-45-678901 홍길동" />
          </div>
        )}
        <div>
          <label>결제 조건 (지급 예정일 계산)</label>
          <select value={f.payTerm} onChange={(e) => setF({ ...f, payTerm: e.target.value })}>
            <option value="">{VENDOR_PAY_TERMS.ON_ORDER} · 기본</option>
            {VENDOR_PAY_TERM_KEYS.filter((k) => k !== 'ON_ORDER').map((k) => (
              <option key={k} value={k}>
                {VENDOR_PAY_TERMS[k]}
              </option>
            ))}
          </select>
        </div>
        <div style={{ gridColumn: '1 / -1' }}>
          <label>메모</label>
          <input value={f.memo} onChange={(e) => setF({ ...f, memo: e.target.value })} placeholder="예: 주말 작업 가능, 자재 직접 수급" />
        </div>
      </div>
      <div className="row">
        {v && (
          <label className="row sm" style={{ gap: 4, width: 'auto', margin: 0 }}>
            <input type="checkbox" checked={!f.active} onChange={(e) => setF({ ...f, active: !e.target.checked })} style={{ width: 'auto' }} />
            거래 중지
          </label>
        )}
        <span className="grow" />
        <button className="btn sm ghost" onClick={onCancel}>
          취소
        </button>
        <button className="btn sm acc" onClick={submit}>
          {v ? '고치기' : '업체 더하기'}
        </button>
      </div>
    </div>
  );
}
