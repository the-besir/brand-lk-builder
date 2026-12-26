'use client';
import { useEffect, useState } from 'react';
import { api, useMe } from '@the-besir/web/client';
import { Icon, toast } from '@the-besir/ui';
import { Modal, ago } from './projx-kit';

/** 활동 현황(점을 누를 때마다 다음 문장)과 화면 오른쪽 아래에 떠 있는 피드백 버튼 */

type Post = {
  id: string;
  title: string;
  content: string;
  mine: boolean;
  shared: boolean;
  at: string;
  liked: boolean;
  count: number;
};
const canDash = (me: ReturnType<typeof useMe>['me']) =>
  !!me && (me.access.dash ?? 'NONE') !== 'NONE';

export function PulseDot() {
  const { me } = useMe();
  const [lines, set] = useState<string[]>([]);
  const [at, move] = useState(-1);
  useEffect(() => {
    if (at < 0) return;
    const t = setTimeout(() => move(-1), 6000);
    return () => clearTimeout(t);
  }, [at]);
  if (!canDash(me)) return null;
  const next = async () => {
    // 한 바퀴를 돌면 새로 센다
    if (at >= 0 && at < lines.length - 1) return move(at + 1);
    try {
      const p = await api<{ tasks: number; active: number; projects: number }>(
        'home/pulse',
      );
      set([
        `오늘 움직이는 일정이 ${p.active}건 있어요`,
        `함께 보고 있는 프로젝트는 ${p.projects}곳이에요`,
        `지금까지 등록한 일정은 ${p.tasks}건이에요`,
      ]);
      move(0);
    } catch (e) {
      toast((e as Error).message);
    }
  };
  return (
    <span className="lk-pulse">
      <button type="button" onClick={() => void next()} aria-label="활동 현황" title="활동 현황">
        <i />
      </button>
      {at >= 0 && (
        <span className="say" role="status">
          {lines[at]}
        </span>
      )}
    </span>
  );
}

export function FeedbackButton() {
  const { me } = useMe();
  const [open, show] = useState(false);
  if (!canDash(me)) return null;
  return (
    <>
      <button type="button" className="lk-fb" onClick={() => show(true)}>
        <Icon name="chat" size={18} />
        피드백
      </button>
      {open && <FeedbackDialog onClose={() => show(false)} />}
    </>
  );
}

export function FeedbackDialog({ onClose }: { onClose: () => void }) {
  const [rows, list] = useState<Post[]>([]);
  const [busy, lock] = useState(false);
  const [title, name] = useState('');
  const [content, edit] = useState('');
  const [shared, publish] = useState(false);
  const load = () =>
    api<Post[]>('home/feedback')
      .then(list)
      .catch((e: Error) => toast(e.message));
  useEffect(() => void load(), []);
  const send = async () => {
    lock(true);
    try {
      await api('home/feedback', {
        method: 'POST',
        body: { title, content, shared },
      });
      name('');
      edit('');
      publish(false);
      await load();
      toast('등록했어요.');
    } catch (e) {
      toast((e as Error).message);
    }
    lock(false);
  };
  const like = async (r: Post) => {
    try {
      await api('home/feedback/' + r.id, {
        method: 'PATCH',
        body: { checked: !r.liked },
      });
      await load();
    } catch (e) {
      toast((e as Error).message);
    }
  };
  return (
    <Modal
      title="피드백"
      onClose={onClose}
      foot={
        <button className="btn acc" disabled={busy || !title.trim() || !content.trim()} onClick={() => void send()}>
          피드백 등록
        </button>
      }
    >
      <div className="fg">
        <div>
          <label htmlFor="lk-fb-t">제목</label>
          <input id="lk-fb-t" value={title} onChange={(e) => name(e.target.value)} maxLength={80} />
        </div>
        <div>
          <label htmlFor="lk-fb-c">내용</label>
          <textarea id="lk-fb-c" rows={4} maxLength={2000} placeholder="불편했던 점이나 바라는 점을 알려 주세요." value={content} onChange={(e) => edit(e.target.value)} />
        </div>
        <div>
          <label htmlFor="lk-fb-s">누가 볼 수 있나요</label>
          <select id="lk-fb-s" value={String(shared)} onChange={(e) => publish(e.target.value === 'true')}>
            <option value="false">비공개 · 나와 관리자만</option>
            <option value="true">공개 · 홈을 볼 수 있는 구성원</option>
          </select>
        </div>
      </div>
      {rows.map((r) => (
        <article key={r.id} className="lk-fb-it">
          <span className="sm mut">
            {r.mine ? '내 글' : '구성원'} · {r.shared ? '공개' : '비공개'} · {ago(r.at)}
          </span>
          <b>{r.title}</b>
          <p>{r.content}</p>
          {r.shared && (
            <button className={`btn sm ${r.liked ? 'on' : ''}`} aria-pressed={r.liked} data-guard-skip onClick={() => void like(r)}>
              공감 {r.count}
            </button>
          )}
        </article>
      ))}
    </Modal>
  );
}
