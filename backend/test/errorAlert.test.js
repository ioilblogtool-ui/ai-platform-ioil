// 오류 알림: 꺼짐, 보내는 내용, 묶기·개수 제한, 전송 실패, 처리되지 않은 예외
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { WINDOW_MS, MAX_PER_WINDOW, errorKind, routeTemplate, createErrorAlerter, installCrashAlert } = require('../lib/errorAlert');

const SLACK = 'https://hooks.slack.test/services/secret-path';

function setup({ url = SLACK, respond = async () => ({ ok: true, status: 200 }) } = {}) {
  const sent = [];
  const logs = [];
  const clock = { t: 0 };
  const push = (...args) => logs.push(args.join(' '));
  const alerter = createErrorAlerter({
    url,
    now: () => clock.t,
    log: { log: push, warn: push, error: push },
    fetch: async (target, options) => { sent.push({ target: String(target), body: JSON.parse(options.body) }); return respond(); },
  });
  return { ...alerter, sent, logs, clock, state: { set respond(fn) { respond = fn; } } };
}

test('주소가 없으면 아무 일도 하지 않고, 종료 핸들러도 달지 않는다', async () => {
  const a = setup({ url: '' });
  assert.equal(a.enabled, false);
  assert.equal(await a.alertError({ where: 'GET /x', status: 500 }), false);
  assert.deepEqual([a.sent, a.logs], [[], []]);
  installCrashAlert(a, { on: () => assert.fail('핸들러를 달면 안 된다') });
});

test('https 주소가 아니면 켜지 않고, 경고에 주소를 적지 않는다', () => {
  for (const url of ['http://hooks.test/secret-path', 'secret-path']) {
    const a = setup({ url });
    assert.equal(a.enabled, false);
    assert.equal(a.logs.length, 1);
    assert.doesNotMatch(a.logs[0], /secret-path/);
  }
});

test('Slack은 text, Discord는 content로 보낸다', async () => {
  const slack = setup();
  assert.equal(await slack.alertError({ where: 'GET /api/x/:id', status: 500, kind: 'PGRST301' }), true);
  assert.match(slack.sent[0].body.text, /`GET \/api\/x\/:id` · `500` · `PGRST301`/);

  const discord = setup({ url: 'https://discord.com/api/webhooks/1/secret' });
  await discord.alertError({ where: 'GET /x', status: 500 });
  assert.match(discord.sent[0].body.content, /GET \/x/);
  assert.deepEqual(discord.sent[0].body.allowed_mentions, { parse: [] });
});

test('errorKind는 이름·코드·상태만 뽑고 문구와 이상한 값은 버린다', () => {
  assert.equal(errorKind(new TypeError('kim@example.test')), 'TypeError');
  assert.equal(errorKind({ code: '23505', message: '홍길동', details: 'x' }), '23505');
  assert.equal(errorKind(Object.assign(new Error('x'), { status: 529 })), 'Error 529');
  assert.equal(errorKind(new TypeError('fetch failed', { cause: { code: 'ECONNREFUSED' } })), 'TypeError ECONNREFUSED');
  for (const v of [undefined, null, 'kim@example.test', {}, { code: 'kim@example.test' }, { code: '01012345678' }, { status: 200 }]) {
    assert.equal(errorKind(v), null);
  }
});

test('routeTemplate은 하위 라우터 경로의 실제 값을 가린다', () => {
  const id = '11111111-1111-4111-8111-111111111111';
  assert.equal(routeTemplate({ baseUrl: '/api/jobs', route: { path: '/:id/skip' }, params: { id } }), '/api/jobs/:id/skip');
  assert.equal(routeTemplate({ baseUrl: '/api/jobs', route: { path: '/' }, params: {} }), '/api/jobs');
  assert.equal(routeTemplate({ baseUrl: `/api/aa/projects/${id}/notes`, route: { path: '/' }, params: { projectId: id } }), '/api/aa/projects/:projectId/notes');
  assert.equal(routeTemplate({ baseUrl: '/api/x/kim%40a.test', params: { name: 'kim@a.test' } }), '/api/x/:name/…');
  assert.equal(routeTemplate({ baseUrl: `/api/x/${id}`, params: {} }), '/api/x/:id/…');
  assert.equal(routeTemplate({ baseUrl: '', params: {} }), '(라우트 밖)');
});

test('같은 오류는 30분에 한 번만 보내고, 다음 알림에 그동안의 횟수를 적는다', async () => {
  const a = setup();
  const event = { where: 'GET /x', status: 500 };
  for (let i = 0; i < 5; i++) await a.alertError(event);
  assert.equal(a.sent.length, 1);
  await a.alertError({ ...event, status: 502 }); // 다른 오류는 따로 보낸다
  assert.equal(a.sent.length, 2);

  a.clock.t = WINDOW_MS;
  await a.alertError(event);
  assert.equal(a.sent.length, 3);
  assert.match(a.sent[2].body.text, /4번 더/);
});

test('서로 다른 오류가 한꺼번에 나도 한도까지만 보내고 생략한 수를 알린다', async () => {
  const a = setup();
  for (let i = 0; i < MAX_PER_WINDOW + 7; i++) await a.alertError({ where: `GET /r${i}`, status: 500 });
  assert.equal(a.sent.length, MAX_PER_WINDOW);
  a.clock.t = WINDOW_MS;
  await a.alertError({ where: 'GET /later', status: 500 });
  assert.match(a.sent.at(-1).body.text, /다른 오류 7건/);
});

test('전송이 실패해도 던지지 않고, 주소를 로그에 남기지 않고, 다음에 다시 시도한다', async () => {
  const a = setup({ respond: async () => { throw new TypeError(`fetch failed ${SLACK}`); } });
  const event = { where: 'GET /x', status: 500 };
  assert.equal(await a.alertError(event), false);
  a.state.respond = async () => ({ ok: false, status: 404 });
  assert.equal(await a.alertError(event), false);
  assert.equal(a.logs.length, 2);
  assert.doesNotMatch(a.logs.join('\n'), /secret-path/);

  a.state.respond = async () => ({ ok: true, status: 200 });
  assert.equal(await a.alertError(event), true);
  assert.match(a.sent.at(-1).body.text, /2번 더/);

  for (let i = 0; i < 50; i++) { a.state.respond = async () => ({ ok: false, status: 500 }); await a.alertError({ where: 'GET /y', status: 500 }); }
  assert.equal(a.sent.length, MAX_PER_WINDOW); // 계속 실패해도 시도 횟수는 한도를 넘지 않는다
});

// 실제 프로세스에서 확인한다: 알림을 보낸 뒤 원래대로 원문을 출력하고 종료 코드 1로 끝난다
for (const [name, crash, label] of [
  ['예외', "setTimeout(() => { throw new RangeError('개인 정보'); }, 0)", '처리되지 않은 예외'],
  ['Promise 거부', "Promise.reject(new RangeError('개인 정보'))", '처리되지 않은 Promise 거부'],
]) {
  test(`처리되지 않은 ${name}: 알리고 종료 코드 1로 끝난다`, () => {
    const script = `
      const { createErrorAlerter, installCrashAlert } = require('./lib/errorAlert');
      const fetch = async (_url, o) => { await new Promise((r) => setTimeout(r, 20)); process.stdout.write(o.body); return { ok: true }; };
      installCrashAlert(createErrorAlerter({ url: '${SLACK}', fetch }));
      setInterval(() => {}, 1000); // 서버처럼 계속 떠 있는 상태
      ${crash};`;
    const child = spawnSync(process.execPath, ['-e', script], { cwd: path.join(__dirname, '..'), encoding: 'utf8', timeout: 20_000 });
    assert.equal(child.status, 1);
    assert.match(child.stderr, /RangeError: 개인 정보/);
    assert.match(child.stdout, new RegExp(label));
    assert.match(child.stdout, /RangeError/);
    assert.doesNotMatch(child.stdout, /개인 정보/);
  });
}
