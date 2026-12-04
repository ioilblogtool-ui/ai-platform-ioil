'use client';

import { useState } from 'react';
import { createClient } from '@/lib/supabase';
import { useRouter } from 'next/navigation';

// 공개 회원가입은 Supabase 설정(Allow new users to sign up = OFF)으로 막혀 있다.
// 계정은 관리자가 Supabase 대시보드 Authentication → Users → Add user 로 만든다.
export default function AuthPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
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
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div style={{
      minHeight: '100vh', display: 'flex', alignItems: 'center',
      justifyContent: 'center', background: '#0e0e0f', fontFamily: 'system-ui, sans-serif',
      boxSizing: 'border-box', padding: 16
    }}>
      <div style={{
        width: 418, maxWidth: '100%', boxSizing: 'border-box',
        background: '#161618', border: '1px solid rgba(255,255,255,0.08)',
        borderRadius: 16, padding: '32px 28px'
      }}>
        <h1 style={{ fontSize: 22, fontWeight: 500, color: '#c8a96e', marginBottom: 4 }}>
          AI Platform
        </h1>
        <p style={{ fontSize: 13, color: '#555350', marginBottom: 28 }}>
          로그인하여 시작하기
        </p>

        {error && (
          <div style={{ padding: '10px 14px', background: 'rgba(248,113,113,0.1)', border: '1px solid rgba(248,113,113,0.2)', borderRadius: 8, color: '#f87171', fontSize: 13, marginBottom: 16 }}>
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <input
            type="email"
            placeholder="이메일"
            value={email}
            onChange={e => setEmail(e.target.value)}
            required
            style={inputStyle}
          />
          <input
            type="password"
            placeholder="비밀번호"
            value={password}
            onChange={e => setPassword(e.target.value)}
            required
            style={inputStyle}
          />
          <button type="submit" disabled={loading} style={btnStyle}>
            {loading ? '처리 중...' : '로그인'}
          </button>
        </form>

        <p style={{ textAlign: 'center', fontSize: 13, color: '#555350', marginTop: 20 }}>
          초대된 사용자만 이용할 수 있습니다. 계정이 필요하면 관리자에게 문의하세요.
        </p>
      </div>
    </div>
  );
}

const inputStyle: React.CSSProperties = {
  background: '#1e1e21',
  border: '1px solid rgba(255,255,255,0.07)',
  borderRadius: 8,
  color: '#e8e6e1',
  fontSize: 14,
  padding: '10px 14px',
  outline: 'none',
  width: '100%',
  boxSizing: 'border-box',
};

const btnStyle: React.CSSProperties = {
  background: '#c8a96e',
  border: 'none',
  borderRadius: 8,
  color: '#1a1208',
  fontSize: 14,
  fontWeight: 500,
  padding: '11px',
  cursor: 'pointer',
  marginTop: 4,
};
