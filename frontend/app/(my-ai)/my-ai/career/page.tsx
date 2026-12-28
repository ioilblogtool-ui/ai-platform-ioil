'use client';

import { Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import HistoryTab from '@/components/my-ai/career/HistoryTab';
import RecordsTab from '@/components/my-ai/career/RecordsTab';

const TABS = [['history', '이력'], ['records', '업무 기록과 AI 리포트']] as const;

function Career() {
  const router = useRouter();
  const tab = useSearchParams().get('tab') === 'records' ? 'records' : 'history';
  return (
    <div>
      <div style={{ marginBottom: 12 }}>
        <Link href="/my-ai" className="ui-link" style={{ fontSize: 12 }}>나만의 AI</Link>
        <h1 style={{ margin: '4px 0 0', fontSize: 20, lineHeight: '28px', fontWeight: 600 }}>커리어</h1>
      </div>
      <nav aria-label="커리어 화면" style={{ display: 'flex', borderBottom: '1px solid var(--border)', marginBottom: 16 }}>
        {TABS.map(([key, label]) => (
          <button key={key} type="button" className="ui-tab" aria-current={tab === key ? 'page' : undefined} onClick={() => router.replace(key === 'records' ? '/my-ai/career?tab=records' : '/my-ai/career')}>{label}</button>
        ))}
      </nav>
      {tab === 'history' ? <HistoryTab /> : <RecordsTab />}
    </div>
  );
}

export default function CareerPage() {
  return <Suspense><Career /></Suspense>;
}
