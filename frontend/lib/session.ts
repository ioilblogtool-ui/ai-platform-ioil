import type { User } from '@supabase/supabase-js';
import { getLoginStep } from './api';
import { createClient } from './supabase';

/** 이 브라우저에 저장된 로그인 사용자. 서버에 묻지 않으므로 화면을 먼저 여는 데만 쓰고, checkLogin()으로 꼭 확인한다 */
export async function getStoredUser(): Promise<User | null> {
  const { data: { session } } = await createClient().auth.getSession();
  return session?.user ?? null;
}

/** 로그인을 모두 마쳤는지 백엔드에 확인한다. 토큰이 유효하지 않거나 메일 인증번호 확인이 남았으면 false.
 *  데이터는 백엔드가 막으므로, 백엔드에 연결하지 못한 경우에는 화면을 그대로 열어 각 화면의 오류를 보인다 */
export async function checkLogin(): Promise<boolean> {
  try {
    return await getLoginStep() === 'done';
  } catch (err) {
    return (err as { status?: number }).status !== 401;
  }
}

/** 로그인을 모두 마친 사용자. 아니면 null */
export async function getSignedInUser(): Promise<User | null> {
  const user = await getStoredUser();
  return user && await checkLogin() ? user : null;
}
