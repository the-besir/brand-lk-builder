'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AS_PHOTO_KINDS, AS_SOURCES, AS_STATUS, type AsStatusKey } from '@the-besir/shared';
import { Icon, toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { TradeOptions } from '@/components/company-trades';
import { DateTimeInput } from '@/components/date-field';
import { AS_TONE, dateTimeInput, full, md, mdt, num, tel, today, uploadAsPhoto, useManagers, useVendorOptions, type AsTicket, type Project } from './interior';
import { MessageButton } from './message';
import { Confirm, Lightbox, Thumb } from './projx-kit';
import { SidePanel } from './side-panel';

/** 지금 적는 묶음. 없으면 그 단계에서 할 일을 보여 준다 */
type Mode = 'report' | 'visit' | 'done' | null;

const reportOf = (t?: AsTicket, projectId?: string) => ({
  projectId: t?.projectId ?? projectId ?? '',
  title: t?.title ?? '',
  content: t?.content ?? '',
  trade: t?.trade ?? '',
  source: t?.source ?? '전화',
  reporterName: t?.reporterName ?? '',
  reporterPhone: tel(t?.reporterPhone),
});
const visitOf = (t: AsTicket) => ({ visitAt: dateTimeInput(t.visitAt), vendorId: t.vendorId ?? '', assigneeId: t.assigneeId ?? '' });
const doneOf = (t: AsTicket) => ({ resolution: t.resolution ?? '', charged: t.charged, cost: t.cost != null ? full(t.cost) : '' });
const day = (iso: string) => dateTimeInput(iso).slice(0, 10);

type Report = ReturnType<typeof reportOf>;

function ReportFields({ f, set, children }: { f: Report; set: (f: Report) => void; children?: ReactNode }) {
  return (
    <div className="fg fg2">
      {children}
      <div className="wide">
        <label htmlFor="as-title">무엇이 문제인가요</label>
        <input id="as-title" value={f.title} maxLength={100} onChange={(e) => set({ ...f, title: e.target.value })} placeholder="예: 욕실 실리콘 곰팡이, 중문 소음" />
      </div>
      <div className="wide">
        <label htmlFor="as-content">자세히 (선택)</label>
        <textarea id="as-content" rows={3} value={f.content} maxLength={2000} onChange={(e) => set({ ...f, content: e.target.value })} placeholder="위치 · 언제부터 · 손님 요청" />
      </div>
      <div>
        <label htmlFor="as-trade">공종</label>
        <select id="as-trade" value={f.trade} onChange={(e) => set({ ...f, trade: e.target.value })}>
          <option value="">고르지 않음</option>
          <TradeOptions />
        </select>
      </div>
      <div>
        <label htmlFor="as-source">접수 경로</label>
        <select id="as-source" value={f.source} onChange={(e) => set({ ...f, source: e.target.value })}>
          {AS_SOURCES.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor="as-name">알린 사람</label>
        <input id="as-name" value={f.reporterName} maxLength={30} onChange={(e) => set({ ...f, reporterName: e.target.value })} />
      </div>
      <div>
        <label htmlFor="as-phone">연락처</label>
        <input id="as-phone" value={f.reporterPhone} maxLength={20} inputMode="tel" onChange={(e) => set({ ...f, reporterPhone: e.target.value })} placeholder="010-0000-0000" />
      </div>
    </div>
  );
}

/** 새 접수. 누가 무엇을 알렸는지만 적고, 방문은 접수한 뒤 이어서 잡는다 */
export function AsNewPanel({ projectId, onClose, onSaved }: { projectId?: string; onClose: () => void; onSaved: (t: AsTicket) => void }) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [f, setF] = useState(() => reportOf(undefined, projectId));
  const [pending, setPending] = useState<{ fileId: string; url: string }[]>([]);
  const [light, setLight] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (projectId) return;
    api<Project[]>('projects')
      .then(setProjects)
      .catch((e: Error) => toast(e.message));
  }, [projectId]);

  const pick = async (files: File[]) => {
    setBusy(true);
    try {
      for (const x of files) {
        const fileId = await uploadAsPhoto(x);
        setPending((ps) => [...ps, { fileId, url: URL.createObjectURL(x) }]);
      }
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const submit = async () => {
    if (busy) return;
    if (!f.projectId) return toast('현장을 골라 주세요.');
    if (!f.title.trim()) return toast('무엇이 문제인지 한 줄로 적어 주세요.');
    setBusy(true);
    try {
      const t = await api<AsTicket>('as', {
        body: {
          projectId: f.projectId,
          title: f.title,
          content: f.content || undefined,
          trade: f.trade || undefined,
          source: f.source,
          reporterName: f.reporterName || undefined,
          reporterPhone: f.reporterPhone || undefined,
          photos: pending.map((p) => ({ fileId: p.fileId, kind: '접수' })),
        },
      });
      toast(`${t.no} 로 접수했어요.`);
      onSaved(t);
    } catch (e) {
      toast((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <>
      <SidePanel
        label="A/S 접수"
        onClose={onClose}
        footer={
          <button className="btn acc" disabled={busy} onClick={() => void submit()}>
            접수
          </button>
        }
      >
        <div>
          <h2>A/S 접수</h2>
          <p className="sub">방문 날짜와 업체는 접수한 다음에 이어서 정해요.</p>
        </div>
        <ReportFields f={f} set={setF}>
          {!projectId && (
            <div className="wide">
              <label htmlFor="as-project">현장</label>
              <select id="as-project" value={f.projectId} onChange={(e) => setF({ ...f, projectId: e.target.value })}>
                <option value="">현장 고르기</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </ReportFields>
        <section>
          <div className="st">
            <h3>사진 (선택)</h3>
          </div>
          <div className="lk-asx-photos">
            {pending.map((p, i) => (
              <Thumb key={p.fileId} url={p.url} alt="접수 사진" onClick={() => setLight(i)} />
            ))}
            <button type="button" className="add" disabled={busy} onClick={() => file.current?.click()}>
              <Icon name="plus" size={18} />
              사진 추가
            </button>
          </div>
          <input
            ref={file}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={(e) => {
              void pick([...(e.target.files ?? [])]);
              e.target.value = '';
            }}
          />
        </section>
      </SidePanel>
      {light != null && <Lightbox items={pending.map((p) => ({ url: p.url, caption: '접수' }))} index={light} onIndex={setLight} onClose={() => setLight(null)} />}
    </>
  );
}

/** 접수 한 건. 접수 → 방문 예정 → 처리 완료 중 지금 단계에서 정할 것만 적는다 */
export function AsSide({
  t,
  showProject,
  canWrite,
  canSeeCost,
  nav,
  next,
  onClose,
  onSaved,
  onDeleted,
}: {
  t: AsTicket;
  showProject: boolean;
  canWrite: boolean;
  canSeeCost: boolean;
  nav?: { group: string; at: number; total: number; onGo: (step: 1 | -1) => void };
  /** 한 단계를 끝낸 뒤 이어서 볼 다음 접수 */
  next?: { label: string; onGo: () => void };
  onClose: () => void;
  onSaved: (t: AsTicket) => void;
  onDeleted: (id: string) => void;
}) {
  const vendors = useVendorOptions();
  const managers = useManagers();
  const [mode, setMode] = useState<Mode>(null);
  const [r, setR] = useState(() => reportOf(t));
  const [v, setV] = useState(() => visitOf(t));
  const [d, setD] = useState(() => doneOf(t));
  /** 방금 넘긴 단계. 되돌리기를 보여 준다 */
  const [just, setJust] = useState<AsStatusKey | null>(null);
  const [menu, setMenu] = useState(false);
  const [del, setDel] = useState(false);
  const [delPhoto, setDelPhoto] = useState<string | null>(null);
  const [light, setLight] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const kindOf = (s: AsStatusKey) => (s === 'RECEIVED' ? '접수' : '처리 후');
  const [kind, setKind] = useState<string>(kindOf(t.status));
  const file = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLSpanElement>(null);

  const reset = (x: AsTicket) => {
    setR(reportOf(x));
    setV(visitOf(x));
    setD(doneOf(x));
    setMode(null);
    setKind(kindOf(x.status));
  };
  /** 적던 것은 버리고 그 묶음을 펼친다 */
  const edit = (m: Mode) => {
    reset(t);
    setMode(m);
  };
  // 다른 접수로 넘어가면 적던 칸을 새로 채운다
  const [seen, setSeen] = useState(t.id);
  if (seen !== t.id) {
    setSeen(t.id);
    reset(t);
    setJust(null);
    setMenu(false);
  }
  useEffect(() => {
    if (!menu) return;
    const off = (e: MouseEvent) => !menuRef.current?.contains(e.target as Node) && setMenu(false);
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // 패널까지 닫히지 않게 메뉴만 접는다
      e.stopImmediatePropagation();
      setMenu(false);
    };
    document.addEventListener('mousedown', off);
    window.addEventListener('keydown', esc, true);
    return () => {
      document.removeEventListener('mousedown', off);
      window.removeEventListener('keydown', esc, true);
    };
  }, [menu]);

  const patch = async (body: Record<string, unknown>, msg?: string) => {
    if (busy) return;
    setBusy(true);
    try {
      const x = await api<AsTicket>(`as/${t.id}`, { method: 'PATCH', body });
      onSaved(x);
      reset(x);
      setJust(x.status !== t.status && !msg ? x.status : null);
      if (msg) toast(msg);
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const saveReport = () => {
    if (!r.title.trim()) return toast('무엇이 문제인지 한 줄로 적어 주세요.');
    void patch({ title: r.title, content: r.content, trade: r.trade || null, source: r.source, reporterName: r.reporterName || null, reporterPhone: r.reporterPhone || null }, '고친 내용을 저장했어요.');
  };
  const crew = { vendorId: v.vendorId || null, assigneeId: v.assigneeId || null };
  /** 날짜는 아직인데 업체 · 담당만 정한 경우 */
  const crewOnly = t.status === 'RECEIVED' && !v.visitAt && (v.vendorId !== (t.vendorId ?? '') || v.assigneeId !== (t.assigneeId ?? ''));
  const saveVisit = () => {
    if (crewOnly) return void patch(crew, '업체와 담당을 저장했어요. 방문 날짜는 정해지면 넣어 주세요.');
    if (!v.visitAt) return toast('방문 날짜를 골라 주세요.');
    const body = { ...crew, visitAt: new Date(v.visitAt).toISOString() };
    void (t.status === 'RECEIVED' ? patch({ ...body, status: 'SCHEDULED' }) : patch(body, '방문 일정을 바꿨어요.'));
  };
  const saveDone = () => {
    const body = { resolution: d.resolution || null, charged: d.charged, ...(canSeeCost ? { cost: d.cost ? num(d.cost) : null } : {}) };
    void (t.status === 'DONE' ? patch(body, '고친 내용을 저장했어요.') : patch({ ...body, status: 'DONE' }));
  };
  /** 앞 단계로. 접수로 가면 잡아 둔 방문은 비운다 */
  const back = (to: AsStatusKey) => void patch(to === 'RECEIVED' ? { status: to, visitAt: null } : { status: to }, `'${AS_STATUS[to]}'${to === 'SCHEDULED' ? '으로' : '로'} 되돌렸어요.`);
  const reopen: AsStatusKey = t.visitAt ? 'SCHEDULED' : 'RECEIVED';

  const upload = async (files: File[]) => {
    setBusy(true);
    try {
      for (const x of files) {
        const fileId = await uploadAsPhoto(x);
        onSaved(await api<AsTicket>(`as/${t.id}/photos`, { body: { photos: [{ fileId, kind }] } }));
      }
      if (files.length) toast('사진을 붙였어요.');
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  /** 방문 날이 되면 처리 내용 칸을 먼저 펼친다 */
  const due = t.status === 'SCHEDULED' && !!t.visitAt && day(t.visitAt) <= today();
  const card: Mode = !canWrite ? null : (mode ?? (t.status === 'RECEIVED' ? 'visit' : due && !just ? 'done' : null));
  const step = t.status === 'DONE' ? 2 : t.status === 'SCHEDULED' ? 1 : 0;
  const crewText = [t.vendor?.name, t.assigneeName && `담당 ${t.assigneeName}`].filter(Boolean).join(' · ');
  const nextBtn = just && next && (
    <button className="btn acc" data-leave onClick={next.onGo}>
      다음: {next.label}
    </button>
  );
  const doneLabel = t.status === 'DONE' ? '고친 내용 저장' : '처리 완료로';

  const footer = !canWrite ? null : mode ? (
    <div className="two">
      <button className="btn" onClick={() => reset(t)}>
        취소
      </button>
      <button className="btn acc" disabled={busy} onClick={mode === 'report' ? saveReport : mode === 'visit' ? saveVisit : saveDone}>
        {mode === 'done' ? doneLabel : '고친 내용 저장'}
      </button>
    </div>
  ) : t.status === 'RECEIVED' ? (
    <div className="two half">
      <button className="btn" data-leave onClick={() => edit('done')}>
        바로 처리 완료
      </button>
      <button className="btn acc" disabled={busy} onClick={saveVisit}>
        {crewOnly ? '업체 · 담당만 저장' : '방문 예정으로'}
      </button>
    </div>
  ) : card === 'done' ? (
    <button className="btn acc" disabled={busy} onClick={saveDone}>
      처리 완료로
    </button>
  ) : t.status === 'SCHEDULED' ? (
    <div className={nextBtn ? 'two half' : 'one'}>
      <button className="btn" onClick={() => edit('done')}>
        처리 내용 적기
      </button>
      {nextBtn}
    </div>
  ) : t.status === 'CANCELED' ? (
    <button className="btn" disabled={busy} onClick={() => back(reopen)}>
      다시 {AS_STATUS[reopen]}{reopen === 'SCHEDULED' ? '으로' : '로'}
    </button>
  ) : (
    nextBtn || null
  );

  return (
    <>
      <SidePanel
        label={`A/S ${t.no}`}
        nav={nav}
        onClose={onClose}
        footer={footer}
        actions={
          canWrite && (
            <span className="lk-state" ref={menuRef}>
              <button className="ic" aria-label="더보기" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((x) => !x)}>
                <Icon name="more" />
              </button>
              {menu && (
                <span className="lk-menu" role="menu" onClick={() => setMenu(false)}>
                  {t.status === 'DONE' && (
                    <button role="menuitem" data-leave onClick={() => back(reopen)}>
                      {AS_STATUS[reopen]}{reopen === 'SCHEDULED' ? '으로' : '로'} 되돌리기
                    </button>
                  )}
                  {t.status === 'SCHEDULED' && (
                    <button role="menuitem" data-leave onClick={() => back('RECEIVED')}>
                      접수로 되돌리기
                    </button>
                  )}
                  {t.status !== 'CANCELED' && t.status !== 'DONE' && (
                    <button role="menuitem" data-leave onClick={() => void patch({ status: 'CANCELED' })}>
                      접수 취소
                    </button>
                  )}
                  <button role="menuitem" className="red" onClick={() => setDel(true)}>
                    지우기
                  </button>
                </span>
              )}
            </span>
          )
        }
      >
        <div>
          <div className="nm">
            <h2>{t.title}</h2>
            <span className={`tag ${AS_TONE[t.status]}`}>{AS_STATUS[t.status]}</span>
          </div>
          <p className="sub">{[t.no, t.trade, `${md(t.createdAt)} 접수`, t.source].filter(Boolean).join(' · ')}</p>
        </div>

        {t.status !== 'CANCELED' && (
          <ol className="lk-as-steps" aria-label="진행 단계">
            {(['RECEIVED', 'SCHEDULED', 'DONE'] as const).map((k, i) => (
              <li key={k} className={i <= step ? 'on' : ''} aria-current={i === step ? 'step' : undefined}>
                {i + 1} {AS_STATUS[k]}
              </li>
            ))}
          </ol>
        )}

        {t.status === 'CANCELED' && (
          <div className="now">
            <b>취소한 접수예요</b>
            <p>고객 페이지에는 보이지 않아요.</p>
          </div>
        )}

        {t.status === 'SCHEDULED' && t.visitAt && mode !== 'visit' && (
          <div className={`now ${just === 'SCHEDULED' ? 'ok' : ''}`} role={just ? 'status' : undefined}>
            <b>
              <Icon name={just ? 'check' : 'cal'} size={16} />
              {`${mdt(t.visitAt)} 방문${just ? '으로 잡았어요' : ''}`}
            </b>
            <p>{crewText || '업체와 담당을 아직 정하지 않았어요.'}</p>
            {canWrite && !mode && (
              <div className="row">
                <button className="btn sm" data-leave onClick={() => edit('visit')}>
                  방문 바꾸기
                </button>
                <MessageButton kind="as.visit" refId={t.id} label="방문 안내 문자" className="btn sm" />
                {just && (
                  <button className="btn sm" disabled={busy} onClick={() => back('RECEIVED')}>
                    되돌리기
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {t.status === 'DONE' && mode !== 'done' && (
          <div className={`now ${just ? 'ok' : ''}`} role={just ? 'status' : undefined}>
            <b>
              <Icon name="check" size={16} />
              {just ? '처리 완료로 바꿨어요' : `${t.doneAt ? `${md(t.doneAt)}에 ` : ''}처리했어요`}
            </b>
            <p>{t.resolution || '처리 내용을 아직 적지 않았어요.'}</p>
            <p className="sm mut">{[t.charged ? '유상' : '무상', canSeeCost && t.cost != null ? `비용 ${full(t.cost)}원` : '', crewText].filter(Boolean).join(' · ')}</p>
            {canWrite && !mode && (
              <div className="row">
                <button className="btn sm" onClick={() => edit('done')}>
                  처리 내용 고치기
                </button>
                <MessageButton kind="as.done" refId={t.id} label="완료 안내 문자" className="btn sm" />
                {just && (
                  <button className="btn sm" disabled={busy} onClick={() => back(reopen)}>
                    되돌리기
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {card === 'visit' && (
          <section className="lk-as-card">
            <div className="st">
              <h3>{t.status === 'RECEIVED' ? '방문을 잡아 주세요' : '방문 바꾸기'}</h3>
              {t.status === 'RECEIVED' && <MessageButton kind="as.received" refId={t.id} label="접수 안내 문자" />}
            </div>
            <div>
              <label>방문 일시</label>
              <DateTimeInput value={v.visitAt} onChange={(e) => setV({ ...v, visitAt: e.target.value })} />
            </div>
            <div>
              <label htmlFor="as-vendor">처리 업체</label>
              <select id="as-vendor" value={v.vendorId} onChange={(e) => setV({ ...v, vendorId: e.target.value })}>
                <option value="">고르지 않음</option>
                {vendors.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name} · {x.trade}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="as-staff">담당 직원</label>
              <select id="as-staff" value={v.assigneeId} onChange={(e) => setV({ ...v, assigneeId: e.target.value })}>
                <option value="">고르지 않음</option>
                {managers.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>
          </section>
        )}

        {card === 'done' && (
          <section className="lk-as-card">
            <h3>{t.status === 'DONE' ? '처리 내용 고치기' : '어떻게 처리했나요'}</h3>
            <div>
              <label htmlFor="as-res">처리 내용 (고객 페이지에도 보여요)</label>
              <textarea id="as-res" rows={3} maxLength={2000} value={d.resolution} onChange={(e) => setD({ ...d, resolution: e.target.value })} placeholder="예: 실리콘 제거 후 방곰팡이 실리콘 재시공" />
            </div>
            <div className="fg fg2">
              <div>
                <label>비용 처리</label>
                <div className="seg" role="group" aria-label="비용 처리">
                  <button type="button" className={!d.charged ? 'on' : ''} aria-pressed={!d.charged} onClick={() => setD({ ...d, charged: false })}>
                    무상
                  </button>
                  <button type="button" className={d.charged ? 'on' : ''} aria-pressed={d.charged} onClick={() => setD({ ...d, charged: true })}>
                    유상
                  </button>
                </div>
              </div>
              {canSeeCost && (
                <div>
                  <label htmlFor="as-cost">처리 비용 (원)</label>
                  <input id="as-cost" inputMode="numeric" value={d.cost} placeholder="0" onChange={(e) => setD({ ...d, cost: e.target.value.replace(/\D/g, '') ? full(num(e.target.value)) : '' })} />
                </div>
              )}
            </div>
            {t.warranty.inWarranty === false && <p className="sm red">보증이 지난 뒤 들어온 접수예요. 유상인지 확인해 주세요.</p>}
          </section>
        )}

        {mode === 'report' ? (
          <section>
            <div className="st">
              <h3>접수 내용 고치기</h3>
            </div>
            <ReportFields f={r} set={setR} />
          </section>
        ) : (
          <section>
            <div className="st">
              <h3>접수 내용</h3>
              {canWrite && !mode && (
                <button className="btn sm ghost" data-leave onClick={() => edit('report')}>
                  <Icon name="pen" size={16} />
                  고치기
                </button>
              )}
            </div>
            <p className={`lk-as-txt ${t.content ? '' : 'mut'}`}>{t.content || '자세한 내용은 적지 않았어요.'}</p>
            {(t.reporterName || t.reporterPhone) && (
              <div className="log row">
                <div className="grow">
                  <p>{t.reporterName || '알린 사람'}</p>
                  {t.reporterPhone && <span className="sm mut">{tel(t.reporterPhone)}</span>}
                </div>
                {t.reporterPhone && (
                  <a className="btn sm" href={`tel:${t.reporterPhone}`}>
                    전화 걸기
                  </a>
                )}
              </div>
            )}
          </section>
        )}

        <section>
          <div className="st">
            <h3>사진 {t.photos.length || ''}</h3>
            {canWrite && (
              <select className="lk-as-kind" data-guard-skip aria-label="붙일 사진 종류" value={kind} onChange={(e) => setKind(e.target.value)}>
                {AS_PHOTO_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {k} 사진
                  </option>
                ))}
              </select>
            )}
          </div>
          <div className="lk-asx-photos">
            {t.photos.map((p, i) => (
              <Thumb key={p.id} url={p.url} alt={`${p.kind} 사진 크게 보기`} onClick={() => setLight(i)}>
                <span className="k">{p.kind}</span>
              </Thumb>
            ))}
            {canWrite && (
              <button type="button" className="add" disabled={busy} onClick={() => file.current?.click()}>
                <Icon name="plus" size={18} />
                사진 추가
              </button>
            )}
          </div>
          {!canWrite && !t.photos.length && <p className="mut">사진이 없어요.</p>}
          <input
            ref={file}
            data-guard-skip
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={(e) => {
              void upload([...(e.target.files ?? [])]);
              e.target.value = '';
            }}
          />
        </section>

        <section>
          <div className="st">
            <h3>현장</h3>
            {showProject && (
              <Link className="btn sm ghost" href={`/proj/${t.project.id}`}>
                <Icon name="ext" size={16} />
                현장 열기
              </Link>
            )}
          </div>
          <dl className="kv">
            <dt>현장</dt>
            <dd>{t.project.name}</dd>
            <dt>주소</dt>
            <dd>{t.project.address || '–'}</dd>
            <dt>보증</dt>
            <dd className={t.warranty.inWarranty === false ? 'red' : ''}>{!t.warranty.end ? '준공일이 없어 계산하지 못했어요' : t.warranty.inWarranty ? `${md(t.warranty.end)}까지` : `${md(t.warranty.end)}에 끝났어요`}</dd>
          </dl>
        </section>
      </SidePanel>
      {del && (
        <Confirm
          title="이 접수를 지울까요?"
          body={`${t.no} ${t.title}. 사진도 함께 지워지고 되돌릴 수 없어요. 잘못 넣은 게 아니면 '접수 취소'로 남겨 두세요.`}
          yes="지우기"
          danger
          onClose={() => setDel(false)}
          onYes={async () => {
            await api(`as/${t.id}`, { method: 'DELETE' });
            toast('지웠어요.');
            onDeleted(t.id);
          }}
        />
      )}
      {delPhoto && (
        <Confirm
          title="이 사진을 지울까요?"
          body="지우면 되돌릴 수 없어요."
          yes="지우기"
          danger
          onClose={() => setDelPhoto(null)}
          onYes={async () => {
            onSaved(await api<AsTicket>(`as/${t.id}/photos/${delPhoto}`, { method: 'DELETE' }));
            toast('사진을 지웠어요.');
          }}
        />
      )}
      {light != null && t.photos[light] && (
        <Lightbox
          items={t.photos.map((p) => ({ url: p.url, caption: p.kind }))}
          index={light}
          onIndex={setLight}
          onClose={() => setLight(null)}
          extra={
            canWrite && (
              <button
                className="btn sm"
                onClick={() => {
                  setDelPhoto(t.photos[light].id);
                  setLight(null);
                }}
              >
                사진 지우기
              </button>
            )
          }
        />
      )}
    </>
  );
}
