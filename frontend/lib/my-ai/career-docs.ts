// 커리어 문서: 이력과 업무 기록에서 초안을 만들고, 빠진 것을 찾는다 (순수 함수, AI를 쓰지 않는다).
// 종류와 글자 수 한도는 backend/lib/careerDocs.js와 같아야 한다 (test/my-ai/career-docs.test.mjs)
import { BASIS_LABEL, GOAL_LABEL, KIND_LABEL, KINDS, byRecent, mainTechs, missingOf, showMonth, showPeriod, sortGoals, timeline, type Career, type Project } from './career.ts';
import { careerMarkdown } from './career-markdown.ts';
import { sentencesOf, type LogData } from './career-log.ts';

export type DocKind = 'resume' | 'experience' | 'review';
/** 초안을 만들 때 고른 것. open이면 공개용 이름을 쓴다. from·to는 성과평가의 기간 */
export interface DocSettings { project_ids: string[]; open: boolean; from: string | null; to: string | null; job_id: string | null }
export interface DocListItem { id: string; kind: DocKind; title: string; created_at: string; updated_at: string }
export interface CareerDoc extends DocListItem { content: string; settings: DocSettings }
export interface DocJob { id: string; company: string; title: string; marked: boolean; words: { name: string; must: boolean; project_ids: string[] }[] }
export interface DocIntro { summary: string; points: { text: string; evidence: string[] }[]; unsupported: string[] }
export interface Log { id: string; record_type: string | null; recorded_at: string; data: LogData }

export const DOC_LABEL: Record<DocKind, string> = { resume: '이력서', experience: '경력기술서', review: '성과평가 자료' };
export const DOC_KINDS = Object.keys(DOC_LABEL) as DocKind[];
export const MAX_CONTENT = 30000;
const RESUME_PROJECTS = 8;
const RESUME_LINES = 3;
const RESUME_TECHS = 20;
/** 성과평가에 넣지 않는 기록 */
const PRIVATE_TYPES = ['피드백', '네트워킹', '목표'];

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();
const nameOf = (p: Project, open: boolean) => (open && p.public_name ? p.public_name : p.name);
const hasNumber = (text: string) => /\d/.test(text);
/** 숫자가 있는 문장을 앞에 둔다 */
const numbersFirst = (list: string[]) => [...list].sort((a, b) => Number(hasNumber(b)) - Number(hasNumber(a)));

/** 오늘이 든 반기. 1월과 7월에는 막 끝난 반기 */
export function halfYear(today: string) {
  const [year, month] = today.split('-').map(Number);
  if (month === 1) return { from: `${year - 1}-07`, to: `${year - 1}-12` };
  return month <= 7 ? { from: `${year}-01`, to: `${year}-06` } : { from: `${year}-07`, to: `${year}-12` };
}

/** 공고가 바라는 단어가 많이 나오는 프로젝트부터. 자격요건은 우대보다 무겁게 센다 */
export function rankFor(job: DocJob, projects: Project[]) {
  return projects.map((p) => {
    const words = job.words.filter((w) => w.project_ids.includes(p.id));
    return { id: p.id, words: words.map((w) => w.name), score: words.reduce((n, w) => n + (w.must ? 2 : 1), 0) };
  }).filter((r) => r.score).sort((a, b) => b.score - a.score);
}
export const missingFor = (job: DocJob) => job.words.filter((w) => !w.project_ids.length);

/** 처음 골라 둘 프로젝트. 공고를 고르면 맞는 것, 이력서는 성과가 있는 최근 것 몇 개, 경력기술서는 모두 */
export function pickProjects(kind: DocKind, projects: Project[], job?: DocJob | null) {
  if (job) return rankFor(job, projects).slice(0, RESUME_PROJECTS).map((r) => r.id);
  const recent = [...projects].sort(byRecent);
  if (kind !== 'resume') return recent.map((p) => p.id);
  return recent.sort((a, b) => Number(!!b.outcomes.length) - Number(!!a.outcomes.length)).slice(0, RESUME_PROJECTS).map((p) => p.id);
}

export const inPeriod = (logs: Log[], { from, to }: DocSettings) => logs
  .filter(({ recorded_at }) => (!from || recorded_at.slice(0, 7) >= from) && (!to || recorded_at.slice(0, 7) <= to))
  .sort((a, b) => a.recorded_at.localeCompare(b.recorded_at));

function credentialLines(career: Career) {
  return KINDS.flatMap((kind) => career.credentials.filter((c) => c.kind === kind).sort(byRecent).map((c) => {
    const detail = [showPeriod(c.start_month, c.end_month, ''), c.issuer].map((t) => t.trim()).filter(Boolean).join(', ');
    return `- ${KIND_LABEL[kind]}: ${oneLine(c.name)}${detail ? ` (${detail})` : ''}`;
  }));
}

function resume(career: Career, { project_ids, open }: DocSettings) {
  const chosen = career.projects.filter((p) => project_ids.includes(p.id));
  const out = ['# 이력서', ''];
  if (career.profile.headline) out.push(oneLine(career.profile.headline), '');
  const techs = mainTechs(chosen, RESUME_TECHS);
  if (techs.length) out.push('## 기술', '', techs.join(', '), '');
  if (career.employments.length) out.push('## 경력', '');
  for (const { employment: e, projects } of timeline(career)) {
    const where = [e.department, e.position, e.job].filter(Boolean).join(' · ');
    out.push(`### ${e.company} (${showPeriod(e.start_month, e.end_month, '재직 중')})`, '');
    if (where) out.push(where, '');
    for (const p of projects.filter((x) => project_ids.includes(x.id))) {
      const lines = p.outcomes.length ? numbersFirst(p.outcomes) : p.duties;
      out.push(`**${oneLine(nameOf(p, open))}** (${showPeriod(p.start_month, p.end_month, '진행 중')})${p.role ? ` · ${oneLine(p.role)}` : ''}`, '');
      if (lines.length) out.push(...lines.slice(0, RESUME_LINES).map((l) => `- ${oneLine(l)}`), '');
    }
  }
  const credentials = credentialLines(career);
  if (credentials.length) out.push('## 학력·자격증', '', ...credentials, '');
  return out.join('\n');
}

function review(career: Career, logs: Log[], settings: DocSettings) {
  const { from, to, open } = settings;
  const mine = inPeriod(logs, settings).filter((l) => !PRIVATE_TYPES.includes(l.record_type ?? ''));
  const project = (l: Log) => career.projects.find((p) => p.id === l.data.project_id);
  const out = [`# 성과평가 자료 (${showMonth(from)} ~ ${showMonth(to)})`, ''];

  const outcomes = mine.flatMap((l) => (l.data.outcomes ?? []).map((text) => {
    const p = project(l);
    return `${oneLine(text)} (${[p && oneLine(nameOf(p, open)), showMonth(l.recorded_at.slice(0, 7))].filter(Boolean).join(', ')})`;
  }));
  if (outcomes.length) out.push('## 주요 성과', '', ...numbersFirst(outcomes).map((t) => `- ${t}`), '');

  const groups = new Map<string, string[]>();
  for (const l of mine) {
    const p = project(l);
    const text = oneLine(l.data.sentence || l.data.title || '');
    if (text) groups.set(p ? oneLine(nameOf(p, open)) : '', [...(groups.get(p ? oneLine(nameOf(p, open)) : '') ?? []), text]);
  }
  if (groups.size) out.push('## 한 일', '');
  for (const [name, lines] of [...groups].sort(([a], [b]) => Number(!a) - Number(!b))) out.push(`### ${name || '그 밖의 일'}`, '', ...[...new Set(lines)].map((t) => `- ${t}`), '');

  const decisions = mine.flatMap((l) => l.data.decisions ?? []);
  if (decisions.length) out.push('## 기술적 의사결정', '', ...decisions.map((d) => `- ${[`**${oneLine(d.title)}**`, d.choice && `선택: ${oneLine(d.choice)}`, d.reason && `이유: ${oneLine(d.reason)}`, d.result && `결과: ${oneLine(d.result)}`].filter(Boolean).join(' / ')}`), '');

  const goals = sortGoals(career.goals.filter((g) => g.status === 'doing' || (g.due_month && (!from || g.due_month >= from) && (!to || g.due_month <= to))));
  if (goals.length) out.push('## 목표', '', ...goals.map((g) => `- ${oneLine(g.title)} — ${GOAL_LABEL[g.status]}${g.due_month ? ` (기한 ${showMonth(g.due_month)})` : ''}`), '');
  return out.join('\n');
}

/** 저장한 이력과 기록만으로 만든 초안. 확인 상태·연봉·근거·회고·면접 준비는 넣지 않는다 */
export function makeDraft(kind: DocKind, settings: DocSettings, career: Career, logs: Log[]) {
  if (kind === 'resume') return resume(career, settings);
  if (kind === 'review') return review(career, logs, settings);
  return careerMarkdown({ ...career, projects: career.projects.filter((p) => settings.project_ids.includes(p.id)) }, { open: settings.open, notes: false });
}

/** 제출하기 전에 볼 것. project가 있으면 그 프로젝트를 고치면 된다 */
export interface DocCheck { text: string; project?: string }
export function checkDoc(kind: DocKind, settings: DocSettings, career: Career, logs: Log[], content: string): DocCheck[] {
  const out: DocCheck[] = [];
  if (content.length > MAX_CONTENT) out.push({ text: `글이 ${content.length.toLocaleString()}자입니다. ${MAX_CONTENT.toLocaleString()}자까지 저장할 수 있습니다` });
  if (settings.open) {
    const left = career.projects.filter((p) => p.public_name && !p.public_name.includes(p.name) && content.includes(p.name));
    for (const p of left) out.push({ project: p.id, text: `공개용 이름이 있는 프로젝트의 본래 이름이 글에 있습니다: ${p.name}` });
  }
  if (kind === 'review') {
    const all = inPeriod(logs, settings);
    const mine = all.filter((l) => !PRIVATE_TYPES.includes(l.record_type ?? ''));
    const count = (label: string, list: Log[]) => { if (list.length) out.push({ text: `${label} ${list.length}건` }); };
    if (!all.length) out.push({ text: '이 기간에 업무 기록이 없습니다' });
    count('확인할 질문이 남은 기록', mine.filter((l) => l.data.questions?.length));
    count('성과를 적지 않은 기록', mine.filter((l) => !l.data.outcomes?.length));
    count('프로젝트를 잇지 않은 기록', mine.filter((l) => !career.projects.some((p) => p.id === l.data.project_id)));
    count(`넣지 않은 기록(${PRIVATE_TYPES.join('·')})`, all.filter((l) => !mine.includes(l)));
    return out;
  }
  for (const e of career.employments.filter((x) => x.basis === 'guess' || x.basis === 'check')) out.push({ text: `${e.company}: '${BASIS_LABEL[e.basis]}'로 표시한 회사입니다` });
  for (const p of career.projects.filter((x) => settings.project_ids.includes(x.id)).sort(byRecent)) {
    const wanted = kind === 'resume' ? ['role', 'outcomes', 'numbers'] : ['role', 'outcomes', 'numbers', 'techs', 'decisions', 'evidence'];
    const missing = missingOf(p).filter((m) => wanted.includes(m.key) && !(m.key === 'numbers' && !p.outcomes.length)).map((m) => m.label);
    const notes = [
      (p.basis === 'guess' || p.basis === 'check') && `'${BASIS_LABEL[p.basis]}'로 표시함`,
      settings.open && !p.public_name && '공개용 이름이 없어 본래 이름이 들어감',
      missing.length > 0 && `비어 있음: ${missing.join(', ')}`,
    ].filter(Boolean);
    if (notes.length) out.push({ project: p.id, text: `${p.name} — ${notes.join(' / ')}` });
  }
  return out;
}

const INTRO: Record<DocKind, [string, string]> = { resume: ['소개', '핵심 역량'], experience: ['소개', '핵심 역량'], review: ['종합 의견', '주요 기여'] };
/** 확인한 소개 글을 첫 항목 앞에 넣는다. 이미 있으면 바꾼다. 비워 둔 것은 건드리지 않는다 */
export function putIntro(content: string, kind: DocKind, { summary, points }: { summary: string; points: string[] }) {
  const parts: [string, string[]][] = [];
  if (summary.trim()) parts.push([INTRO[kind][0], [summary.trim()]]);
  if (points.length) parts.push([INTRO[kind][1], points.map((p) => `- ${oneLine(p)}`)]);
  const lines = content.replace(/\r\n?/g, '\n').split('\n');
  const names = parts.map(([name]) => `## ${name}`);
  const kept: string[] = [];
  let dropping = false;
  for (const line of lines) {
    if (/^#{1,2}\s/.test(line)) dropping = names.includes(line.trim());
    if (!dropping) kept.push(line);
  }
  // 소개만 바꿀 때 남아 있는 핵심 역량보다 앞에, 핵심 역량만 바꿀 때 남아 있는 소개보다 뒤에 둔다
  const first = kept.findIndex((l) => /^##\s/.test(l) && !(parts[0]?.[0] === INTRO[kind][1] && l.trim() === `## ${INTRO[kind][0]}`));
  const at = first < 0 ? kept.length : first;
  const block = parts.flatMap(([name, body]) => [`## ${name}`, '', ...body, '']);
  if (at && kept[at - 1].trim()) block.unshift('');
  return [...kept.slice(0, at), ...block, ...kept.slice(at)].join('\n');
}

/** "이력서 v2"의 다음 이름 */
export function nextTitle(title: string) {
  const m = /^(.*?)\s*v(\d+)$/.exec(title.trim());
  return m ? `${m[1]} v${Number(m[2]) + 1}`.trim() : `${title.trim()} v2`;
}
export const fileName = (title: string, ext: string) => `${title.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim() || '커리어 문서'}.${ext}`;
