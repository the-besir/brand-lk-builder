/**
 * 서버 작업 대기열의 작업 종류. 시간이 걸리거나 밖과 주고받는 일은 server 가 작업으로 만들고,
 * 같은 server 코드의 작업 처리기(JobWorker)가 가져가 처리한다.
 * 수플렉스·오톤도·오늘의집 수집(명세 "연동·자동화")은 6단계에서 여기에 더한다.
 */
export const JOB_KINDS = ['account.check', 'naver.place-stats', 'naver.land-plan', 'design.pano'] as const;

/** 맥미니 수집기(the-besir-collector, 규격 docs/CONTRACT.md v1)가 가져가는 작업. 서버 작업 처리기는 맡지 않는다 */
/** naver.land-plan: 네이버 부동산 단지 검색 · 평형별 평면도 그림 주소 (3D 스튜디오 '주소로 평면도') */
/** design.pano: 3D 시안의 방마다 360° 실사 굽기 (맥미니 브라우저가 admin /bake 페이지를 열어 그래픽카드로 굽고 올린다) */
export const COLLECTOR_KINDS = ['naver.place-stats', 'naver.land-plan', 'design.pano'] as const;
export type CollectorKind = (typeof COLLECTOR_KINDS)[number];

export type JobKind = (typeof JOB_KINDS)[number];

export type JobStatus = 'QUEUED' | 'LEASED' | 'RUNNING' | 'DONE' | 'FAILED' | 'CANCELED';
