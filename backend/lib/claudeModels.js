// Claude 모델 설정. 모델 이름은 이 파일에만 적는다 (라우트에 직접 쓰지 않는다).
// 화면용 사본은 frontend/lib/chat-models.ts이고, 다르면 frontend/test/chat-models.test.mjs가 실패한다.

// 콘텐츠 생성·리포트·유사도 검사에 쓰는 모델
const DEFAULT_MODEL = 'claude-sonnet-5-5';

// AA 요구사항 자료 분석 (Intake). 누락이 가장 큰 문제라 상위 모델을 쓴다
const INTAKE_MODEL = process.env.AA_INTAKE_MODEL || 'claude-opus-5-5';

// 채팅에서 고를 수 있는 모델. effort가 높을수록 답하기 전에 더 오래 생각한다 (생각도 출력 토큰으로 과금)
const CHAT_MODELS = {
  fast:  { model: 'claude-haiku-5-5',  effort: 'low' },
  basic: { model: DEFAULT_MODEL,       effort: 'low' },
  deep:  { model: 'claude-opus-5-5',   effort: 'medium' },
};
const DEFAULT_CHAT_MODEL = 'basic';

/** 요청의 model 값 → 설정. 없으면 기본, 목록에 없는 값이면 null */
function resolveChatModel(key) {
  if (key === undefined || key === null) return CHAT_MODELS[DEFAULT_CHAT_MODEL];
  return typeof key === 'string' && Object.hasOwn(CHAT_MODELS, key) ? CHAT_MODELS[key] : null;
}

/**
 * 응답에서 답변 글만 모은다. 새 모델은 첫 블록이 생각(thinking)일 수 있어 content[0]을 바로 읽으면 안 된다.
 * 모델이 답변을 거절했거나 글이 없으면 code가 붙은 오류를 던진다.
 */
function readText(response) {
  if (response.stop_reason === 'refusal') {
    throw Object.assign(new Error('AI가 이 요청에는 답할 수 없다고 응답했습니다. 내용을 바꿔 다시 시도해 주세요.'), { code: 'AI_REFUSED' });
  }
  const text = (response.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
  if (!text.trim()) {
    throw Object.assign(new Error('AI 응답이 비어 있습니다. 다시 시도해 주세요.'), { code: 'AI_EMPTY' });
  }
  return text;
}

module.exports = { DEFAULT_MODEL, INTAKE_MODEL, CHAT_MODELS, DEFAULT_CHAT_MODEL, resolveChatModel, readText };
