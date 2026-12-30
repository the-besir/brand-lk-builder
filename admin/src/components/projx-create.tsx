'use client';

import { useEffect, useState } from 'react';
import { BOARD_COLORS_DEFAULT, PROJECT_COLOR_NAMES, PROJECT_STATE_KEYS, PROJX_SOURCES, PROJX_STATE_HINT, projectColorIdx, type ProjectStateKey } from '@the-besir/shared';
import { Icon, toast } from '@the-besir/ui';
import { api, useCan } from '@the-besir/web/client';
import { SwatchPick } from './board-dialogs';
import { Confirm, Modal, StaffPicker, usePxConfig, type Px } from './projx-kit';
import { DateInput } from './date-field';

/** 새 프로젝트 · 프로젝트 편집 창. 이름만 있어도 만들 수 있고, 드물게 쓰는 칸은 아래에 접어 둔다 */

const comma = (v: string) => {
  const n = v.replace(/\D/g, '').slice(0, 13);
  return n ? Number(n).toLocaleString('ko-KR') : '';
};
/** 비우면 서버에서도 지우는 칸 */
const NULLABLE = ['alias', 'customerName', 'customerPhone', 'customerEmail', 'doorCode', 'areaText', 'source', 'siteInfo', 'situationMemo', 'startDate', 'endDate', 'contractDate', 'completedOn'] as const;

export function Create({ close, row, changed }: { close: () => void; row?: Px; changed?: (r: Px) => void }) {
  const heading = row ? '프로젝트 편집' : '새 프로젝트';
  const can = useCan();
  const [cfg] = usePxConfig();
  const [contacts, setContacts] = useState(row?.extraCustomers ?? []);
  const [managers, setManagers] = useState(row?.managerIds ?? []);
  const [state, setState] = useState<ProjectStateKey>(row?.state ?? 'PLANNED');
  const [notifyOn, setNotify] = useState(row?.notifyOn ?? false);
  const [open, setOpen] = useState(!!row && !row.startDate);
  const [color, setColor] = useState<number | null>(row?.colorKey == null ? null : projectColorIdx(row));
  const [amount, setAmount] = useState(comma(String(row?.expectedAmount ?? '')));
  const [used, setUsed] = useState<Map<number, string>>(new Map());
  const [picker, setPicker] = useState(false);
  const [del, setDel] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<{ rows: Px[] }>('projx')
      .then((r) => setUsed(new Map(r.rows.filter((x) => x.id !== row?.id && ['IN_PROGRESS', 'PLANNED', 'QUOTING'].includes(x.state)).map((x) => [projectColorIdx(x), x.name]))))
      .catch(() => undefined);
  }, [row?.id]);

  const save = async (form: HTMLFormElement) => {
    const body = Object.fromEntries(
      [...new FormData(form)].map(([k, v]) => [k, String(v).trim()]).filter(([, v]) => v),
    ) as Record<string, string>;
    if (!body.name) return toast('현장 이름을 적어 주세요.');
    if (!open && body.startDate && body.endDate && body.startDate > body.endDate) return toast('공사 기간을 확인해 주세요.');
    const values: Record<string, unknown> = { ...body };
    if (row) for (const k of NULLABLE) if (!body[k] && (k !== 'completedOn' || state === 'COMPLETED')) values[k] = null;
    if (open) {
      values.startDate = null;
      values.endDate = null;
    }
    Object.assign(values, {
      state,
      notifyOn,
      managerIds: managers,
      extraCustomers: contacts.filter((c) => c.name.trim() || c.phone.trim()),
      address: body.address ?? '',
      asMonths: Number(body.asMonths || 12),
      expectedAmount: amount ? Number(amount.replace(/\D/g, '')) : null,
      colorKey: color === null ? null : String(color),
    });
    setBusy(true);
    try {
      const r = await api<Px>(row ? `projx/${row.id}` : 'projx', { method: row ? 'PATCH' : 'POST', body: values });
      if (!row) return location.assign(`/proj/${r.id}`);
      toast('저장했어요.');
      changed?.(r);
      close();
    } catch (e) {
      toast((e as Error).message);
      setBusy(false);
    }
  };
  const contact = (i: number, k: 'name' | 'phone', v: string) => setContacts(contacts.map((x, j) => (i === j ? { ...x, [k]: v } : x)));

  return (
    <>
      <Modal
        title={heading}
        onClose={close}
        className="lk-px-new"
        foot={
          <>
            <button type="button" className="btn" onClick={close}>
              취소
            </button>
            <button className="btn acc" form="lk-px-form" disabled={busy}>
              {row ? '변경 저장' : '프로젝트 만들기'}
            </button>
          </>
        }
      >
        <form
          id="lk-px-form"
          className="fg fg2"
          onSubmit={(e) => {
            e.preventDefault();
            void save(e.currentTarget);
          }}
        >
          <div className="all">
            <label htmlFor="px-name">현장 이름</label>
            <input id="px-name" name="name" autoFocus={!row} defaultValue={row?.name ?? ''} required maxLength={80} placeholder="예) 한빛아파트 34평" />
          </div>
          <div className="all">
            <label>상태</label>
            <div className="lk-chips" role="radiogroup" aria-label="상태">
              {PROJECT_STATE_KEYS.filter((k) => row || k !== 'COMPLETED').map((k) => (
                <button key={k} type="button" role="radio" aria-checked={state === k} className={`chip ${state === k ? 'on' : ''}`} onClick={() => setState(k)}>
                  {cfg.labels[k]}
                </button>
              ))}
            </div>
            {PROJX_STATE_HINT[state] && <small>{PROJX_STATE_HINT[state]}</small>}
          </div>
          <div className="all">
            <label htmlFor="px-address">주소</label>
            <input id="px-address" name="address" defaultValue={row?.address ?? ''} maxLength={200} placeholder="동 · 호수까지 적으면 정보 복사에 그대로 들어가요" />
          </div>
          <div>
            <label htmlFor="px-cname">고객 이름</label>
            <input id="px-cname" name="customerName" defaultValue={row?.customerName ?? ''} maxLength={40} />
          </div>
          <div>
            <label htmlFor="px-cphone">연락처</label>
            <input id="px-cphone" type="tel" name="customerPhone" defaultValue={row?.customerPhone ?? ''} maxLength={20} placeholder="010-0000-0000" />
          </div>
          {contacts.map((c, i) => (
            <div key={i} className="all lk-px-more">
              <input aria-label="추가 고객 이름" placeholder="이름 (예: 배우자)" maxLength={30} value={c.name} onChange={(e) => contact(i, 'name', e.target.value)} />
              <input aria-label="추가 고객 연락처" type="tel" placeholder="연락처" maxLength={20} value={c.phone} onChange={(e) => contact(i, 'phone', e.target.value)} />
              <button type="button" className="btn" aria-label="추가 고객 빼기" onClick={() => setContacts(contacts.filter((_, j) => i !== j))}>
                <Icon name="x" size={16} />
              </button>
            </div>
          ))}
          <div className="all lk-bar">
            <button type="button" className="btn sm" disabled={contacts.length >= 10} onClick={() => setContacts([...contacts, { name: '', phone: '' }])}>
              <Icon name="plus" size={16} />
              고객 추가 {contacts.length > 0 && `${contacts.length}/10`}
            </button>
            <label className="lk-px-check">
              <input type="checkbox" checked={notifyOn} onChange={(e) => setNotify(e.target.checked)} />
              고객에게 알림톡 보내기
            </label>
          </div>
          <div>
            <label htmlFor="px-start">착공일</label>
            <DateInput id="px-start" aria-label="착공일" name="startDate" disabled={open} defaultValue={row?.startDate ?? ''} />
          </div>
          <div>
            <label htmlFor="px-end">준공 예정일</label>
            <DateInput id="px-end" aria-label="준공 예정일" name="endDate" disabled={open} defaultValue={row?.endDate ?? ''} />
          </div>
          <div className="all">
            <label className="lk-px-check">
              <input type="checkbox" checked={open} onChange={(e) => setOpen(e.target.checked)} />
              기간 미정
            </label>
            {!row && !open && <small>비워 두면 오늘부터 한 달로 잡아요.</small>}
          </div>
          {row && state === 'COMPLETED' && (
            <div className="all">
              <label htmlFor="px-done">준공일</label>
              <DateInput id="px-done" aria-label="준공일" name="completedOn" defaultValue={row.completedOn ?? ''} />
              <small>A/S 보증 기간을 이날부터 세요.</small>
            </div>
          )}
          <div className="all">
            <label>담당자</label>
            <button className="btn lk-px-who" type="button" onClick={() => setPicker(true)}>
              <Icon name="users" size={16} />
              {cfg.staff
                .filter((u) => managers.includes(u.id))
                .map((u) => u.name)
                .join(', ') || '담당자 고르기'}
            </button>
          </div>
          <div className="all">
            <label htmlFor="px-memo">상황 메모</label>
            <input id="px-memo" name="situationMemo" defaultValue={row?.situationMemo ?? ''} maxLength={200} placeholder="예) 자재 색상 확정 기다리는 중" />
          </div>
          <details className="all" open={!!row}>
            <summary>현장 정보 · 계약 · 달력 색</summary>
            <div className="fg fg2">
              <div>
                <label htmlFor="px-alias">별칭</label>
                <input id="px-alias" name="alias" defaultValue={row?.alias ?? ''} maxLength={20} placeholder="예) 한빛 34" />
                <small>달력 막대에 보여요. 비우면 이름 앞 4글자예요.</small>
              </div>
              <div>
                <label htmlFor="px-area">면적</label>
                <input id="px-area" name="areaText" defaultValue={row?.areaText ?? ''} maxLength={30} placeholder="예) 34평, 84㎡ B타입" />
              </div>
              <div>
                <label htmlFor="px-door">출입번호</label>
                <input id="px-door" name="doorCode" autoComplete="off" maxLength={60} defaultValue={row?.doorCode ?? ''} placeholder="공동현관 · 세대 번호" />
              </div>
              <div>
                <label htmlFor="px-mail">고객 이메일</label>
                <input id="px-mail" name="customerEmail" type="email" defaultValue={row?.customerEmail ?? ''} />
              </div>
              <div>
                <label htmlFor="px-source">견적 요청 경로</label>
                <input id="px-source" name="source" list="px-sources" defaultValue={row?.source ?? ''} maxLength={40} placeholder="고르거나 직접 적기" />
                <datalist id="px-sources">
                  {PROJX_SOURCES.map((s) => (
                    <option key={s} value={s} />
                  ))}
                </datalist>
              </div>
              <div>
                <label htmlFor="px-amount">예정 금액 (원)</label>
                <input id="px-amount" inputMode="numeric" value={amount} onChange={(e) => setAmount(comma(e.target.value))} placeholder="부가세 별도" />
              </div>
              <div>
                <label htmlFor="px-contract">계약일</label>
                <DateInput id="px-contract" aria-label="계약일" name="contractDate" defaultValue={row?.contractDate ?? ''} />
              </div>
              <div>
                <label htmlFor="px-as">A/S 기간 (개월)</label>
                <input id="px-as" type="number" name="asMonths" min="1" max="120" defaultValue={row?.asMonths ?? 12} />
              </div>
              <div className="all">
                <label>달력 색 {color !== null && <small>{PROJECT_COLOR_NAMES[color]}</small>}</label>
                <SwatchPick value={color} onChange={setColor} colors={BOARD_COLORS_DEFAULT} auto used={used} />
                <small>{color !== null && used.has(color) ? `${used.get(color)} 현장이 쓰고 있는 색이에요.` : '점이 있는 색은 진행 중인 다른 현장이 쓰고 있어요.'}</small>
              </div>
              <div className="all">
                <label htmlFor="px-info">현장 정보</label>
                <textarea id="px-info" name="siteInfo" rows={3} defaultValue={row?.siteInfo ?? ''} maxLength={4000} placeholder="주차 · 엘리베이터 · 작업 시간처럼 현장에 가는 사람이 알아야 할 것" />
              </div>
            </div>
          </details>
          {row && can('proj.delete') && (
            <div className="all lk-px-del">
              <button type="button" className="btn lk-danger" onClick={() => setDel(true)}>
                <Icon name="trash" size={16} />
                프로젝트 삭제
              </button>
              <small>휴지통에 30일 동안 있다가 지워져요.</small>
            </div>
          )}
        </form>
      </Modal>
      {picker && (
        <StaffPicker
          staff={cfg.staff}
          value={managers}
          onDone={(ids) => {
            setManagers(ids);
            setPicker(false);
          }}
          onClose={() => setPicker(false)}
        />
      )}
      {del && row && (
        <Confirm
          title={`${row.name} 현장을 지울까요?`}
          body="휴지통으로 옮기고 고객 링크도 닫아요. 30일 안에는 되살릴 수 있어요."
          yes="삭제"
          danger
          onClose={() => setDel(false)}
          onYes={async () => {
            await api(`projx/${row.id}`, { method: 'DELETE' });
            location.assign('/proj');
          }}
        />
      )}
    </>
  );
}
