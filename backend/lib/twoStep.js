// 2단계 로그인 판정: 비밀번호로 만든 세션 + 그 세션에서 메일 인증번호 확인.
// 확인한 세션 ID는 auth.users의 app_metadata에 적는다. 사용자는 app_metadata를 고칠 수 없다.
// 토큰은 supabase.auth.getUser()로 검증한 뒤에만 이 파일의 함수에 넘긴다 (여기서는 서명을 보지 않는다).

const VERIFIED_KEY = 'email_verified_sessions';
const MAX_SESSIONS = 20;   // 오래된 세션부터 밀려나고, 밀려난 기기는 다시 확인한다

/** 메일 장애로 아무도 로그인하지 못할 때만 TWO_STEP_LOGIN=off로 끈다 */
const isTwoStepEnabled = () => process.env.TWO_STEP_LOGIN !== 'off';

/** 검증된 토큰 → { sessionId, byPassword } */
function sessionInfo(token) {
  try {
    const claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
    return {
      sessionId: typeof claims.session_id === 'string' && claims.session_id ? claims.session_id : null,
      byPassword: Array.isArray(claims.amr) && claims.amr.some((m) => m?.method === 'password'),
    };
  } catch {
    return { sessionId: null, byPassword: false };
  }
}

function verifiedSessions(user) {
  const list = user?.app_metadata?.[VERIFIED_KEY];
  return Array.isArray(list) ? list : [];
}

/** 이 세션에 남은 단계의 오류 코드. 두 단계를 모두 마쳤으면 null */
function missingStep(user, session) {
  if (!session.sessionId || !session.byPassword) return 'PASSWORD_LOGIN_REQUIRED';
  return verifiedSessions(user).includes(session.sessionId) ? null : 'EMAIL_CODE_REQUIRED';
}

/** 세션을 확인 완료로 표시할 app_metadata 조각 */
function withVerifiedSession(user, sessionId) {
  const others = verifiedSessions(user).filter((id) => id !== sessionId);
  return { [VERIFIED_KEY]: [...others, sessionId].slice(-MAX_SESSIONS) };
}

module.exports = { MAX_SESSIONS, isTwoStepEnabled, missingStep, sessionInfo, verifiedSessions, withVerifiedSession };
