'use client';

// 프로젝트 개요: 이 설계가 어느 커리어 프로젝트의 것인지. 회사·기간·성과는 커리어에만 두고 여기서는 보이기만 한다
import { useState } from 'react';
import Link from 'next/link';
import Button from '@/components/Button';
import Card, { CardHeader, CardTitle } from '@/components/Card';
import { updateAaProject } from '@/lib/aa/architecture-api';
import type { AaCareer } from '@/lib/aa/architecture-types';
import { getCareer } from '@/lib/api';
import { BASIS_LABEL, showPeriod, timeline, type Career } from '@/lib/my-ai/career';

const muted = { fontSize: 13, lineHeight: '20px', color: 'var(--text-secondary)' } as const;
const text = { fontSize: 13, lineHeight: '20px', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' } as const;

export default function CareerLink({ projectId, career, onChange }: { projectId: string; career: AaCareer | null; onChange: (career: AaCareer | null) => void }) {
  const [list, setList] = useState<Career | null>(null);
  const [picked, setPicked] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError('');
    try { await work(); } catch (e) { setError(e instanceof Error ? e.message : '처리하지 못했습니다.'); } finally { setBusy(false); }
  }
  const open = () => run(async () => { setPicked(career?.id ?? ''); setList((await getCareer()).data); });
  const link = (id: string | null) => run(async () => { onChange((await updateAaProject(projectId, { careerProjectId: id })).career ?? null); setList(null); });
  const href = career && `/my-ai/career?tab=projects&project=${career.id}`;

  return (
    <Card>
      <section aria-label="커리어 프로젝트" data-testid="aa-career">
        <CardHeader>
          <CardTitle>커리어 프로젝트</CardTitle>
          {!list && <div className="ui-page-actions">
            {href && <Link href={href} className="ui-btn ui-btn-sm">커리어에서 보기</Link>}
            <Button size="sm" disabled={busy} onClick={() => void open()} data-testid="aa-career-pick">{career ? '다른 것으로 바꾸기' : '연결하기'}</Button>
            {career && <Button size="sm" disabled={busy} onClick={() => void link(null)}>연결 해제</Button>}
          </div>}
        </CardHeader>
        {error && <div role="alert" style={{ fontSize: 13, color: 'var(--danger)', marginBottom: 8 }}>{error}</div>}
        {list ? (list.projects.length ? (
          <div className="ui-page-actions" style={{ flexWrap: 'wrap' }}>
            <select className="ui-input" aria-label="이을 커리어 프로젝트" value={picked} onChange={(e) => setPicked(e.target.value)} style={{ maxWidth: '100%' }}>
              <option value="">고르세요</option>
              {timeline(list).filter((g) => g.projects.length).map(({ employment: e, projects }) => (
                <optgroup key={e.id} label={e.company}>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>
              ))}
            </select>
            <Button size="sm" variant="primary" disabled={busy || !picked || picked === career?.id} onClick={() => void link(picked)}>연결</Button>
            <Button size="sm" disabled={busy} onClick={() => setList(null)}>취소</Button>
          </div>
        ) : <div style={muted}>커리어에 적은 프로젝트가 없습니다. <Link href="/my-ai/career?tab=projects" className="ui-link">커리어에서 먼저 추가하세요.</Link></div>
        ) : career ? <>
          <div style={{ fontSize: 14, fontWeight: 600, overflowWrap: 'anywhere' }}>{career.name}</div>
          <div style={muted}>{[career.company, showPeriod(career.startMonth, career.endMonth, '진행 중'), career.role, BASIS_LABEL[career.basis]].filter(Boolean).join(' · ')}</div>
          {career.overview && <p style={{ ...text, margin: '8px 0 0' }}>{career.overview}</p>}
          {career.outcomes.length > 0 && <>
            <div style={{ ...muted, marginTop: 8, fontWeight: 600 }}>성과</div>
            <ul style={{ ...text, margin: '4px 0 0', paddingLeft: 18 }}>{career.outcomes.map((o, i) => <li key={i}>{o}</li>)}</ul>
          </>}
        </> : <div style={muted}>경력에 적은 프로젝트와 이으면 회사, 기간, 역할, 성과가 여기에 보입니다.</div>}
      </section>
    </Card>
  );
}
