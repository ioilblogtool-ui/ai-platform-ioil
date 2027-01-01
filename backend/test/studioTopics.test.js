// 콘텐츠 소재의 읽기·점수·고르기·입력 규칙 (lib/studio)
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { urlKey, scoreRows, pickTopics, MAX_PER_SOURCE } = require('../lib/studio/topics');
const { parseFeed, parseYoutube, sourcesFor, clean, DEFAULTS } = require('../lib/studio/sources');
const { newBrand, brandPatch, newTopic, topicPatch, StudioError } = require('../lib/studio/rules');

const NOW = Date.parse('2027-01-10T00:00:00Z');
const ago = (days) => new Date(NOW - days * 864e5).toISOString();
const row = (n, over = {}) => ({ title: `Tool ${n}`, url: `https://example.test/${n}`, popularity: n, unit: '점', at: ago(0), ...over });

test('추적 값·www·끝 빗금이 달라도 같은 주소로 본다', () => {
  assert.equal(urlKey('https://www.example.test/a/?utm_source=x&id=3#top'), 'example.test/a?id=3');
  assert.equal(urlKey('http://example.test/a?id=3'), 'example.test/a?id=3');
  assert.notEqual(urlKey('https://example.test/a?id=3'), urlKey('https://example.test/a?id=4'));
  for (const bad of ['javascript:alert(1)', 'ftp://a.test', 'https://u:p@a.test', '글자', null, `https://a.test/${'x'.repeat(500)}`]) assert.equal(urlKey(bad), null, String(bad));
});

test('인기 순위·최신성·보여 주기 좋은 말로 점수를 매긴다', () => {
  const [low, high] = scoreRows('A', [row(1), row(2, { title: 'AI video tool' })], NOW);
  assert.equal(low.score, 20);
  assert.equal(high.score, 100);
  assert.equal(scoreRows('A', [row(1, { popularity: null, at: ago(7) })], NOW)[0].score, 30);
  assert.equal(scoreRows('A', [row(1, { at: ago(400), trending: true })], NOW)[0].score, 35);
});

test('오래된 글, 날짜나 주소를 읽지 못한 글, 다루지 않을 소재를 뺀다', () => {
  const rows = [row(1, { at: ago(15) }), row(2, { at: '' }), row(3, { url: 'javascript:1' }), row(4, { title: 'Uncensored image tool' }), row(5, { title: 'Face-swap' }), row(6)];
  assert.deepEqual(scoreRows('A', rows, NOW).map((t) => t.title), ['Tool 6']);
});

test('같은 주소는 한 번, 한 수집처에서는 정한 수까지만 새로 넣는다', () => {
  const many = scoreRows('A', Array.from({ length: 30 }, (_, i) => row(i)), NOW);
  const other = scoreRows('B', [row(0), row(99)], NOW);
  const picked = pickTopics([...many, ...other], new Map(), 'now');
  assert.equal(picked.filter((t) => t.source === 'A').length, MAX_PER_SOURCE);
  assert.equal(new Set(picked.map((t) => t.url_key)).size, picked.length);
});

test('있던 소재는 처음 본 날을 지키고, 직접 넣은 소재는 건드리지 않는다', () => {
  const found = scoreRows('A', [row(1), row(2), row(3)], NOW);
  const existing = new Map([['example.test/1', { origin: 'collected', first_seen_at: 'old' }], ['example.test/2', { origin: 'manual' }]]);
  const picked = Object.fromEntries(pickTopics(found, existing, 'now').map((t) => [t.url_key, t.first_seen_at]));
  assert.deepEqual(picked, { 'example.test/1': 'old', 'example.test/3': 'now' });
  assert.ok(pickTopics(found, existing, 'now').every((t) => !('status' in t) && !('note' in t)));
});

test('RSS·Atom·유튜브를 읽는다', () => {
  const rss = '<rss><item><title><![CDATA[A &amp; <b>B</b>]]></title><link>https://a.test/1</link><pubDate>Fri, 01 Jan 2027 00:00:00 GMT</pubDate></item></rss>';
  assert.deepEqual(parseFeed(rss), [{ title: 'A & B', url: 'https://a.test/1', popularity: null, at: 'Fri, 01 Jan 2027 00:00:00 GMT' }]);
  const atom = '<feed><entry><title>v1</title><link rel="alternate" href="https://a.test/v1"/><updated>2027-01-01T00:00:00Z</updated></entry></feed>';
  assert.equal(parseFeed(atom)[0].url, 'https://a.test/v1');
  const yt = '<feed><entry><title>V</title><link rel="alternate" href="https://www.youtube.com/watch?v=1"/><published>2027-01-01T00:00:00Z</published><media:statistics views="42"/></entry></feed>';
  assert.equal(parseYoutube(yt)[0].popularity, 42);
  assert.deepEqual(parseFeed('<html>점검 중</html>'), []);
  assert.equal(clean('&amp;lt; &#x41;&#66;'), '&lt; AB');
});

test('찾을 말과 유튜브 채널만큼 출처가 늘어난다', () => {
  const names = sourcesFor({ keywords: ['a b'], youtube: [{ name: 'C', id: 'UC1' }] }).map((s) => s.name);
  assert.ok(names.includes('Show HN (a b)') && names.includes('YouTube C') && names.includes('GitHub'));
});

test('브랜드 입력을 검사한다', () => {
  const made = newBrand({ name: ' 예시 ', colors: ['#ff4b2b', '#FF4B2B'], user_id: 'x', last_try_at: 'x', ...DEFAULTS });
  assert.deepEqual([made.name, made.colors, 'user_id' in made, 'last_try_at' in made], ['예시', ['#FF4B2B'], false, false]);
  for (const bad of [undefined, {}, { name: ' ' }, { name: 'a', colors: ['red'] }, { name: 'a', stage: 'x' }, { name: 'a', youtube: [{ name: 'a', id: 'UC1&x=1' }] },
    { name: 'a', keywords: Array(11).fill('k') }, { name: 'a', channels: [{ platform: 'youtube', name: '', url: 'javascript:1', status: 'active' }] }]) assert.throws(() => newBrand(bad), StudioError, JSON.stringify(bad));
  assert.throws(() => brandPatch({ nothing: 1 }), StudioError);
});

test('소재 입력을 검사한다', () => {
  const t = newTopic({ title: '따라 해 보기', url: 'https://a.test/?utm_source=x', status: 'done', user_id: 'x' });
  assert.deepEqual([t.status, t.origin, t.url_key, 'user_id' in t], ['waiting', 'manual', 'a.test', false]);
  assert.equal(newTopic({ title: '주소 없음' }).url, null);
  for (const bad of [undefined, { title: '' }, { title: 'a', url: 'a.test' }, { title: 'a', note: 'x'.repeat(501) }]) assert.throws(() => newTopic(bad), StudioError);
  assert.deepEqual(topicPatch({ status: 'testing', title: '무시' }), { status: 'testing' });
  for (const bad of [{}, { status: 'x' }, { plan: 3 }]) assert.throws(() => topicPatch(bad), StudioError);
});
