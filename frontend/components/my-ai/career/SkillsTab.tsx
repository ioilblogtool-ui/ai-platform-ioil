'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { getModuleRecords, suggestCareerSkills, type ModuleRecord } from '@/lib/api';
import type { LogData } from '@/lib/my-ai/career-log';
import { EVIDENCE_LABEL, LEVELS, matrix, showLevel, type SkillSuggestion } from '@/lib/my-ai/career-skills';
import Card, { CardHeader, CardTitle, LoadError } from '@/components/Card';
import Button from '@/components/Button';
import { Loading, body, careerUrl, sub, useCareer } from './shared';

/** 다섯 칸 눈금. 채운 칸이 지금 수준, 테두리만 있는 칸이 목표까지 남은 수준이다 */
const Scale = ({ level, target }: { level: number | null; target: number | null }) => (
  <span aria-hidden="true" style={{ display: 'flex', gap: 3 }}>
    {LEVELS.map((name, i) => (
      <span key={name} style={{ flex: 1, maxWidth: 40, height: 8, borderRadius: 2, boxSizing: 'border-box', background: i < (level ?? 0) ? 'var(--text-secondary)' : 'var(--border)', border: i >= (level ?? 0) && i < (target ?? 0) ? '1px solid var(--text-secondary)' : undefined }} />
    ))}
  </span>
);

/** 아키텍트 역량 매트릭스. AI는 추천만 하고, 저장은 사람이 확인한 값으로만 한다 */
export default function SkillsTab() {
  const { career, error, message, load, edit, dialog } = useCareer();
  const [logs, setLogs] = useState<ModuleRecord[] | null>(null);
  const [suggested, setSuggested] = useState<SkillSuggestion[] | null>(null);
  const [asking, setAsking] = useState(false);
  const [failed, setFailed] = useState('');
  useEffect(() => {
    let live = true;
    getModuleRecords('career').then(({ data }) => { if (live) setLogs(data ?? []); }, () => { /* 건수만 보이지 않는다 */ });
    return () => { live = false; };
  }, []);

  if (error) return <LoadError what="역량을" message={error} onRetry={load} />;
  if (!career) return <Loading />;

  async function ask() {
    setAsking(true); setFailed('');
    try { setSuggested((await suggestCareerSkills()).data); } catch (e) { setFailed((e as Error).message); }
    setAsking(false);
  }
  const text = (n: number | null) => (n ? String(n) : '');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div>
        <div className="ui-page-actions" style={{ flexWrap: 'wrap' }}>
          <Button variant="primary" disabled={asking} aria-busy={asking} onClick={ask}>{asking ? '추천 받는 중' : suggested ? 'AI 추천 다시 받기' : 'AI 추천 받기'}</Button>
          <span role="status" style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{asking ? '1분까지 걸릴 수 있습니다.' : message}</span>
        </div>
        <div style={{ marginTop: 4, ...sub }}>누르면 프로젝트(역할·기술·한 일·성과·의사결정·문제 해결), 정리한 업무 기록, 자격증, 과목별 공부 시간을 AI로 보냅니다. 회사 이름, 공개용이 아닌 프로젝트 이름, 연봉, 근거·회고·면접 준비는 보내지 않습니다. 글 안에 직접 적은 이름은 그대로 갑니다.</div>
        {failed && <div role="alert" style={{ marginTop: 8, fontSize: 13, color: 'var(--danger)' }}>{failed}</div>}
      </div>

      <Card>
        <CardHeader><CardTitle>아키텍트 역량</CardTitle></CardHeader>
        <div style={sub}>{LEVELS.map((name, i) => `L${i + 1} ${name}`).join(' · ')}</div>
        {matrix(career.skills).map((r) => {
          const s = suggested?.find((x) => x.area === r.area);
          const count = logs?.filter((l) => (l.data as LogData).areas?.includes(r.area)).length;
          const goals = career.goals.filter((g) => g.area === r.area && g.status !== 'done');
          return (
            <section key={r.area} aria-label={r.name} style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid var(--border)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
                <div style={{ minWidth: 0 }}>
                  <h2 style={{ margin: 0, fontSize: 14, lineHeight: '20px', fontWeight: 600 }}>{r.name}</h2>
                  <div style={sub}>{r.details}</div>
                </div>
                <Button size="sm" aria-label={`${r.name} 고치기`} onClick={() => edit({ type: 'skills', area: r.area, values: { level: text(r.level), target: text(r.target), note: r.note } })}>{r.level || r.target ? '고치기' : '정하기'}</Button>
              </div>
              <div className="ui-cols-2" style={{ gap: '4px 16px', alignItems: 'center', marginTop: 8 }}>
                <Scale level={r.level} target={r.target} />
                <div style={{ fontSize: 13, lineHeight: '20px' }}>{r.level ? `지금 ${showLevel(r.level)}` : '지금 수준을 정하지 않음'}{r.target && ` · 목표 L${r.target}`}{r.gap > 0 && ` (${r.gap}단계 남음)`}</div>
              </div>
              {r.note && <div style={{ marginTop: 4, whiteSpace: 'pre-wrap', ...body }}>{r.note}</div>}
              {(!!count || goals.length > 0) && <div style={{ marginTop: 4, ...sub }}>{[!!count && `관련 업무 기록 ${count}건`, goals.length > 0 && `목표: ${goals.map((g) => g.title).join(', ')}`].filter(Boolean).join(' · ')}</div>}
              {s && (
                <div role="group" aria-label={`${r.name} AI 추천`} style={{ marginTop: 8, padding: 12, borderRadius: 8, background: 'var(--surface-raised)' }}>
                  <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <strong style={{ fontSize: 13, fontWeight: 600 }}>AI 추천: {s.level ? showLevel(s.level) : '근거를 찾지 못했습니다'}{s.level && s.level === r.level ? ' (지금과 같음)' : ''}</strong>
                    {s.level && s.level !== r.level && <Button size="sm" aria-label={`${r.name} 추천 확인하고 저장`} onClick={() => edit({ type: 'skills', area: r.area, values: { level: text(s.level), target: text(r.target), note: r.note || s.reason } })}>확인하고 저장</Button>}
                  </div>
                  {s.reason && <div style={{ marginTop: 4, ...body }}>{s.reason}</div>}
                  {s.unsupported.length > 0 && <div style={{ marginTop: 4, fontSize: 12, lineHeight: '18px', color: 'var(--warning)' }}>기록에 없는 숫자가 들어 있습니다: {s.unsupported.join(', ')}</div>}
                  {s.evidence.length > 0 && (
                    <ul aria-label="근거" style={{ margin: '4px 0 0', paddingLeft: 18, ...sub }}>
                      {s.evidence.map((e, i) => <li key={i}>{EVIDENCE_LABEL[e.kind]}: {e.kind === 'project' ? <Link className="ui-link" href={careerUrl({ tab: 'projects', project: e.id! })}>{e.name}</Link> : e.name}</li>)}
                    </ul>
                  )}
                  {s.next && <div style={{ marginTop: 4, ...sub }}>다음 단계: {s.next}</div>}
                </div>
              )}
            </section>
          );
        })}
      </Card>
      {dialog}
    </div>
  );
}
