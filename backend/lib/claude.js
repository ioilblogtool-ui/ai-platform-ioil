// Claude API 호출은 모두 이 파일을 거친다. 모델 설정과 응답 읽기는 claudeModels.js에 있다.
// 모든 함수는 userId와 feature(lib/aiUsage.js의 AI_FEATURES)를 받아 호출마다 사용량을 남긴다.
const Anthropic = require('@anthropic-ai/sdk');
const { DEFAULT_MODEL, readText } = require('./claudeModels');
const { logAiUsage } = require('./aiUsageLog');

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

function buildParams({ model = DEFAULT_MODEL, effort = 'low', maxTokens, system, messages, prompt, schema }) {
  return {
    model,
    max_tokens: maxTokens, // 생각에 쓰는 토큰도 포함한 한도
    output_config: { effort, ...(schema ? { format: { type: 'json_schema', schema } } : {}) },
    ...(system ? { system } : {}),
    messages: messages ?? [{ role: 'user', content: prompt }],
  };
}

/**
 * 호출을 시작하고 끝나면 사용량을 남긴다. 기록을 기다리지 않으므로 응답이 늦어지지 않는다.
 * 거절·잘린 답도 기록한다. 도중에 끊긴 호출은 그때까지 받은 값만 남아 출력 토큰이 실제보다 적을 수 있다.
 * → { stream, done: 최종 메시지 Promise }
 */
function startStream({ userId, feature, ...options }, requestOptions) {
  const params = buildParams(options);
  const stream = anthropic.messages.stream(params, requestOptions);
  const log = (usage) => { logAiUsage({ userId, feature, model: params.model, usage }); };
  const done = stream.finalMessage().then(
    (message) => { log(message.usage); return message; },
    (err) => { log(stream.currentMessage?.usage); throw err; },
  );
  return { stream, done };
}

/**
 * 한 번 묻고 답변 글과 사용 토큰을 받는다. 긴 응답도 시간 초과가 나지 않게 안에서는 스트리밍으로 받는다.
 * options: { userId, feature, model, effort, maxTokens, system, messages | prompt } → { text, tokensUsed }
 */
async function askClaude(options) {
  const response = await startStream(options).done;
  if (response.stop_reason === 'max_tokens') {
    console.warn(`[claude] 응답이 길이 한도(${options.maxTokens})에서 잘렸습니다 (${options.feature})`);
  }
  return {
    text: readText(response),
    tokensUsed: response.usage.input_tokens + response.usage.output_tokens,
  };
}

/**
 * 정해진 모양(schema)의 JSON으로 답을 받는다. 끝까지 만든 답만 돌려주고, 잘렸으면 code가 붙은 오류를 던진다.
 * options: askClaude와 같고 schema·signal 추가 → { data, usage: { input, output } }
 */
async function askClaudeJson({ signal, ...options }) {
  const response = await startStream(options, { signal }).done;
  if (response.stop_reason !== 'end_turn' && response.stop_reason !== 'refusal') {
    throw Object.assign(new Error('AI 응답이 끝까지 만들어지지 않았습니다.'), { code: 'AI_TRUNCATED' });
  }
  return { data: JSON.parse(readText(response)), usage: { input: response.usage.input_tokens, output: response.usage.output_tokens } };
}

/** 답변을 조각마다 받아야 할 때 (SSE) */
function streamClaude(options) {
  const { stream, done } = startStream(options);
  done.catch(() => {}); // 오류는 stream을 읽는 쪽이 처리한다
  return stream;
}

module.exports = { askClaude, askClaudeJson, streamClaude };
