/**
 * 더비서 control 과 브랜드 server 사이 계약 (control 이 생기면 쓴다).
 */
export interface OpsReport {
  brand: string;
  version: string;
  at: string;
  db: 'ok' | 'down';
  redis: 'ok' | 'down';
  jobs: { queued: number; running: number; failed24h: number };
  routines: { key: string; lastRunAt: string | null; lastStatus: string | null }[];
  counts: { pendingApprovals: number; failedJobs24h: number };
}
