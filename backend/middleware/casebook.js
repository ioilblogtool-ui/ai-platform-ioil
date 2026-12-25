// Casebook 공통: 오류 응답, async 핸들러 감싸기, 케이스 소유권 확인, 설정 코드 읽기.
// 오류 응답 형태는 AA와 같다: { error, code, details? }
const supabase = require('../lib/supabase');
const { errorKind } = require('../lib/errorAlert');
const { RuleError, UUID_RE, codeSets } = require('../lib/casebook/rules');

function sendError(res, status, code, error, details) {
  const body = { error, code };
  if (details !== undefined) body.details = details;
  return res.status(status).json(body);
}

// Express 4는 async 핸들러의 예외를 넘기지 않으므로 직접 잡는다. 입력 규칙 위반은 400
function wrap(handler) {
  return async (req, res, next) => {
    try {
      await handler(req, res, next);
    } catch (err) {
      if (res.headersSent) return;
      if (err instanceof RuleError) return sendError(res, 400, 'VALIDATION_FAILED', err.message, { field: err.field });
      console.error('[casebook]', req.method, req.baseUrl, err.message);
      res.locals.errorKind = errorKind(err);
      sendError(res, 500, 'INTERNAL', '서버 오류가 발생했습니다.');
    }
  };
}

const notFound = (res, what = '케이스') => sendError(res, 404, 'NOT_FOUND', `${what}를 찾을 수 없습니다.`);

/** 사용자 소유 케이스 한 건. 없거나 남의 것이면 null */
async function findOwnCase(caseId, userId) {
  if (!UUID_RE.test(String(caseId))) return null;
  const { data, error } = await supabase
    .from('cb_cases').select('*').eq('id', caseId).eq('user_id', userId).maybeSingle();
  if (error) throw error;
  return data;
}

// router.param('caseId', loadCase): 남의 케이스는 404 (존재 여부를 드러내지 않도록 403이 아님)
async function loadCase(req, res, next, caseId) {
  try {
    const found = await findOwnCase(caseId, req.user.id);
    if (!found) return notFound(res);
    req.cbCase = found;
    next();
  } catch (err) {
    console.error('[casebook] loadCase', err.message);
    sendError(res, 500, 'INTERNAL', '서버 오류가 발생했습니다.');
  }
}

/** 사용자의 설정 codes (없으면 빈 객체) */
async function loadCodes(userId) {
  const { data, error } = await supabase
    .from('cb_settings').select('codes').eq('user_id', userId).maybeSingle();
  if (error) throw error;
  return (data && data.codes) || {};
}

async function loadCodeSets(userId) {
  return codeSets(await loadCodes(userId));
}

module.exports = { sendError, wrap, notFound, findOwnCase, loadCase, loadCodes, loadCodeSets };
