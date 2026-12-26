'use client';

import { useEffect, useRef, useState } from 'react';
import { SAVED_EVENT } from '@the-besir/web/client';

type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

const LEAVE_WORDS = ['닫기', '취소', '그만두기'];
/** 입력칸이 아니어도 누르면 작성한 것으로 보는 것: 별점 · 날씨 같은 고르기 · 달력 */
const PICKS = '[role="radiogroup"] button, .seg button, .tb-dp-g button, .tb-dp-f .tb-btn-text';

const topModal = () => [...document.querySelectorAll<HTMLElement>('.modal.show')].pop() ?? null;
const skipped = (el: Element) => !!el.closest('[data-guard-skip]');

/**
 * 작성 중인 팝업이 실수로 닫히지 않게 지킨다. 콘솔에 한 번만 둔다.
 * 팝업 안에서 무언가 적거나 고른 뒤 저장하지 않고 바깥 · 닫기 · Esc · 다른 탭을 누르면 먼저 묻는다.
 * 적은 것이 없으면 그대로 닫힌다. 찾기 칸처럼 저장과 상관없는 곳은 data-guard-skip 을 붙인다.
 */
export function UnsavedGuard() {
  const [ask, setAsk] = useState<{ go: () => void } | null>(null);
  const asking = useRef(false);
  asking.current = !!ask;
  const dirty = useRef(new WeakSet<HTMLElement>());
  const keep = useRef<HTMLButtonElement>(null);
  const back = useRef<HTMLElement | null>(null);

  useEffect(() => {
    let pass = false;
    /** 마지막으로 누른 것이 그 팝업의 저장 버튼이었는지. 사진 올리기 같은 중간 저장과 구분한다 */
    let saving: HTMLElement | null = null;
    const isDirty = (m: HTMLElement | null) => !!m && dirty.current.has(m);

    const hold = (e: Event, m: HTMLElement, again: () => void) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      back.current = document.activeElement as HTMLElement | null;
      setAsk({
        go: () => {
          dirty.current.delete(m);
          pass = true;
          again();
          pass = false;
        },
      });
    };

    const onEdit = (e: Event) => {
      const el = e.target as Field;
      const m = el.closest?.<HTMLElement>('.modal.show');
      if (m && !skipped(el)) {
        saving = null;
        dirty.current.add(m);
      }
    };
    const onDown = (e: MouseEvent) => {
      if (pass || asking.current) return;
      const m = topModal();
      if (m && e.target === m && isDirty(m)) hold(e, m, () => m.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })));
    };
    const onClick = (e: MouseEvent) => {
      if (pass || asking.current) return;
      const el = e.target as Element;
      const m = topModal();
      if (!m) return;
      const b = el.closest<HTMLElement>('button');
      if (!b) return;
      if (b.closest('.modal.show') === m && isDirty(m) && (LEAVE_WORDS.includes(b.textContent?.trim() ?? '') || (b.matches('.tabs .tab') && !b.matches('.on')))) {
        return hold(e, m, () => b.click());
      }
      if (b.matches(PICKS) && !skipped(b)) dirty.current.add(m);
      saving = b.matches('.btn.acc') && b.closest('.modal.show') === m ? m : null;
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || pass) return;
      if (asking.current) {
        e.preventDefault();
        e.stopImmediatePropagation();
        setAsk(null);
        back.current?.focus();
        return;
      }
      if (document.querySelector('.tb-dp')) return;
      const m = topModal();
      if (m && isDirty(m)) hold(e, m, () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
    };
    const onSaved = () => {
      if (saving) dirty.current.delete(saving);
      saving = null;
    };

    window.addEventListener('input', onEdit, true);
    window.addEventListener('change', onEdit, true);
    window.addEventListener('mousedown', onDown, true);
    window.addEventListener('click', onClick, true);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener(SAVED_EVENT, onSaved);
    return () => {
      window.removeEventListener('input', onEdit, true);
      window.removeEventListener('change', onEdit, true);
      window.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('click', onClick, true);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener(SAVED_EVENT, onSaved);
    };
  }, []);

  useEffect(() => {
    if (ask) keep.current?.focus();
  }, [ask]);

  if (!ask) return null;
  const stay = () => {
    setAsk(null);
    back.current?.focus();
  };
  return (
    <div className="lk-ask" onMouseDown={(e) => e.target === e.currentTarget && stay()}>
      <div className="box" role="alertdialog" aria-modal="true" aria-labelledby="lk-ask-t" aria-describedby="lk-ask-d">
        <h2 id="lk-ask-t">작성을 마치지 않았어요</h2>
        <p id="lk-ask-d">지금 나가면 적은 내용이 저장되지 않아요. 그래도 나갈까요?</p>
        <div className="row">
          <button
            className="btn"
            onClick={() => {
              setAsk(null);
              ask.go();
            }}
          >
            저장하지 않고 나가기
          </button>
          <button ref={keep} className="btn acc" onClick={stay}>
            계속 작성
          </button>
        </div>
      </div>
    </div>
  );
}
