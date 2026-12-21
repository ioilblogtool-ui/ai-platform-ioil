import type { User } from '@supabase/supabase-js';
import { getLoginStep } from './api';
import { createClient } from './supabase';

/** 로그인을 모두 마친 사용자. 로그인하지 않았거나 메일 인증번호 확인이 남았으면 null.
 *  데이터는 백엔드가 막으므로, 백엔드에 연결하지 못한 경우에는 화면을 그대로 열어 각 화면의 오류를 보인다 */
export async function getSignedInUser(): Promise<User | null> {
  const { data: { user } } = await createClient().auth.getUser();
  if (!user) return null;
  const step = await getLoginStep().catch(() => 'done');
  return step === 'done' ? user : null;
}
