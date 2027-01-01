// 브랜드와 소재의 입력 규칙 (DB 제약과 같은 한도). 틀리면 StudioError
const { urlKey } = require('./topics');

class StudioError extends Error {}
const fail = (message) => { throw new StudioError(message); };

const STAGES = ['preparing', 'active', 'paused'];
const PLATFORMS = ['youtube', 'instagram', 'tiktok', 'blog', 'other'];
const CHANNEL_STATUSES = ['preparing', 'active'];
const TOPIC_STATUSES = ['new', 'waiting', 'testing', 'done', 'dropped'];
const LIMITS = { colors: 6, channels: 10, keywords: 10, youtube: 15 };

function text(value, label, max, required = false) {
  if (value == null) value = '';
  if (typeof value !== 'string') fail(`${label}: 글자로 적어 주세요.`);
  const v = value.trim();
  if (required && !v) fail(`${label}: 비어 있습니다.`);
  if (v.length > max) fail(`${label}: ${max}자까지 적을 수 있습니다.`);
  return v;
}
const oneOf = (value, allowed, label) => (allowed.includes(value) ? value : fail(`${label} 값이 올바르지 않습니다.`));
function list(value, label, max, read) {
  if (!Array.isArray(value)) fail(`${label}: 목록이어야 합니다.`);
  if (value.length > max) fail(`${label}: ${max}개까지 넣을 수 있습니다.`);
  return value.map((v) => read(v ?? {}));
}
const unique = (rows, key = (r) => r) => [...new Map(rows.map((r) => [key(r), r])).values()];

const BRAND_FIELDS = {
  name: (v) => text(v, '이름', 40, true),
  tagline: (v) => text(v, '소개', 100),
  stage: (v) => oneOf(v, STAGES, '단계'),
  rules: (v) => text(v, '제작 규칙', 2000),
  colors: (v) => unique(list(v, '색', LIMITS.colors, (c) => (/^#[0-9a-f]{6}$/i.test(c) ? c.toUpperCase() : fail('색: #FF4B2B처럼 적어 주세요.')))),
  channels: (v) => list(v, '채널', LIMITS.channels, (c) => {
    const url = text(c.url, '채널 주소', 300);
    if (url && (!url.startsWith('https://') || !urlKey(url))) fail('채널 주소: https://로 시작하는 주소를 적어 주세요.');
    return { platform: oneOf(c.platform, PLATFORMS, '채널 종류'), name: text(c.name, '채널 이름', 60), url, status: oneOf(c.status, CHANNEL_STATUSES, '채널 상태') };
  }),
  keywords: (v) => unique(list(v, '찾을 말', LIMITS.keywords, (k) => text(k, '찾을 말', 40, true))),
  youtube: (v) => unique(list(v, '유튜브 채널', LIMITS.youtube, (c) => {
    const id = text(c.id, '유튜브 채널 ID', 24, true);
    if (!/^UC[\w-]{22}$/.test(id)) fail('유튜브 채널 ID: UC로 시작하는 24자를 적어 주세요.');
    return { name: text(c.name, '유튜브 채널 이름', 40, true), id };
  }), (c) => c.id),
  auto_collect: (v) => (typeof v === 'boolean' ? v : fail('자동 수집 값이 올바르지 않습니다.')),
};

function read(fields, input) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) fail('입력 형식이 올바르지 않습니다.');
  return Object.fromEntries(Object.entries(fields).filter(([key]) => input[key] !== undefined).map(([key, check]) => [key, check(input[key])]));
}
function some(fields) {
  if (!Object.keys(fields).length) fail('바꿀 내용이 없습니다.');
  return fields;
}

const newBrand = (input) => ({ name: BRAND_FIELDS.name(input?.name), ...read(BRAND_FIELDS, input) });
const brandPatch = (input) => some(read(BRAND_FIELDS, input));

const MEMO_FIELDS = { note: (v) => text(v, '무엇이 좋았나', 500), plan: (v) => text(v, '해볼 것', 500) };

/** 직접 넣는 소재. 바로 해 볼 생각으로 넣는 것이라 '대기'로 시작한다 */
function newTopic(input) {
  const memo = read(MEMO_FIELDS, input);
  const url = text(input.url, '주소', 500) || null;
  const key = url && urlKey(url);
  if (url && !key) fail('주소: http:// 또는 https://로 시작하는 주소를 적어 주세요.');
  return { title: text(input.title, '제목', 200, true), source: text(input.source, '어디서 봤나', 60), url, url_key: key, ...memo, origin: 'manual', status: 'waiting' };
}
const topicPatch = (input) => some(read({ ...MEMO_FIELDS, status: (v) => oneOf(v, TOPIC_STATUSES, '상태') }, input));

module.exports = { StudioError, STAGES, PLATFORMS, CHANNEL_STATUSES, TOPIC_STATUSES, LIMITS, newBrand, brandPatch, newTopic, topicPatch };
