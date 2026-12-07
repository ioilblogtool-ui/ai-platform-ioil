// Sprint 12 Step 2 — Finding API (POST /reviews/:id/findings, GET·PATCH /findings, 리뷰 목록·상세의 Finding) (D-46, S12-4·S12-6)
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { dbSkipReason, getTokens, deleteProjects, api, aaDb, sampleModel, TEST_PREFIX } = require('../helpers/aa-api');

const SECRET = `sk-${'a'.repeat(24)}`;
const DB = 'cmp_db000001';
const ANSWER = '## 검토\n1. DB가 단일 장애점입니다.\n   Replica를 두세요.\n\n2. 캐시 만료 정책이 없습니다.';

describe('AA findings API (Sprint 12)', { skip: dbSkipReason }, () => {
  const created = [];
  let A, B, p, P, version, vReview, dReview, otherReview;

  const count = async () =>
    (await aaDb().from('aa_review_findings').select('id', { count: 'exact', head: true }).eq('project_id', p.id)).count;
  const create = (reviewId, findings, token = A) => api(token).post(`${P}/reviews/${reviewId}/findings`, { findings });
  const patch = (id, body, token = A) => api(token).patch(`${P}/findings/${id}`, body);
  const list = (q = '') => api(A).get(`${P}/findings${q}`);

  async function draft() { return (await api(A).get(`${P}/architecture`)).body.data; }
  async function edit(fn) {
    const d = await draft();
    fn(d.model);
    const r = await api(A).put(`${P}/architecture/draft`, { baseRevision: d.revision, model: d.model });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return r.body.data;
  }
  async function manual(answerMd, basis) {
    const r = await api(A).post(`${P}/reviews/manual`, { bundle: null, answer: { tool: 'Claude', answerMd }, ...(basis ? { basis } : {}) });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    return r.body.data;
  }

  before(async () => {
    ({ A, B } = await getTokens());
    const res = await api(A).post('/api/aa/projects', { name: `${TEST_PREFIX} findings-api ${Date.now()}` });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    p = res.body.data;
    created.push(p.id);
    P = `/api/aa/projects/${p.id}`;
    await edit((m) => Object.assign(m, sampleModel()));
    const pv = (await api(A).get(`${P}/architecture/versions/preview`)).body.data;
    const pub = await api(A).post(`${P}/architecture/versions`, { label: 'v1.0', baseRevision: pv.revision, expectedLatestVersionId: null, snapshotHash: pv.snapshotHash });
    assert.equal(pub.status, 201, JSON.stringify(pub.body));
    version = pub.body.data;
    vReview = await manual(ANSWER, { source: 'version', versionId: version.id });
    dReview = await manual(ANSWER);
    otherReview = await manual('다른 리뷰의 답변입니다.');
  });
  after(async () => { await deleteProjects(created); });

  it('S12-4: creates findings on a version basis with an excerpt from the answer (CRLF tolerated)', async () => {
    const res = await create(vReview.id, [
      { title: 'DB 단일 장애점', severity: 'high', componentIds: [DB], answerId: vReview.answerId.toUpperCase(), excerpt: '1. DB가 단일 장애점입니다.\r\n   Replica를 두세요.' },
      { title: '캐시 정책', area: 'performance', severity: 'low' },
    ]);
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.deepEqual(res.body.data.map((f) => f.code), ['F-001', 'F-002']);

    const detail = (await api(A).get(`${P}/reviews/${vReview.id}`)).body.data;
    assert.equal(detail.findings.length, 2);
    const [f1, f2] = detail.findings;
    assert.deepEqual(f1.basis, { type: 'version', versionId: version.id, label: 'v1.0' });
    assert.equal(f1.excerpt, '1. DB가 단일 장애점입니다.\n   Replica를 두세요.');
    assert.equal(f1.answerId, vReview.answerId);
    assert.equal(f1.anchor, 'component');
    assert.equal(f1.orphaned, false);
    assert.deepEqual(f1.allowedTransitions, ['accepted', 'rejected']);
    assert.equal(f2.anchor, 'project');
    assert.equal(f2.severity, 'low');
  });

  it('rejects components missing from the version model', async () => {
    const before = await count();
    const res = await create(vReview.id, [{ title: 'x', componentIds: [DB, 'cmp_nope'] }]);
    assert.equal(res.status, 400);
    assert.equal(res.body.code, 'UNKNOWN_COMPONENT');
    assert.deepEqual(res.body.details, [{ field: 'findings[0].componentIds', componentId: 'cmp_nope' }]);
    assert.equal(await count(), before);
  });

  it('S12-6: a draft-basis review links components only while the draft revision is unchanged', async () => {
    const ok = await create(dReview.id, [{ title: 'Draft 기준', componentIds: [DB] }]);
    assert.equal(ok.status, 201, JSON.stringify(ok.body));
    const detail = (await api(A).get(`${P}/reviews/${dReview.id}`)).body.data;
    assert.equal(detail.findings[0].basis.type, 'draft');

    await edit((m) => { m.components.cmp_api00001.description = 'revision bump'; });
    const before = await count();
    const stale = await create(dReview.id, [{ title: '연결 시도', componentIds: [DB] }]);
    assert.equal(stale.status, 409);
    assert.equal(stale.body.code, 'STALE_BASIS');
    assert.equal(await count(), before);
    const projectWide = await create(dReview.id, [{ title: '프로젝트 전체 의견' }]);
    assert.equal(projectWide.status, 201, JSON.stringify(projectWide.body));
  });

  it('rejects other reviews\' answers, forged excerpts, requirementIds, secrets and bad batches without saving', async () => {
    const before = await count();
    const cases = [
      [[{ title: 'x', answerId: otherReview.answerId, excerpt: '다른 리뷰의 답변' }], 400, 'ANSWER_NOT_IN_REVIEW'],
      [[{ title: 'x', answerId: 'not-a-uuid' }], 400, 'ANSWER_NOT_IN_REVIEW'],
      [[{ title: 'x', answerId: vReview.answerId, excerpt: 'DB는 단일 장애점이 아닙니다.' }], 400, 'EXCERPT_NOT_IN_ANSWER'],
      [[{ title: 'x', excerpt: '1. DB가 단일 장애점입니다.' }], 400, 'VALIDATION_FAILED'],
      [[{ title: 'x', requirementIds: [] }], 400, 'VALIDATION_FAILED'],
      [[{ title: `키 ${SECRET}` }], 400, 'SENSITIVE_DATA_DETECTED'],
      [[{ title: 'x', recommendation: SECRET }], 400, 'SENSITIVE_DATA_DETECTED'],
      [[{ title: '정상' }, { title: ' \t ' }], 400, 'VALIDATION_FAILED'],
      [[], 400, 'VALIDATION_FAILED'],
      [Array.from({ length: 21 }, (_, i) => ({ title: `t${i}` })), 400, 'VALIDATION_FAILED'],
    ];
    for (const [findings, status, code] of cases) {
      const res = await create(vReview.id, findings);
      assert.equal(res.status, status, `${JSON.stringify(findings).slice(0, 80)} → ${JSON.stringify(res.body)}`);
      assert.equal(res.body.code, code);
    }
    assert.equal(await count(), before);
  });

  it('hides reviews of other users and unknown reviews', async () => {
    assert.equal((await create(vReview.id, [{ title: 'x' }], B)).status, 404);
    assert.equal((await create('99999999-9999-4999-8999-999999999999', [{ title: 'x' }])).status, 404);
    assert.equal((await api(B).get(`${P}/findings`)).status, 404);
  });

  it('S12-4: status transitions with reasons and fromStatus', async () => {
    const [made] = (await create(vReview.id, [{ title: '전환 대상', severity: 'medium' }])).body.data;
    const id = made.id;

    let r = await patch(id, { status: 'resolved', fromStatus: 'open', resolveReason: '바로 해결' });
    assert.equal(r.status, 409);
    assert.equal(r.body.code, 'INVALID_TRANSITION');
    r = await patch(id, { status: 'in_validation', fromStatus: 'open' });
    assert.equal(r.body.code, 'INVALID_TRANSITION');
    r = await patch(id, { status: 'rejected', fromStatus: 'open', rejectReason: ' \n\t ' });
    assert.equal(r.status, 400);
    assert.equal(r.body.details[0].field, 'rejectReason');
    r = await patch(id, { status: 'rejected', fromStatus: 'open', rejectReason: SECRET });
    assert.equal(r.body.code, 'SENSITIVE_DATA_DETECTED');

    r = await patch(id, { status: 'rejected', fromStatus: 'open', rejectReason: '  읽기 전용 DB라 해당 없음 ' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.data.rejectReason, '읽기 전용 DB라 해당 없음');
    assert.deepEqual(r.body.data.allowedTransitions, ['open']);
    assert.ok(r.body.data.statusChangedAt);

    // 화면이 오래된 상태를 들고 있으면 409
    r = await patch(id, { status: 'accepted', fromStatus: 'open' });
    assert.equal(r.status, 409);
    assert.equal(r.body.code, 'STATUS_CHANGED');
    assert.equal(r.body.details.status, 'rejected');

    r = await patch(id, { status: 'open', fromStatus: 'rejected' });
    assert.equal(r.body.data.rejectReason, null);
    r = await patch(id, { status: 'accepted', fromStatus: 'open' });
    assert.equal(r.body.data.status, 'accepted');
    r = await patch(id, { status: 'resolved', fromStatus: 'accepted', resolveReason: 'Replica 추가' });
    assert.equal(r.status, 200);
    assert.equal(r.body.data.resolveReason, 'Replica 추가');

    assert.equal((await patch(id, { status: 'open', fromStatus: 'resolved' }, B)).status, 404);
    assert.equal((await patch('99999999-9999-4999-8999-999999999999', { status: 'open', fromStatus: 'resolved' })).status, 404);
    assert.equal((await patch(id, { status: 'open' })).status, 400);
  });

  it('lists with filters, marks orphaned findings, and counts open ones per review', async () => {
    const all = (await list()).body;
    assert.equal(all.total, all.data.length);
    const onDb = (await list(`?componentId=${DB}`)).body.data;
    assert.ok(onDb.length >= 2);
    assert.ok(onDb.every((f) => f.componentIds.includes(DB) && f.orphaned === false));
    assert.ok((await list('?status=resolved')).body.data.every((f) => f.status === 'resolved'));
    assert.ok((await list('?severity=high,low')).body.data.every((f) => ['high', 'low'].includes(f.severity)));
    assert.deepEqual((await list(`?reviewId=${otherReview.id}`)).body.data, []);
    assert.equal((await list('?status=done')).status, 400);
    assert.equal((await list('?reviewId=x')).status, 400);

    // Draft에서 DB를 지우면 연결 Finding은 orphaned (리뷰 기준 버전에는 남아 있다)
    await edit((m) => {
      delete m.components[DB];
      delete m.relations.rel_b;
      const v = m.views[0];
      v.nodes = v.nodes.filter((n) => n.componentId !== DB);
      v.edges = v.edges.filter((e) => e.relationId !== 'rel_b');
    });
    const orphans = (await list(`?componentId=${DB}`)).body.data;
    assert.ok(orphans.length >= 2 && orphans.every((f) => f.orphaned === true));
    assert.ok((await list()).body.data.filter((f) => f.anchor === 'project').every((f) => f.orphaned === false));

    // 리뷰 목록: 열린(open·accepted) Finding만 심각도별로 센다
    const reviews = (await api(A).get(`${P}/reviews`)).body.data;
    const byId = new Map(reviews.map((rv) => [rv.id, rv.findingCounts]));
    assert.deepEqual(byId.get(vReview.id), { high: 1, medium: 0, low: 1 });   // 전환 대상(resolved)은 빠진다
    assert.deepEqual(byId.get(dReview.id), { high: 0, medium: 2, low: 0 });
    assert.deepEqual(byId.get(otherReview.id), { high: 0, medium: 0, low: 0 });
  });
});
