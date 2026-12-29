'use client';

import { useCallback, useEffect, useState } from 'react';
import { deleteModuleRecord, generateMyAiReport, getCareer, getModuleRecords, getMyAiReport, getMyAiReports, type AiReport, type ModuleRecord } from '@/lib/api';
import { useLatest } from '@/hooks/useLatest';
import { byRecent, type Project } from '@/lib/my-ai/career';
import { LOG_TYPES, SECTION_LABEL, type LogData } from '@/lib/my-ai/career-log';
import { areaName } from '@/lib/my-ai/career-skills';
import Card, { CardHeader, CardTitle, EmptyState, LoadError } from '@/components/Card';
import Button from '@/components/Button';
import ReportBasis from '@/components/my-ai/ReportBasis';
import LogDialog from './LogDialog';
import ApplyDialog from './ApplyDialog';

const OPEN = '확인할 것 남음';
const sub = { fontSize: 12, lineHeight: '18px', color: 'var(--text-muted)' } as const;
const body = { fontSize: 13, lineHeight: '20px', color: 'var(--text-secondary)', overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' } as const;

/** 저장한 것으로 목록을 고친다. 날짜가 바뀌었을 수 있어 다시 줄 세운다 */
const put = (list: ModuleRecord[], saved: ModuleRecord) => [saved, ...list.filter((r) => r.id !== saved.id)].sort((a, b) => b.recorded_at.localeCompare(a.recorded_at));

/** 날짜별 업무 기록과 월간 AI 리포트 */
export default function RecordsTab() {
  const [loaded, setLoaded] = useState<{ records: ModuleRecord[]; projects: Project[] } | null>(null);
  const [report, setReport] = useState<AiReport | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [filter, setFilter] = useState('');
  const [generating, setGenerating] = useState(false);
  const [writing, setWriting] = useState<{ record: ModuleRecord | null } | null>(null);
  const [applying, setApplying] = useState<ModuleRecord | null>(null);
  const begin = useLatest();

  const load = useCallback(async () => {
    const isLatest = begin();
    setError('');
    try {
      const [records, career, reports] = await Promise.all([getModuleRecords('career'), getCareer(), getMyAiReports({ module_key: 'career', limit: 1 })]);
      const latest: AiReport | undefined = reports.data?.[0];
      const full = latest ? (await getMyAiReport(latest.id)).data : null;
      if (isLatest()) { setLoaded({ records: records.data ?? [], projects: [...career.data.projects].sort(byRecent) }); setReport(full); }
    } catch (e) {
      if (isLatest()) setError((e as Error).message);
    }
  }, [begin]);
  useEffect(() => { load(); }, [load]);

  if (error) return <LoadError what="업무 기록을" message={error} onRetry={load} />;
  if (!loaded) return <div role="status" style={{ padding: 40, textAlign: 'center', fontSize: 13, color: 'var(--text-muted)' }}>불러오는 중</div>;

  const { records, projects } = loaded;
  const dataOf = (r: ModuleRecord) => r.data as LogData;
  const isOpen = (r: ModuleRecord) => !!dataOf(r).questions?.length;
  const count = (key: string) => (key === OPEN ? records.filter(isOpen) : records.filter((r) => r.record_type === key)).length;
  const filters = [OPEN, ...LOG_TYPES].filter((key) => count(key) || key === filter);
  const shown = !filter ? records : filter === OPEN ? records.filter(isOpen) : records.filter((r) => r.record_type === filter);
  const nameOf = (id?: string | null) => projects.find((p) => p.id === id)?.name;
  const saved = (text: string) => (record: ModuleRecord) => {
    setLoaded({ projects, records: put(records, record) });
    setWriting(null); setApplying(null); setMessage(text);
  };

  async function remove(record: ModuleRecord) {
    if (!confirm('이 기록을 지웁니다. 되돌릴 수 없습니다. 이력에 넣은 문장은 남습니다. 지울까요?')) return;
    try {
      await deleteModuleRecord(record.id);
      setLoaded((old) => old && { ...old, records: old.records.filter((r) => r.id !== record.id) }); setMessage('지웠습니다.');
    } catch (e) { setMessage(`지우지 못했습니다: ${(e as Error).message}`); }
  }
  async function generate() {
    setGenerating(true); setMessage('');
    try { setReport((await generateMyAiReport('career')).data); } catch (e) { setMessage(`리포트를 만들지 못했습니다: ${(e as Error).message}`); }
    setGenerating(false);
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="ui-page-actions" style={{ flexWrap: 'wrap' }}>
        <Button variant="primary" onClick={() => setWriting({ record: null })}>업무 기록하기</Button>
        <Button disabled={generating} onClick={generate}>{generating ? '만드는 중' : 'AI 리포트 만들기'}</Button>
        <span role="status" style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{message}</span>
      </div>

      {records.length > 0 && (
        <div role="group" aria-label="기록 거르기" style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {['', ...filters].map((key) => (
            <button key={key} type="button" className={`ui-btn ui-btn-sm ${filter === key ? 'ui-btn-primary' : ''}`} aria-pressed={filter === key} onClick={() => setFilter(key)}>{key || '전체'} {key ? count(key) : records.length}</button>
          ))}
        </div>
      )}

      <div className="ui-cols-2" style={{ gap: 16, alignItems: 'start' }}>
        <Card>
          <CardHeader><CardTitle>업무 기록</CardTitle></CardHeader>
          {!shown.length && <EmptyState icon="briefcase" text="오늘 한 일을 1~3줄로 적어 보세요. AI가 성과 문장으로 정리해 드립니다." />}
          {shown.map((r) => {
            const d = dataOf(r);
            const title = d.title || '제목 없는 기록';
            return (
              <article key={r.id} aria-label={title} style={{ padding: '12px 0', borderTop: '1px solid var(--border)' }}>
                <div style={{ fontSize: 13, lineHeight: '20px', fontWeight: 600, overflowWrap: 'anywhere' }}>{title}</div>
                <div style={sub}>{[r.recorded_at, r.record_type, nameOf(d.project_id), d.role, d.salary && `연봉 ${Math.round(d.salary / 10000).toLocaleString()}만원`].filter(Boolean).join(' · ')}</div>
                {(d.sentence || d.detail) && <p style={{ margin: '4px 0 0', ...body }}>{d.sentence || d.detail}</p>}
                {!!d.outcomes?.length && <ul style={{ margin: '4px 0 0', paddingLeft: 18, ...body }}>{d.outcomes.map((o) => <li key={o}>{o}</li>)}</ul>}
                {(!!d.techs?.length || !!d.skills?.length) && <div style={{ marginTop: 4, ...sub }}>{[...(d.techs ?? []), ...(d.skills ?? [])].join(', ')}</div>}
                {!!d.decisions?.length && <div style={{ marginTop: 4, ...sub }}>의사결정: {d.decisions.map((x) => x.title).join(', ')}</div>}
                {!!d.areas?.length && <div style={{ marginTop: 4, ...sub }}>역량: {d.areas.map(areaName).join(', ')}</div>}
                {isOpen(r) && <div style={{ marginTop: 4, fontSize: 12, lineHeight: '18px', color: 'var(--warning)' }}>확인할 것 {d.questions!.length}개: {d.questions![0]}</div>}
                {d.applied && <div style={{ marginTop: 4, ...sub }}>이력에 넣음: {nameOf(d.applied.project_id) ?? '지운 프로젝트'} · {SECTION_LABEL[d.applied.section]}</div>}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                  <Button size="sm" aria-label={`${title} 이력에 넣기`} onClick={() => setApplying(r)}>이력에 넣기</Button>
                  <Button size="sm" aria-label={`${title} 고치기`} onClick={() => setWriting({ record: r })}>고치기</Button>
                  <Button size="sm" variant="ghost" aria-label={`${title} 지우기`} onClick={() => remove(r)}>지우기</Button>
                </div>
              </article>
            );
          })}
        </Card>

        <Card>
          <CardHeader><CardTitle>AI 월간 리포트</CardTitle>{report && <span style={sub}>{new Date(report.generated_at).toLocaleDateString('ko-KR')}</span>}</CardHeader>
          {report?.content ? <><ReportBasis report={report} /><div style={body}>{report.content}</div></> : <EmptyState icon="file" text="최근 30일 기록이 있으면 리포트를 만들 수 있습니다." />}
        </Card>
      </div>

      {writing && <LogDialog record={writing.record} projects={projects} onClose={() => setWriting(null)} onSaved={saved('저장했습니다.')} />}
      {applying && <ApplyDialog record={applying} projects={projects} onClose={() => setApplying(null)} onSaved={saved('이력에 넣었습니다.')} />}
    </div>
  );
}
