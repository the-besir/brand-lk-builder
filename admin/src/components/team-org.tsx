'use client';

import { useEffect, useMemo, useState } from 'react';
import { JOB_COLORS, ORG_ROLES, PROJECT_STATUS, TEAM_PERMS, type JobColor, type TeamPermMap } from '@the-besir/shared';
import { Empty, Icon, toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { Confirm, JobTag, Modal, Switch, errMsg, type Overview } from './team-kit';

type SetD = (o: Overview) => void;
const COLOR_NAME: Record<JobColor, string> = { cobalt: '파랑', teal: '청록', orange: '주황', pink: '분홍', sky: '하늘', yellow: '노랑', vermilion: '다홍', cool: '회색' };

/** 색 8가지 고르기. 누르면 바로 바뀐다 */
function Swatches({ value, onPick, disabled }: { value: JobColor; onPick: (c: JobColor) => void; disabled?: boolean }) {
  return (
    <span className="lk-tm-sws" role="radiogroup" aria-label="색">
      {JOB_COLORS.map((c) => (
        <button key={c} type="button" role="radio" aria-checked={value === c} aria-label={COLOR_NAME[c]} title={COLOR_NAME[c]} data-c={c} disabled={disabled} className={value === c ? 'on' : ''} data-guard-skip onClick={() => onPick(c)} />
      ))}
    </span>
  );
}

/* ───────── 직원 승인 요청 (설정 카드) ───────── */

export function ApprovalTile({ d, onChange }: { d: Overview; onChange: (a: Overview['approval']) => void }) {
  const a = d.approval;
  const set = async (patch: Partial<Overview['approval']>) => {
    try {
      onChange(await api<Overview['approval']>('team/approval', { method: 'PUT', body: patch }));
    } catch (e) {
      toast(errMsg(e));
    }
  };
  const kinds: [keyof Overview['approval'], string][] = [
    ['leave', '연차'],
    ['purchase', '구매'],
    ['issue', '증빙 발행'],
  ];
  return (
    <section className="lk-tm-tile">
      <div className="hd">
        <h3>
          직원 승인 요청 <span className="tag">시험 운영</span>
        </h3>
        <Switch on={a.enabled} label="직원 승인 요청" disabled={!d.me.boss} onChange={(v) => void set({ enabled: v })} />
      </div>
      <p>켜면 팀장 · 팀원이 올린 요청을 대표 · 총괄매니저가 승인해요. 승인할 것은 사무실의 승인과 홈에 모여요.</p>
      {a.enabled && (
        <div className="lk-tm-ap">
          <h4>직원이 올릴 수 있는 요청</h4>
          <div className="cks">
            {kinds.map(([k, label]) => (
              <label key={k}>
                <input type="checkbox" checked={!!a[k]} disabled={!d.me.boss} onChange={(e) => void set({ [k]: e.target.checked })} />
                {label}
              </label>
            ))}
          </div>
          <span className="hint">
            체크를 빼면 직원의 요청 화면에서 빠져요.
            {!a.leave && ' 직원이 일정에 직접 넣은 연차는 그대로 승인을 받아요.'}
          </span>
        </div>
      )}
    </section>
  );
}

/* ───────── 직무 설정 ───────── */

export function JobRolesModal({ d, setD, onClose }: { d: Overview; setD: SetD; onClose: () => void }) {
  const can = d.me.boss;
  const [name, setName] = useState('');
  const [edit, setEdit] = useState<{ id: string; label: string } | null>(null);
  const [del, setDel] = useState<Overview['jobRoles'][number] | null>(null);
  const call = async (fn: () => Promise<Overview>, ok?: string) => {
    try {
      setD(await fn());
      if (ok) toast(ok);
      return true;
    } catch (e) {
      toast(errMsg(e));
      return false;
    }
  };
  const add = async () => {
    if (!name.trim()) return toast('직무 이름을 적어 주세요.');
    if (await call(() => api<Overview>('team/job-roles', { body: { label: name.trim() } }), '직무를 더했어요.')) setName('');
  };
  return (
    <Modal title="직무 설정" sub="권한과 상관없이 누가 무슨 일을 하는지 보여 주는 꼬리표예요." onClose={onClose}>
      <ul className="lk-tm-jobs">
        {d.jobRoles.map((j) => (
          <li key={j.id}>
            <div className="nm">
              {edit?.id === j.id ? (
                <input
                  value={edit.label}
                  maxLength={12}
                  autoFocus
                  aria-label="직무 이름"
                  onChange={(e) => setEdit({ id: j.id, label: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void call(() => api<Overview>(`team/job-roles/${j.id}`, { method: 'PATCH', body: { label: edit.label.trim() } })).then((ok) => ok && setEdit(null));
                  }}
                />
              ) : (
                <JobTag label={j.label} jobs={d.jobRoles} />
              )}
              <span className="sm mut">{j.memberCount}명</span>
            </div>
            <Swatches value={j.colorKey} disabled={!can} onPick={(c) => void call(() => api<Overview>(`team/job-roles/${j.id}`, { method: 'PATCH', body: { colorKey: c } }))} />
            {can && (
              <div className="row acts">
                {edit?.id === j.id ? (
                  <button className="btn sm" data-guard-skip onClick={() => void call(() => api<Overview>(`team/job-roles/${j.id}`, { method: 'PATCH', body: { label: edit.label.trim() } }), '이름을 바꿨어요.').then((ok) => ok && setEdit(null))}>
                    이름 저장
                  </button>
                ) : (
                  <button className="btn sm ghost" data-guard-skip onClick={() => setEdit({ id: j.id, label: j.label })}>
                    수정
                  </button>
                )}
                {!j.system && (
                  <button className="btn sm ghost" data-guard-skip aria-label={`${j.label} 삭제`} onClick={() => (j.memberCount ? setDel(j) : void call(() => api<Overview>(`team/job-roles/${j.id}`, { method: 'DELETE' }), '직무를 지웠어요.'))}>
                    삭제
                  </button>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
      {can ? (
        <div className="lk-tm-add">
          <input value={name} maxLength={12} data-guard-skip onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void add()} placeholder="새 직무 이름 (예: 실측, 영업, AS)" aria-label="새 직무 이름" />
          <button className="btn" data-guard-skip disabled={d.jobRoles.length >= d.jobRoleLimit} onClick={() => void add()}>
            <Icon name="plus" size={16} />
            추가
          </button>
          <span className="sm mut">
            {d.jobRoles.length} / {d.jobRoleLimit}
          </span>
        </div>
      ) : (
        <p className="sm mut">직무는 대표 · 총괄매니저가 고쳐요.</p>
      )}
      {del && (
        <Confirm
          title={`'${del.label}' 직무를 지울까요?`}
          yes="지우기"
          danger
          onClose={() => setDel(null)}
          onYes={async () => {
            if (await call(() => api<Overview>(`team/job-roles/${del.id}`, { method: 'DELETE' }), '직무를 지웠어요.')) setDel(null);
          }}
        >
          이 직무인 {del.memberCount}명은 직무가 비게 돼요.
        </Confirm>
      )}
    </Modal>
  );
}

/* ───────── 역할별 권한 설정 ───────── */

const COLS = ['GM', 'LEAD', 'MEMBER'] as const;
type Col = (typeof COLS)[number];
/** 좁은 화면에서 '총괄 / 매니저'로 줄이 나뉘게 */
const roleName = (c: Col) => ORG_ROLES[c].split(/(?=매니저$)/).map((x, i) => (i ? [<wbr key="w" />, x] : x));

export function RolePermsModal({ d, setD, onClose }: { d: Overview; setD: SetD; onClose: () => void }) {
  const start = d.org.rolePerms!;
  const [v, setV] = useState<Record<Col, TeamPermMap>>(() => ({ GM: { ...start.GM }, LEAD: { ...start.LEAD }, MEMBER: { ...start.MEMBER } }));
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const groups = useMemo(() => [...new Set(TEAM_PERMS.map((p) => p.group))], []);
  const ownerOnly = d.me.role !== 'OWNER';
  const changes = COLS.flatMap((c) => TEAM_PERMS.filter((p) => !!v[c][p.key] !== !!start[c][p.key]).map((p) => ({ c, p, on: !!v[c][p.key] })));
  const offs = changes.filter((x) => !x.on).length;

  const save = async () => {
    setBusy(true);
    try {
      setD(await api<Overview>('team/role-perms', { method: 'PUT', body: { perms: v } }));
      toast('권한을 저장했어요. 되돌리려면 [되돌리기]를 눌러 주세요.', 4000);
      onClose();
    } catch (e) {
      toast(errMsg(e));
    } finally {
      setBusy(false);
      setAsk(false);
    }
  };
  const undo = async () => {
    setBusy(true);
    try {
      const o = await api<Overview>('team/role-perms/undo', { method: 'POST' });
      setD(o);
      setV({ GM: { ...o.org.rolePerms!.GM }, LEAD: { ...o.org.rolePerms!.LEAD }, MEMBER: { ...o.org.rolePerms!.MEMBER } });
      toast('직전 권한으로 되돌렸어요.');
    } catch (e) {
      toast(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="역할별 권한 설정"
      sub="체크돼 있으면 그 직급이 쓸 수 있어요. 대표는 모든 항목을 쓰고 끌 수 없어요."
      wide
      onClose={onClose}
      foot={
        <>
          {d.org.canUndo && (
            <button className="btn ghost" data-guard-skip disabled={busy} onClick={() => void undo()}>
              <Icon name="refresh" size={16} />
              되돌리기
            </button>
          )}
          <span className="grow sm mut">{changes.length ? `${changes.length}건을 바꿨어요.` : ''}</span>
          <button className="btn ghost" onClick={onClose}>
            취소
          </button>
          <button className="btn acc" disabled={busy || !changes.length} onClick={() => setAsk(true)}>
            저장
          </button>
        </>
      }
    >
      <div className="lk-tm-perms">
        <div className="ph">
          <span>할 수 있는 일</span>
          {COLS.map((c) => (
            <b key={c}>{roleName(c)}</b>
          ))}
        </div>
        {groups.map((g) => (
          <div key={g} className="pg">
            <div className="pgh">{g}</div>
            {TEAM_PERMS.filter((p) => p.group === g).map((p) => (
              <div key={p.key} className="pr">
                <span className="pl">
                  <b>
                    {p.label}
                    {p.warn && <span className={`tag ${p.warn === 'on' ? 'red' : 'yel'}`}>{p.warn === 'on' ? '켤 때 주의' : '끌 때 주의'}</span>}
                  </b>
                  <small>{p.desc}</small>
                </span>
                {COLS.map((c) => {
                  const blocked = !!p.parent && !v[c][p.parent];
                  const locked = (c === 'GM' && (ownerOnly || !!p.lockGM)) || blocked;
                  return (
                    <label key={c} className="pc">
                      <input type="checkbox" aria-label={`${ORG_ROLES[c]} · ${p.label}`} checked={!!v[c][p.key] && !blocked} disabled={locked} onChange={(e) => setV({ ...v, [c]: { ...v[c], [p.key]: e.target.checked } })} />
                    </label>
                  );
                })}
              </div>
            ))}
          </div>
        ))}
      </div>
      {ask && (
        <Confirm title="저장하면 이렇게 바뀌어요" yes="저장" busy={busy} onClose={() => setAsk(false)} onYes={() => void save()}>
          <p>
            {changes.length}건을 바꾸셨어요{offs ? `. 그중 ${offs}건은 쓸 수 없게 돼요.` : '.'}
          </p>
          <ul className="lk-tm-chg">
            {changes.slice(0, 12).map((x) => (
              <li key={x.c + x.p.key}>
                <span className="tag">{ORG_ROLES[x.c]}</span> {x.p.label} <b className={x.on ? '' : 'red'}>{x.on ? '켜짐' : '꺼짐'}</b>
              </li>
            ))}
            {changes.length > 12 && <li className="mut">그 밖에 {changes.length - 12}건</li>}
          </ul>
          <p className="sm mut">직원들의 메뉴 권한에 바로 반영돼요. 저장한 뒤 한 번은 되돌릴 수 있어요.</p>
        </Confirm>
      )}
    </Modal>
  );
}

/* ───────── 팀 · 현장 배정 ───────── */

interface ProjRow {
  id: string;
  name: string;
  status: string;
  teamId: string | null;
}

export function TeamsModal({ d, setD, onClose }: { d: Overview; setD: SetD; onClose: () => void }) {
  const can = !!d.me.perms['team.teams'];
  const [name, setName] = useState('');
  const [edit, setEdit] = useState<{ id: string; name: string } | null>(null);
  const [del, setDel] = useState<Overview['org']['teams'][number] | null>(null);
  const [projs, setProjs] = useState<ProjRow[] | null>(null);
  const [q, setQ] = useState('');
  useEffect(() => {
    api<ProjRow[]>('team/project-teams')
      .then(setProjs)
      .catch((e: Error) => toast(e.message));
  }, []);
  const call = async (fn: () => Promise<Overview>, ok?: string) => {
    try {
      setD(await fn());
      if (ok) toast(ok);
      return true;
    } catch (e) {
      toast(errMsg(e));
      return false;
    }
  };
  const add = async () => {
    if (!name.trim()) return toast('팀 이름을 적어 주세요.');
    if (await call(() => api<Overview>('team/teams', { body: { name: name.trim() } }), '팀을 만들었어요.')) setName('');
  };
  const rename = async () => {
    if (!edit) return;
    if (await call(() => api<Overview>(`team/teams/${edit.id}`, { method: 'PATCH', body: { name: edit.name.trim() } }), '이름을 바꿨어요.')) setEdit(null);
  };
  const assign = async (p: ProjRow, teamId: string) => {
    setProjs((ps) => ps?.map((x) => (x.id === p.id ? { ...x, teamId: teamId || null } : x)) ?? null);
    try {
      await api(`team/project-teams/${p.id}`, { method: 'PUT', body: { teamId } });
    } catch (e) {
      toast(errMsg(e));
    }
  };
  const shown = (projs ?? []).filter((p) => !q.trim() || p.name.includes(q.trim()));
  return (
    <Modal title="팀 · 현장 배정" sub="현장을 팀에 배정하면 그 팀의 팀장 · 팀원만 그 현장을 봐요." onClose={onClose}>
      <h3 className="lk-tm-h3">팀</h3>
      <ul className="lk-tm-jobs">
        {d.org.teams.map((t) => (
          <li key={t.id}>
            <div className="nm">
              {edit?.id === t.id ? (
                <input value={edit.name} maxLength={20} autoFocus aria-label="팀 이름" onChange={(e) => setEdit({ id: t.id, name: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && void rename()} />
              ) : (
                <span className="row" style={{ gap: 8 }}>
                  <span className="lk-tm-dot" data-c={t.colorKey} />
                  <b>{t.name}</b>
                  {t.isDefault && <span className="tag">기본</span>}
                </span>
              )}
              <span className="sm mut">{t.memberCount}명</span>
            </div>
            <Swatches value={t.colorKey} disabled={!can} onPick={(c) => void call(() => api<Overview>(`team/teams/${t.id}`, { method: 'PATCH', body: { colorKey: c } }))} />
            {can && (
              <div className="row acts">
                {edit?.id === t.id ? (
                  <button className="btn sm" data-guard-skip onClick={() => void rename()}>
                    이름 저장
                  </button>
                ) : (
                  <button className="btn sm ghost" data-guard-skip onClick={() => setEdit({ id: t.id, name: t.name })}>
                    수정
                  </button>
                )}
                {!t.isDefault && (
                  <button className="btn sm ghost" data-guard-skip onClick={() => setDel(t)}>
                    삭제
                  </button>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
      {can && (
        <div className="lk-tm-add">
          <input value={name} maxLength={20} data-guard-skip onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void add()} placeholder="새 팀 이름 (예: A팀)" aria-label="새 팀 이름" />
          <button className="btn" data-guard-skip onClick={() => void add()}>
            <Icon name="plus" size={16} />
            팀 추가
          </button>
        </div>
      )}

      <h3 className="lk-tm-h3">현장 배정</h3>
      <input value={q} data-guard-skip onChange={(e) => setQ(e.target.value)} placeholder="현장 이름으로 찾기" aria-label="현장 찾기" />
      {!projs ? (
        <Empty>불러오는 중…</Empty>
      ) : shown.length === 0 ? (
        <div className="lk-tm-none">{projs.length ? '조건에 맞는 현장이 없어요.' : '아직 현장이 없어요.'}</div>
      ) : (
        <ul className="lk-tm-projs">
          {shown.map((p) => (
            <li key={p.id}>
              <span className="col" style={{ gap: 2 }}>
                <b>{p.name}</b>
                <span className="xs mut">{PROJECT_STATUS[p.status as keyof typeof PROJECT_STATUS] ?? ''}</span>
              </span>
              <select value={p.teamId ?? ''} disabled={!can} data-guard-skip aria-label={`${p.name} 팀`} onChange={(e) => void assign(p, e.target.value)}>
                <option value="">팀 미지정 · 모두 봄</option>
                {d.org.teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </li>
          ))}
        </ul>
      )}
      {del && (
        <Confirm
          title={`'${del.name}'을 지울까요?`}
          yes="지우기"
          danger
          onClose={() => setDel(null)}
          onYes={async () => {
            if (await call(() => api<Overview>(`team/teams/${del.id}`, { method: 'DELETE' }), '팀을 지웠어요.')) {
              setDel(null);
              api<ProjRow[]>('team/project-teams')
                .then(setProjs)
                .catch(() => undefined);
            }
          }}
        >
          이 팀의 사람 {del.memberCount}명과 배정된 현장은 기본팀으로 옮겨져요.
        </Confirm>
      )}
    </Modal>
  );
}
