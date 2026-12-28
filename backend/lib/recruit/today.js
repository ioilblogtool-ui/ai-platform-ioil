// 오늘 볼 공고: 통합 홈과 나만의 AI 홈이 같은 내용을 보인다
const supabase = require('../supabase');
const { readAll } = require('../readAll');
const { deadlineJobs, newRecommended, isOpen, kstDayStart } = require('../home');

const check = ({ data, error }) => { if (error) throw error; return data; };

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

/** count는 아직 지원할 수 있는 관심 공고 수 */
async function loadRecruitToday(userId, now) {
  const [interested, fresh] = await Promise.all([
    readAll(() => supabase.from('recruit_jobs').select('id, company, title, deadline, closed_at').eq('user_id', userId).eq('mark', 'interest')),
    loadNewJobs(userId, now),
  ]);
  return { count: interested.filter((j) => isOpen(j, now)).length, groups: [deadlineJobs(interested, now), fresh] };
}

module.exports = { loadRecruitToday };
