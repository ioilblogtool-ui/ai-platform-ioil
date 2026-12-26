// 테스트가 만든 데이터를 앱 API로 지운다 (소유권 검사를 그대로 거친다).
import { createClient } from '@supabase/supabase-js';
import { API_URL, TEST_PREFIX, isLocal, supabaseConfig, userA } from './env';
import { mailsBeforeSend, waitForCode } from './mail';

let token: string | null = null;

/** 2단계 로그인의 메일 인증번호 단계를 API로 마친다 */
async function passEmailCode(accessToken: string) {
  const post = (path: string, body: object) => fetch(`${API_URL}${path}`, {
    method: 'POST', body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
  });
  const before = await mailsBeforeSend(userA.email);
  const sent = await post('/api/auth/email-code', {});
  if (!sent.ok) throw new Error(`인증번호 요청 실패 ${sent.status}`);
  const verified = await post('/api/auth/email-code/verify', { code: await waitForCode(userA.email, before) });
  if (!verified.ok) throw new Error(`인증번호 확인 실패 ${verified.status}`);
}

async function getToken() {
  if (token) return token;
  const client = createClient(supabaseConfig.url, supabaseConfig.anonKey, { auth: { persistSession: false } });
  const { data, error } = await client.auth.signInWithPassword(userA);
  if (error || !data.session) throw new Error(`테스트 사용자 A 로그인 실패: ${error?.message}`);
  const accessToken = data.session.access_token;
  if (isLocal) await passEmailCode(accessToken);
  token = accessToken;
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

/** 등록하지 않은 요구사항 자료 버리기. 이미 등록했거나(409) 버렸으면(404) 그대로 둔다 */
export async function discardIntake(id: string) {
  const res = await fetch(`${API_URL}/api/aa/intakes/${encodeURIComponent(id)}`, { method: 'DELETE', headers: { Authorization: `Bearer ${await getToken()}` } });
  if (![204, 404, 409].includes(res.status)) throw new Error(`자료 삭제 실패 ${res.status}: ${await res.text()}`);
}

/** 기술 현황의 확인 기록 삭제. 테스트가 만든 버전만 지운다 */
export async function deleteTechRecords(version: string) {
  const headers = { Authorization: `Bearer ${await getToken()}` };
  const { data } = await (await fetch(`${API_URL}/api/aa/tech`, { headers })).json();
  for (const r of data.rows) if (r.version === version && r.lifecycle) await fetch(`${API_URL}/api/aa/tech/lifecycles/${r.lifecycle.id}`, { method: 'DELETE', headers });
}
