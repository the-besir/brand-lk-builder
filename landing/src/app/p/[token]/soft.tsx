import { Fragment } from 'react';

/** 파일 이름처럼 띄어쓰기 없는 긴 글을 _ - . 뒤에서 자연스럽게 꺾는다 */
export function Soft({ t }: { t: string }) {
  return t.split(/(?<=[_.-])/).map((x, i) => (
    <Fragment key={i}>
      {i > 0 && <wbr />}
      {x}
    </Fragment>
  ));
}

/** 계좌: 은행 · 번호 · 예금주를 띄어쓴 자리에서만 꺾는다 */
export function Account({ t }: { t: string }) {
  return t.split(' ').map((x, i) => (
    <Fragment key={i}>
      {i > 0 && ' '}
      <span className="nb">{x}</span>
    </Fragment>
  ));
}
