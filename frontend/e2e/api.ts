// 테스트가 만든 데이터를 앱 API로 지운다 (소유권 검사를 그대로 거친다).
import { createClient } from '@supabase/supabase-js';
import { API_URL, TEST_PREFIX, supabaseConfig, userA } from './env';

let token: string | null = null;

async function getToken() {
  if (token) return token;
  const client = createClient(supabaseConfig.url, supabaseConfig.anonKey, { auth: { persistSession: false } });
  const { data, error } = await client.auth.signInWithPassword(userA);
  if (error || !data.session) throw new Error(`테스트 사용자 A 로그인 실패: ${error?.message}`);
  token = data.session.access_token;
  return token;
}

/** AA 프로젝트 삭제. 이름이 TEST_PREFIX로 시작하지 않으면 지우지 않는다 */
export async function deleteAaProject(id: string, name: string) {
  if (!name.startsWith(TEST_PREFIX)) throw new Error(`테스트 데이터가 아닙니다: ${name}`);
  const res = await fetch(`${API_URL}/api/aa/projects/${encodeURIComponent(id)}?confirm=${encodeURIComponent(name)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${await getToken()}` },
  });
  if (res.status !== 204 && res.status !== 404) throw new Error(`프로젝트 삭제 실패 ${res.status}: ${await res.text()}`);
}
