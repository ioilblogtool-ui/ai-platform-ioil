const express = require('express');
const supabase = require('../lib/supabase');
const { requireAuth } = require('../middleware/auth');
const { aiRateLimit } = require('../middleware/aiRateLimit');
const { logActivity } = require('../lib/activity');
const { pickIdeaFields } = require('../lib/ideaFields');
const { parseJsonSafe } = require('../lib/parseJsonSafe');
const { askClaude } = require('../lib/claude');
const { keepAlive, findActiveJob } = require('../lib/generationJobs');
const { alertError, errorKind } = require('../lib/errorAlert');

const router = express.Router();

// ─── 프로젝트 컨텍스트 (bigyocalc.com / blog-tool 레포) ───────────────────────
const PROJECT_CONTEXT = `
## 프로젝트 스택 컨텍스트 (bigyocalc.com)
- **프레임워크**: Astro SSG (정적 사이트 생성)
- **배포**: Cloudflare Pages — main 브랜치 푸시 = 즉시 라이브
- **레포**: https://github.com/ioilblogtool-ui/blog-tool

---

### 계산기(calculator) 파일 구조 — 신규 추가 시 4개 파일
\`\`\`
src/pages/tools/{slug}/index.astro   # 페이지 (SSG)
src/data/tools.ts                    # 레지스트리에 항목 추가
src/scripts/{slug}.js                # 클라이언트 계산 로직 (vanilla JS)
src/styles/scss/pages/_{slug}.scss   # 페이지 전용 스타일
\`\`\`

### 레이아웃 쉘 3종 (계산기용)
- \`SimpleToolShell\` — 입력 → 결과 단순 구조
- \`CompareToolShell\` — 두 항목 비교 구조 (입력 패널 ↔ 결과 패널)
- \`TimelineToolShell\` — 시간축 기반 추이 구조

---

### 리포트(report) 파일 구조 — 신규 추가 시 6개 파일
\`\`\`
src/data/{camelCaseSlug}.ts             # TypeScript 데이터 + 타입 정의
src/pages/reports/{slug}/index.astro    # 14개 섹션 Astro 페이지
src/styles/scss/pages/_{slug}.scss      # CSS prefix: {prefix}-
public/scripts/{slug}.js               # 인터랙션 (accordion·탭·Chart.js)
src/data/reports.ts                     # 레지스트리에 order: N으로 추가
public/sitemap.xml                      # URL 항목 추가
\`\`\`

### CSS prefix 명명 규칙 (리포트)
slug에서 숫자를 뺀 단어들의 첫 글자를 조합한다.
예시:
- teacher-salary-2026 → \`ts-\`  (teacher, salary)
- police-salary-2026  → \`ps-\`  (police, salary)
- nurse-salary-2026   → \`ns-\`  (nurse, salary)
- ai-stack-cost       → \`asc-\` (ai, stack, cost)

모든 CSS 클래스는 반드시 이 prefix로 시작한다.
예: \`.ts-kpi-grid\`, \`.ts-level-card\`, \`.ts-hobong-table\`

### 섹션 ID 컨벤션 (리포트)
\`aria-labelledby="{prefix}-{section}-title"\`
예: \`ts-hobong-title\`, \`ts-chart-title\`, \`ts-faq-title\`

### TypeScript export 패턴 (리포트)
\`\`\`ts
export const {PREFIX}_META = { title, description } as const
export const {PREFIX}_HERO_STATS = { kpi1, kpi2, ... } as const
export const {ITEMS}: {TypeName}[] = [...]       // 메인 데이터
export const {VARIANTS}: {TypeName}[] = [...]    // 비교 데이터
\`\`\`

### 리포트 표준 섹션 구조 (A~N)
A. Hero (CalculatorHero — eyebrow / title / description)
B. InfoNotice (데이터 기준 3~4줄: 출처·추정 기준·주의사항)
C. KPI Cards (핵심 수치 4개, grid auto-fit minmax(145px,1fr))
D. 메인 비교 (카드 그리드 — 직급/학교급/연차 등)
E. 상세 테이블 (요약 테이블 + "전체 펼치기" 토글 버튼)
F. 바 차트 (Chart.js, <canvas data-labels data-values>)
G. 탭 UI (분류별 카드: 고정/역할/연간 등)
H. 비교 테이블 (공립vs사립, 정규vs계약 등 2~3열)
I. 시뮬레이션 차트 (연차별 추이 라인 차트, 컨트롤 버튼)
J. 업무강도 비교 테이블 (색상 강도 셀: very-high/high/mid/low)
K. 총보상 패키지 (기본급+수당+연금 추정 테이블)
L. 진입경로 카드 그리드 (자격·시작 조건별)
M. FAQ (accordion, FAQPage 스키마, 6~8개)
N. 관련 링크 그리드 (6개) + SeoContent 컴포넌트

### Chart.js 데이터 전달 방식
\`\`\`html
<canvas id="{prefix}-chart"
  data-labels={JSON.stringify(labels)}
  data-values={JSON.stringify(values)}
></canvas>
\`\`\`
→ JS에서 \`canvas.dataset.labels\`로 읽어 Chart.js 초기화

### 배포 체크리스트
- \`npm run build\` 성공 확인 후 커밋
- main 브랜치 머지 → Cloudflare Pages 자동 배포
`.trim();


// ─── slug/prefix 유틸 ──────────────────────────────────────────────────────────
/** target_path에서 slug 추출: /reports/teacher-salary-2026/ → teacher-salary-2026 */
function extractSlug(targetPath = '') {
  return targetPath
    .replace(/^\/(reports|tools)\//, '')
    .replace(/\/$/, '')
    .trim();
}

/** slug → CSS prefix (숫자 단어 제외, 각 단어 첫 글자) */
function slugToPrefix(slug) {
  return slug
    .split('-')
    .filter(w => isNaN(parseInt(w[0], 10)) && w.length > 0)
    .map(w => w[0])
    .join('') + '-';
}

/** slug → camelCase (데이터 파일명용) */
function slugToCamel(slug) {
  return slug.replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase());
}

// ─── 공통 유틸 ─────────────────────────────────────────────────────────────────

/** job 레코드 생성 후 즉시 반환 (상태: queued) */
async function createJob({ content_item_id, user_id, job_type, model = 'claude', userPrompt }) {
  const { data: job, error } = await supabase
    .from('generation_jobs')
    .insert({ content_item_id, user_id, job_type, model, status: 'queued', prompt: userPrompt })
    .select()
    .single();
  if (error) throw error;
  return job;
}

/**
 * 백그라운드에서 Claude 호출 후 결과 처리.
 * setImmediate로 현재 이벤트 루프 tick 이후에 실행 (HTTP 응답 전송 완료 후).
 *
 * @param {object} job          - 생성된 job 레코드
 * @param {string} systemPrompt
 * @param {string} userPrompt
 * @param {function} onDone     - async (result, tokens_used) => void — 문서 저장 로직
 */
function runInBackground(job, systemPrompt, userPrompt, onDone) {
  setImmediate(async () => {
    const stopKeepAlive = keepAlive(job.id);
    try {
      // running 상태로 전환
      await supabase
        .from('generation_jobs')
        .update({ status: 'running' })
        .eq('id', job.id);

      // Claude 호출
      const { text: result, tokensUsed: tokens_used } = await askClaude({
        userId: job.user_id,
        feature: job.job_type,
        effort: 'medium',
        maxTokens: 32000,
        system: systemPrompt,
        prompt: userPrompt,
      });

      // 문서 저장 (각 라우트별 로직)
      await onDone(result, tokens_used);

      // job 완료
      await supabase
        .from('generation_jobs')
        .update({ status: 'done', result, tokens_used })
        .eq('id', job.id);

    } catch (err) {
      console.error(`[generate] job ${job.id} failed:`, err.message);
      alertError({ where: `AI 생성 작업 ${job.job_type}`, kind: errorKind(err) });
      await supabase
        .from('generation_jobs')
        .update({ status: 'failed', error_message: err.message })
        .eq('id', job.id);

      await logActivity({
        content_item_id: job.content_item_id,
        user_id: job.user_id,
        event_type: 'job_failed',
        description: `${job.job_type} 생성 실패`,
        metadata: { job_id: job.id, error: err.message },
      });
    } finally {
      stopKeepAlive();
    }
  });
}

/**
 * 문서 생성 라우트 등록: prepare()로 프롬프트와 저장 로직을 만든 뒤
 * job을 등록하고 즉시 job_id를 반환, 생성은 백그라운드에서 실행.
 *
 * prepare(content_item_id, userId, body) → null(콘텐츠 없음) | { job_type, systemPrompt, userPrompt, onDone(job) }
 * 같은 prepare 함수를 Jobs 재시도(retryGenerationJob)에서도 재사용한다.
 */
function registerGenerateRoute(path, prepare) {
  router.post(path, requireAuth, aiRateLimit, async (req, res) => {
    const { content_item_id } = req.body;
    if (!content_item_id) return res.status(400).json({ error: 'content_item_id가 필요합니다.' });

    try {
      const prep = await prepare(content_item_id, req.user.id, req.body);
      if (!prep) return res.status(404).json({ error: '콘텐츠를 찾을 수 없습니다.' });

      // 같은 문서를 이미 만들고 있으면 새로 만들지 않고 그 작업에 연결한다
      const active = await findActiveJob(req.user.id, content_item_id, prep.job_type);
      if (active) return res.json({ job_id: active.id, status: active.status });

      const job = await createJob({
        content_item_id, user_id: req.user.id, job_type: prep.job_type, userPrompt: prep.userPrompt,
      });

      // 즉시 job_id 반환
      res.json({ job_id: job.id, status: 'queued' });

      // 백그라운드에서 Claude 호출 + 문서 저장
      runInBackground(job, prep.systemPrompt, prep.userPrompt, prep.onDone(job));
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
}

// ─── POST /api/generate/ideas ──────────────────────────────────────────────────
async function prepareIdeas(content_item_id, userId) {
  const { data: item } = await supabase
    .from('content_items')
    .select('*')
    .eq('id', content_item_id)
    .eq('user_id', userId)
    .maybeSingle();
  if (!item) return null;

  const systemPrompt = `당신은 콘텐츠 전략가입니다. 주어진 아이디어를 바탕으로 웹 콘텐츠 기획안을 작성합니다.
결과는 반드시 아래 JSON 형식으로만 응답하세요. 설명 텍스트 없이 JSON만 출력하세요.
{
  "result_summary": "콘텐츠 아이디어 요약 (2-3문장)",
  "suggested_titles": ["제목1", "제목2", "제목3"],
  "suggested_outline": ["섹션1", "섹션2", "섹션3", "섹션4", "섹션5"],
  "seo_keywords": ["키워드1", "키워드2", "키워드3", "키워드4", "키워드5"],
  "strengths": "이 아이디어의 강점",
  "weaknesses": "이 아이디어의 약점 또는 주의사항",
  "score": 85
}`;

  const userPrompt = `콘텐츠 타입: ${item.content_type}
카테고리: ${item.category}
SEO 키워드: ${item.seo_keyword || '미지정'}
아이디어 원문:
${item.raw_idea || item.title}`;

  return {
    job_type: 'idea_expand',
    systemPrompt,
    userPrompt,
    onDone: (job) => async (result, tokens_used) => {
      const parsed = parseJsonSafe(result) || { result_summary: result };

      const { data: idea } = await supabase
        .from('content_ideas')
        .insert({ ...pickIdeaFields(parsed), content_item_id, model: 'claude', generation_job_id: job.id })
        .select()
        .single();

      await logActivity({
        content_item_id, user_id: userId, event_type: 'idea_generated',
        description: 'Claude로 아이디어 생성',
        metadata: { idea_id: idea.id, tokens_used },
      });

      return idea;
    },
  };
}

// 아이디어 확장 — 빠른 편이라 동기 유지
router.post('/ideas', requireAuth, aiRateLimit, async (req, res) => {
  const { content_item_id } = req.body;
  if (!content_item_id) return res.status(400).json({ error: 'content_item_id가 필요합니다.' });

  let job = null;
  let stopKeepAlive = () => {};
  try {
    const prep = await prepareIdeas(content_item_id, req.user.id);
    if (!prep) return res.status(404).json({ error: '콘텐츠를 찾을 수 없습니다.' });

    job = await createJob({
      content_item_id, user_id: req.user.id, job_type: prep.job_type, userPrompt: prep.userPrompt,
    });

    stopKeepAlive = keepAlive(job.id);

    // 아이디어는 JSON 파싱이 필요해 동기 처리 유지 (짧은 응답)
    await supabase.from('generation_jobs').update({ status: 'running' }).eq('id', job.id);

    const { text: result, tokensUsed: tokens_used } = await askClaude({
      userId: req.user.id,
      feature: prep.job_type,
      maxTokens: 8000,
      system: prep.systemPrompt,
      prompt: prep.userPrompt,
    });

    const idea = await prep.onDone(job)(result, tokens_used);

    await supabase.from('generation_jobs').update({ status: 'done', result, tokens_used }).eq('id', job.id);

    res.json({ idea, tokens_used });

  } catch (err) {
    // 실패한 job이 running에 멈추지 않도록 failed로 기록 (Jobs 화면에서 재시도 가능)
    if (job) {
      await supabase
        .from('generation_jobs')
        .update({ status: 'failed', error_message: err.message })
        .eq('id', job.id);
      await logActivity({
        content_item_id, user_id: req.user.id, event_type: 'job_failed',
        description: `${job.job_type} 생성 실패`,
        metadata: { job_id: job.id, error: err.message },
      });
    }
    res.status(500).json({ error: err.message });
  } finally {
    stopKeepAlive();
  }
});

// ─── POST /api/generate/plan ───────────────────────────────────────────────────
async function preparePlan(content_item_id, userId, body = {}) {
  const { template_content } = body;

  const { data: item } = await supabase
    .from('content_items')
    .select('*, content_ideas(result_summary, suggested_outline, seo_keywords, is_selected)')
    .eq('id', content_item_id)
    .eq('user_id', userId)
    .maybeSingle();
  if (!item) return null;

  const selectedIdea = item.content_ideas?.find(i => i.is_selected) || item.content_ideas?.[0];

  const systemPrompt = `당신은 1인 디지털 콘텐츠 사업자를 위한 프로덕트 매니저입니다.
주어진 콘텐츠 정보를 바탕으로 상세한 기획 문서(plan)를 Markdown 형식으로 작성합니다.
기획 문서는 개발자가 실제 구현에 참고할 수 있는 수준으로 구체적이어야 합니다.

${PROJECT_CONTEXT}
${template_content ? '\n\n다음 템플릿 구조를 참고하세요:\n' + template_content : ''}`;

  const userPrompt = `콘텐츠 기본 정보:
- 제목: ${item.title}
- 타입: ${item.content_type}
- 카테고리: ${item.category}
- SEO 키워드: ${item.seo_keyword || '미지정'}
- 아이디어 원문: ${item.raw_idea || '없음'}

${selectedIdea ? `채택된 아이디어 요약:\n${selectedIdea.result_summary}

제안 아웃라인:
${Array.isArray(selectedIdea.suggested_outline) ? selectedIdea.suggested_outline.join('\n') : ''}` : ''}

위 정보를 바탕으로 완성도 높은 콘텐츠 기획 문서를 Markdown으로 작성해주세요.
목차, 목적, 타겟 사용자, 핵심 기능, UI 구성, 데이터 요구사항을 포함하세요.`;

  return {
    job_type: 'plan_gen',
    systemPrompt,
    userPrompt,
    onDone: (job) => async (result, tokens_used) => {
      const yyyymm = new Date().toISOString().slice(0, 7).replace('-', '');
      const slug = item.title.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '').slice(0, 40);
      const file_path = `docs/plan/${yyyymm}/${slug}-v1-plan.md`;

      const { data: doc } = await supabase
        .from('documents')
        .insert({
          content_item_id, user_id: userId,
          doc_type: 'plan', version: 'v1', file_path, content: result, generated_by: 'claude',
        })
        .select()
        .single();

      await logActivity({
        content_item_id, user_id: userId,
        event_type: 'document_generated',
        description: 'plan 문서 생성 완료',
        metadata: { doc_id: doc.id, job_id: job.id, tokens_used },
      });
    },
  };
}

registerGenerateRoute('/plan', preparePlan);

// ─── POST /api/generate/design ─────────────────────────────────────────────────
async function prepareDesign(content_item_id, userId, body = {}) {
  const { plan_doc_id, template_content } = body;

  const { data: item } = await supabase
    .from('content_items')
    .select('title, content_type, category')
    .eq('id', content_item_id)
    .eq('user_id', userId)
    .maybeSingle();
  if (!item) return null;

  const planQuery = supabase
    .from('documents')
    .select('content, file_path')
    .eq('content_item_id', content_item_id)
    .eq('doc_type', 'plan')
    .order('updated_at', { ascending: false })
    .limit(1);
  if (plan_doc_id) planQuery.eq('id', plan_doc_id);
  const { data: planDocs } = await planQuery;
  const planContent = planDocs?.[0]?.content || '';

  const systemPrompt = `당신은 UI/UX 설계 전문가입니다.
기획 문서를 바탕으로 화면 설계서(design)를 Markdown 형식으로 작성합니다.
화면 목록, 컴포넌트 구조, 데이터 모델, 상태 흐름을 포함하세요.
계산기라면 3종 레이아웃 쉘(SimpleToolShell / CompareToolShell / TimelineToolShell) 중 적합한 것을 명시하세요.

${PROJECT_CONTEXT}
${template_content ? '\n\n다음 템플릿 구조를 참고하세요:\n' + template_content : ''}`;

  const userPrompt = `콘텐츠: ${item.title} (${item.content_type} / ${item.category})

기획 문서:
${planContent || '(기획 문서 없음 — 제목과 타입을 바탕으로 설계해주세요)'}

위 기획을 바탕으로 상세 화면 설계서를 Markdown으로 작성해주세요.`;

  return {
    job_type: 'design_gen',
    systemPrompt,
    userPrompt,
    onDone: (job) => async (result, tokens_used) => {
      const yyyymm = new Date().toISOString().slice(0, 7).replace('-', '');
      const slug = item.title.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '').slice(0, 40);
      const file_path = `docs/design/${yyyymm}/${slug}-v1-design.md`;

      const { data: doc } = await supabase
        .from('documents')
        .insert({
          content_item_id, user_id: userId,
          doc_type: 'design', version: 'v1', file_path, content: result, generated_by: 'claude',
        })
        .select()
        .single();

      await logActivity({
        content_item_id, user_id: userId,
        event_type: 'document_generated',
        description: 'design 문서 생성 완료',
        metadata: { doc_id: doc.id, job_id: job.id, tokens_used },
      });
    },
  };
}

registerGenerateRoute('/design', prepareDesign);

// ─── POST /api/generate/dev-request ────────────────────────────────────────────
async function prepareDevRequest(content_item_id, userId, body = {}) {
  const { design_doc_id, target_model = 'claude', prompt_style = 'implement' } = body;

  const { data: item } = await supabase
    .from('content_items')
    .select('title, content_type, category, target_repo, target_path')
    .eq('id', content_item_id)
    .eq('user_id', userId)
    .maybeSingle();
  if (!item) return null;

  const designQuery = supabase
    .from('documents')
    .select('content, file_path')
    .eq('content_item_id', content_item_id)
    .eq('doc_type', 'design')
    .order('updated_at', { ascending: false })
    .limit(1);
  if (design_doc_id) designQuery.eq('id', design_doc_id);
  const { data: designDocs } = await designQuery;
  const designContent = designDocs?.[0]?.content || '';

  const styleDesc = { implement: '신규 구현', modify: '기능 수정', refactor: '리팩토링' }[prompt_style] || '구현';

  // slug / prefix / camelCase 자동 추출 (D)
  const slug   = extractSlug(item.target_path);
  const prefix = slug ? slugToPrefix(slug) : '';
  const camel  = slug ? slugToCamel(slug)  : '';

  // 콘텐츠 타입별 파일 목록 자동 생성
  const fileList = item.content_type === 'report' && slug
    ? `## 생성·수정할 파일 (6개)
1. \`src/data/${camel}.ts\`  — TypeScript 데이터 + 타입 정의
2. \`src/pages/reports/${slug}/index.astro\`  — 14개 섹션 페이지
3. \`src/styles/scss/pages/_${slug}.scss\`  — CSS prefix: \`${prefix}\`
4. \`public/scripts/${slug}.js\`  — 인터랙션 (accordion·탭·Chart.js)
5. \`src/data/reports.ts\`  — 레지스트리에 항목 추가
6. \`public/sitemap.xml\`  — URL 추가`
    : item.content_type === 'calculator' && slug
    ? `## 생성·수정할 파일 (4개)
1. \`src/pages/tools/${slug}/index.astro\`  — 페이지 (SSG + React Island)
2. \`src/data/tools.ts\`  — 레지스트리에 항목 추가
3. \`src/scripts/${slug}.js\`  — 계산 로직
4. \`src/styles/scss/pages/_${slug}.scss\`  — 전용 스타일`
    : '';

  const systemPrompt = `당신은 시니어 개발 리드입니다.
설계 문서를 바탕으로 ${target_model === 'claude' ? 'Claude Code' : target_model}에게 전달할 개발 요청 문서를 Markdown으로 작성합니다.
목표, 참고 문서, 구현 요구사항, 수정 대상 파일, 완료 기준을 포함하세요.
${target_model === 'claude' ? 'Claude Code가 바로 실행할 수 있는 명확한 지시 형식으로 작성하세요.' : ''}

${PROJECT_CONTEXT}`;

  const userPrompt = `작업 유형: ${styleDesc}
대상 모델: ${target_model}
콘텐츠: ${item.title} (${item.content_type} / ${item.category})
slug: ${slug || '미지정'}
CSS prefix: ${prefix || '미지정'}
레포: ${item.target_repo || '미지정'}
경로: ${item.target_path || '미지정'}

${fileList}

설계 문서:
${designContent || '(설계 문서 없음 — 콘텐츠 정보를 바탕으로 개발 요청서를 작성해주세요)'}

위 설계를 바탕으로 개발 요청 문서를 작성해주세요.
- 파일별 구현 내용을 구체적으로 명시할 것
- TypeScript 타입명·export 상수명을 PREFIX 규칙에 맞게 명시할 것
- 완료 기준: \`npm run build\` 성공 → main 머지`;

  return {
    job_type: 'dev_request_gen',
    systemPrompt,
    userPrompt,
    onDone: (job) => async (result, tokens_used) => {
      const yyyymm = new Date().toISOString().slice(0, 7).replace('-', '');
      const slug = item.title.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '').slice(0, 40);
      const file_path = `docs/dev-request/${yyyymm}/${slug}-v1-dev-request.md`;

      const { data: doc } = await supabase
        .from('documents')
        .insert({
          content_item_id, user_id: userId,
          doc_type: 'dev_request', version: 'v1', file_path, content: result, generated_by: 'claude',
        })
        .select()
        .single();

      await logActivity({
        content_item_id, user_id: userId,
        event_type: 'document_generated',
        description: 'dev_request 문서 생성 완료',
        metadata: { doc_id: doc.id, job_id: job.id, tokens_used, target_model },
      });
    },
  };
}

registerGenerateRoute('/dev-request', prepareDevRequest);

// ─── Jobs 재시도 ───────────────────────────────────────────────────────────────
const PREPARERS = {
  idea_expand: prepareIdeas,
  plan_gen: preparePlan,
  design_gen: prepareDesign,
  dev_request_gen: prepareDevRequest,
};

/**
 * 실패한 job을 같은 레코드로 다시 실행한다.
 * 최초 요청의 옵션(template_content, *_doc_id, target_model 등)은 저장돼 있지 않아
 * 기본값(최신 plan/design 문서, claude)으로 프롬프트를 다시 만든다.
 * @returns {Promise<'started' | 'conflict' | 'unsupported'>} conflict: 그사이 다른 요청이 재시도·스킵했다.
 *   unsupported: 지원하지 않는 타입이거나 콘텐츠가 없다
 */
async function retryGenerationJob(job) {
  const prepare = PREPARERS[job.job_type];
  if (!prepare) return 'unsupported';

  const prep = await prepare(job.content_item_id, job.user_id, {});
  if (!prep) return 'unsupported';

  // 아직 실패 상태일 때만 바꾼다. 동시에 두 번 눌러도 한 요청만 행을 얻는다
  const { data: claimed, error } = await supabase
    .from('generation_jobs')
    .update({ status: 'queued', error_message: null, prompt: prep.userPrompt })
    .eq('id', job.id)
    .eq('status', 'failed')
    .select('id');
  if (error) throw error;
  if (!claimed.length) return 'conflict';

  runInBackground(job, prep.systemPrompt, prep.userPrompt, prep.onDone(job));
  return 'started';
}

module.exports = router;
module.exports.retryGenerationJob = retryGenerationJob;
