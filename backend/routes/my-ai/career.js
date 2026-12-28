// 나만의 AI 커리어: 프로필, 회사, 프로젝트, 학력·자격증. AI를 부르지 않는다
const express = require('express');
const { randomUUID } = require('crypto');
const supabase = require('../../lib/supabase');
const { requireAuth } = require('../../middleware/auth');
const { readAll } = require('../../lib/readAll');
const { CareerError, readFields, checkPeriod, readImport } = require('../../lib/careerRules');

const router = express.Router();

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COLUMNS = {
  employment: 'id, company, department, position, job, start_month, end_month, summary, basis',
  project: 'id, employment_id, name, public_name, role, start_month, end_month, overview, duties, outcomes, techs, basis',
  credential: 'id, kind, name, issuer, start_month, end_month, note',
};
const TYPES = {
  employments: { type: 'employment', table: 'career_employments', label: '회사' },
  projects: { type: 'project', table: 'career_projects', label: '프로젝트' },
  credentials: { type: 'credential', table: 'career_credentials', label: '학력·자격증' },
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

// GET /api/my-ai/career → 이력 전체
router.get('/', requireAuth, async (req, res) => {
  const mine = (type, table) => readAll(() => supabase.from(table).select(COLUMNS[type]).eq('user_id', req.user.id));
  const [profile, employments, projects, credentials] = await Promise.all([
    supabase.from('career_profiles').select('headline, goal').eq('user_id', req.user.id).maybeSingle().then(check),
    ...Object.values(TYPES).map(({ type, table }) => mine(type, table)),
  ]);
  res.json({ data: { profile: profile ?? { headline: '', goal: '' }, employments, projects, credentials } });
});

// PUT /api/my-ai/career/profile
router.put('/profile', requireAuth, handle(async (req, res) => {
  const fields = readFields('profile', req.body, { partial: true });
  const data = check(await supabase.from('career_profiles')
    .upsert({ user_id: req.user.id, ...fields, updated_at: new Date().toISOString() }, { onConflict: 'user_id' })
    .select('headline, goal').single());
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
    const old = await find(table, 'id, start_month, end_month', req.params.id, req.user.id);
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

module.exports = router;
