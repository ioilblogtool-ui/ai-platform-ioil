'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { getContent, generateIdeas, getContentIdeas, selectContentIdea, type ContentIdea } from '@/lib/api';
import { copyText } from '@/lib/copy-text';
import Card, { CardHeader, CardTitle, EmptyState, LoadError } from '@/components/Card';
import Button from '@/components/Button';

export default function ContentIdeasPage() {
  const params = useParams();
  const id = params.id as string;

  const [content, setContent] = useState<any>(null);
  const [ideas, setIdeas] = useState<ContentIdea[]>([]);
  const [generating, setGenerating] = useState(false);
  const [selectingId, setSelectingId] = useState<string | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    loadData();
  }, [id]);

  async function loadData() {
    setLoadError('');
    try {
      const [contentData, ideasData] = await Promise.all([
        getContent(id),
        getContentIdeas(id),
      ]);
      setContent(contentData);
      setIdeas((ideasData || []).map(normalizeIdea));
    } catch (e: any) { setLoadError(e.message || '잠시 후 다시 시도하세요'); }
  }

  async function handleGenerate() {
    setGenerating(true);
    setSelected(null);

    try {
      const res = await generateIdeas(id);
      if (res.idea) {
        const nextIdea = normalizeIdea(res.idea);
        setIdeas(prev => [nextIdea, ...prev]);
        setSelected(0);
      } else {
        await loadData();
      }
    } catch (e: any) {
      alert(e.message);
    }

    setGenerating(false);
  }

  async function handleCopyIdea(idea: ContentIdea) {
    const title = idea.suggested_titles?.[0] || content?.title || 'Idea';
    const outline = idea.suggested_outline?.length
      ? `\n\nOutline\n${idea.suggested_outline.map((item, index) => `${index + 1}. ${item}`).join('\n')}`
      : '';
    const keywords = idea.seo_keywords?.length ? `\n\nKeywords: ${idea.seo_keywords.join(', ')}` : '';
    const text = `# ${title}\n\n${idea.result_summary || ''}${outline}${keywords}`;

    if (!await copyText(text)) return;
    setCopiedId(idea.id);
    setTimeout(() => setCopiedId(current => (current === idea.id ? null : current)), 1500);
  }

  async function handleUseForPlan(idea: ContentIdea) {
    setSelectingId(idea.id);
    try {
      const saved = normalizeIdea(await selectContentIdea(idea.id));
      setIdeas(prev => prev.map(item => ({
        ...item,
        is_selected: item.id === saved.id,
      })));
      setSelected(prev => {
        if (prev === null) return prev;
        const currentIdea = ideas[prev];
        return currentIdea?.id === idea.id ? prev : prev;
      });
    } catch (e: any) {
      alert(e.message);
    }
    setSelectingId(null);
  }

  const selectedIdea = selected !== null ? ideas[selected] : null;

  return (
    <div style={{ padding: '24px 32px 40px', display: 'flex', flexDirection: 'column', gap: 16 }}>
      <Card style={{ padding: '18px 20px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
          <div style={{ flex: 1, minWidth: 280 }}>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 6 }}>
              아이디어
            </div>
            <div style={{ fontSize: 16, color: 'var(--text)', fontWeight: 600, lineHeight: 1.5 }}>
              {content ? content.title : '아이디어를 불러오는 중'}
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 6 }}>
              {ideas.length > 0 ? `저장된 아이디어 ${ideas.length}개` : '콘텐츠 정보로 글의 방향을 만듭니다.'}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Button variant="secondary" size="sm" onClick={handleGenerate} disabled={generating}>
              {generating ? '생성 중' : ideas.length > 0 ? '다시 생성' : '아이디어 생성'}
            </Button>
          </div>
        </div>
      </Card>

      {ideas.length > 0 ? (
        <div className="ui-grid" style={{ '--cols': 'minmax(0, 1.15fr) minmax(320px, 0.85fr)', gap: 16, alignItems: 'start' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 12 }}>
            {ideas.map((idea, index) => {
              const isSelected = selected === index;
              const title = idea.suggested_titles?.[0] || `아이디어 ${ideas.length - index}`;

              return (
                <button
                  key={idea.id}
                  onClick={() => setSelected(isSelected ? null : index)}
                  style={{
                    textAlign: 'left',
                    padding: '16px 16px 14px',
                    borderRadius: 12,
                    cursor: 'pointer',
                    background: isSelected
                      ? 'var(--surface-raised)'
                      : 'var(--surface)',
                    border: isSelected
                      ? '1px solid var(--border-strong)'
                      : '1px solid var(--border)',
                    transition: 'all 0.16s ease',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8, marginBottom: 10 }}>
                    <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text)', lineHeight: 1.45 }}>
                      {title}
                    </div>
                    {typeof idea.score === 'number' && (
                      <div style={{
                        flexShrink: 0,
                        padding: '4px 8px',
                        borderRadius: 999,
                        background: 'var(--surface-raised)',
                        border: '1px solid var(--border)',
                        color: 'var(--text)',
                        fontSize: 12,
                        fontFamily: 'var(--font-mono)',
                      }}>
                        {idea.score}
                      </div>
                    )}
                  </div>

                  {idea.is_selected && (
                    <div style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      marginBottom: 10,
                      padding: '4px 8px',
                      borderRadius: 999,
                      background: 'color-mix(in srgb, var(--success) 12%, transparent)',
                      border: '1px solid color-mix(in srgb, var(--success) 35%, transparent)',
                      fontSize: 12,
                      color: 'var(--success)',
                    }}>
                      기획에 사용
                    </div>
                  )}

                  <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.65, minHeight: 80 }}>
                    {truncateText(idea.result_summary || '요약이 없습니다.', 170)}
                  </div>

                  {idea.seo_keywords && idea.seo_keywords.length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 12 }}>
                      {idea.seo_keywords.slice(0, 3).map((keyword, keywordIndex) => (
                        <span
                          key={`${idea.id}-${keywordIndex}`}
                          style={{
                            fontSize: 12,
                            color: 'var(--text-secondary)',
                            background: 'var(--surface-raised)',
                            border: '1px solid var(--border)',
                            borderRadius: 999,
                            padding: '3px 8px',
                          }}
                        >
                          {keyword}
                        </span>
                      ))}
                    </div>
                  )}

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 14 }}>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
                      {formatDate(idea.created_at)}
                    </div>
                      <div style={{ fontSize: 12, color: isSelected ? 'var(--text)' : 'var(--text-muted)' }}>
                      {idea.is_selected ? '기획에 사용' : isSelected ? '선택됨' : '자세히 보기'}
                      </div>
                  </div>
                </button>
              );
            })}
          </div>

          <Card style={{ padding: 0, overflow: 'hidden', position: 'sticky', top: 0 }}>
            {selectedIdea ? (
              <>
                <div style={{
                  padding: '18px 20px 16px',
                  borderBottom: '1px solid var(--border)',
                  background: 'var(--surface-raised)',
                }}>
                  <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
                    <div>
                      <div style={{ fontSize: 12, color: 'var(--text)', marginBottom: 6 }}>
                        아이디어 상세
                      </div>
                      <div style={{ fontSize: 20, color: 'var(--text)', fontWeight: 600, lineHeight: 1.45 }}>
                        {selectedIdea.suggested_titles?.[0] || 'Idea Detail'}
                      </div>
                    </div>
                    <button
                      onClick={() => handleCopyIdea(selectedIdea)}
                      style={{
                        flexShrink: 0,
                        fontSize: 12,
                        color: 'var(--text)',
                        background: 'var(--surface-raised)',
                        border: '1px solid var(--border)',
                        borderRadius: 8,
                        padding: '7px 12px',
                        cursor: 'pointer',
                      }}
                    >
                      {copiedId === selectedIdea.id ? '복사됨' : '복사'}
                    </button>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 12 }}>
                    <button
                      onClick={() => handleUseForPlan(selectedIdea)}
                      disabled={selectingId === selectedIdea.id || selectedIdea.is_selected}
                      style={{
                        fontSize: 12,
                        color: selectedIdea.is_selected ? 'var(--success)' : 'var(--text)',
                        background: selectedIdea.is_selected ? 'color-mix(in srgb, var(--success) 12%, transparent)' : 'var(--surface-raised)',
                        border: selectedIdea.is_selected ? '1px solid color-mix(in srgb, var(--success) 35%, transparent)' : '1px solid var(--border)',
                        borderRadius: 8,
                        padding: '7px 12px',
                        cursor: selectedIdea.is_selected ? 'default' : 'pointer',
                      }}
                    >
                      {selectedIdea.is_selected ? '기획에 선택됨' : selectingId === selectedIdea.id ? '저장 중' : '기획에 사용'}
                    </button>
                    <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      {selectedIdea.is_selected ? '기획을 만들 때 이 아이디어를 먼저 씁니다.' : '이 아이디어로 기획을 만들도록 저장합니다.'}
                    </span>
                  </div>
                </div>

                <div style={{ padding: '18px 20px 20px', display: 'flex', flexDirection: 'column', gap: 18 }}>
                  <Section title="요약" color="var(--text)">
                    <div style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.75 }}>
                      {selectedIdea.result_summary || '요약이 없습니다.'}
                    </div>
                  </Section>

                  {selectedIdea.suggested_titles && selectedIdea.suggested_titles.length > 0 && (
                    <Section title="추천 제목" color="var(--info)">
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                        {selectedIdea.suggested_titles.map((title, index) => (
                          <div key={index} style={{
                            fontSize: 12,
                            color: 'var(--text)',
                            lineHeight: 1.55,
                            padding: '10px 12px',
                            borderRadius: 8,
                            background: 'color-mix(in srgb, var(--info) 10%, transparent)',
                            border: '1px solid color-mix(in srgb, var(--info) 35%, transparent)',
                          }}>
                            {title}
                          </div>
                        ))}
                      </div>
                    </Section>
                  )}

                  {selectedIdea.suggested_outline && selectedIdea.suggested_outline.length > 0 && (
                    <Section title="목차" color="var(--text-secondary)">
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                        {selectedIdea.suggested_outline.map((item, index) => (
                          <div key={index} style={{ display: 'flex', gap: 10 }}>
                            <div style={{
                              width: 22,
                              height: 22,
                              borderRadius: 999,
                              flexShrink: 0,
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              fontSize: 12,
                              color: 'var(--text-secondary)',
                              background: 'var(--surface-raised)',
                              border: '1px solid var(--border-strong)',
                            }}>
                              {index + 1}
                            </div>
                            <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.6, paddingTop: 2 }}>
                              {item}
                            </div>
                          </div>
                        ))}
                      </div>
                    </Section>
                  )}

                  {selectedIdea.seo_keywords && selectedIdea.seo_keywords.length > 0 && (
                    <Section title="SEO 키워드" color="var(--success)">
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                        {selectedIdea.seo_keywords.map((keyword, index) => (
                          <span key={index} style={{
                            fontSize: 12,
                            color: 'var(--success)',
                            background: 'color-mix(in srgb, var(--success) 10%, transparent)',
                            border: '1px solid color-mix(in srgb, var(--success) 35%, transparent)',
                            borderRadius: 999,
                            padding: '5px 10px',
                          }}>
                            {keyword}
                          </span>
                        ))}
                      </div>
                    </Section>
                  )}

                  {(selectedIdea.strengths || selectedIdea.weaknesses) && (
                    <div className="ui-grid" style={{ '--cols': '1fr 1fr', gap: 12 }}>
                      <InsightCard title="강점" color="var(--success)" text={selectedIdea.strengths || 'None'} />
                      <InsightCard title="약점" color="var(--danger)" text={selectedIdea.weaknesses || 'None'} />
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div style={{ padding: '44px 24px' }}>
                <EmptyState icon="layers" text="아이디어를 선택하면 자세한 내용이 나옵니다." />
              </div>
            )}
          </Card>
        </div>
      ) : !generating && loadError ? (
        <Card><LoadError what="아이디어를" message={loadError} onRetry={loadData} /></Card>
      ) : !generating ? (
        <Card>
          <EmptyState icon="layers" text="아직 아이디어가 없습니다. 아이디어 생성을 눌러 주세요." />
        </Card>
      ) : (
        <Card>
          <div style={{ padding: '40px 0', textAlign: 'center' }}>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 16 }}>
              AI가 아이디어를 만들고 있습니다
            </div>
            <div style={{ display: 'flex', justifyContent: 'center', gap: 6 }}>
              {[0, 1, 2].map(index => (
                <div
                  key={index}
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: '50%',
                    background: 'var(--action)',
                    opacity: 0.5,
                    animation: `pulse 1.2s ${index * 0.4}s infinite`,
                  }}
                />
              ))}
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}

function Section({
  title,
  color,
  children,
}: {
  title: string;
  color: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <div style={{ fontSize: 12, color, marginBottom: 10 }}>
        {title}
      </div>
      {children}
    </div>
  );
}

function InsightCard({ title, color, text }: { title: string; color: string; text: string }) {
  return (
    <div style={{
      padding: '12px 14px',
      borderRadius: 12,
      background: `color-mix(in srgb, ${color} 10%, transparent)`,
      border: `1px solid color-mix(in srgb, ${color} 13%, transparent)`,
    }}>
      <div style={{ fontSize: 12, color, marginBottom: 6 }}>
        {title}
      </div>
      <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.7 }}>
        {text}
      </div>
    </div>
  );
}

function normalizeIdea(idea: any): ContentIdea {
  const parsed = parseEmbeddedIdeaPayload(idea);

  return {
    ...idea,
    suggested_titles: Array.isArray(parsed?.suggested_titles) ? parsed.suggested_titles : [],
    suggested_outline: Array.isArray(parsed?.suggested_outline) ? parsed.suggested_outline : [],
    seo_keywords: Array.isArray(parsed?.seo_keywords) ? parsed.seo_keywords : [],
    strengths: parsed?.strengths || null,
    weaknesses: parsed?.weaknesses || null,
    result_summary: parsed?.result_summary || null,
    score: typeof parsed?.score === 'number' ? parsed.score : null,
    is_selected: Boolean(idea?.is_selected),
    created_at: idea?.created_at || new Date().toISOString(),
  };
}

function parseEmbeddedIdeaPayload(idea: any) {
  const directPayload = {
    result_summary: idea?.result_summary,
    suggested_titles: idea?.suggested_titles,
    suggested_outline: idea?.suggested_outline,
    seo_keywords: idea?.seo_keywords,
    strengths: idea?.strengths,
    weaknesses: idea?.weaknesses,
    score: idea?.score,
  };

  if (
    directPayload.result_summary &&
    (Array.isArray(directPayload.suggested_titles) || Array.isArray(directPayload.suggested_outline))
  ) {
    return directPayload;
  }

  if (typeof idea?.result_summary !== 'string') {
    return directPayload;
  }

  const raw = idea.result_summary.trim();
  const fenced = raw.match(/^```json\s*([\s\S]*?)\s*```$/i);
  const candidate = fenced ? fenced[1] : raw;

  try {
    const parsed = JSON.parse(candidate);
    return {
      result_summary: parsed?.result_summary || directPayload.result_summary,
      suggested_titles: parsed?.suggested_titles || directPayload.suggested_titles,
      suggested_outline: parsed?.suggested_outline || directPayload.suggested_outline,
      seo_keywords: parsed?.seo_keywords || directPayload.seo_keywords,
      strengths: parsed?.strengths || directPayload.strengths,
      weaknesses: parsed?.weaknesses || directPayload.weaknesses,
      score: parsed?.score ?? directPayload.score,
    };
  } catch {
    return directPayload;
  }
}

function truncateText(value: string, limit: number) {
  if (value.length <= limit) return value;
  return `${value.slice(0, limit).trim()}...`;
}

function formatDate(value: string) {
  try {
    return new Date(value).toLocaleString('ko-KR');
  } catch {
    return value;
  }
}
