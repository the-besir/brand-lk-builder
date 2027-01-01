'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { DESIGN_PRESETS, DESIGN_PRESET_KEYS, presetForPyeong, type DesignPreset } from '@the-besir/shared';
import { Empty, toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { Working, useDesignTasks } from './design-import';
import { mdt } from './interior';

export interface DesignRow {
  id: string;
  leadId: string;
  leadName: string;
  name: string;
  shared: boolean;
  rooms: number;
  innerM2: number;
  innerPyeong: number;
  shots: number;
  thumb: string | null;
  /** 마지막으로 '견적에 넣기' 한 견적 */
  estimate?: { id: string; no: string; version: number; status: string } | null;
  updatedAt: string;
}

/** 시안 카드 (캡처 첫 장 · 이름 · 면적) */
export function DesignCards({ rows, showLead, onCopy, onRemove }: { rows: DesignRow[]; showLead?: boolean; onCopy?: (r: DesignRow) => void; onRemove?: (r: DesignRow) => void }) {
  /** 누른 시안: 3D 화면이 뜨기까지 몇 초 걸려서 '여는 중'을 보여 준다 */
  const [opening, setOpening] = useState<string | null>(null);
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 10 }}>
      {rows.map((r) => (
        <div key={r.id} className="col" style={{ gap: 6, padding: 8, border: '1px solid var(--line)', borderRadius: 12 }}>
          <Link href={`/studio/design/${r.id}`} className="col" aria-busy={opening === r.id} onClick={(e) => !(e.metaKey || e.ctrlKey || e.shiftKey) && setOpening(r.id)} style={{ gap: 6, textDecoration: 'none', color: 'inherit' }}>
            <span style={{ position: 'relative', display: 'grid', placeItems: 'center', width: '100%', aspectRatio: '4 / 3', borderRadius: 8, background: r.thumb ? `center / cover url("${r.thumb}")` : '#eef0f2', color: '#8b8f96', fontSize: 13 }}>
              {opening === r.id ? (
                <span className="row" style={{ gap: 6, padding: '4px 10px', borderRadius: 999, background: 'rgba(255,255,255,.92)', color: 'var(--tb-text)' }}>
                  <span className="lk-spin" aria-hidden />
                  여는 중
                </span>
              ) : r.thumb ? (
                ''
              ) : (
                '캡처 없음'
              )}
            </span>
            <b className="sm">
              {showLead ? `${r.leadName} · ` : ''}
              {r.name}
            </b>
            <span className="xs mut">
              {r.innerPyeong}평 ({r.innerM2}㎡) · 방 {r.rooms} · 캡처 {r.shots}
              {r.shared ? ' · 손님에게 보임' : ''}
            </span>
            <span className="xs mut">{mdt(r.updatedAt)} 고침</span>
          </Link>
          {r.estimate && (
            <Link className="tag grn" href={`/studio/est/${r.estimate.id}`} style={{ alignSelf: 'flex-start' }} title="이 시안을 넣은 견적이에요. 누르면 견적서가 열려요">
              견적 있음 · {r.estimate.no} v{r.estimate.version}
            </Link>
          )}
          {(onCopy || onRemove) && (
            <div className="row" style={{ gap: 4 }}>
              {onCopy && (
                <button className="btn xs ghost" onClick={() => onCopy(r)}>
                  복사
                </button>
              )}
              {onRemove && (
                <button className="btn xs ghost" onClick={() => onRemove(r)}>
                  지우기
                </button>
              )}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

/** 손님 상담 창 '3D 렌더링' 탭: 이 손님의 시안 목록 · 새 시안(평형 기본 배치) · 복사 · 지우기 */
export function DesignTab({ leadId, areaPyeong, canWrite }: { leadId: string; areaPyeong: number | null; canWrite: boolean }) {
  const router = useRouter();
  const [rows, setRows] = useState<DesignRow[] | null>(null);
  const [preset, setPreset] = useState<DesignPreset>(presetForPyeong(areaPyeong));
  const [busy, setBusy] = useState(false);
  const reload = useCallback(() => {
    api<DesignRow[]>(`designs?leadId=${leadId}`)
      .then(setRows)
      .catch((e: Error) => toast(e.message));
  }, [leadId]);
  useEffect(reload, [reload]);
  const { tasks } = useDesignTasks(`leadId=${leadId}`, reload);
  const plans = tasks.filter((t) => t.kind === 'plan' && (t.status === 'running' || Date.now() - Date.parse(t.createdAt) < 3_600_000) && t.status !== 'done').slice(0, 3);

  const create = async (body: object) => {
    setBusy(true);
    try {
      const r = await api<{ id: string }>('designs', { body: { leadId, ...body } });
      router.push(`/studio/design/${r.id}`);
    } catch (e) {
      toast((e as Error).message);
      setBusy(false);
    }
  };
  const remove = async (r: DesignRow) => {
    if (!confirm(`'${r.name}' 시안과 캡처 ${r.shots}장을 지울까요?`)) return;
    try {
      await api(`designs/${r.id}`, { method: 'DELETE' });
      reload();
    } catch (e) {
      toast((e as Error).message);
    }
  };

  return (
    <div className="col" style={{ gap: 12 }}>
      {canWrite && (
        <div className="row wrap" style={{ gap: 8 }}>
          <select value={preset} onChange={(e) => setPreset(e.target.value as DesignPreset)} style={{ maxWidth: 200 }}>
            {DESIGN_PRESET_KEYS.map((k) => (
              <option key={k} value={k}>
                {DESIGN_PRESETS[k].label}
              </option>
            ))}
          </select>
          <button className="btn sm acc" disabled={busy} onClick={() => create({ preset })}>
            새 3D 시안
          </button>
          <span className="xs mut">평형 기본 배치에서 시작해 방 크기 · 마감재 · 가구를 고쳐요</span>
        </div>
      )}
      {canWrite && <span className="xs mut">평면도로 시안을 만들려면 문의 · 상담 목록에서 손님을 눌러 옆 패널의 &lsquo;평면도 가져오기&rsquo;를 써 주세요.</span>}
      {plans.map((t) =>
        t.status === 'running' ? (
          <Working key={t.id} title={`평면도를 읽고 있어요 · ${String(t.input.label ?? '평면도')}`} detail="Claude 가 방 · 문 · 창을 읽어 시안을 만들어요. 보통 1~2분 걸리고, 끝나면 아래 시안 목록에 생겨요." since={Date.parse(t.createdAt)} />
        ) : (
          <div key={t.id} className="lk-load err">
            평면도 읽기 실패 ({String(t.input.label ?? '')}): {t.error ?? ''}
          </div>
        ),
      )}
      {!rows ? (
        <Empty>시안을 불러오고 있어요</Empty>
      ) : rows.length === 0 ? (
        <Empty>아직 3D 시안이 없어요. 상담하면서 손님 집 평면을 잡고 마감재를 입혀 보여 주세요. 고른 마감재는 견적 줄로 바로 넣을 수 있어요.</Empty>
      ) : (
        <DesignCards rows={rows} onCopy={canWrite ? (r) => void create({ copyFrom: r.id }) : undefined} onRemove={canWrite ? remove : undefined} />
      )}
    </div>
  );
}
