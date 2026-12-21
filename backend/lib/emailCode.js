// 메일 인증번호 보내기·확인 (Supabase Auth).
// verifyOtp는 클라이언트에 사용자 세션을 남긴다. 공용 클라이언트(lib/supabase.js)로 부르면
// 그 뒤의 DB 요청이 service role이 아니라 그 사용자 권한으로 나가므로, 부를 때마다 따로 만든다.
const { createClient } = require('@supabase/supabase-js');

const authClient = () => createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
}).auth;

async function sendCode(email) {
  const { error } = await authClient().signInWithOtp({ email, options: { shouldCreateUser: false } });
  return { error };
}

/** @returns {{ userId: string|null, error: object|null }} */
async function checkCode(email, code) {
  const auth = authClient();
  const { data, error } = await auth.verifyOtp({ email, token: code, type: 'email' });
  if (error) return { userId: null, error };
  // 확인용으로 생긴 세션만 지운다. 범위를 local로 두지 않으면 사용자의 다른 로그인까지 모두 끊긴다
  const { error: signOutError } = await auth.signOut({ scope: 'local' });
  if (signOutError) console.error('인증번호 확인용 세션 정리 실패:', signOutError.message);
  return { userId: data.user?.id ?? null, error: null };
}

module.exports = { sendCode, checkCode };
