// 로컬 Supabase의 메일함(Mailpit)에서 로그인 인증번호를 읽는다.
const MAIL_URL = process.env.E2E_MAIL_URL || 'http://127.0.0.1:54324';

/** 받는 사람에게 온 메일 ID (최신순) */
export async function mailIds(to: string): Promise<string[]> {
  const res = await fetch(`${MAIL_URL}/api/v1/search?query=${encodeURIComponent(`to:${to}`)}`);
  if (!res.ok) throw new Error(`메일함 조회 실패 ${res.status}`);
  return (await res.json()).messages.map((m: { ID: string }) => m.ID);
}

/** 인증번호를 요청하기 직전에 부른다. 지금까지 온 메일 ID를 돌려준다.
 *  로컬 Supabase는 같은 계정에 1초 안에 다시 보내지 않으므로(max_frequency) 앞 테스트의 메일과 간격을 둔다 */
export async function mailsBeforeSend(to: string): Promise<string[]> {
  await new Promise((r) => setTimeout(r, 1500));
  return mailIds(to);
}

/** before에 없던 새 메일이 올 때까지 기다려 인증번호를 돌려준다 */
export async function waitForCode(to: string, before: string[]): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const id = (await mailIds(to)).find((m) => !before.includes(m));
    if (id) {
      const mail = await (await fetch(`${MAIL_URL}/api/v1/message/${id}`)).json();
      const code = String(mail.HTML).match(/>(\d{6,10})</)?.[1];
      if (!code) throw new Error('메일 양식에 인증번호가 없습니다');
      return code;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('인증번호 메일이 오지 않았습니다');
}
