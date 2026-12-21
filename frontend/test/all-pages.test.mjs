// 목록 전체 받기 (lib/all-pages.ts)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { loadAllPages } from '../lib/all-pages.ts';

const rows = (n) => Array.from({ length: n }, (_, i) => ({ id: `d${i}` }));

function pager(all, { withTotal = true } = {}) {
  const calls = [];
  const fetchPage = async ({ limit, offset }) => {
    calls.push(offset);
    assert.ok(calls.length < 20, '멈추지 않고 계속 요청한다');
    return { data: all.slice(offset, offset + limit), ...(withTotal ? { total: all.length } : {}) };
  };
  return { calls, fetchPage };
}

describe('loadAllPages', () => {
  it('collects every row in order across pages', async () => {
    const { calls, fetchPage } = pager(rows(45));
    assert.deepEqual(await loadAllPages(fetchPage, 20), rows(45));
    assert.deepEqual(calls, [0, 20, 40]);
  });

  it('does not ask again when the last page is exactly full', async () => {
    const { calls, fetchPage } = pager(rows(40));
    assert.equal((await loadAllPages(fetchPage, 20)).length, 40);
    assert.deepEqual(calls, [0, 20]);
  });

  it('returns an empty list for no rows, and stops without a total', async () => {
    assert.deepEqual(await loadAllPages(pager([]).fetchPage, 20), []);
    const { calls, fetchPage } = pager(rows(25), { withTotal: false });
    assert.equal((await loadAllPages(fetchPage, 20)).length, 25);
    assert.deepEqual(calls, [0, 20]);
  });

  it('keeps one copy of a row that moved to the next page', async () => {
    const pages = [{ data: [{ id: 'a' }, { id: 'b' }], total: 4 }, { data: [{ id: 'b' }, { id: 'c' }], total: 4 }];
    assert.deepEqual((await loadAllPages(async () => pages.shift(), 2)).map((r) => r.id), ['a', 'b', 'c']);
  });

  it('stops when rows were deleted while loading, and passes errors on', async () => {
    const pages = [{ data: rows(2), total: 4 }, { data: [], total: 2 }];
    assert.equal((await loadAllPages(async () => pages.shift(), 2)).length, 2);
    await assert.rejects(loadAllPages(async () => { throw new Error('network'); }), /network/);
  });
});
