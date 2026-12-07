// Sprint 12 — Finding 표시 규칙 (lib/aa/finding-format.ts)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { componentChoices, createErrorText, findingBasisLabel, findingsEnabled, suggestComponents } from '../../lib/aa/finding-format.ts';

const comp = (id, name, layer = 'logical', type = 'service') => ({ id, name, layer, type, properties: {}, requirementIds: [], decisionIds: [] });
const components = {
  cmp_pg: comp('cmp_pg', 'PostgreSQL', 'logical', 'database'),
  cmp_api: comp('cmp_api', 'Order API'),
  cmp_x: comp('cmp_x', 'X'),
  cmp_rds: comp('cmp_rds', 'PostgreSQL RDS', 'aws', 'aws.rds'),
};

describe('finding-format', () => {
  it('flag hides the UI only when explicitly false', () => {
    assert.equal(findingsEnabled(undefined), true);
    assert.equal(findingsEnabled('true'), true);
    assert.equal(findingsEnabled('false'), false);
  });

  it('labels the review basis', () => {
    assert.equal(findingBasisLabel({ basis: { type: 'version', versionId: 'v', label: 'v1.0' } }), 'v1.0 기준');
    assert.equal(findingBasisLabel({ basis: { type: 'draft', revision: 3 } }), 'Draft r3 기준');
    assert.equal(findingBasisLabel({ basis: null }), '기준 없음');
  });

  it('suggests logical components named in the excerpt, ignoring case and 1-letter names', () => {
    assert.deepEqual(suggestComponents('1. postgresql이 단일 장애점입니다. X 참고', components), ['cmp_pg']);
    assert.deepEqual(suggestComponents('관련 없음', components), []);
  });

  it('orders choices logical first, then by layer and name', () => {
    assert.deepEqual(componentChoices(components).map((c) => c.id), ['cmp_api', 'cmp_pg', 'cmp_x', 'cmp_rds']);
  });

  it('maps API error codes to guidance and falls back to the server message', () => {
    assert.match(createErrorText('STALE_BASIS', 'x'), /프로젝트 전체/);
    assert.match(createErrorText('EXCERPT_NOT_IN_ANSWER', 'x'), /원문/);
    assert.equal(createErrorText('SOMETHING_ELSE', '서버 문구'), '서버 문구');
  });
});
