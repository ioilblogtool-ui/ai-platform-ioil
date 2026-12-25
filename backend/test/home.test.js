// 통합 홈에 무엇을 보여 줄지 고르는 규칙 (lib/home.js)
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { failedJobs, pendingDocuments, deadlineJobs, newRecommended, approvedImprovements, kstDayStart } = require('../lib/home');

const at = (day) => `2026-12-${String(day).padStart(2, '0')}T00:00:00+00:00`;
const NOW = Date.parse('2026-12-20T16:00:00Z'); // 한국 시간 12월 21일 01시
const ids = (g) => g.items.map((i) => i.id);

describe('작업 실패', () => {
  const job = (id, status, day, over = {}) => ({ id, status, updated_at: at(day), content_item_id: 'c1', job_type: 'plan_gen', content_items: { title: '예시', status: 'idea' }, ...over });
  it('실패한 뒤 다시 만들었으면 뺀다', () => {
    for (const status of ['queued', 'running', 'done']) assert.equal(failedJobs([job('a', 'failed', 1), job('b', status, 2)]).total, 0);
    assert.deepEqual(ids(failedJobs([job('a', 'done', 1), job('b', 'failed', 2)])), ['b']);
  });
  it('같은 작업의 실패는 한 번만, 다른 작업은 따로 알린다', () => {
    const g = failedJobs([job('a', 'failed', 1), job('b', 'failed', 3), job('c', 'failed', 2, { job_type: 'design_gen' })]);
    assert.deepEqual(ids(g), ['b', 'c']);
  });
  it('예전 실패를 나중에 건너뛰어도 새 실패는 남는다', () => {
    assert.deepEqual(ids(failedJobs([job('a', 'skipped', 5), job('b', 'failed', 2)])), ['b']);
  });
  it('보관한 콘텐츠는 빼고, 콘텐츠 없는 작업은 각각 알린다', () => {
    assert.equal(failedJobs([job('a', 'failed', 1, { content_items: { title: '예시', status: 'archived' } })]).total, 0);
    const none = { content_item_id: null, content_items: null };
    assert.equal(failedJobs([job('a', 'failed', 1, none), job('b', 'failed', 2, none)]).total, 2);
  });
  it('세 건까지만 보내고 전체 개수를 알린다', () => {
    const g = failedJobs([1, 2, 3, 4, 5].map((n) => job(`j${n}`, 'failed', n, { content_item_id: `c${n}` })));
    assert.deepEqual([g.total, ids(g)], [5, ['j5', 'j4', 'j3']]);
  });
});

describe('승인 대기', () => {
  const doc = (id, status, day, over = {}) => ({ id, status, updated_at: at(day), content_item_id: 'c1', doc_type: 'plan', content_items: { title: '예시', status: 'idea' }, ...over });
  it('같은 종류는 최신 문서만 본다', () => {
    assert.equal(pendingDocuments([doc('a', 'draft', 1), doc('b', 'approved', 2)]).total, 0);
    assert.deepEqual(ids(pendingDocuments([doc('a', 'approved', 1), doc('b', 'reviewed', 2)])), ['b']);
  });
  it('이미 지난 단계와 보관한 콘텐츠의 문서는 뺀다', () => {
    for (const status of ['planned', 'deployed', 'archived']) {
      assert.equal(pendingDocuments([doc('a', 'draft', 1, { content_items: { title: '예시', status } })]).total, 0);
    }
  });
});

describe('공고', () => {
  const job = (id, over = {}) => ({ id, company: '예시회사', title: '개발자', source_key: 's', mark: null, deadline: null, closed_at: null, judgement: { verdict: '추천' }, ...over });
  it('마감은 한국 날짜로 오늘부터 3일까지, 가까운 순서다', () => {
    const g = deadlineJobs([
      job('late', { deadline: '2026-12-25' }), job('edge', { deadline: '2026-12-24' }), job('today', { deadline: '2026-12-21' }),
      job('past', { deadline: '2026-12-20' }), job('always'), job('closed', { deadline: '2026-12-22', closed_at: at(20) }),
    ], NOW);
    assert.deepEqual(g.items.map((i) => [i.id, i.daysLeft]), [['today', 0], ['edge', 3]]);
  });
  it('새 추천 공고는 한 줄로 묶고, 표시했거나 처음 수집한 출처의 공고는 뺀다', () => {
    const jobs = [job('a'), job('b'), job('c', { mark: 'hidden' }), job('d', { judgement: null }), job('e', { judgement: { verdict: '검토' } }), job('f', { source_key: 'first' }), job('g', { deadline: '2026-12-20' })];
    assert.deepEqual(newRecommended(jobs, at(20), new Set(['first']), NOW), { kind: 'recruit_new', total: 1, items: [{ count: 2, at: at(20) }] });
    assert.equal(newRecommended([], null, new Set(), NOW).total, 0);
  });
  it('한국 날짜가 시작하는 시각', () => {
    assert.equal(kstDayStart('2026-12-20T16:00:00Z'), '2026-12-20T15:00:00.000Z');
    assert.equal(kstDayStart('2026-12-20T14:59:00Z'), '2026-12-19T15:00:00.000Z');
  });
});

it('승인된 개선은 메모 없이 개수만 준다', () => {
  assert.deepEqual(approvedImprovements([{ updated_at: at(1), method_note: '메모' }, { updated_at: at(3) }]), { kind: 'improvement_approved', total: 1, items: [{ count: 2, at: at(3) }] });
  assert.equal(approvedImprovements([]).total, 0);
});
