'use client';

import { useCallback, useEffect, useState } from 'react';
import { getCareer } from '@/lib/api';
import { useLatest } from '@/hooks/useLatest';
import { localDateString } from '@/lib/date';
import { BASIS_LABEL, KIND_LABEL, byRecent, countMonths, gaps, showMonths, showPeriod, timeline, type Career, type Project } from '@/lib/my-ai/career';
import Card, { CardHeader, CardTitle, EmptyState, LoadError } from '@/components/Card';
import Button from '@/components/Button';
import EditDialog, { type Editing } from './EditDialog';
import ImportDialog from './ImportDialog';
import ExportDialog from './ExportDialog';

const sub = { fontSize: 12, lineHeight: '18px', color: 'var(--text-muted)' } as const;
const body = { fontSize: 13, lineHeight: '20px', color: 'var(--text-secondary)' } as const;

function Bullets({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <div style={{ marginTop: 8 }}>
      <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text)' }}>{title}</div>
      <ul style={{ margin: '4px 0 0', paddingLeft: 18, ...body }}>{items.map((t, i) => <li key={i} style={{ overflowWrap: 'anywhere' }}>{t}</li>)}</ul>
    </div>
  );
}

function ProjectRow({ project: p, today, onEdit }: { project: Project; today: string; onEdit: () => void }) {
  return (
    <details style={{ borderTop: '1px solid var(--border)', padding: '10px 0' }}>
      <summary style={{ cursor: 'pointer' }}>
        <span style={{ fontSize: 13, lineHeight: '20px', fontWeight: 600, color: 'var(--text)' }}>{p.name}</span>
        <span style={{ display: 'block', ...sub }}>
          {[`${showPeriod(p.start_month, p.end_month, '진행 중')} (${showMonths(countMonths([p], today))})`, p.role, p.basis !== 'self' && BASIS_LABEL[p.basis]].filter(Boolean).join(' · ')}
        </span>
        {p.techs.length > 0 && <span style={{ display: 'block', ...sub }}>{p.techs.join(', ')}</span>}
      </summary>
      <div style={{ padding: '4px 0 4px 14px' }}>
        {p.public_name && <div style={sub}>공개용 이름: {p.public_name}</div>}
        {p.overview && <p style={{ margin: '4px 0 0', whiteSpace: 'pre-wrap', ...body }}>{p.overview}</p>}
        <Bullets title="성과" items={p.outcomes} />
        <Bullets title="한 일" items={p.duties} />
        <Button size="sm" style={{ marginTop: 10 }} onClick={onEdit} aria-label={`${p.name} 고치기`}>고치기</Button>
      </div>
    </details>
  );
}

export default function HistoryTab() {
  const [career, setCareer] = useState<Career | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [editing, setEditing] = useState<Editing | null>(null);
  const [dialog, setDialog] = useState<'import' | 'export' | null>(null);
  const begin = useLatest();

  const load = useCallback(async () => {
    const isLatest = begin();
    try {
      const { data } = await getCareer();
      if (isLatest()) { setCareer(data); setError(''); }
    } catch (e) {
      if (isLatest()) setError((e as Error).message);
    }
  }, [begin]);
  useEffect(() => { load(); }, [load]);

  if (error) return <LoadError what="이력을" message={error} onRetry={load} />;
  if (!career) return <div role="status" style={{ padding: 40, textAlign: 'center', fontSize: 13, color: 'var(--text-muted)' }}>불러오는 중</div>;

  const today = localDateString();
  const items = timeline(career);
  const current = items.find((t) => !t.employment.end_month)?.employment;
  const todo = gaps(career);
  const saved = (text = '저장했습니다.') => { setEditing(null); setDialog(null); setMessage(text); load(); };
  const stats: [string, string, string][] = [
    ['전체 경력', items.length ? showMonths(countMonths(career.employments, today)) : '—', '재직한 달을 겹치지 않게 셈'],
    ['지금', current?.company ?? '—', current ? [current.department, current.position, current.job].filter(Boolean).join(' · ') : '재직 중인 회사가 없습니다'],
    ['프로젝트', `${career.projects.length}개`, `성과를 적은 것 ${career.projects.filter((p) => p.outcomes.length).length}개`],
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="ui-page-actions" style={{ flexWrap: 'wrap' }}>
        <Button variant={items.length ? 'secondary' : 'primary'} onClick={() => setDialog('import')}>이력서에서 가져오기</Button>
        <Button onClick={() => setEditing({ type: 'employments' })}>회사 추가</Button>
        <Button disabled={!items.length} onClick={() => setEditing({ type: 'projects', employmentId: items[0]?.employment.id })}>프로젝트 추가</Button>
        <Button disabled={!items.length} onClick={() => setDialog('export')}>내보내기</Button>
        <span role="status" style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{message}</span>
      </div>

      <div className="ui-cols-3" style={{ gap: 12 }}>
        {stats.map(([label, value, note]) => (
          <Card key={label} style={{ padding: 16 }}>
            <div style={sub}>{label}</div>
            <div style={{ fontSize: 18, lineHeight: '28px', fontWeight: 600, overflowWrap: 'anywhere' }}>{value}</div>
            <div style={sub}>{note}</div>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader><CardTitle>프로필</CardTitle><Button size="sm" aria-label="프로필 고치기" onClick={() => setEditing({ type: 'profile' })}>고치기</Button></CardHeader>
        <div style={body}>{career.profile.headline || '한 줄 소개를 적어 주세요.'}</div>
        {career.profile.goal && <div style={{ marginTop: 8, whiteSpace: 'pre-wrap', ...body }}><strong style={{ fontWeight: 600 }}>목표</strong> {career.profile.goal}</div>}
      </Card>

      {todo.length > 0 && (
        <Card>
          <CardHeader style={{ marginBottom: 4 }}><CardTitle>채우면 좋은 것</CardTitle></CardHeader>
          <ul style={{ margin: 0, paddingLeft: 18, ...body }}>{todo.map((t) => <li key={t}>{t}</li>)}</ul>
        </Card>
      )}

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
                <Button size="sm" aria-label={`${e.company}에 프로젝트 추가`} onClick={() => setEditing({ type: 'projects', employmentId: e.id })}>프로젝트 추가</Button>
                <Button size="sm" aria-label={`${e.company} 고치기`} onClick={() => setEditing({ type: 'employments', item: e })}>고치기</Button>
              </div>
            </CardHeader>
            {e.summary && <p style={{ margin: '0 0 12px', whiteSpace: 'pre-wrap', ...body }}>{e.summary}</p>}
            {projects.map((p) => <ProjectRow key={p.id} project={p} today={today} onEdit={() => setEditing({ type: 'projects', item: p })} />)}
          </section>
        </Card>
      ))}

      <Card>
        <CardHeader><CardTitle>학력·자격증</CardTitle><Button size="sm" onClick={() => setEditing({ type: 'credentials' })}>학력·자격증 추가</Button></CardHeader>
        {!career.credentials.length && <div style={sub}>학력, 자격증, 교육, 수상을 적어 두세요.</div>}
        {[...career.credentials].sort(byRecent).map((c) => (
          <div key={c.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '8px 0', borderTop: '1px solid var(--border)' }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 13, lineHeight: '20px' }}>{c.name}</div>
              <div style={sub}>{[KIND_LABEL[c.kind], showPeriod(c.start_month, c.end_month), c.issuer, c.note].filter(Boolean).join(' · ')}</div>
            </div>
            <Button size="sm" aria-label={`${c.name} 고치기`} onClick={() => setEditing({ type: 'credentials', item: c })}>고치기</Button>
          </div>
        ))}
      </Card>

      {editing && <EditDialog editing={editing} career={career} onClose={() => setEditing(null)} onSaved={() => saved()} />}
      {dialog === 'import' && <ImportDialog career={career} onClose={() => setDialog(null)} onSaved={saved} />}
      {dialog === 'export' && <ExportDialog career={career} onClose={() => setDialog(null)} />}
    </div>
  );
}
