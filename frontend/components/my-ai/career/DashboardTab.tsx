'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { getModuleRecords, type ModuleRecord } from '@/lib/api';
import { localDateString } from '@/lib/date';
import { GOAL_LABEL, countMonths, coverage, gaps, isLate, mainTechs, showHours, showMonth, showMonths, showPeriod, sortGoals, studyOf, timeline } from '@/lib/my-ai/career';
import { areaName, behind, matrix, showLevel } from '@/lib/my-ai/career-skills';
import type { LogData } from '@/lib/my-ai/career-log';
import Card, { CardHeader, CardTitle, EmptyState, LoadError } from '@/components/Card';
import Button from '@/components/Button';
import Icon from '@/components/Icon';
import { Loading, body, careerUrl, sub, useCareer } from './shared';

/** 경력 요약, 성장 과정, 목표, 채울 것, 최근 업무를 한 화면에 */
export default function DashboardTab() {
  const { career, error, message, load, edit, dialog } = useCareer();
  const [logs, setLogs] = useState<ModuleRecord[] | null | 'failed'>(null);
  useEffect(() => {
    let live = true;
    getModuleRecords('career').then(({ data }) => { if (live) setLogs(data ?? []); }, () => { if (live) setLogs('failed'); });
    return () => { live = false; };
  }, []);

  if (error) return <LoadError what="커리어를" message={error} onRetry={load} />;
  if (!career) return <Loading />;

  const today = localDateString();
  const items = timeline(career);
  const { profile, projects } = career;
  const current = items.find((t) => !t.employment.end_month)?.employment;
  const goals = sortGoals(career.goals);
  const checks = coverage(projects);
  const outcomes = checks.find((c) => c.key === 'outcomes')!.done;
  const notes = gaps(career);
  const short = behind(career.skills);
  const rated = matrix(career.skills).filter((r) => r.level).length;
  const stats: [string, string, string][] = [
    ['전체 경력', items.length ? showMonths(countMonths(career.employments, today)) : '—', '달 단위로 셈 (참고용)'],
    ['지금', current?.company ?? '—', current ? [current.department, current.position, current.job].filter(Boolean).join(' · ') : '재직 중인 회사가 없습니다'],
    ['프로젝트', `${projects.length}개`, `회사 ${items.length}곳`],
    ['성과 기록', `${outcomes}/${projects.length}`, projects.length > outcomes ? `${projects.length - outcomes}개는 성과가 비어 있음` : projects.length ? '모두 적음' : '아직 없음'],
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <Card>
        <CardHeader><CardTitle>프로필</CardTitle><Button size="sm" aria-label="프로필 고치기" onClick={() => edit({ type: 'profile' })}>고치기</Button></CardHeader>
        <div style={{ ...body, fontSize: 14, color: 'var(--text)' }}>{profile.headline || '한 줄 소개를 적어 주세요.'}</div>
        {profile.stages.length > 0 && (
          <ol aria-label="커리어 경로" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, margin: '12px 0 0', padding: 0, listStyle: 'none' }}>
            {profile.stages.map((s, i) => (
              <li key={`${s}-${i}`} aria-current={s === profile.stage ? 'step' : undefined} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, lineHeight: '20px', color: s === profile.stage ? 'var(--text)' : 'var(--text-muted)', fontWeight: s === profile.stage ? 600 : 400 }}>
                {i > 0 && <Icon name="arrow-right" size={14} color="var(--text-muted)" />}{s}{s === profile.stage && ' (지금)'}
              </li>
            ))}
          </ol>
        )}
        {profile.goal && <div style={{ marginTop: 8, whiteSpace: 'pre-wrap', ...body }}>{profile.goal}</div>}
        <span role="status" style={sub}>{message}</span>
      </Card>

      <div className="ui-cols-4" style={{ gap: 12 }}>
        {stats.map(([label, value, note]) => (
          <Card key={label} style={{ padding: 16 }}>
            <div style={sub}>{label}</div>
            <div style={{ fontSize: 18, lineHeight: '28px', fontWeight: 600, overflowWrap: 'anywhere' }}>{value}</div>
            <div style={sub}>{note}</div>
          </Card>
        ))}
      </div>

      <div className="ui-cols-2" style={{ gap: 16, alignItems: 'start' }}>
        <Card>
          <section aria-label="성장 과정">
            <CardHeader><CardTitle>성장 과정</CardTitle><Link href={careerUrl({ tab: 'history' })} className="ui-link" style={{ fontSize: 12 }}>이력 보기</Link></CardHeader>
            {!items.length && <EmptyState icon="briefcase" text="아직 이력이 없습니다. 이력 탭에서 이력서를 가져오거나 회사부터 추가해 주세요." />}
            {items.map(({ employment: e, projects: own }) => (
              <div key={e.id} style={{ padding: '10px 0', borderTop: '1px solid var(--border)' }}>
                <div style={{ fontSize: 13, lineHeight: '20px', fontWeight: 600, overflowWrap: 'anywhere' }}>{e.company}</div>
                <div style={sub}>{[showPeriod(e.start_month, e.end_month, '재직 중'), showMonths(countMonths([e], today)), e.position, e.job].filter(Boolean).join(' · ')}</div>
                {own.length > 0 && <Link href={careerUrl({ tab: 'projects', company: e.id })} className="ui-link" style={{ fontSize: 12, lineHeight: '18px' }}>프로젝트 {own.length}개</Link>}
                {own.length > 0 && <div style={body}>{mainTechs(own).join(', ')}</div>}
              </div>
            ))}
          </section>
        </Card>

        <Card>
          <section aria-label="목표">
            <CardHeader><CardTitle>목표</CardTitle><Button size="sm" onClick={() => edit({ type: 'goals' })}>목표 추가</Button></CardHeader>
            {!goals.length && <EmptyState icon="target" text="자격증, 맡고 싶은 역할처럼 이루고 싶은 것을 기한과 함께 적어 두세요." />}
            {goals.map((g) => { const s = studyOf(g, career.study); return (
              <div key={g.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '10px 0', borderTop: '1px solid var(--border)' }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 13, lineHeight: '20px', overflowWrap: 'anywhere' }}>{g.title}</div>
                  <div style={sub}>{[g.due_month ? `${showMonth(g.due_month)}까지` : '중장기', GOAL_LABEL[g.status], g.note].filter(Boolean).join(' · ')}{isLate(g, today) && <span style={{ color: 'var(--warning)' }}> · 기한 지남</span>}</div>
                  {g.area && <div style={sub}>키울 역량: {areaName(g.area)}</div>}
                  {s && (
                    <div style={sub}>
                      <Link href="/my-ai/learning" className="ui-link">{g.subject} 학습</Link> {showHours(s.minutes)}{g.study_hours && ` / ${g.study_hours}시간 (공부 시간 기준 ${s.percent}%)`}{s.last ? ` · 마지막 ${s.last}` : ' · 아직 학습 기록이 없습니다'}
                    </div>
                  )}
                </div>
                <Button size="sm" aria-label={`${g.title} 고치기`} onClick={() => edit({ type: 'goals', item: g })}>고치기</Button>
              </div>
            ); })}
          </section>
        </Card>
      </div>

      <div className="ui-cols-2" style={{ gap: 16, alignItems: 'start' }}>
        <Card>
          <section aria-label="프로젝트 기록 현황">
            <CardHeader><CardTitle>프로젝트 기록 현황</CardTitle></CardHeader>
            {!projects.length && <div style={sub}>프로젝트를 추가하면 무엇이 비었는지 보여 드립니다.</div>}
            {projects.length > 0 && checks.map((c) => (
              <div key={c.key} style={{ display: 'grid', gridTemplateColumns: '84px minmax(0, 1fr) 48px 72px', alignItems: 'center', gap: 8, minHeight: 32, fontSize: 13 }}>
                <span>{c.label}</span>
                <span aria-hidden="true" style={{ height: 6, borderRadius: 3, background: 'var(--border)', overflow: 'hidden' }}><span style={{ display: 'block', height: '100%', width: `${(c.done / c.total) * 100}%`, background: 'var(--text-secondary)' }} /></span>
                <span style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{c.done}/{c.total}</span>
                {c.done < c.total ? <Link href={careerUrl({ tab: 'projects', missing: c.key })} className="ui-link" aria-label={`${c.label} 빈 프로젝트 ${c.total - c.done}개 보기`} style={{ fontSize: 12 }}>빈 것 {c.total - c.done}개</Link> : <span style={sub}>모두 적음</span>}
              </div>
            ))}
            {notes.length > 0 && <ul style={{ margin: '12px 0 0', paddingLeft: 18, ...body }}>{notes.map((t) => <li key={t}>{t}</li>)}</ul>}
          </section>
        </Card>

        <Card>
          <section aria-label="최근 업무 기록">
            <CardHeader><CardTitle>최근 업무 기록</CardTitle><Link href={careerUrl({ tab: 'records' })} className="ui-link" style={{ fontSize: 12 }}>기록하기</Link></CardHeader>
            {logs === 'failed' && <div role="alert" style={{ fontSize: 13, color: 'var(--danger)' }}>업무 기록을 불러오지 못했습니다.</div>}
            {logs === null && <div style={sub}>불러오는 중</div>}
            {Array.isArray(logs) && !logs.length && <div style={sub}>오늘 한 일을 1~3줄로 적어 보세요.</div>}
            {Array.isArray(logs) && logs.slice(0, 5).map((r) => (
              <div key={r.id} style={{ padding: '8px 0', borderTop: '1px solid var(--border)' }}>
                <div style={{ fontSize: 13, lineHeight: '20px', overflowWrap: 'anywhere' }}>{(r.data as LogData).title || '제목 없는 기록'}</div>
                <div style={sub}>{[r.recorded_at, r.record_type].filter(Boolean).join(' · ')}</div>
              </div>
            ))}
          </section>
        </Card>
      </div>
      <Card>
        <section aria-label="역량">
          <CardHeader><CardTitle>역량</CardTitle><Link href={careerUrl({ tab: 'skills' })} className="ui-link" style={{ fontSize: 12 }}>역량 보기</Link></CardHeader>
          {!rated && <div style={sub}>역량 탭에서 여덟 영역의 지금 수준과 목표를 정하면, 목표보다 낮은 영역을 여기에 보여 드립니다.</div>}
          {rated > 0 && !short.length && <div style={sub}>{rated}개 영역의 수준을 정했습니다. 목표보다 낮은 영역이 없습니다.</div>}
          {short.slice(0, 3).map((r) => (
            <div key={r.area} style={{ padding: '8px 0', borderTop: '1px solid var(--border)' }}>
              <div style={{ fontSize: 13, lineHeight: '20px' }}>{r.name}</div>
              <div style={sub}>지금 {showLevel(r.level)} · 목표 {showLevel(r.target)}</div>
            </div>
          ))}
          {short.length > 3 && <div style={sub}>목표보다 낮은 영역이 {short.length - 3}개 더 있습니다.</div>}
        </section>
      </Card>
      {dialog}
    </div>
  );
}
