// 콘텐츠 상태 전이 (lib/content-status.ts)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { CONTENT_TRANSITIONS, needsArchiveConfirm, nextStatuses } from '../lib/content-status.ts';

const { VALID_TRANSITIONS } = createRequire(import.meta.url)('../../backend/lib/contentStatus.js');

describe('content status transitions', () => {
  it('matches the backend rules', () => {
    assert.deepEqual(CONTENT_TRANSITIONS, VALID_TRANSITIONS);
  });

  it('returns nothing for an unknown status', () => {
    assert.deepEqual(nextStatuses('unknown'), []);
  });

  it('asks before archiving only when restoring would lose progress', () => {
    assert.equal(needsArchiveConfirm('idea', 'archived'), false);
    assert.equal(needsArchiveConfirm('in_dev', 'archived'), true);
    assert.equal(needsArchiveConfirm('in_dev', 'deployed'), false);
  });
});
