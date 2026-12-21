const express = require('express');
const supabase = require('../lib/supabase');
const { sendCode, checkCode } = require('../lib/emailCode');
const { withVerifiedSession } = require('../lib/twoStep');
const { requireAuth, requirePasswordSession } = require('../middleware/auth');

const router = express.Router();

// 비밀번호 로그인은 프론트엔드가 Supabase Auth로 직접 한다. 여기서는 두 번째 단계(메일 인증번호)를 맡는다.

// 인증번호 대입 방지: 사용자별 10분에 10번 (프로세스 메모리, 단일 인스턴스 기준)
const ATTEMPT_WINDOW_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 10;
const attempts = new Map();   // userId → { count, resetAt }

function countAttempt(userId) {
  const now = Date.now();
  for (const [id, entry] of attempts) if (entry.resetAt <= now) attempts.delete(id);
  const entry = attempts.get(userId) || { count: 0, resetAt: now + ATTEMPT_WINDOW_MS };
  entry.count += 1;
  attempts.set(userId, entry);
  return entry.count <= MAX_ATTEMPTS;
}

// GET /api/auth/me — 로그인을 모두 마친 현재 유저 정보 반환
router.get('/me', requireAuth, (req, res) => {
  const { id, email } = req.user;
  res.json({ id, email });
});

// POST /api/auth/email-code — 로그인한 계정의 메일로 인증번호 보내기 (받는 주소는 요청에서 받지 않는다)
router.post('/email-code', requirePasswordSession, async (req, res) => {
  try {
    const { error } = await sendCode(req.user.email);
    if (!error) return res.json({ sent: true });
    if (error.status === 429) {
      return res.status(429).json({ error: '메일을 너무 자주 요청했습니다. 잠시 후 다시 시도하세요. 이미 받은 번호가 있으면 그 번호를 입력하세요.', code: 'EMAIL_RATE_LIMITED' });
    }
    console.error('인증번호 메일 보내기 실패:', error.code, error.message);
  } catch (err) {
    console.error('인증번호 메일 보내기 실패:', err.message);
  }
  res.status(502).json({ error: '인증번호 메일 보내기 실패', code: 'EMAIL_SEND_FAILED' });
});

// POST /api/auth/email-code/verify { code } — 번호가 맞으면 지금 세션을 확인 완료로 표시
router.post('/email-code/verify', requirePasswordSession, async (req, res) => {
  const code = req.body?.code;
  if (typeof code !== 'string' || !/^\d{6,10}$/.test(code)) {
    return res.status(400).json({ error: '메일로 받은 숫자를 입력하세요.', code: 'VALIDATION_FAILED' });
  }
  if (!countAttempt(req.user.id)) {
    return res.status(429).json({ error: '인증번호를 너무 많이 틀렸습니다. 10분 뒤에 다시 시도하세요.', code: 'TOO_MANY_ATTEMPTS' });
  }
  try {
    const { userId, error } = await checkCode(req.user.email, code);
    if (error?.status === 429) {
      return res.status(429).json({ error: '시도가 너무 많습니다. 잠시 후 다시 시도하세요.', code: 'TOO_MANY_ATTEMPTS' });
    }
    if (error && !(error.status >= 400 && error.status < 500)) throw error;
    if (error || userId !== req.user.id) {
      return res.status(400).json({ error: '인증번호가 맞지 않거나 만료됐습니다. 가장 최근에 받은 번호인지 확인하세요.', code: 'CODE_INVALID' });
    }
    const { error: saveError } = await supabase.auth.admin.updateUserById(req.user.id, {
      app_metadata: withVerifiedSession(req.user, req.authSession.sessionId),
    });
    if (saveError) throw saveError;
    attempts.delete(req.user.id);
    res.json({ verified: true });
  } catch (err) {
    console.error('인증번호 확인 실패:', err.message);
    res.status(500).json({ error: '인증번호 확인 실패' });
  }
});

module.exports = router;
