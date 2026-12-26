'use client';
import { useState } from 'react';
import type { ShareData } from './data';
import { addItem } from './actions';
export function Items({
  token,
  rows,
  kinds,
}: {
  token: string;
  rows: NonNullable<ShareData['items']>;
  /** 회사가 켜 둔 종류. 없으면 둘 다 */
  kinds?: string[];
}) {
  const open = [['가전', 'APPLIANCE'], ['가구', 'FURNITURE']].filter(([, k]) => !kinds || kinds.includes(k));
  const [busy, set] = useState(false),
    [msg, say] = useState('');
  return (
    <>
      <p className="mut" style={{ margin: '0 0 16px', fontSize: 14, lineHeight: 1.6 }}>
        설치할 제품의 모델과 크기를 알려 주세요. 이 링크를 가진 분들과 함께 볼 수 있어요.
      </p>
      {open.map(([t, k]) => rows.some((r) => r.kind === k) && (
        <div key={k} style={{ marginBottom: 16 }}>
          <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 4 }}>{t}</div>
          {rows.filter((r) => r.kind === k).map((r, i) => (
            <div key={i} style={{ padding: '8px 0' }}>
              <div style={{ fontSize: 15, fontWeight: 500 }}>{r.name}</div>
              <div className="mut" style={{ fontSize: 13, overflowWrap: 'anywhere' }}>
                {[r.model, r.size, r.checked ? '담당자 확인 완료' : '확인 대기'].filter(Boolean).join(' · ')}
              </div>
            </div>
          ))}
        </div>
      ))}
      <form
        style={{ display: 'grid', gap: 8 }}
        onSubmit={async (e) => {
          e.preventDefault();
          const f = e.currentTarget;
          const data = new FormData(f);
          const read = (k: string) => String(data.get(k) || '').trim();
          set(true);
          say('');
          try {
            if (
              await addItem(token, {
                name: read('name'),
                kind: read('kind'),
                model: read('model'),
                size: read('size'),
                url: read('url') || undefined,
              })
            ) {
              say('등록했어요.');
              f.reset();
            } else say('등록하지 못했어요. 입력 내용을 확인해 주세요.');
          } catch {
            say('연결을 확인해 주세요.');
          } finally {
            set(false);
          }
        }}
      >
        <select name="kind" aria-label="종류">
          {open.map(([t, k]) => (
            <option key={k} value={k}>
              {t}
            </option>
          ))}
        </select>
        {['제품명', '모델명', '크기 (가로 × 세로 × 높이, mm)'].map(
          (label, i) => (
            <input
              key={label}
              aria-label={label}
              placeholder={label}
              name={['name', 'model', 'size'][i]}
              required={!i}
              maxLength={100}
            />
          ),
        )}
        <input
          type="url"
          name="url"
          maxLength={1500}
          aria-label="제조사 제품 링크"
          placeholder="제조사 제품 링크 (선택)"
        />
        <button className="btn" style={{ minHeight: 48, marginTop: 4, fontSize: 15, fontWeight: 600 }} disabled={busy}>
          제품 등록
        </button>
        <span role="status" className="mut" style={{ fontSize: 13 }}>
          {msg}
        </span>
      </form>
    </>
  );
}
