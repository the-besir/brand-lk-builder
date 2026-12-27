'use client';

import { useEffect, useRef, useState } from 'react';
import { SAVED_EVENT } from '@the-besir/web/client';

type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

const LEAVE_WORDS = ['닫기', '취소', '그만두기'];
/** 입력칸이 아니어도 누르면 작성한 것으로 보는 것: 별점 · 날씨 같은 고르기 · 달력 */
const PICKS = '[role="radiogroup"] button, .seg button, .tb-dp-g button, .tb-dp-f .tb-btn-text, .lk-sp-card button, .lk-sp-cardnew button';

const SHEET = '.modal.show, .lk-side';
/** 옆 패널을 두고 다른 것을 여는 자리 */
const ELSEWHERE = "[data-leave], .lk-lead, .lk-sp-row .body, .lk-sp-tabs .chip, .lk-px-dtabs .tab, .lk-ph-tabs [role='menuitemradio'], tbody tr, a[href]";
/** 맨 위 팝업. 팝업이 없으면 옆 패널 */
const topModal = () => [...document.querySelectorAll<HTMLElement>('.modal.show')].pop() ?? document.querySelector<HTMLElement>('.lk-side');
const skipped = (el: Element) => !!el.closest('[data-guard-skip]');

const HOLD_EVENT = 'lk-hold-page';
/** 화면 하나를 다 쓰는 편집(견적서)에서 다른 화면으로 넘어가는 자리 */
const PAGE_OUT = 'a[href^="/"]:not([target="_blank"]), .bnav2 button:not([aria-haspopup]), [data-leave]';

/** 저장하지 않은 것이 있는 동안 이 화면을 붙든다: 다른 메뉴 · 뒤로 가기는 먼저 묻고, 새로고침 · 탭 닫기는 브라우저가 묻는다 */
export function useHoldPage(dirty: boolean) {
  const now = useRef(dirty);
  now.current = dirty;
  /** 뒤로 가기를 한 번 받아 줄 칸을 넣어 두었는지 */
  const armed = useRef(false);
  useEffect(() => {
    if (!dirty) return;
    const arm = () => {
      if (armed.current) return;
      window.history.pushState(window.history.state, '', location.href);
      armed.current = true;
    };
    arm();
    document.body.dataset.hold = '1';
    const unload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', unload);
    return () => {
      delete document.body.dataset.hold;
      window.removeEventListener('beforeunload', unload);
    };
  }, [dirty]);
  useEffect(() => {
    const pop = () => {
      if (!armed.current) return;
      armed.current = false;
      if (!now.current) return window.history.back();
      window.dispatchEvent(
        new CustomEvent(HOLD_EVENT, {
          detail: {
            go: () => window.history.back(),
            stay: () => {
              window.history.pushState(window.history.state, '', location.href);
              armed.current = true;
            },
          },
        }),
      );
    };
    window.addEventListener('popstate', pop);
    return () => window.removeEventListener('popstate', pop);
  }, []);
}

/**
 * 작성 중인 팝업이 실수로 닫히지 않게 지킨다. 콘솔에 한 번만 둔다.
 * 팝업 안에서 무언가 적거나 고른 뒤 저장하지 않고 바깥 · 닫기 · Esc · 다른 탭을 누르면 먼저 묻는다.
 * 옆 패널(.lk-side)은 목록이 그대로 눌리니, 다른 줄 · 링크 · data-leave 버튼을 누를 때도 묻는다.
 * 적은 것이 없으면 그대로 닫힌다. 찾기 칸처럼 저장과 상관없는 곳은 data-guard-skip 을 붙인다.
 */
export function UnsavedGuard() {
  const [ask, setAsk] = useState<{ go: () => void; stay?: () => void } | null>(null);
  const asking = useRef(false);
  asking.current = !!ask;
  const dirty = useRef(new WeakSet<HTMLElement>());
  const keep = useRef<HTMLButtonElement>(null);
  const back = useRef<HTMLElement | null>(null);
  const stay = () => {
    ask?.stay?.();
    setAsk(null);
    back.current?.focus();
  };
  const stayRef = useRef(stay);
  stayRef.current = stay;

  useEffect(() => {
    let pass = false;
    /** 마지막으로 누른 것이 그 팝업의 저장 버튼이었는지. 사진 올리기 같은 중간 저장과 구분한다 */
    let saving: HTMLElement | null = null;
    const isDirty = (m: HTMLElement | null) => {
      if (!m || !dirty.current.has(m)) return false;
      // 옆 패널은 저장한 뒤에도 열려 있다. 적는 칸이 남아 있지 않으면 잃을 것도 없다
      if (m.matches('.lk-side') && ![...m.querySelectorAll('input, textarea, select')].some((f) => !skipped(f))) {
        dirty.current.delete(m);
        return false;
      }
      return true;
    };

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
      const m = el.closest?.<HTMLElement>(SHEET);
      if (m && !skipped(el)) {
        saving = null;
        dirty.current.add(m);
      }
    };
    const onDown = (e: MouseEvent) => {
      if (pass || asking.current) return;
      const m = topModal();
      if (m?.matches('.modal') && e.target === m && isDirty(m)) hold(e, m, () => m.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })));
    };
    const onClick = (e: MouseEvent) => {
      if (pass || asking.current) return;
      const el = e.target as Element;
      const m = topModal();
      if (document.body.dataset.hold && !e.metaKey && !e.ctrlKey && !e.shiftKey) {
        const out = el.closest<HTMLElement>(PAGE_OUT);
        if (out) return hold(e, document.body, () => out.click());
      }
      if (!m) return;
      const unsaved = isDirty(m);
      if (m.matches('.lk-side') && !el.closest('.modal')) {
        const out = el.closest<HTMLElement>(m.contains(el) ? '[data-leave], a[href^="/"]' : ELSEWHERE);
        if (out && unsaved) return hold(e, m, () => out.click());
      }
      const b = el.closest<HTMLElement>('button');
      if (!b) return;
      if (b.closest(SHEET) === m && unsaved && (LEAVE_WORDS.includes(b.textContent?.trim() ?? '') || (b.matches('.tabs .tab') && !b.matches('.on')))) {
        return hold(e, m, () => b.click());
      }
      if (b.matches(PICKS) && !skipped(b) && (m.matches('.modal') || m.contains(b) || b.closest('.tb-dp'))) dirty.current.add(m);
      saving = b.matches('.btn.acc') && b.closest(SHEET) === m ? m : null;
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || pass) return;
      if (asking.current) {
        e.preventDefault();
        e.stopImmediatePropagation();
        stayRef.current();
        return;
      }
      if (document.querySelector('.tb-dp')) return;
      const m = topModal();
      if (m && isDirty(m)) hold(e, m, () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
    };
    const onHold = (e: Event) => {
      back.current = document.activeElement as HTMLElement | null;
      setAsk((e as CustomEvent<{ go: () => void; stay: () => void }>).detail);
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
    window.addEventListener(HOLD_EVENT, onHold);
    return () => {
      window.removeEventListener('input', onEdit, true);
      window.removeEventListener('change', onEdit, true);
      window.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('click', onClick, true);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener(SAVED_EVENT, onSaved);
      window.removeEventListener(HOLD_EVENT, onHold);
    };
  }, []);

  useEffect(() => {
    if (ask) keep.current?.focus();
  }, [ask]);

  if (!ask) return null;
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
