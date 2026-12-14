/**
 * 서버 작업 대기열의 작업 종류. 시간이 걸리거나 밖과 주고받는 일은 server 가 작업으로 만들고,
 * 같은 server 코드의 작업 처리기(JobWorker)가 가져가 처리한다.
 * 수플렉스·오톤도·오늘의집 수집(명세 "연동·자동화")은 6단계에서 여기에 더한다.
 */
export const JOB_KINDS = ['account.check'] as const;

export type JobKind = (typeof JOB_KINDS)[number];

export type JobStatus = 'QUEUED' | 'LEASED' | 'RUNNING' | 'DONE' | 'FAILED' | 'CANCELED';
