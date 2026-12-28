// 화면이 보내는 값이 그대로 저장되는지: 비운 칸(null)은 지워지고, DB가 받지 않는 값은 400이다.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { supabase, USERS, resetDb, auth, http } = require('../helpers/testApp');
const { IDS, seedUser } = require('../helpers/fixtures');

const asA = (method, url) => http(method, url).set(auth(USERS.A));
const patchRow = (table, id, values) => supabase.from(table).update(values).eq('id', id);
const row = (table, id) => supabase.rows(table).find(r => r.id === id);

beforeEach(() => { resetDb(); seedUser('A'); });

test('비운 칸은 null로 저장된다 (부동산·고정비), 자산 상세는 빈 객체로 바뀐다', async () => {
  const { realestate, budgetFixed, asset } = IDS.A;
  await patchRow('realestate_watchlist', realestate, { address: '예전 주소', note: '예전 메모', price: 5 });
  await patchRow('budget_fixed_items', budgetFixed, { subcategory: '예전', person: '예전' });
  await patchRow('user_assets', asset, { metadata: { interest_rate: 3 } });

  assert.equal((await asA('put', `/api/my-ai/realestate/${realestate}`).send({ address: null, note: null, price: null })).status, 200);
  assert.equal((await asA('put', `/api/my-ai/budget/fixed/${budgetFixed}`).send({ subcategory: null, person: null })).status, 200);
  assert.equal((await asA('put', `/api/my-ai/assets/${asset}`).send({ metadata: {} })).status, 200);

  const { address, note, price } = row('realestate_watchlist', realestate);
  assert.deepEqual({ address, note, price }, { address: null, note: null, price: null });
  assert.equal(row('budget_fixed_items', budgetFixed).person, null);
  assert.deepEqual(row('user_assets', asset).metadata, {});
});

test('프롬프트: DB가 받지 않는 용도·모델은 저장·수정 모두 400', async () => {
  const base = { title: '제목', target_model: 'claude', usage_type: 'plan', content: '내용' };
  assert.equal((await asA('post', '/api/prompts').send(base)).status, 201);
  for (const bad of [{ usage_type: 'general' }, { usage_type: 'ideas' }, { target_model: 'other' }]) {
    assert.equal((await asA('post', '/api/prompts').send({ ...base, ...bad })).status, 400);
    assert.equal((await asA('patch', `/api/prompts/${IDS.A.prompt}`).send(bad)).status, 400);
  }
  assert.equal(row('prompt_library', IDS.A.prompt).usage_type, 'plan');
});

test('프롬프트: 최근에 쓴 것이 먼저, 쓴 적이 없는 것은 뒤에 최근에 만든 순서로 나온다', async () => {
  supabase.seed('prompt_library', [
    { id: 'old', created_at: '2026-01-01T00:00:00Z' },
    { id: 'new', created_at: '2026-03-01T00:00:00Z' },
    { id: 'middle', created_at: '2026-02-01T00:00:00Z' },
  ].map(p => ({ user_id: USERS.A.id, title: p.id, target_model: 'codex', usage_type: 'plan', content: 'c', last_used_at: null, ...p })));
  const order = async () => (await asA('get', '/api/prompts?target_model=codex')).body.map(p => p.id);
  assert.deepEqual(await order(), ['new', 'middle', 'old']);

  const use = (id, last_used_at) => asA('patch', `/api/prompts/${id}`).send({ last_used_at });
  assert.equal((await use('old', '2026-04-01T00:00:00.000Z')).status, 200);
  assert.equal((await use('middle', '2026-04-02T00:00:00.000Z')).status, 200);
  assert.deepEqual(await order(), ['middle', 'old', 'new']);
});

test('프롬프트 화면이 고르게 하는 용도는 모두 저장된다', async () => {
  const page = fs.readFileSync(path.join(__dirname, '../../../frontend/app/(ops)/prompt-library/page.tsx'), 'utf8');
  const shown = [...page.match(/const USAGE_TYPES = \[(.*?)\]/)[1].matchAll(/'(\w+)'/g)].map(m => m[1]);
  shown.push(page.match(/const EMPTY_FORM = .*usage_type: '(\w+)'/)[1]);
  assert.ok(shown.length > 1);
  for (const usage_type of shown) {
    const res = await asA('post', '/api/prompts').send({ title: 't', target_model: 'claude', usage_type, content: 'c' });
    assert.equal(res.status, 201, usage_type);
  }
});
