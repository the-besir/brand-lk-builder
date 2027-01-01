'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Fragment, useCallback, useEffect, useReducer, useState } from 'react';
import {
  ALERT_GROUPS,
  alertKindLabel,
  type AlertDetail,
  type AlertGroupKey,
} from '@the-besir/shared';
import { Icon, toast } from '@the-besir/ui';
import { api, useMe } from '@the-besir/web/client';
import { TimeInput } from './date-field';
import { Modal, ago } from './projx-kit';

/** 알림: 종 배지(왼쪽 메뉴 · 휴대폰 위 줄)와 알림 화면(/notifications), 알림 설정 창 */

interface Alert {
  id: string;
  kind: string;
  title: string;
  body: string | null;
  readAt: string | null;
  link: string | null;
  createdAt: string;
}
interface Summary {
  unread: number;
  mentions: number;
  rooms: { id: string; link: string; name: string; unread: number }[];
}
interface Prefs {
  off: string[];
  detail: AlertDetail;
}

/* 종이 두 군데(PC · 휴대폰)에 있어도 한 번만 부른다 */
const store: { rows: Alert[] | null; chat: Summary | null; failed: boolean } = {
  rows: null,
  chat: null,
  failed: false,
};
const subs = new Set<() => void>();
const tell = () => subs.forEach((f) => f());
let chatOn = false;
async function load() {
  if (document.hidden) return;
  await Promise.all([
    api<Alert[]>('notifications')
      .then((r) => {
        // 예전에 쌓인 '손님님' 같은 제목도 바로잡아 보여 줘요
        store.rows = r.map((x) => ({ ...x, title: x.title.replace(/님님/g, '님'), body: x.body?.replace(/님님/g, '님') ?? x.body }));
        store.failed = false;
      })
      .catch(() => {
        store.failed = true;
      }),
    chatOn
      ? api<Summary>('chat/summary')
          .then((r) => {
            store.chat = r;
          })
          .catch(() => {
            store.chat = null;
          })
      : null,
  ]);
  tell();
}
let timer: ReturnType<typeof setInterval> | undefined;
function useAlerts() {
  const { me } = useMe();
  const [, draw] = useReducer((x: number) => x + 1, 0);
  const access = me?.access.chat;
  useEffect(() => {
    if (!me) return;
    chatOn = !!access && access !== 'NONE';
    subs.add(draw);
    if (subs.size === 1) {
      void load();
      timer = setInterval(() => void load(), 45000);
      document.addEventListener('visibilitychange', load);
    }
    return () => {
      subs.delete(draw);
      if (!subs.size) {
        clearInterval(timer);
        document.removeEventListener('visibilitychange', load);
      }
    };
  }, [me, access]);
  // 채팅 새 글은 채팅방 합계로 세니 알림 쪽에서는 뺀다 (두 번 더하지 않게)
  const own =
    store.rows?.filter(
      (r) => !r.readAt && !(store.chat && r.kind === 'chat.message'),
    ).length ?? 0;
  return { ...store, own, total: own + (store.chat?.unread ?? 0) };
}

async function markRead(id?: string) {
  try {
    await api('notifications/read', {
      method: 'POST',
      body: id ? { ids: [id] } : {},
    });
    const at = new Date().toISOString();
    store.rows =
      store.rows?.map((r) => (!id || r.id === id ? { ...r, readAt: at } : r)) ??
      null;
    tell();
  } catch (e) {
    toast((e as Error).message);
  }
}

export function AlertBell() {
  const { total } = useAlerts();
  const say = total ? `읽지 않은 알림 ${total}개` : '알림';
  return (
    <Link href="/notifications" className="lk-bell" aria-label={say} title={say}>
      <Icon name="bell" size={20} />
      {total > 0 && <i>{total > 99 ? '99+' : total}</i>}
    </Link>
  );
}

export function AlertsPage() {
  const { rows, chat, failed, own } = useAlerts();
  const router = useRouter();
  const [only, setOnly] = useState(false);
  const [kind, setKind] = useState('');
  const [setting, setSetting] = useState(false);
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  useEffect(() => {
    api<Prefs>('notifications/preferences')
      .then(setPrefs)
      .catch((e: Error) => toast(e.message));
  }, []);
  const save = useCallback(async (body: { off?: string[]; detail?: Partial<AlertDetail> }) => {
    try {
      setPrefs(await api<Prefs>('notifications/preferences', { method: 'PUT', body }));
    } catch (e) {
      toast((e as Error).message);
    }
  }, []);

  const remove = async (id: string) => {
    try {
      await api('notifications/' + id, { method: 'DELETE' });
      store.rows = store.rows?.filter((x) => x.id !== id) ?? null;
      tell();
    } catch (e) {
      toast((e as Error).message);
    }
  };
  const phone = async () => {
    const can = 'Notification' in window && (await Notification.requestPermission().catch(() => 'denied')) === 'granted';
    if (can) {
      try {
        new Notification('엘케이빌더 알림', { body: '이렇게 도착해요. (예시)' });
      } catch {
        // 휴대폰 브라우저는 여기서 바로 띄우지 못한다
      }
    }
    await save({ detail: { phone: 'ON' } });
    toast('받기로 해 두었어요. 실제 휴대폰 발송은 앱을 연결한 뒤 시작돼요.');
  };

  const kinds = [...new Set((rows ?? []).map((r) => alertKindLabel(r.kind)))];
  const list = (rows ?? []).filter((r) => (!only || !r.readAt) && (!kind || alertKindLabel(r.kind) === kind));
  const invite = prefs?.detail.phone === 'ASK' && (
    <div className="lk-al-ask">
      <Icon name="phone" size={20} />
      <b className="grow">새 알림을 휴대폰으로도 받아 볼까요?</b>
      <button className="btn sm on" onClick={() => void phone()}>
        받기
      </button>
      <button className="btn sm ghost" onClick={() => void save({ detail: { phone: 'LATER' } })}>
        나중에
      </button>
    </div>
  );
  return (
    <div className="lk-al">
      <div className="lk-bar">
        <div className="seg" role="group" aria-label="읽음 여부">
          <button className={only ? '' : 'on'} aria-pressed={!only} onClick={() => setOnly(false)}>
            전체
          </button>
          <button className={only ? 'on' : ''} aria-pressed={only} onClick={() => setOnly(true)}>
            안 읽음
          </button>
        </div>
        <select aria-label="알림 종류" value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="">모든 종류</option>
          {kinds.map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
        <span className="grow" />
        <button className="btn" onClick={() => setSetting(true)}>
          알림 설정
        </button>
        <button className="btn" disabled={!own} onClick={() => void markRead()}>
          모두 읽음{own ? ` (${own})` : ''}
        </button>
      </div>

      {!!chat?.unread && (
        <section className="lk-al-chat">
          <Link href="/chat">
            <Icon name="chat" size={18} />
            <b className="grow">안 읽은 대화 {chat.unread}</b>
            {!!chat.mentions && <span>나를 부른 말 {chat.mentions}</span>}
            <Icon name="chevR" size={16} />
          </Link>
          {chat.rooms.map((r) => (
            <Link key={r.id} href={r.link}>
              <span className="grow">{r.name}</span>
              <span>{r.unread}</span>
            </Link>
          ))}
        </section>
      )}

      {!rows ? (
        <p className="empty">{failed ? '알림을 가져오지 못했어요. 잠시 뒤 다시 열어 주세요.' : '불러오는 중'}</p>
      ) : (
        <>
          {!list.length && <p className="empty">{only || kind ? '조건에 맞는 알림이 없어요.' : '아직 온 알림이 없어요.'}</p>}
          <ul className="lk-al-list">
            {list.map((r, i) => (
              <Fragment key={r.id}>
                <li className={r.readAt ? '' : 'new'}>
                  <button
                    type="button"
                    className="go"
                    onClick={() => {
                      if (!r.readAt) void markRead(r.id);
                      if (r.link && /^\/[a-z0-9]?/i.test(r.link) && !r.link.startsWith('//')) router.push(r.link);
                    }}
                  >
                    <b>
                      {r.title}
                      {!r.readAt && <i aria-label="읽지 않음" />}
                    </b>
                    {r.body && <span className="body">{r.body}</span>}
                    <small title={new Date(r.createdAt).toLocaleString('ko-KR')}>
                      {alertKindLabel(r.kind)} · {ago(r.createdAt)}
                    </small>
                  </button>
                  <button type="button" className="del" aria-label={`${r.title} 알림 지우기`} onClick={() => void remove(r.id)}>
                    <Icon name="x" size={16} />
                  </button>
                </li>
                {i === 0 && invite && <li className="ask">{invite}</li>}
              </Fragment>
            ))}
          </ul>
        </>
      )}
      {setting && prefs && <AlertSettings prefs={prefs} save={save} onClose={() => setSetting(false)} />}
    </div>
  );
}

function AlertSettings({ prefs, save, onClose }: { prefs: Prefs; save: (b: { off?: string[]; detail?: Partial<AlertDetail> }) => Promise<void>; onClose: () => void }) {
  const [open, setOpen] = useState<AlertGroupKey | null>(null);
  const { off, detail } = prefs;
  const on = (k: string) => !off.includes(k);
  const short = (k: AlertGroupKey) => detail.short.includes(k);
  const sub = (k: AlertGroupKey) =>
    [
      k === 'brief' ? `평일 ${detail.briefTime}` : k === 'due' ? '아침 브리핑에 함께' : k === 'schedule' ? (detail.scheduleWhen === 'NOW' ? '바로' : '아침에 모아서') : k === 'office' || k === 'site' ? '걸어 둔 시각에' : '바로',
      k !== 'due' && (short(k) ? '짧게' : '길게'),
    ]
      .filter(Boolean)
      .join(' · ');
  const heads = [...new Set(ALERT_GROUPS.map((g) => g.head))];
  return (
    <Modal title="알림 설정" onClose={onClose} className="lk-al-set">
      <p className="sm mut">내 모든 기기에 똑같이 적용돼요. 끈 알림은 알림함에도 쌓이지 않아요.</p>
      {heads.map((head) => (
        <section key={head} data-guard-skip>
          <h3 className="lk-sec">{head}</h3>
          {ALERT_GROUPS.filter((g) => g.head === head).map((g) => (
            <div key={g.key} className="it">
              <div className="row">
                <button type="button" className="nm" aria-expanded={open === g.key} disabled={g.key === 'due'} onClick={() => setOpen(open === g.key ? null : g.key)}>
                  <b>{g.label}</b>
                  <span>{g.desc}</span>
                  <em>
                    {sub(g.key)}
                    {g.key !== 'due' && <Icon name="chevD" size={14} />}
                  </em>
                </button>
                <button type="button" role="switch" aria-checked={on(g.key)} aria-label={`${g.label} 켜고 끄기`} className={`lk-sw ${on(g.key) ? 'on' : ''}`} onClick={() => void save({ off: on(g.key) ? [...off, g.key] : off.filter((x) => x !== g.key) })} />
              </div>
              {open === g.key && (
                <div className="more">
                  {g.key === 'brief' && (
                    <label>
                      받는 시각
                      <TimeInput value={detail.briefTime} aria-label="아침 브리핑 시각" onChange={(e) => e.target.value && void save({ detail: { briefTime: e.target.value } })} />
                    </label>
                  )}
                  {g.key === 'schedule' && (
                    <div className="seg" role="group" aria-label="받는 때">
                      <button className={detail.scheduleWhen === 'NOW' ? 'on' : ''} onClick={() => void save({ detail: { scheduleWhen: 'NOW' } })}>
                        바로
                      </button>
                      <button className={detail.scheduleWhen === 'MORNING' ? 'on' : ''} onClick={() => void save({ detail: { scheduleWhen: 'MORNING' } })}>
                        아침에 모아서
                      </button>
                    </div>
                  )}
                  <div className="seg" role="group" aria-label="글 길이">
                    <button className={short(g.key) ? 'on' : ''} onClick={() => !short(g.key) && void save({ detail: { short: [...detail.short, g.key] } })}>
                      짧게
                    </button>
                    <button className={short(g.key) ? '' : 'on'} onClick={() => void save({ detail: { short: detail.short.filter((x) => x !== g.key) } })}>
                      길게
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </section>
      ))}
      <div className="it">
        <div className="row">
          <span className="nm">
            <b>결제 · 계정 · 계약</b>
            <span>놓치면 안 되는 알림이라 끌 수 없어요.</span>
          </span>
          <span className="sm mut">늘 켜짐</span>
        </div>
      </div>
      <div className="it">
        <div className="row">
          <span className="nm">
            <b>휴대폰으로 받기</b>
            <span>실제 발송은 앱을 연결한 뒤 시작돼요.</span>
          </span>
          <button type="button" role="switch" aria-checked={detail.phone === 'ON'} aria-label="휴대폰으로 받기" className={`lk-sw ${detail.phone === 'ON' ? 'on' : ''}`} onClick={() => void save({ detail: { phone: detail.phone === 'ON' ? 'LATER' : 'ON' } })} />
        </div>
      </div>
      <p className="sm mut">대화 알림은 채팅방마다 따로 꺼요.</p>
    </Modal>
  );
}
