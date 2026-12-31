'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { LEAD_SOURCES, RETIRED_LEAD_SOURCES } from '@the-besir/shared';
import { Card, Empty, Kpi, toast } from '@the-besir/ui';
import { api, useMe } from '@the-besir/web/client';
import { full, num, won } from '@/components/interior';

interface Row {
  channel: string;
  leads: number;
  consulted: number;
  quoted: number;
  contracted: number;
  contractAmount: number;
  spend: number;
}
interface Overview {
  from: string;
  to: string;
  channels: Row[];
  total: Row;
  months: {
    month: string;
    leads: number;
    contracted: number;
    contractAmount: number;
    spend: number;
    byChannel: Record<string, number>;
  }[];
  spends: {
    id: string;
    month: string;
    channel: string;
    amount: number;
    memo: string | null;
  }[];
}

const kstMonth = () =>
  new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 7);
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
  return {
    from: k === 'y' ? `${to.slice(0, 4)}-01` : addMonths(to, 1 - Number(k)),
    to,
  };
};
const pct = (a: number, b: number) =>
  b ? `${Math.round((a / b) * 100)}%` : '–';
const per = (spend: number, n: number) =>
  spend && n ? won(Math.round(spend / n)) : '–';
const times = (amount: number, spend: number) =>
  spend ? `${(amount / spend).toFixed(1)}배` : '–';
const mlabel = (m: string) => `${m.slice(2, 4)}.${m.slice(5)}`;

/**
 * 마케팅 대시보드: 기간 안에 들어온 문의를 채널별로 묶어 상담 · 견적 · 계약까지 어디까지 갔는지(코호트)와,
 * 직접 넣는 월 광고비로 문의당 · 계약당 비용과 광고비 대비 계약액을 본다.
 */
export default function MarketingPage() {
  const { me } = useMe();
  const canWrite = me?.access.mkt === 'WRITE';
  const [range, setRange] = useState<RangeKey>('6');
  const [o, setO] = useState<Overview | null>(null);

  const { from, to } = rangeOf(range);
  const reload = useCallback(() => {
    api<Overview>(`marketing?from=${from}&to=${to}`)
      .then(setO)
      .catch((e: Error) => toast(e.message));
  }, [from, to]);
  useEffect(reload, [reload]);

  const maxLeads = useMemo(
    () => Math.max(1, ...(o?.months.map((m) => m.leads) ?? [])),
    [o],
  );

  if (!o)
    return (
      <Card title="마케팅 대시보드">
        <Empty>불러오는 중</Empty>
      </Card>
    );
  const t = o.total;

  return (
    <div className="col" style={{ gap: 14 }}>
      <div
        className="row wrap"
        style={{ gap: 8, justifyContent: 'space-between' }}
      >
        <div className="seg">
          {RANGES.map((r) => (
            <button
              key={r.k}
              className={range === r.k ? 'on' : ''}
              onClick={() => setRange(r.k)}
            >
              {r.l}
            </button>
          ))}
        </div>
        <span className="xs mut">
          {o.from} ~ {o.to} 에 들어온 문의 기준
        </span>
      </div>

      <div className="grid g4">
        <Kpi
          label="문의"
          value={`${t.leads}건`}
          sub={`상담까지 ${pct(t.consulted, t.leads)}`}
        />
        <Kpi
          label="계약"
          value={`${t.contracted}건`}
          sub={`문의 → 계약 ${pct(t.contracted, t.leads)}`}
        />
        <Kpi
          label="계약액"
          value={won(t.contractAmount) || '0'}
          sub={`계약 1건 평균 ${per(t.contractAmount, t.contracted)}`}
        />
        <Kpi
          label="광고비"
          value={won(t.spend) || '0'}
          sub={`문의당 ${per(t.spend, t.leads)} · 계약액 ${times(t.contractAmount, t.spend)}`}
        />
      </div>

      <Card title="채널별 성과">
        {o.channels.length === 0 ? (
          <Empty>
            이 기간에 들어온 문의가 없어요.
            <br />
            <Link href="/lead" className="b">
              문의 · 상담
            </Link>
            에서 문의를 넣을 때 유입 채널을 고르면 여기에 모여요.
          </Empty>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table>
              <thead>
                <tr>
                  <th>채널</th>
                  <th style={{ textAlign: 'right' }}>문의</th>
                  <th style={{ textAlign: 'right' }}>상담</th>
                  <th style={{ textAlign: 'right' }}>견적</th>
                  <th style={{ textAlign: 'right' }}>계약</th>
                  <th style={{ textAlign: 'right' }}>전환율</th>
                  <th style={{ textAlign: 'right' }}>계약액</th>
                  <th style={{ textAlign: 'right' }}>광고비</th>
                  <th style={{ textAlign: 'right' }}>문의당</th>
                  <th style={{ textAlign: 'right' }}>계약당</th>
                  <th style={{ textAlign: 'right' }}>계약액 ÷ 광고비</th>
                </tr>
              </thead>
              <tbody>
                {[...o.channels, t].map((r) => {
                  const sum = r === t;
                  return (
                    <tr
                      key={r.channel}
                      style={sum ? { fontWeight: 600 } : undefined}
                    >
                      <td className={sum ? '' : 'b'}>{r.channel}</td>
                      <td style={{ textAlign: 'right' }}>{r.leads}</td>
                      <td style={{ textAlign: 'right' }}>{r.consulted}</td>
                      <td style={{ textAlign: 'right' }}>{r.quoted}</td>
                      <td style={{ textAlign: 'right' }}>{r.contracted}</td>
                      <td style={{ textAlign: 'right' }}>
                        {pct(r.contracted, r.leads)}
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        {r.contractAmount ? full(r.contractAmount) : '–'}
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        {r.spend ? full(r.spend) : '–'}
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        {per(r.spend, r.leads)}
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        {per(r.spend, r.contracted)}
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        {times(r.contractAmount, r.spend)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <div className="note" style={{ marginTop: 10 }}>
          그 기간에 들어온 문의가 지금까지 어디까지 갔는지 세요(보류된 문의도
          견적까지 갔었으면 견적에 들어가요). 계약액은 그 문의에서 나온 현장들의
          계약 금액(VAT 포함) 합이에요.
        </div>
      </Card>

      <div className="grid g2">
        <Card title="월별 흐름">
          <table>
            <thead>
              <tr>
                <th>달</th>
                <th>문의</th>
                <th style={{ textAlign: 'right' }}>계약</th>
                <th style={{ textAlign: 'right' }}>계약액</th>
                <th style={{ textAlign: 'right' }}>광고비</th>
              </tr>
            </thead>
            <tbody>
              {o.months.map((m) => {
                const top = Object.entries(m.byChannel).sort(
                  (a, b) => b[1] - a[1],
                )[0];
                return (
                  <tr key={m.month}>
                    <td className="b">{mlabel(m.month)}</td>
                    <td style={{ minWidth: 160 }}>
                      <div
                        className="row"
                        style={{ gap: 8, alignItems: 'center' }}
                      >
                        <div
                          style={{
                            width: 90,
                            height: 8,
                            borderRadius: 4,
                            background: 'var(--line, #eee)',
                            overflow: 'hidden',
                          }}
                        >
                          <div
                            style={{
                              width: `${(m.leads / maxLeads) * 100}%`,
                              height: '100%',
                              background: 'var(--acc)',
                            }}
                          />
                        </div>
                        <span>{m.leads}</span>
                      </div>
                      {top && (
                        <div className="xs mut">
                          많이 온 곳: {top[0]} {top[1]}
                        </div>
                      )}
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      {m.contracted || '–'}
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      {m.contractAmount ? won(m.contractAmount) : '–'}
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      {m.spend ? won(m.spend) : '–'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
        <SpendCard o={o} canWrite={canWrite} onSaved={reload} />
      </div>
    </div>
  );
}

/** 달 · 채널별 광고비 입력. 칸에서 나가면 저장, 비우거나 0이면 지운다 */
function SpendCard({
  o,
  canWrite,
  onSaved,
}: {
  o: Overview;
  canWrite: boolean;
  onSaved: () => void;
}) {
  const [month, setMonth] = useState(o.to);
  const saved = useMemo(
    () =>
      new Map(
        o.spends
          .filter((s) => s.month === month)
          .map((s) => [s.channel, s.amount]),
      ),
    [o, month],
  );
  const [draft, setDraft] = useState<Record<string, string>>({});
  useEffect(() => setDraft({}), [month, o]);
  // 지금 안 쓰는 채널의 예전 광고비는 위쪽 요약처럼 합계에서 뺀다
  const sum = [...saved.entries()].filter(([c]) => !(RETIRED_LEAD_SOURCES as readonly string[]).includes(c)).reduce((a, [, b]) => a + b, 0);
  // 뺀 채널은 그 달에 예전 광고비가 남아 있을 때만 보여 지울 수 있게 한다
  const retired = RETIRED_LEAD_SOURCES.filter((c) => saved.has(c));

  const save = async (channel: string) => {
    if (!(channel in draft)) return;
    const amount = num(draft[channel]) ?? 0;
    if (amount === (saved.get(channel) ?? 0)) return;
    try {
      await api('marketing/spend', {
        method: 'PUT',
        body: { month, channel, amount },
      });
      toast(
        amount
          ? `${channel} 광고비를 저장했어요.`
          : `${channel} 광고비를 지웠어요.`,
      );
      onSaved();
    } catch (e) {
      toast((e as Error).message);
    }
  };

  return (
    <Card
      title="광고비"
      right={
        <select value={month} onChange={(e) => setMonth(e.target.value)}>
          {[...o.months].reverse().map((m) => (
            <option key={m.month} value={m.month}>
              {m.month.replace('-', '년 ')}월
            </option>
          ))}
        </select>
      }
    >
      <table>
        <tbody>
          {[...LEAD_SOURCES, ...retired].map((c) => (
            <tr key={c}>
              <td>
                {c}
                {retired.includes(c as (typeof retired)[number]) && (
                  <div className="xs mut">지금은 안 쓰는 채널 · 0으로 지우세요</div>
                )}
              </td>
              <td style={{ textAlign: 'right' }}>
                {canWrite ? (
                  <input
                    inputMode="numeric"
                    placeholder="0"
                    style={{ width: 130, textAlign: 'right' }}
                    value={draft[c] ?? full(saved.get(c))}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        [c]: full(num(e.target.value)),
                      }))
                    }
                    onBlur={() => void save(c)}
                    onKeyDown={(e) =>
                      e.key === 'Enter' && (e.target as HTMLInputElement).blur()
                    }
                  />
                ) : saved.has(c) ? (
                  full(saved.get(c))
                ) : (
                  '–'
                )}
              </td>
            </tr>
          ))}
          <tr style={{ fontWeight: 600 }}>
            <td>합계</td>
            <td style={{ textAlign: 'right' }}>{full(sum)}원</td>
          </tr>
        </tbody>
      </table>
      <div className="note" style={{ marginTop: 10 }}>
        채널마다 그 달에 쓴 광고비(VAT 포함)를 넣어 주세요. 네이버 · 인스타
        광고처럼 직접 쓴 돈만 넣고, 무료 채널은 비워 두면 돼요.
      </div>
    </Card>
  );
}
