// 통합 홈(/portal): 네 서비스에서 오늘 확인할 것과 서비스별 개수를 모은다
const express = require('express');
const supabase = require('../lib/supabase');
const { requireAuth } = require('../middleware/auth');
const { readAll } = require('../lib/readAll');
const { alertError, errorKind } = require('../lib/errorAlert');
const { expireStaleJobs } = require('../lib/generationJobs');
const { failedJobs, pendingDocuments, deadlineJobs, newRecommended, approvedImprovements, isOpen, kstDayStart } = require('../lib/home');

const router = express.Router();

const check = ({ data, error }) => { if (error) throw error; return data; };
/** 이 사용자의 행 개수. 행은 받지 않는다 */
async function count(table, userId, filter) {
  const { count: n, error } = await filter(supabase.from(table).select('id', { count: 'exact', head: true }).eq('user_id', userId));
  if (error) throw error;
  return n ?? 0;
}

async function loadOps(userId) {
  await expireStaleJobs(userId); // 서버 재시작으로 끊긴 작업도 실패로 보이게
  const [jobs, documents, active] = await Promise.all([
    readAll(() => supabase.from('generation_jobs')
      .select('id, content_item_id, job_type, status, updated_at, content_items(title, status)').eq('user_id', userId)),
    readAll(() => supabase.from('documents')
      .select('id, content_item_id, doc_type, status, updated_at, content_items(title, status)').eq('user_id', userId)),
    count('content_items', userId, (q) => q.in('status', ['idea', 'planned', 'designed', 'ready_dev', 'in_dev'])),
  ]);
  return { count: active, groups: [failedJobs(jobs), pendingDocuments(documents)] };
}

async function loadNewJobs(userId, now) {
  const [last] = check(await supabase.from('recruit_sources').select('last_success_at').eq('user_id', userId)
    .not('last_success_at', 'is', null).order('last_success_at', { ascending: false }).limit(1));
  if (!last) return newRecommended([], null, new Set(), now);
  const dayStart = kstDayStart(last.last_success_at);
  const jobs = await readAll(() => supabase.from('recruit_jobs')
    .select('id, source_key, mark, deadline, closed_at, judgement').eq('user_id', userId).gte('first_seen_at', dayStart));
  const sources = [...new Set(jobs.map((j) => j.source_key))];
  const seenBefore = await Promise.all(sources.map(async (key) => check(await supabase.from('recruit_jobs').select('id')
    .eq('user_id', userId).eq('source_key', key).lt('first_seen_at', dayStart).limit(1)).length > 0));
  return newRecommended(jobs, last.last_success_at, new Set(sources.filter((_, i) => !seenBefore[i])), now);
}

async function loadMy(userId, now) {
  const [interested, fresh] = await Promise.all([
    readAll(() => supabase.from('recruit_jobs').select('id, company, title, deadline, closed_at').eq('user_id', userId).eq('mark', 'interest')),
    loadNewJobs(userId, now),
  ]);
  return { count: interested.filter((j) => isOpen(j, now)).length, groups: [deadlineJobs(interested, now), fresh] };
}

async function loadAa(userId) {
  return { count: await count('aa_projects', userId, (q) => q.eq('status', 'active')), groups: [] };
}

async function loadCasebook(userId) {
  const [left, approved] = await Promise.all([
    count('cb_improvements', userId, (q) => q.neq('status', 'verified')),
    readAll(() => supabase.from('cb_improvements').select('id, updated_at').eq('user_id', userId).eq('status', 'approved')),
  ]);
  return { count: left, groups: [approvedImprovements(approved)] };
}

const SERVICES = { ops: loadOps, my: loadMy, aa: loadAa, casebook: loadCasebook };

// GET /api/home → { data: { services: { ops: { count, groups } | null, … } } }
// 한 서비스를 못 불러와도 나머지는 보낸다. 실패한 서비스는 null
router.get('/', requireAuth, async (req, res) => {
  const now = Date.now();
  const entries = await Promise.all(Object.entries(SERVICES).map(async ([key, load]) => {
    try {
      return [key, await load(req.user.id, now)];
    } catch (err) {
      console.error(`[home] ${key} 요약 실패:`, err.message);
      alertError({ where: `통합 홈: ${key}`, kind: errorKind(err) });
      return [key, null];
    }
  }));
  res.json({ data: { services: Object.fromEntries(entries) } });
});

module.exports = router;
