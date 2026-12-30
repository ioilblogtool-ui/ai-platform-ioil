// 나만의 AI 커리어: 프로필, 회사, 프로젝트, 학력·자격증, 목표, 역량, 업무 기록. AI는 업무 기록을 정리하거나 역량 수준을 추천할 때만 부르고, 그 결과는 저장하지 않는다
const express = require('express');
const { randomUUID } = require('crypto');
const supabase = require('../../lib/supabase');
const { requireAuth } = require('../../middleware/auth');
const { readAll } = require('../../lib/readAll');
const { aiRateLimit } = require('../../middleware/aiRateLimit');
const { answerForm } = require('../../lib/answerForm');
const { CAREER_MODEL } = require('../../lib/claudeModels');
const { kstDate } = require('../../lib/kst');
const careerLog = require('../../lib/careerLog');
const { careerGap } = require('../../lib/careerGap');
const careerSkills = require('../../lib/careerSkills');
const { CareerError, isSafe, readFields, checkPeriod, readImport } = require('../../lib/careerRules');

const router = express.Router();

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COLUMNS = {
  employment: 'id, company, department, position, job, start_month, end_month, summary, basis',
  project: 'id, employment_id, name, public_name, role, start_month, end_month, overview, duties, outcomes, techs, basis, category, scope, own_techs, decisions, problems, evidence, retro, interview',
  credential: 'id, kind, name, issuer, start_month, end_month, note',
  goal: 'id, title, due_month, status, note, area, subject, study_hours',
};
const SKILL = 'area, level, target, note, updated_at';
const PROFILE = 'headline, goal, stages, stage';
const TYPES = {
  employments: { type: 'employment', table: 'career_employments', label: '회사' },
  projects: { type: 'project', table: 'career_projects', label: '프로젝트' },
  credentials: { type: 'credential', table: 'career_credentials', label: '학력·자격증' },
  goals: { type: 'goal', table: 'career_goals', label: '목표' },
};

function check({ data, error }) {
  if (error) throw error;
  return data;
}
const notFound = (res, label) => res.status(404).json({ error: `${label}을(를) 찾을 수 없습니다.` });
/** 입력 오류는 400으로, 나머지는 공통 에러 처리로 */
const handle = (run) => async (req, res) => {
  try {
    await run(req, res);
  } catch (err) {
    if (!(err instanceof CareerError)) throw err;
    res.status(400).json({ error: err.message });
  }
};
const find = async (table, columns, id, userId) => (typeof id === 'string' && UUID_RE.test(id)
  ? check(await supabase.from(table).select(columns).eq('id', id).eq('user_id', userId).maybeSingle())
  : null);

const mine = (type, table, userId) => readAll(() => supabase.from(table).select(COLUMNS[type]).eq('user_id', userId));
const skillsOf = async (userId) => check(await supabase.from('career_skills').select(SKILL).eq('user_id', userId));
const recordsOf = (module, columns, userId) => readAll(() => supabase.from('user_module_records').select(columns)
  .eq('user_id', userId).eq('module_key', module).order('recorded_at', { ascending: false }));
const studyOf = async (userId) => careerSkills.studyBySubject(await recordsOf('learning', 'id, data, recorded_at', userId));

// GET /api/my-ai/career → 이력 전체. designs는 프로젝트에 이어 둔 AA 설계의 이름, study는 학습 기록에서 계산한 과목별 공부 시간이다
router.get('/', requireAuth, async (req, res) => {
  const [profile, skills, study, designs, employments, projects, credentials, goals] = await Promise.all([
    supabase.from('career_profiles').select(PROFILE).eq('user_id', req.user.id).maybeSingle().then(check),
    skillsOf(req.user.id),
    studyOf(req.user.id),
    readAll(() => supabase.from('aa_projects').select('id, name, career_project_id').eq('user_id', req.user.id).not('career_project_id', 'is', null)),
    ...Object.values(TYPES).map(({ type, table }) => mine(type, table, req.user.id)),
  ]);
  res.json({ data: { profile: profile ?? { headline: '', goal: '', stages: [], stage: '' }, employments, projects, credentials, goals, skills, study, designs: designs.map(({ id, name, career_project_id }) => ({ id, name, career_project_id })) } });
});

// GET /api/my-ai/career/gap?scope=marked|good → 모아 둔 채용 공고의 요구와 내 역량·이력 비교. 저장하지 않고 AI도 쓰지 않는다
router.get('/gap', requireAuth, async (req, res) => {
  const userId = req.user.id;
  const [jobs, skills, projects, credentials, logs, study] = await Promise.all([
    readAll(() => supabase.from('recruit_jobs').select('id, company, title, url, mark, deadline, closed_at, judgement').eq('user_id', userId)),
    skillsOf(userId),
    mine('project', 'career_projects', userId), mine('credential', 'career_credentials', userId),
    recordsOf('career', 'id, data, recorded_at', userId), studyOf(userId),
  ]);
  res.json({ data: careerGap({ jobs, skills, projects, credentials, logs, study, today: kstDate(), scope: req.query.scope }) });
});

// PUT /api/my-ai/career/profile
router.put('/profile', requireAuth, handle(async (req, res) => {
  const fields = readFields('profile', req.body, { partial: true });
  const data = check(await supabase.from('career_profiles')
    .upsert({ user_id: req.user.id, ...fields, updated_at: new Date().toISOString() }, { onConflict: 'user_id' })
    .select(PROFILE).single());
  res.json({ data });
}));

// POST /api/my-ai/career/skills/suggest → 영역마다 추천 수준과 이유, 근거. 저장하지 않는다
router.post('/skills/suggest', requireAuth, aiRateLimit, async (req, res) => {
  const userId = req.user.id;
  const [projects, credentials, logs, study] = await Promise.all([
    mine('project', 'career_projects', userId), mine('credential', 'career_credentials', userId),
    recordsOf('career', 'id, record_type, data, recorded_at', userId), studyOf(userId),
  ]);
  const newest = [...projects].sort((a, b) => b.start_month.localeCompare(a.start_month));
  const input = careerSkills.buildPrompt({ projects: newest, credentials, logs, study }, isSafe);
  if (!input.refs.size) return res.status(422).json({ error: '프로젝트나 업무 기록을 먼저 적어 주세요.' });
  await answerForm(res, {
    where: '커리어 역량 추천',
    ask: { userId, feature: 'career_skills', model: CAREER_MODEL, effort: 'low', maxTokens: 8000, system: careerSkills.SYSTEM, prompt: input.prompt, schema: careerSkills.SCHEMA },
    toData: (raw) => careerSkills.cleanSkills(raw, input),
  });
});

// PUT /api/my-ai/career/skills/:area { level, target, note } → 본인이 확정한 수준
router.put('/skills/:area', requireAuth, handle(async (req, res) => {
  if (!careerSkills.AREA_KEYS.includes(req.params.area)) return notFound(res, '역량');
  const fields = readFields('skill', req.body, { partial: true });
  const data = check(await supabase.from('career_skills')
    .upsert({ user_id: req.user.id, area: req.params.area, ...fields, updated_at: new Date().toISOString() }, { onConflict: 'user_id,area' })
    .select(SKILL).single());
  res.json({ data });
}));

// POST /api/my-ai/career/import → 확인을 마친 이력을 한 번에 넣는다. 있던 것은 고치지 않는다
router.post('/import', requireAuth, handle(async (req, res) => {
  const { employments, credentials } = readImport(req.body);
  const userId = req.user.id;
  for (const e of employments) {
    if (e.id && !(await find('career_employments', 'id', e.id, userId))) return notFound(res, '회사');
  }
  const rows = { career_employments: [], career_projects: [], career_credentials: credentials.map((c) => ({ ...c, id: randomUUID(), user_id: userId })) };
  for (const e of employments) {
    const employmentId = e.id ?? randomUUID();
    if (e.fields) rows.career_employments.push({ ...e.fields, id: employmentId, user_id: userId });
    rows.career_projects.push(...e.projects.map((p) => ({ ...p, id: randomUUID(), employment_id: employmentId, user_id: userId })));
  }

  const done = [];
  try {
    for (const [table, list] of Object.entries(rows)) {
      if (!list.length) continue;
      check(await supabase.from(table).insert(list));
      done.push(table);
    }
  } catch (err) {
    // 절반만 들어간 채 남지 않게, 이번에 넣은 것만 지운다
    for (const table of done.reverse()) {
      const { error } = await supabase.from(table).delete().eq('user_id', userId).in('id', rows[table].map((r) => r.id));
      if (error) console.error('커리어 일괄 등록 되돌리기 실패:', table, error.code);
    }
    throw err;
  }
  res.status(201).json({ data: { employments: rows.career_employments.length, projects: rows.career_projects.length, credentials: rows.career_credentials.length } });
}));

for (const [path, { type, table, label }] of Object.entries(TYPES)) {
  /** 프로젝트가 붙을 회사. 보내지 않았으면 undefined, 내 회사가 아니면 null */
  const employmentOf = async (req) => {
    if (type !== 'project' || req.body?.employment_id === undefined) return undefined;
    return (await find('career_employments', 'id', req.body.employment_id, req.user.id))?.id ?? null;
  };

  router.post(`/${path}`, requireAuth, handle(async (req, res) => {
    const fields = readFields(type, req.body);
    const employmentId = await employmentOf(req);
    if (type === 'project') {
      if (!employmentId) return notFound(res, '회사');
      fields.employment_id = employmentId;
    }
    const data = check(await supabase.from(table).insert({ ...fields, user_id: req.user.id }).select(COLUMNS[type]).single());
    res.status(201).json({ data });
  }));

  router.patch(`/${path}/:id`, requireAuth, handle(async (req, res) => {
    const old = await find(table, type === 'goal' ? 'id' : 'id, start_month, end_month', req.params.id, req.user.id);
    if (!old) return notFound(res, label);
    const employmentId = await employmentOf(req);
    if (employmentId === null) return notFound(res, '회사');
    const fields = readFields(type, req.body, { partial: true, allowEmpty: !!employmentId });   // 회사만 옮길 수도 있다
    checkPeriod({ ...old, ...fields });
    if (employmentId) fields.employment_id = employmentId;
    const data = check(await supabase.from(table).update({ ...fields, updated_at: new Date().toISOString() })
      .eq('id', old.id).eq('user_id', req.user.id).select(COLUMNS[type]).maybeSingle());
    if (!data) return notFound(res, label);
    res.json({ data });
  }));

  // 회사를 지우면 그 회사의 프로젝트도 함께 지워진다 (DB의 on delete cascade)
  router.delete(`/${path}/:id`, requireAuth, handle(async (req, res) => {
    if (!(await find(table, 'id', req.params.id, req.user.id))) return notFound(res, label);
    check(await supabase.from(table).delete().eq('id', req.params.id).eq('user_id', req.user.id));
    res.json({ success: true });
  }));
}

// 업무 기록은 다른 모듈의 기록과 같은 테이블(user_module_records)에 있다. 목록과 삭제는 /api/my-ai/records가 맡는다
const LOG_COLUMNS = 'id, module_key, record_type, data, recorded_at, created_at';
const findLog = async (id, userId) => {
  const log = await find('user_module_records', LOG_COLUMNS, id, userId);
  return log?.module_key === 'career' ? log : null;
};
const saveLog = async (id, userId, values) => check(await supabase.from('user_module_records').update(values)
  .eq('id', id).eq('user_id', userId).select(LOG_COLUMNS).maybeSingle());

// POST /api/my-ai/career/logs/draft { text, recorded_at } → 정리한 후보. 저장하지 않는다
router.post('/logs/draft', requireAuth, aiRateLimit, handle(async (req, res) => {
  const text = careerLog.readText(req.body);
  const date = careerLog.isDate(req.body.recorded_at) ? req.body.recorded_at : kstDate();
  const candidates = careerLog.candidatesFor(await mine('project', 'career_projects', req.user.id), date);
  await answerForm(res, {
    where: '커리어 업무 기록 정리',
    ask: { userId: req.user.id, feature: 'career_log', model: CAREER_MODEL, effort: 'low', maxTokens: 6000, system: careerLog.SYSTEM, prompt: careerLog.buildPrompt(text, candidates), schema: careerLog.SCHEMA },
    toData: (raw) => careerLog.cleanSuggestion(raw, text, candidates),
  });
}));

/** 연결할 프로젝트. 비어 있으면 null, 내 것이 아니면 undefined */
const projectOf = async (req) => (req.body?.project_id ? (await find('career_projects', 'id', req.body.project_id, req.user.id))?.id : null);

router.post('/logs', requireAuth, handle(async (req, res) => {
  const log = careerLog.readLog(req.body);
  const project_id = await projectOf(req);
  if (project_id === undefined) return notFound(res, '프로젝트');
  const data = check(await supabase.from('user_module_records')
    .insert({ ...log, data: { ...log.data, project_id }, user_id: req.user.id, module_key: 'career' }).select(LOG_COLUMNS).single());
  res.status(201).json({ data });
}));

router.patch('/logs/:id', requireAuth, handle(async (req, res) => {
  const old = await findLog(req.params.id, req.user.id);
  if (!old) return notFound(res, '기록');
  const log = careerLog.readLog(req.body);
  const project_id = await projectOf(req);
  if (project_id === undefined) return notFound(res, '프로젝트');
  const data = await saveLog(old.id, req.user.id, { ...log, data: { ...old.data, ...log.data, project_id } });
  if (!data) return notFound(res, '기록');
  res.json({ data });
}));

// POST /api/my-ai/career/logs/:id/apply { project_id, section, text | index } → 확인한 문장이나 의사결정 하나를 프로젝트에 더한다
router.post('/logs/:id/apply', requireAuth, handle(async (req, res) => {
  const { section, index, text: sentence } = careerLog.readApply(req.body);
  const log = await findLog(req.params.id, req.user.id);
  if (!log) return notFound(res, '기록');
  const project = await find('career_projects', `${COLUMNS.project}, updated_at`, req.body.project_id, req.user.id);
  if (!project) return notFound(res, '프로젝트');

  const decision = section === 'decisions' ? log.data?.decisions?.[index] : null;
  if (section === 'decisions' && !decision) return notFound(res, '의사결정');
  const text = decision ? decision.title : sentence;
  const old = project[section] ?? [];
  const has = decision ? old.some((d) => Object.keys(decision).every((k) => d[k] === decision[k])) : old.includes(text);

  // 이미 있는 문장이면 다시 넣지 않는다 (기록 표시만 실패했을 때 다시 눌러도 된다)
  if (!has) {
    const fields = readFields('project', { [section]: [...old, decision ?? text] }, { partial: true });
    const saved = check(await supabase.from('career_projects').update({ ...fields, updated_at: new Date().toISOString() })
      .eq('id', project.id).eq('user_id', req.user.id).eq('updated_at', project.updated_at).select('id').maybeSingle());
    if (!saved) return res.status(409).json({ error: '그사이 프로젝트가 바뀌었습니다. 다시 시도해 주세요.' });
  }
  const data = await saveLog(log.id, req.user.id, { data: { ...log.data, project_id: project.id, applied: { project_id: project.id, section, text } } });
  if (!data) return notFound(res, '기록');
  res.json({ data });
}));

module.exports = router;
