'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { INVITE_DAYS, INVITE_METHODS, ORG_ROLES, TEAM_PERMS, teamPermDefault, type InviteMethod, type TeamPermMap } from '@the-besir/shared';
import { Empty, Icon, toast } from '@the-besir/ui';
import { api, useCan } from '@the-besir/web/client';
import { DateInput } from './date-field';
import { tel } from './interior';
import { ApprovalTile, JobRolesModal, RolePermsModal, TeamsModal } from './team-org';
import { Avatar, Confirm, Field, IconBtn, JobTag, ManageMenu, Modal, Switch, copyText, errMsg, ymd, type InviteRow, type Member, type Overview, type Role } from './team-kit';

const joinUrl = (token: string) => `${window.location.origin}${'/login'}/join/${token}`;

/** 팀원 탭: 설정 카드 셋 · 팀원 목록 · 초대 이력 · 퇴사자 */
export function TeamMembers() {
  const [d, setD] = useState<Overview | null>(null);
  const [fail, setFail] = useState('');
  const reload = useCallback(() => {
    api<Overview>('team/overview')
      .then(setD)
      .catch((e: Error) => setFail(e.message));
  }, []);
  useEffect(reload, [reload]);

  const [win, setWin] = useState<null | 'invite' | 'jobs' | 'perms' | 'teams'>(null);
  const [edit, setEdit] = useState<Member | null>(null);
  const [pw, setPw] = useState<Member | null>(null);
  const [leave, setLeave] = useState<Member | null>(null);
  const [orgAsk, setOrgAsk] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState<{ id: string; armed: boolean; over?: string; team?: string | null } | null>(null);

  const run = async (fn: () => Promise<Overview | unknown>, ok?: string) => {
    setBusy(true);
    try {
      const r = await fn();
      if (r && typeof r === 'object' && 'members' in r) setD(r as Overview);
      else reload();
      if (ok) toast(ok);
      return true;
    } catch (e) {
      toast(errMsg(e));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const groups = useMemo(() => {
    if (!d) return [];
    if (!d.org.enabled) return [{ key: 'all', team: null as Overview['org']['teams'][number] | null, label: '', rows: d.members }];
    const known = new Set(d.org.teams.map((t) => t.id));
    return [
      { key: 'none', team: null, label: '팀 미배정 · 대표와 총괄만 모든 현장을 봐요', rows: d.members.filter((m) => !m.teamId || !known.has(m.teamId)) },
      ...d.org.teams.map((t) => ({ key: t.id, team: t, label: t.name, rows: d.members.filter((m) => m.teamId === t.id) })),
    ];
  }, [d]);

  if (fail) return <Empty>{fail}</Empty>;
  if (!d) return <Empty>불러오는 중</Empty>;

  const { me, org } = d;
  const canInvite = !!me.perms['team.invite'];
  const canAssign = !!me.perms['team.assign'];
  const canReset = !!me.perms['team.reset'];
  const jobColor = (m: Member) => d.jobRoles.find((j) => j.label === m.jobRole)?.colorKey ?? 'cool';

  /** 줄을 끌어 놓았을 때: 순서를 바꾸고, 팀 묶음이 다르면 팀도 옮긴다 */
  const drop = async (targetId: string | null, teamKey: string) => {
    const from = drag?.id;
    setDrag(null);
    if (!from || from === targetId) return;
    const list = [...d.members];
    const moving = list.find((m) => m.id === from);
    if (!moving) return;
    const rest = list.filter((m) => m.id !== from);
    const at = targetId ? rest.findIndex((m) => m.id === targetId) : -1;
    const teamId = teamKey === 'all' ? moving.teamId : teamKey === 'none' ? null : teamKey;
    const next = { ...moving, teamId };
    if (at >= 0) rest.splice(at, 0, next);
    else rest.push(next);
    setD({ ...d, members: rest });
    try {
      if (org.enabled && teamId !== moving.teamId) await api(`team/members/${from}`, { method: 'PATCH', body: { teamId: teamId ?? '' } });
      await api('team/members/order', { method: 'PUT', body: { ids: rest.map((m) => m.id) } });
    } catch (e) {
      toast(errMsg(e));
    }
    reload();
  };
  const nudge = (m: Member, by: -1 | 1) => {
    const ids = d.members.map((x) => x.id);
    const i = ids.indexOf(m.id);
    const j = i + by;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j]!, ids[i]!];
    void run(() => api('team/members/order', { method: 'PUT', body: { ids } }));
  };

  const row = (m: Member, teamKey: string) => (
    <li
      key={m.id}
      className={`lk-tm-mrow ${drag?.over === m.id ? 'over' : ''} ${drag?.id === m.id && !drag.armed ? 'drag' : ''} ${m.active ? '' : 'off'}`}
      draggable={drag?.id === m.id}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'move';
        setDrag({ id: m.id, armed: false });
      }}
      onDragEnd={() => setDrag(null)}
      onDragOver={(e) => {
        if (!drag || drag.armed) return;
        e.preventDefault();
        if (drag.over !== m.id) setDrag({ ...drag, over: m.id });
      }}
      onDrop={(e) => {
        e.preventDefault();
        void drop(m.id, teamKey);
      }}
    >
      {canAssign ? (
        <span className="grip" title="끌어서 순서 바꾸기" onMouseDown={() => setDrag({ id: m.id, armed: true })} onMouseUp={() => setDrag(null)}>
          <Icon name="grip" size={18} />
        </span>
      ) : (
        <span className="grip no" />
      )}
      <div className="who">
        <Avatar name={m.name} color={jobColor(m)} />
        <div className="col" style={{ gap: 4 }}>
          <span className="nm">
            <b>{m.name}</b>
            {m.me && <span className="mut"> (나)</span>}
          </span>
          <span className="row wrap" style={{ gap: 4 }}>
            {m.role === 'OWNER' && <span className="tag acc">대표</span>}
            {m.role === 'GM' && <span className="tag lk-tm-gm">총괄</span>}
            {org.enabled && m.role === 'LEAD' && <span className="tag">팀장</span>}
            <JobTag label={m.jobRole} jobs={d.jobRoles} />
            {m.custom && <span className="tag yel">예외</span>}
            {!m.active && <span className="tag">계정 중지</span>}
          </span>
        </div>
      </div>
      <div className="cell mail">
        {m.email ? (
          <>
            <a href={`mailto:${m.email}`}>{m.email}</a>
            <IconBtn icon="copy" label="이메일 복사" onClick={() => void copyText(m.email!)} />
          </>
        ) : (
          <span className="none">미등록</span>
        )}
      </div>
      <div className="cell tel">
        {m.phone ? (
          <>
            <a href={`tel:${m.phone}`}>{tel(m.phone)}</a>
            <IconBtn icon="copy" label="전화번호 복사" onClick={() => void copyText(tel(m.phone))} />
          </>
        ) : (
          <span className="none">전화 미등록</span>
        )}
      </div>
      <div className="cell when">
        <span className="lab">가입일 </span>
        {ymd(m.joinedAt)}
      </div>
      <ManageMenu
        label={`${m.name} 관리`}
        items={[
          (canAssign || m.me) && { label: '정보 · 역할 수정', icon: 'pen', onClick: () => setEdit(m) },
          canAssign && { label: '위로 올리기', icon: 'up', onClick: () => nudge(m, -1) },
          canAssign && { label: '아래로 내리기', icon: 'arrowD', onClick: () => nudge(m, 1) },
          canReset && !m.operator && { label: '비밀번호 리셋', icon: 'lock', onClick: () => setPw(m) },
          canReset && !m.me && !m.operator && { label: '퇴사 처리', icon: 'logout', danger: true, onClick: () => setLeave(m) },
        ]}
      />
    </li>
  );

  return (
    <div className="lk-tm">
      {/* 설정 카드 셋 */}
      <div className="lk-tm-tiles">
        <section className="lk-tm-tile">
          <div className="hd">
            <h3>조직 · 권한 관리</h3>
            <Switch on={org.enabled} label="조직 · 권한 관리" disabled={!me.boss || busy} onChange={(v) => setOrgAsk(v)} />
          </div>
          <p>팀을 나눠 직급 · 직무 · 현장 보기 범위를 따로 정해요. 끄면 한 팀으로, 모두가 모든 현장을 봐요.</p>
          {org.enabled && (
            <div className="row wrap">
              {me.boss && (
                <button className="btn sm" onClick={() => setWin('perms')}>
                  역할별 권한 설정
                </button>
              )}
              <button className="btn sm" onClick={() => setWin('teams')}>
                팀 · 현장 배정
              </button>
            </div>
          )}
        </section>
        <section className="lk-tm-tile">
          <div className="hd">
            <h3>직무 설정</h3>
            <button className="btn sm" onClick={() => setWin('jobs')}>
              설정
            </button>
          </div>
          <p>팀원에게 붙일 직무 꼬리표를 회사에 맞게 더하고 고쳐요. 권한과는 상관없어요.</p>
          <div className="row wrap" style={{ gap: 4 }}>
            {d.jobRoles.map((j) => (
              <JobTag key={j.id} label={j.label} jobs={d.jobRoles} />
            ))}
          </div>
        </section>
        <ApprovalTile d={d} onChange={(approval) => setD({ ...d, approval })} />
      </div>

      {/* 팀원 목록 */}
      <section className="lk-tm-sec">
        <div className="lk-tm-sechd">
          <div>
            <h2>
              팀원 <span className="n">{d.members.length}명</span>
            </h2>
            <p>초대장을 보내면 받은 분이 이메일과 비밀번호를 정하고 합류해요.</p>
          </div>
          {canInvite && (
            <button className="btn acc" onClick={() => setWin('invite')}>
              <Icon name="send" size={18} />
              초대장 보내기
            </button>
          )}
        </div>
        {groups.map((g) => (
          <div
            key={g.key}
            className="lk-tm-grp"
            onDragOver={(e) => {
              if (drag && !drag.armed && org.enabled) e.preventDefault();
            }}
            onDrop={(e) => {
              if (e.target === e.currentTarget || (e.target as HTMLElement).closest('.ghd, .lk-tm-none')) {
                e.preventDefault();
                void drop(null, g.key);
              }
            }}
          >
            {org.enabled && (
              <div className="ghd">
                <span className="lk-tm-dot" data-c={g.team?.colorKey ?? 'cool'} />
                <b>{g.label}</b>
                <span className="mut">{g.rows.length}명</span>
              </div>
            )}
            {g.rows.length ? <ul className="lk-tm-list">{g.rows.map((m) => row(m, g.key))}</ul> : <div className="lk-tm-none">아직 이 팀에 사람이 없어요. 팀원 줄을 끌어다 놓으면 옮겨져요.</div>}
          </div>
        ))}
      </section>

      {d.invites && <Invites rows={d.invites} jobs={d.jobRoles} onChanged={reload} />}

      {d.former.length > 0 && (
        <Fold title="퇴사자" count={d.former.length}>
          <ul className="lk-tm-list">
            {d.former.map((m) => (
              <li key={m.id} className="lk-tm-mrow former">
                <div className="who">
                  <Avatar name={m.name} />
                  <div className="col" style={{ gap: 4 }}>
                    <b>{m.name}</b>
                    <JobTag label={m.jobRole} jobs={d.jobRoles} />
                  </div>
                </div>
                <div className="cell mail">{m.email}</div>
                <div className="cell when" style={{ gridColumn: 'span 2' }}>
                  입사일 {ymd(m.joinedOn ?? m.joinedAt)} · 퇴사일 {ymd(m.leftAt)}
                </div>
              </li>
            ))}
          </ul>
          <p className="lk-tm-foot">다시 함께하게 되면 초대장을 새로 보내 주세요. 지난 지출 · 일지 · 일정 기록은 그대로 남아 있어요.</p>
        </Fold>
      )}

      {win === 'invite' && <InviteModal d={d} onClose={() => setWin(null)} onJobs={() => setWin('jobs')} onDone={reload} />}
      {win === 'jobs' && <JobRolesModal d={d} setD={setD} onClose={() => setWin(null)} />}
      {win === 'perms' && <RolePermsModal d={d} setD={setD} onClose={() => setWin(null)} />}
      {win === 'teams' && <TeamsModal d={d} setD={setD} onClose={() => setWin(null)} />}
      {edit && <EditModal m={edit} d={d} onClose={() => setEdit(null)} onSaved={(o) => (setD(o), setEdit(null))} />}
      {pw && <PasswordModal m={pw} onClose={() => setPw(null)} />}
      {leave && (
        <Confirm
          title={`${leave.name} 님을 퇴사 처리할까요?`}
          yes="퇴사 처리"
          danger
          busy={busy}
          onClose={() => setLeave(null)}
          onYes={async () => {
            if (await run(() => api(`team/members/${leave.id}/leave`, { method: 'POST' }), '퇴사 처리했어요.')) setLeave(null);
          }}
        >
          퇴사 처리한 사람은 회사 자료를 볼 수 없어요. 지출 · 일지 · 일정 같은 지난 기록은 그대로 남아요. 다시 함께하게 되면 초대장을 새로 보내 주세요.
        </Confirm>
      )}
      {orgAsk !== null && (
        <Confirm
          title={orgAsk ? '조직 · 권한 관리를 켤까요?' : '조직 · 권한 관리를 끌까요?'}
          yes={orgAsk ? '켜기' : '끄기'}
          busy={busy}
          onClose={() => setOrgAsk(null)}
          onYes={async () => {
            if (await run(() => api('team/org', { method: 'PUT', body: { enabled: orgAsk } }), orgAsk ? '켰어요. 팀과 권한을 정해 주세요.' : '껐어요. 이제 한 팀이에요.')) setOrgAsk(null);
          }}
        >
          {orgAsk
            ? '팀을 만들고 현장을 팀에 배정하면 그 팀 사람만 그 현장을 봐요. 팀장 · 팀원은 기본팀에 들어가고, 직급별 권한이 메뉴 권한에 바로 반영돼요.'
            : '모두가 모든 현장을 보게 돼요. 만들어 둔 팀과 권한 설정은 지워지지 않고, 다시 켜면 그대로 돌아와요.'}
        </Confirm>
      )}
    </div>
  );
}

/** 접었다 펴는 묶음 */
function Fold({ title, count, open: first = false, children }: { title: string; count?: number; open?: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(first);
  return (
    <section className="lk-tm-sec">
      <button type="button" className="lk-tm-fold" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <Icon name={open ? 'chevD' : 'chevR'} size={18} />
        <b>{title}</b>
        {count !== undefined && <span className="mut">{count}</span>}
      </button>
      {open && children}
    </section>
  );
}

/* ───────── 초대 이력 ───────── */

function Invites({ rows, jobs, onChanged }: { rows: InviteRow[]; jobs: Overview['jobRoles']; onChanged: () => void }) {
  const can = useCan();
  const [sent, setSent] = useState<Sent | null>(null);
  const act = async (fn: () => Promise<unknown>, ok: string) => {
    try {
      await fn();
      toast(ok);
      onChanged();
    } catch (e) {
      toast(errMsg(e));
    }
  };
  const resend = async (i: InviteRow) => {
    try {
      const r = await api<InviteRes>(`team/invites/${i.id}/resend`, { method: 'POST' });
      setSent({ url: joinUrl(r.token), example: r.example, sent: r.sent ?? null, error: r.error ?? null });
      onChanged();
    } catch (e) {
      toast(errMsg(e));
    }
  };
  const sets: [InviteRow['state'], string][] = [
    ['PENDING', '대기 중'],
    ['EXPIRED', '만료됨'],
    ['ACCEPTED', '수락됨'],
  ];
  return (
    <Fold title="초대 발송 이력" count={rows.length} open={rows.some((r) => r.state === 'PENDING')}>
      {rows.length === 0 && <div className="lk-tm-none">아직 보낸 초대장이 없어요.</div>}
      {sets.map(([state, label]) => {
        const list = rows.filter((r) => r.state === state);
        if (!list.length) return null;
        return (
          <div key={state} className="lk-tm-grp">
            <div className="ghd">
              <b>{label}</b>
              <span className="mut">{list.length}</span>
            </div>
            <ul className="lk-tm-list">
              {list.map((i) => (
                <li key={i.id} className="lk-tm-irow">
                  <div className="col" style={{ gap: 4 }}>
                    <span className="row wrap" style={{ gap: 6 }}>
                      <b>{i.name}</b>
                      <JobTag label={i.jobRole} jobs={jobs} />
                      {state === 'ACCEPTED' && <span className="tag grn">수락</span>}
                    </span>
                    <span className="sm mut">
                      {i.method === 'ALIMTALK' ? `알림톡 ${i.phone ?? ''}` : '링크 초대 · 가입할 때 이메일 입력'}
                      {' · '}
                      {state === 'PENDING' ? `${ymd(i.expiresAt)} 만료 예정` : state === 'EXPIRED' ? `${ymd(i.expiresAt)} 만료` : `${ymd(i.acceptedAt)} 수락`}
                    </span>
                  </div>
                  <div className="row wrap acts">
                    {state === 'PENDING' && i.token && (
                      <button className="btn sm" onClick={() => void copyText(joinUrl(i.token!), '초대 링크를 복사했어요.')}>
                        <Icon name="link" size={16} />
                        링크 복사
                      </button>
                    )}
                    {state !== 'ACCEPTED' && (i.method !== 'ALIMTALK' || can('client.alimtalk')) && (
                      <button className="btn sm" onClick={() => void resend(i)}>
                        다시 보내기
                      </button>
                    )}
                    <button className="btn sm ghost" onClick={() => void act(() => api(`team/invites/${i.id}`, { method: 'DELETE' }), state === 'PENDING' ? '초대를 취소했어요.' : '기록을 지웠어요.')}>
                      {state === 'PENDING' ? '취소' : state === 'EXPIRED' ? '삭제' : '기록 삭제'}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
      {sent && (
        <Modal title="초대장을 다시 만들었어요" narrow onClose={() => setSent(null)}>
          <InviteResult r={sent} />
        </Modal>
      )}
    </Fold>
  );
}

interface InviteRes {
  token: string;
  /** 솔라피 키가 서버에 없어 보내지 않았다 */
  example: boolean;
  sent?: 'alimtalk' | 'sms' | null;
  error?: string | null;
}
interface Sent {
  url: string;
  example: boolean;
  sent: 'alimtalk' | 'sms' | null;
  error: string | null;
}

function InviteResult({ r }: { r: Sent }) {
  const { url, example, sent, error } = r;
  return (
    <div className="col" style={{ gap: 12 }}>
      <div className="lk-tm-link">
        <span>{url}</span>
        <button className="btn sm" onClick={() => void copyText(url, '초대 링크를 복사했어요.')}>
          <Icon name="copy" size={16} />
          복사
        </button>
      </div>
      <p className="sm mut">초대장 하나는 한 사람만 쓸 수 있고, {INVITE_DAYS}일 뒤에 닫혀요.</p>
      {sent && <div className="note">{sent === 'alimtalk' ? '카카오 알림톡으로 초대장을 보냈어요.' : '알림톡 템플릿이 아직 승인 전이라 문자로 초대장을 보냈어요.'}</div>}
      {error && (
        <div className="note red">
          초대장을 보내지 못했어요 ({error}). 위 링크를 복사해 직접 전해 주세요.
        </div>
      )}
      {example && <div className="note">문자 서비스 키가 서버에 아직 없어 보내지 않았어요. 위 링크를 복사해 직접 전해 주세요.</div>}
    </div>
  );
}

/* ───────── 초대 창 ───────── */

function InviteModal({ d, onClose, onJobs, onDone }: { d: Overview; onClose: () => void; onJobs: () => void; onDone: () => void }) {
  const can = useCan();
  const [f, setF] = useState({ name: '', jobRole: '', method: (can('client.alimtalk') ? 'ALIMTALK' : 'LINK') as InviteMethod, phone: '' });
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Sent | null>(null);
  const send = async () => {
    if (!f.name.trim()) return toast('받는 분 이름을 적어 주세요.');
    if (!f.jobRole) return toast('직무를 골라 주세요.');
    if (f.method === 'ALIMTALK' && f.phone.replace(/\D/g, '').length < 10) return toast('휴대폰 번호를 확인해 주세요.');
    if (f.method === 'ALIMTALK') {
      const n = f.phone.replace(/\D/g, '');
      const shown = n.length === 11 ? `${n.slice(0, 3)}-${n.slice(3, 7)}-${n.slice(7)}` : n.length === 10 ? `${n.slice(0, 3)}-${n.slice(3, 6)}-${n.slice(6)}` : n;
      if (!confirm(`${f.name.trim()} 님께 ${shown} 로 초대장을 보낼까요?`)) return;
    }
    setBusy(true);
    try {
      const r = await api<InviteRes>('team/invites', { body: { name: f.name.trim(), jobRole: f.jobRole, method: f.method, phone: f.method === 'ALIMTALK' ? f.phone : undefined } });
      setDone({ url: joinUrl(r.token), example: r.example, sent: r.sent ?? null, error: r.error ?? null });
      onDone();
    } catch (e) {
      toast(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  if (done)
    return (
      <Modal title={`${f.name} 님 초대장을 만들었어요`} onClose={onClose}>
        <InviteResult r={done} />
      </Modal>
    );
  return (
    <Modal
      title="팀원 초대"
      sub="초대장 하나에 직원 한 명이에요. 여러 명은 사람마다 따로 보내 주세요."
      onClose={onClose}
      foot={
        <>
          <span className="grow" />
          <button className="btn ghost" onClick={onClose}>
            닫기
          </button>
          <button className="btn acc" disabled={busy} onClick={send}>
            {f.method === 'ALIMTALK' ? '알림톡으로 초대장 보내기' : '초대 링크 만들기'}
          </button>
        </>
      }
    >
      <div className="lk-tm-form">
        <Field label="받는 분 이름" need>
          <input value={f.name} maxLength={30} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="예: 김실장" autoFocus />
        </Field>
        <Field
          label="직무"
          need
          hint={
            <>
              대표 · 총괄매니저 지정은 합류한 뒤 [정보 · 역할 수정]에서 해요.{' '}
              <button type="button" className="lk-tm-a" data-guard-skip onClick={onJobs}>
                직무 설정
              </button>
            </>
          }
        >
          <select value={f.jobRole} onChange={(e) => setF({ ...f, jobRole: e.target.value })}>
            <option value="">직무 선택</option>
            {d.jobRoles.map((j) => (
              <option key={j.id}>{j.label}</option>
            ))}
          </select>
        </Field>
        <Field label="보내는 방법" full>
          <div className="seg">
            {(Object.keys(INVITE_METHODS) as InviteMethod[]).filter((k) => k !== 'ALIMTALK' || can('client.alimtalk')).map((k) => (
              <button key={k} type="button" className={f.method === k ? 'on' : ''} onClick={() => setF({ ...f, method: k })}>
                {INVITE_METHODS[k]}
              </button>
            ))}
          </div>
        </Field>
        {f.method === 'ALIMTALK' ? (
          <Field label="휴대폰 번호" need full hint="초대장이 카카오톡 알림톡으로 가요. 받은 분이 링크를 눌러 직접 이메일과 비밀번호를 넣고 합류해요.">
            <input value={f.phone} inputMode="tel" maxLength={20} onChange={(e) => setF({ ...f, phone: e.target.value })} placeholder="010-0000-0000" />
          </Field>
        ) : (
          <p className="lk-tm-hint full">번호 없이 초대 주소만 만들어요. 주소를 복사해 문자나 메신저로 전해 주세요.</p>
        )}
      </div>
    </Modal>
  );
}

/* ───────── 정보 · 역할 수정 ───────── */

function EditModal({ m, d, onClose, onSaved }: { m: Member; d: Overview; onClose: () => void; onSaved: (o: Overview) => void }) {
  const { me, org } = d;
  const canAssign = !!me.perms['team.assign'];
  const [f, setF] = useState({ name: m.name, email: m.email ?? '', phone: tel(m.phone), joinedOn: m.joinedOn ?? '', jobRole: m.jobRole ?? '', role: m.role, teamId: m.teamId ?? '' });
  const [custom, setCustom] = useState(m.custom);
  const [perms, setPerms] = useState<TeamPermMap>(m.perms ?? teamPermDefault(m.role));
  const [busy, setBusy] = useState(false);
  const roleLocked = m.me || m.operator || (!me.boss && !canAssign);
  const canPickOwner = me.role === 'OWNER';
  const canCustom = org.enabled && me.boss && !m.me && (f.role === 'LEAD' || f.role === 'MEMBER');
  const base = org.rolePerms?.[f.role === 'LEAD' ? 'LEAD' : 'MEMBER'] ?? teamPermDefault(f.role);

  const save = async () => {
    if (!f.name.trim()) return toast('이름을 적어 주세요.');
    const body: Record<string, unknown> = {};
    if (f.name.trim() !== m.name) body.name = f.name.trim();
    if (f.email.trim() && f.email.trim() !== (m.email ?? '')) body.email = f.email.trim();
    if (f.phone.replace(/\D/g, '') !== (m.phone ?? '')) body.phone = f.phone;
    if (f.joinedOn !== (m.joinedOn ?? '')) body.joinedOn = f.joinedOn || null;
    if (f.jobRole !== (m.jobRole ?? '')) body.jobRole = f.jobRole || null;
    if (f.role !== m.role) body.role = f.role;
    if (org.enabled && f.teamId !== (m.teamId ?? '')) body.teamId = f.teamId;
    if (canCustom && custom) body.perms = perms;
    else if (org.enabled && me.boss && m.custom && !custom) body.perms = null;
    if (!Object.keys(body).length) return onClose();
    setBusy(true);
    try {
      onSaved(await api<Overview>(`team/members/${m.id}`, { method: 'PATCH', body }));
      toast('저장했어요.');
    } catch (e) {
      toast(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="정보 · 역할 수정"
      sub={m.me ? '내 직급과 권한은 내가 바꿀 수 없어요.' : undefined}
      onClose={onClose}
      foot={
        <>
          <span className="grow" />
          <button className="btn ghost" onClick={onClose}>
            취소
          </button>
          <button className="btn acc" disabled={busy} onClick={save}>
            저장
          </button>
        </>
      }
    >
      <div className="lk-tm-form">
        <Field label="이름" need>
          <input value={f.name} maxLength={30} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </Field>
        <Field label="이메일">
          <input value={f.email} type="email" onChange={(e) => setF({ ...f, email: e.target.value })} placeholder="name@example.com" />
        </Field>
        <Field label="전화">
          <input value={f.phone} inputMode="tel" maxLength={20} onChange={(e) => setF({ ...f, phone: e.target.value })} placeholder="010-0000-0000" />
        </Field>
        <Field label="입사일" hint="연차 자동 계산에 쓰여요.">
          <DateInput value={f.joinedOn} onChange={(e) => setF({ ...f, joinedOn: e.target.value })} aria-label="입사일" />
        </Field>
        <Field label="직무">
          <select value={f.jobRole} disabled={!canAssign} onChange={(e) => setF({ ...f, jobRole: e.target.value })}>
            <option value="">선택 안 함</option>
            {d.jobRoles.map((j) => (
              <option key={j.id}>{j.label}</option>
            ))}
          </select>
        </Field>

        {org.enabled ? (
          <>
            <Field label="직급">
              <select value={f.role} disabled={roleLocked} onChange={(e) => setF({ ...f, role: e.target.value as Role })}>
                {(Object.keys(ORG_ROLES) as Role[]).map((r) => (
                  <option key={r} value={r} disabled={(r === 'OWNER' && !canPickOwner) || (r === 'GM' && !me.boss)}>
                    {ORG_ROLES[r]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="소속팀" full hint="대표 · 총괄매니저는 팀과 상관없이 모든 현장을 봐요.">
              <select value={f.teamId} disabled={!canAssign} onChange={(e) => setF({ ...f, teamId: e.target.value })}>
                <option value="">팀 미배정 (전체 조회 — 대표 · 총괄매니저)</option>
                {org.teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </Field>
          </>
        ) : (
          <div className="lk-tm-checks full">
            <label className={`lk-tm-check ${roleLocked || !canPickOwner ? 'dis' : ''}`}>
              <input type="checkbox" checked={f.role === 'OWNER'} disabled={roleLocked || !canPickOwner} onChange={(e) => setF({ ...f, role: e.target.checked ? 'OWNER' : 'MEMBER' })} />
              <span>
                <b>대표로 지정</b>
                <small>회사의 모든 관리 권한을 줘요. 대표는 여러 명 둘 수 있어요.</small>
              </span>
            </label>
            <label className={`lk-tm-check ${roleLocked || !me.boss || f.role === 'OWNER' ? 'dis' : ''}`}>
              <input type="checkbox" checked={f.role === 'GM'} disabled={roleLocked || !me.boss || f.role === 'OWNER'} onChange={(e) => setF({ ...f, role: e.target.checked ? 'GM' : 'MEMBER' })} />
              <span>
                <b>총괄매니저로 지정</b>
                <small>대표 다음 권한이에요. 회사 설정 · 팀원 · 재무를 관리해요.</small>
              </span>
            </label>
          </div>
        )}

        {canCustom && (
          <div className="lk-tm-custom full">
            <div className="hd">
              <div>
                <b>권한 · 이 사람만 따로 조정</b>
                <small>켜면 직급 기본값 대신 아래에서 고른 대로 적용되고, 목록에 '예외' 표시가 붙어요.</small>
              </div>
              <Switch
                on={custom}
                label="이 사람만 따로 조정"
                onChange={(v) => {
                  setCustom(v);
                  if (v && !m.custom) setPerms({ ...base });
                }}
              />
            </div>
            {custom && <PermChecks value={perms} onChange={setPerms} />}
          </div>
        )}
      </div>
    </Modal>
  );
}

/** 권한 항목을 묶음별로 하나씩 켜고 끄는 목록 */
export function PermChecks({ value, onChange }: { value: TeamPermMap; onChange: (v: TeamPermMap) => void }) {
  const groups = [...new Set(TEAM_PERMS.map((p) => p.group))];
  return (
    <div className="lk-tm-perms one">
      {groups.map((g) => (
        <div key={g} className="pg">
          <div className="pgh">{g}</div>
          {TEAM_PERMS.filter((p) => p.group === g).map((p) => {
            const blocked = !!p.parent && !value[p.parent];
            return (
              <label key={p.key} className={`pr ${blocked ? 'dis' : ''}`}>
                <span className="pl">
                  <b>
                    {p.label} {p.warn && <span className={`tag ${p.warn === 'on' ? 'red' : 'yel'}`}>{p.warn === 'on' ? '켤 때 주의' : '끌 때 주의'}</span>}
                  </b>
                  <small>{p.desc}</small>
                </span>
                <input type="checkbox" checked={!!value[p.key] && !blocked} disabled={blocked} onChange={(e) => onChange({ ...value, [p.key]: e.target.checked })} />
              </label>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/* ───────── 비밀번호 리셋 ───────── */

const newPassword = () => {
  const set = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const a = new Uint32Array(10);
  crypto.getRandomValues(a);
  return [...a].map((n) => set[n % set.length]).join('');
};

function PasswordModal({ m, onClose }: { m: Member; onClose: () => void }) {
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const reset = async () => {
    if (pw.length < 8) return toast('비밀번호는 8자 이상이에요.');
    setBusy(true);
    try {
      await api(`team/members/${m.id}/password`, { body: { password: pw } });
      setDone(true);
    } catch (e) {
      toast(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  if (done)
    return (
      <Modal title="비밀번호를 바꿨어요" narrow onClose={onClose}>
        <div className="col" style={{ gap: 12 }}>
          <div className="lk-tm-link">
            <span>{pw}</span>
            <button className="btn sm" onClick={() => void copyText(pw, '새 비밀번호를 복사했어요.')}>
              <Icon name="copy" size={16} />
              복사
            </button>
          </div>
          <p className="sm mut">{m.name} 님에게 메신저 등으로 직접 전해 주세요. 이 창을 닫으면 다시 볼 수 없어요. 쓰던 기기에서는 모두 로그아웃됐어요.</p>
        </div>
      </Modal>
    );
  return (
    <Modal
      title={`${m.name} 비밀번호 리셋`}
      narrow
      onClose={onClose}
      foot={
        <>
          <span className="grow" />
          <button className="btn ghost" onClick={onClose}>
            취소
          </button>
          <button className="btn acc" disabled={busy} onClick={reset}>
            리셋
          </button>
        </>
      }
    >
      <Field label="새 비밀번호" hint="8자 이상이에요. 바꾸면 쓰던 기기에서 모두 로그아웃돼요.">
        <div className="row" style={{ flexWrap: 'nowrap' }}>
          <input className="grow" value={pw} maxLength={72} autoComplete="off" onChange={(e) => setPw(e.target.value)} placeholder="새 비밀번호" />
          <button type="button" className="btn" onClick={() => setPw(newPassword())}>
            새로 생성
          </button>
        </div>
      </Field>
    </Modal>
  );
}

