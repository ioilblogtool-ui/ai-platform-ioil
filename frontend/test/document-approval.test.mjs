// 문서 승인 순서 (lib/document-approval.ts)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { approveAfterSave } from '../lib/document-approval.ts';

function steps({ dirty, saved = true, approveError }) {
  const calls = [];
  return {
    calls,
    options: {
      dirty,
      save: async () => { calls.push('save'); return saved; },
      approve: async () => { calls.push('approve'); if (approveError) throw approveError; },
      announce: () => calls.push('announce'),
    },
  };
}

describe('approveAfterSave', () => {
  it('고친 내용을 저장하고 승인한 뒤 상태 변경을 알린다', async () => {
    const s = steps({ dirty: true });
    assert.equal(await approveAfterSave(s.options), true);
    assert.deepEqual(s.calls, ['save', 'approve', 'announce']);
  });

  it('고친 내용이 없으면 저장하지 않는다', async () => {
    const s = steps({ dirty: false });
    assert.equal(await approveAfterSave(s.options), true);
    assert.deepEqual(s.calls, ['approve', 'announce']);
  });

  it('저장에 실패하면 승인하지 않는다', async () => {
    const s = steps({ dirty: true, saved: false });
    assert.equal(await approveAfterSave(s.options), false);
    assert.deepEqual(s.calls, ['save']);
  });

  it('승인에 실패하면 알리지 않고 오류를 넘긴다', async () => {
    const s = steps({ dirty: false, approveError: new Error('승인 실패') });
    await assert.rejects(approveAfterSave(s.options), /승인 실패/);
    assert.deepEqual(s.calls, ['approve']);
  });
});
