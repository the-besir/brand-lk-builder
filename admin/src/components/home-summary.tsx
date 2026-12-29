'use client';

import { Card, Icon } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { SpeakButton } from './tts';

interface Summary {
  date: string;
  body: string;
  at: string;
}

const TAG: Record<string, string> = { 핵심: 'k', 주의: 'w', '할 일': 't' };
const hm = (iso: string) => new Date(iso).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false });

/**
 * 홈 AI 요약 (안성깍두기 브리핑 AI 요약과 같은 방식): 홈에 보이는 오늘 숫자 · 목록(text)을 AI 가 3~5줄
 * [핵심] [주의] [할 일] 로 줄인다. 오늘 요약이 없으면 처음 열 때 한 번 저절로 만들고, [다시 요약] 으로 새로.
 * 읽어 주기 버튼으로 소리로 들을 수 있다.
 */
export function HomeSummary({ text }: { text: string | null }) {
  const [s, setS] = useState<Summary | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const auto = useRef(false);

  const make = useCallback(async () => {
    if (!text) return;
    setBusy(true);
    setErr(null);
    try {
      setS(await api<Summary>('home/summary', { body: { text } }));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, [text]);

  useEffect(() => {
    api<{ summary: Summary | null }>('home/summary')
      .then((v) => setS(v.summary))
      .catch(() => undefined)
      .finally(() => setLoaded(true));
  }, []);

  // 오늘 요약이 없으면 처음 한 번 저절로
  useEffect(() => {
    if (!loaded || s || !text || auto.current) return;
    auto.current = true;
    void make();
  }, [loaded, s, text, make]);

  const lines = (s?.body ?? '').split('\n').filter(Boolean);
  return (
    <Card>
      <div className="lk-sum">
        <div className="lk-sum-h">
          <h3>AI 요약</h3>
          {s && <span className="at">{hm(s.at)} 기준</span>}
          <span className="grow" style={{ flex: 1 }} />
          {s && <SpeakButton id="home-summary" text={s.body} />}
          <button className="btn sm ghost" disabled={busy || !text} onClick={() => void make()}>
            <Icon name="refresh" size={14} />
            {busy ? '요약하고 있어요' : s ? '다시 요약' : 'AI 요약 만들기'}
          </button>
        </div>
        {busy && !s && <p className="sm mut">오늘 홈 내용을 AI 가 요약하고 있어요. 30초쯤 걸려요.</p>}
        {err && <p className="sm" style={{ color: 'var(--tb-danger-text)' }}>{err}</p>}
        {lines.length > 0 && (
          <ul className="lk-sum-list">
            {lines.map((l, i) => {
              const m = /^\[(핵심|주의|할 일)]\s*(.*)$/.exec(l);
              return (
                <li key={i}>
                  {m && <span className={`lk-sum-tag ${TAG[m[1]]}`}>{m[1]}</span>}
                  <span>{m ? m[2] : l}</span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Card>
  );
}
