// Claude 호출 한 번의 사용량을 ai_usage에 남긴다. lib/claude.js만 부른다.
const supabase = require('./supabase');

/**
 * 기록에 실패해도 오류를 던지지 않는다 (AI 기능을 막지 않는다). 프롬프트와 응답은 받지도 남기지도 않는다.
 * usage는 Claude 응답의 usage. 이 앱은 프롬프트 캐시를 켜지 않지만, 웹 검색은 API가 스스로 캐시를 써서
 * 입력 일부가 cache_* 칸에 올 수 있으므로 더한다. 검색 요금은 여기에 남지 않는다
 */
async function logAiUsage({ userId, feature, model, usage }) {
  if (!usage) return; // 응답이 시작되기 전에 실패한 호출
  const input = usage.input_tokens + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0);
  try {
    const { error } = await supabase.from('ai_usage').insert({
      user_id: userId, feature, model, input_tokens: input, output_tokens: usage.output_tokens,
    });
    if (error) throw error;
  } catch (err) {
    console.error('[ai-usage] 사용량을 기록하지 못했습니다', { feature, model, cause: err.code || err.message });
  }
}

module.exports = { logAiUsage };
