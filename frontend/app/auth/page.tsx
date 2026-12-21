'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Eye, EyeOff, LoaderCircle } from 'lucide-react';
import Brand from '@/components/Brand';
import { getLoginStep, sendEmailCode, verifyEmailCode } from '@/lib/api';
import { cleanLoginCode, CODE_RESEND_SECONDS, codeErrorMessage, loginErrorMessage } from '@/lib/portal';
import { createClient } from '@/lib/supabase';

// 공개 회원가입은 Supabase 설정(Allow new users to sign up = OFF)으로 막혀 있다.
// 계정은 관리자가 Supabase 대시보드 Authentication → Users → Add user 로 만든다.
export default function AuthPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  // 2단계 로그인: 비밀번호가 맞으면 메일 인증번호 입력 단계로 바뀐다. 두 단계의 확인은 백엔드가 한다
  const [codeStep, setCodeStep] = useState(false);
  const [code, setCode] = useState('');
  const [resendIn, setResendIn] = useState(0);
  const router = useRouter();
  const supabase = createClient();

  useEffect(() => {
    if (resendIn <= 0) return;
    const timer = setTimeout(() => setResendIn(n => n - 1), 1000);
    return () => clearTimeout(timer);
  }, [resendIn]);

  // 비밀번호까지만 확인하고 떠났다가 돌아오면 인증번호 단계부터 잇는다 (메일은 다시 보내지 않는다)
  useEffect(() => {
    let alive = true;
    (async () => {
      const { data: { session } } = await createClient().auth.getSession();
      if (!session || await getLoginStep() !== 'email-code' || !alive) return;
      setEmail(session.user.email ?? '');
      setCodeStep(true);
    })().catch((err) => console.error('로그인 단계 확인 실패', err));
    return () => { alive = false; };
  }, []);

  async function sendCode() {
    try {
      await sendEmailCode();
      setCode('');
      setResendIn(CODE_RESEND_SECONDS);
    } catch (err) {
      setError(codeErrorMessage(err instanceof Error ? err.message : String(err)));
    }
  }

  async function handleResend() {
    setLoading(true);
    setError('');
    await sendCode();
    setLoading(false);
  }

  async function handleCodeSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      await verifyEmailCode(code);
      router.push('/portal');
    } catch (err) {
      setError(codeErrorMessage(err instanceof Error ? err.message : String(err)));
    } finally {
      setLoading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
      if (await getLoginStep() === 'done') { router.push('/portal'); return; }
      setPassword('');
      setCodeStep(true);
      await sendCode();
    } catch (err) {
      setError(loginErrorMessage(err instanceof Error ? err.message : String(err)));
    } finally {
      setLoading(false);
    }
  }

  async function backToPassword() {
    await supabase.auth.signOut({ scope: 'local' });
    setCodeStep(false);
    setCode('');
    setError('');
    setResendIn(0);
  }

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <header style={{ padding: '27px 32px' }}><Brand /></header>

      <main style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '32px 24px 96px' }}>
        <div style={{ width: 360, maxWidth: '100%' }}>
          <h1 style={{ margin: 0, fontSize: 24, lineHeight: '32px', fontWeight: 600 }}>{codeStep ? '메일 인증' : '로그인'}</h1>
          <p style={{ margin: '8px 0 24px', color: 'var(--text-secondary)', overflowWrap: 'anywhere' }}>
            {codeStep ? `${email}로 받은 인증번호를 입력하세요. 메일이 없으면 스팸함도 확인하세요.` : '초대받은 계정으로 로그인하세요.'}
          </p>

          {codeStep ? (
          <form key="code" onSubmit={handleCodeSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div>
              <label htmlFor="code" style={labelStyle}>인증번호</label>
              <input
                id="code" className="ui-input" style={{ height: 44 }} autoFocus
                inputMode="numeric" autoComplete="one-time-code" placeholder="메일로 받은 숫자"
                value={code} onChange={e => setCode(cleanLoginCode(e.target.value))}
                required aria-describedby={error ? 'login-error' : undefined}
              />
            </div>

            {error && <LoginError message={error} />}

            <button type="submit" className="ui-btn ui-btn-primary" disabled={loading || code.length < 6} aria-busy={loading} style={{ height: 44, marginTop: 8, fontSize: 14 }}>
              {loading && <LoaderCircle size={16} className="ui-spin" aria-hidden />}
              {loading ? '처리 중' : '로그인'}
            </button>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16 }}>
              <button type="button" className="ui-link" onClick={backToPassword} disabled={loading}>처음부터 다시</button>
              <button type="button" className="ui-link" onClick={handleResend} disabled={loading || resendIn > 0}>
                {resendIn > 0 ? `${resendIn}초 후 다시 받기` : '인증번호 다시 받기'}
              </button>
            </div>
          </form>
          ) : (
          <form key="password" onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div>
              <label htmlFor="email" style={labelStyle}>이메일</label>
              <input
                id="email" type="email" className="ui-input" style={{ height: 44 }}
                placeholder="name@example.com" autoComplete="username"
                value={email} onChange={e => setEmail(e.target.value)}
                required aria-describedby={error ? 'login-error' : undefined}
              />
            </div>
            <div>
              <label htmlFor="password" style={labelStyle}>비밀번호</label>
              <div style={{ position: 'relative' }}>
                <input
                  id="password" type={showPassword ? 'text' : 'password'} className="ui-input" style={{ height: 44, paddingRight: 48 }}
                  placeholder="비밀번호 입력" autoComplete="current-password"
                  value={password} onChange={e => setPassword(e.target.value)}
                  required aria-describedby={error ? 'login-error' : undefined}
                />
                <button
                  type="button" className="ui-btn ui-btn-ghost" aria-label="비밀번호 표시" aria-pressed={showPassword}
                  onClick={() => setShowPassword(v => !v)}
                  style={{ position: 'absolute', top: 4, right: 4, width: 36, padding: 0 }}
                >
                  {showPassword ? <EyeOff size={16} aria-hidden /> : <Eye size={16} aria-hidden />}
                </button>
              </div>
            </div>

            {error && <LoginError message={error} />}

            <button type="submit" className="ui-btn ui-btn-primary" disabled={loading} aria-busy={loading} style={{ height: 44, marginTop: 8, fontSize: 14 }}>
              {loading && <LoaderCircle size={16} className="ui-spin" aria-hidden />}
              {loading ? '처리 중' : '로그인'}
            </button>
          </form>
          )}

          <p style={{ margin: '24px 0 0', paddingTop: 24, borderTop: '1px solid var(--border)', fontSize: 13, lineHeight: '20px', color: 'var(--text-muted)' }}>
            계정이 필요하면 관리자에게 문의하세요.
          </p>
        </div>
      </main>
    </div>
  );
}

function LoginError({ message }: { message: string }) {
  return <p id="login-error" role="alert" style={{ margin: 0, fontSize: 13, lineHeight: '20px', color: 'var(--danger)' }}>{message}</p>;
}

const labelStyle: React.CSSProperties = { display: 'block', marginBottom: 8, fontSize: 13, lineHeight: '20px', fontWeight: 500 };
