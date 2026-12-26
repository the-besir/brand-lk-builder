'use client';
import { useEffect, useState } from 'react';
import { OFFICE_ALARMS, OFFICE_ALARM_KEYS } from '@the-besir/shared';
import { toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';

/** 현장 일정 하나에 거는 미리 알림. 고르면 바로 저장된다 */
export function TaskAlarm({ id }: { id: string }) {
  const [alarm, set] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    api<{ alarm: string | null }>('home/task-alarm/' + id)
      .then((r) => live && set(r.alarm))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [id]);
  return (
    <label data-guard-skip>
      미리 알림
      <select
        value={alarm ?? ''}
        onChange={async (e) => {
          const next = e.target.value || null;
          const was = alarm;
          set(next);
          try {
            await api('home/task-alarm/' + id, { method: 'PATCH', body: { alarm: next } });
            toast(next ? '현장 담당자와 배정된 사람에게 미리 알려요.' : '미리 알림을 껐어요.');
          } catch (err) {
            set(was);
            toast((err as Error).message);
          }
        }}
      >
        <option value="">없음</option>
        {OFFICE_ALARM_KEYS.map((k) => (
          <option key={k} value={k}>
            {OFFICE_ALARMS[k]}
          </option>
        ))}
      </select>
      <span className="lk-tt">시작 시간이 없으면 오전 9시에 시작하는 것으로 봐요.</span>
    </label>
  );
}
