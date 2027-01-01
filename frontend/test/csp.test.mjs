import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCsp, cspHeaderName } from '../lib/csp.ts';

const rules = (options) => Object.fromEntries(buildCsp({ nonce: 'abc', ...options }).split('; ').map((r) => { const [name, ...values] = r.split(' '); return [name, values]; }));

test('스크립트는 이번 요청의 nonce가 있어야 하고, eval은 개발 서버에서만 허용한다', () => {
  assert.deepEqual(rules()['script-src'], ["'self'", "'nonce-abc'", "'strict-dynamic'"]);
  assert.ok(!buildCsp({ nonce: 'abc' }).includes('unsafe-eval'));
  assert.ok(rules({ dev: true })['script-src'].includes("'unsafe-eval'"));
});

test('연결은 백엔드와 Supabase까지만, 주소의 경로는 빼고 허용한다', () => {
  assert.deepEqual(rules({ apiUrl: 'https://api.example.com/v1/', supabaseUrl: 'https://db.example.com' })['connect-src'],
    ["'self'", 'https://api.example.com', 'https://db.example.com']);
  assert.deepEqual(rules({ apiUrl: '잘못된 주소; script-src *' })['connect-src'], ["'self'"]);
});

test('CSP_ENFORCE가 true일 때만 막는다', () => {
  assert.equal(cspHeaderName('true'), 'Content-Security-Policy');
  for (const off of [undefined, '', 'false']) assert.equal(cspHeaderName(off), 'Content-Security-Policy-Report-Only');
});
