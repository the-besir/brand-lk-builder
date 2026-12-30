'use client';

import { useCallback, useEffect, useState } from 'react';
import { Card, Empty, Kpi, toast } from '@the-besir/ui';
import { api, useMe } from '@the-besir/web/client';

type Unit = 'day' | 'month' | 'year';
type Via = 'cli' | 'api' | 'old';

interface ClaudeSum {
  calls: number;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  usd: number;
}
interface Bucket {
  key: string;
  image: { done: number; failed: number; usd: number };
  claude: Record<Via, ClaudeSum>;
}
interface Prices {
  render: { gemini: number; openai: number };
  planUsd: number | null;
  krwPerUsd: number;
}
interface Summary {
  unit: Unit;
  buckets: Bucket[];
  total: Bucket;
  tasks: { task: string; calls: number; usd: number; via: Record<Via, number> }[];
  models: { model: string; label: string; calls: number; usd: number }[];
  planUsdPerBucket: number | null;
  prices: Prices;
  priceTable: { label: string; input: number; output: number; cacheRead: number; cacheWrite: number }[];
}

const UNITS: { key: Unit; label: string; range: string }[] = [
  { key: 'day', label: '일', range: '최근 31일' },
  { key: 'month', label: '월', range: '최근 12달' },
  { key: 'year', label: '년', range: '최근 5년' },
];

const n = (v: number) => v.toLocaleString('ko-KR');
const usdText = (v: number) => `$${v < 10 ? v.toFixed(2) : n(Math.round(v))}`;
const tok = (v: number) => (v >= 1_000_000 ? `${(v / 1_000_000).toFixed(1)}M` : v >= 1000 ? `${Math.round(v / 1000)}K` : String(v));
const bucketLabel = (k: string, u: Unit) => (u === 'day' ? `${Number(k.slice(5, 7))}월 ${Number(k.slice(8))}일` : u === 'month' ? `${k.slice(0, 4)}년 ${Number(k.slice(5))}월` : `${k}년`);

/** 구독(지금 + 구분 전 기록)을 API 로 돌렸다면 낼 돈 */
const subUsd = (b: Bucket) => b.claude.cli.usd + b.claude.old.usd;
const subCalls = (b: Bucket) => b.claude.cli.calls + b.claude.old.calls;

/**
 * AI 사용량 (관리자 전용). 이미지 AI(AI 실사화)와 Claude(구독 Claude Code · API 키) 사용량 · 비용을 일 · 월 · 년으로 본다.
 * 구독은 정액이라 실제 비용은 구독료이고, 같은 사용량을 API 로 돌렸다면 얼마인지 따로 보여 준다.
 */
export default function AiUsagePage() {
  const { me } = useMe();
  const [unit, setUnit] = useState<Unit>('month');
  const [s, setS] = useState<Summary | null>(null);
  const [err, setErr] = useState('');

  const load = useCallback(() => {
    setErr('');
    api<Summary>(`v1/ai-usage?unit=${unit}`)
      .then(setS)
      .catch((e: Error) => setErr(e.message));
  }, [unit]);
  useEffect(load, [load]);

  if (me && me.user.kind !== 'OPERATOR') return <Empty>더비서 관리자만 볼 수 있는 메뉴예요.</Empty>;
  const fx = s?.prices.krwPerUsd ?? 1450;
  const won = (usd: number) => `${n(Math.round(usd * fx))}원`;
  const range = UNITS.find((u) => u.key === unit)!.range;

  return (
    <div className="col" style={{ gap: 14 }}>
      <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
        <div className="seg">
          {UNITS.map((u) => (
            <button key={u.key} className={unit === u.key ? 'on' : ''} onClick={() => setUnit(u.key)}>
              {u.label}
            </button>
          ))}
        </div>
        <span className="xs mut">
          {range} · 1달러 {n(fx)}원으로 환산
        </span>
      </div>

      {err && <div className="note red">{err}</div>}
      {!s ? (
        !err && <Empty>불러오는 중이에요</Empty>
      ) : (
        <>
          <Totals s={s} won={won} range={range} />
          <Rows s={s} won={won} />
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))' }}>
            <Tasks s={s} won={won} />
            <Models s={s} won={won} />
          </div>
          <PriceCard s={s} onSaved={load} />
        </>
      )}
    </div>
  );
}

function Totals({ s, won, range }: { s: Summary; won: (usd: number) => string; range: string }) {
  const t = s.total;
  const months = s.unit === 'month' ? s.buckets.length : s.unit === 'year' ? s.buckets.length * 12 : 1;
  const plan = s.prices.planUsd;
  const sub = subUsd(t);
  return (
    <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
      <Kpi
        label={`이미지 AI · ${range}`}
        value={won(t.image.usd)}
        sub={`${n(t.image.done)}장 만듦${t.image.failed ? ` · 실패 ${n(t.image.failed)}장(요금 없음)` : ''}`}
      />
      <Kpi
        label="구독 Claude"
        value={plan == null ? '구독료 미입력' : `월 ${won(plan)}`}
        sub={`${n(subCalls(t))}회 호출 · 정액이라 쓴 만큼 늘지 않아요`}
      />
      <Kpi
        label="구독을 API 로 바꾸면"
        value={won(sub)}
        sub={
          plan == null
            ? `${usdText(sub)} · 구독료를 넣으면 비교해 드려요`
            : s.unit === 'day'
              ? `${usdText(sub)} · 31일치. 구독료 ${won(plan)}/월과 비교`
              : `${usdText(sub)} · 같은 기간 구독료 ${won(plan * months)}`
        }
      />
      <Kpi label="Claude API 키" value={won(t.claude.api.usd)} sub={`${n(t.claude.api.calls)}회 호출 · 실제로 낸 돈`} />
    </div>
  );
}

function Rows({ s, won }: { s: Summary; won: (usd: number) => string }) {
  const rows = [...s.buckets].reverse();
  const plan = s.planUsdPerBucket;
  return (
    <Card title="기간별">
      <div style={{ overflowX: 'auto' }}>
        <table>
          <thead>
            <tr>
              <th align="left">기간</th>
              <th align="right">이미지 AI</th>
              <th align="right">구독 Claude</th>
              <th align="right">API 로 바꾸면</th>
              <th align="right">Claude API 키</th>
              <th align="right">실제 비용</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((b) => {
              const real = b.image.usd + b.claude.api.usd + (plan ?? 0);
              const quiet = !b.image.done && !b.image.failed && !subCalls(b) && !b.claude.api.calls;
              return (
                <tr key={b.key} className={quiet ? 'mut' : ''}>
                  <td>{bucketLabel(b.key, s.unit)}</td>
                  <td align="right">
                    {n(b.image.done)}장 · {won(b.image.usd)}
                  </td>
                  <td align="right">{n(subCalls(b))}회</td>
                  <td align="right">{won(subUsd(b))}</td>
                  <td align="right">
                    {n(b.claude.api.calls)}회 · {won(b.claude.api.usd)}
                  </td>
                  <td align="right">
                    <b>{won(real)}</b>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="xs mut" style={{ marginTop: 8 }}>
        실제 비용 = 이미지 AI + Claude API 키{plan != null && s.unit !== 'day' ? ' + 구독료' : ''}.
        {s.unit === 'day' && ' 일 단위에는 구독료(월 정액)를 넣지 않았어요.'}
        {s.prices.planUsd == null && ' 구독료를 아래에 넣으면 월 · 년 실제 비용에 더해져요.'} 2026-12-30 전 Claude 기록은 구독 · API 구분이 없어 구독으로 셌어요.
      </div>
    </Card>
  );
}

function Tasks({ s, won }: { s: Summary; won: (usd: number) => string }) {
  return (
    <Card title="Claude 작업별 (API 요금 기준)">
      {!s.tasks.length ? (
        <Empty>이 기간에는 Claude 호출이 없어요</Empty>
      ) : (
        <table>
          <tbody>
            {s.tasks.slice(0, 15).map((t) => (
              <tr key={t.task}>
                <td>
                  {t.task}
                  <div className="xs mut">
                    {[t.via.cli + t.via.old ? `구독 ${n(t.via.cli + t.via.old)}회` : '', t.via.api ? `API ${n(t.via.api)}회` : ''].filter(Boolean).join(' · ')}
                  </div>
                </td>
                <td align="right">{won(t.usd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}

function Models({ s, won }: { s: Summary; won: (usd: number) => string }) {
  const t = s.total.claude;
  const all = (['cli', 'api', 'old'] as Via[]).reduce(
    (a, v) => ({ input: a.input + t[v].input, output: a.output + t[v].output, cacheRead: a.cacheRead + t[v].cacheRead, cacheWrite: a.cacheWrite + t[v].cacheWrite }),
    { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  );
  return (
    <Card title="Claude 모델별">
      {!s.models.length ? (
        <Empty>이 기간에는 Claude 호출이 없어요</Empty>
      ) : (
        <>
          <table>
            <tbody>
              {s.models.map((m) => (
                <tr key={m.model}>
                  <td>{m.label}</td>
                  <td align="right">{n(m.calls)}회</td>
                  <td align="right">{won(m.usd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="xs mut" style={{ marginTop: 8 }}>
            토큰: 입력 {tok(all.input)} · 출력 {tok(all.output)} · 캐시 읽기 {tok(all.cacheRead)} · 캐시 쓰기 {tok(all.cacheWrite)}
          </div>
        </>
      )}
    </Card>
  );
}

function PriceCard({ s, onSaved }: { s: Summary; onSaved: () => void }) {
  const p = s.prices;
  const [gemini, setGemini] = useState(String(p.render.gemini));
  const [openai, setOpenai] = useState(String(p.render.openai));
  const [plan, setPlan] = useState(p.planUsd == null ? '' : String(p.planUsd));
  const [fx, setFx] = useState(String(p.krwPerUsd));
  const [busy, setBusy] = useState(false);

  const save = async () => {
    const num = (v: string) => Number(v.replace(/,/g, ''));
    const body = {
      render: { gemini: num(gemini), openai: num(openai) },
      planUsd: plan.trim() === '' ? null : num(plan),
      krwPerUsd: num(fx),
    };
    if ([body.render.gemini, body.render.openai, body.krwPerUsd, body.planUsd ?? 0].some((v) => !Number.isFinite(v) || v < 0)) {
      toast('숫자로 넣어 주세요.');
      return;
    }
    setBusy(true);
    try {
      await api('v1/ai-usage/prices', { method: 'PUT', body });
      toast('단가를 저장했어요.');
      onSaved();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title="단가" right={<button className="btn sm pri" disabled={busy} onClick={save}>저장</button>}>
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
        <label className="col" style={{ gap: 4 }}>
          <span className="xs mut">이미지 한 장 · Gemini ($)</span>
          <input value={gemini} onChange={(e) => setGemini(e.target.value)} inputMode="decimal" />
        </label>
        <label className="col" style={{ gap: 4 }}>
          <span className="xs mut">이미지 한 장 · OpenAI ($)</span>
          <input value={openai} onChange={(e) => setOpenai(e.target.value)} inputMode="decimal" />
        </label>
        <label className="col" style={{ gap: 4 }}>
          <span className="xs mut">Claude 구독료 ($/월)</span>
          <input value={plan} onChange={(e) => setPlan(e.target.value)} inputMode="decimal" placeholder="예: 100 또는 200" />
        </label>
        <label className="col" style={{ gap: 4 }}>
          <span className="xs mut">환율 (원/달러)</span>
          <input value={fx} onChange={(e) => setFx(e.target.value)} inputMode="numeric" />
        </label>
      </div>
      <div className="xs mut" style={{ marginTop: 10 }}>
        Claude API 요금 (100만 토큰당 달러, 입력 / 출력 / 캐시 읽기 / 캐시 쓰기):{' '}
        {s.priceTable
          .filter((x) => !/4\.x|4\.5/.test(x.label))
          .map((x) => `${x.label} ${x.input} / ${x.output} / ${x.cacheRead} / ${x.cacheWrite}`)
          .join(' · ')}
        . 구독 호출은 Claude Code 가 계산한 API 금액을 그대로 쓰고, 없으면 이 표로 계산해요. 이미지 AI 는 만든 장만 셉니다.
      </div>
    </Card>
  );
}
