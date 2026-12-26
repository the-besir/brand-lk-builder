'use client';

import { useState, useTransition } from 'react';
import {
  DESIRED_TIMING,
  INQUIRY_FIELDS,
  INQUIRY_SCOPES,
  type InquiryField,
  type InquiryFormConfig,
} from '@the-besir/shared';
import { submitInquiry } from './actions';

const input = {} as const;
const label = { fontSize: 13, display: 'block' } as const;
const digits = (v: string) => v.replace(/[^\d]/g, '');

/** 상담 문의 폼 */
export function InquiryForm({
  cfg,
  ch,
  utm,
}: {
  cfg: InquiryFormConfig;
  ch?: string;
  utm?: string;
}) {
  const shows = (k: InquiryField) => cfg.fields[k] !== 'off';
  const star = (k: InquiryField) => (cfg.fields[k] === 'must' ? ' *' : '');
  const [busy, start] = useTransition();
  const [done, setDone] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [showTerms, setShowTerms] = useState(false);
  const [f, setF] = useState({
    name: '',
    phone: '',
    address: '',
    area: '',
    scope: '',
    timing: '',
    budget: '',
    message: '',
    consent: false,
    website: '',
  });
  const set =
    (k: keyof typeof f) =>
    (
      e: React.ChangeEvent<
        HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
      >,
    ) =>
      setF({
        ...f,
        [k]:
          e.target.type === 'checkbox'
            ? (e.target as HTMLInputElement).checked
            : e.target.value,
      });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    if (!f.name.trim()) return setErr('이름을 적어 주세요.');
    if (digits(f.phone).length < 9)
      return setErr('연락받을 번호를 적어 주세요.');
    for (const [k, l] of INQUIRY_FIELDS)
      if (cfg.fields[k] === 'must' && !f[k].trim())
        return setErr(`'${l}' 칸을 채워 주세요.`);
    if (!f.consent) return setErr('개인정보 수집 · 이용에 동의해 주세요.');
    start(async () => {
      const r = await submitInquiry({
        name: f.name.trim(),
        phone: f.phone,
        ch,
        address: f.address.trim() || undefined,
        areaPyeong: f.area ? Number(digits(f.area)) || undefined : undefined,
        scope: f.scope || undefined,
        desiredTiming: f.timing || undefined,
        budgetMan: f.budget ? Number(digits(f.budget)) : undefined,
        message: f.message.trim() || undefined,
        consent: f.consent,
        website: f.website || undefined,
        ref: utm,
      });
      if (!r.ok) return setErr(r.message);
      setDone(true);
    });
  };

  if (done) {
    return (
      <div className="card" style={{ padding: 28, textAlign: 'center' }}>
        <div style={{ fontSize: 40, marginBottom: 8 }}>✓</div>
        <h2 style={{ fontSize: 20, margin: '0 0 8px' }}>문의를 받았어요</h2>
        <p className="mut sm" style={{ margin: 0 }}>
          {cfg.done}
          <br />
          감사합니다.
        </p>
      </div>
    );
  }

  if (!cfg.open)
    return (
      <div className="card" style={{ padding: 28, textAlign: 'center' }}>
        <p style={{ margin: 0 }}>
          지금은 문의를 받지 않고 있어요. 전화로 연락해 주세요.
        </p>
      </div>
    );

  return (
    <form
      className="card"
      onSubmit={submit}
      style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}
    >
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(168px, 1fr))', gap: '14px 10px' }}>
        <label style={label}>
          이름 *
          <input
            value={f.name}
            onChange={set('name')}
            maxLength={30}
            autoComplete="name"
            style={input}
          />
        </label>
        <label style={label}>
          연락처 *
          <input
            value={f.phone}
            onChange={set('phone')}
            maxLength={20}
            inputMode="tel"
            autoComplete="tel"
            placeholder="010-0000-0000"
            style={input}
          />
        </label>
      </div>
      {shows('address') && (
        <label style={label}>
          공사할 곳 (주소 · 아파트 이름){star('address')}
          <input
            value={f.address}
            onChange={set('address')}
            maxLength={200}
            placeholder="예: 완주 삼봉 OO아파트"
            style={input}
          />
        </label>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, alignItems: 'end' }}>
        {shows('scope') && (
          <label style={label}>
            공사 범위{star('scope')}
            <select value={f.scope} onChange={set('scope')} style={input}>
              <option value="">고르기</option>
              {INQUIRY_SCOPES.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
        )}
        {shows('area') && (
          <label style={label}>
            평수{star('area')}
            <input
              value={f.area}
              onChange={set('area')}
              maxLength={5}
              inputMode="numeric"
              placeholder="예: 34"
              style={input}
            />
          </label>
        )}
        {shows('timing') && (
          <label style={label}>
            희망 시기{star('timing')}
            <select value={f.timing} onChange={set('timing')} style={input}>
              <option value="">고르기</option>
              {DESIRED_TIMING.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
        )}
        {shows('budget') && (
          <label style={label}>
            생각하는 예산 (만원){star('budget')}
            <input
              value={f.budget}
              onChange={set('budget')}
              maxLength={7}
              inputMode="numeric"
              placeholder="예: 5000"
              style={input}
            />
          </label>
        )}
      </div>
      {shows('message') && (
        <label style={label}>
          하고 싶은 공사 · 궁금한 점{star('message')}
          <textarea
            value={f.message}
            onChange={set('message')}
            rows={4}
            maxLength={2000}
            placeholder="원하시는 분위기, 꼭 바꾸고 싶은 곳, 상담 가능한 시간 등"
            style={input}
          />
        </label>
      )}
      {/* 사람에게는 안 보이는 칸(로봇 거르기) */}
      <input
        value={f.website}
        onChange={set('website')}
        name="website"
        tabIndex={-1}
        autoComplete="off"
        aria-hidden="true"
        style={{
          position: 'absolute',
          left: -9999,
          width: 1,
          height: 1,
          opacity: 0,
        }}
      />
      <div style={{ fontSize: 13 }}>
        <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
          <input
            type="checkbox"
            checked={f.consent}
            onChange={set('consent')}
            style={{
              width: 18,
              height: 18,
              flex: 'none',
              margin: '2px 0 0',
              padding: 0,
            }}
          />
          <span>
            개인정보 수집 · 이용에 동의해요 (필수){' '}
            <button
              type="button"
              onClick={() => setShowTerms((v) => !v)}
              style={{
                border: 0,
                background: 'none',
                padding: 0,
                color: 'inherit',
                textDecoration: 'underline',
                fontSize: 13,
              }}
            >
              {showTerms ? '접기' : '내용 보기'}
            </button>
          </span>
        </label>
        {showTerms && (
          <div
            className="mut"
            style={{
              marginTop: 8,
              padding: 12,
              borderRadius: 12,
              border: '1px solid var(--line)',
              fontSize: 12,
              lineHeight: 1.6,
            }}
          >
            · 받는 곳: 엘케이빌더
            <br />· 받는 항목: 이름, 연락처, 공사할 곳 주소, 평수 · 예산 · 공사
            내용
            <br />· 쓰는 곳: 상담 · 실측 · 견적 연락
            <br />· 보관 기간: 상담이 끝난 뒤 1년 (계약하면 계약 · 하자 보증
            기간 동안)
            <br />· 동의하지 않을 수 있지만, 그러면 문의를 받을 수 없어요.
          </div>
        )}
      </div>
      {err && <div style={{ color: 'var(--red)', fontSize: 14 }}>{err}</div>}
      <button
        className="btn acc"
        type="submit"
        disabled={busy}
        style={{ minHeight: 48, fontSize: 16, fontWeight: 600 }}
      >
        {busy ? '보내는 중…' : '상담 문의 남기기'}
      </button>
    </form>
  );
}
