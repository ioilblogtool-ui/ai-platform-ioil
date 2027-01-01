// 사용자별 시드 데이터. 사용자 A·B가 각자 테이블마다 한 행씩 가진다.
// ID는 사용자 접두어(a/b)로 구분해 테스트 실패 메시지에서 누구 것인지 바로 보이게 한다.
const { supabase, USERS } = require('./testApp');

function idsFor(prefix) {
  // 유효한 UUID 형태 유지: 첫 글자만 사용자 구분
  const make = (n) => `${prefix}0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  return {
    project: make(1), conversation: make(2), message: make(3), task: make(4),
    item: make(10), idea: make(11), document: make(12), job: make(13),
    git: make(14), deployment: make(15), activity: make(16),
    prompt: make(20), template: make(21),
    asset: make(30), goal: make(31), realestate: make(32), snapshot: make(33),
    keyword: make(34), parenting: make(35), record: make(36), budget: make(37),
    budgetFixed: make(38), report: make(39), module: make(40),
    aaProject: make(50), aaIntake: make(51), aaLifecycle: make(52),
    cbCase: make(60), cbEvent: make(61), cbRetro: make(62), cbImprovement: make(63), cbVersion: make(64),
    aiUsage: make(70),
    recruitJob: make(71),
    aptComplex: make(72), aptWatch: make(73),
    careerEmployment: make(74), careerProject: make(75), careerCredential: make(76), careerLog: make(77), careerGoal: make(78), careerDoc: make(79),
    studioBrand: make(80), studioTopic: make(81),
  };
}

const IDS = { A: idsFor('a'), B: idsFor('b') };

function seedUser(key) {
  const user = USERS[key];
  const id = IDS[key];
  const uid = user.id;
  const tag = `${key} 소유`;

  supabase.seed('projects', [{ id: id.project, user_id: uid, name: `${tag} 프로젝트`, system_prompt: '테스트' }]);
  supabase.seed('conversations', [{ id: id.conversation, user_id: uid, project_id: id.project, title: tag }]);
  supabase.seed('messages', [{ id: id.message, conversation_id: id.conversation, role: 'user', content: tag }]);
  supabase.seed('tasks', [{ id: id.task, project_id: id.project, title: tag, status: 'todo', priority: 1 }]);

  supabase.seed('content_items', [{
    id: id.item, user_id: uid, title: `${tag} 콘텐츠`, content_type: 'report', category: '부동산', status: 'idea',
  }]);
  supabase.seed('content_ideas', [{ id: id.idea, content_item_id: id.item, model: 'claude', is_selected: false }]);
  supabase.seed('documents', [{
    id: id.document, user_id: uid, content_item_id: id.item, doc_type: 'plan', status: 'draft', content: tag,
  }]);
  supabase.seed('generation_jobs', [{
    id: id.job, user_id: uid, content_item_id: id.item, job_type: 'plan_gen', status: 'failed',
  }]);
  supabase.seed('git_changes', [{ id: id.git, content_item_id: id.item, branch_name: tag, merge_status: 'open' }]);
  supabase.seed('deployments', [{
    id: id.deployment, user_id: uid, content_item_id: id.item, platform: 'vercel', environment: 'prod', status: 'pending',
  }]);
  supabase.seed('activity_logs', [{ id: id.activity, user_id: uid, content_item_id: id.item, event_type: 'content_created' }]);
  supabase.seed('prompt_library', [{ id: id.prompt, user_id: uid, title: tag, target_model: 'claude', usage_type: 'plan', content: tag }]);
  supabase.seed('doc_templates', [{ id: id.template, user_id: uid, name: tag, doc_type: 'plan', content: tag, is_default: false }]);

  supabase.seed('user_assets', [{ id: id.asset, user_id: uid, asset_type: 'cash', name: tag, amount: 100 }]);
  supabase.seed('user_asset_goals', [{ id: id.goal, user_id: uid, goal_type: 'net_worth', name: tag, target_amount: 1000, is_achieved: false }]);
  supabase.seed('realestate_watchlist', [{ id: id.realestate, user_id: uid, name: tag, price: 1 }]);
  supabase.seed('user_asset_snapshots', [{ id: id.snapshot, user_id: uid, snapshot_date: '2026-01-01', cash: 100, net_worth: 100 }]);
  supabase.seed('user_asset_milestones', [{ id: `milestone-${key}`, user_id: uid, milestone_key: '1억', label: tag, net_worth: 1, achieved_at: '2026-01-01' }]);
  supabase.seed('user_keywords', [{ id: id.keyword, user_id: uid, keyword: tag, priority: 1 }]);
  supabase.seed('parenting_records', [{ id: id.parenting, user_id: uid, record_type: 'daily', recorded_at: '2026-01-01' }]);
  supabase.seed('user_module_records', [{ id: id.record, user_id: uid, module_key: 'health', recorded_at: '2026-01-01' }]);
  supabase.seed('budget_records', [{ id: id.budget, user_id: uid, record_type: 'expense', category: '식비', amount: 1, recorded_at: '2026-01-01' }]);
  supabase.seed('budget_fixed_items', [{ id: id.budgetFixed, user_id: uid, category: '통신', amount: 1, is_active: true }]);
  supabase.seed('budget_savings_goals', [{ user_id: uid, year: 2026, annual_amount: 120, month_amounts: {} }]);
  supabase.seed('budget_category_budgets', [{ user_id: uid, category: tag, amount: 1 }]);
  supabase.seed('ai_reports', [{ id: id.report, user_id: uid, module_key: 'assets', report_type: 'monthly', title: tag, content: tag }]);
  supabase.seed('career_profiles', [{ user_id: uid, headline: tag, goal: '' }]);
  supabase.seed('career_employments', [{ id: id.careerEmployment, user_id: uid, company: `${tag} 회사`, start_month: '2020-01', end_month: null }]);
  supabase.seed('career_projects', [{ id: id.careerProject, user_id: uid, employment_id: id.careerEmployment, name: `${tag} 프로젝트`, start_month: '2020-02', end_month: null, duties: [], outcomes: [], techs: [] }]);
  supabase.seed('user_module_records', [{ id: id.careerLog, user_id: uid, module_key: 'career', record_type: '업무', recorded_at: '2026-01-01', data: { title: `${tag} 업무` } }]);
  supabase.seed('career_goals', [{ id: id.careerGoal, user_id: uid, title: `${tag} 목표`, due_month: null, status: 'planned', note: '' }]);
  supabase.seed('career_documents', [{ id: id.careerDoc, user_id: uid, kind: 'resume', title: `${tag} 문서`, content: tag, settings: {}, created_at: '2026-12-01T00:00:00.000Z', updated_at: '2026-12-01T00:00:00.000Z' }]);
  supabase.seed('career_credentials', [{ id: id.careerCredential, user_id: uid, kind: 'certificate', name: tag, start_month: null, end_month: null }]);
  supabase.seed('user_modules', [{ id: id.module, user_id: uid, module_key: 'assets', is_active: true }]);

  supabase.seed('recruit_jobs', [{
    id: id.recruitJob, user_id: uid, source_key: 'src', external_id: '1', company: `${tag} 회사`, title: `${tag} 공고`, career: 'experienced',
    url: 'https://example.test/1', mark: null, changes: [], first_seen_at: '2026-12-01T00:00:00.000Z', last_seen_at: '2026-12-01T00:00:00.000Z', closed_at: null,
  }]);
  supabase.seed('recruit_settings', [{ user_id: uid, criteria: { fields: [`${key}직군`] }, updated_at: '2026-12-01T00:00:00.000Z' }]);
  supabase.seed('recruit_sources', [{ user_id: uid, source_key: 'src', name: `${tag} 출처`, page_url: 'https://example.test', error: '', warning: '' }]);
  supabase.seed('studio_brands', [{ id: id.studioBrand, user_id: uid, name: `${tag} 브랜드`, channels: [], keywords: [], youtube: [], source_results: [], last_try_at: null, created_at: '2026-12-01T00:00:00.000Z' }]);
  supabase.seed('studio_topics', [{ id: id.studioTopic, user_id: uid, brand_id: id.studioBrand, origin: 'manual', title: `${tag} 소재`, url: null, url_key: null, status: 'waiting', note: '', plan: '' }]);
  // 단지와 거래는 함께 쓰는 공개 자료지만, 등록하지 않은 단지는 보이지 않아야 한다
  supabase.seed('apt_complexes', [{ id: id.aptComplex, lawd_cd: '11110', umd: '가상동', jibun: key, apt_key: key, apt_seq: null, name: `${tag} 단지`, names: [], areas: [84], backfilled_at: '2026-12-01T00:00:00.000Z', error: '' }]);
  supabase.seed('apt_watches', [{ id: id.aptWatch, user_id: uid, complex_id: id.aptComplex, area_group: 84, role: 'interest', target_kind: 'sale', target_price: null, note: tag }]);
  supabase.seed('ai_usage', [{
    id: id.aiUsage, user_id: uid, feature: 'chat', model: 'claude-sonnet-5-5', input_tokens: 1000, output_tokens: 100, created_at: new Date().toISOString(),
  }]);

  // AA Workbench: 하위 경로는 모두 router.param(loadProject)의 소유권 확인을 거친다
  supabase.seed('aa_projects', [{ id: id.aaProject, user_id: uid, name: `${tag} AA 프로젝트`, status: 'active', career_project_id: id.careerProject }]);
  supabase.seed('aa_architecture_drafts', [{ project_id: id.aaProject, user_id: uid, revision: 1, model: { components: { c: { id: 'c', name: tag, type: 'service', layer: 'logical', technology: 'Tomcat 9' } }, relations: {}, views: [] } }]);
  supabase.seed('aa_tech_lifecycles', [{ id: id.aaLifecycle, user_id: uid, product_key: 'tomcat', product_name: 'Apache Tomcat', version: '9.0', status: 'check', note: tag, evidence: {} }]);

  supabase.seed('aa_intakes', [{
    id: id.aaIntake, user_id: uid, project_id: null, status: 'extracted', source_kind: 'text', source_name: `${tag} 자료`,
    source_text: `${tag} 자료 원문`, source_pages: [], runs: 0, created_at: '2026-12-01T00:00:00.000Z',
  }]);

  // Casebook: 코드 목록은 범용 예시 값
  supabase.seed('cb_settings', [{ user_id: uid, codes: CB_CODES }]);
  supabase.seed('cb_cases', [{
    id: id.cbCase, user_id: uid, kind: 'test', package_code: 'pkg-a', stage: 'stage-1',
    ai_used: true, started_month: '2026-12', local_ref_removed: false,
  }]);
  supabase.seed('cb_events', [{ id: id.cbEvent, case_id: id.cbCase, user_id: uid, step_code: 'step-1', occurred_at: '2026-12-01T00:00:00.000Z', minutes: 30 }]);
  supabase.seed('cb_retros', [{ id: id.cbRetro, case_id: id.cbCase, user_id: uid, went_well: `${key} 메모` }]);
  supabase.seed('cb_improvements', [{ id: id.cbImprovement, user_id: uid, source_case_id: id.cbCase, target_type: 'command', status: 'proposed', method_note: `${key} 메모` }]);
  supabase.seed('cb_versions', [{ id: id.cbVersion, user_id: uid, target_type: 'command', version: 'v1', released_at: '2026-12-01' }]);
}

const CB_CODES = {
  package: [{ code: 'pkg-a', label: '패키지 A' }, { code: 'pkg-b', label: '패키지 B' }],
  stage: [{ code: 'stage-1', label: '단계 1' }, { code: 'stage-2', label: '단계 2' }],
  step: [{ code: 'step-1', label: '스텝 1' }, { code: 'step-2', label: '스텝 2' }],
  career_band: [{ code: 'band-1', label: '구간 1' }],
  role_group: [{ code: 'group-1', label: '그룹 1' }],
  result: [{ code: 'ok', label: '완료' }],
};

/** 사용자 B의 데이터 ID 전체 (응답에 섞여 나오면 안 되는 값) */
const B_ID_SET = new Set(Object.values(IDS.B));

module.exports = { IDS, seedUser, B_ID_SET, CB_CODES };
