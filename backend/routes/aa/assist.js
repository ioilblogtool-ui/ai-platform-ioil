// AI 내부 구성 제안 (/api/aa/projects/:projectId/assist). AA_ASSIST_ENABLED=true일 때만 열린다.
// 저장된 Draft에서 고른 컴포넌트 주변만 골라 보낸다. 구성도는 바꾸지 않고 제안만 돌려준다 (적용은 화면이 Draft 저장으로 한다).
// 보낸 글과 AI 응답은 저장하지도 로그에 남기지도 않는다.
const express = require('express');
const db = require('../../lib/supabase');
const { readAll } = require('../../lib/readAll');
const { aiRateLimit } = require('../../middleware/aiRateLimit');
const { alertError, errorKind } = require('../../lib/errorAlert');
const { sendError, wrap } = require('../../lib/aa/errors');
const { scanForExport } = require('../../lib/aa/sensitive-scan');
const { createScanStore, contentHash } = require('../../lib/aa/scan-store');
const { LIMITS, buildContext, cleanSuggestion } = require('../../lib/aa/detail-assist');
const { suggestDetail } = require('../../lib/aa/detail-assist-ai');

const router = express.Router({ mergeParams: true });
const TIMEOUT_MS = 150_000;
const scans = createScanStore();
const AI_ERRORS = {
  AI_REFUSED: 'AI가 이 내용에는 답하지 않았습니다. 부탁한 내용을 바꿔 다시 시도해 주세요.',
  AI_TRUNCATED: 'AI 답이 끝까지 만들어지지 않았습니다. 다시 시도해 주세요.',
  AI_EMPTY: 'AI 답이 비어 있습니다. 다시 시도해 주세요.',
};

router.use((req, res, next) => (process.env.AA_ASSIST_ENABLED === 'true' ? next() : sendError(res, 404, 'NOT_FOUND', '이 기능은 꺼져 있습니다.')));

/** 보낼 내용을 만든다. 문제가 있으면 응답을 보내고 null */
async function prepare(req, res) {
  const { componentId, ask = '' } = req.body ?? {};
  if (typeof componentId !== 'string') return sendError(res, 400, 'VALIDATION_FAILED', '컴포넌트를 고르세요.'), null;
  if (typeof ask !== 'string' || ask.length > LIMITS.ask) return sendError(res, 400, 'VALIDATION_FAILED', `부탁할 내용은 ${LIMITS.ask}자 이하여야 합니다.`), null;
  const mine = (table, columns) => db.from(table).select(columns).eq('project_id', req.project.id).eq('user_id', req.user.id);
  const [{ data: draft, error }, requirements] = await Promise.all([
    mine('aa_architecture_drafts', 'model, revision').maybeSingle(),
    readAll(() => mine('aa_requirements', 'id, code, title, description, target, priority').eq('status', 'active')),
  ]);
  if (error) throw error;
  if (!draft) return sendError(res, 404, 'NOT_FOUND', 'Draft를 찾을 수 없습니다.'), null;
  const built = buildContext(draft.model, componentId, requirements, ask);
  if (!built) return sendError(res, 400, 'DETAIL_NOT_ALLOWED', '내부 구성을 만들 수 없는 컴포넌트입니다.'), null;
  return { ...built, revision: draft.revision };
}

// 보내기 전에 무엇이 나가는지 보여 준다. Claude를 부르지 않는다
router.post('/detail/preview', wrap(async (req, res) => {
  const built = await prepare(req, res);
  if (built) res.json({ data: { revision: built.revision, context: built.context, omitted: built.omitted } });
}));

// { componentId, ask, revision, acknowledgedScan? } — revision은 미리보기에서 받은 값
router.post('/detail', aiRateLimit, wrap(async (req, res) => {
  const built = await prepare(req, res);
  if (!built) return;
  if (req.body.revision !== built.revision) return sendError(res, 409, 'STALE_BASIS', '그사이 설계가 저장되어 보낼 내용이 바뀌었습니다. 내용을 다시 확인하세요.', { revision: built.revision });

  const { blocks, warnings } = scanForExport(built.context);
  if (blocks.length) return sendError(res, 422, 'SENSITIVE_DATA_DETECTED', '보낼 내용에 키·토큰으로 보이는 값이 있어 보내지 않았습니다.', { issues: blocks, confirmable: false, scanId: null });
  const binding = { userId: req.user.id, projectId: req.project.id, revision: `assist:${built.revision}`, contentHash: contentHash(JSON.stringify(built.context)) };
  if (warnings.length && !scans.verify(req.body.acknowledgedScan, binding)) {
    return sendError(res, 422, 'SENSITIVE_DATA_DETECTED', '보낼 내용에 IP·내부 도메인·이메일로 보이는 값이 있습니다. 확인한 뒤 보낼 수 있습니다.', { issues: warnings, confirmable: true, scanId: scans.issue(binding) });
  }

  // 창을 닫으면 답을 기다리지 않는다
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), TIMEOUT_MS);
  res.once('close', () => { if (!res.writableEnded) stop.abort(); });
  try {
    const { raw, usage } = await suggestDetail(built.context, { userId: req.user.id, signal: stop.signal });
    res.json({ data: { revision: built.revision, ...cleanSuggestion(raw, built), usage } });
  } catch (err) {
    if (res.destroyed) return;
    // 바깥 서비스의 문제라 500으로 답하지 않는다. 응답 원문이 섞일 수 있어 오류 종류만 남긴다
    console.error('[aa] assist', errorKind(err));
    if (!AI_ERRORS[err.code] && !stop.signal.aborted) void alertError({ where: 'AA AI 내부 구성 제안', kind: errorKind(err) });
    sendError(res, 424, 'AI_UNAVAILABLE', AI_ERRORS[err.code] ?? (stop.signal.aborted ? 'AI 답이 너무 오래 걸려 멈췄습니다. 다시 시도해 주세요.' : 'AI 답을 받지 못했습니다. 잠시 뒤 다시 시도해 주세요.'));
  } finally {
    clearTimeout(timer);
  }
}));

module.exports = router;
