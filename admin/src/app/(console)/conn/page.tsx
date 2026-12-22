'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  ACCOUNT_STATUS,
  type AccountStatusKey,
  type ExternalAccountKind,
} from '@the-besir/shared';
import { Card, Empty, toast } from '@the-besir/ui';
import { api, useMe } from '@the-besir/web/client';
import { mdt } from '@/components/interior';

interface Account {
  kind: ExternalAccountKind;
  label: string;
  use: string;
  at: 'macmini' | 'server';
  status: AccountStatusKey;
  username: string | null;
  note: string | null;
  message: string | null;
  checkedAt: string | null;
}
interface Overview {
  server: { key: string; label: string; ok: boolean; message: string }[];
  agentSeenAt: string | null;
  agent: {
    worker?: string;
    version?: string | null;
    profiles?: string[];
  } | null;
  collector: boolean;
  accounts: Account[];
}

const TONE: Record<AccountStatusKey, string> = {
  not_set: '',
  connected: 'grn',
  login_failed: 'red',
  expired: 'yel',
  revoked: 'red',
};
const AT = { macmini: '맥미니', server: '서버' } as const;

/**
 * 연결: 서버 설정(DB · 저장소 · 작업 처리기 · 주소)과 외부 계정 연결 상태.
 * 비밀번호 · 토큰은 여기서 받지 않는다. 로그인 계정은 맥미니에만, 공식 API 키는 서버 환경변수에만 둔다.
 */
/** 서버 환경변수로 켜는 계정: 넣을 이름 (값은 Cloudtype 콘솔 + GitHub 시크릿 yaml) */
const ENV_HINT: Record<string, string> = {
  meta: 'META_IG_USER_ID · META_IG_TOKEN, THREADS_USER_ID · THREADS_TOKEN',
  solapi: 'SOLAPI_API_KEY · SOLAPI_API_SECRET · SOLAPI_SENDER(솔라피에 등록한 발신번호)',
};

export default function ConnPage() {
  const { me } = useMe();
  const canWrite = me?.access.conn === 'WRITE';
  const [o, setO] = useState<Overview | null>(null);
  const [edit, setEdit] = useState<Account | null>(null);

  const reload = useCallback(() => {
    api<Overview>('conn')
      .then(setO)
      .catch((e: Error) => toast(e.message));
  }, []);
  useEffect(reload, [reload]);

  if (!o)
    return (
      <Card title="연결">
        <Empty>불러오는 중…</Empty>
      </Card>
    );
  const bad = o.server.filter((s) => !s.ok).length;
  const offline =
    !!o.agentSeenAt && Date.now() - Date.parse(o.agentSeenAt) > 3_600_000;

  return (
    <div className="col" style={{ gap: 14 }}>
      <Card
        title="서버"
        right={
          <span className={`tag ${bad ? 'red' : 'grn'}`}>
            {bad ? `확인 필요 ${bad}` : '모두 정상'}
          </span>
        }
      >
        <table>
          <tbody>
            {o.server.map((s) => (
              <tr key={s.key}>
                <td style={{ width: 28 }}>
                  <span className={`tag ${s.ok ? 'grn' : 'red'}`}>
                    {s.ok ? '정상' : '확인'}
                  </span>
                </td>
                <td className="b">{s.label}</td>
                <td className="sm mut" style={{ wordBreak: 'break-all' }}>
                  {s.message}
                </td>
              </tr>
            ))}
            <tr>
              <td>
                <span
                  className={`tag ${!o.collector ? '' : offline ? 'red' : o.agentSeenAt ? 'grn' : ''}`}
                >
                  {!o.collector
                    ? '꺼짐'
                    : offline
                      ? '끊김'
                      : o.agentSeenAt
                        ? '정상'
                        : '대기'}
                </span>
              </td>
              <td className="b">맥미니 수집기</td>
              <td className="sm mut">
                {!o.collector
                  ? '서버 환경변수 COLLECTOR_TOKEN(24자 이상)을 넣으면 맥미니 수집기가 붙을 수 있어요.'
                  : o.agentSeenAt
                    ? `마지막 연락 ${mdt(o.agentSeenAt)}${o.agent?.worker ? ` · ${o.agent.worker}` : ''}${o.agent?.version ? ` v${o.agent.version}` : ''}${o.agent?.profiles?.length ? ` · 로그인 ${o.agent.profiles.join(', ')}` : ''}`
                    : '아직 연락이 없어요. 맥미니 수집기 brands.json 에 이 서버 주소와 키를 넣어 주세요.'}
              </td>
            </tr>
          </tbody>
        </table>
      </Card>

      <Card title="외부 계정">
        <div className="note" style={{ marginBottom: 12 }}>
          비밀번호 · 토큰은 이 화면에 넣지 않아요. 로그인해서 쓰는 곳은{' '}
          <b>맥미니</b>에만, 공식 API 키는 <b>서버 환경변수</b>에만 둬요.
          여기서는 연결 상태를 보고, 어떤 계정인지 알아보기 쉽게 아이디(일부
          가림) · 메모만 적어요.
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table>
            <thead>
              <tr>
                <th>계정</th>
                <th>쓰는 곳</th>
                <th>보관</th>
                <th>상태</th>
                <th>마지막 확인</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {o.accounts.map((a) => (
                <tr key={a.kind}>
                  <td>
                    <div className="b">{a.label}</div>
                    {(a.username || a.note) && (
                      <div className="xs mut">
                        {[a.username, a.note].filter(Boolean).join(' · ')}
                      </div>
                    )}
                  </td>
                  <td className="sm">
                    {a.use}
                    {a.status !== 'connected' && ENV_HINT[a.kind] && <div className="xs mut">서버 환경변수 {ENV_HINT[a.kind]}</div>}
                  </td>
                  <td className="sm">{AT[a.at]}</td>
                  <td>
                    <span className={`tag ${TONE[a.status]}`}>
                      {ACCOUNT_STATUS[a.status] ?? a.status}
                    </span>
                  </td>
                  <td className="sm">
                    {a.checkedAt ? mdt(a.checkedAt) : '–'}
                    {a.message && <div className="xs mut">{a.message}</div>}
                  </td>
                  <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                    {canWrite && (
                      <>
                        <button className="btn sm" onClick={() => setEdit(a)}>
                          메모
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="note" style={{ marginTop: 12 }}>
          맥미니 계정은 수집기가 5분마다 보내는 로그인 상태로 자동으로 바뀌어요.
          로그인은 맥미니에서 직접 해요(비밀번호는 맥미니에만).
        </div>
      </Card>

      {edit && (
        <EditDialog
          a={edit}
          onClose={() => setEdit(null)}
          onSaved={(x) => (setO(x), setEdit(null))}
        />
      )}
    </div>
  );
}

function EditDialog({
  a,
  onClose,
  onSaved,
}: {
  a: Account;
  onClose: () => void;
  onSaved: (o: Overview) => void;
}) {
  const [username, setUsername] = useState('');
  const [note, setNote] = useState(a.note ?? '');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      const body: { note: string | null; username?: string | null } = {
        note: note.trim() || null,
      };
      if (username.trim()) body.username = username.trim();
      onSaved(
        await api<Overview>(`conn/accounts/${a.kind}`, {
          method: 'PATCH',
          body,
        }),
      );
      toast('저장했어요.');
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const clearId = async () => {
    try {
      onSaved(
        await api<Overview>(`conn/accounts/${a.kind}`, {
          method: 'PATCH',
          body: { username: null },
        }),
      );
    } catch (e) {
      toast((e as Error).message);
    }
  };
  return (
    <div className="modal show" onClick={onClose}>
      <div className="box" onClick={(e) => e.stopPropagation()}>
        <h3 style={{ marginTop: 0 }}>{a.label}</h3>
        <label className="sm">
          아이디 (저장할 때 일부를 가려요)
          {a.username && <span className="mut"> · 지금 {a.username}</span>}
          <input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            maxLength={60}
            placeholder={a.username ? '바꿀 때만 적어요' : '예: lkbuilder'}
            autoComplete="off"
          />
        </label>
        <label className="sm" style={{ display: 'block', marginTop: 10 }}>
          메모 (계정 주인 · 담당자 등, 비밀번호는 적지 마세요)
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={200}
          />
        </label>
        <div
          className="row"
          style={{ gap: 8, marginTop: 14, justifyContent: 'flex-end' }}
        >
          {a.username && (
            <button
              className="btn ghost"
              onClick={() => void clearId()}
              style={{ marginRight: 'auto' }}
            >
              아이디 지우기
            </button>
          )}
          <button className="btn ghost" onClick={onClose}>
            닫기
          </button>
          <button
            className="btn acc"
            disabled={busy}
            onClick={() => void save()}
          >
            저장
          </button>
        </div>
      </div>
    </div>
  );
}
