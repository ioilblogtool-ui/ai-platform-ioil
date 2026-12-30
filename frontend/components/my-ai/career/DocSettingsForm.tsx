'use client';

import { byRecent, showPeriod, type Career } from '@/lib/my-ai/career';
import { DOC_KINDS, DOC_LABEL, inPeriod, missingFor, pickProjects, rankFor, type DocJob, type DocKind, type DocSettings, type Log } from '@/lib/my-ai/career-docs';
import Card, { CardHeader, CardTitle } from '@/components/Card';
import { body, sub } from './shared';

const label = { display: 'block', marginBottom: 4, ...sub } as const;
const HELP: Record<DocKind, string> = {
  resume: '회사와 고른 프로젝트의 성과를 짧게 정리합니다. 숫자가 있는 성과를 앞에 두고 3줄까지 넣습니다.',
  experience: '고른 프로젝트의 역할, 한 일, 성과, 의사결정, 문제 해결을 자세히 넣습니다.',
  review: '고른 기간의 업무 기록에서 성과와 한 일, 의사결정, 목표를 모읍니다.',
};

/** 문서에 넣을 것 고르기. 종류는 처음 만들 때만 바꾼다 */
export default function DocSettingsForm({ kind, fixed, settings, career, logs, jobs, again, onKind, onChange, onDraft }: {
  kind: DocKind; fixed: boolean; settings: DocSettings; career: Career; logs: Log[]; jobs: DocJob[]; again: boolean;
  onKind: (kind: DocKind) => void; onChange: (over: Partial<DocSettings>) => void; onDraft: () => void;
}) {
  const { project_ids: ids, open, from, to } = settings;
  const job = jobs.find((j) => j.id === settings.job_id) ?? null;
  const ranks = job ? rankFor(job, career.projects) : [];
  const projects = [...career.projects].sort(byRecent);
  const lacking = job ? missingFor(job).filter((w) => w.must) : [];
  const review = kind === 'review';
  const wrong = review && (!from || !to || to < from);
  return (
    <Card>
      <CardHeader><CardTitle>넣을 것</CardTitle></CardHeader>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <label><span style={label}>문서 종류</span>
          <select className="ui-input" value={kind} disabled={fixed} onChange={(e) => onKind(e.target.value as DocKind)}>{DOC_KINDS.map((k) => <option key={k} value={k}>{DOC_LABEL[k]}</option>)}</select>
          <span style={{ display: 'block', marginTop: 4, ...sub }}>{HELP[kind]}</span>
        </label>
        {review ? (
          <div className="ui-cols-2" style={{ gap: 12 }}>
            <label><span style={label}>시작 달</span><input type="month" className="ui-input" value={from ?? ''} onChange={(e) => onChange({ from: e.target.value || null })} /></label>
            <label><span style={label}>끝 달</span><input type="month" className="ui-input" value={to ?? ''} onChange={(e) => onChange({ to: e.target.value || null })} /></label>
            <span style={{ gridColumn: '1 / -1', ...sub }}>{wrong ? '시작 달과 끝 달을 확인해 주세요.' : `이 기간의 업무 기록 ${inPeriod(logs, settings).length}건`}</span>
          </div>
        ) : (
          <>
            <label><span style={label}>공고에 맞추기</span>
              <select className="ui-input" value={settings.job_id ?? ''} onChange={(e) => {
                const next = jobs.find((j) => j.id === e.target.value) ?? null;
                onChange({ job_id: next?.id ?? null, project_ids: pickProjects(kind, career.projects, next) });
              }}>
                <option value="">맞추지 않음</option>
                {settings.job_id && !job && <option value={settings.job_id}>지금은 목록에 없는 공고</option>}
                {jobs.map((j) => <option key={j.id} value={j.id}>{j.marked ? '[관심] ' : ''}{j.company} — {j.title}</option>)}
              </select>
              <span style={{ display: 'block', marginTop: 4, ...sub }}>{job ? '공고가 바라는 기술이 나오는 프로젝트를 골라 두었습니다. AI를 쓰지 않고 단어로 비교합니다.' : jobs.length ? '공고를 고르면 맞는 프로젝트를 골라 줍니다.' : '채용에서 모은 공고가 있으면 고를 수 있습니다.'}</span>
              {lacking.length > 0 && <span style={{ display: 'block', marginTop: 4, ...sub }}>프로젝트에서 찾지 못한 필수 기술: {lacking.map((w) => w.name).join(', ')}</span>}
            </label>
            <fieldset style={{ margin: 0, padding: 0, border: 0, minWidth: 0 }}>
              <legend style={{ padding: 0, ...label }}>프로젝트 {ids.filter((id) => projects.some((p) => p.id === id)).length} / {projects.length}개
                <button type="button" className="ui-link" style={{ marginLeft: 8, fontSize: 12 }} onClick={() => onChange({ project_ids: projects.map((p) => p.id) })}>모두</button>
                <button type="button" className="ui-link" style={{ marginLeft: 8, fontSize: 12 }} onClick={() => onChange({ project_ids: [] })}>모두 빼기</button>
              </legend>
              <div style={{ maxHeight: 320, overflowY: 'auto' }}>
                {projects.map((p) => {
                  const words = ranks.find((r) => r.id === p.id)?.words;
                  return (
                    <label key={p.id} style={{ display: 'flex', gap: 8, padding: '4px 0', ...body }}>
                      <input type="checkbox" checked={ids.includes(p.id)} onChange={(e) => onChange({ project_ids: e.target.checked ? [...ids, p.id] : ids.filter((id) => id !== p.id) })} />
                      <span style={{ minWidth: 0 }}>{p.name}<span style={{ display: 'block', ...sub }}>{showPeriod(p.start_month, p.end_month, '진행 중')}{p.outcomes.length ? '' : ' · 성과 없음'}{words ? ` · 맞는 것: ${words.join(', ')}` : ''}</span></span>
                    </label>
                  );
                })}
                {!projects.length && <div style={sub}>이력에 프로젝트가 없습니다. 이력 탭에서 먼저 추가해 주세요.</div>}
              </div>
            </fieldset>
          </>
        )}
        <label><span style={label}>프로젝트 이름</span>
          <select className="ui-input" value={open ? 'open' : 'own'} onChange={(e) => onChange({ open: e.target.value === 'open' })}>
            <option value="open">공개용 이름 (밖에 낼 때)</option><option value="own">본래 이름 (사내용)</option>
          </select>
        </label>
        <div><button type="button" className={`ui-btn${again ? '' : ' ui-btn-primary'}`} disabled={review ? wrong : !ids.length} onClick={onDraft}>{again ? '초안 다시 만들기' : '초안 만들기'}</button></div>
      </div>
    </Card>
  );
}
