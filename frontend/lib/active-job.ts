type Job = { id: string; job_type: string; status: string };

/** 작업 목록(최근 순)에서 지금 도는 이 종류의 작업 id. 다른 종류의 작업이 섞여 있어도 찾는다 */
export function pickActiveJobId(jobs: Job[], jobType: string): string | null {
  return jobs.find(j => j.job_type === jobType && (j.status === 'queued' || j.status === 'running'))?.id ?? null;
}
