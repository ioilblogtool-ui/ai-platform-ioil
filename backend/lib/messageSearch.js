// 대화 본문 검색용 순수 함수 (Supabase를 불러오지 않는다. 테스트: test/messageSearch.test.js)

const SNIPPET_BEFORE = 20;
const SNIPPET_LENGTH = 80;

/** ilike 패턴에서 글자 그대로 찾도록 \ % _ 를 이스케이프한다 */
function escapeLike(text) {
  return String(text).replace(/[\\%_]/g, '\\$&');
}

/** 검색어는 앞뒤 공백을 빼고 2~100자. 아니면 null */
function normalizeQuery(q) {
  if (typeof q !== 'string') return null;
  const text = q.trim().replace(/\s+/g, ' ');
  return text.length >= 2 && text.length <= 100 ? text : null;
}

/** 본문에서 검색어 주변만 한 줄로 잘라 보여 준다 (대소문자 무시) */
function makeSnippet(content, query) {
  const flat = String(content ?? '').replace(/\s+/g, ' ').trim();
  const at = flat.toLowerCase().indexOf(String(query).toLowerCase());
  const start = Math.max(0, (at < 0 ? 0 : at) - SNIPPET_BEFORE);
  const end = Math.min(flat.length, start + SNIPPET_LENGTH);
  return `${start > 0 ? '…' : ''}${flat.slice(start, end)}${end < flat.length ? '…' : ''}`;
}

module.exports = { escapeLike, normalizeQuery, makeSnippet };
