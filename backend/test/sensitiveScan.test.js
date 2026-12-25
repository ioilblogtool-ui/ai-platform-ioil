// 비밀값 검사: 잡아야 할 것을 잡고, 긴 글에서도 서버를 오래 붙잡지 않는지 확인한다.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { scanForSecrets, scanForExport } = require('../lib/aa/sensitive-scan');

const rules = (hits) => hits.map(h => h.rule);
const part = (c, n = 12) => c.repeat(n);
const jwt = `eyJ${part('a')}.${part('b')}.${part('c')}`;

test('JWT는 앞뒤에 글자가 붙어 있어도 잡고, 샘플은 토큰 앞 4자만 보인다', () => {
  for (const text of [jwt, `토큰: ${jwt}`, `token_${jwt}`, `a.${jwt}`, `${part('x')}.${part('y')}.${jwt}`, `(${jwt}.d)`]) {
    const [hit] = scanForSecrets(text);
    assert.equal(hit?.rule, 'jwt', text);
    assert.equal(hit.sample, 'eyJa****');
  }
});

test('JWT 모양이 아니면 잡지 않는다', () => {
  for (const text of ['eyJ', `eyJ${part('a')}`, `eyJ${part('a')}.${part('b')}`, `eyJshort.${part('b')}.${part('c')}`, `eyJ${part('a')}.short.${part('c')}`]) {
    assert.deepEqual(scanForSecrets(text), [], text);
  }
});

test('내보내기 경고: 내부 도메인·이메일을 문장 안에서도 잡는다', () => {
  assert.deepEqual(rules(scanForExport('주소는 db.team-a.internal, 문의 ops@example.com').warnings), ['internal_domain', 'email']);
  assert.deepEqual(rules(scanForExport(`${'a.'.repeat(30)}db.internal`).warnings), ['internal_domain']);
  assert.deepEqual(scanForExport('internal 문서와 example.com').warnings, []);
});

test('같은 모양이 길게 이어진 글도 금방 끝난다', () => {
  // 시간이 길이의 제곱에 비례하면 이 크기에서 수십 초가 걸린다
  for (const unit of ['eyJ', 'eyJabcdefgh.', 'a.', 'a-', 'a@', 'a%', '-----BEGIN ']) {
    const text = unit.repeat(Math.ceil(256 * 1024 / unit.length));
    const started = performance.now();
    scanForExport(text);
    const ms = performance.now() - started;
    assert.ok(ms < 2000, `${JSON.stringify(unit)} 256KB: ${Math.round(ms)}ms`);
  }
});
