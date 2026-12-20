'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createContent, generateIdeas, checkSimilarity } from '@/lib/api';
import PageHeader from '@/components/PageHeader';
import Card, { CardTitle } from '@/components/Card';
import Button from '@/components/Button';
import Icon from '@/components/Icon';

const STEPS = ['기본 정보', '아이디어 입력', 'AI 생성', '결과 선택'];
const CATEGORIES = ['연봉/임금', '투자/ETF', '부동산', '세금/절세', '노후/연금', '육아/교육', '보험', '자동차', '생활비', '기타'];
const PRIORITIES = [
  { value: 2, label: '높음', color: 'var(--danger)' },
  { value: 1, label: '보통', color: 'var(--warning)' },
  { value: 0, label: '낮음', color: 'var(--success)' },
];

type SimilarityResult = {
  score: number;
  level: 'ok' | 'warn' | 'block';
  reason: string;
  similar_item: { id: string; title: string; content_type: string; status: string } | null;
};

export default function NewContentPage() {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [saving, setSaving] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [checking, setChecking] = useState(false);
  const [generatedIdea, setGeneratedIdea] = useState<any>(null);
  const [createdId, setCreatedId] = useState<string | null>(null);
  const [similarityResult, setSimilarityResult] = useState<SimilarityResult | null>(null);

  const [form, setForm] = useState({
    title: '',
    content_type: 'report' as 'report' | 'calculator',
    category: '',
    seo_keyword: '',
    priority: 1,
    raw_idea: '',
    target_repo: '',
    target_path: '',
    notes: '',
  });

  const set = (k: string, v: any) => {
    setForm(f => ({ ...f, [k]: v }));
    // 제목/키워드 변경 시 유사도 결과 초기화
    if (k === 'title' || k === 'seo_keyword') setSimilarityResult(null);
  };

  async function handleNextStep() {
    setChecking(true);
    setSimilarityResult(null);
    try {
      const result = await checkSimilarity({
        title: form.title,
        seo_keyword: form.seo_keyword,
        content_type: form.content_type,
      });
      if (result.level === 'ok') {
        setStep(1);
      } else {
        setSimilarityResult(result);
      }
    } catch {
      // 체크 실패 시 그냥 통과
      setStep(1);
    }
    setChecking(false);
  }

  async function handleCreate() {
    setSaving(true);
    try {
      const content = await createContent(form);
      setCreatedId(content.id);
      setStep(2);
    } catch (e: any) {
      alert(e.message);
    }
    setSaving(false);
  }

  async function handleGenerate() {
    if (!createdId) return;
    setGenerating(true);
    try {
      const res = await generateIdeas(createdId);
      setGeneratedIdea(res.idea);
      setStep(3);
    } catch (e: any) {
      alert(e.message);
    }
    setGenerating(false);
  }

  function handleDone() {
    if (createdId) router.push(`/contents/${createdId}/overview`);
  }

  const step1Valid = form.title.trim() && form.content_type && form.category;
  const step2Valid = form.raw_idea.trim().length > 10;

  return (
    <>
      <PageHeader
        title="새 콘텐츠"
        breadcrumbs={[{ label: '콘텐츠', href: '/contents' }]}
      />

      <main style={{ flex: 1, overflow: 'auto', padding: '28px' }}>
        <div style={{ maxWidth: 720, margin: '0 auto' }}>

          {/* Step Indicator */}
          <div style={{ display: 'flex', alignItems: 'center', marginBottom: 32 }}>
            {STEPS.map((s, i) => (
              <div key={s} style={{ display: 'flex', alignItems: 'center', flex: i < STEPS.length - 1 ? 1 : 'none' }}>
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
                  <div style={{
                    width: 28, height: 28, borderRadius: '50%', flexShrink: 0,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    fontSize: 12, fontWeight: 600,
                    background: i < step ? 'color-mix(in srgb, var(--success) 13%, transparent)' : i === step ? 'var(--action)' : 'var(--surface-raised)',
                    color: i < step ? 'var(--success)' : i === step ? 'var(--on-action)' : 'var(--text-muted)',
                    border: i < step ? '1px solid color-mix(in srgb, var(--success) 35%, transparent)' : i === step ? 'none' : '1px solid var(--border)',
                  }}>
                    {i < step ? <Icon name="check" /> : i + 1}
                  </div>
                  <span style={{ fontSize: 12, color: i === step ? 'var(--text)' : i < step ? 'var(--success)' : 'var(--text-muted)', whiteSpace: 'nowrap' }}>{s}</span>
                </div>
                {i < STEPS.length - 1 && (
                  <div style={{ flex: 1, height: 1, margin: '0 8px', marginBottom: 20, background: i < step ? 'color-mix(in srgb, var(--success) 16%, transparent)' : 'var(--surface-raised)' }} />
                )}
              </div>
            ))}
          </div>

          {/* Step 1: Basic Info */}
          {step === 0 && (
            <Card>
              <CardTitle>기본 정보</CardTitle>
              <div style={{ marginTop: 20, display: 'flex', flexDirection: 'column', gap: 16 }}>

                <Field label="제목 *">
                  <input value={form.title} onChange={e => set('title', e.target.value)}
                    placeholder="콘텐츠 제목을 입력하세요" style={inputStyle} />
                </Field>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
                  <Field label="타입 *">
                    <div style={{ display: 'flex', gap: 8 }}>
                      {(['report', 'calculator'] as const).map(t => (
                        <button key={t} onClick={() => set('content_type', t)} style={{
                          flex: 1, padding: '8px', borderRadius: 8, cursor: 'pointer',
                          border: form.content_type === t ? '1px solid var(--text)' : '1px solid var(--border)',
                          background: form.content_type === t ? 'var(--surface-raised)' : 'var(--surface)',
                          color: form.content_type === t ? 'var(--text)' : 'var(--text-muted)',
                          fontSize: 12, fontWeight: form.content_type === t ? 500 : 400,
                        }}>{t === 'report' ? '리포트' : '계산기'}</button>
                      ))}
                    </div>
                  </Field>

                  <Field label="우선순위">
                    <div style={{ display: 'flex', gap: 6 }}>
                      {PRIORITIES.map(p => (
                        <button key={p.value} onClick={() => set('priority', p.value)} style={{
                          flex: 1, padding: '7px 4px', borderRadius: 8, cursor: 'pointer', fontSize: 12,
                          border: form.priority === p.value ? '1px solid var(--text)' : '1px solid var(--border)',
                          background: form.priority === p.value ? 'var(--surface-raised)' : 'var(--surface)',
                          color: form.priority === p.value ? 'var(--text)' : 'var(--text-muted)',
                        }}>{p.label}</button>
                      ))}
                    </div>
                  </Field>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
                  <Field label="카테고리 *">
                    <select value={form.category} onChange={e => set('category', e.target.value)} style={{ ...inputStyle, cursor: 'pointer' }}>
                      <option value="">선택하세요</option>
                      {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </Field>

                  <Field label="SEO 키워드">
                    <input value={form.seo_keyword} onChange={e => set('seo_keyword', e.target.value)}
                      placeholder="예: 연봉 실수령액 계산기" style={inputStyle} />
                  </Field>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
                  <Field label="대상 저장소">
                    <input value={form.target_repo} onChange={e => set('target_repo', e.target.value)}
                      placeholder="예: blog-tool" style={inputStyle} />
                  </Field>
                  <Field label="대상 경로">
                    <input value={form.target_path} onChange={e => set('target_path', e.target.value)}
                      placeholder="예: /reports/etf" style={inputStyle} />
                  </Field>
                </div>

                {/* 유사도 체크 결과 */}
                {similarityResult && similarityResult.level !== 'ok' && (
                  <SimilarityBanner result={similarityResult} onForce={() => setStep(1)} />
                )}

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
                  <Button variant="ghost" onClick={() => router.push('/contents')}>취소</Button>
                  <Button
                    variant="primary"
                    onClick={handleNextStep}
                    disabled={!step1Valid || checking}
                    style={{ opacity: step1Valid ? 1 : 0.4, minWidth: 100 }}
                  >
                    {checking ? (
                      <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span style={{ width: 10, height: 10, border: '2px solid var(--border)', borderTopColor: 'transparent', borderRadius: '50%', display: 'inline-block', animation: 'spin 0.8s linear infinite' }} />
                        검사 중...
                      </span>
                    ) : <>다음 <Icon name="arrow-right" /></>}
                  </Button>
                </div>
              </div>
            </Card>
          )}

          {/* Step 2: Idea Input */}
          {step === 1 && (
            <Card>
              <CardTitle>아이디어 입력</CardTitle>
              <div style={{ marginTop: 4, fontSize: 12, color: 'var(--text-muted)' }}>콘텐츠 아이디어를 자유롭게 입력하세요. AI가 이를 구체화합니다.</div>
              <div style={{ marginTop: 20, display: 'flex', flexDirection: 'column', gap: 16 }}>

                <Field label="아이디어 원문 *">
                  <textarea
                    value={form.raw_idea}
                    onChange={e => set('raw_idea', e.target.value)}
                    placeholder={`예:\n미국/한국 반도체 ETF 벨류체인 연계 리포트\n- TSMC, 삼성, SK하이닉스 밸류체인 비교\n- 국내외 ETF 종목 상세 분석\n- 투자 시나리오별 수익률 계산`}
                    rows={8}
                    style={{ ...inputStyle, resize: 'vertical', lineHeight: 1.6 }}
                  />
                  <div style={{ fontSize: 12, color: form.raw_idea.length > 10 ? 'var(--success)' : 'var(--text-muted)', textAlign: 'right', marginTop: 4 }}>
                    {form.raw_idea.length}자
                  </div>
                </Field>

                <Field label="메모 / 참고 링크">
                  <input value={form.notes} onChange={e => set('notes', e.target.value)}
                    placeholder="참고할 링크나 메모" style={inputStyle} />
                </Field>

                <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 8 }}>
                  <Button variant="ghost" onClick={() => setStep(0)}><Icon name="arrow-left" /> 이전</Button>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <Button variant="secondary" onClick={handleCreate} disabled={!step2Valid || saving} style={{ opacity: step2Valid ? 1 : 0.4 }}>
                      {saving ? '저장 중...' : '저장만 하기'}
                    </Button>
                    <Button variant="primary" onClick={async () => { await handleCreate(); }} disabled={!step2Valid || saving} style={{ opacity: step2Valid ? 1 : 0.4 }}>
                      {saving ? '저장 중...' : <>AI 생성하기 <Icon name="arrow-right" /></>}
                    </Button>
                  </div>
                </div>
              </div>
            </Card>
          )}

          {/* Step 3: Generate */}
          {step === 2 && (
            <Card>
              <CardTitle>AI 아이디어 생성</CardTitle>
              <div style={{ marginTop: 4, fontSize: 12, color: 'var(--text-muted)' }}>Claude가 입력된 아이디어를 분석하고 구체적인 콘텐츠 기획안을 생성합니다.</div>

              <div style={{ margin: '28px 0', padding: '20px', borderRadius: 8, background: 'var(--surface)', border: '1px solid var(--border)' }}>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 8 }}>입력된 아이디어</div>
                <div style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>{form.raw_idea}</div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '16px', borderRadius: 8, background: 'var(--surface-raised)', border: '1px solid var(--border)' }}>
                <div style={{ width: 32, height: 32, borderRadius: 8, background: 'var(--action)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14, color: 'var(--on-action)', fontWeight: 600, flexShrink: 0 }}><Icon name="layers" /></div>
                <div>
                  <div style={{ fontSize: 12, color: 'var(--text)', fontWeight: 500 }}>Claude Sonnet</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>아이디어 확장 및 구조화</div>
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 24 }}>
                <Button variant="ghost" onClick={() => router.push(`/contents/${createdId}/overview`)}>
                  나중에 생성하기
                </Button>
                <Button variant="primary" onClick={handleGenerate} disabled={generating}>
                  {generating ? (
                    <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ width: 12, height: 12, border: '2px solid var(--border)', borderTopColor: 'transparent', borderRadius: '50%', display: 'inline-block', animation: 'spin 0.8s linear infinite' }} />
                      생성 중...
                    </span>
                  ) : <><Icon name="zap" /> 아이디어 생성</>}
                </Button>
              </div>
            </Card>
          )}

          {/* Step 4: Result */}
          {step === 3 && generatedIdea && (
            <Card>
              <CardTitle>생성 결과</CardTitle>
              <div style={{ marginTop: 4, fontSize: 12, color: 'var(--text-muted)' }}>Claude가 생성한 콘텐츠 기획안입니다.</div>

              <div style={{ marginTop: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div style={{ padding: '14px', borderRadius: 8, background: 'var(--surface-raised)', border: '1px solid var(--border)' }}>
                  <div style={{ fontSize: 12, color: 'var(--text)', marginBottom: 6 }}>요약</div>
                  <div style={{ fontSize: 13, color: 'var(--text)', lineHeight: 1.6 }}>{generatedIdea.result_summary}</div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                  {generatedIdea.suggested_titles?.length > 0 && (
                    <div style={{ padding: '14px', borderRadius: 8, background: 'var(--surface)', border: '1px solid var(--border)' }}>
                      <div style={{ fontSize: 12, color: 'var(--info)', marginBottom: 8 }}>추천 제목</div>
                      {generatedIdea.suggested_titles.map((t: string, i: number) => (
                        <div key={i} style={{ fontSize: 12, color: 'var(--text-secondary)', padding: '4px 0', borderBottom: '1px solid var(--border)', lineHeight: 1.4 }}>{t}</div>
                      ))}
                    </div>
                  )}

                  {generatedIdea.suggested_outline?.length > 0 && (
                    <div style={{ padding: '14px', borderRadius: 8, background: 'var(--surface)', border: '1px solid var(--border)' }}>
                      <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 8 }}>목차</div>
                      {generatedIdea.suggested_outline.map((s: string, i: number) => (
                        <div key={i} style={{ fontSize: 12, color: 'var(--text-secondary)', padding: '4px 0', borderBottom: '1px solid var(--border)' }}>
                          <span style={{ color: 'var(--text-muted)', marginRight: 6 }}>{i + 1}.</span>{s}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                  {generatedIdea.seo_keywords?.map((k: string) => (
                    <span key={k} style={{ fontSize: 12, color: 'var(--success)', background: 'color-mix(in srgb, var(--success) 10%, transparent)', border: '1px solid color-mix(in srgb, var(--success) 35%, transparent)', borderRadius: 999, padding: '3px 10px' }}>{k}</span>
                  ))}
                  {generatedIdea.score && (
                    <span style={{ marginLeft: 'auto', fontSize: 13, fontFamily: 'var(--font-mono)', color: 'var(--text)', fontWeight: 600 }}>
                      점수: {generatedIdea.score}/100
                    </span>
                  )}
                </div>

                {generatedIdea.strengths && (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                    <div style={{ padding: '10px 14px', borderRadius: 8, background: 'color-mix(in srgb, var(--success) 10%, transparent)', border: '1px solid color-mix(in srgb, var(--success) 35%, transparent)', fontSize: 12, color: 'var(--text-secondary)' }}>
                      <span style={{ color: 'var(--success)', fontSize: 12, display: 'block', marginBottom: 4 }}>강점</span>
                      {generatedIdea.strengths}
                    </div>
                    <div style={{ padding: '10px 14px', borderRadius: 8, background: 'color-mix(in srgb, var(--danger) 10%, transparent)', border: '1px solid color-mix(in srgb, var(--danger) 35%, transparent)', fontSize: 12, color: 'var(--text-secondary)' }}>
                      <span style={{ color: 'var(--danger)', fontSize: 12, display: 'block', marginBottom: 4 }}>약점</span>
                      {generatedIdea.weaknesses}
                    </div>
                  </div>
                )}
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 24 }}>
                <Button variant="ghost" onClick={() => setStep(2)}><Icon name="arrow-left" /> 재생성</Button>
                <Button variant="primary" onClick={handleDone}>
                  콘텐츠 상세로 이동 <Icon name="arrow-right" />
                </Button>
              </div>
            </Card>
          )}
        </div>
      </main>
    </>
  );
}

// ── 유사도 경고/차단 배너 ────────────────────────────────────────────
function SimilarityBanner({ result, onForce }: { result: SimilarityResult; onForce: () => void }) {
  const isBlock = result.level === 'block';
  const color   = isBlock ? 'var(--danger)' : 'var(--warning)';
  const bg      = isBlock ? 'color-mix(in srgb, var(--danger) 10%, transparent)' : 'color-mix(in srgb, var(--warning) 10%, transparent)';
  const border  = isBlock ? 'color-mix(in srgb, var(--danger) 35%, transparent)' : 'color-mix(in srgb, var(--warning) 35%, transparent)';
  const icon    = isBlock ? '' : '';

  return (
    <div style={{ padding: '16px', borderRadius: 8, background: bg, border: `1px solid ${border}` }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
        <span style={{ fontSize: 16 }}><Icon name={icon} /></span>
        <span style={{ fontSize: 13, color, fontWeight: 600 }}>
          {isBlock ? '유사한 콘텐츠가 이미 있습니다' : '비슷한 콘텐츠가 존재합니다'}
        </span>
        <span style={{ fontSize: 12, color, background: `color-mix(in srgb, ${color} 13%, transparent)`, border: `1px solid color-mix(in srgb, ${color} 25%, transparent)`, borderRadius: 12, padding: '2px 8px', marginLeft: 4, fontFamily: 'var(--font-mono)' }}>
          유사도 {result.score}%
        </span>
      </div>

      {result.reason && (
        <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 10, lineHeight: 1.5 }}>
          {result.reason}
        </div>
      )}

      {result.similar_item && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', borderRadius: 8, background: 'var(--surface-raised)', border: '1px solid var(--border)', marginBottom: 12 }}>
          <span style={{ fontSize: 12, color: 'var(--text-muted)', background: 'var(--surface-raised)', borderRadius: 4, padding: '2px 6px' }}>
            {result.similar_item.content_type === 'report' ? '리포트' : '계산기'}
          </span>
          <span style={{ fontSize: 13, color: 'var(--text)', flex: 1 }}>{result.similar_item.title}</span>
          <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{result.similar_item.status}</span>
          <a
            href={`/contents/${result.similar_item.id}/overview`}
            target="_blank"
            rel="noreferrer"
            style={{ fontSize: 12, color: 'var(--info)', textDecoration: 'none' }}
          >
            보기 <Icon name="external" />
          </a>
        </div>
      )}

      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
        {!isBlock && (
          <button onClick={onForce} style={{
            fontSize: 12, color: 'var(--warning)',
            background: 'color-mix(in srgb, var(--warning) 10%, transparent)', border: '1px solid color-mix(in srgb, var(--warning) 35%, transparent)',
            borderRadius: 8, padding: '5px 14px', cursor: 'pointer',
          }}>
            그래도 계속 진행
          </button>
        )}
        <span style={{ fontSize: 12, color: 'var(--text-muted)', display: 'flex', alignItems: 'center' }}>
          {isBlock ? '제목을 수정해주세요' : '제목을 수정하거나 계속 진행하세요'}
        </span>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <label style={{ fontSize: 12, color: 'var(--text-muted)' }}>{label}</label>
      {children}
    </div>
  );
}

const inputStyle: React.CSSProperties = {
  width: '100%', padding: '9px 12px',
  background: 'var(--surface-raised)', border: '1px solid var(--border-strong)',
  borderRadius: 8, color: 'var(--text)', fontSize: 13, 
  fontFamily: 'inherit',
};
