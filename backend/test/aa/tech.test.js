// 기술 현황: 적힌 글자에서 제품·버전 뽑기, 지원 종료일 입력 규칙, API와 DB 경계
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { parseTech, componentTech, techRows, SOURCES, catalog } = require('../../lib/aa/tech-stack');
const { parseLifecycle, readReleases, LIMITS } = require('../../lib/aa/tech-lifecycle');
const { dbSkipReason, getTokens, deleteProjects, api, aaDb, createProject, sampleModel } = require('../helpers/aa-api');

const read = (text) => parseTech(text).map((t) => `${t.product}@${t.version}`).join(' | ');
const API_ID = 'cmp_api00001', DB_ID = 'cmp_db000001';

describe('적힌 글자에서 제품·버전 뽑기', () => {
  const cases = {
    // 같은 제품을 다르게 적은 것은 한 줄로 모인다
    'JDK1.8': 'Java@8', 'Java 8': 'Java@8', 'OpenJDK 1.8.0_202': 'Java@8', 'jdk-17.0.9': 'Java@17', 'Oracle JDK 8u202': 'Oracle JDK@8',
    'Spring Boot 3.2.1': 'Spring Boot@3.2', 'Spring 5.3.9': 'Spring Framework@5.3',
    'Tomcat9': 'Apache Tomcat@9.0', 'Apache Tomcat/8.5.32': 'Apache Tomcat@8.5', 'Tomcat 9.0.65 / JDK 8': 'Apache Tomcat@9.0 | Java@8',
    'Oracle 19c': 'Oracle Database@19', '오라클 11.2.0.4': 'Oracle Database@11.2', 'Oracle Database 12c Release 2 (12.2.0.1)': 'Oracle Database@12.2',
    'postgres 9.6.24': 'PostgreSQL@9.6', 'PostgreSQL 16.4': 'PostgreSQL@16', 'MySQL 8.0.36': 'MySQL@8.0', 'JEUS 8.5': 'JEUS@8.5',
    'CentOS Linux release 7.9.2009 (Core)': 'CentOS@7', 'Red Hat Enterprise Linux Server release 7.9 (Maipo)': 'Red Hat Enterprise Linux@7',
    'Windows Server 2012 R2 Standard': 'Windows Server@2012 R2', 'Windows 2019': 'Windows Server@2019', 'SLES 12 SP5': 'SUSE Linux Enterprise Server@12.5', 'Ubuntu 24.04.1 LTS': 'Ubuntu@24.04',
    // 이름이 겹치는 다른 제품을 섞지 않는다
    'Oracle Linux 8.6': 'Oracle Linux@8', 'Oracle GoldenGate': 'Oracle GoldenGate@', 'Spring Batch': 'Spring Batch@', JavaScript: 'JavaScript@', 'React Native': 'React Native@', 'MCP Python SDK': 'MCP Python SDK@', 'Kong AI Gateway': 'Kong AI Gateway@',
    // 목록에 없는 제품은 적힌 이름 그대로, 숫자가 이름의 일부면 버전으로 보지 않는다
    'Acme Broker 4.2': 'Acme Broker@4.2', 'Amazon S3': 'Amazon S3@', 'Node.js / Express': 'Node.js@ | Express@', 'Next.js (브라우저)': 'Next.js@', '': '', 2: '',
  };
  for (const [text, expected] of Object.entries(cases)) it(`${text || '빈 글자'} → ${expected || '없음'}`, () => assert.equal(read(text), expected));

  it('목록의 모든 이름이 자기 제품으로 읽히고 확인 항목이 있다', () => {
    for (const p of catalog.products) {
      for (const alias of [...p.aliases, ...(p.whole ?? [])]) assert.deepEqual(parseTech(`${alias} 5`).map((t) => t.key), [p.key], alias);
      if (p.checks) assert.ok(catalog.checks[p.checks], p.checks);
    }
    const ids = catalog.products.map((p) => p.key);
    assert.equal(new Set(ids).size, ids.length);
  });
  it('컴포넌트의 여러 칸을 합치고, 버전 있는 쪽과 자세한 쪽만 남긴다', () => {
    const of = (c) => componentTech(c).map((t) => `${t.key}@${t.version}`);
    assert.deepEqual(of({ type: 'database', technology: 'PostgreSQL', properties: { engine: 'postgres', version: '16' } }), ['postgresql@16']);
    // 엔진 칸에 없는 제품은 기술 칸에 적고 엔진은 other로 둔다
    assert.deepEqual(of({ type: 'database', technology: 'Oracle Database', properties: { engine: 'other', version: '19c' } }), ['oracle-database@19']);
    assert.deepEqual(of({ type: 'database', technology: 'Acme DB 4', properties: { engine: 'other', version: '4.2' } }), ['x:acme db@4']);
    assert.deepEqual(of({ type: 'database', properties: { engine: 'postgres', version: '16.2' } }), ['postgresql@16']);
    assert.deepEqual(of({ type: 'database', technology: 'Amazon Aurora', properties: { engine: 'postgres', version: '15.4' } }), ['amazon-aurora-postgresql@15']);
    assert.deepEqual(of({ type: 'aws.rds', properties: { engine: 'PostgreSQL 16.4' } }), ['amazon-rds-postgresql@16']);
    assert.deepEqual(of({ type: 'aws.rds', properties: { engine: 'MySQL', version: '8.0', aurora: true } }), ['amazon-aurora-mysql@8.0']);
    assert.deepEqual(of({ type: 'aws.elasticache', properties: { engine: 'Redis', version: '7.1' } }), ['amazon-elasticache-redis@7']);
    assert.deepEqual(of({ type: 'aws.elasticache', properties: { engine: 'Valkey', version: '8.0' } }), ['valkey@8.0']);
    assert.deepEqual(of({ type: 'aws.msk', properties: { version: '3.8.x' } }), ['amazon-msk@3.8']);
    assert.deepEqual(of({ type: 'aws.eks', properties: { version: '1.31' } }), ['amazon-eks@1.31']);
    assert.deepEqual(of({ type: 'k8s.deployment', properties: { image: 'registry.example.com/team/nginx:1.25-alpine' } }), ['nginx@1.25']);
    assert.deepEqual(of({ type: 'k8s.deployment', properties: { image: 'registry.example.com/team/orders-api:2.1' } }), []);
    assert.deepEqual(of({ type: 'service', technology: 'Spring Boot 3', properties: { runtime: 'Spring Boot 3.5.1' } }), ['spring-boot@3.5']);
    // 자유 속성: 기술을 뜻하는 이름만 읽는다
    assert.deepEqual(of({ type: 'dep.vm', properties: { os: 'CentOS 7.9' }, custom: { 미들웨어: 'Tomcat 8.5', DB: 'Tibero 6', 'Java 버전': '17', 담당: '운영 1팀', 자산번호: '123' } }), ['centos@7', 'tomcat@8.5', 'tibero@6', 'java@17']);
  });
  it('여러 프로젝트를 한 줄로 모으고 이웃과 확인 기록을 붙인다', () => {
    const a = sampleModel(), b = sampleModel();
    a.components[API_ID].technology = 'Tomcat 9.0.1'; b.components[API_ID].technology = 'tomcat 9';
    a.components.cmp_vm = { id: 'cmp_vm', type: 'dep.vm', layer: 'deployment', name: 'VM', properties: { os: 'RHEL 8' } };
    a.components.cmp_proc = { id: 'cmp_proc', type: 'dep.process', layer: 'deployment', name: 'api', properties: { runtime: 'Java 17' } };
    a.relations.rel_r = { id: 'rel_r', type: 'realizes', from: 'cmp_proc', to: API_ID };
    a.views.push({ id: 'view_dep_a', kind: 'deployment', nodes: [{ id: 'n1', componentId: 'cmp_vm' }, { id: 'n2', componentId: 'cmp_proc', parentId: 'n1' }], edges: [] });
    const gone = { id: 'x', productKey: 'x:old', productName: 'Old', version: '1', status: 'check' };
    const rows = techRows([{ id: 'A', model: a }, { id: 'B', model: b }, { id: 'C', model: undefined }], [gone]);
    const row = (id) => rows.find((r) => r.id === id);
    assert.deepEqual(row('tomcat@9.0').uses.map((u) => [u.projectId, u.text]), [['A', 'Tomcat 9.0.1'], ['B', 'tomcat 9']]);
    const how = (r, project = 'A') => r.uses.find((u) => u.projectId === project).neighbors.map((n) => `${n.how}:${n.name}`).sort();
    assert.deepEqual(how(row('tomcat@9.0')), ['callee:Reports DB', 'caller:Web App', 'realizedBy:api']);
    assert.deepEqual(how(row('rhel@8')), ['hosted:api']);
    assert.deepEqual(how(row('java@17')), ['host:VM', 'realizes:Reports API']);
    assert.deepEqual([row('x:old@1').uses, row('x:old@1').lifecycle], [[], gone]);
  });
});

describe('지원 종료일 입력 규칙', () => {
  const now = Date.parse('2026-12-27T00:00:00Z');
  const base = { productKey: 'tomcat', productName: 'Apache Tomcat', version: '9.0' };
  const field = (over) => parseLifecycle({ ...base, ...over }, now).error?.field;
  it('출처나 확인한 날이 없으면 판단을 남길 수 없다', () => {
    assert.equal(parseLifecycle({ ...base, supportEnd: '2027-03-31' }, now).row.status, 'check');
    assert.equal(field({ status: 'review' }), 'status');
    assert.equal(field({ status: 'done', sourceUrl: 'https://tomcat.apache.org' }), 'status');
    assert.equal(field({ status: 'done', sourceUrl: 'https://tomcat.apache.org', checkedAt: '2026-12-27' }), undefined);
  });
  it('잘못된 값은 어느 칸인지 알려 준다', () => {
    assert.equal(field({ version: ' ' }), 'version');
    assert.equal(field({ supportEnd: '2027-02-30' }), 'supportEnd');
    assert.equal(field({ supportEnd: '2027-03-31', extendedEnd: '2027-03-30' }), 'extendedEnd');
    assert.equal(field({ checkedAt: '2026-12-28' }), undefined);
    assert.equal(field({ checkedAt: '2026-12-29' }), 'checkedAt');
    assert.equal(field({ sourceUrl: 'javascript:alert(1)' }), 'sourceUrl');
    assert.equal(field({ status: 'ok' }), 'status');
    assert.equal(field({ note: 'a'.repeat(LIMITS.note + 1) }), 'note');
    assert.equal(field({ evidence: { nope: 'x' } }), 'evidence');
    assert.deepEqual(parseLifecycle({ ...base, evidence: { jakarta: ' 확인 ', java: ' ' } }, now).row.evidence, { jakarta: '확인' });
  });
  it('endoflife.date 응답에서 쓰는 값만 고르고, 모양이 다르면 버린다', () => {
    const body = { result: { name: 'tomcat', label: 'Apache Tomcat', labels: { eol: 'Security Support', eoes: null }, links: { releasePolicy: 'javascript:x' },
      releases: [{ name: '9.0', label: '9.0', eolFrom: '2027-03-31', isEol: false, evil: 1 }, { name: '11.0', eolFrom: null }, { bad: true }] } };
    const r = readReleases(body, 'tomcat');
    assert.equal(r.policyUrl, null);
    assert.deepEqual(r.releases, [{ name: '9.0', label: '9.0', supportEnd: '2027-03-31', extendedEnd: null, ended: false }, { name: '11.0', label: '11.0', supportEnd: null, extendedEnd: null, ended: false }]);
    assert.equal(readReleases(body, 'nginx'), null);
    assert.equal(readReleases({ result: 'x' }, 'tomcat'), null);
  });
});

describe('기술 현황 API', { skip: dbSkipReason }, () => {
  const created = [], key = `x:aa-test ${Date.now()}`;
  const realFetch = globalThis.fetch;
  let A, B, browser, project;
  const put = (body, token = A) => api(token).put('/api/aa/tech/lifecycles', { productKey: key, productName: '[aa-test] 제품', version: '1', updatedAt: null, ...body });

  before(async () => {
    const tokens = await getTokens();
    ({ A, B } = tokens);
    browser = tokens.clients.A;
    project = await createProject(A, created, 'tech');
    const model = sampleModel();
    model.components[API_ID].technology = 'Tomcat 9.0.65';
    model.components[DB_ID].technology = 'Oracle Database';
    model.components[DB_ID].properties = { engine: 'other', version: '19c' };
    const r = await api(A).put(`/api/aa/projects/${project.id}/architecture/draft`, { baseRevision: 1, model });
    assert.equal(r.status, 200, JSON.stringify(r.body));
  });
  after(async () => {
    globalThis.fetch = realFetch;
    await aaDb().from('aa_tech_lifecycles').delete().eq('product_key', key);
    await deleteProjects(created);
  });

  it('설계에서 뽑은 표를 보고, 다른 사용자의 것은 보이지 않는다', async () => {
    const { body, status } = await api(A).get('/api/aa/tech');
    assert.equal(status, 200, JSON.stringify(body));
    const mine = body.data.rows.filter((r) => r.uses.some((u) => u.projectId === project.id)).map((r) => r.id);
    assert.ok(mine.includes('tomcat@9.0') && mine.includes('oracle-database@19'), mine.join());
    assert.ok(!JSON.stringify((await api(B).get('/api/aa/tech')).body).includes(project.id));
  });

  it('저장하고 고친다. 오래된 화면과 다른 사용자는 막는다', async () => {
    const first = await put({ supportEnd: '2027-03-31', sourceUrl: 'https://example.com/policy', checkedAt: '2026-12-01', status: 'review', evidence: { peers: 'OS 확인' } });
    assert.equal(first.status, 200, JSON.stringify(first.body));
    const saved = first.body.data;
    assert.deepEqual([saved.supportEnd, saved.extendedEnd, saved.status, saved.evidence], ['2027-03-31', null, 'review', { peers: 'OS 확인' }]);
    assert.equal((await put({})).body.code, 'LIFECYCLE_CHANGED');
    const next = await put({ updatedAt: saved.updatedAt, note: '고침' });
    assert.deepEqual([next.body.data.status, next.body.data.supportEnd, next.body.data.note], ['check', null, '고침']);
    assert.equal((await put({ updatedAt: saved.updatedAt })).status, 409);
    assert.equal((await put({ updatedAt: next.body.data.updatedAt }, B)).status, 409);
    assert.equal((await put({ note: `sk-${'a'.repeat(24)}` })).body.code, 'SENSITIVE_DATA_DETECTED');
    const row = (await api(A).get('/api/aa/tech')).body.data.rows.find((r) => r.key === key);
    assert.deepEqual([row.uses, row.lifecycle.id], [[], saved.id]);
    assert.equal((await api(B).del(`/api/aa/tech/lifecycles/${saved.id}`)).status, 404);
    assert.equal((await api(A).del(`/api/aa/tech/lifecycles/${saved.id}`)).status, 204);
    assert.equal((await api(A).del('/api/aa/tech/lifecycles/x')).status, 404);
  });

  it('날짜 후보: 정해 둔 제품 이름만 바깥으로 보내고, 한 번 받은 것은 다시 묻지 않는다', async () => {
    const asked = [];
    let reply = () => { throw new TypeError('fetch failed'); };
    // Supabase 클라이언트도 fetch를 쓰므로 endoflife.date만 가로챈다
    globalThis.fetch = (url, init) => (String(url.url ?? url).startsWith('https://endoflife.date/') ? (asked.push(String(url)), Promise.resolve().then(reply)) : realFetch(url, init));
    assert.equal((await api(A).get('/api/aa/tech/releases/customer-secret')).status, 404);
    assert.equal((await api(A).get(`/api/aa/tech/releases/${encodeURIComponent('../x')}`)).status, 404);
    assert.deepEqual(asked, []);
    assert.equal((await api(A).get('/api/aa/tech/releases/tomcat')).body.code, 'SOURCE_UNAVAILABLE');
    reply = () => Response.json({ result: { name: 'tomcat', label: 'Apache Tomcat', releases: [{ name: '9.0', eolFrom: '2027-03-31' }] } });
    const ok = await api(A).get('/api/aa/tech/releases/tomcat');
    assert.equal(ok.body.data.releases[0].supportEnd, '2027-03-31');
    await api(A).get('/api/aa/tech/releases/tomcat');
    assert.deepEqual(asked, Array(2).fill('https://endoflife.date/api/v1/products/tomcat/'));
    assert.ok([...SOURCES].every((s) => /^[a-z0-9-]+$/.test(s)));
  });

  it('DB: 브라우저에서 읽거나 쓸 수 없고, 출처 없는 판단은 저장되지 않는다', async () => {
    assert.ok((await browser.from('aa_tech_lifecycles').select('*').limit(1)).error);
    const { data: owner } = await aaDb().from('aa_projects').select('user_id').eq('id', project.id).single();
    const row = { user_id: owner.user_id, product_key: key, product_name: 'x', version: '9' };
    assert.ok((await browser.from('aa_tech_lifecycles').insert(row)).error);
    assert.equal((await aaDb().from('aa_tech_lifecycles').insert({ ...row, status: 'done' })).error?.code, '23514');
    assert.equal((await aaDb().from('aa_tech_lifecycles').insert({ ...row, support_end: '2027-01-02', extended_end: '2027-01-01' })).error?.code, '23514');
  });
});
