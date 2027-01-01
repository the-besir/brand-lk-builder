'use client';

import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { MSG_KINDS, MSG_MAX_BYTES, MSG_SMS_BYTES, MSG_STATUS, msgBytes, type MsgKind, type MsgStatusKey } from '@the-besir/shared';
import { toast } from '@the-besir/ui';
import { api, writeClipboard } from '@the-besir/web/client';

interface MsgRow {
  id: string;
  toName: string;
  toMask: string;
  text: string;
  status: MsgStatusKey;
  channel: 'alimtalk' | 'sms';
  manual: boolean;
  error: string | null;
  reason: string | null;
  sentAt: string | null;
  byName: string | null;
  createdAt: string;
}
interface Draft {
  kind: MsgKind;
  ref: string;
  toName: string;
  toMask: string | null;
  text: string;
  /** alimtalk: 카카오가 검수한 문구 그대로 나가 고칠 수 없다. sms: 고쳐서 보낸다 */
  channel: 'alimtalk' | 'sms';
  /** 문자로 가는 까닭 (알림톡 템플릿이 승인 전 등) */
  why: string | null;
  /** 직접 보낼 때 쓰는 문자 문구 (주소가 들어 있다) */
  smsText: string;
  /** 알림톡 버튼 수 */
  buttons?: number;
  ready: boolean;
  /** 사무실 > 알림톡 · 문자에서 끈 종류 */
  off: boolean;
  recent: MsgRow[];
}

const TONE: Record<MsgStatusKey, string> = { PENDING: 'yel', APPROVED: 'blu', SENT: 'grn', FAILED: 'red', REJECTED: '' };
const dt = (iso: string) =>
  new Date(iso).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

/**
 * 문자 · 알림톡 보내기를 쓰는지 (2026-12-29 다시 붙임: 솔라피, 카카오 검수를 통과한 안내는 알림톡).
 * 끄면 버튼은 그대로 보이고, 누르면 아직 연결 전이라고 알린다.
 */
export const SMS_ON = true;

/** 문자 보내기 버튼. 누르면 MessageModal */
export function MessageButton({
  kind,
  refId,
  label,
  className = 'btn sm ghost',
  onClose,
}: {
  kind: MsgKind;
  refId: string;
  label?: string;
  className?: string;
  /** 창을 닫을 때 (보낸 뒤 목록을 다시 불러올 때) */
  onClose?: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={className} onClick={() => (SMS_ON ? setOpen(true) : toast('알림톡 · 문자 발송은 아직 연결 전이에요. 연결되면 여기서 바로 보낼 수 있어요.'))}>
        {label ?? '안내 보내기'}
      </button>
      {open &&
        createPortal(
          <MessageModal
            kind={kind}
            refId={refId}
            onClose={() => {
              setOpen(false);
              onClose?.();
            }}
          />,
          document.body,
        )}
    </>
  );
}

/**
 * 문자 · 알림톡 창: 서버가 만든 초안을 바로 보내거나(솔라피 키가 있을 때), 직접 보내고 기록한다.
 * 알림톡은 카카오가 검수한 문구 그대로라 고칠 수 없고, 문자는 고쳐서 보낸다.
 * 받는 번호는 가린 것만 보이고, 다른 번호로 보낼 때만 적는다.
 */
export function MessageModal({ kind, refId, onClose }: { kind: MsgKind; refId: string; onClose: () => void }) {
  const [d, setD] = useState<Draft | null>(null);
  const [err, setErr] = useState('');
  const [text, setText] = useState('');
  const [other, setOther] = useState(false);
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    (keepText: boolean) =>
      api<Draft>(`messages/draft?kind=${kind}&ref=${refId}`)
        .then((x) => {
          setD(x);
          if (!keepText || x.channel === 'alimtalk') setText(x.text);
        })
        .catch((e: Error) => setErr(e.message)),
    [kind, refId],
  );
  useEffect(() => {
    void load(false);
  }, [load]);

  const ata = d?.channel === 'alimtalk';
  const bytes = msgBytes(text);
  const noPhone = !d?.toMask && !other;
  const send = async (manual: boolean) => {
    if (manual && !confirm('직접 보낸 것으로 기록할까요? (솔라피로는 보내지 않아요)')) return;
    if (!manual && !confirm(`${(other ? to.trim() : (d?.toName ?? '받는 사람')).replace(/님$/, '')}님께 ${ata ? '알림톡을' : '문자를'} 지금 보낼까요?`)) return;
    setBusy(true);
    try {
      // 직접 보낸 기록은 주소가 들어 있는 문자 문구로 남긴다
      const body = manual && ata ? (d?.smsText ?? text) : text;
      await api('messages', { body: { kind, ref: refId, text: body, manual, ...(other && to.trim() ? { to: to.trim() } : {}) } });
      toast(manual ? '직접 보낸 것으로 기록했어요.' : '보냈어요.');
      await load(true);
    } catch (e) {
      toast((e as Error).message);
      // 실패한 기록(까닭 포함)도 아래 '이 건으로 보낸 안내'에 바로 보이게
      await load(true).catch(() => undefined);
    } finally {
      setBusy(false);
    }
  };
  const withdraw = async (id: string) => {
    try {
      await api(`messages/${id}/withdraw`, { method: 'POST' });
      toast('요청을 거뒀어요.');
      await load(true);
    } catch (e) {
      toast((e as Error).message);
    }
  };
  const copy = async () => {
    await writeClipboard(ata ? (d?.smsText ?? text) : text);
    toast(ata ? '문자로 보낼 내용(주소 포함)을 복사했어요.' : '문자 내용을 복사했어요.');
  };

  return (
    <div className="modal show" style={{ zIndex: 120 }} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="box col" style={{ gap: 10, maxHeight: '90vh', overflowY: 'auto', maxWidth: 560 }}>
        <div className="row" style={{ gap: 8 }}>
          <h2 style={{ margin: 0 }}>
            {MSG_KINDS[kind].label}
            {d ? (ata ? ' 알림톡' : ' 문자') : MSG_KINDS[kind].label.endsWith('안내') ? '' : ' 안내'}
          </h2>
          <span className="grow" />
          <button className="btn sm ghost" onClick={onClose}>
            닫기
          </button>
        </div>
        {err ? (
          <div className="note red">{err}</div>
        ) : !d ? (
          <div className="sm mut">초안을 만들고 있어요</div>
        ) : (
          <>
            <div className="row wrap" style={{ gap: 8 }}>
              <span className="sm">
                받는 사람 <b>{d.toName}</b> {d.toMask ? <span className="mut">{d.toMask}</span> : <span className="tag red">번호 없음</span>}
              </span>
              <span className="grow" />
              <label className="row sm" style={{ gap: 4, width: 'auto', margin: 0 }}>
                <input type="checkbox" checked={other} onChange={(e) => setOther(e.target.checked)} style={{ width: 'auto' }} />
                다른 번호로
              </label>
            </div>
            {other && <input value={to} inputMode="tel" placeholder="010-0000-0000" onChange={(e) => setTo(e.target.value)} />}
            <textarea rows={Math.min(14, Math.max(6, text.split('\n').length + 1))} value={text} readOnly={ata} onChange={(e) => setText(e.target.value)} />
            {ata ? (
              <div className="xs mut" style={{ marginTop: -4 }}>
                카카오 알림톡으로 가요. 카카오가 검수한 문구라 고칠 수 없어요.{d.buttons ? ' 버튼을 누르면 링크가 열려요.' : ''} 카카오톡을 안 쓰는 번호면 같은 내용이 문자로 가요.
              </div>
            ) : (
              <div className="xs mut" style={{ marginTop: -4 }}>
                <span style={{ color: bytes > MSG_MAX_BYTES ? 'var(--red, #c0392b)' : undefined }}>
                  {bytes.toLocaleString()} / {MSG_MAX_BYTES.toLocaleString()}바이트
                </span>{' '}
                · {bytes > MSG_SMS_BYTES ? '장문(LMS)' : '단문(SMS)'}으로 가요{d.ready && d.why ? ` · 알림톡이 아닌 까닭: ${d.why}` : ''}
              </div>
            )}
            {d.off && <div className="note sm">이 안내는 사무실 &gt; 알림톡 · 문자에서 꺼 두어 보낼 수 없어요. 직접 보냈다면 기록만 남길 수 있어요.</div>}
            {!d.ready && (
              <div className="note sm">
                솔라피 키가 서버에 아직 없어 자동으로 보낼 수 없어요. 내용을 복사해 휴대폰으로 보내고 &lsquo;직접 보냈어요&rsquo;로 기록해 주세요. 키를 넣는 법은 연결 화면에 있어요.
              </div>
            )}
            <div className="row wrap" style={{ gap: 8 }}>
              <button className="btn sm ghost" onClick={copy}>
                복사
              </button>
              <button className="btn sm ghost" disabled={busy || !text.trim()} onClick={() => send(true)}>
                직접 보냈어요
              </button>
              <span className="grow" />
              <button
                className="btn acc"
                disabled={busy || !d.ready || d.off || !text.trim() || (!ata && bytes > MSG_MAX_BYTES) || (noPhone && !other) || (other && !to.trim())}
                onClick={() => send(false)}
                title={!d.ready ? '솔라피 키가 서버에 없어요' : noPhone ? '받는 번호가 없어요' : ''}
              >
                보내기
              </button>
            </div>
            {d.recent.length > 0 && (
              <div className="col" style={{ gap: 6, borderTop: '1px solid var(--line)', paddingTop: 10 }}>
                <span className="b sm">이 건으로 보낸 안내</span>
                {d.recent.map((m) => (
                  <div key={m.id} style={{ display: 'flex', flexDirection: 'column', gap: 2, textAlign: 'left', alignItems: 'stretch' }}>
                    <div className="sm" style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'nowrap', minWidth: 0 }}>
                      <span className={`tag ${TONE[m.status]}`}>{m.manual ? '직접 보냄' : MSG_STATUS[m.status]}</span>
                      {!m.manual && <span className="xs mut">{m.channel === 'alimtalk' ? '알림톡' : '문자'}</span>}
                      <span style={{ whiteSpace: 'nowrap' }}>
                        {m.toName} {m.toMask}
                      </span>
                      <span style={{ flex: 1 }} />
                      <span className="xs mut" style={{ whiteSpace: 'nowrap' }}>
                        {dt(m.sentAt ?? m.createdAt)}
                        {m.byName ? ` · ${m.byName}` : ''}
                      </span>
                      {m.status === 'PENDING' && (
                        <button className="btn sm ghost" onClick={() => withdraw(m.id)}>
                          거두기
                        </button>
                      )}
                    </div>
                    {(m.error || m.reason) && <div className="xs" style={{ color: 'var(--red, #c0392b)' }}>{m.error ?? `반려: ${m.reason}`}</div>}
                    <div className="xs mut" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {m.text.replace(/\n+/g, ' ')}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
