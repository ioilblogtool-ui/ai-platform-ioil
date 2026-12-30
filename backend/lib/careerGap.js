// 공고가 요구하는 역량과 내 수준·이력을 견준다 (순수 로직). AI를 쓰지 않고 공고와 이력에서 같은 단어를 찾는다.
const { AREA_KEYS } = require('./careerSkills');
const { WORDS } = require('./recruit/needs');

const MARKED = ['interest', 'applied'];
const GOOD = ['추천', '검토'];
const WORK_LEVEL = 3;      // 자격요건과 담당업무는 실무에서 해 본 것(L3 프로젝트 적용)을 바란다고 본다
const MAX_JOBS = 30;
const MAX_NAMES = 3;

const isOpen = (job, today) => !job.closed_at && !(job.deadline && job.deadline < today);
/** 견줄 공고. marked: 관심·지원으로 표시한 것(마감 포함), good: 열려 있는 추천·검토 공고 */
const inScope = {
  marked: (job) => MARKED.includes(job.mark),
  good: (job, today) => job.mark !== 'hidden' && isOpen(job, today) && GOOD.includes(job.judgement?.verdict),
};

const textOf = (values) => values.flat(3).flatMap((v) => (v && typeof v === 'object' ? Object.values(v) : [v])).filter((v) => typeof v === 'string').join('\n');
const projectText = (p) => textOf([p.name, p.role, p.scope, p.overview, p.duties ?? [], p.outcomes ?? [], p.techs ?? [], p.own_techs ?? [], p.decisions ?? [], p.problems ?? []]);
/** 단어마다 내 이력 어디에 있는지. 프로젝트 → 업무 기록 → 학습·자격증 순서로 센 근거를 고른다 */
function evidenceOf({ projects, logs, credentials, study }) {
  const groups = [
    ['project', projects.map((p) => [p.name, projectText(p)])],
    ['log', logs.map(({ data }) => [data?.title ?? '', textOf([data?.title, data?.detail, data?.sentence, data?.outcomes ?? [], data?.skills ?? [], data?.techs ?? []])])],
    ['study', [...credentials.filter((c) => c.kind !== 'education').map((c) => [c.name, c.name]), ...study.map((s) => [s.subject, s.subject])]],
  ];
  return new Map(WORDS.map(({ name, re }) => {
    for (const [kind, items] of groups) {
      const names = items.filter(([, text]) => re.test(text)).map(([label]) => label);
      if (names.length) return [name, { kind, count: names.length, names: names.slice(0, MAX_NAMES) }];
    }
    return [name, null];
  }));
}

/** 요구가 없으면 none, 수준을 정하지 않았으면 unset, 실무 수준에 못 미치면 short */
function statusOf({ must, prefer, level }) {
  if (!must && !prefer) return 'none';
  if (!level) return 'unset';
  return must && level < WORK_LEVEL ? 'short' : 'ok';
}
const ORDER = { short: 0, unset: 1, ok: 2, none: 3 };

/**
 * @param scope 'marked' | 'good'. 없으면 표시한 공고가 있을 때 marked
 * @returns {{ scope, counts, total, unread, areas, jobs }}  unread: 본문을 읽지 못했거나 아직 요구를 뽑지 않은 공고
 */
function careerGap({ jobs, skills, today, scope, ...career }) {
  const counts = Object.fromEntries(Object.entries(inScope).map(([key, test]) => [key, jobs.filter((j) => test(j, today)).length]));
  const chosen = Object.hasOwn(inScope, String(scope)) ? scope : counts.marked ? 'marked' : 'good';
  const all = jobs.filter((j) => inScope[chosen](j, today));
  const read = all.filter((j) => Array.isArray(j.judgement?.needs));
  const have = evidenceOf(career);

  const areas = AREA_KEYS.map((area) => {
    const of = (must) => read.filter((j) => j.judgement.needs.some((n) => n.area === area && n.must === must));
    const mustJobs = of(true);
    const words = WORDS.filter((w) => w.area === area).map(({ name }) => ({
      name, have: have.get(name),
      count: read.filter((j) => j.judgement.needs.some((n) => n.area === area && n.words.includes(name))).length,
    })).filter((w) => w.count).sort((a, b) => b.count - a.count);
    const mine = skills.find((s) => s.area === area);
    const row = { area, must: mustJobs.length, prefer: of(false).filter((j) => !mustJobs.includes(j)).length, level: mine?.level ?? null, target: mine?.target ?? null, words };
    return { ...row, status: statusOf(row) };
  }).sort((a, b) => ORDER[a.status] - ORDER[b.status] || b.must - a.must || b.prefer - a.prefer);

  const short = new Set(areas.filter((a) => a.status === 'short').map((a) => a.area));
  const rows = read.map((j) => {
    const missing = (must) => j.judgement.needs.filter((n) => n.must === must)
      .map((n) => ({ area: n.area, quote: n.quote, words: n.words.filter((w) => !have.get(w)) })).filter((n) => n.words.length || (must && short.has(n.area)));
    return {
      id: j.id, company: j.company, title: j.title, url: j.url, mark: j.mark ?? null, deadline: j.deadline ?? null, closed: !isOpen(j, today), score: j.judgement.score ?? null,
      need: missing(true), prefer: missing(false),
    };
  }).sort((a, b) => Number(a.closed) - Number(b.closed) || a.need.length - b.need.length || (b.score ?? -1) - (a.score ?? -1));
  return { scope: chosen, counts, total: all.length, unread: all.length - read.length, areas, jobs: rows.slice(0, MAX_JOBS), more: Math.max(0, rows.length - MAX_JOBS) };
}

module.exports = { careerGap, evidenceOf, inScope, projectText };
