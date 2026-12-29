'use client';

import { useState } from 'react';
import Link from 'next/link';
import { localDateString } from '@/lib/date';
import { BASIS_LABEL, KIND_LABEL, byRecent, countMonths, showMonths, showPeriod, timeline } from '@/lib/my-ai/career';
import Card, { CardHeader, CardTitle, EmptyState, LoadError } from '@/components/Card';
import Button from '@/components/Button';
import ImportDialog from './ImportDialog';
import ExportDialog from './ExportDialog';
import { Loading, body, careerUrl, sub, useCareer } from './shared';

/** 회사와 학력·자격증. 프로젝트는 이름만 보이고 내용은 프로젝트 탭에 있다 */
export default function HistoryTab() {
  const { career, error, message, load, saved, edit, dialog: editDialog } = useCareer();
  const [dialog, setDialog] = useState<'import' | 'export' | null>(null);
  if (error) return <LoadError what="이력을" message={error} onRetry={load} />;
  if (!career) return <Loading />;

  const today = localDateString();
  const items = timeline(career);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="ui-page-actions" style={{ flexWrap: 'wrap' }}>
        <Button variant={items.length ? 'secondary' : 'primary'} onClick={() => setDialog('import')}>이력서에서 가져오기</Button>
        <Button onClick={() => edit({ type: 'employments' })}>회사 추가</Button>
        <Button disabled={!items.length} onClick={() => setDialog('export')}>내보내기</Button>
        <span role="status" style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{message}</span>
      </div>

      {!items.length && <Card><EmptyState icon="briefcase" text="아직 이력이 없습니다. 이력서를 가져오거나 회사부터 추가해 주세요." /></Card>}
      {items.map(({ employment: e, projects }) => (
        <Card key={e.id}>
          <section aria-label={e.company}>
            <CardHeader style={{ alignItems: 'flex-start' }}>
              <div style={{ minWidth: 0 }}>
                <h2 style={{ margin: 0, fontSize: 16, lineHeight: '24px', fontWeight: 600 }}>{e.company}</h2>
                <div style={sub}>{showPeriod(e.start_month, e.end_month, '재직 중')} ({showMonths(countMonths([e], today))})</div>
                <div style={body}>{[e.department, e.position, e.job, e.basis !== 'self' && BASIS_LABEL[e.basis]].filter(Boolean).join(' · ')}</div>
              </div>
              <div className="ui-page-actions">
                <Button size="sm" aria-label={`${e.company}에 프로젝트 추가`} onClick={() => edit({ type: 'projects', employmentId: e.id })}>프로젝트 추가</Button>
                <Button size="sm" aria-label={`${e.company} 고치기`} onClick={() => edit({ type: 'employments', item: e })}>고치기</Button>
              </div>
            </CardHeader>
            {e.summary && <p style={{ margin: '0 0 8px', whiteSpace: 'pre-wrap', ...body }}>{e.summary}</p>}
            {projects.length > 0 && (
              <ul style={{ margin: 0, padding: 0, listStyle: 'none', borderTop: '1px solid var(--border)' }}>
                {projects.map((p) => (
                  <li key={p.id} style={{ display: 'flex', flexWrap: 'wrap', gap: '0 12px', paddingTop: 8 }}>
                    <Link href={careerUrl({ tab: 'projects', project: p.id })} className="ui-link" style={{ fontSize: 13, lineHeight: '20px', overflowWrap: 'anywhere' }}>{p.name}</Link>
                    <span style={sub}>{showPeriod(p.start_month, p.end_month, '진행 중')}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </Card>
      ))}

      <Card>
        <CardHeader><CardTitle>학력·자격증</CardTitle><Button size="sm" onClick={() => edit({ type: 'credentials' })}>학력·자격증 추가</Button></CardHeader>
        {!career.credentials.length && <div style={sub}>학력, 자격증, 교육, 수상을 적어 두세요.</div>}
        {[...career.credentials].sort(byRecent).map((c) => (
          <div key={c.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '8px 0', borderTop: '1px solid var(--border)' }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 13, lineHeight: '20px' }}>{c.name}</div>
              <div style={sub}>{[KIND_LABEL[c.kind], showPeriod(c.start_month, c.end_month), c.issuer, c.note].filter(Boolean).join(' · ')}</div>
            </div>
            <Button size="sm" aria-label={`${c.name} 고치기`} onClick={() => edit({ type: 'credentials', item: c })}>고치기</Button>
          </div>
        ))}
      </Card>

      {editDialog}
      {dialog === 'import' && <ImportDialog career={career} onClose={() => setDialog(null)} onSaved={(text) => { setDialog(null); saved(text); }} />}
      {dialog === 'export' && <ExportDialog career={career} onClose={() => setDialog(null)} />}
    </div>
  );
}
