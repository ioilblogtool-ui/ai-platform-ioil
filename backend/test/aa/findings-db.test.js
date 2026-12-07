// Sprint 12 Step 1 — aa_review_findings 마이그레이션과 RPC aa_create_findings의 DB 계약 (D-46 C3)
// API가 아직 없으므로 service role로 RPC·테이블을 직접 확인한다. 브라우저 세션(anon 키)은 모두 거부돼야 한다.
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { dbSkipReason, getTokens, deleteProjects, api, aaDb, USER_A, USER_B, TEST_PREFIX } = require('../helpers/aa-api');

describe('AA findings DB contract (Sprint 12)', { skip: dbSkipReason }, () => {
  const created = [];
  let A, browser, p, q, review, answer, otherAnswer;

  const rpc = (args) => aaDb().rpc('aa_create_findings', args);
  const count = async (projectId) =>
    (await aaDb().from('aa_review_findings').select('id', { count: 'exact', head: true }).eq('project_id', projectId)).count;
  const item = (extra = {}) => ({ title: 'DB 단일 장애점', severity: 'high', componentIds: ['cmp_db'], ...extra });

  async function manualReview(projectId, answerMd) {
    const res = await api(A).post(`/api/aa/projects/${projectId}/reviews/manual`, { bundle: null, answer: { tool: 'Claude', answerMd } });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return res.body.data;   // { id, answerId }
  }

  before(async () => {
    const t = await getTokens();
    A = t.A;
    browser = t.clients.A;
    for (const suffix of ['main', 'other']) {
      const res = await api(A).post('/api/aa/projects', { name: `${TEST_PREFIX} findings-db ${suffix} ${Date.now()}` });
      assert.equal(res.status, 201, JSON.stringify(res.body));
      created.push(res.body.data.id);
      if (suffix === 'main') p = res.body.data; else q = res.body.data;
    }
    const r1 = await manualReview(p.id, '1. DB가 단일 장애점입니다.\n\n2. 캐시 만료 정책이 없습니다.');
    const r2 = await manualReview(p.id, '다른 리뷰의 답변');
    review = r1.id; answer = r1.answerId;
    otherAnswer = r2.answerId;
  });
  after(async () => { await deleteProjects(created); });

  it('creates findings with sequential codes, anchors and excerpt', async () => {
    const { data, error } = await rpc({
      p_project: p.id, p_user: USER_A, p_review: review,
      p_findings: [item({ answerId: answer, excerpt: '1. DB가 단일 장애점입니다.' }), item({ title: '\t 프로젝트 전체 의견 \n', componentIds: [] })],
    });
    assert.equal(error, null, JSON.stringify(error));
    assert.deepEqual(data.map((d) => d.code), ['F-001', 'F-002']);
    const { data: rows } = await aaDb().from('aa_review_findings').select('*').in('id', data.map((d) => d.id)).order('code');
    assert.equal(rows[0].anchor, 'component');
    assert.deepEqual(rows[0].component_ids, ['cmp_db']);
    assert.equal(rows[0].answer_id, answer);
    assert.equal(rows[0].origin, 'external_ai');
    assert.equal(rows[0].status, 'open');
    assert.equal(rows[0].rationale, '');
    assert.equal(rows[1].anchor, 'project');
    assert.equal(rows[1].title, '프로젝트 전체 의견');   // 앞뒤 공백 제거
  });

  it('issues distinct codes for concurrent calls', async () => {
    const results = await Promise.all([1, 2, 3].map(() => rpc({ p_project: p.id, p_user: USER_A, p_review: review, p_findings: [item()] })));
    for (const r of results) assert.equal(r.error, null, JSON.stringify(r.error));
    const codes = results.map((r) => r.data[0].code);
    assert.equal(new Set(codes).size, 3);
  });

  it('saves nothing and consumes no code when one item is invalid', async () => {
    const before = await count(p.id);
    const { data: last } = await aaDb().from('aa_projects').select('seq_counters').eq('id', p.id).single();
    const { error } = await rpc({ p_project: p.id, p_user: USER_A, p_review: review, p_findings: [item(), item({ title: ' \t\n ' })] });
    assert.ok(error, '빈 제목은 실패해야 한다');
    assert.equal(await count(p.id), before);
    const { data: after } = await aaDb().from('aa_projects').select('seq_counters').eq('id', p.id).single();
    assert.deepEqual(after.seq_counters, last.seq_counters);
  });

  it('rejects an answer from another review of the same project (RPC and FK)', async () => {
    const before = await count(p.id);
    const { error } = await rpc({ p_project: p.id, p_user: USER_A, p_review: review, p_findings: [item({ answerId: otherAnswer, excerpt: '다른 리뷰의 답변' })] });
    assert.match(error?.message ?? '', /ANSWER_NOT_IN_REVIEW/);
    // RPC를 거치지 않아도 DB가 막는다
    const direct = await aaDb().from('aa_review_findings').insert({
      review_id: review, project_id: p.id, user_id: USER_A, code: 'F-900', title: 'x', answer_id: otherAnswer, excerpt: 'x',
      component_ids: ['cmp_db'],
    });
    assert.equal(direct.error?.code, '23503', JSON.stringify(direct.error));
    assert.equal(await count(p.id), before);
  });

  it('rejects another user, another project review, and an excerpt without answer', async () => {
    const asB = await rpc({ p_project: p.id, p_user: USER_B, p_review: review, p_findings: [item()] });
    assert.match(asB.error?.message ?? '', /PROJECT_NOT_FOUND/);
    const crossProject = await rpc({ p_project: q.id, p_user: USER_A, p_review: review, p_findings: [item()] });
    assert.match(crossProject.error?.message ?? '', /REVIEW_NOT_FOUND/);
    const noAnswer = await rpc({ p_project: p.id, p_user: USER_A, p_review: review, p_findings: [item({ excerpt: '발췌만' })] });
    assert.match(noAnswer.error?.message ?? '', /EXCERPT_REQUIRES_ANSWER/);
    const empty = await rpc({ p_project: p.id, p_user: USER_A, p_review: review, p_findings: [] });
    assert.match(empty.error?.message ?? '', /INVALID_FINDINGS/);
    assert.equal(await count(q.id), 0);
  });

  it('requires a non-blank reason for rejected and resolved', async () => {
    const { data } = await rpc({ p_project: p.id, p_user: USER_A, p_review: review, p_findings: [item()] });
    const id = data[0].id;
    const set = (patch) => aaDb().from('aa_review_findings').update(patch).eq('id', id);
    assert.equal((await set({ status: 'rejected', reject_reason: ' \n ' })).error?.code, '23514');
    assert.equal((await set({ status: 'resolved', resolve_reason: null })).error?.code, '23514');
    assert.equal((await set({ status: 'resolved', resolve_reason: '\t ' })).error?.code, '23514');
    assert.equal((await set({ status: 'resolved', resolve_reason: 'Replica 추가, v2' })).error, null);
    assert.equal((await set({ status: 'open', resolve_reason: null })).error, null);
  });

  it('keeps a finding when its answer goes and deletes it with the review', async () => {
    const r = await manualReview(p.id, '삭제용 답변');
    const { data } = await rpc({ p_project: p.id, p_user: USER_A, p_review: r.id, p_findings: [item({ answerId: r.answerId, excerpt: '삭제용' })] });
    const id = data[0].id;
    // 답변만 지우면 Finding과 발췌는 남고 answer_id만 비워진다
    assert.equal((await aaDb().from('aa_review_answers').delete().eq('id', r.answerId)).error, null);
    const { data: kept } = await aaDb().from('aa_review_findings').select('answer_id, excerpt').eq('id', id).single();
    assert.equal(kept.answer_id, null);
    assert.equal(kept.excerpt, '삭제용');
    // 리뷰를 지우면 Finding도 함께 지워진다
    assert.equal((await aaDb().from('aa_reviews').delete().eq('id', r.id)).error, null);
    const { count: left } = await aaDb().from('aa_review_findings').select('id', { count: 'exact', head: true }).eq('id', id);
    assert.equal(left, 0);
  });

  it('blocks browser sessions from the table and the RPC', async () => {
    const denied = (r) => r.error && r.error.code === '42501';
    assert.ok(denied(await browser.from('aa_review_findings').select('*').limit(1)));
    assert.ok(denied(await browser.from('aa_review_findings').insert({ review_id: review, project_id: p.id, user_id: USER_A, code: 'F-999', title: 'x' })));
    assert.ok(denied(await browser.rpc('aa_create_findings', { p_project: p.id, p_user: USER_A, p_review: review, p_findings: [item()] })));
  });
});

describe('AA findings survive project deletion (Sprint 12)', { skip: dbSkipReason }, () => {
  it('deletes a project that has reviews, answers and findings with excerpts', async () => {
    const { A } = await getTokens();
    const res = await api(A).post('/api/aa/projects', { name: `${TEST_PREFIX} findings-db delete ${Date.now()}` });
    const pid = res.body.data.id;
    const r = (await api(A).post(`/api/aa/projects/${pid}/reviews/manual`, { bundle: null, answer: { tool: 'Claude', answerMd: 'DB 단일 장애점' } })).body.data;
    const made = await aaDb().rpc('aa_create_findings', { p_project: pid, p_user: USER_A, p_review: r.id, p_findings: [{ title: 'x', answerId: r.answerId, excerpt: 'DB 단일 장애점', componentIds: [] }] });
    assert.equal(made.error, null, JSON.stringify(made.error));
    const del = await aaDb().from('aa_projects').delete().eq('id', pid);
    assert.equal(del.error, null, JSON.stringify(del.error));
    const { count } = await aaDb().from('aa_review_findings').select('id', { count: 'exact', head: true }).eq('project_id', pid);
    assert.equal(count, 0);
  });
});
