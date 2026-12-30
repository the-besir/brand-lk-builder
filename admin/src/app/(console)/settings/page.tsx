'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  ADMIN_MENU_GROUPS,
  ADMIN_MENUS,
  CONTRACT_TERMS_DEFAULT,
  USER_KINDS,
  companyAccountLine,
  isCostMenu,
  isOperatorMenu,
  type AdminMenuKey,
  type CompanyProfile,
} from '@the-besir/shared';
import { Card, Empty, toast } from '@the-besir/ui';
import { api, useCan, useMe } from '@the-besir/web/client';

type Access = 'NONE' | 'READ' | 'WRITE';
type ConsoleKind = 'OPERATOR' | 'ADMIN' | 'STAFF';

interface UserRow {
  id: string;
  kind: ConsoleKind;
  name: string;
  email: string | null;
  phone: string | null;
  canApprove: boolean;
  canSeeCost: boolean;
  active: boolean;
  lastLoginAt: string | null;
  permissions: Record<string, Access>;
}

const TABS = [
  { key: 'users', label: '계정 · 권한', admin: true },
  { key: 'company', label: '회사 정보 · 견적 문구', admin: true },
  { key: 'me', label: '내 비밀번호', admin: false },
] as const;
type TabKey = (typeof TABS)[number]['key'];

const ACCESS_LABEL: Record<Access, string> = { NONE: '없음', READ: '보기', WRITE: '수정' };
const dt = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '–';

/** 설정 > 계정 · 권한. 계정 관리는 대표·관리자만 (서버도 같은 규칙) */
export default function SettingsPage() {
  return (
    <Suspense>
      <Settings />
    </Suspense>
  );
}

function Settings() {
  const { me } = useMe();
  const initial = (useSearchParams().get('tab') as TabKey | null) ?? 'users';
  const isAdmin = me?.user.kind === 'OPERATOR' || me?.user.kind === 'ADMIN';
  const can = useCan();
  const tabs = TABS.filter((t) => !t.admin || isAdmin || (t.key === 'company' && me?.access.settings === 'WRITE' && can('set.company')));
  const [tab, setTab] = useState<TabKey>(initial);
  const current = tabs.find((t) => t.key === tab) ? tab : 'me';

  if (!me) return null;
  return (
    <div className="col" style={{ gap: 14 }}>
      <div className="seg" style={{ alignSelf: 'flex-start' }}>
        {tabs.map((t) => (
          <button key={t.key} className={current === t.key ? 'on' : ''} onClick={() => setTab(t.key)}>
            {t.label}
          </button>
        ))}
      </div>
      {current === 'users' && <Users selfId={me.user.id} selfIsOperator={me.user.kind === 'OPERATOR'} />}
      {current === 'company' && <Company />}
      {current === 'me' && <MyPassword />}
    </div>
  );
}

/* ───────────── 계정 · 권한 ───────────── */

function Users({ selfId, selfIsOperator }: { selfId: string; selfIsOperator: boolean }) {
  const [rows, setRows] = useState<UserRow[] | null>(null);
  const reload = useCallback(() => {
    api<UserRow[]>('users')
      .then(setRows)
      .catch((e: Error) => toast(e.message));
  }, []);
  useEffect(reload, [reload]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const open = rows?.find((u) => u.id === openId);

  return (
    <>
      <Card
        title="계정"
        right={
          <button className="btn sm" onClick={() => setAdding((v) => !v)}>
            {adding ? '닫기' : '+ 계정 추가'}
          </button>
        }
      >
        {adding && (
          <NewUserForm
            onDone={() => {
              setAdding(false);
              reload();
            }}
          />
        )}
        {!rows ? (
          <Empty>불러오는 중</Empty>
        ) : (
          <table className="lk-mtable">
            <thead>
              <tr>
                <th align="left">이름</th>
                <th align="left">이메일</th>
                <th align="left">종류</th>
                <th align="left">상태</th>
                <th align="left">최근 로그인</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((u) => (
                <tr key={u.id} onClick={() => setOpenId(openId === u.id ? null : u.id)} style={{ cursor: 'pointer' }}>
                  <td>
                    <b>{u.name}</b>
                    {u.id === selfId && <span className="tag" style={{ marginLeft: 6 }}>나</span>}
                  </td>
                  <td className="lk-m-full">{u.email}</td>
                  <td>
                    {USER_KINDS[u.kind]}
                    {u.kind === 'STAFF' && u.canApprove && <span className="tag" style={{ marginLeft: 6 }}>승인</span>}
                    {u.kind === 'STAFF' && u.canSeeCost && <span className="tag" style={{ marginLeft: 6 }}>원가</span>}
                  </td>
                  <td className={u.active ? 'grn' : 'mut'}>{u.active ? '사용 중' : '중지'}</td>
                  <td className="mut">
                    <span className="lk-m-only">최근 로그인 </span>
                    {dt(u.lastLoginAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      {open &&
        (open.kind === 'OPERATOR' && !selfIsOperator ? (
          <Card title={`${open.name} · ${open.email}`}>
            <div className="note">더비서 관리자 계정이에요. 관리자만 바꿀 수 있어요.</div>
          </Card>
        ) : (
          <UserEditor key={open.id} user={open} self={open.id === selfId} onSaved={reload} />
        ))}
    </>
  );
}

function NewUserForm({ onDone }: { onDone: () => void }) {
  const [f, setF] = useState({ name: '', email: '', password: '', kind: 'STAFF' as 'ADMIN' | 'STAFF' });
  const submit = async () => {
    try {
      await api('users', { body: f });
      toast(`${f.name} 계정을 만들었어요. 비밀번호를 직접 전달해 주세요.`, 3500);
      onDone();
    } catch (e) {
      toast((e as Error).message);
    }
  };
  return (
    <div className="note" style={{ marginBottom: 14 }}>
      <div className="grid g2">
        <div>
          <label>이름</label>
          <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </div>
        <div>
          <label>로그인 이메일</label>
          <input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
        </div>
        <div>
          <label>처음 비밀번호 (8자 이상)</label>
          <input type="password" autoComplete="new-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
        </div>
        <div>
          <label>종류</label>
          <select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as 'ADMIN' | 'STAFF' })}>
            <option value="STAFF">직원 (메뉴별 권한, 원가 숨김)</option>
            <option value="ADMIN">대표 · 이사 (모든 권한)</option>
          </select>
        </div>
      </div>
      <div className="row" style={{ marginTop: 10, justifyContent: 'flex-end' }}>
        <button className="btn pri" onClick={submit}>
          만들기
        </button>
      </div>
    </div>
  );
}

function UserEditor({ user, self, onSaved }: { user: UserRow; self: boolean; onSaved: () => void }) {
  const [perms, setPerms] = useState<Record<string, Access>>(user.permissions);
  const [password, setPassword] = useState('');
  const isStaff = user.kind === 'STAFF';
  const isOperator = user.kind === 'OPERATOR';

  const patch = async (body: Record<string, unknown>, msg: string) => {
    try {
      await api(`users/${user.id}`, { method: 'PATCH', body });
      toast(msg);
      onSaved();
    } catch (e) {
      toast((e as Error).message);
    }
  };
  const savePerms = async () => {
    try {
      await api(`users/${user.id}/permissions`, { method: 'PUT', body: { permissions: perms } });
      toast('메뉴 권한을 저장했어요.');
      onSaved();
    } catch (e) {
      toast((e as Error).message);
    }
  };
  const resetPassword = async () => {
    try {
      await api(`users/${user.id}/password`, { body: { password } });
      setPassword('');
      toast('비밀번호를 바꿨어요. 기존 로그인은 모두 풀려요.', 3500);
    } catch (e) {
      toast((e as Error).message);
    }
  };

  return (
    <Card title={`${user.name} · ${user.email}`}>
      <div className="row wrap" style={{ gap: 8, marginBottom: 14 }}>
        {!self && !isOperator && (
          <button className="btn sm" onClick={() => patch({ kind: isStaff ? 'ADMIN' : 'STAFF' }, '종류를 바꿨어요.')}>
            {isStaff ? '대표로 바꾸기' : '직원으로 바꾸기'}
          </button>
        )}
        {isStaff && (
          <button className="btn sm" onClick={() => patch({ canApprove: !user.canApprove }, '승인 권한을 바꿨어요.')}>
            {user.canApprove ? '승인 권한 빼기' : '승인 권한 주기'}
          </button>
        )}
        {isStaff && (
          <button className="btn sm" onClick={() => patch({ canSeeCost: !user.canSeeCost }, '원가 열람 권한을 바꿨어요.')}>
            {user.canSeeCost ? '원가 열람 빼기' : '원가 열람 주기'}
          </button>
        )}
        {!self && (
          <button className="btn sm ghost" onClick={() => patch({ active: !user.active }, user.active ? '계정을 중지했어요.' : '계정을 다시 켰어요.')}>
            {user.active ? '사용 중지' : '다시 사용'}
          </button>
        )}
      </div>

      {isStaff ? (
        <>
          <label>메뉴 권한</label>
          <table>
            <tbody>
              {ADMIN_MENU_GROUPS.flatMap((g) => g.keys).filter((k) => !isOperatorMenu(k)).map((k: AdminMenuKey) => (
                <tr key={k}>
                  <td>
                    {ADMIN_MENUS[k].label}
                    {isCostMenu(k) && <span className="xs mut"> · 원가 열람도 필요</span>}
                  </td>
                  <td align="right">
                    <div className="seg">
                      {(['NONE', 'READ', 'WRITE'] as Access[]).map((a) => (
                        <button key={a} className={(perms[k] ?? 'NONE') === a ? 'on' : ''} onClick={() => setPerms({ ...perms, [k]: a })}>
                          {ACCESS_LABEL[a]}
                        </button>
                      ))}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="row" style={{ justifyContent: 'flex-end', marginTop: 10 }}>
            <button className="btn pri" onClick={savePerms}>
              권한 저장
            </button>
          </div>
        </>
      ) : (
        <div className="note">
          {isOperator
            ? '관리자는 모든 메뉴를 보고 고칠 수 있고, 관리자 전용 메뉴(AI 사용량)도 봐요.'
            : '대표는 모든 메뉴를 보고 고칠 수 있고, 원가 · 이익을 보고 승인도 할 수 있어요. 관리자 전용 메뉴(AI 사용량)는 안 보여요.'}
        </div>
      )}

      {!self && (
        <div style={{ marginTop: 16 }}>
          <label>비밀번호 재설정 (8자 이상)</label>
          <div className="row">
            <input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            <button className="btn" onClick={resetPassword} disabled={password.length < 8}>
              바꾸기
            </button>
          </div>
        </div>
      )}
    </Card>
  );
}

/* ───────────── 회사 정보 · 견적 문구 ───────────── */

type TextKey = Exclude<keyof CompanyProfile, 'validDays'>;
const COMPANY_FIELDS: { k: TextKey; label: string; ph?: string; wide?: boolean; mode?: 'tel' | 'numeric' | 'email' }[] = [
  { k: 'name', label: '회사 이름' },
  { k: 'sub', label: '한 줄 소개', ph: '인테리어 · 리모델링' },
  { k: 'ceo', label: '대표자' },
  { k: 'bizNo', label: '사업자등록번호', ph: '000-00-00000', mode: 'numeric' },
  { k: 'phone', label: '대표 전화', ph: '063-000-0000', mode: 'tel' },
  { k: 'email', label: '이메일', mode: 'email' },
  { k: 'address', label: '주소', wide: true },
  { k: 'bank', label: '입금 은행', ph: '전북은행' },
  { k: 'account', label: '계좌번호', ph: '000-00-000000', mode: 'numeric' },
  { k: 'holder', label: '예금주', ph: '(주)엘케이빌더' },
  { k: 'reviewUrl', label: '네이버 리뷰 쓰기 주소 (만족도 4점 이상 손님께 안내)', ph: 'https://m.place.naver.com/place/가게번호/review/visitor', wide: true },
];

/** 견적서 · 마감재 확인서 인쇄와 고객 페이지 결제 일정에 나가는 회사 정보. 대표 · 관리자만 고친다 */
function Company() {
  const [saved, setSaved] = useState<CompanyProfile | null>(null);
  const [f, setF] = useState<CompanyProfile | null>(null);
  useEffect(() => {
    api<CompanyProfile>('company')
      .then((c) => {
        setSaved(c);
        setF(c);
      })
      .catch((e: Error) => toast(e.message));
  }, []);
  if (!f || !saved) return <Card title="회사 정보">{null}</Card>;
  const dirty = (Object.keys(f) as (keyof CompanyProfile)[]).some((k) => f[k] !== saved[k]);
  const save = async () => {
    try {
      const c = await api<CompanyProfile>('company', { method: 'PUT', body: f });
      setSaved(c);
      setF(c);
      toast('저장했어요. 다음 인쇄부터 바뀐 내용이 나가요.');
    } catch (e) {
      toast((e as Error).message);
    }
  };
  const acc = companyAccountLine(f);
  return (
    <>
      <Card title="회사 정보" right={<span className="sm">견적서 · 마감재 확인서 머리와 고객 페이지에 나가요</span>}>
        <div className="fg fg2" style={{ maxWidth: 720 }}>
          {COMPANY_FIELDS.map((x) => (
            <div key={x.k} style={x.wide ? { gridColumn: '1 / -1' } : undefined}>
              <label>{x.label}</label>
              <input
                value={f[x.k]}
                placeholder={x.ph}
                inputMode={x.mode}
                onChange={(e) => setF({ ...f, [x.k]: e.target.value })}
              />
            </div>
          ))}
        </div>
        <div className="note sm" style={{ marginTop: 10 }}>
          {acc ? (
            <>
              고객 페이지 결제 일정에 <b>입금 계좌 {acc}</b> 로 보여요.
            </>
          ) : (
            '은행 · 계좌번호를 넣으면 고객 페이지 결제 일정에 입금 계좌가 보여요.'
          )}
        </div>
      </Card>
      <Card title="견적서 문구">
        <div className="col" style={{ maxWidth: 720, gap: 8 }}>
          <label>견적 유효 기간 (일)</label>
          <input
            type="number"
            min={1}
            max={180}
            style={{ maxWidth: 120 }}
            value={f.validDays}
            onChange={(e) => setF({ ...f, validDays: Math.round(Number(e.target.value) || 0) })}
          />
          <label>비고 기본 문구 (한 줄에 하나)</label>
          <textarea
            rows={5}
            value={f.estimateNotes}
            onChange={(e) => setF({ ...f, estimateNotes: e.target.value })}
            placeholder="하자 보증: 준공일로부터 1년"
          />
          <div className="sm">견적서마다 적은 메모 아래, &lsquo;견적 유효 기간은 견적일로부터 {f.validDays}일입니다.&rsquo; 다음에 붙어요.</div>
        </div>
      </Card>
      <Card title="공사 계약서 조항" right={<span className="sm">현장 관리 → 현장 → &lsquo;계약서&rsquo; 인쇄에 나가요</span>}>
        <div className="col" style={{ maxWidth: 720, gap: 8 }}>
          <div className="note sm">
            기본 문구는 예시예요. 회사 계약 조건(지체상금 · 해지 · 보증 등)에 맞게 고쳐 주세요. 한 줄에 한 조, &lsquo;제목: 내용&rsquo;으로 적으면 &lsquo;제1조 (제목)&rsquo;처럼 찍혀요.
          </div>
          <textarea rows={12} value={f.contractTerms} onChange={(e) => setF({ ...f, contractTerms: e.target.value })} />
          <div className="row">
            <button className="btn sm ghost" onClick={() => setF({ ...f, contractTerms: CONTRACT_TERMS_DEFAULT })}>
              기본 문구로
            </button>
          </div>
        </div>
      </Card>
      <div className="row">
        <button className="btn pri" onClick={save} disabled={!dirty || !f.name.trim()}>
          저장
        </button>
        {dirty && (
          <button className="btn ghost" onClick={() => setF(saved)}>
            되돌리기
          </button>
        )}
      </div>
    </>
  );
}

/* ───────────── 내 비밀번호 ───────────── */

function MyPassword() {
  const [f, setF] = useState({ current: '', next: '', again: '' });
  const submit = async () => {
    if (f.next !== f.again) return toast('새 비밀번호가 서로 달라요.');
    try {
      await api('auth/password', { body: { current: f.current, next: f.next } });
      setF({ current: '', next: '', again: '' });
      toast('비밀번호를 바꿨어요.');
    } catch (e) {
      toast((e as Error).message);
    }
  };
  return (
    <Card title="내 비밀번호 바꾸기">
      <div className="col" style={{ maxWidth: 360 }}>
        <label>지금 비밀번호</label>
        <input type="password" autoComplete="current-password" value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} />
        <label>새 비밀번호 (8자 이상)</label>
        <input type="password" autoComplete="new-password" value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} />
        <label>새 비밀번호 한 번 더</label>
        <input type="password" autoComplete="new-password" value={f.again} onChange={(e) => setF({ ...f, again: e.target.value })} />
        <button className="btn pri" onClick={submit} disabled={!f.current || f.next.length < 8}>
          바꾸기
        </button>
      </div>
    </Card>
  );
}
