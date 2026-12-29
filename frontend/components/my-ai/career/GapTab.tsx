'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { getCareerGap } from '@/lib/api';
import { useLatest } from '@/hooks/useLatest';
import { SCOPE_LABEL, STATUS_LABEL, goalFrom, missingWords, showDemand, showHave, type CareerGap, type GapNeed, type GapScope } from '@/lib/my-ai/career-gap';
import { areaName, showLevel } from '@/lib/my-ai/career-skills';
import Card, { CardHeader, CardTitle, EmptyState, LoadError } from '@/components/Card';
import Button from '@/components/Button';
import { Loading, body, careerUrl, sub, useCareer } from './shared';

const Needs = ({ label, items }: { label: string; items: GapNeed[] }) => (
  <>
    {items.map((n) => (
      <div key={n.area} style={{ marginTop: 4, ...sub }}>
        {label} · {areaName(n.area)}{n.words.length > 0 && <>: <span style={{ color: 'var(--text)' }}>{n.words.join(', ')}</span></>}
        <span style={{ display: 'block', overflowWrap: 'anywhere' }}>“{n.quote}”</span>
      </div>
    ))}
  </>
);

/** 모아 둔 채용 공고의 요구를 내 역량 수준과 이력에 견준다. AI를 쓰지 않는다 */
export default function GapTab() {
  const { career, error, message, load, edit, dialog } = useCareer();
  const router = useRouter();
  const wanted = useSearchParams().get('scope') ?? undefined;
  const [gap, setGap] = useState<CareerGap | null>(null);
  const [failed, setFailed] = useState('');
  const begin = useLatest();
  const loadGap = useCallback(async () => {
    const isLatest = begin();
    try {
      const { data } = await getCareerGap(wanted);
      if (isLatest()) { setGap(data); setFailed(''); }
    } catch (e) { if (isLatest()) setFailed((e as Error).message); }
  }, [begin, wanted]);
  useEffect(() => { loadGap(); }, [loadGap]);

  if (error || failed) return <LoadError what="공고 비교를" message={error || failed} onRetry={() => { load(); loadGap(); }} />;
  if (!career || !gap) return <Loading />;
  const read = gap.total - gap.unread;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div>
        <div role="group" aria-label="견줄 공고" className="ui-page-actions" style={{ flexWrap: 'wrap' }}>
          {(Object.keys(SCOPE_LABEL) as GapScope[]).map((key) => (
            <Button key={key} size="sm" variant={gap.scope === key ? 'primary' : 'secondary'} aria-pressed={gap.scope === key} onClick={() => router.replace(careerUrl({ tab: 'gap', scope: key }))}>{SCOPE_LABEL[key]} {gap.counts[key]}</Button>
          ))}
          <span role="status" style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{message}</span>
        </div>
        <div style={{ marginTop: 4, ...sub }}>공고의 자격요건·담당업무·우대사항에서 기술 이름과 정해진 말을 찾아 내 이력과 견줍니다. AI를 쓰지 않으며, 다르게 적힌 요구는 놓칠 수 있습니다. 자격요건과 담당업무는 {showLevel(3)} 이상을 바란다고 봅니다.</div>
        {gap.unread > 0 && read > 0 && <div style={{ marginTop: 4, fontSize: 12, lineHeight: '18px', color: 'var(--warning)' }}>{gap.total}곳 중 {gap.unread}곳은 본문의 요구를 읽지 못해 뺐습니다.</div>}
      </div>

      {!read ? (
        <Card>
          <EmptyState icon="search" text={gap.total ? '아직 이 공고들의 요구를 읽지 않았습니다. 다음 수집(매일 아침 8시 10분) 뒤에 보이고, 채용 화면에서 바로 수집할 수도 있습니다.' : '견줄 공고가 없습니다. 채용 화면에서 마음에 드는 공고를 관심으로 표시해 보세요.'} />
          <div style={{ textAlign: 'center', fontSize: 13 }}><Link href="/my-ai/recruit" className="ui-link">채용으로 가기</Link></div>
        </Card>
      ) : (
        <>
          <Card>
            <CardHeader><CardTitle>공고 {read}곳이 바라는 역량</CardTitle><Link href={careerUrl({ tab: 'skills' })} className="ui-link" style={{ fontSize: 12 }}>내 역량 보기</Link></CardHeader>
            {gap.areas.filter((a) => a.status !== 'none').map((a) => {
              const goals = career.goals.filter((g) => g.area === a.area && g.status !== 'done');
              const missing = missingWords(a.words).length;
              return (
                <section key={a.area} aria-label={areaName(a.area)} style={{ padding: '12px 0', borderTop: '1px solid var(--border)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
                    <div style={{ minWidth: 0 }}>
                      <h2 style={{ margin: 0, fontSize: 14, lineHeight: '20px', fontWeight: 600 }}>{areaName(a.area)}</h2>
                      <div style={sub}>{showDemand(a)}</div>
                      <div style={{ fontSize: 13, lineHeight: '20px', color: a.status === 'short' ? 'var(--warning)' : 'var(--text-secondary)' }}>{a.level ? `내 수준 ${showLevel(a.level)} · ` : ''}{STATUS_LABEL[a.status]}{missing > 0 && ` · 기록에 없는 것 ${missing}개`}</div>
                    </div>
                    {(missing > 0 || a.status === 'short') && <Button size="sm" aria-label={`${areaName(a.area)} 목표 추가`} onClick={() => edit({ type: 'goals', values: goalFrom(a) })}>목표 추가</Button>}
                  </div>
                  <ul aria-label="공고에 나온 말" style={{ margin: '4px 0 0', paddingLeft: 18, ...body }}>
                    {a.words.map((w) => <li key={w.name}><span style={{ color: 'var(--text)', fontWeight: w.have ? 400 : 600 }}>{w.name}</span> {w.count}곳 — {showHave(w)}</li>)}
                  </ul>
                  {goals.length > 0 && <div style={{ marginTop: 4, ...sub }}>목표: {goals.map((g) => g.title).join(', ')}</div>}
                </section>
              );
            })}
            {gap.areas.every((a) => a.status === 'none') && <div style={sub}>이 공고들에서 여덟 영역에 드는 말을 찾지 못했습니다.</div>}
          </Card>
          <Card>
            <CardHeader><CardTitle>공고마다 부족한 것</CardTitle></CardHeader>
            {gap.jobs.map((j) => (
              <article key={j.id} aria-label={j.title} style={{ padding: '12px 0', borderTop: '1px solid var(--border)' }}>
                <a href={j.url} target="_blank" rel="noreferrer" className="ui-link" style={{ fontSize: 13, lineHeight: '20px', overflowWrap: 'anywhere' }}>{j.title}</a>
                <div style={sub}>{[j.company, j.mark === 'applied' ? '지원' : j.mark && '관심', j.closed ? '마감' : j.deadline ? `${j.deadline}까지` : '상시'].filter(Boolean).join(' · ')}</div>
                <Needs label="필수" items={j.need} />
                <Needs label="우대" items={j.prefer} />
                {!j.need.length && !j.prefer.length && <div style={{ marginTop: 4, ...sub }}>찾아낸 말은 모두 내 기록에 있습니다.</div>}
              </article>
            ))}
            {gap.more > 0 && <div style={sub}>{gap.more}곳이 더 있습니다. 부족한 것이 적은 순서로 {gap.jobs.length}곳만 보입니다.</div>}
          </Card>
        </>
      )}
      {dialog}
    </div>
  );
}
