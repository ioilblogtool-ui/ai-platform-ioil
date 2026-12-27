// AI 내부 구성 제안: 보내는 범위, 응답 거르기, 민감정보·revision 확인, 꺼짐, 실패
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { supabase, USERS, resetDb, auth, http, claudeCalls, setClaudeReply } = require('../helpers/testApp');
const { buildContext, cleanSuggestion, LIMITS } = require('../../lib/aa/detail-assist');

const P = 'aaaaaaaa-1111-4111-8111-111111111111';
const URL = `/api/aa/projects/${P}/assist/detail`;
const cmp = (id, type, name, over) => ({ id, type, layer: 'logical', name, properties: {}, requirementIds: [], decisionIds: [], ...over });
const node = (componentId) => ({ id: `nd_${componentId}`, kind: 'component', componentId, position: { x: 0, y: 0 } });
const rel = (id, from, to, over) => ({ id, type: 'calls', from, to, requirementIds: [], ...over });
const all = (list) => Object.fromEntries(list.map((x) => [x.id, x]));
const model = () => ({
  schemaVersion: 1,
  components: all([
    cmp('cmp_web', 'client', '화면'),
    cmp('cmp_api', 'service', '주문 API', { technology: 'Spring Boot', description: '주문을 받는다', properties: { stateless: true, unknownKey: '비밀속성' }, custom: { 서버: '비밀서버' }, requirementIds: ['req_1'] }),
    cmp('cmp_db', 'database', '주문 DB'), cmp('cmp_far', 'service', '먼 서비스'),
    cmp('cmp_in', 'worker', '후처리'), cmp('cmp_farin', 'worker', '먼 서비스의 안쪽'),
  ]),
  relations: all([rel('rel_a', 'cmp_web', 'cmp_api', { label: '주문' }), rel('rel_b', 'cmp_api', 'cmp_db'), rel('rel_c', 'cmp_db', 'cmp_far'), rel('rel_d', 'cmp_in', 'cmp_db')]),
  views: [
    { id: 'view_logical', kind: 'logical', name: 'Logical', nodes: ['cmp_web', 'cmp_api', 'cmp_db', 'cmp_far'].map(node), edges: [] },
    { id: 'view_det_a', kind: 'logical', name: '주문 API 내부', ownerComponentId: 'cmp_api', nodes: ['cmp_in'].map(node), edges: [] },
    { id: 'view_det_b', kind: 'logical', name: '먼 서비스 내부', ownerComponentId: 'cmp_far', nodes: ['cmp_farin'].map(node), edges: [] },
  ],
});
const REQS = [
  { id: 'req_1', code: 'FR-001', title: '주문 접수', description: '주문을 받는다', target: '', priority: 'must' },
  { id: 'req_2', code: 'FR-002', title: '상관없는 요구사항', description: '', target: '', priority: 'must' },
];
const ANSWER = {
  summary: '나눴습니다', assumptions: ['가정'], cautions: [],
  components: [
    { key: 'C1', type: 'service', name: '접수', technology: '', description: 'd', reason: 'r', requirementCodes: ['FR-001', 'FR-999'] },
    { key: 'C2', type: 'worker', name: ' 후처리 ', technology: '', description: '', reason: '', requirementCodes: [] },
    { key: 'C3', type: 'client', name: '새 화면', technology: '', description: '', reason: '', requirementCodes: [] },
    { key: 'C4', type: 'cache', name: '주문 API', technology: '', description: '', reason: '', requirementCodes: [] },
  ],
  relations: [
    { from: 'N1', to: 'C1', label: '주문', protocol: 'HTTPS', mode: 'sync' },
    { from: 'C1', to: 'C2', label: '넘기기', protocol: 'SOAP', mode: 'async' },
    { from: 'C1', to: 'C3', label: '모름', protocol: '', mode: 'sync' },
    { from: 'C1', to: 'C1', label: '자신', protocol: '', mode: 'sync' },
    { from: 'N1', to: 'N2', label: '바깥끼리', protocol: '', mode: 'sync' },
  ],
};
const reply = (answer, over) => ({ content: [{ type: 'text', text: JSON.stringify(answer) }], stop_reason: 'end_turn', usage: { input_tokens: 1000, output_tokens: 1000 }, ...over });
const post = (path, body, user = USERS.A) => http('post', path).set(auth(user)).send(body);
const seed = (m = model()) => {
  supabase.seed('aa_projects', [{ id: P, user_id: USERS.A.id, name: '가상', status: 'active' }]);
  supabase.seed('aa_architecture_drafts', [{ project_id: P, user_id: USERS.A.id, model: m, revision: 7 }]);
  supabase.seed('aa_requirements', REQS.map((r) => ({ ...r, project_id: P, user_id: USERS.A.id, status: 'active' })));
};
beforeEach(() => { resetDb(); process.env.AA_ASSIST_ENABLED = 'true'; setClaudeReply(reply(ANSWER)); });

test('보낼 내용: 고른 컴포넌트와 이웃, 안쪽, 연결된 요구사항만 있고 모델 ID·자유 속성·먼 것은 없다', () => {
  const { context, refs } = buildContext(model(), 'cmp_api', REQS, ' 나눠 주세요 ');
  assert.deepEqual(context.neighbors.map((n) => [n.key, n.name, n.links[0].direction]), [['N1', '화면', 'this_calls_target'], ['N2', '주문 DB', 'target_calls_this']]);
  assert.deepEqual(context.inside, [{ key: 'E1', name: '후처리', type: 'worker' }]);
  assert.deepEqual(context.insideRelations, [{ from: 'E1', to: 'N2' }]);
  assert.deepEqual(context.requirements.map((r) => r.code), ['FR-001']);
  assert.equal(context.ask, '나눠 주세요');
  assert.doesNotMatch(JSON.stringify(context), /cmp_|req_|비밀|먼 서비스|상관없는/);
  assert.equal(refs.get('E1'), 'cmp_in');
});

test('보낼 내용: 내부 구성을 둘 수 없는 것은 null, 이웃이 많으면 자르고 수를 알린다', () => {
  for (const id of ['cmp_in', 'cmp_none', '__proto__']) assert.equal(buildContext(model(), id, []), null, id);
  const m = model();
  m.components.cmp_api.type = 'external';
  assert.equal(buildContext(m, 'cmp_api', []), null);
  const many = model();
  for (let i = 0; i < LIMITS.neighbors + 5; i++) {
    many.components[`cmp_x${i}`] = cmp(`cmp_x${i}`, 'service', `이웃 ${i}`);
    many.relations[`rel_x${i}`] = rel(`rel_x${i}`, 'cmp_api', `cmp_x${i}`);
  }
  const built = buildContext(many, 'cmp_api', []);
  assert.equal(built.context.neighbors.length, LIMITS.neighbors);
  assert.equal(built.omitted.neighbors, 7);
});

test('응답 거르기: 없는 타입·이미 있는 이름·끊긴 관계는 빼고 이유를 남긴다', () => {
  const s = cleanSuggestion(ANSWER, buildContext(model(), 'cmp_api', REQS));
  assert.deepEqual(s.components.map((c) => [c.key, c.name, c.requirementIds]), [['C1', '접수', ['req_1']]]);
  // C2는 이미 있는 '후처리'라 새로 만들지 않고 그것에 잇는다. 모르는 프로토콜은 비운다
  assert.deepEqual(s.relations, [
    { from: 'cmp_web', to: 'C1', label: '주문', protocol: 'HTTPS', mode: 'sync' },
    { from: 'C1', to: 'cmp_in', label: '넘기기', protocol: '', mode: 'async' },
  ]);
  assert.equal(s.dropped.length, 6);
  // 글에 남은 키는 이름으로 바꾸고, 비슷하게 생긴 다른 말은 두고 간다
  const said = cleanSuggestion({ ...ANSWER, cautions: ['C1이 N2를 부릅니다. EC2와 N9는 그대로'] }, buildContext(model(), 'cmp_api', REQS));
  assert.deepEqual(said.cautions, ['접수이 주문 DB를 부릅니다. EC2와 N9는 그대로']);
  // 모양이 틀린 답에도 죽지 않는다
  for (const raw of [null, {}, { components: 'x', relations: [null, 1] }, { components: [null, { key: 'N1', type: 'service', name: 'a' }], relations: [{ from: '__proto__', to: 'constructor' }] }]) {
    assert.ok(Array.isArray(cleanSuggestion(raw, buildContext(model(), 'cmp_api', REQS)).components));
  }
  const many = cleanSuggestion({ components: Array.from({ length: 30 }, (_, i) => ({ key: `C${i}`, type: 'service', name: `n${i}` })) }, buildContext(model(), 'cmp_api', []));
  assert.equal(many.components.length, LIMITS.components);
});

test('미리보기는 Claude를 부르지 않고, 제안은 미리보기와 같은 내용을 보내고 비용을 돌려준다', async () => {
  seed();
  const preview = await post(`${URL}/preview`, { componentId: 'cmp_api' });
  assert.equal(preview.status, 200);
  assert.equal(preview.body.data.revision, 7);
  assert.equal(claudeCalls.length, 0);
  const res = await post(URL, { componentId: 'cmp_api', revision: 7 });
  assert.equal(res.status, 200, res.text);
  assert.deepEqual(res.body.data.components.map((c) => c.name), ['접수']);
  assert.ok(res.body.data.usage.costUsd > 0);
  assert.equal(claudeCalls.length, 1);
  assert.ok(JSON.stringify(claudeCalls[0]).includes(JSON.stringify(JSON.stringify(preview.body.data.context, null, 1)).slice(1, -1)));
  assert.deepEqual(supabase.rows('ai_usage').map((r) => r.feature), ['aa_assist']);
  assert.equal(supabase.rows('aa_architecture_drafts')[0].revision, 7);   // 구성도를 바꾸지 않는다
});

test('설계가 바뀌었거나 입력이 틀리면 보내지 않는다', async () => {
  seed();
  const cases = [
    [{ componentId: 'cmp_api', revision: 6 }, 409, 'STALE_BASIS'], [{ componentId: 'cmp_api' }, 409, 'STALE_BASIS'],
    [{ componentId: 'cmp_in', revision: 7 }, 400, 'DETAIL_NOT_ALLOWED'], [{ revision: 7 }, 400, 'VALIDATION_FAILED'],
    [{ componentId: 'cmp_api', revision: 7, ask: 'x'.repeat(LIMITS.ask + 1) }, 400, 'VALIDATION_FAILED'], [{ componentId: 'cmp_api', revision: 7, ask: {} }, 400, 'VALIDATION_FAILED'],
  ];
  for (const [body, status, code] of cases) {
    const res = await post(URL, body);
    assert.deepEqual([res.status, res.body.code], [status, code], JSON.stringify(body).slice(0, 80));
  }
  assert.equal(claudeCalls.length, 0);
});

test('키로 보이는 값은 막고, 주소로 보이는 값은 확인한 뒤에만 같은 내용으로 보낸다', async () => {
  seed();
  const blocked = await post(URL, { componentId: 'cmp_api', revision: 7, ask: 'AKIAABCDEFGHIJKLMNOP' });
  assert.deepEqual([blocked.status, blocked.body.details.confirmable], [422, false]);
  const body = { componentId: 'cmp_api', revision: 7, ask: '10.0.0.7과 이어 주세요' };
  const warned = await post(URL, body);
  assert.deepEqual([warned.status, warned.body.details.confirmable], [422, true]);
  const { scanId } = warned.body.details;
  assert.equal((await post(URL, { ...body, ask: '10.0.0.8과 이어 주세요', acknowledgedScan: scanId })).status, 422);
  assert.equal(claudeCalls.length, 0);
  assert.equal((await post(URL, { ...body, acknowledgedScan: scanId })).status, 200);
});

test('꺼져 있으면 404, 남의 프로젝트도 404', async () => {
  seed();
  for (const path of [URL, `${URL}/preview`]) assert.equal((await post(path, { componentId: 'cmp_api', revision: 7 }, USERS.B)).status, 404);
  for (const value of ['false', undefined]) {
    if (value === undefined) delete process.env.AA_ASSIST_ENABLED; else process.env.AA_ASSIST_ENABLED = value;
    for (const path of [URL, `${URL}/preview`]) assert.equal((await post(path, { componentId: 'cmp_api', revision: 7 })).status, 404);
  }
  assert.equal(claudeCalls.length, 0);
});

test('AI가 실패하면 424로 답하고, 로그에 내용을 남기지 않는다', async (t) => {
  seed();
  const errors = t.mock.method(console, 'error', () => {});
  for (const [answer, over, message] of [[ANSWER, { stop_reason: 'refusal', content: [] }, /답하지 않았습니다/], [ANSWER, { stop_reason: 'max_tokens' }, /끝까지/]]) {
    setClaudeReply(reply(answer, over));
    const res = await post(URL, { componentId: 'cmp_api', revision: 7 });
    assert.deepEqual([res.status, res.body.code], [424, 'AI_UNAVAILABLE'], res.text);
    assert.match(res.body.error, message);
  }
  setClaudeReply({ content: [{ type: 'text', text: '비밀 응답 {' }], stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 } });
  assert.equal((await post(URL, { componentId: 'cmp_api', revision: 7 })).status, 424);
  assert.doesNotMatch(JSON.stringify(errors.mock.calls.map((c) => c.arguments)), /비밀|주문/);
});
