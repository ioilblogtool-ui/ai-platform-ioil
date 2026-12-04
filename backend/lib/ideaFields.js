// Claude가 만든 아이디어 JSON에서 content_ideas에 저장할 필드만 골라낸다.
// AI 응답을 그대로 펼쳐 insert하면 content_item_id, is_selected 같은 컬럼을
// 프롬프트 인젝션으로 덮어쓸 수 있으므로 반드시 이 함수를 거친다.

function toText(value) {
  if (value == null) return null;
  return typeof value === 'string' ? value : JSON.stringify(value);
}

function toStringArray(value) {
  if (!Array.isArray(value)) return null;
  return value.filter(v => typeof v === 'string');
}

function pickIdeaFields(parsed) {
  if (!parsed || typeof parsed !== 'object') return {};
  const score = Number(parsed.score);
  return {
    result_summary:    toText(parsed.result_summary),
    suggested_titles:  toStringArray(parsed.suggested_titles),
    suggested_outline: toStringArray(parsed.suggested_outline),
    seo_keywords:      toStringArray(parsed.seo_keywords),
    strengths:         toText(parsed.strengths),
    weaknesses:        toText(parsed.weaknesses),
    score:             Number.isFinite(score) ? Math.min(100, Math.max(0, Math.round(score))) : null,
  };
}

module.exports = { pickIdeaFields };
