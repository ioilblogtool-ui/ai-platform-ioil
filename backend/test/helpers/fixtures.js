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
    aaProject: make(50),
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
  supabase.seed('user_keywords', [{ id: id.keyword, user_id: uid, keyword: tag, priority: 1 }]);
  supabase.seed('parenting_records', [{ id: id.parenting, user_id: uid, record_type: 'daily', recorded_at: '2026-01-01' }]);
  supabase.seed('user_module_records', [{ id: id.record, user_id: uid, module_key: 'health', recorded_at: '2026-01-01' }]);
  supabase.seed('budget_records', [{ id: id.budget, user_id: uid, record_type: 'expense', category: '식비', amount: 1, recorded_at: '2026-01-01' }]);
  supabase.seed('budget_fixed_items', [{ id: id.budgetFixed, user_id: uid, category: '통신', amount: 1, is_active: true }]);
  supabase.seed('ai_reports', [{ id: id.report, user_id: uid, module_key: 'assets', report_type: 'monthly', title: tag, content: tag }]);
  supabase.seed('user_modules', [{ id: id.module, user_id: uid, module_key: 'assets', is_active: true }]);

  // AA Workbench: 하위 경로는 모두 router.param(loadProject)의 소유권 확인을 거친다
  supabase.seed('aa_projects', [{ id: id.aaProject, user_id: uid, name: `${tag} AA 프로젝트` }]);
}

/** 사용자 B의 데이터 ID 전체 (응답에 섞여 나오면 안 되는 값) */
const B_ID_SET = new Set(Object.values(IDS.B));

module.exports = { IDS, seedUser, B_ID_SET };
