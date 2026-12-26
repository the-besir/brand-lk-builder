'use client';

import { useState, useTransition } from 'react';
import { answerSurvey, reviewSurvey } from './actions';

const LABEL: Record<number, string> = { 1: '많이 아쉬워요', 2: '아쉬워요', 3: '보통이에요', 4: '좋아요', 5: '아주 좋아요' };

function Stars({ value, onChange, size = 34, label }: { value: number; onChange: (n: number) => void; size?: number; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} style={{ display: 'flex', gap: 2 }}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={value === n}
          aria-label={`${n}점`}
          onClick={() => onChange(n)}
          style={{ background: 'none', border: 0, padding: 2, fontSize: size, lineHeight: 1, cursor: 'pointer', color: n <= value ? 'var(--tb-warning)' : 'var(--line)' }}
        >
          ★
        </button>
      ))}
    </div>
  );
}

/** 만족도 조사: 전체 별점(필수) · 공종별 별점 · 좋았던 점 · 아쉬운 점. 한 번만 보낸다 */
export function SurveyForm({ token, trades }: { token: string; trades: string[] }) {
  const [score, setScore] = useState(0);
  const [ts, setTs] = useState<Record<string, number>>({});
  const [good, setGood] = useState('');
  const [improve, setImprove] = useState('');
  const [busy, start] = useTransition();
  const send = () => {
    if (!score) return alert('전체 만족도 별점을 골라 주세요.');
    start(async () => {
      const r = await answerSurvey(token, {
        score,
        trades: Object.entries(ts).map(([trade, s]) => ({ trade, score: s })),
        good: good.trim() || undefined,
        improve: improve.trim() || undefined,
      });
      if (!r.ok) alert(r.message);
    });
  };
  const area = { width: '100%', boxSizing: 'border-box' as const, padding: 10, borderRadius: 12, border: '1px solid var(--line)', fontSize: 15, fontFamily: 'inherit' };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div>
        <div style={{ fontWeight: 600, fontSize: 15, marginBottom: 4 }}>공사 전체는 어떠셨나요?</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Stars value={score} onChange={setScore} label="전체 만족도" />
          <span className="mut" style={{ fontSize: 14 }}>{score ? LABEL[score] : ''}</span>
        </div>
      </div>
      {trades.length > 0 && (
        <div>
          <div style={{ fontWeight: 600, fontSize: 15, marginBottom: 6 }}>
            공정별로도 알려 주세요 <span className="mut" style={{ fontWeight: 400, fontSize: 13 }}>(골라도 되고 건너뛰어도 돼요)</span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            {trades.map((t) => (
              <div key={t} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ flex: 1, minWidth: 0, fontSize: 14 }}>{t}</span>
                <Stars value={ts[t] ?? 0} onChange={(n) => setTs((x) => ({ ...x, [t]: n }))} size={24} label={`${t} 만족도`} />
              </div>
            ))}
          </div>
        </div>
      )}
      <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 14, fontWeight: 600 }}>
        좋았던 점
        <textarea rows={2} maxLength={1000} value={good} onChange={(e) => setGood(e.target.value)} placeholder="예: 마감이 깔끔하고 설명을 잘 해 주셨어요" style={area} />
      </label>
      <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 14, fontWeight: 600 }}>
        아쉬웠던 점 · 손볼 곳
        <textarea rows={2} maxLength={1000} value={improve} onChange={(e) => setImprove(e.target.value)} placeholder="불편한 곳이 있으면 편하게 적어 주세요. 담당자가 바로 연락드려요" style={area} />
      </label>
      <button className="btn acc" disabled={busy} onClick={send} style={{ minHeight: 48, fontSize: 16, fontWeight: 600 }}>
        {busy ? '보내는 중…' : '보내기'}
      </button>
    </div>
  );
}

/** 4점 이상: 리뷰 쓰기 (누르면 기록하고 네이버 리뷰 쓰기로 간다) */
export function ReviewButton({ token, reviewed }: { token: string; reviewed: boolean }) {
  const [busy, start] = useTransition();
  return (
    <button
      className="btn"
      disabled={busy}
      style={{ padding: '12px 16px', fontSize: 16, fontWeight: 600, background: '#03c75a', borderColor: '#03c75a', color: '#fff' }}
      onClick={() =>
        start(async () => {
          const url = await reviewSurvey(token);
          if (url) window.location.href = url;
          else alert('리뷰 주소를 찾지 못했어요. 담당자에게 알려 주세요.');
        })
      }
    >
      {busy ? '여는 중…' : reviewed ? '네이버 리뷰 다시 보기' : '네이버 리뷰 남기기'}
    </button>
  );
}
