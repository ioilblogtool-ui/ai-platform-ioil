'use client';

import { useState, useEffect } from 'react';
import { createClient } from '@/lib/supabase';
import Card, { CardHeader, CardTitle } from '@/components/Card';
import Button from '@/components/Button';
import PageHeader from '@/components/PageHeader';
import Icon from '@/components/Icon';

type Section = 'profile' | 'project';

const SECTIONS: { key: Section; label: string; icon: string }[] = [
  { key: 'profile', label: '프로필',         icon: 'chat' },
  { key: 'project', label: '프로젝트',       icon: 'panel-right' },
];

export default function SettingsPage() {
  const [section, setSection] = useState<Section>('profile');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  // Profile
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');

  useEffect(() => { loadUser(); }, []);

  async function loadUser() {
    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (user) {
      setEmail(user.email || '');
      setName(user.user_metadata?.name || '');
    }
  }

  async function handleSave() {
    setSaving(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.updateUser({ data: { name: name.trim() } });
      if (error) throw error;
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch (e: any) { alert(e.message); }
    setSaving(false);
  }

  async function handleSignOut() {
    if (!confirm('로그아웃 하시겠습니까?')) return;
    const supabase = createClient();
    await supabase.auth.signOut();
    window.location.href = '/auth';
  }

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      <PageHeader title="설정" />

      <div style={{ flex: 1, overflow: 'hidden', display: 'flex' }}>
        {/* Sidebar nav */}
        <div style={{ width: 200, flexShrink: 0, borderRight: '1px solid var(--border)', padding: '20px 12px', display: 'flex', flexDirection: 'column', gap: 2 }}>
          {SECTIONS.map(s => (
            <button key={s.key} onClick={() => setSection(s.key)} style={{
              display: 'flex', alignItems: 'center', gap: 10, padding: '8px 10px', borderRadius: 8,
              border: 'none', cursor: 'pointer', fontSize: 13, textAlign: 'left', width: '100%',
              background: section === s.key ? 'var(--surface-raised)' : 'transparent',
              color: section === s.key ? 'var(--text)' : 'var(--text-muted)',
              borderLeft: section === s.key ? '2px solid var(--text)' : '2px solid transparent',
            }}>
              <span style={{ fontSize: 14 }}><Icon name={s.icon} /></span>
              {s.label}
            </button>
          ))}
        </div>

        {/* Content */}
        <div style={{ flex: 1, overflow: 'auto', padding: '28px 32px 40px', maxWidth: 640 }}>

          {section === 'profile' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
              <div>
                <h2 style={{ fontSize: 16, fontWeight: 600, color: 'var(--text)', marginBottom: 4 }}>프로필</h2>
                <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>계정 정보를 관리합니다.</p>
              </div>

              <Card>
                <CardHeader><CardTitle>기본 정보</CardTitle></CardHeader>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                  <div>
                    <div style={labelStyle}>이름</div>
                    <input value={name} onChange={e => setName(e.target.value)} placeholder="이름을 입력하세요" style={inputStyle} />
                  </div>
                  <div>
                    <div style={labelStyle}>이메일</div>
                    <input value={email} disabled style={{ ...inputStyle, color: 'var(--text-muted)', cursor: 'not-allowed' }} />
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>이메일은 변경할 수 없습니다.</div>
                  </div>
                </div>
              </Card>

              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <Button variant="primary" size="md" onClick={handleSave} disabled={saving || !name.trim()}>
                  {saved ? <><Icon name="check" /> 저장됨</> : saving ? '저장 중...' : '저장'}
                </Button>
              </div>

              <Card>
                <CardHeader><CardTitle>계정</CardTitle></CardHeader>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16 }}>
                  <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>계정을 삭제하려면 관리자에게 문의하세요.</span>
                  <Button variant="secondary" size="md" onClick={handleSignOut}>로그아웃</Button>
                </div>
              </Card>
            </div>
          )}

          {section === 'project' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
              <div>
                <h2 style={{ fontSize: 16, fontWeight: 600, color: 'var(--text)', marginBottom: 4 }}>프로젝트 설정</h2>
                <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>AI 생성 프롬프트에 자동으로 주입되는 프로젝트 컨텍스트입니다.</p>
              </div>

              <Card>
                <CardHeader><CardTitle>스택 정보</CardTitle></CardHeader>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {[
                    { label: '사이트',      value: 'https://bigyocalc.com' },
                    { label: '레포',        value: 'https://github.com/ioilblogtool-ui/blog-tool' },
                    { label: '프레임워크',  value: 'Astro SSG' },
                    { label: '배포 플랫폼', value: 'Cloudflare Pages' },
                    { label: '배포 방식',   value: 'main 브랜치 푸시 → 즉시 라이브' },
                  ].map(({ label, value }) => (
                    <div key={label} style={{ display: 'flex', alignItems: 'flex-start', gap: 12, padding: '10px 0', borderBottom: '1px solid var(--border)' }}>
                      <span style={{ fontSize: 12, color: 'var(--text-muted)', width: 80, flexShrink: 0, paddingTop: 1 }}>{label}</span>
                      <span style={{ fontSize: 12, color: 'var(--text)', wordBreak: 'break-all' }}>{value}</span>
                    </div>
                  ))}
                </div>
              </Card>

              <Card>
                <CardHeader><CardTitle>계산기 파일 구조</CardTitle></CardHeader>
                <p style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 12 }}>신규 계산기 추가 시 4개 파일이 필요합니다.</p>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {[
                    { path: 'src/pages/tools/{slug}/index.astro', desc: '페이지 템플릿' },
                    { path: 'src/data/tools.ts',                  desc: '메타데이터 레지스트리 (항목 추가)' },
                    { path: 'src/scripts/{slug}.js',              desc: '클라이언트 계산 로직' },
                    { path: 'src/styles/{slug}.scss',             desc: '페이지 전용 스타일' },
                  ].map(({ path, desc }) => (
                    <div key={path} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', borderRadius: 8, background: 'var(--surface)', border: '1px solid var(--border)' }}>
                      <code style={{ fontSize: 12, color: 'var(--text)', fontFamily: 'var(--font-mono)', flex: 1 }}>{path}</code>
                      <span style={{ fontSize: 12, color: 'var(--text-muted)', flexShrink: 0 }}>{desc}</span>
                    </div>
                  ))}
                </div>
                <div style={{ marginTop: 12 }}>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 8 }}>레이아웃 쉘 3종</div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    {['SimpleToolShell', 'CompareToolShell', 'TimelineToolShell'].map(s => (
                      <span key={s} style={{ fontSize: 12, color: 'var(--text-secondary)', background: 'var(--surface-raised)', border: '1px solid var(--border)', borderRadius: 8, padding: '4px 10px' }}>{s}</span>
                    ))}
                  </div>
                </div>
              </Card>

              <Card>
                <CardHeader><CardTitle>리포트 파일 구조</CardTitle></CardHeader>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {[
                    { path: 'src/pages/reports/{slug}/index.astro', desc: '리포트 페이지' },
                    { path: 'src/data/reports.ts',                  desc: '메타데이터 레지스트리 (항목 추가)' },
                  ].map(({ path, desc }) => (
                    <div key={path} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', borderRadius: 8, background: 'var(--surface)', border: '1px solid var(--border)' }}>
                      <code style={{ fontSize: 12, color: 'var(--text)', fontFamily: 'var(--font-mono)', flex: 1 }}>{path}</code>
                      <span style={{ fontSize: 12, color: 'var(--text-muted)', flexShrink: 0 }}>{desc}</span>
                    </div>
                  ))}
                </div>
              </Card>

              <div style={{ padding: '14px 16px', borderRadius: 8, background: 'var(--surface-raised)', border: '1px solid var(--border)', fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
                위 정보는 Plan / Design / Dev Request 문서를 AI로 생성할 때 자동으로 프롬프트에 포함됩니다.
                프로젝트 구조가 변경되면 백엔드 <code style={{ color: 'var(--text)', fontSize: 12 }}>routes/generate.js</code>의 <code style={{ color: 'var(--text)', fontSize: 12 }}>PROJECT_CONTEXT</code>를 수정하세요.
              </div>
            </div>
          )}

        </div>
      </div>
    </div>
  );
}

const labelStyle: React.CSSProperties = {
  fontSize: 12, color: 'var(--text-muted)', marginBottom: 6, fontWeight: 500,
};

const inputStyle: React.CSSProperties = {
  width: '100%', background: 'var(--surface-raised)', border: '1px solid var(--border-strong)',
  borderRadius: 8, color: 'var(--text)', fontSize: 13, padding: '9px 12px', fontFamily: 'inherit',
};
