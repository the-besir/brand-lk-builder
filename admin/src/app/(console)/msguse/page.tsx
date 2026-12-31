'use client';

import { useCallback, useEffect, useState } from 'react';
import { Card, Empty, Kpi, toast } from '@the-besir/ui';
import { api, useMe } from '@the-besir/web/client';

type Unit = 'day' | 'month' | 'year';
type MsgType = 'ata' | 'sms' | 'lms';
type Counts = Record<MsgType, number>;

interface Prices {
  ata: number;
  sms: number;
  lms: number;
}
interface Summary {
  unit: Unit;
  buckets: { key: string; count: Counts; won: number }[];
  total: { count: Counts; won: number };
  failed: number;
  kinds: { kind: string; label: string; count: Counts; won: number; failed: number }[];
  prices: Prices;
}

const UNITS: { key: Unit; label: string; range: string }[] = [
  { key: 'day', label: '일', range: '최근 31일' },
  { key: 'month', label: '월', range: '최근 12달' },
  { key: 'year', label: '년', range: '최근 5년' },
];
const TYPES: { key: MsgType; label: string }[] = [
  { key: 'ata', label: '알림톡' },
  { key: 'sms', label: '단문 문자' },
  { key: 'lms', label: '장문 문자' },
];

const n = (v: number) => v.toLocaleString('ko-KR');
const won = (v: number) => `${n(Math.round(v))}원`;
/** 부가세 10% 포함 */
const vat = (v: number) => Math.round(v * 1.1);
const all = (c: Counts) => c.ata + c.sms + c.lms;
const bucketLabel = (k: string, u: Unit) => (u === 'day' ? `${Number(k.slice(5, 7))}월 ${Number(k.slice(8))}일` : u === 'month' ? `${k.slice(0, 4)}년 ${Number(k.slice(5))}월` : `${k}년`);
const countText = (c: Counts) =>
  TYPES.filter((t) => c[t.key])
    .map((t) => `${t.label} ${n(c[t.key])}건`)
    .join(' · ') || '0건';

/**
 * 알림톡 사용량 (관리자 전용). 솔라피로 보낸 알림톡 · 문자 건수와 비용을 일 · 월 · 년, 안내 종류별로 본다.
 * 비용 = 건수 × 건당 단가(부가세 별도, 아래에서 바꿈). 실패 · '직접 보냈어요' 기록은 요금이 없어 빼고 센다.
 */
export default function MsgUsagePage() {
  const { me } = useMe();
  const [unit, setUnit] = useState<Unit>('month');
  const [s, setS] = useState<Summary | null>(null);
  const [err, setErr] = useState('');

  const load = useCallback(() => {
    setErr('');
    api<Summary>(`message-usage?unit=${unit}`)
      .then(setS)
      .catch((e: Error) => setErr(e.message));
  }, [unit]);
  useEffect(load, [load]);

  if (me && me.user.kind !== 'OPERATOR') return <Empty>더비서 관리자만 볼 수 있는 메뉴예요.</Empty>;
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
        <span className="xs mut">{range} · 금액은 부가세 별도</span>
      </div>

      {err && <div className="note red">{err}</div>}
      {!s ? (
        !err && <Empty>불러오는 중이에요</Empty>
      ) : (
        <>
          <Totals s={s} range={range} />
          <Kinds s={s} />
          <Rows s={s} />
          <PriceCard s={s} onSaved={load} />
        </>
      )}
    </div>
  );
}

function Totals({ s, range }: { s: Summary; range: string }) {
  const t = s.total;
  return (
    <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
      <Kpi label={`총 비용 · ${range}`} value={won(t.won)} sub={`부가세 포함 ${won(vat(t.won))}`} />
      {TYPES.map((x) => (
        <Kpi key={x.key} label={x.label} value={`${n(t.count[x.key])}건`} sub={`건당 ${n(s.prices[x.key])}원 · ${won(t.count[x.key] * s.prices[x.key])}`} />
      ))}
    </div>
  );
}

function Kinds({ s }: { s: Summary }) {
  return (
    <Card title="안내 종류별">
      {!s.kinds.length ? (
        <Empty>이 기간에는 보낸 알림톡 · 문자가 없어요</Empty>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table>
            <thead>
              <tr>
                <th align="left">안내</th>
                {TYPES.map((x) => (
                  <th key={x.key} align="right">
                    {x.label}
                  </th>
                ))}
                <th align="right">비용</th>
                <th align="right">비중</th>
              </tr>
            </thead>
            <tbody>
              {s.kinds.map((k) => (
                <tr key={k.kind}>
                  <td>
                    {k.label}
                    {k.failed > 0 && <div className="xs mut">실패 {n(k.failed)}건 (요금 없음)</div>}
                  </td>
                  {TYPES.map((x) => (
                    <td key={x.key} align="right">
                      {k.count[x.key] ? `${n(k.count[x.key])}건` : '-'}
                    </td>
                  ))}
                  <td align="right">
                    <b>{won(k.won)}</b>
                  </td>
                  <td align="right">{s.total.won ? `${Math.round((k.won / s.total.won) * 100)}%` : '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function Rows({ s }: { s: Summary }) {
  const rows = [...s.buckets].reverse();
  return (
    <Card title="기간별">
      <div style={{ overflowX: 'auto' }}>
        <table>
          <thead>
            <tr>
              <th align="left">기간</th>
              <th align="right">보낸 건수</th>
              <th align="right">비용</th>
              <th align="right">부가세 포함</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((b) => (
              <tr key={b.key} className={all(b.count) ? '' : 'mut'}>
                <td>{bucketLabel(b.key, s.unit)}</td>
                <td align="right">{countText(b.count)}</td>
                <td align="right">
                  <b>{won(b.won)}</b>
                </td>
                <td align="right">{won(vat(b.won))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="xs mut" style={{ marginTop: 8 }}>
        솔라피가 받은 건만 셉니다. 보내다 실패한 건{s.failed ? `(${n(s.failed)}건)` : ''}과 &apos;직접 보냈어요&apos; 기록은 요금이 없어 뺐어요. 카카오톡을 안 쓰는 번호로 간 알림톡은 솔라피가 문자로 대신 보내 실제 청구액이 조금 다를 수 있어요.
      </div>
    </Card>
  );
}

function PriceCard({ s, onSaved }: { s: Summary; onSaved: () => void }) {
  const [v, setV] = useState<Record<MsgType, string>>({
    ata: String(s.prices.ata),
    sms: String(s.prices.sms),
    lms: String(s.prices.lms),
  });
  const [busy, setBusy] = useState(false);

  const save = async () => {
    const num = (k: MsgType) => Number(v[k].replace(/,/g, ''));
    const body: Prices = { ata: num('ata'), sms: num('sms'), lms: num('lms') };
    if (Object.values(body).some((x) => !Number.isFinite(x) || x < 0)) {
      toast('숫자로 넣어 주세요.');
      return;
    }
    setBusy(true);
    try {
      await api('message-usage/prices', { method: 'PUT', body });
      toast('단가를 저장했어요.');
      onSaved();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card
      title="건당 단가"
      right={
        <button className="btn sm pri" disabled={busy} onClick={save}>
          저장
        </button>
      }
    >
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 12 }}>
        {TYPES.map((t) => (
          <label key={t.key} className="col" style={{ gap: 4 }}>
            <span className="xs mut">{t.label} (원)</span>
            <input value={v[t.key]} onChange={(e) => setV({ ...v, [t.key]: e.target.value })} inputMode="decimal" />
          </label>
        ))}
      </div>
      <div className="xs mut" style={{ marginTop: 10 }}>
        부가세 별도. 기본값은 솔라피 표준 단가(알림톡 13원 · 단문 18원 · 장문 45원)예요. 계약 단가가 다르면 바꿔 주세요. 단문은 90바이트(한글 45자)까지, 넘으면 장문이에요.
      </div>
    </Card>
  );
}
