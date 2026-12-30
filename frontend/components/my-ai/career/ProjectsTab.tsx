'use client';

import { useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { getModuleRecords, type ModuleRecord } from '@/lib/api';
import { localDateString } from '@/lib/date';
import { BASIS_LABEL, countMonths, coverage, missingOf, showMonths, showPeriod, timeline, type Design, type Employment, type Project } from '@/lib/my-ai/career';
import type { LogData } from '@/lib/my-ai/career-log';
import Card, { CardHeader, CardTitle, EmptyState, LoadError } from '@/components/Card';
import Button from '@/components/Button';
import type { Editing, ProjectPart } from './EditDialog';
import { Bullets, Loading, body, careerUrl, sub, useCareer } from './shared';

/** 이름을 붙인 글 한 줄. 비어 있으면 보이지 않는다 */
const Line = ({ label, text }: { label: string; text: string }) => (text ? (
  <div style={{ marginTop: 6, whiteSpace: 'pre-wrap', ...body }}><strong style={{ fontWeight: 600, color: 'var(--text)' }}>{label}</strong> {text}</div>
) : null);

function Detail({ project: p, employment, designs, today, edit }: { project: Project; employment?: Employment; designs: Design[]; today: string; edit: (e: Editing) => void }) {
  const [logs, setLogs] = useState<ModuleRecord[] | 'failed' | null>(null);
  useEffect(() => {
    let live = true;
    getModuleRecords('career').then(({ data }) => { if (live) setLogs((data ?? []).filter((r: ModuleRecord) => (r.data as LogData).project_id === p.id)); }, () => { if (live) setLogs('failed'); });
    return () => { live = false; };
  }, [p.id]);

  const missing = missingOf(p);
  const section = (part: ProjectPart, title: string, empty: string, filled: boolean, children: React.ReactNode) => (
    <Card>
      <section aria-label={title}>
        <CardHeader><CardTitle>{title}</CardTitle><Button size="sm" aria-label={`${title} 고치기`} onClick={() => edit({ type: 'projects', item: p, part })}>{filled ? '고치기' : '적기'}</Button></CardHeader>
        {filled ? children : <div style={sub}>{empty}</div>}
      </section>
    </Card>
  );
  const entry = (key: number, title: string, children: React.ReactNode) => (
    <div key={key} style={{ padding: '10px 0', borderTop: key ? '1px solid var(--border)' : undefined }}>
      <div style={{ fontSize: 13, lineHeight: '20px', fontWeight: 600, overflowWrap: 'anywhere' }}>{title}</div>{children}
    </div>
  );

  return (
    <article aria-label={p.name} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <Card>
        <CardHeader style={{ alignItems: 'flex-start' }}>
          <div style={{ minWidth: 0 }}>
            <h2 style={{ margin: 0, fontSize: 16, lineHeight: '24px', fontWeight: 600, overflowWrap: 'anywhere' }}>{p.name}</h2>
            <div style={sub}>{[employment?.company, `${showPeriod(p.start_month, p.end_month, '진행 중')} (${showMonths(countMonths([p], today))})`, p.category, BASIS_LABEL[p.basis]].filter(Boolean).join(' · ')}</div>
            {p.public_name && <div style={sub}>공개용 이름: {p.public_name}</div>}
          </div>
          <Button size="sm" aria-label={`${p.name} 고치기`} onClick={() => edit({ type: 'projects', item: p })}>고치기</Button>
        </CardHeader>
        {p.overview && <p style={{ margin: 0, whiteSpace: 'pre-wrap', ...body }}>{p.overview}</p>}
        <Line label="역할" text={p.role} />
        <Line label="담당 범위" text={p.scope} />
        <Line label="기술" text={p.techs.join(', ')} />
        <Line label="직접 설계한 기술" text={p.own_techs.join(', ')} />
        <Bullets title="성과" items={p.outcomes} />
        <Bullets title="한 일" items={p.duties} />
        {designs.length > 0 && <div style={{ marginTop: 12, ...body }}><strong style={{ fontWeight: 600, color: 'var(--text)' }}>구성도</strong> {designs.map((d, i) => <span key={d.id}>{i > 0 && ', '}<Link href={`/aa/projects/${d.id}`} className="ui-link">{d.name}</Link></span>)}</div>}
        {missing.length > 0 && <div style={{ marginTop: 12, ...sub }}>비어 있는 것: {missing.map((m) => m.label).join(', ')}</div>}
      </Card>

      {section('decisions', '기술적 의사결정', '무엇을 놓고 고민했고 왜 그것을 골랐는지 적어 두세요.', p.decisions.length > 0, p.decisions.map((d, i) => entry(i, d.title, <>
        <Line label="검토한 대안" text={d.options} /><Line label="선택" text={d.choice} /><Line label="이유" text={d.reason} /><Line label="결과" text={d.result} />
      </>)))}
      {section('problems', '문제 해결', '장애, 성능, 어려웠던 기술 문제와 해결한 방법을 적어 두세요.', p.problems.length > 0, p.problems.map((d, i) => entry(i, d.title, <>
        <Line label="조치" text={d.action} /><Line label="결과" text={d.result} />
      </>)))}

      <div className="ui-cols-2" style={{ gap: 16, alignItems: 'start' }}>
        {section('review', '근거와 회고', '산출물 이름, 수치를 확인한 방법, 배운 점을 적어 두세요.', p.evidence.length > 0 || !!p.retro, <><Bullets title="근거" items={p.evidence} /><Line label="회고" text={p.retro} /></>)}
        <Card>
          <section aria-label="연결된 업무 기록">
            <CardHeader><CardTitle>연결된 업무 기록</CardTitle><Link href={careerUrl({ tab: 'records' })} className="ui-link" style={{ fontSize: 12 }}>업무 기록</Link></CardHeader>
            {logs === 'failed' && <div role="alert" style={{ fontSize: 13, color: 'var(--danger)' }}>업무 기록을 불러오지 못했습니다.</div>}
            {logs === null && <div style={sub}>불러오는 중</div>}
            {Array.isArray(logs) && !logs.length && <div style={sub}>업무를 기록할 때 이 프로젝트를 고르면 여기에 모입니다.</div>}
            {Array.isArray(logs) && logs.map((r) => (
              <div key={r.id} style={{ padding: '8px 0', borderTop: '1px solid var(--border)' }}>
                <div style={{ fontSize: 13, lineHeight: '20px', overflowWrap: 'anywhere' }}>{(r.data as LogData).title || '제목 없는 기록'}</div>
                <div style={sub}>{[r.recorded_at, r.record_type].filter(Boolean).join(' · ')}</div>
              </div>
            ))}
          </section>
        </Card>
      </div>
      {section('interview', '면접 준비', '이 프로젝트로 받을 만한 질문과 답을 적어 두세요.', p.interview.length > 0, p.interview.map((d, i) => entry(i, d.question, <div style={{ marginTop: 6, whiteSpace: 'pre-wrap', ...body }}>{d.answer || '답을 아직 적지 않았습니다.'}</div>)))}
    </article>
  );
}

/** 프로젝트 목록과 상세. 고른 프로젝트와 거르는 조건은 주소에 있다 */
export default function ProjectsTab() {
  const { career, error, message, load, edit, dialog } = useCareer();
  const router = useRouter();
  const params = useSearchParams();
  const [id, company, missing] = ['project', 'company', 'missing'].map((key) => params.get(key) ?? undefined);
  if (error) return <LoadError what="프로젝트를" message={error} onRetry={load} />;
  if (!career) return <Loading />;

  const today = localDateString();
  const items = timeline(career);
  const url = (next: Record<string, string | undefined>) => careerUrl({ tab: 'projects', company, missing, ...next });
  const status = <span role="status" style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{message}</span>;

  if (id) {
    const project = career.projects.find((p) => p.id === id);
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="ui-page-actions"><Link href={url({})} className="ui-btn ui-btn-sm">프로젝트 목록</Link>{status}</div>
        {project ? <Detail key={project.id} project={project} employment={career.employments.find((e) => e.id === project.employment_id)} designs={career.designs.filter((d) => d.career_project_id === project.id)} today={today} edit={edit} />
          : <Card><EmptyState icon="briefcase" text="지웠거나 찾을 수 없는 프로젝트입니다." /></Card>}
        {dialog}
      </div>
    );
  }

  const groups = items.filter(({ employment: e }) => !company || e.id === company)
    .map((g) => ({ ...g, projects: g.projects.filter((p) => !missing || missingOf(p).some((m) => m.key === missing)) })).filter((g) => g.projects.length);
  const count = groups.reduce((n, g) => n + g.projects.length, 0);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="ui-page-actions" style={{ flexWrap: 'wrap', alignItems: 'end' }}>
        <label><span style={{ display: 'block', ...sub }}>회사</span>
          <select className="ui-input" value={company ?? ''} onChange={(e) => router.replace(url({ company: e.target.value }))}><option value="">전체</option>{items.map(({ employment: e }) => <option key={e.id} value={e.id}>{e.company}</option>)}</select>
        </label>
        <label><span style={{ display: 'block', ...sub }}>비어 있는 것</span>
          <select className="ui-input" value={missing ?? ''} onChange={(e) => router.replace(url({ missing: e.target.value }))}><option value="">상관없음</option>{coverage(career.projects).map((c) => <option key={c.key} value={c.key}>{c.label} ({c.total - c.done})</option>)}</select>
        </label>
        <Button variant="primary" disabled={!items.length} onClick={() => edit({ type: 'projects', employmentId: company ?? items[0]?.employment.id })}>프로젝트 추가</Button>
        {status}
      </div>
      <div role="status" style={sub}>프로젝트 {count}개</div>
      {!count && <Card><EmptyState icon="briefcase" text={career.projects.length ? '조건에 맞는 프로젝트가 없습니다.' : '아직 프로젝트가 없습니다. 이력 탭에서 회사를 먼저 추가해 주세요.'} /></Card>}
      {groups.map(({ employment: e, projects }) => (
        <Card key={e.id}>
          <section aria-label={e.company}>
            <CardHeader style={{ marginBottom: 4 }}><CardTitle>{e.company}</CardTitle></CardHeader>
            {projects.map((p) => {
              const empty = missingOf(p);
              return (
                <div key={p.id} style={{ padding: '10px 0', borderTop: '1px solid var(--border)' }}>
                  <Link href={url({ project: p.id })} className="ui-link" style={{ fontSize: 13, lineHeight: '20px', fontWeight: 600, color: 'var(--text)', overflowWrap: 'anywhere' }}>{p.name}</Link>
                  <div style={sub}>{[showPeriod(p.start_month, p.end_month, '진행 중'), p.category, p.role, p.basis !== 'self' && BASIS_LABEL[p.basis]].filter(Boolean).join(' · ')}</div>
                  {p.techs.length > 0 && <div style={sub}>{p.techs.join(', ')}</div>}
                  {empty.length > 0 && <div style={sub}>비어 있는 것: {empty.map((m) => m.label).join(', ')}</div>}
                </div>
              );
            })}
          </section>
        </Card>
      ))}
      {dialog}
    </div>
  );
}
