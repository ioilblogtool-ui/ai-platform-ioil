const test = require('node:test');
const assert = require('node:assert/strict');
const { keepWarmInterval, warmDb, startDbKeepWarm } = require('../lib/dbKeepWarm');

const quiet = () => { const lines = []; const add = (m) => lines.push(m); return { lines, log: add, warn: add, error: add }; };
function fakeDb({ auth = async () => ({ error: { status: 404, message: 'User not found' } }), rest = async () => ({ error: null }) } = {}) {
  const calls = [];
  return {
    calls,
    auth: { admin: { getUserById: (id) => { calls.push(['auth', id]); return auth(); } } },
    from: (table) => ({ select: (cols) => ({ limit: (n) => { calls.push([table, cols, n]); return rest(table); } }) }),
  };
}

test('간격은 1~60분만 받고 나머지는 끈다', () => {
  assert.equal(keepWarmInterval('4'), 240_000);
  for (const v of [undefined, '', '0', '-1', '0.1', '61', 'abc', 'Infinity']) assert.equal(keepWarmInterval(v), null, String(v));
});

test('auth와 자료를 한 줄씩만 조회하고, 없는 사용자 404는 실패로 보지 않는다', async () => {
  const db = fakeDb();
  const log = quiet();
  assert.deepEqual((await warmDb(db, log)).failed, []);
  assert.equal(db.calls[0][0], 'auth');
  assert.ok(db.calls.length > 1);
  for (const [, cols, n] of db.calls.slice(1)) assert.deepEqual([cols, n], ['id', 1]);
  assert.deepEqual(log.lines, []);
});

test('DB 오류나 연결 실패는 던지지 않고 로그에 남긴다', async () => {
  const log = quiet();
  const db = fakeDb({
    auth: async () => { throw new Error('연결 끊김'); },
    rest: async (table) => ({ error: table === 'aa_projects' ? { message: '권한 없음' } : null }),
  });
  assert.deepEqual((await warmDb(db, log)).failed, ['auth: 연결 끊김', 'aa_projects: 권한 없음']);
  assert.equal(log.lines.length, 1);
});

test('auth의 404가 아닌 오류는 실패다', async () => {
  const { failed } = await warmDb(fakeDb({ auth: async () => ({ error: { status: 401, message: 'invalid key' } }) }), quiet());
  assert.deepEqual(failed, ['auth: invalid key']);
});

test('값이 없으면 켜지지 않는다', () => {
  const db = fakeDb();
  assert.equal(startDbKeepWarm(db, { value: '', log: quiet() }), null);
  assert.equal(startDbKeepWarm(db, { value: 'abc', log: quiet() }), null);
  assert.equal(db.calls.length, 0);
});

test('바로 한 번 조회하고 간격마다 다시 조회하되, 앞 조회가 끝나지 않으면 건너뛴다', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let finish;
  const db = fakeDb({ auth: () => new Promise((resolve) => { finish = () => resolve({ error: null }); }) });
  const timer = startDbKeepWarm(db, { value: '4', log: quiet() });
  const rounds = () => db.calls.filter(([name]) => name === 'auth').length;
  assert.equal(rounds(), 1);
  t.mock.timers.tick(240_000);
  assert.equal(rounds(), 1);
  finish();
  await new Promise((resolve) => setImmediate(resolve));
  t.mock.timers.tick(240_000);
  assert.equal(rounds(), 2);
  clearInterval(timer);
  finish();
});
