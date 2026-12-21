const supabase = require('../lib/supabase');
const { isTwoStepEnabled, missingStep, sessionInfo } = require('../lib/twoStep');

const STEP_MESSAGES = {
  PASSWORD_LOGIN_REQUIRED: '비밀번호로 다시 로그인해 주세요.',
  EMAIL_CODE_REQUIRED: '메일 인증번호 확인이 필요합니다. 다시 로그인해 주세요.',
};

// 토큰을 검증해 req.user·req.authSession을 채운다. 실패하면 401을 보내고 false
async function authenticate(req, res) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: '인증 토큰이 필요합니다.' });
    return false;
  }
  const token = authHeader.split(' ')[1];
  try {
    // Supabase로 토큰 검증 (user는 토큰 내용이 아니라 지금 저장된 값이다)
    const { data: { user }, error } = await supabase.auth.getUser(token);
    if (error || !user) {
      res.status(401).json({ error: '유효하지 않은 토큰입니다.' });
      return false;
    }
    req.user = user;
    req.authSession = sessionInfo(token);
    return true;
  } catch {
    res.status(401).json({ error: '토큰 검증 실패' });
    return false;
  }
}

const rejectStep = (res, code) => res.status(403).json({ error: STEP_MESSAGES[code], code });

// 모든 API: 비밀번호와 메일 인증번호를 모두 확인한 세션만 통과
async function requireAuth(req, res, next) {
  if (!(await authenticate(req, res))) return;
  const missing = isTwoStepEnabled() ? missingStep(req.user, req.authSession) : null;
  if (missing) return rejectStep(res, missing);
  next();
}

// 인증번호를 보내고 확인하는 API 전용: 비밀번호까지만 확인한 세션도 통과
async function requirePasswordSession(req, res, next) {
  if (!(await authenticate(req, res))) return;
  if (missingStep(req.user, req.authSession) === 'PASSWORD_LOGIN_REQUIRED') return rejectStep(res, 'PASSWORD_LOGIN_REQUIRED');
  next();
}

module.exports = { requireAuth, requirePasswordSession };
