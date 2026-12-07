// Sprint 12 Finding 규칙 단위 테스트 (lib/aa/finding-rules.js, D-46)
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const r = require('../lib/aa/finding-rules');

describe('finding status transitions (Sprint 12)', () => {
  it('allows the Sprint 12 table and nothing else', () => {
    const allowed = [
      ['open', 'accepted'], ['open', 'rejected'],
      ['accepted', 'rejected'], ['accepted', 'resolved'], ['accepted', 'open'],
      ['rejected', 'open'], ['resolved', 'open'], ['in_validation', 'open'],
    ];
    for (const from of r.STATUSES) {
      for (const to of r.STATUSES) {
        const expected = allowed.some(([f, t]) => f === from && t === to);
        assert.equal(r.canTransition(from, to), expected, `${from} → ${to}`);
      }
    }
  });

  it('never enters in_validation and never resolves straight from open', () => {
    for (const from of r.STATUSES) assert.equal(r.canTransition(from, 'in_validation'), false);
    assert.equal(r.canTransition('open', 'resolved'), false);
    assert.equal(r.canTransition('nope', 'open'), false);
  });

  it('builds the status patch and clears the other reason', () => {
    const now = new Date('2026-12-07T00:00:00Z');
    assert.deepEqual(r.statusPatch('rejected', '읽기 전용 DB', now),
      { status: 'rejected', reject_reason: '읽기 전용 DB', resolve_reason: null, status_changed_at: '2026-12-07T00:00:00.000Z' });
    assert.deepEqual(r.statusPatch('open', null, now).reject_reason, null);
    assert.equal(r.statusPatch('resolved', 'Replica', now).resolve_reason, 'Replica');
  });
});

describe('finding reasons', () => {
  it('trims all whitespace and rejects blank or too long', () => {
    assert.equal(r.normalizeReason('  사유 \n'), '사유');
    assert.equal(r.normalizeReason(' \t\n '), null);
    assert.equal(r.normalizeReason(''), null);
    assert.equal(r.normalizeReason(undefined), null);
    assert.equal(r.normalizeReason(5), null);
    assert.equal(r.normalizeReason('가'.repeat(1000)), '가'.repeat(1000));
    assert.equal(r.normalizeReason('가'.repeat(1001)), null);
  });
});

describe('excerpt and orphaned', () => {
  it('matches an excerpt inside the answer, ignoring CRLF vs LF', () => {
    const answer = '## 검토\r\n1. DB가 단일 장애점입니다.\r\n   Replica를 두세요.\r\n\r\n2. 캐시';
    assert.equal(r.excerptInAnswer('1. DB가 단일 장애점입니다.\n   Replica를 두세요.', answer), true);
    assert.equal(r.excerptInAnswer('1. DB가 단일 장애점이다.', answer), false);
    assert.equal(r.excerptInAnswer('', answer), false);
  });

  it('is orphaned only when every linked component is gone', () => {
    const draft = { cmp_api: {}, cmp_cache: {} };
    assert.equal(r.isOrphaned([], draft), false);
    assert.equal(r.isOrphaned(['cmp_db'], draft), true);
    assert.equal(r.isOrphaned(['cmp_db', 'cmp_api'], draft), false);
    assert.equal(r.isOrphaned(['cmp_api'], draft), false);
    assert.equal(r.isOrphaned(['toString'], {}), true);   // 프로토타입 키에 속지 않는다
  });
});

describe('finding input', () => {
  const ok = { title: ' DB 단일 장애점 ', componentIds: ['cmp_db'], answerId: 'AAAAAAAA-0000-4000-8000-000000000001', excerpt: 'a\r\nb' };

  it('normalizes a valid item with defaults', () => {
    const { value, error } = r.checkFindingInput(ok, 0);
    assert.equal(error, undefined);
    assert.deepEqual(value, {
      title: 'DB 단일 장애점', area: 'reliability', severity: 'medium', rationale: '', recommendation: '',
      componentIds: ['cmp_db'], answerId: 'aaaaaaaa-0000-4000-8000-000000000001', excerpt: 'a\nb',
    });
  });

  it('reports the failing field', () => {
    const field = (item) => r.checkFindingInput(item, 2).error?.field;
    assert.equal(field({ ...ok, title: ' \t ' }), 'findings[2].title');
    assert.equal(field({ ...ok, title: 'x'.repeat(121) }), 'findings[2].title');
    assert.equal(field({ ...ok, area: 'speed' }), 'findings[2].area');
    assert.equal(field({ ...ok, severity: 'critical' }), 'findings[2].severity');
    assert.equal(field({ ...ok, rationale: 'x'.repeat(2001) }), 'findings[2].rationale');
    assert.equal(field({ ...ok, componentIds: ['cmp_db', 'cmp_db'] }), 'findings[2].componentIds');
    assert.equal(field({ ...ok, componentIds: 'cmp_db' }), 'findings[2].componentIds');
    assert.equal(field({ ...ok, excerpt: 'x'.repeat(4001) }), 'findings[2].excerpt');
    assert.equal(field({ ...ok, answerId: null }), 'findings[2].answerId');
    assert.equal(field({ ...ok, requirementIds: [] }), 'findings[2].requirementIds');
    assert.equal(field(null), 'findings[2]');
  });

  it('allows a project-wide finding without answer or excerpt', () => {
    const { value } = r.checkFindingInput({ title: '전체 의견' }, 0);
    assert.deepEqual(value.componentIds, []);
    assert.equal(value.answerId, null);
    assert.equal(value.excerpt, null);
  });
});

describe('finding serialization', () => {
  it('adds basis, orphaned and allowed transitions', () => {
    const row = {
      id: 'f1', code: 'F-001', review_id: 'r1', area: 'reliability', severity: 'high', title: 't', rationale: '', recommendation: '',
      origin: 'external_ai', excerpt: null, answer_id: null, component_ids: ['cmp_db'], anchor: 'component', status: 'accepted',
      reject_reason: null, resolve_reason: null, status_changed_at: null, created_at: 'now',
    };
    const out = r.serializeFinding(row, { draftComponents: {}, review: { version_id: 'v1' }, versions: new Map([['v1', { label: 'v1.0' }]]) });
    assert.deepEqual(out.basis, { type: 'version', versionId: 'v1', label: 'v1.0' });
    assert.equal(out.orphaned, true);
    assert.deepEqual(out.allowedTransitions, ['rejected', 'resolved', 'open']);
    assert.deepEqual(r.serializeFinding(row, { review: { version_id: null, draft_revision: 3 } }).basis, { type: 'draft', revision: 3 });
  });

  it('counts only open and accepted findings by severity', () => {
    const rows = [
      { status: 'open', severity: 'high' }, { status: 'accepted', severity: 'high' }, { status: 'rejected', severity: 'high' },
      { status: 'resolved', severity: 'low' }, { status: 'open', severity: 'low' },
    ];
    assert.deepEqual(r.countOpenBySeverity(rows), { high: 2, medium: 0, low: 1 });
  });
});
