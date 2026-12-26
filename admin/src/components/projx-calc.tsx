'use client';

import { useMemo, useState } from 'react';
import { Icon, toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { Modal, copyText, type PxDetail } from './projx-kit';

/** 자재 산출 계산기: 공간마다 규격을 골라 셈하고, 담아 둔 결과를 복사하거나 현장 메모로 남긴다. 모두 어림 셈이다 */

type Vals = Record<string, number>;
interface Extra {
  label: string;
  unit: string;
  /** 넓이(여유 포함)와 둘레로 셈한다 */
  of: (area: number, round: number) => number;
}
interface Mat {
  key: string;
  label: string;
  unit: string;
  /** 처음 고를 때 재는 곳 */
  on: Where;
  wheres: Where[];
  presets: { label: string; v: Vals }[];
  fields: { k: string; label: string }[];
  /** 한 단위가 덮는 넓이(㎡) */
  per: (v: Vals) => number;
  loss: number;
  extra: Extra[];
  tip: string;
}
type Where = '바닥' | '벽' | '벽 · 천장' | '바닥 · 벽';
const n = (s: string) => (Number.isFinite(parseFloat(s)) ? Math.max(0, parseFloat(s)) : 0);
const PY = 3.3058;
const tilePer = (v: Vals) => ((v.w ?? 0) / 1000) * ((v.h ?? 0) / 1000) * (v.n ?? 0);
const TILE = [
  { label: '300×300', v: { w: 300, h: 300, n: 11 } },
  { label: '300×600', v: { w: 300, h: 600, n: 8 } },
  { label: '600×600', v: { w: 600, h: 600, n: 4 } },
  { label: '600×1200', v: { w: 600, h: 1200, n: 2 } },
  { label: '800×800', v: { w: 800, h: 800, n: 3 } },
];
const TILE_F = [
  { k: 'w', label: '타일 가로 (mm)' },
  { k: 'h', label: '타일 세로 (mm)' },
  { k: 'n', label: '한 박스 장수' },
];
const GLUE: Extra[] = [
  { label: '타일 접착제 (20kg)', unit: '포', of: (a) => (a * 4.5) / 20 },
  { label: '줄눈 (2kg)', unit: '봉', of: (a) => (a * 0.4) / 2 },
];
const MATS: Mat[] = [
  { key: 'tile', label: '타일', unit: '박스', on: '바닥', wheres: ['바닥', '벽'], presets: TILE, fields: TILE_F, per: tilePer, loss: 10, extra: GLUE, tip: '대각선 붙임이나 무늬 맞춤이면 여유를 15%로 올려 주세요.' },
  {
    key: 'bath',
    label: '욕실',
    unit: '박스',
    on: '바닥 · 벽',
    wheres: ['바닥 · 벽', '벽', '바닥'],
    presets: TILE,
    fields: TILE_F,
    per: tilePer,
    loss: 12,
    extra: [...GLUE, { label: '방수제 (18L, 2회)', unit: '통', of: (a) => (a * 1.2) / 18 }],
    tip: '욕실은 자르는 곳이 많아 여유를 12%로 잡았어요. 바닥과 벽 타일이 다르면 나눠서 셈해 주세요.',
  },
  {
    key: 'paper',
    label: '도배',
    unit: '롤',
    on: '벽 · 천장',
    wheres: ['벽 · 천장', '벽'],
    presets: [
      { label: '실크 106cm', v: { w: 106, l: 15.6 } },
      { label: '광폭 합지 93cm', v: { w: 93, l: 17.75 } },
      { label: '소폭 합지 53cm', v: { w: 53, l: 12.5 } },
    ],
    fields: [
      { k: 'w', label: '벽지 폭 (cm)' },
      { k: 'l', label: '한 롤 길이 (m)' },
    ],
    per: (v) => ((v.w ?? 0) / 100) * (v.l ?? 0),
    loss: 10,
    extra: [
      { label: '초배지 (40㎡)', unit: '롤', of: (a) => a / 40 },
      { label: '도배 풀 (6kg)', unit: '봉', of: (a) => a / 30 },
    ],
    tip: '무늬가 큰 벽지는 여유를 15%로 올려 주세요.',
  },
  {
    key: 'floor',
    label: '바닥재',
    unit: '박스',
    on: '바닥',
    wheres: ['바닥'],
    presets: [
      { label: '강마루 0.5평', v: { a: 1.62 } },
      { label: '한 박스 1평', v: { a: 3.3 } },
      { label: '원목마루 0.3평', v: { a: 1 } },
    ],
    fields: [{ k: 'a', label: '한 박스 넓이 (㎡)' }],
    per: (v) => v.a ?? 0,
    loss: 5,
    extra: [
      { label: '마루 접착제 (10kg)', unit: '통', of: (a) => a / 10 },
      { label: '걸레받이 (2.4m)', unit: '개', of: (_, r) => (r * 1.05) / 2.4 },
    ],
    tip: '헤링본은 여유를 10%로 잡아 주세요.',
  },
  {
    key: 'paint',
    label: '페인트',
    unit: 'L',
    on: '벽 · 천장',
    wheres: ['벽 · 천장', '벽'],
    presets: [
      { label: '수성 2회', v: { c: 8, t: 2 } },
      { label: '수성 3회', v: { c: 8, t: 3 } },
      { label: '탄성코트', v: { c: 4, t: 2 } },
    ],
    fields: [
      { k: 'c', label: '1L로 칠하는 넓이 (㎡)' },
      { k: 't', label: '칠하는 횟수' },
    ],
    per: (v) => ((v.t ?? 0) > 0 ? (v.c ?? 0) / v.t! : 0),
    loss: 10,
    extra: [
      { label: '젯소 (4L)', unit: '통', of: (a) => a / 32 },
      { label: '퍼티 (14kg)', unit: '통', of: (a) => a / 40 },
    ],
    tip: '제품 통에 적힌 도포 넓이가 다르면 그 값으로 바꿔 주세요.',
  },
];
const ROOMS = ['거실', '주방', '안방', '작은방', '욕실', '현관', '발코니'];

export function CalcDialog({ p, onClose }: { p: PxDetail; onClose: () => void }) {
  const [mk, setMk] = useState('tile');
  const m = MATS.find((x) => x.key === mk)!;
  const [where, setWhere] = useState<Where>('바닥');
  const [room, setRoom] = useState('');
  const [by, setBy] = useState<'size' | 'area'>('size');
  const [f, setF] = useState({ w: '', d: '', h: '2.3', area: '', minus: '' });
  const [spec, setSpec] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(TILE[2]!.v).map(([k, v]) => [k, String(v)])));
  const [loss, setLoss] = useState('10');
  const [kept, setKept] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const pick = (key: string) => {
    const x = MATS.find((y) => y.key === key)!;
    setMk(key);
    setWhere(x.on);
    setLoss(String(x.loss));
    setSpec(Object.fromEntries(Object.entries((x.presets === TILE ? TILE[key === 'bath' ? 1 : 2] : x.presets[0])!.v).map(([k, v]) => [k, String(v)])));
    if (key === 'bath' && !room) setRoom('욕실');
  };
  const round = by === 'size' ? 2 * (n(f.w) + n(f.d)) : 0;
  const base = useMemo(() => {
    if (by === 'area') return n(f.area);
    const flat = n(f.w) * n(f.d);
    const wall = 2 * (n(f.w) + n(f.d)) * n(f.h);
    return where === '바닥' ? flat : where === '벽' ? wall : wall + flat;
  }, [by, f, where]);
  const net = Math.max(0, base - n(f.minus));
  const need = net * (1 + n(loss) / 100);
  const vals = Object.fromEntries(m.fields.map((x) => [x.k, n(spec[x.k] ?? '')]));
  const per = m.per(vals);
  const raw = per > 0 ? need / per : 0;
  const count = m.unit === 'L' ? Math.ceil(raw * 10) / 10 : Math.ceil(raw - 1e-9);
  const fmt = (x: number) => (Math.round(x * 100) / 100).toLocaleString('ko-KR');
  const ok = net > 0 && per > 0;
  const extra = ok ? m.extra.map((e) => ({ ...e, q: Math.ceil(e.of(need, round) - 1e-9) })).filter((e) => e.q > 0) : [];
  const size = m.presets.find((x) => Object.entries(x.v).every(([k, v]) => n(spec[k] ?? '') === v))?.label ?? m.fields.map((x) => spec[x.k]).join('×');
  const line = ok ? `${room ? `${room} ` : ''}${m.label}(${where}) ${size}: ${fmt(count)}${m.unit} · 넓이 ${fmt(net)}㎡ · 여유 ${n(loss)}%${extra.length ? ` / ${extra.map((e) => `${e.label} ${e.q}${e.unit}`).join(', ')}` : ''}` : '';
  const all = kept.length ? kept : line ? [line] : [];
  const text = `[${p.alias || p.name}] 자재 산출\n${all.map((l) => `- ${l}`).join('\n')}`;
  const memo = async () => {
    setBusy(true);
    try {
      await api('projx/memos', { body: { projectId: p.id, title: '자재 산출', content: all.map((l) => `- ${l}`).join('\n') } });
      toast('현장 메모에 남겼어요. 현장 > 메모에서 볼 수 있어요.');
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const num = (k: keyof typeof f, label: string, hint = '') => (
    <div>
      <label htmlFor={`cal-${k}`}>{label}</label>
      <input id={`cal-${k}`} inputMode="decimal" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} placeholder={hint} />
    </div>
  );

  return (
    <Modal
      title="자재 산출 계산기"
      onClose={onClose}
      foot={
        <>
          <button className="btn" disabled={!all.length || busy} onClick={memo}>
            현장 메모로 남기기
          </button>
          <button className="btn on" disabled={!all.length} onClick={() => copyText(text, '계산 결과를 복사했어요.')}>
            <Icon name="copy" size={16} />
            {kept.length ? `${kept.length}건 복사` : '결과 복사'}
          </button>
        </>
      }
    >
      <div data-guard-skip className="col lk-tl-calc">
        <div className="seg" role="tablist" aria-label="자재">
          {MATS.map((x) => (
            <button key={x.key} role="tab" aria-selected={mk === x.key} className={mk === x.key ? 'on' : ''} onClick={() => pick(x.key)}>
              {x.label}
            </button>
          ))}
        </div>
        <div>
          <label htmlFor="cal-room">공간</label>
          <input id="cal-room" value={room} list="cal-rooms" maxLength={20} onChange={(e) => setRoom(e.target.value)} placeholder="예) 거실 (선택)" />
          <datalist id="cal-rooms">
            {ROOMS.map((r) => (
              <option key={r} value={r} />
            ))}
          </datalist>
        </div>
        <div className="lk-chips" role="radiogroup" aria-label="규격">
          {m.presets.map((x) => (
            <button key={x.label} role="radio" aria-checked={size === x.label} className={`chip ${size === x.label ? 'on' : ''}`} onClick={() => setSpec(Object.fromEntries(Object.entries(x.v).map(([k, v]) => [k, String(v)])))}>
              {x.label}
            </button>
          ))}
        </div>
        <div className="fg fg3">
          {m.fields.map((x) => (
            <div key={x.k}>
              <label htmlFor={`cal-${mk}-${x.k}`}>{x.label}</label>
              <input id={`cal-${mk}-${x.k}`} inputMode="decimal" value={spec[x.k] ?? ''} onChange={(e) => setSpec({ ...spec, [x.k]: e.target.value })} />
            </div>
          ))}
        </div>
        <div className="lk-bar">
          <span className="seg" role="group" aria-label="넣는 방법">
            <button className={by === 'size' ? 'on' : ''} onClick={() => setBy('size')}>
              치수로
            </button>
            <button className={by === 'area' ? 'on' : ''} onClick={() => setBy('area')}>
              넓이로
            </button>
          </span>
          {m.wheres.length > 1 && (
            <span className="seg" role="group" aria-label="재는 곳">
              {m.wheres.map((w) => (
                <button key={w} className={where === w ? 'on' : ''} onClick={() => setWhere(w)}>
                  {w}
                </button>
              ))}
            </span>
          )}
        </div>
        <div className="fg fg3">
          {by === 'size' ? (
            <>
              {num('w', '가로 (m)', '예) 4.2')}
              {num('d', '세로 (m)', '예) 3.6')}
              {where !== '바닥' && num('h', '천장 높이 (m)')}
            </>
          ) : (
            <>
              {num('area', `${where} 넓이 (㎡)`, '예) 84')}
              <div>
                <label htmlFor="cal-py">평으로 넣기</label>
                <input id="cal-py" inputMode="decimal" defaultValue="" onChange={(e) => setF({ ...f, area: e.target.value ? String(Math.round(n(e.target.value) * PY * 100) / 100) : '' })} placeholder="예) 25" />
              </div>
            </>
          )}
          {num('minus', '빼는 넓이 (㎡)', '문 · 창 자리')}
          <div>
            <label htmlFor="cal-loss">여유 (%)</label>
            <input id="cal-loss" inputMode="decimal" value={loss} onChange={(e) => setLoss(e.target.value)} />
          </div>
        </div>
        <div className="lk-tl-out" aria-live="polite">
          <span>
            {where} 넓이 {fmt(net)}㎡ ({fmt(net / PY)}평) · 여유 포함 {fmt(need)}㎡
          </span>
          <b>
            {ok ? fmt(count) : '0'}
            <small>{m.unit}</small>
          </b>
          {extra.length > 0 && <span>같이 필요한 것: {extra.map((e) => `${e.label} ${e.q}${e.unit}`).join(' · ')}</span>}
          {ok && (
            <button className="btn sm" style={{ alignSelf: 'flex-start', marginTop: 8 }} onClick={() => setKept([...kept, line])}>
              <Icon name="plus" size={16} />이 결과 담기
            </button>
          )}
        </div>
        {kept.length > 0 && (
          <ul className="lk-tl-kept">
            {kept.map((l, i) => (
              <li key={i}>
                <span className="grow">{l}</span>
                <button className="btn xs ghost" aria-label="빼기" onClick={() => setKept(kept.filter((_, j) => j !== i))}>
                  <Icon name="x" size={14} />
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="sm mut">{m.tip} 부자재까지 모두 어림 셈이라 발주 전에 실측과 제품 설명을 한 번 더 확인해 주세요.</p>
      </div>
    </Modal>
  );
}
