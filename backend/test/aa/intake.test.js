// 요구사항 자료 분석 전체 흐름: 실제 로컬 DB·Storage, 가짜 Claude 응답
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const env = require('../helpers/aa-env');

process.env.AA_INTAKE_ENABLED = 'true';
const claude = require('../../lib/claude');
const calls = [];
let reply = null; // (kind, signal) → 응답 또는 예외
claude.askClaudeJson = async ({ schema, prompt, signal }) => {
  const kind = schema.properties.components ? 'compose' : 'extract';
  calls.push({ kind, prompt });
  return { data: await reply(kind, signal), usage: { input: 10, output: 20 } };
};
const { getTokens, deleteProjects, aaDb, api, TEST_PREFIX, USER_A, USER_B } = require('../helpers/aa-api');
const intake = require('../../lib/aa/intake');

const ROOT = '/api/aa/intakes';
const TEXT = '# 가상 사업\nPER-01 응답 시간은 95%가 1초 이내여야 한다.\n주문 서비스는 주문을 저장한다.\n';
const EXTRACT = {
  overview: { projectName: '가상 사업', summary: '요약', goals: [], inScope: [], outOfScope: [] },
  requirements: [{
    key: 'R1', externalId: 'PER-01', section: '1', quote: '응답 시간은 95%가 1초 이내여야 한다', kind: 'nfr', category: 'performance',
    area: 'design', title: '응답 시간', description: '95% 1초', target: '1초', priority: 'must',
  }],
  questions: [], decisions: [],
};
const COMPOSE = { components: [{ key: 'C1', type: 'service', name: '주문 서비스', technology: '', basis: 'stated', requirementKeys: ['R1'] }], relations: [] };
const good = (kind) => (kind === 'extract' ? EXTRACT : COMPOSE);
const BODY = () => ({
  name: `${TEST_PREFIX} intake ${Date.now()}`,
  requirements: [{ key: 'R1', kind: 'nfr', category: 'performance', title: '응답 시간', priority: 'must' }, { key: 'N1', kind: 'fr', category: null, title: '직접 더함', priority: 'should' }],
  notes: [{ kind: 'question', title: '질문' }, { kind: 'decision', title: '결정' }],
  model: {
    schemaVersion: 1, relations: {}, flows: {},
    components: { cmp_a0000001: { id: 'cmp_a0000001', type: 'service', layer: 'logical', name: '주문', properties: {}, requirementIds: ['R1'] } },
    views: [{ id: 'view_logical', kind: 'logical', name: 'Logical', edges: [], nodes: [{ id: 'nd_1', kind: 'component', componentId: 'cmp_a0000001', position: { x: 0, y: 0 } }] }],
  },
});

describe('AA intake', { skip: env.dbSkipReason }, () => {
  const projects = [];
  let A, B, tokens;
  const url = (id, rest = '') => `${ROOT}/${id}${rest}`;
  const wipe = async () => {
    const { data } = await aaDb().from('aa_intakes').select('source_path').in('user_id', [USER_A, USER_B]);
    const paths = data.map((r) => r.source_path).filter(Boolean);
    if (paths.length) await intake.files().remove(paths);
    await aaDb().from('aa_intakes').delete().in('user_id', [USER_A, USER_B]);
  };
  before(async () => { tokens = await getTokens(); A = api(tokens.A); B = api(tokens.B); });
  beforeEach(async () => { await wipe(); calls.length = 0; reply = good; });
  after(async () => { await wipe(); await deleteProjects(projects); });

  async function until(id, statuses) {
    for (let i = 0; i < 200; i++) {
      const { body } = await A.get(url(id));
      if (statuses.includes(body.data.status)) return body.data;
      await new Promise((r) => { setTimeout(r, 50); });
    }
    throw new Error(`상태가 ${statuses}로 바뀌지 않음`);
  }
  async function paste(text = TEXT) {
    const res = await A.post(ROOT, { rightsConfirmed: true, text });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return res.body.data.id;
  }
  async function analyzed(text) {
    const id = await paste(text);
    assert.equal((await A.post(url(id, '/analyze'), { transferConfirmed: true })).status, 202);
    return { id, data: await until(id, ['ready', 'failed']) };
  }
  async function upload(kind, bytes) {
    const res = await A.post(ROOT, { rightsConfirmed: true, file: { name: `가상 문서.${kind}`, size: bytes.length } });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const { url: to, method, contentType } = res.body.upload;
    const put = () => fetch(to, { method, headers: { 'Content-Type': contentType }, body: bytes });
    return { id: res.body.data.id, put, to, contentType };
  }
  const exists = async (p) => !(await intake.files().download(p)).error;
  const row = async (id) => (await aaDb().from('aa_intakes').select('*').eq('id', id).maybeSingle()).data;

  for (const kind of ['docx', 'pdf']) {
    it(`${kind}: 올리기 → 읽기 → 원본 열기 → 버리면 저장소에서도 사라진다`, async () => {
      const bytes = fs.readFileSync(path.join(__dirname, `../fixtures/intake-main.${kind}`));
      const { id, put } = await upload(kind, bytes);
      assert.equal((await put()).status, 200);
      assert.notEqual((await put()).status, 200, '같은 주소로 덮어쓸 수 없다');
      assert.equal((await A.post(url(id, '/extract'))).status, 202);
      const data = await until(id, ['extracted', 'failed']);
      assert.equal(data.status, 'extracted', JSON.stringify(data.error));
      assert.ok(data.chars > 3000 && data.estimate.usd > 0);
      assert.equal(data.sourceText, undefined);
      assert.match((await A.get(url(id, '?include=source'))).body.data.sourceText, /통합 주문·물류/);

      const signed = (await A.get(url(id, '/file'))).body.data.url;
      assert.deepEqual(Buffer.from(await (await fetch(signed)).arrayBuffer()), bytes);
      assert.equal((await B.get(url(id, '/file'))).status, 404);
      const { source_path: file } = await row(id);
      for (const client of Object.values(tokens.clients)) assert.ok((await client.storage.from('aa-intake').download(file)).error, '브라우저 직접 접근');

      assert.equal((await A.del(url(id))).status, 204);
      assert.equal(await exists(file), false);
      assert.equal((await A.get(url(id))).status, 404);
      const left = await row(id);
      assert.deepEqual([left.status, left.source_text, left.source_name, left.result], ['discarded', null, null, null]);
    });
  }

  it('올리지 않았거나 내용이 다른 파일은 이유를 알려 주고 실패한다', async () => {
    const none = await upload('pdf', Buffer.from('x'));
    await A.post(url(none.id, '/extract'));
    assert.equal((await until(none.id, ['failed'])).error.code, 'FILE_MISSING');
    const fake = await upload('pdf', Buffer.from('PDF가 아닌 글'));
    assert.equal((await fake.put()).status, 200);
    await A.post(url(fake.id, '/extract'));
    assert.equal((await until(fake.id, ['failed'])).error.code, 'WRONG_TYPE');
    const wrongType = await upload('pdf', Buffer.from('x'));
    assert.notEqual((await fetch(wrongType.to, { method: 'PUT', headers: { 'Content-Type': 'text/html' }, body: 'x' })).status, 200);
  });

  it('입력 검사: 권한 확인·형식·크기·글자 수·키', async () => {
    const status = async (body) => (await A.post(ROOT, body)).status;
    const ok = { rightsConfirmed: true };
    assert.equal(await status({ text: TEXT }), 400);
    assert.equal(await status(ok), 400);
    assert.equal(await status({ ...ok, file: { name: 'a.hwp', size: 1 } }), 400);
    assert.equal(await status({ ...ok, file: { name: 'a.pdf', size: 21 * 1024 * 1024 } }), 413);
    assert.equal(await status({ ...ok, text: '가'.repeat(50_001) }), 413);
    assert.equal(await status({ ...ok, text: `AKIA${'A'.repeat(16)}` }), 422);
    assert.equal((await A.get(ROOT)).body.data.length, 0);
  });

  it('키가 든 파일은 Claude 호출 전에 막고, 경고는 같은 자료를 확인해야 지나간다', async () => {
    const id = await paste(`${TEXT}서버 10.1.2.3`);
    const first = await A.post(url(id, '/analyze'), { transferConfirmed: true });
    assert.equal(first.status, 422);
    assert.deepEqual(first.body.details.issues.map((x) => [x.rule, x.line]), [['ip_address', 4]]);
    assert.equal((await A.post(url(id, '/analyze'), { acknowledgedScan: first.body.details.scanId })).status, 400, '전송 동의 없음');
    await aaDb().from('aa_intakes').update({ source_text: `-----BEGIN PRIVATE KEY-----` }).eq('id', id);
    const blocked = await A.post(url(id, '/analyze'), { transferConfirmed: true, acknowledgedScan: first.body.details.scanId });
    assert.deepEqual([blocked.status, blocked.body.details.confirmable], [422, false]);
    assert.equal(calls.length, 0);
    await aaDb().from('aa_intakes').update({ source_text: `${TEXT}서버 10.1.2.3` }).eq('id', id);
    assert.equal((await A.post(url(id, '/analyze'), { transferConfirmed: true, acknowledgedScan: first.body.details.scanId })).status, 202);
    await until(id, ['ready']);
  });

  it('분석 → 등록: 프로젝트·요구사항·노트·구성도가 함께 생기고, 두 번 눌러도 하나다', async () => {
    const { id, data } = await analyzed();
    assert.equal(data.status, 'ready', JSON.stringify(data));
    assert.deepEqual(calls.map((c) => c.kind), ['extract', 'compose']);
    assert.deepEqual(data.usage, { extract: { input: 10, output: 20 }, compose: { input: 10, output: 20 } });

    const body = BODY();
    const [one, two] = await Promise.all([A.post(url(id, '/register'), body), A.post(url(id, '/register'), body)]);
    assert.deepEqual([one.status, two.status].sort(), [200, 201], JSON.stringify([one.body, two.body]));
    const { projectId } = one.body.data;
    projects.push(projectId);
    assert.equal(two.body.data.projectId, projectId);

    const { data: reqs } = await aaDb().from('aa_requirements').select('*').eq('project_id', projectId).order('sort_order');
    assert.deepEqual(reqs.map((r) => r.code), ['NFR-001', 'FR-001']);
    assert.equal(reqs[0].source.quote, EXTRACT.requirements[0].quote);
    const listed = async (query) => (await A.get(`/api/aa/projects/${projectId}/requirements${query}`)).body;
    assert.deepEqual((await listed('?area=design')).data.map((r) => r.source.externalIds), [['PER-01']]);
    assert.equal((await listed('?area=delivery')).total, 0);
    assert.equal((await listed('?area=x')).code, 'VALIDATION_FAILED');
    assert.deepEqual((await A.get(`${ROOT}?projectId=${projectId}`)).body.data.map((x) => x.id), [id]);
    assert.equal((await B.get(`${ROOT}?projectId=${projectId}`)).body.data.length, 0);
    assert.equal((await A.get(`${ROOT}?projectId=x`)).status, 400);
    const draft = await A.get(`/api/aa/projects/${projectId}/architecture`);
    assert.deepEqual(draft.body.data.model.components.cmp_a0000001.requirementIds, [reqs[0].id]);
    const notes = await A.get(`/api/aa/projects/${projectId}/notes`);
    assert.deepEqual(notes.body.data.map((n) => [n.kind, n.status]).sort(), [['decision', null], ['question', 'open']]);

    assert.equal((await A.del(url(id))).status, 409, '등록한 자료는 버릴 수 없다');
    assert.equal((await A.del(url(id, '/source'))).status, 204);
    const left = await row(id);
    assert.deepEqual([left.source_text, left.result], [null, null]);
    assert.equal((await A.post(url(id, '/register'), body)).body.data.projectId, projectId);
  });

  it('등록 도중 실패하면 아무것도 남지 않는다', async () => {
    const { id } = await analyzed();
    const count = async (table) => (await aaDb().from(table).select('*', { count: 'exact', head: true }).eq('user_id', USER_A)).count;
    const before = [await count('aa_projects'), await count('aa_requirements'), await count('aa_notes')];
    const { error } = await aaDb().rpc('aa_register_intake', {
      p_intake: id, p_user: USER_A, p_name: `${TEST_PREFIX} rollback`, p_description: null, p_readme_md: '', p_model: {},
      p_requirements: [{ id: crypto.randomUUID(), kind: 'fr', title: 'a', priority: 'must', source: {} }],
      p_notes: [{ kind: '없는 종류', title: 'x' }],
    });
    assert.ok(error);
    assert.deepEqual([await count('aa_projects'), await count('aa_requirements'), await count('aa_notes')], before);
    assert.equal((await row(id)).status, 'ready');
  });

  it('구성도만 실패하면 요구사항은 남고, 다시 시도하면 구성도만 부른다', async () => {
    reply = (kind) => { if (kind === 'compose') throw Object.assign(new Error('원문 일부'), { status: 529 }); return EXTRACT; };
    const { id, data } = await analyzed();
    assert.equal(data.status, 'ready');
    assert.equal(data.result.composeError.code, 'AI_UNAVAILABLE');
    assert.equal(data.result.extract.requirements.length, 1);
    reply = good;
    calls.length = 0;
    assert.equal((await A.post(url(id, '/retry'))).status, 202);
    const again = await until(id, ['ready']);
    assert.deepEqual(calls.map((c) => c.kind), ['compose']);
    assert.equal(again.result.compose.components.length, 1);
    assert.equal((await A.post(url(id, '/retry'))).status, 409);
  });

  it('추출이 실패하면 failed가 되고, 끊긴 작업도 다시 시도할 수 있다', async () => {
    reply = () => { throw Object.assign(new Error('x'), { code: 'AI_TRUNCATED' }); };
    const { id, data } = await analyzed();
    assert.equal(data.error.code, 'AI_TRUNCATED');
    assert.equal((await A.post(url(id, '/register'), BODY())).status, 409);
    await aaDb().from('aa_intakes').update({ status: 'running', heartbeat_at: new Date(Date.now() - 61_000).toISOString() }).eq('id', id);
    assert.equal((await A.get(url(id))).body.data.error.code, 'INTERRUPTED');
    reply = good;
    assert.equal((await A.post(url(id, '/retry'))).status, 202);
    assert.equal((await until(id, ['ready'])).runs, 2);
  });

  it('분석은 동시에 1건, 하루 10번. 버리면 진행 중인 결과가 저장되지 않는다', async () => {
    let release;
    reply = (kind) => new Promise((resolve) => { release = () => resolve(good(kind)); });
    const id = await paste();
    const other = await paste();
    assert.equal((await A.post(url(id, '/analyze'), { transferConfirmed: true })).status, 202);
    const busy = await A.post(url(other, '/analyze'), { transferConfirmed: true });
    assert.deepEqual([busy.status, busy.body.code], [409, 'BUSY']);
    assert.equal((await A.del(url(id))).status, 204);
    release();
    await new Promise((r) => { setTimeout(r, 200); });
    const left = await row(id);
    assert.deepEqual([left.status, left.result], ['discarded', null]);
    assert.equal(calls.length, 1, '버린 뒤에는 구성도를 부르지 않는다');
    await aaDb().from('aa_intakes').update({ runs: 10 }).eq('id', id);
    assert.equal((await A.post(url(other, '/analyze'), { transferConfirmed: true })).status, 429);
  });

  it('버리면 진행 중인 Claude 호출도 멈춘다', async () => {
    const id = await paste();
    const job = await intake.startAnalyze(await row(id));
    let aborted = false;
    reply = (_kind, signal) => new Promise((_, reject) => { signal.addEventListener('abort', () => { aborted = true; reject(new Error('abort')); }); });
    const running = intake.analyzeJob(job, { heartbeatMs: 50 });
    await A.del(url(id));
    await running;
    assert.equal(aborted, true);
    assert.equal((await row(id)).status, 'discarded');
  });

  it('정리: 7일 지난 미등록 자료와 지워진 프로젝트의 자료를 파일까지 지운다', async () => {
    const bytes = Buffer.from('%PDF-');
    const old = await upload('pdf', bytes);
    const fresh = await upload('pdf', bytes);
    await old.put();
    await fresh.put();
    const [oldFile, freshFile] = [(await row(old.id)).source_path, (await row(fresh.id)).source_path];
    await aaDb().from('aa_intakes').update({ created_at: new Date(Date.now() - 8 * 86400_000).toISOString() }).eq('id', old.id);
    assert.equal(await intake.cleanup(USER_A), 1);
    assert.deepEqual([await exists(oldFile), await exists(freshFile)], [false, true]);
    assert.equal(await row(old.id), null);

    const { id } = await analyzed();
    await aaDb().from('aa_intakes').update({ source_path: freshFile }).eq('id', id);
    const body = BODY();
    const { projectId } = (await A.post(url(id, '/register'), body)).body.data;
    assert.equal((await A.del(`/api/aa/projects/${projectId}?confirm=${encodeURIComponent(body.name)}`)).status, 204);
    assert.equal(await row(id), null);
    assert.equal(await exists(freshFile), false);
  });

  it('다른 사용자는 모든 경로가 404, 브라우저 직접 접근은 거부, 꺼져 있으면 404', async () => {
    const { id } = await analyzed();
    for (const res of [
      await B.get(url(id)), await B.get(url(id, '/file')), await B.post(url(id, '/extract')), await B.post(url(id, '/analyze'), { transferConfirmed: true }),
      await B.post(url(id, '/retry')), await B.post(url(id, '/register'), BODY()), await B.del(url(id, '/source')), await B.del(url(id)),
    ]) assert.equal(res.status, 404);
    assert.equal((await B.get(ROOT)).body.data.length, 0);
    assert.equal((await row(id)).status, 'ready');

    const denied = (r) => r.error?.code === '42501';
    const browser = tokens.clients.A;
    assert.ok(denied(await browser.from('aa_intakes').select('id')));
    assert.ok(denied(await browser.rpc('aa_register_intake', {
      p_intake: id, p_user: USER_A, p_name: 'x', p_description: null, p_readme_md: '', p_model: {}, p_requirements: [], p_notes: [],
    })));
    assert.ok((await browser.storage.from('aa-intake').upload(`${USER_A}/x/source.pdf`, Buffer.from('%PDF-'), { contentType: 'application/pdf' })).error);

    process.env.AA_INTAKE_ENABLED = 'false';
    try { assert.equal((await A.get(url(id))).status, 404); } finally { process.env.AA_INTAKE_ENABLED = 'true'; }
  });
});
