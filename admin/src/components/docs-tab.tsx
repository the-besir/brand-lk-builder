'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { EXPENSE_STATUS, PROJECT_DOC_KINDS, type ExpenseStatusKey } from '@the-besir/shared';
import { Card, Empty, toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { full, md, uploadProjectDoc } from './interior';

interface Docs {
  official: { key: string; label: string; state: string | null; tone: 'grn' | 'yel' | 'w'; date: string | null; href: string }[];
  docs: {
    id: string;
    kind: string;
    title: string;
    note: string | null;
    shared: boolean;
    createdAt: string;
    by: string | null;
    name: string;
    mime: string;
    size: number;
    url: string | null;
  }[];
  receipts:
    | {
        id: string;
        kind: string;
        expenseId: string;
        date: string | null;
        trade: string;
        item: string;
        vendor: string | null;
        amount: number;
        status: ExpenseStatusKey;
        name: string;
        mime: string;
        url: string | null;
      }[]
    | null;
}

const ACCEPT = 'application/pdf,image/jpeg,image/png,image/webp,image/heic';
const size = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1024))}KB`);
const type = (mime: string) => (mime === 'application/pdf' ? 'PDF' : '사진');

/**
 * 현장 '문서함' 탭: 공식 문서(인쇄 · PDF) · 올린 문서(도면 · 허가 등, 고객 페이지 공개 선택) · 지출 첨부(영수증 · 세금계산서)를 한 곳에.
 */
export function DocsTab({ projectId, canWrite }: { projectId: string; canWrite: boolean }) {
  const [d, setD] = useState<Docs | null>(null);
  const [filter, setFilter] = useState<string>('');

  const reload = useCallback(() => {
    api<Docs>(`projects/${projectId}/docs`)
      .then(setD)
      .catch((e: Error) => toast(e.message));
  }, [projectId]);
  useEffect(reload, [reload]);

  const run = async (path: string, method: string, body?: Record<string, unknown>, msg = '저장했어요.') => {
    try {
      setD(await api<Docs>(`projects/${projectId}/docs${path}`, { method, body }));
      toast(msg);
    } catch (e) {
      toast((e as Error).message);
    }
  };

  if (!d) return <Empty>불러오는 중…</Empty>;
  const kinds = [...new Set(d.docs.map((x) => x.kind))];
  const list = filter ? d.docs.filter((x) => x.kind === filter) : d.docs;

  return (
    <div className="col" style={{ gap: 14 }}>
      <Card title="공식 문서">
        <table>
          <thead>
            <tr>
              <th>문서</th>
              <th>상태</th>
              <th>날짜</th>
              <th style={{ width: 110 }} />
            </tr>
          </thead>
          <tbody>
            {d.official.map((o) => (
              <tr key={o.key}>
                <td className="b">{o.label}</td>
                <td>{o.state && <span className={`tag ${o.tone}`}>{o.state}</span>}</td>
                <td className="mut">{o.date ? md(o.date) : '–'}</td>
                <td style={{ textAlign: 'right' }}>
                  <a className="btn sm" href={o.href} target="_blank" rel="noreferrer">
                    보기 · PDF
                  </a>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="xs mut" style={{ marginTop: 8 }}>
          각 문서를 열어 &lsquo;인쇄 · PDF로 저장&rsquo;을 누르면 PDF 로 내려받을 수 있어요. 서명된 문서는 서명 때 내용 그대로 찍혀요.
        </div>
      </Card>

      <Card title={`올린 문서 (${d.docs.length})`}>
        <div className="col" style={{ gap: 12 }}>
          {canWrite && <UploadForm projectId={projectId} onDone={setD} />}
          {kinds.length > 1 && (
            <div className="row" style={{ gap: 6 }}>
              <button className={`btn sm ${filter === '' ? 'acc' : 'ghost'}`} onClick={() => setFilter('')}>
                전체
              </button>
              {kinds.map((k) => (
                <button key={k} className={`btn sm ${filter === k ? 'acc' : 'ghost'}`} onClick={() => setFilter(k)}>
                  {k}
                </button>
              ))}
            </div>
          )}
          {list.length === 0 ? (
            <Empty>도면 · 허가 서류 · 종이 계약서 스캔 같은 파일을 올려 두면 여기서 바로 찾을 수 있어요.</Empty>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>종류</th>
                  <th>문서</th>
                  <th>올린 사람</th>
                  <th title="켜면 손님이 고객 페이지 '문서'에서 볼 수 있어요">고객 페이지</th>
                  {canWrite && <th />}
                </tr>
              </thead>
              <tbody>
                {list.map((x) => (
                  <tr key={x.id}>
                    <td>
                      <span className="tag w">{x.kind}</span>
                    </td>
                    <td>
                      {x.url ? (
                        <a href={x.url} target="_blank" rel="noreferrer" className="b acc">
                          {x.title}
                        </a>
                      ) : (
                        <span className="b">{x.title}</span>
                      )}
                      <span className="xs mut">
                        {' '}
                        · {type(x.mime)} {size(x.size)}
                      </span>
                      {x.note && <div className="xs mut">{x.note}</div>}
                    </td>
                    <td className="sm mut">
                      {x.by ?? '–'} · {md(x.createdAt)}
                    </td>
                    <td>
                      <label className="row sm" style={{ gap: 4, cursor: canWrite ? 'pointer' : 'default' }}>
                        <input
                          type="checkbox"
                          checked={x.shared}
                          disabled={!canWrite}
                          onChange={(e) => run(`/${x.id}`, 'PATCH', { shared: e.target.checked }, e.target.checked ? '고객 페이지에 보여요.' : '고객 페이지에서 내렸어요.')}
                          style={{ width: 'auto' }}
                        />
                        {x.shared ? <span className="tag grn">공개</span> : <span className="mut">비공개</span>}
                      </label>
                    </td>
                    {canWrite && (
                      <td style={{ textAlign: 'right' }}>
                        <button
                          className="btn sm ghost"
                          onClick={() => {
                            if (confirm(`'${x.title}' 문서를 지울까요? 파일도 같이 지워져요.`)) void run(`/${x.id}`, 'DELETE', undefined, '지웠어요.');
                          }}
                        >
                          지우기
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </Card>

      {d.receipts && (
        <Card title={`영수증 · 세금계산서 (${d.receipts.length})`}>
          {d.receipts.length === 0 ? (
            <Empty>발주 · 지출에 붙인 첨부가 없어요. 지출을 기록할 때 영수증 · 세금계산서를 붙이면 여기에 모여요.</Empty>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>날짜</th>
                  <th>공종 · 품목</th>
                  <th>업체</th>
                  <th style={{ textAlign: 'right' }}>금액</th>
                  <th>첨부</th>
                </tr>
              </thead>
              <tbody>
                {d.receipts.map((r) => (
                  <tr key={r.id}>
                    <td className="mut">{r.date ? md(r.date) : '–'}</td>
                    <td>
                      <span className="xs mut">{r.trade} · </span>
                      {r.item}
                    </td>
                    <td>{r.vendor ?? '–'}</td>
                    <td style={{ textAlign: 'right' }}>
                      {full(r.amount)}
                      <div className="xs mut">{EXPENSE_STATUS[r.status]}</div>
                    </td>
                    <td>
                      <span className="tag w">{r.kind}</span>{' '}
                      {r.url ? (
                        <a href={r.url} target="_blank" rel="noreferrer" className="acc sm">
                          {type(r.mime)} 열기
                        </a>
                      ) : (
                        <span className="mut sm">파일 없음</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      )}
    </div>
  );
}

function UploadForm({ projectId, onDone }: { projectId: string; onDone: (d: Docs) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [kind, setKind] = useState<string>(PROJECT_DOC_KINDS[0]);
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [shared, setShared] = useState(false);
  const [busy, setBusy] = useState(false);

  const pick = (f: File | null) => {
    setFile(f);
    if (f && !title) setTitle(f.name.replace(/\.[^.]+$/, '').slice(0, 100));
  };
  const submit = async () => {
    if (!file) return toast('올릴 파일을 골라 주세요.');
    if (!title.trim()) return toast('문서 이름을 적어 주세요.');
    setBusy(true);
    try {
      const fileId = await uploadProjectDoc(file);
      onDone(await api<Docs>(`projects/${projectId}/docs`, { method: 'POST', body: { fileId, kind, title: title.trim(), note: note.trim() || undefined, shared } }));
      toast('올렸어요.');
      setFile(null);
      setTitle('');
      setNote('');
      setShared(false);
      if (ref.current) ref.current.value = '';
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="col" style={{ gap: 8, padding: 12, border: '1px dashed var(--line)', borderRadius: 10 }}>
      <div className="row wrap" style={{ gap: 8 }}>
        <input ref={ref} type="file" accept={ACCEPT} onChange={(e) => pick(e.target.files?.[0] ?? null)} style={{ maxWidth: 260 }} />
        <select value={kind} onChange={(e) => setKind(e.target.value)} style={{ width: 'auto' }}>
          {PROJECT_DOC_KINDS.map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="문서 이름 (예: 평면도 최종)" maxLength={100} style={{ flex: 1, minWidth: 180 }} />
      </div>
      <div className="row wrap" style={{ gap: 8 }}>
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="메모 (선택)" maxLength={300} style={{ flex: 1, minWidth: 180 }} />
        <label className="row sm" style={{ gap: 4, cursor: 'pointer' }}>
          <input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} style={{ width: 'auto' }} />
          고객 페이지에 보이기
        </label>
        <button className="btn acc" disabled={busy || !file} onClick={submit}>
          {busy ? '올리는 중…' : '올리기'}
        </button>
      </div>
      <div className="xs mut">PDF · 사진(jpg · png · webp · heic), 50MB까지. 도면 글씨가 뭉개지지 않게 원본 그대로 올려요.</div>
    </div>
  );
}
