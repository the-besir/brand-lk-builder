/** 기존 앱의 toast(): 화면 아래에 잠깐 뜨는 안내. #toast 스타일은 kk.css 에 있다 */
let timer: ReturnType<typeof setTimeout> | undefined;

export function toast(message: string, ms = 2600) {
  if (typeof document === 'undefined') return;
  let el = document.getElementById('toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    document.body.appendChild(el);
  }
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(timer);
  timer = setTimeout(() => el?.classList.remove('show'), ms);
}
