// Claude 모델 설정. 모델 이름은 이 파일에만 적는다 (라우트에 직접 쓰지 않는다).
// 화면용 사본은 frontend/lib/chat-models.ts이고, 다르면 frontend/test/chat-models.test.mjs가 실패한다.

// 콘텐츠 생성·리포트·유사도 검사에 쓰는 모델
const DEFAULT_MODEL = 'claude-sonnet-5-5';

// AA 요구사항 자료 분석 (Intake). 누락이 가장 큰 문제라 상위 모델을 쓴다
const INTAKE_MODEL = process.env.AA_INTAKE_MODEL || 'claude-opus-5-5';

// AA 내부 구성 제안. 결과를 사람이 하나씩 고르므로 기본 모델을 쓴다
const ASSIST_MODEL = process.env.AA_ASSIST_MODEL || DEFAULT_MODEL;

// 나만의 AI 통합 입력. 짧은 글을 정해진 칸으로 나누고 사람이 확인하므로 저렴한 모델을 쓴다
const ENTRY_MODEL = 'claude-haiku-5-5';

// 커리어 업무 기록 정리. 경력기술서에 쓸 문장을 만들므로 기본 모델을 쓴다
const CAREER_MODEL = DEFAULT_MODEL;

// 채팅에서 고를 수 있는 모델. effort가 높을수록 답하기 전에 더 오래 생각한다 (생각도 출력 토큰으로 과금)
const CHAT_MODELS = {
  fast:  { model: 'claude-haiku-5-5',  effort: 'low' },
  basic: { model: DEFAULT_MODEL,       effort: 'low' },
  deep:  { model: 'claude-opus-5-5',   effort: 'medium' },
};
const DEFAULT_CHAT_MODEL = 'basic';

// 모델 단가 (USD, 100만 토큰당). 출처: https://platform.claude.com/docs/en/about-claude/pricing
// 모델을 바꾸거나 단가가 바뀌면 여기를 고치고 확인한 날짜를 적는다. 지난달 기록도 이 단가로 다시 계산된다.
const PRICES_CHECKED_AT = '2026-12-25';
const MODEL_PRICES = {
  // 프롬프트가 10만 토큰을 넘는 요청은 요청 전체에 비싼 단가가 붙는다
  'claude-haiku-5-5':  { input: 0.1, output: 0.5, long: { over: 100_000, input: 0.5, output: 2.5 } },
  'claude-sonnet-5-5': { input: 2, output: 10 },
  'claude-opus-5-5':   { input: 4, output: 20 },
};

/** 호출 한 번의 예상 비용(USD). 단가표에 없는 모델이면 null */
function costUsd(model, inputTokens, outputTokens) {
  if (!Object.hasOwn(MODEL_PRICES, model)) return null;
  const { long, ...base } = MODEL_PRICES[model];
  const price = long && inputTokens > long.over ? long : base;
  return (inputTokens * price.input + outputTokens * price.output) / 1e6;
}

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

/**
 * 웹 검색 답변의 글과 출처. 출처가 붙은 글 뒤에 [1] 같은 번호를 단다.
 * 마지막 검색 뒤의 글만 답변이다 (그 앞은 '검색해 보겠습니다' 같은 말)
 */
function readCited({ stop_reason, content }) {
  const pageAge = new Map();
  for (const block of content) {
    // 검색에 실패하면 content가 배열이 아니라 오류 객체다
    if (block.type === 'web_search_tool_result' && Array.isArray(block.content)) {
      for (const r of block.content) pageAge.set(r.url, r.page_age ?? null);
    }
  }
  const sources = [];
  const numberOf = ({ url, title }) => {
    const at = sources.findIndex((s) => s.url === url);
    return at >= 0 ? at + 1 : sources.push({ url, title: title || url, page_age: pageAge.get(url) ?? null });
  };
  const answer = content.slice(content.findLastIndex((b) => b.type === 'web_search_tool_result') + 1).map((block) => {
    const cited = block.type === 'text' ? (block.citations ?? []).filter((c) => /^https?:\/\//.test(c.url ?? '')) : [];
    if (!cited.length) return block;
    const marks = [...new Set(cited.map(numberOf))].map((n) => `[${n}]`).join('');
    const body = block.text.trimEnd();
    return { ...block, text: `${body} ${marks}${block.text.slice(body.length)}` };
  });
  return { text: readText({ stop_reason, content: answer }), sources };
}

module.exports = {
  DEFAULT_MODEL, INTAKE_MODEL, ASSIST_MODEL, ENTRY_MODEL, CAREER_MODEL, CHAT_MODELS, DEFAULT_CHAT_MODEL, MODEL_PRICES, PRICES_CHECKED_AT,
  costUsd, resolveChatModel, readText, readCited,
};
