import type { Metadata } from 'next';
import { read } from '@/api';

import '../../client.css';
import { Icon } from '@the-besir/ui';
import { ReportBox, type Report } from './report';
import '@the-besir/ui/styles/lk-team.css';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: '일정 모아보기 · 엘케이빌더',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

/**
 * 협력팀 일정 모아보기 (로그인 없음). 팀 관리 > 협력팀의 '일정 모아보기 링크'로 들어온다.
 * 그 팀이 태그된 일정만 보인다 — 금액 · 고객 연락처 · 출입번호는 서버가 아예 주지 않는다.
 * 일정이 바뀌면 같은 주소에 바로 반영된다. 공정마다 작업 완료 · 사진 · 메모를 보낼 수 있다(가입 없이 이름만).
 */

interface Task {
  id: string;
  projectId: string;
  project: string;
  address: string;
  color: { bg: string; fg: string };
  trade: string;
  name: string;
  startDate: string;
  endDate: string;
  startTime: string | null;
  done: boolean;
  confirmed: boolean;
  tentative: boolean;
  memo: string | null;
  callName: string | null;
  callPhone: string | null;
  /** 이 팀이 보낸 보고 (최근 5개) */
  reports?: Report[];
}
interface View {
  vendor: { name: string; trades: string[] };
  company: { name: string; phone: string };
  today: string;
  tasks: Task[];
}

const load = (token: string) => read<View>(`team/vendor-view/${encodeURIComponent(token)}`);

const WD = ['일', '월', '화', '수', '목', '금', '토'];
const day = (v: string) => {
  const d = new Date(`${v}T00:00:00Z`);
  return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일 (${WD[d.getUTCDay()]})`;
};
const plus = (v: string, n: number) => new Date(Date.parse(`${v}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const telText = (p: string) => (p.length === 11 ? `${p.slice(0, 3)}-${p.slice(3, 7)}-${p.slice(7)}` : p);

export default async function VendorViewPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const d = await load(token);
  if (!d) {
    return (
      <main className="lk-vv cl">
        <div className="lk-vv-head">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="logo" src={'/logo/square'} alt="엘케이빌더" />
          <h1>링크를 열 수 없어요</h1>
          <p>주소가 바뀌었거나 닫혔어요. 담당자에게 새 주소를 받아 주세요.</p>
        </div>
      </main>
    );
  }
  const { today } = d;
  const weekEnd = plus(today, 6);
  const now = d.tasks.filter((t) => t.startDate <= today && t.endDate >= today);
  const next = d.tasks.filter((t) => t.startDate > today);
  const past = d.tasks.filter((t) => t.endDate < today).reverse();
  const days = [...new Set(next.map((t) => t.startDate))];

  return (
    <main className="lk-vv cl">
      <header className="lk-vv-head">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="logo" src={'/logo/square'} alt="엘케이빌더" />
        <div>
          <h1>{d.vendor.name} 일정</h1>
          <p>
            {d.company.name}에서 맡기신 일정만 모았어요. 일정이 바뀌면 이 주소에 바로 반영돼요. 작업을 마치면 일정마다 &lsquo;작업 완료 보고&rsquo;로 알려 주세요.
          </p>
        </div>
        <dl className="lk-vv-sum">
          <div>
            <dt>오늘</dt>
            <dd>{now.length}건</dd>
          </div>
          <div>
            <dt>이번 7일</dt>
            <dd>{next.filter((t) => t.startDate <= weekEnd).length}건</dd>
          </div>
          <div>
            <dt>그 뒤</dt>
            <dd>{next.filter((t) => t.startDate > weekEnd).length}건</dd>
          </div>
        </dl>
      </header>

      <section className="lk-vv-sec">
        <h2>
          오늘 <span>{day(today)}</span>
        </h2>
        {now.length ? now.map((t) => <TaskCard key={t.id} t={t} today={today} token={token} />) : <div className="lk-vv-none">오늘 잡힌 일정은 없어요.</div>}
      </section>

      <section className="lk-vv-sec">
        <h2>
          다가오는 일정 <span>{next.length}건</span>
        </h2>
        {next.length === 0 && <div className="lk-vv-none">아직 잡힌 일정이 없어요. 일정이 생기면 여기에 보여요.</div>}
        {days.map((dt) => (
          <div key={dt} className="lk-vv-sec">
            <div className="lk-vv-day">
              {day(dt)}
              {dt === plus(today, 1) && <span className="today">내일</span>}
            </div>
            {next
              .filter((t) => t.startDate === dt)
              .map((t) => (
                <TaskCard key={t.id} t={t} today={today} token={token} />
              ))}
          </div>
        ))}
      </section>

      {past.length > 0 && (
        <section className="lk-vv-sec">
          <h2>
            지난 7일 <span>{past.length}건</span>
          </h2>
          {past.map((t) => (
            <TaskCard key={t.id} t={t} today={today} token={token} />
          ))}
        </section>
      )}

      <p className="lk-vv-foot">
        이 주소를 아는 사람은 누구나 볼 수 있어요. 다른 사람에게 넘기지 말아 주세요.
        {d.company.phone ? ` 문의 ${d.company.name} ${telText(d.company.phone.replace(/\D/g, ''))}` : ''}
      </p>
    </main>
  );
}

function TaskCard({ t, today, token }: { t: Task; today: string; token: string }) {
  const range = t.startDate === t.endDate ? day(t.startDate) : `${day(t.startDate)} ~ ${day(t.endDate)}`;
  const left = Math.round((Date.parse(t.endDate) - Date.parse(today)) / 86_400_000);
  return (
    <article className={`lk-vv-task ${t.done ? 'done' : ''}`}>
      <div className="top">
        <span className="site" style={{ background: t.color.bg, color: t.color.fg }}>
          {t.project}
        </span>
        <span className="tag">{t.trade}</span>
        {t.done ? <span className="tag grn">완료</span> : t.tentative ? <span className="tag yel">미정</span> : t.confirmed ? <span className="tag acc">확정</span> : null}
        {t.startTime && <span className="time">{t.startTime} 시작</span>}
      </div>
      <h3>{t.name}</h3>
      <div className="meta">
        <span>
          <b>{range}</b>
          {t.startDate <= today && t.endDate >= today && t.startDate !== t.endDate && !t.done ? <span className="nb"> · {left > 0 ? `${left}일 남음` : '오늘까지'}</span> : null}
        </span>
        {t.address && <span>{t.address}</span>}
      </div>
      {t.memo && <div className="memo">{t.memo}</div>}
      {(t.callPhone || t.address) && (
        <div className="acts">
          {t.callPhone && (
            <a href={`tel:${t.callPhone.replace(/\D/g, '')}`}>
              <Icon name="tel" size={18} />
              {t.callName ? `${t.callName}에게 전화` : '전화하기'}
            </a>
          )}
          {t.address && (
            <a href={`https://map.kakao.com/?q=${encodeURIComponent(t.address)}`} target="_blank" rel="noreferrer noopener">
              <Icon name="map" size={18} />
              지도에서 보기
            </a>
          )}
        </div>
      )}
      <ReportBox token={token} taskId={t.id} done={t.done} reports={t.reports ?? []} />
    </article>
  );
}
