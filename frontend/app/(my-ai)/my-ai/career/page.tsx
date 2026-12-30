'use client';

import { Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import DashboardTab from '@/components/my-ai/career/DashboardTab';
import DocsTab from '@/components/my-ai/career/DocsTab';
import GapTab from '@/components/my-ai/career/GapTab';
import HistoryTab from '@/components/my-ai/career/HistoryTab';
import ProjectsTab from '@/components/my-ai/career/ProjectsTab';
import RecordsTab from '@/components/my-ai/career/RecordsTab';
import SkillsTab from '@/components/my-ai/career/SkillsTab';
import { careerUrl } from '@/components/my-ai/career/shared';

const TABS = [['', '대시보드', DashboardTab], ['history', '이력', HistoryTab], ['projects', '프로젝트', ProjectsTab], ['records', '업무 기록', RecordsTab], ['skills', '역량', SkillsTab], ['gap', '공고 비교', GapTab], ['docs', '문서', DocsTab]] as const;

function Career() {
  const router = useRouter();
  const wanted = useSearchParams().get('tab') ?? '';
  const [tab, , Tab] = TABS.find(([key]) => key === wanted) ?? TABS[0];
  return (
    <div>
      <div style={{ marginBottom: 12 }}>
        <Link href="/my-ai" className="ui-link" style={{ fontSize: 12 }}>나만의 AI</Link>
        <h1 style={{ margin: '4px 0 0', fontSize: 20, lineHeight: '28px', fontWeight: 600 }}>커리어</h1>
      </div>
      <nav aria-label="커리어 화면" style={{ display: 'flex', overflowX: 'auto', borderBottom: '1px solid var(--border)', marginBottom: 16 }}>
        {TABS.map(([key, label]) => (
          <button key={key} type="button" className="ui-tab" aria-current={tab === key ? 'page' : undefined} onClick={() => router.push(careerUrl({ tab: key }))}>{label}</button>
        ))}
      </nav>
      <Tab />
    </div>
  );
}

export default function CareerPage() {
  return <Suspense><Career /></Suspense>;
}
