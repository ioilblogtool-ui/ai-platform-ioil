// 문서 승인과 콘텐츠 상태: 앞으로만 옮기고, 다시 승인해도 되돌리지 않는다
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { supabase, USERS, resetDb, auth, http } = require('../helpers/testApp');
const { IDS, seedUser } = require('../helpers/fixtures');

const A = IDS.A;

beforeEach(() => { resetDb(); seedUser('A'); });

async function approve(status, docType = 'plan') {
  await supabase.from('content_items').update({ status }).eq('id', A.item);
  await supabase.from('documents').update({ doc_type: docType }).eq('id', A.document);
  const res = await http('post', `/api/documents/${A.document}/approve`).set(auth(USERS.A));
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(supabase.rows('documents').find(d => d.id === A.document).status, 'approved');
  return supabase.rows('content_items').find(c => c.id === A.item).status;
}

test('처음 승인하면 다음 단계로 옮긴다', async () => {
  assert.equal(await approve('idea', 'plan'), 'planned');
  assert.equal(await approve('planned', 'design'), 'designed');
  assert.equal(await approve('designed', 'dev_request'), 'ready_dev');
});

test('이미 지난 단계의 문서를 다시 승인해도 상태는 그대로고 기록은 남는다', async () => {
  for (const status of ['planned', 'designed', 'ready_dev', 'in_dev', 'deployed', 'archived']) {
    assert.equal(await approve(status, 'plan'), status);
  }
  assert.equal(await approve('in_dev', 'dev_request'), 'in_dev');
  const last = supabase.rows('activity_logs').at(-1);
  assert.equal(last.event_type, 'document_approved');
  assert.equal(last.metadata.to, 'in_dev');
});
