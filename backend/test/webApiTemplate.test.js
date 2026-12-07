// Sprint 12 Q1 — web-api 템플릿: 검증 오류 없음, Logical 5개·calls 4개, NFR 없음, DB 단일 인스턴스
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { validateModel } = require('../lib/aa/architecture-validator');
const tpl = require('../lib/aa/templates/web-api');

describe('web-api template (Sprint 12)', () => {
  it('is a valid Logical model with 5 components and 4 calls', () => {
    const m = tpl.model();
    const r = validateModel(m);
    assert.deepEqual(r.errors, []);
    assert.deepEqual(Object.values(m.components).map((c) => c.type).sort(), ['cache', 'client', 'database', 'gateway', 'service']);
    assert.equal(Object.values(m.relations).filter((x) => x.type === 'calls').length, 4);
    assert.equal(m.views.length, 1);
    assert.equal(m.views[0].nodes.length, 5);
    assert.equal(m.views[0].edges.length, 4);
  });

  it('seeds no requirements and keeps PostgreSQL single-instance', () => {
    assert.equal(tpl.requirements.length, 0);
    const m = tpl.model();
    assert.equal(m.components.cmp_postgres.properties.ha, 'none');
    assert.equal(m.components.cmp_order_api.technology, 'Spring Boot 3');
    for (const c of Object.values(m.components)) assert.deepEqual(c.requirementIds, []);
  });
});
