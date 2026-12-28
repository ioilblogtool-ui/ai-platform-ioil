// 화면이 기다리는 짧은 AI 호출: 정해진 모양의 답을 받아 돌려주고, 실패하면 이유를 알린다. 보낸 글과 답은 로그에 남기지 않는다
const claude = require('./claude');
const { alertError, errorKind } = require('./errorAlert');

const TIMEOUT_MS = 60_000;
const AI_ERRORS = {
  AI_REFUSED: 'AI가 이 글에는 답하지 않았습니다. 내용을 바꿔 다시 시도해 주세요.',
  AI_TRUNCATED: 'AI 답이 끝까지 만들어지지 않았습니다. 글을 나눠서 다시 시도해 주세요.',
  AI_EMPTY: 'AI 답이 비어 있습니다. 다시 시도해 주세요.',
};

/** where: 알림에 쓸 고정 문구, ask: askClaudeJson의 옵션, toData: 받은 JSON → 화면에 줄 값 */
async function answerForm(res, { where, ask, toData }) {
  // 화면을 떠나면 답을 기다리지 않는다
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), TIMEOUT_MS);
  res.once('close', () => { if (!res.writableEnded) stop.abort(); });
  try {
    const { data } = await claude.askClaudeJson({ ...ask, signal: stop.signal });
    res.json({ data: toData(data) });
  } catch (err) {
    if (res.destroyed) return;
    // 바깥 서비스의 문제라 500으로 답하지 않는다. 적은 글이 섞일 수 있어 오류 종류만 남긴다
    console.error('[my-ai]', where, errorKind(err));
    if (!AI_ERRORS[err.code] && !stop.signal.aborted) void alertError({ where, kind: errorKind(err) });
    res.status(424).json({ error: AI_ERRORS[err.code] ?? (stop.signal.aborted ? 'AI 답이 너무 오래 걸려 멈췄습니다. 다시 시도해 주세요.' : 'AI 답을 받지 못했습니다. 잠시 뒤 다시 시도해 주세요.') });
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { answerForm };
