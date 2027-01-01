/**
 * 서버 작업 대기열의 작업 종류. 시간이 걸리거나 밖과 주고받는 일은 server 가 작업으로 만들고,
 * 같은 server 코드의 작업 처리기(JobWorker)가 가져가 처리한다.
 * 오늘의집 수집(명세 "연동·자동화")은 6단계에서 여기에 더한다. 수플렉스·오톤도는 참고 사이트라 연동하지 않는다.
 */
export const JOB_KINDS = [
  'account.check',
  'naver.place-stats',
  'naver.land-plan',
  'ohou.inquiries',
  'naver.login',
  'naver.bizes',
  'naver.reviews',
  'naver.review-reply',
] as const;

/** 맥미니 수집기(the-besir-collector, 규격 docs/CONTRACT.md v1)가 가져가는 작업. 서버 작업 처리기는 맡지 않는다 */
/** naver.land-plan: 네이버 부동산 단지 검색 · 평형별 평면도 그림 주소 (3D 스튜디오 '주소로 평면도') */
/** naver.*: 네이버 플레이스 개발사 계정 로그인 · 관리 업체(플레이스) 목록 · 방문자 리뷰 · 리뷰 답글 (2027-01-01) */
export const COLLECTOR_KINDS = [
  'naver.land-plan',
  'ohou.inquiries',
  'naver.login',
  'naver.bizes',
  'naver.reviews',
  'naver.review-reply',
] as const;
export type CollectorKind = (typeof COLLECTOR_KINDS)[number];

export type JobKind = (typeof JOB_KINDS)[number];

export type JobStatus = 'QUEUED' | 'LEASED' | 'RUNNING' | 'DONE' | 'FAILED' | 'CANCELED';
