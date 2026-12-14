// Casebook API를 실제 DB(로컬 Supabase)에 대고 한 바퀴: 설정 → 케이스 → 이벤트 → 회고 → 버전 → 개선 항목 → 삭제.
// DB 제약(복합 FK, applied_version CHECK, 케이스 삭제 시 cascade / set null)이 마이그레이션대로 동작하는지 본다.
// 테스트 사용자 B로만 쓰고(A의 설정은 건드리지 않음) 끝나면 B의 cb_* 행과 설정을 원래대로 돌린다.
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const env = require('../helpers/aa-env');
const { dbSkipReason, getTokens, USER_B } = env;

function cbDb() {
  const client = require('@supabase/supabase-js').createClient(
    process.env.AA_TEST_SUPABASE_URL, process.env.AA_TEST_SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
  return {
    from(table) {
      if (!String(table).startsWith('cb_')) throw new Error(`이 테스트는 cb_ 테이블만 접근합니다: ${table}`);
      return client.from(table);
    },
  };
}

describe('Casebook API on local DB', { skip: dbSkipReason }, () => {
  let api, savedSettings;
  const createdCases = [];
  const createdVersions = [];
  const createdImprovements = [];

  before(async () => {
    const { api: makeApi } = require('../helpers/aa-api');
    api = makeApi((await getTokens()).B);
    const { data } = await cbDb().from('cb_settings').select('codes').eq('user_id', USER_B).maybeSingle();
    savedSettings = data;
  });

  after(async () => {
    const db = cbDb();
    if (createdImprovements.length) await db.from('cb_improvements').delete().in('id', createdImprovements).eq('user_id', USER_B);
    if (createdVersions.length) await db.from('cb_versions').delete().in('id', createdVersions).eq('user_id', USER_B);
    if (createdCases.length) await db.from('cb_cases').delete().in('id', createdCases).eq('user_id', USER_B);
    if (savedSettings) await db.from('cb_settings').update({ codes: savedSettings.codes }).eq('user_id', USER_B);
    else await db.from('cb_settings').delete().eq('user_id', USER_B);
  });

  it('설정 → 케이스 → 이벤트 → 회고 → 개선 → 삭제', async () => {
    let res = await api.put('/api/casebook/settings', { codes: {
      package: [{ code: 'pkg-a', label: '패키지 A' }], stage: [{ code: 'stage-1', label: '단계 1' }],
      step: [{ code: 'step-1', label: '스텝 1' }], result: [{ code: 'ok', label: '완료' }],
    } });
    assert.equal(res.status, 200, JSON.stringify(res.body));

    res = await api.post('/api/casebook/cases', { kind: 'test', package_code: 'pkg-a', stage: 'stage-1', started_month: '2026-12', raw_delete_due_at: '2027-01-31' });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const caseId = res.body.data.id;
    createdCases.push(caseId);

    res = await api.post(`/api/casebook/cases/${caseId}/events`, { step_code: 'step-1', minutes: 25, result_code: 'ok', tool_version: 'v1' });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    res = await api.put(`/api/casebook/cases/${caseId}/retro`, { went_well: '정리 순서가 좋았다', next_change: '템플릿 보강' });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    res = await api.put(`/api/casebook/cases/${caseId}/retro`, { blocked: '입력 칸이 많다' });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.went_well, null);

    res = await api.post('/api/casebook/versions', { target_type: 'template', version: 'cbtest-v2' });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    createdVersions.push(res.body.data.id);

    res = await api.post('/api/casebook/improvements', { source_case_id: caseId, target_type: 'template', method_note: '칸 줄이기' });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const impId = res.body.data.id;
    createdImprovements.push(impId);
    for (const body of [{ status: 'approved' }, { status: 'applied', applied_version: 'cbtest-v2', before_metric: 25 }, { status: 'verified', after_metric: 18 }]) {
      res = await api.patch(`/api/casebook/improvements/${impId}`, body);
      assert.equal(res.status, 200, JSON.stringify(res.body));
    }

    res = await api.get(`/api/casebook/cases/${caseId}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.events.length, 1);
    assert.equal(res.body.data.improvements[0].status, 'verified');
    res = await api.get('/api/casebook/cases');
    const listed = res.body.data.find(c => c.id === caseId);
    assert.equal(listed.total_minutes, 25);

    // 케이스 삭제: 이벤트·회고는 함께 지워지고 개선 항목은 출처만 비워진다
    res = await api.del(`/api/casebook/cases/${caseId}`);
    assert.equal(res.status, 200);
    const db = cbDb();
    assert.equal((await db.from('cb_events').select('id').eq('case_id', caseId)).data.length, 0);
    assert.equal((await db.from('cb_retros').select('id').eq('case_id', caseId)).data.length, 0);
    const imp = (await db.from('cb_improvements').select('source_case_id').eq('id', impId).single()).data;
    assert.equal(imp.source_case_id, null);
  });

  it('DB CHECK: applied 상태에 반영 버전이 없으면 거부, 메모 300자 초과 거부', async () => {
    const db = cbDb();
    let r = await db.from('cb_improvements').insert({ user_id: USER_B, target_type: 'rubric', status: 'applied', method_note: 'x' });
    assert.equal(r.error?.code, '23514');
    r = await db.from('cb_versions').insert({ user_id: USER_B, target_type: 'rubric', version: 'cbtest-long', change_note: '가'.repeat(301) });
    assert.equal(r.error?.code, '23514');
  });
});
