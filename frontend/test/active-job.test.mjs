// 문서 화면이 진행 중인 생성 작업을 찾는 규칙 (lib/active-job.ts)
import { it } from 'node:test';
import assert from 'node:assert/strict';
import { pickActiveJobId } from '../lib/active-job.ts';

it('다른 종류의 작업이 먼저 있어도 이 문서의 작업을 찾는다', () => {
  const jobs = [
    { id: '1', job_type: 'design_gen', status: 'running' },
    { id: '2', job_type: 'plan_gen', status: 'queued' },
  ];
  assert.equal(pickActiveJobId(jobs, 'plan_gen'), '2');
});

it('끝난 작업뿐이면 없다', () => {
  assert.equal(pickActiveJobId(['done', 'failed', 'skipped'].map(status => ({ id: status, job_type: 'plan_gen', status })), 'plan_gen'), null);
  assert.equal(pickActiveJobId([], 'plan_gen'), null);
});
