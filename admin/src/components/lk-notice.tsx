'use client';
import { useEffect, useState } from 'react';
import type { Notice } from '@the-besir/shared';
import { Icon, toast } from '@the-besir/ui';
import { api, useMe } from '@the-besir/web/client';
import { DateInput } from './date-field';
import { Confirm, Modal, ymd } from './projx-kit';

/** 공지: 모든 화면 맨 위 띠 · 본문 창 · (대표) 공지 관리 창 */

const CHANGED = 'lk-notice';
const isAdmin = (kind?: string) => kind === 'ADMIN' || kind === 'OPERATOR';

export function NoticeBand() {
  const { me } = useMe();
  const [n, setN] = useState<Notice | null>(null);
  const [open, setOpen] = useState(false);
  const [manage, setManage] = useState(false);
  useEffect(() => {
    if (!me) return;
    const load = () =>
      api<{ notice: Notice | null }>('home/notice')
        .then((r) => setN(r.notice))
        .catch(() => undefined);
    void load();
    window.addEventListener(CHANGED, load);
    return () => window.removeEventListener(CHANGED, load);
  }, [me]);
  const dismiss = async () => {
    if (!n) return;
    try {
      const r = await api<{ notice: Notice | null }>(`home/notice/${n.id}/dismiss`, { method: 'POST' });
      setN(r.notice);
      setOpen(false);
    } catch (e) {
      toast((e as Error).message);
    }
  };
  return (
    <>
      {n && (
        <div className="lk-notice" role="region" aria-label="공지">
          <Icon name="notice" size={18} />
          <button type="button" className="t" onClick={() => setOpen(true)}>
            {n.title}
          </button>
          <button type="button" className="v" onClick={() => setOpen(true)}>
            보러가기
            <Icon name="chevR" size={14} />
          </button>
          <button type="button" className="x" aria-label="이 공지 다시 보지 않기" title="다시 보지 않기" onClick={() => void dismiss()}>
            <Icon name="x" size={16} />
          </button>
        </div>
      )}
      {open && n && (
        <Modal
          title={n.title}
          onClose={() => setOpen(false)}
          foot={
            <>
              {isAdmin(me?.user.kind) && (
                <button
                  className="btn ghost"
                  onClick={() => {
                    setOpen(false);
                    setManage(true);
                  }}
                >
                  공지 관리
                </button>
              )}
              <button className="btn" onClick={() => void dismiss()}>
                다시 보지 않기
              </button>
            </>
          }
        >
          <p className="sm mut">{ymd(n.at)}</p>
          <p className="lk-notice-body">{n.body || '자세한 내용은 아직 없어요.'}</p>
        </Modal>
      )}
      {manage && <NoticeManager onClose={() => setManage(false)} />}
    </>
  );
}

type Draft = Omit<Notice, 'id' | 'at'> & { id: string | null };
const EMPTY: Draft = { id: null, title: '', body: '', startsOn: null, endsOn: null, active: true };

export function NoticeManager({ onClose }: { onClose: () => void }) {
  const [rows, setRows] = useState<Notice[] | null>(null);
  const [edit, setEdit] = useState<Draft | null>(null);
  const [del, setDel] = useState<Notice | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api<Notice[]>('home/notices')
      .then(setRows)
      .catch((e: Error) => toast(e.message));
  }, []);
  const put = (r: Notice[]) => {
    setRows(r);
    window.dispatchEvent(new Event(CHANGED));
  };
  const save = async () => {
    if (!edit) return;
    setBusy(true);
    try {
      const { id, title, body, startsOn, endsOn, active } = edit;
      put(await api<Notice[]>(id ? `home/notices/${id}` : 'home/notices', { method: id ? 'PATCH' : 'POST', body: { title, body, startsOn, endsOn, active } }));
      toast(id ? '공지를 고쳤어요.' : '공지를 올렸어요.');
      setEdit(null);
    } catch (e) {
      toast((e as Error).message);
    }
    setBusy(false);
  };
  if (edit)
    return (
      <Modal
        title={edit.id ? '공지 고치기' : '새 공지'}
        onClose={() => setEdit(null)}
        foot={
          <button className="btn acc" disabled={busy || !edit.title.trim()} onClick={() => void save()}>
            저장
          </button>
        }
      >
        <div className="fg fg2">
          <div style={{ gridColumn: '1 / -1' }}>
            <label htmlFor="lk-nt-t">제목</label>
            <input id="lk-nt-t" autoFocus maxLength={80} value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} placeholder="띠에 한 줄로 보여요" />
          </div>
          <div style={{ gridColumn: '1 / -1' }}>
            <label htmlFor="lk-nt-b">내용</label>
            <textarea id="lk-nt-b" rows={6} maxLength={4000} value={edit.body} onChange={(e) => setEdit({ ...edit, body: e.target.value })} />
          </div>
          <div>
            <label>시작하는 날</label>
            <DateInput value={edit.startsOn ?? ''} aria-label="시작하는 날" onChange={(e) => setEdit({ ...edit, startsOn: e.target.value || null })} />
          </div>
          <div>
            <label>끝나는 날</label>
            <DateInput value={edit.endsOn ?? ''} min={edit.startsOn ?? undefined} aria-label="끝나는 날" onChange={(e) => setEdit({ ...edit, endsOn: e.target.value || null })} />
          </div>
          <label className="lk-ck" style={{ gridColumn: '1 / -1' }}>
            <input type="checkbox" checked={edit.active} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} />
            모두의 화면에 보이기
          </label>
        </div>
      </Modal>
    );
  return (
    <Modal
      title="공지 관리"
      onClose={onClose}
      foot={
        <button className="btn acc" onClick={() => setEdit(EMPTY)}>
          새 공지
        </button>
      }
    >
      <p className="sm mut">보이는 공지 가운데 가장 최근 것이 모든 화면 맨 위에 나와요. 닫은 사람에게는 다시 나오지 않아요.</p>
      {!rows ? (
        <p className="empty">불러오는 중…</p>
      ) : !rows.length ? (
        <p className="empty">아직 올린 공지가 없어요.</p>
      ) : (
        rows.map((n) => (
          <div key={n.id} className="lk-line">
            <div className="grow">
              <b>{n.title}</b>
              <div className="xs mut">
                {n.active ? '보임' : '숨김'} · {n.startsOn || n.endsOn ? `${ymd(n.startsOn)} ~ ${ymd(n.endsOn)}` : '기간 없음'}
              </div>
            </div>
            <button className="btn sm" onClick={() => setEdit(n)}>
              고치기
            </button>
            <button className="btn sm ghost" aria-label={`${n.title} 지우기`} onClick={() => setDel(n)}>
              <Icon name="trash" size={16} />
            </button>
          </div>
        ))
      )}
      {del && (
        <Confirm
          title="이 공지를 지울까요?"
          body="지우면 되돌릴 수 없어요."
          yes="지우기"
          danger
          onClose={() => setDel(null)}
          onYes={async () => put(await api<Notice[]>('home/notices/' + del.id, { method: 'DELETE' }))}
        />
      )}
    </Modal>
  );
}
