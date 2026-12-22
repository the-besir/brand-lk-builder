'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { PROJECT_STATUS, type ProjectStatusKey } from '@the-besir/shared';
import { Card, Empty, toast } from '@the-besir/ui';
import { api, useMe } from '@the-besir/web/client';
import { MessageModal } from '@/components/message';
import { tradeColor } from '@/components/schedule-tab';
import { PROJECT_TONE, addDay, dayDiff, md, today, type Task } from '@/components/interior';

interface Board {
  from: string;
  to: string;
  projects: {
    id: string;
    name: string;
    status: ProjectStatusKey;
    startDate: string | null;
    endDate: string | null;
    manager: { name: string } | null;
    tasks: Task[];
  }[];
}

const WEEKS = 8;

/** 이번 주 월요일 */
function monday(v: string) {
  const d = new Date(`${v}T00:00:00Z`).getUTCDay();
  return addDay(v, -((d + 6) % 7));
}

/**
 * 공정 일정표: 진행 현장(계약 · 착공 · 시공중) 전체를 8주 간트로. 현장마다 한 줄에 공정 막대를 겹쳐 보여 준다.
 * 날짜를 고치는 건 현장 상세 → 공정표에서.
 */
export default function SchedPage() {
  const [from, setFrom] = useState(() => monday(today()));
  const to = addDay(from, WEEKS * 7 - 1);
  const [b, setB] = useState<Board | null>(null);
  const [vendor, setVendor] = useState('');
  const { me } = useMe();
  const canWrite = me?.access.sched === 'WRITE';

  useEffect(() => {
    setB(null);
    api<Board>(`schedule?from=${from}&to=${to}`)
      .then(setB)
      .catch((e: Error) => toast(e.message));
  }, [from, to]);

  const days = WEEKS * 7;
  const now = today();
  const nowPct = now >= from && now <= to ? (dayDiff(from, now) / days) * 100 : null;
  const weeks = Array.from({ length: WEEKS }, (_, i) => addDay(from, i * 7));

  /** 오늘 · 이번 주 공정 (업체에 공유할 목록) */
  const thisWeek = useMemo(() => {
    if (!b) return [];
    const ws = monday(now);
    const we = addDay(ws, 6);
    return b.projects
      .flatMap((p) => p.tasks.map((t) => ({ ...t, project: p.name, projectId: p.id })))
      .filter((t) => t.startDate.slice(0, 10) <= we && t.endDate.slice(0, 10) >= ws)
      .filter((t) => !vendor || (t.vendor ?? '').includes(vendor))
      .sort((a, c) => a.startDate.localeCompare(c.startDate));
  }, [b, now, vendor]);

  return (
    <div className="col" style={{ gap: 14 }}>
      <div className="row" style={{ gap: 8 }}>
        <button className="btn sm" onClick={() => setFrom(addDay(from, -28))}>
          ‹ 4주
        </button>
        <button className="btn sm ghost" onClick={() => setFrom(monday(today()))}>
          이번 주
        </button>
        <button className="btn sm" onClick={() => setFrom(addDay(from, 28))}>
          4주 ›
        </button>
        <span className="sm b">
          {md(from)} ~ {md(to)}
        </span>
      </div>

      <Card>
        {!b ? (
          <Empty>불러오는 중…</Empty>
        ) : b.projects.length === 0 ? (
          <Empty>진행 중인 현장이 없어요.</Empty>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <div style={{ minWidth: 900 }}>
              <div className="row xs mut" style={{ marginLeft: 220, position: 'relative', height: 18 }}>
                {weeks.map((w, i) => (
                  <span key={w} style={{ position: 'absolute', left: `${((i * 7) / days) * 100}%` }}>
                    {md(w)}
                  </span>
                ))}
              </div>
              {b.projects.map((p) => (
                <div key={p.id} className="row" style={{ gap: 0, borderTop: '1px solid var(--line)', padding: '8px 0', alignItems: 'center' }}>
                  <div style={{ width: 220, paddingRight: 10 }}>
                    <Link href={`/proj/${p.id}`} className="b sm">
                      {p.name}
                    </Link>
                    <div className="xs mut">
                      <span className={`tag ${PROJECT_TONE[p.status]}`} style={{ marginRight: 4 }}>
                        {PROJECT_STATUS[p.status]}
                      </span>
                      {p.manager?.name ?? ''}
                    </div>
                  </div>
                  <div className="grow" style={{ position: 'relative', height: Math.max(22, Math.min(p.tasks.length, 4) * 9 + 8), background: 'var(--bg3)', borderRadius: 6 }}>
                    {weeks.map((w, i) => (
                      <div key={w} style={{ position: 'absolute', left: `${((i * 7) / days) * 100}%`, top: 0, bottom: 0, width: 1, background: 'var(--line)' }} />
                    ))}
                    {nowPct !== null && <div style={{ position: 'absolute', left: `${nowPct}%`, top: -2, bottom: -2, width: 2, background: 'var(--red)', opacity: 0.6 }} />}
                    {p.tasks.length === 0 && <span className="xs mut" style={{ position: 'absolute', left: 8, top: 3 }}>공정표 없음</span>}
                    {p.tasks.map((t, i) => {
                      const s = t.startDate.slice(0, 10) < from ? from : t.startDate.slice(0, 10);
                      const e = t.endDate.slice(0, 10) > to ? to : t.endDate.slice(0, 10);
                      const late = !t.done && t.endDate.slice(0, 10) < now;
                      return (
                        <div
                          key={t.id}
                          title={`${t.name} ${md(t.startDate)} ~ ${md(t.endDate)}${t.vendor ? ` · ${t.vendor}` : ''}${t.done ? ' (완료)' : ''}`}
                          style={{
                            position: 'absolute',
                            left: `${(dayDiff(from, s) / days) * 100}%`,
                            width: `${Math.max(((dayDiff(s, e) + 1) / days) * 100, 0.8)}%`,
                            top: 4 + (i % 4) * 9,
                            height: 7,
                            borderRadius: 3,
                            background: late ? 'var(--red)' : tradeColor(t.trade),
                            opacity: t.done ? 0.4 : 1,
                          }}
                        />
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </Card>

      <Card
        title="이번 주 공정"
        right={<input value={vendor} onChange={(e) => setVendor(e.target.value)} placeholder="업체로 거르기" style={{ width: 160 }} />}
      >
        {thisWeek.length === 0 ? (
          <Empty>이번 주에 잡힌 공정이 없어요.</Empty>
        ) : (
          <table>
            <thead>
              <tr>
                <th>기간</th>
                <th>현장</th>
                <th>공정</th>
                <th>업체</th>
              </tr>
            </thead>
            <tbody>
              {thisWeek.map((t) => (
                <tr key={t.id} style={{ opacity: t.done ? 0.5 : 1 }}>
                  <td>
                    {md(t.startDate)} ~ {md(t.endDate)}
                  </td>
                  <td>
                    <Link href={`/proj/${t.projectId}`}>{t.project}</Link>
                  </td>
                  <td>
                    {t.name}
                    {t.done && <span className="tag grn" style={{ marginLeft: 6 }}>완료</span>}
                  </td>
                  <td>{t.vendor ?? <span className="mut">–</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      {canWrite && <VendorShare />}
      <div className="xs mut">날짜를 고치거나 공정을 더하는 건 현장 관리 → 현장 → 공정표 탭에서 해요.</div>
    </div>
  );
}

interface UpcomingVendor {
  vendorId: string;
  name: string;
  trade: string;
  hasPhone: boolean;
  tasks: number;
  first: string;
  lastSentAt: string | null;
}

/** 앞으로 2주 안에 공정이 있는 협력업체(공정표 업체 칸이 협력업체와 이어진 것만)에 일정 문자 */
function VendorShare() {
  const [d, setD] = useState<{ ready: boolean; vendors: UpcomingVendor[] } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const load = () =>
    api<{ ready: boolean; vendors: UpcomingVendor[] }>('messages/vendors')
      .then(setD)
      .catch((e: Error) => toast(e.message));
  useEffect(() => {
    void load();
  }, []);
  return (
    <Card title="업체에 2주 공정 보내기" right={<span className="sm">{d && !d.ready ? '솔라피 연결 전 · 복사해서 직접 보내요' : '승인함을 거쳐 문자로'}</span>}>
      {!d ? null : d.vendors.length === 0 ? (
        <Empty>앞으로 2주 안에 공정이 있는 협력업체가 없어요. 공정표 업체 칸 이름이 협력업체 이름과 같아야 이어져요.</Empty>
      ) : (
        <table>
          <thead>
            <tr>
              <th>업체</th>
              <th>공종</th>
              <th className="r">공정</th>
              <th>첫 공정</th>
              <th>마지막 안내</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {d.vendors.map((v) => (
              <tr key={v.vendorId}>
                <td>
                  {v.name}
                  {!v.hasPhone && <span className="tag red" style={{ marginLeft: 6 }}>번호 없음</span>}
                </td>
                <td>{v.trade}</td>
                <td className="r">{v.tasks}건</td>
                <td>{md(v.first)}</td>
                <td>{v.lastSentAt ? md(v.lastSentAt.slice(0, 10)) : <span className="mut">–</span>}</td>
                <td style={{ textAlign: 'right' }}>
                  <button className="btn sm ghost" onClick={() => setOpen(v.vendorId)}>
                    문자
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {open && (
        <MessageModal
          kind="vendor.schedule"
          refId={open}
          onClose={() => {
            setOpen(null);
            void load();
          }}
        />
      )}
    </Card>
  );
}
