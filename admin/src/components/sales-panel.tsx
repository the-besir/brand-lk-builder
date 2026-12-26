'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { LEAD_STATUS, SALES_STALE_DAYS, type LeadStatusKey } from '@the-besir/shared';
import { Card, Empty, Kpi, toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { full, md, won } from './interior';

interface ManagerRow {
  managerId: string | null;
  name: string;
  leads: number;
  consulted: number;
  quoted: number;
  contracted: number;
  hold: number;
  amount: number;
  open: number;
  stale: number;
}
interface Stale {
  id: string;
  name: string;
  siteName: string | null;
  source: string;
  status: LeadStatusKey;
  manager: string;
  received: string;
  last: string;
  lastWhat: string;
  days: number;
  limit: number;
  viewed: string | null;
}
interface Band {
  key: string;
  label: string;
  leads: number;
  quoted: number;
  contracted: number;
  amount: number;
}
interface Sales {
  from: string;
  to: string;
  money: boolean;
  total: ManagerRow;
  managers: ManagerRow[];
  speed: {
    contact: number | null;
    quote: number | null;
    close: number | null;
    all: number | null;
    counts: { contact: number; quote: number; close: number; all: number };
  };
  lost: { stage: string; label: string; count: number }[];
  bands: Band[];
  stale: Stale[];
}

const kstMonth = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 7);
function addMonths(m: string, n: number) {
  const d = new Date(`${m}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 7);
}
const RANGES = [
  { k: '3', l: '최근 3개월' },
  { k: '6', l: '최근 6개월' },
  { k: '12', l: '최근 12개월' },
  { k: 'y', l: '올해' },
] as const;
type RangeKey = (typeof RANGES)[number]['k'];
const rangeOf = (k: RangeKey) => {
  const to = kstMonth();
  return { from: k === 'y' ? `${to.slice(0, 4)}-01` : addMonths(to, 1 - Number(k)), to };
};
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '–');
const days = (n: number | null) => (n == null ? '–' : `${n}일`);
const R = { textAlign: 'right' } as const;

/**
 * 문의 · 상담의 '영업 현황'. 기간 안에 들어온 문의가 담당자별로 어디까지 갔는지, 단계마다 며칠 걸렸는지,
 * 보류된 문의가 어디서 멈췄는지, 평수대별 계약률을 보고, 지금 연락이 끊긴 문의를 맨 위에 모아 둔다.
 * 채널별 전환 · 광고비는 마케팅 대시보드에 있다.
 */
export function SalesPanel({ onOpen, ver = 0 }: { onOpen: (id: string) => void; ver?: number }) {
  const [range, setRange] = useState<RangeKey>('6');
  const [d, setD] = useState<Sales | null>(null);
  const [all, setAll] = useState(false);
  const { from, to } = rangeOf(range);
  const load = useCallback(() => {
    api<Sales>(`sales?from=${from}&to=${to}`)
      .then(setD)
      .catch((e: Error) => toast(e.message));
    // ver: 상담 창에서 바꾸면 다시 불러온다
  }, [from, to, ver]);
  useEffect(load, [load]);

  if (!d)
    return (
      <Card>
        <Empty>불러오는 중…</Empty>
      </Card>
    );
  const t = d.total;
  const s = d.speed;
  const lostMax = Math.max(1, ...d.lost.map((l) => l.count));

  return (
    <div className="col" style={{ gap: 14 }}>
      <div className="row wrap" style={{ gap: 8, justifyContent: 'space-between' }}>
        <div className="seg">
          {RANGES.map((r) => (
            <button key={r.k} className={range === r.k ? 'on' : ''} onClick={() => setRange(r.k)}>
              {r.l}
            </button>
          ))}
        </div>
        <span className="xs mut">
          {d.from} ~ {d.to} 에 들어온 문의 기준 · 채널별은{' '}
          <Link href="/mkt" className="b">
            마케팅 대시보드
          </Link>
        </span>
      </div>

      <div className="grid g4">
        <Kpi label="문의" value={`${t.leads}건`} sub={`상담까지 ${pct(t.consulted, t.leads)}`} />
        <Kpi label="견적" value={`${t.quoted}건`} sub={`문의 → 견적 ${pct(t.quoted, t.leads)}`} />
        <Kpi
          label="계약"
          value={`${t.contracted}건`}
          sub={`견적 → 계약 ${pct(t.contracted, t.quoted)}${d.money && t.contracted ? ` · 평균 ${won(Math.round(t.amount / t.contracted))}` : ''}`}
        />
        <Kpi label="연락 끊김" value={`${t.stale}건`} sub={`지금 진행 중 ${t.open}건 중`} />
      </div>

      <Card
        title={`연락이 끊긴 문의 ${d.stale.length}건`}
        right={
          <span className="xs mut">
            신규 {SALES_STALE_DAYS.NEW}일 · 상담 · 실측 {SALES_STALE_DAYS.APPOINTMENT}일 · 견적 {SALES_STALE_DAYS.QUOTED}일 넘게 기록 없음
          </span>
        }
      >
        {d.stale.length === 0 ? (
          <Empty>연락이 끊긴 문의가 없어요.</Empty>
        ) : (
          <div className="col" style={{ gap: 0 }}>
            {(all ? d.stale : d.stale.slice(0, 10)).map((l) => (
              <button
                key={l.id}
                className="row wrap"
                onClick={() => onOpen(l.id)}
                style={{
                  gap: 10,
                  padding: '10px 4px',
                  border: 'none',
                  borderBottom: '1px solid var(--line)',
                  borderRadius: 0,
                  background: 'none',
                  color: 'inherit',
                  textAlign: 'left',
                  width: '100%',
                  cursor: 'pointer',
                }}
              >
                <span className="col" style={{ minWidth: 150, gap: 2 }}>
                  <span className="b">{l.name}</span>
                  <span className="xs mut">
                    {[l.siteName, l.source, `접수 ${md(l.received)}`].filter(Boolean).join(' · ')}
                  </span>
                </span>
                <span className="tag">{LEAD_STATUS[l.status]}</span>
                <span className="sm">
                  마지막 {md(l.last)} {l.lastWhat}
                </span>
                {l.viewed && <span className="tag yel">견적 봄 {md(l.viewed)}</span>}
                <span className="grow" />
                <span className="xs mut">{l.manager}</span>
                <span className={`b sm ${l.days >= l.limit * 2 ? 'red' : ''}`} style={{ minWidth: 56, textAlign: 'right' }}>
                  {l.days}일째
                </span>
              </button>
            ))}
            {d.stale.length > 10 && (
              <button className="btn sm ghost" style={{ alignSelf: 'center', marginTop: 8 }} onClick={() => setAll((v) => !v)}>
                {all ? '접기' : `${d.stale.length - 10}건 더 보기`}
              </button>
            )}
          </div>
        )}
        <div className="note" style={{ marginTop: 10 }}>
          누르면 손님 상담 창이 열려요. 상담 기록을 남기거나 상태를 바꾸면 목록에서 빠져요. 계약 · 보류는 세지 않아요. 매일 10시 루틴이 담당자에게 알려요.
        </div>
      </Card>

      <Card title="단계마다 걸린 날 (중앙값)">
        <div className="grid g4">
          {(
            [
              ['문의 → 첫 연락', s.contact, s.counts.contact],
              ['문의 → 견적', s.quote, s.counts.quote],
              ['견적 → 계약', s.close, s.counts.close],
              ['문의 → 계약', s.all, s.counts.all],
            ] as const
          ).map(([l, v, n]) => (
            <div key={l} className="col" style={{ gap: 2 }}>
              <span className="xs mut">{l}</span>
              <span className="b" style={{ fontSize: 24 }}>
                {days(v)}
              </span>
              <span className="xs mut">{n}건 기준</span>
            </div>
          ))}
        </div>
      </Card>

      <Card title="담당자별">
        {d.managers.length === 0 ? (
          <Empty>이 기간에 들어온 문의가 없어요.</Empty>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table>
              <thead>
                <tr>
                  <th>담당</th>
                  <th style={R}>문의</th>
                  <th style={R}>상담</th>
                  <th style={R}>견적</th>
                  <th style={R}>계약</th>
                  <th style={R}>계약률</th>
                  <th style={R}>견적 → 계약</th>
                  {d.money && <th style={R}>계약액</th>}
                  <th style={R}>보류</th>
                  <th style={R}>진행 중</th>
                  <th style={R}>연락 끊김</th>
                </tr>
              </thead>
              <tbody>
                {[...d.managers, t].map((r) => {
                  const sum = r === t;
                  return (
                    <tr key={sum ? 'total' : (r.managerId ?? 'none')} style={sum ? { fontWeight: 600 } : undefined}>
                      <td className={sum ? '' : 'b'}>{r.name}</td>
                      <td style={R}>{r.leads}</td>
                      <td style={R}>{r.consulted}</td>
                      <td style={R}>{r.quoted}</td>
                      <td style={R}>{r.contracted}</td>
                      <td style={R}>{pct(r.contracted, r.leads)}</td>
                      <td style={R}>{pct(r.contracted, r.quoted)}</td>
                      {d.money && <td style={R}>{r.amount ? full(r.amount) : '–'}</td>}
                      <td style={R}>{r.hold || '–'}</td>
                      <td style={R}>{r.open || '–'}</td>
                      <td style={R} className={r.stale ? 'red b' : ''}>
                        {r.stale || '–'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <div className="note" style={{ marginTop: 10 }}>
          문의 ~ 보류는 이 기간에 들어온 문의, 진행 중 · 연락 끊김은 기간과 상관없이 지금 기준이에요.
          {d.money ? ' 계약액은 VAT 포함 계약 금액 합이에요.' : ''}
        </div>
      </Card>

      <div className="grid g2">
        <Card title="보류된 문의는 어디서 멈췄나">
          {d.lost.length === 0 ? (
            <Empty>이 기간에 보류된 문의가 없어요.</Empty>
          ) : (
            <div className="col" style={{ gap: 8 }}>
              {d.lost.map((l) => (
                <div key={l.stage} className="row" style={{ gap: 10 }}>
                  <span className="sm" style={{ width: 72 }}>
                    {l.label}
                  </span>
                  <span style={{ flex: 1, background: 'var(--line)', borderRadius: 6, height: 10 }}>
                    <span
                      style={{
                        display: 'block',
                        width: `${(l.count / lostMax) * 100}%`,
                        height: '100%',
                        borderRadius: 6,
                        background: 'var(--tb-danger-text)',
                      }}
                    />
                  </span>
                  <span className="b sm" style={{ width: 36, textAlign: 'right' }}>
                    {l.count}건
                  </span>
                </div>
              ))}
              <div className="note">보류 전에 가장 멀리 간 단계예요. 견적에서 많이 멈추면 견적 금액 · 설명을 돌아볼 때예요.</div>
            </div>
          )}
        </Card>

        <Card title="평수대별 계약률">
          {d.bands.length === 0 ? (
            <Empty>이 기간에 들어온 문의가 없어요.</Empty>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>평수</th>
                  <th style={R}>문의</th>
                  <th style={R}>견적</th>
                  <th style={R}>계약</th>
                  <th style={R}>계약률</th>
                  {d.money && <th style={R}>평균 계약액</th>}
                </tr>
              </thead>
              <tbody>
                {d.bands.map((b) => (
                  <tr key={b.key}>
                    <td className="b">{b.label}</td>
                    <td style={R}>{b.leads}</td>
                    <td style={R}>{b.quoted}</td>
                    <td style={R}>{b.contracted}</td>
                    <td style={R}>{pct(b.contracted, b.leads)}</td>
                    {d.money && <td style={R}>{b.contracted ? won(Math.round(b.amount / b.contracted)) : '–'}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>
    </div>
  );
}
