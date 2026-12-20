'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Eye, EyeOff, LoaderCircle } from 'lucide-react';
import Brand from '@/components/Brand';
import { loginErrorMessage } from '@/lib/portal';
import { createClient } from '@/lib/supabase';

// 공개 회원가입은 Supabase 설정(Allow new users to sign up = OFF)으로 막혀 있다.
// 계정은 관리자가 Supabase 대시보드 Authentication → Users → Add user 로 만든다.
export default function AuthPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const router = useRouter();
  const supabase = createClient();

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
      router.push('/portal');
    } catch (err) {
      setError(loginErrorMessage(err instanceof Error ? err.message : String(err)));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <header style={{ padding: '27px 32px' }}><Brand /></header>

      <main style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '32px 24px 96px' }}>
        <div style={{ width: 360, maxWidth: '100%' }}>
          <h1 style={{ margin: 0, fontSize: 24, lineHeight: '32px', fontWeight: 600 }}>로그인</h1>
          <p style={{ margin: '8px 0 24px', color: 'var(--text-secondary)' }}>초대받은 계정으로 로그인하세요.</p>

          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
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

            {error && (
              <p id="login-error" role="alert" style={{ margin: 0, fontSize: 13, lineHeight: '20px', color: 'var(--danger)' }}>{error}</p>
            )}

            <button type="submit" className="ui-btn ui-btn-primary" disabled={loading} aria-busy={loading} style={{ height: 44, marginTop: 8, fontSize: 14 }}>
              {loading && <LoaderCircle size={16} className="ui-spin" aria-hidden />}
              {loading ? '처리 중' : '로그인'}
            </button>
          </form>

          <p style={{ margin: '24px 0 0', paddingTop: 24, borderTop: '1px solid var(--border)', fontSize: 13, lineHeight: '20px', color: 'var(--text-muted)' }}>
            계정이 필요하면 관리자에게 문의하세요.
          </p>
        </div>
      </main>
    </div>
  );
}

const labelStyle: React.CSSProperties = { display: 'block', marginBottom: 8, fontSize: 13, lineHeight: '20px', fontWeight: 500 };
