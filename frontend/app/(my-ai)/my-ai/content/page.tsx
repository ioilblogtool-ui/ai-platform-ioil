'use client';

import Link from 'next/link';
import Icon from '@/components/Icon';
import { useStudio } from '@/components/my-ai/content/StudioContext';
import { muted, panel } from '@/components/my-ai/content/StudioFrame';
import TopicRow from '@/components/my-ai/content/TopicRow';
import { CHANNEL_STATUS_LABEL, PLATFORM_LABEL, STAGE_LABEL, STATUS_LABEL, countBy, freshTopics, keptTopics, type TopicStatus } from '@/lib/my-ai/studio';

const time = (v: string) => new Date(v).toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const STATS: { status: TopicStatus; href: string }[] = [
  { status: 'new', href: '/my-ai/content/discovery' }, { status: 'waiting', href: '/my-ai/content/ideas?s=waiting' },
  { status: 'testing', href: '/my-ai/content/ideas?s=testing' }, { status: 'done', href: '/my-ai/content/ideas?s=done' },
];

export default function ContentDashboardPage() {
  const { brand, topics, patchTopic } = useStudio();
  if (!brand) return null;
  const counts = countBy(topics);
  const picks = freshTopics(topics).slice(0, 5);
  const testing = keptTopics(topics, 'testing');
  const failed = brand.source_results.filter((r) => r.error);

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <section aria-label="브랜드" style={{ ...panel, padding: 20 }}>
        <div className="ui-head" style={{ display: 'flex', justifyContent: 'space-between', gap: 16 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 16, lineHeight: '24px', fontWeight: 600 }}>{brand.name} <span style={{ ...muted, fontWeight: 400 }}>{STAGE_LABEL[brand.stage]}</span></h2>
            {brand.tagline && <p style={{ margin: '2px 0 0', color: 'var(--text-secondary)' }}>{brand.tagline}</p>}
          </div>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            {brand.colors.map((c) => <span key={c} role="img" aria-label={`브랜드 색 ${c}`} title={c} style={{ width: 20, height: 20, borderRadius: 4, background: c, border: '1px solid var(--border)' }} />)}
          </div>
        </div>
        {brand.channels.length > 0 && (
          <ul style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 16px', margin: '12px 0 0', padding: 0, listStyle: 'none', fontSize: 13 }}>
            {brand.channels.map((c, i) => (
              <li key={i}>
                {c.url ? <a href={c.url} target="_blank" rel="noopener noreferrer">{PLATFORM_LABEL[c.platform]}</a> : PLATFORM_LABEL[c.platform]}
                <span style={{ color: 'var(--text-muted)' }}> {[c.name, CHANNEL_STATUS_LABEL[c.status]].filter(Boolean).join(' · ')}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="ui-grid ui-grid-2" style={{ '--cols': 'repeat(4, minmax(0, 1fr))', gap: 12 } as React.CSSProperties}>
        {STATS.map(({ status, href }) => (
          <Link key={status} href={href} className="ui-card-link" style={{ padding: 16 }}>
            <span style={{ ...muted, display: 'block' }}>{STATUS_LABEL[status]}</span>
            <strong style={{ fontSize: 24, lineHeight: '32px', fontWeight: 600 }}>{counts[status]}</strong>
          </Link>
        ))}
      </div>

      <section style={panel}>
        <Head title="점수 높은 새 소재" href="/my-ai/content/discovery" />
        <ul style={list}>
          {picks.map((t) => (
            <TopicRow key={t.id} topic={t}>
              <button type="button" className="ui-btn ui-btn-sm" onClick={() => patchTopic(t, { status: 'waiting' })} aria-label={`소재함에 담기: ${t.title}`}><Icon name="plus" /> 담기</button>
            </TopicRow>
          ))}
        </ul>
        {picks.length === 0 && <p style={empty}>{brand.last_success_at ? '새로 고를 소재가 없습니다.' : '아직 모은 소재가 없습니다. 위의 [지금 모으기]를 눌러 주세요.'}</p>}
      </section>

      <section style={panel}>
        <Head title="실험 중인 소재" href="/my-ai/content/ideas?s=testing" />
        <ul style={list}>{testing.map((t) => <TopicRow key={t.id} topic={t} below={t.plan && <p style={{ margin: '4px 0 0', fontSize: 13 }}>{t.plan}</p>} />)}</ul>
        {testing.length === 0 && <p style={empty}>소재함에서 상태를 &lsquo;실험 중&rsquo;으로 바꾸면 여기에 보입니다.</p>}
      </section>

      <p style={{ ...muted, margin: 0 }}>
        마지막 수집 {brand.last_success_at ? time(brand.last_success_at) : '없음'} · {brand.auto_collect ? '매일 07:50에 자동으로 모읍니다' : '자동 수집 꺼짐'}
        {failed.length > 0 && <span style={{ color: 'var(--warning)' }}> · 읽지 못한 곳: {failed.map((r) => `${r.name} (${r.error})`).join(', ')}</span>}
      </p>
    </div>
  );
}

function Head({ title, href }: { title: string; href: string }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 16px', borderBottom: '1px solid var(--border)' }}>
      <h2 style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>{title}</h2>
      <Link href={href} className="ui-link" aria-label={`${title} 모두 보기`}>모두 보기</Link>
    </div>
  );
}
const list: React.CSSProperties = { listStyle: 'none', margin: 0, padding: 0 };
const empty: React.CSSProperties = { margin: 0, padding: '24px 16px', textAlign: 'center', fontSize: 13, color: 'var(--text-muted)' };
