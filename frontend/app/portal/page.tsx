'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ChevronRight, MessageSquare } from 'lucide-react';
import Brand from '@/components/Brand';
import { listAaProjects } from '@/lib/aa/architecture-api';
import { getCbImprovements, getContentStats, getMyAiReports, type AiReport } from '@/lib/api';
import { contentRows, improvementRows, relativeTime, type PortalRow } from '@/lib/portal';
import { getSignedInUser } from '@/lib/session';
import { createClient } from '@/lib/supabase';

type Summary = PortalRow[] | 'loading' | 'error';

interface Service {
  key: string;
  name: string;
  desc: string;
  href: string;
  accent: string;
  summaryTitle: string;
  empty: string;
  numeric?: boolean;   // 값이 개수인 카드 (크게 보여준다)
  load: () => Promise<PortalRow[]>;
}

const SERVICES: Service[] = [
  {
    key: 'ops', name: 'Content Ops', href: '/dashboard', accent: 'var(--accent-ops)',
    desc: '콘텐츠를 기획하고, AI로 문서를 만들고, 배포까지 관리합니다.',
    summaryTitle: '단계별 콘텐츠', empty: '', numeric: true,
    load: async () => contentRows(await getContentStats()),
  },
  {
    key: 'my', name: '나만의 AI', href: '/my-ai', accent: 'var(--accent-my)',
    desc: '자산, 가계부, 육아 기록을 모아 정기 리포트로 받아봅니다.',
    summaryTitle: '최근 리포트', empty: '아직 리포트가 없습니다.',
    load: async () => {
      const res: { data: AiReport[] } = await getMyAiReports({ limit: 3 });
      return res.data.map(r => ({ label: r.title, value: relativeTime(r.generated_at) }));
    },
  },
  {
    key: 'aa', name: 'AA Workbench', href: '/aa', accent: 'var(--accent-aa)',
    desc: '아키텍처를 그리고, 검토와 버전 이력을 남깁니다.',
    summaryTitle: '최근 프로젝트', empty: '아직 프로젝트가 없습니다.',
    load: async () => {
      const res = await listAaProjects({ status: 'active', limit: 3 });
      return res.data.map(p => ({ label: p.name, value: relativeTime(p.updatedAt) }));
    },
  },
  {
    key: 'casebook', name: 'Casebook', href: '/casebook', accent: 'var(--accent-casebook)',
    desc: '반복 업무의 시간과 회고를 쌓고, 개선 이력을 관리합니다.',
    summaryTitle: '개선 로그', empty: '', numeric: true,
    load: async () => improvementRows((await getCbImprovements()).data),
  },
];

const ROWS = 3;

export default function PortalPage() {
  const router = useRouter();
  const [userName, setUserName] = useState('');
  const [summaries, setSummaries] = useState<Record<string, Summary>>({});

  useEffect(() => {
    let alive = true;
    getSignedInUser().then((user) => {
      if (!alive) return;
      if (!user) { router.push('/auth'); return; }
      setUserName(user.user_metadata?.name || user.email?.split('@')[0] || '');
      // 요약은 카드마다 따로 불러온다. 하나가 실패해도 나머지 카드와 이동에는 영향이 없다.
      for (const s of SERVICES) {
        const set = (value: Summary) => { if (alive) setSummaries(prev => ({ ...prev, [s.key]: value })); };
        s.load().then(set, (err) => { console.error(`${s.name} 요약 불러오기 실패`, err); set('error'); });
      }
    });
    return () => { alive = false; };
  }, [router]);

  async function logout() {
    await createClient().auth.signOut();
    router.push('/auth');
  }

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <header style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '20px 32px' }}>
        <Brand />
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, lineHeight: '20px', color: 'var(--text-secondary)' }}>
          {userName}
          <button type="button" className="ui-btn ui-btn-ghost" onClick={logout}>로그아웃</button>
        </div>
      </header>

      <main style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', boxSizing: 'border-box', width: '100%', maxWidth: 1248, margin: '0 auto', padding: '32px 24px 96px' }}>
        <h1 style={{ margin: '0 0 32px', fontSize: 24, lineHeight: '32px', fontWeight: 600 }}>어떤 작업을 할까요?</h1>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(240px, 100%), 1fr))', gap: 16 }}>
          {SERVICES.map(s => <ServiceCard key={s.key} service={s} summary={summaries[s.key] ?? 'loading'} />)}
        </div>
        <Link href="/chat" className="ui-card-link" style={{ marginTop: 16, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px 12px', padding: '16px 24px' }}>
          <MessageSquare size={16} aria-hidden style={{ color: 'var(--text-secondary)' }} />
          <span style={{ fontWeight: 600 }}>AI 채팅</span>
          <span style={{ flex: 1, color: 'var(--text-secondary)' }}>프로젝트별로 대화하고 할 일을 정리합니다.</span>
          <ChevronRight size={16} aria-hidden />
        </Link>
      </main>
    </div>
  );
}

function ServiceCard({ service: s, summary }: { service: Service; summary: Summary }) {
  const message = summary === 'loading' ? '불러오는 중'
    : summary === 'error' ? '요약을 불러오지 못했습니다.'
    : summary.length === 0 ? s.empty : null;

  return (
    <Link href={s.href} className="ui-card-link" aria-labelledby={`${s.key}-name`} aria-describedby={`${s.key}-desc`}
      style={{ display: 'flex', flexDirection: 'column', minWidth: 0, padding: 24 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <span aria-hidden style={{ flex: 'none', width: 8, height: 8, background: s.accent }} />
        <h2 id={`${s.key}-name`} style={{ margin: 0, fontSize: 16, lineHeight: '24px', fontWeight: 600 }}>{s.name}</h2>
      </div>
      <p id={`${s.key}-desc`} style={{ margin: '8px 0 24px', flex: 1, color: 'var(--text-secondary)' }}>{s.desc}</p>

      <div style={{ paddingBottom: 8, fontSize: 12, lineHeight: '16px', fontWeight: 500, color: 'var(--text-muted)' }}>{s.summaryTitle}</div>
      <div style={{ minHeight: ROWS * 41, marginBottom: 16, borderTop: '1px solid var(--border)', borderBottom: '1px solid var(--border)' }}>
        {message !== null ? (
          <div style={{ padding: '10px 0', fontSize: 13, lineHeight: '20px', color: 'var(--text-muted)' }}>{message}</div>
        ) : (summary as PortalRow[]).map((row, i) => (
          <div key={i} style={{
            display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, height: 40,
            fontSize: 13, lineHeight: '20px', borderTop: i ? '1px solid var(--border)' : 'none',
          }}>
            <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: s.numeric ? 'var(--text-secondary)' : 'var(--text)' }}>{row.label}</span>
            <span style={{
              flex: 'none', fontVariantNumeric: 'tabular-nums',
              ...(s.numeric ? { fontSize: 16, lineHeight: '24px', fontWeight: 600 } : { fontSize: 12, lineHeight: '16px', color: 'var(--text-muted)' }),
            }}>{row.value}</span>
          </div>
        ))}
      </div>

      <div aria-hidden style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 13, lineHeight: '20px', fontWeight: 500 }}>
        열기<ChevronRight size={16} />
      </div>
    </Link>
  );
}
