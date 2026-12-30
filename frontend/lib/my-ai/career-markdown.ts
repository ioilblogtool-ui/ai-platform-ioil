// 이력서·경력기술서 Markdown을 회사와 프로젝트로 나누고, 저장한 이력을 같은 형식으로 내보낸다 (순수 함수).
// AI를 쓰지 않고 브라우저 안에서만 읽는다. 읽지 못한 줄은 버리지 않고 이유와 함께 돌려준다.
// 인용문(>)은 메모로 보고 넣지 않는다. 연봉처럼 이력서에 싣지 않을 내용을 적어 두는 곳이라서다
import { type Career, type CredentialFields, type EmploymentFields, type ProjectFields, KIND_LABEL, KINDS, showMonth, showPeriod, techsOf, timeline } from './career.ts';

export interface ParsedEmployment extends EmploymentFields { projects: ProjectFields[] }
export interface ParsedCareer { employments: ParsedEmployment[]; credentials: CredentialFields[]; skipped: { line: number; text: string; reason: string }[] }

const DATE = String.raw`(\d{4})\s*[.\-/년]\s*(\d{1,2})월?`;
const RANGE = new RegExp(`${DATE}\\s*(?:[~∼～–—]|\\s-\\s)\\s*(?:${DATE}|(\\d{1,2})(?![\\d.])월?|(재직\\s*중|현재|진행\\s*중))?`);
const month = (y: string, m: string) => (Number(m) >= 1 && Number(m) <= 12 && /^(19|20)/.test(y) ? `${y}-${m.padStart(2, '0')}` : null);

/** "2019.05 ~ 2021.03", "2019.01~04", "2021.04 ~ 재직 중" */
export function readPeriod(text: string) {
  const m = RANGE.exec(text);
  if (!m) return null;
  const from = month(m[1], m[2]);
  const to = m[3] ? month(m[3], m[4]) : m[5] ? month(m[1], m[5]) : null;
  if (!from || ((m[3] || m[5]) && !to) || (to && to < from)) return null;
  return { start_month: from, end_month: to, at: m.index, length: m[0].length };
}

const plain = (text: string) => text.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/(\*\*|__|`)/g, '').replace(/\s+/g, ' ').trim();
const cells = (line: string) => line.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => plain(c.replace(/\\\|/g, '|')));
const bullet = /^\s*(?:[-*•+]|\d+[.)])\s+(.*)$/;
/** "가 / 나 / 다"로 이어 쓴 글을 줄로 나눈다. A/B처럼 붙여 쓴 것은 두고, 괄호 안도 나누지 않는다 */
function splitInline(text: string) {
  const out = [''];
  let depth = 0;
  for (const part of text.split(/(\s\/\s|[()])/)) {
    if (part === '(') depth += 1;
    if (part === ')') depth = Math.max(0, depth - 1);
    if (/^\s\/\s$/.test(part) && !depth) out.push(''); else out[out.length - 1] += part;
  }
  return out.map((t) => t.trim()).filter(Boolean);
}

type ListSlot = 'decisions' | 'problems' | 'interview';
type Slot = 'overview' | 'duties' | 'outcomes' | 'techs' | 'role' | 'public_name' | 'job' | DetailSlot;
type DetailSlot = 'category' | 'scope' | 'own_techs' | 'evidence' | 'retro' | ListSlot;
/** 여러 칸으로 된 항목. 첫 칸이 나오면 새 항목이다 */
const PARTS: Record<ListSlot, [string, string][]> = {
  decisions: [['title', '정한 것'], ['options', '대안'], ['choice', '선택'], ['reason', '이유'], ['result', '결과']],
  problems: [['title', '문제'], ['action', '조치'], ['result', '결과']],
  interview: [['question', '질문'], ['answer', '답변']],
};
// 굵게 쓴 이름만 받는다. 흔한 말이라 "문제 해결: …"처럼 풀어 쓴 줄은 앞 칸에 둔다
const DETAILS: [DetailSlot, string][] = [
  ['category', '사업 유형'], ['scope', '담당 범위'], ['own_techs', '직접 설계한 기술'], ['decisions', '기술적 의사결정'],
  ['problems', '문제 해결'], ['evidence', '근거'], ['retro', '회고'], ['interview', '면접 준비'],
];
const SLOTS: [Slot, RegExp][] = [
  ['overview', /^(프로젝트\s*)?(개요|설명|내용)$/], ['duties', /^(담당\s*업무|주요\s*업무|주요\s*역할|한\s*일|수행\s*업무)$/],
  ['outcomes', /^(주요\s*|핵심\s*)?성과$/], ['techs', /^((사용\s*|보유\s*)?기술(\s*스택)?|개발\s*환경)$/],
  ['role', /^역할$/], ['public_name', /^공개용\s*이름$/], ['job', /^직무$/],
];
const slotOf = (label: string) => SLOTS.find(([, re]) => re.test(label.trim()))?.[0];
const LABEL = /^\s*(?:[-*•]\s+)?(?:\*\*([^*]{1,20}?)\s*:?\*\*\s*:?|([가-힣 ]{2,10}):)\s*(.*)$/;
const POSITION = /(?:^|\s)((?:사원|주임|대리|과장|차장|부장|선임|책임|수석|팀장|파트장|실장|이사|매니저|인턴|연구원|프로)(?:\s*\([^)]*\))?)$/;

const newProject = (name: string, p: { start_month: string; end_month: string | null }): ProjectFields => ({
  name, public_name: '', role: '', start_month: p.start_month, end_month: p.end_month, overview: '', duties: [], outcomes: [], techs: [], basis: 'self',
  category: '', scope: '', own_techs: [], decisions: [], problems: [], evidence: [], retro: '', interview: [],
});
function newEmployment(company: string, p: { start_month: string; end_month: string | null }, where: string): ParsedEmployment {
  const text = where.replace(/^[\s—–·|-]+/, '').trim();
  const position = POSITION.exec(text)?.[1] ?? '';
  return { company, department: position ? text.slice(0, text.length - position.length).trim() : text, position, job: '', start_month: p.start_month, end_month: p.end_month, summary: '', basis: 'self', projects: [] };
}
/** "2-1. 이름", "① 이름", "4.1 이름"의 번호를 뺀다 */
const withoutNumber = (text: string) => text.replace(/^\s*(?:[①-⑳]|\d+(?:[.-]\d+)*[.)]?(?=\s))\s*/, '').trim();
const appendText = (a: string, b: string) => (a ? `${a} ${b}` : b);

function putPart(project: ProjectFields, slot: ListSlot, value: string) {
  const list = project[slot] as unknown as Record<string, string>[];
  const m = /^([가-힣 ]{2,4}):\s*(.*)$/.exec(value);
  const at = PARTS[slot].findIndex(([, label]) => label === m?.[1]);
  if (at > 0 && list.length) list[list.length - 1][PARTS[slot][at][0]] = m![2];
  else list.push({ ...Object.fromEntries(PARTS[slot].map(([key]) => [key, ''])), [PARTS[slot][0][0]]: at === 0 ? m![2] : value });
}

/** "이름 (2016.05, 기관)" 또는 "학교 졸업 (2010.03~2016.02)" */
function readCredential(kind: CredentialFields['kind'], text: string): CredentialFields | null {
  const m = /^(.*?)\s*\(([^()]*\d{4}[^()]*)\)\s*(.*)$/.exec(text);
  const base = { kind, issuer: '', start_month: null, end_month: null, note: '' };
  if (!m) return text ? { ...base, name: text } : null;
  const period = readPeriod(m[2]);
  const one = period ? null : new RegExp(DATE).exec(m[2]);
  const date = period ?? { start_month: null, end_month: one ? month(one[1], one[2]) : null };
  const rest = (period ? m[2].slice(0, period.at) + m[2].slice(period.at + period.length) : m[2].replace(one?.[0] ?? '', '')).replace(/^[\s,·]+|[\s,·]+$/g, '');
  if (!m[1]) return null;
  return { ...base, name: m[1], issuer: rest, start_month: date.start_month, end_month: date.end_month, note: m[3] };
}

export function parseCareer(markdown: string): ParsedCareer {
  const out: ParsedCareer = { employments: [], credentials: [], skipped: [] };
  const summaryRows: ParsedEmployment[] = [];    // "경력 요약" 표. 상세 경력이 없을 때만 쓴다
  let level = 0;                                 // 회사 제목의 단계
  let employment: ParsedEmployment | null = null;
  let project: ProjectFields | null = null;
  let slot: Slot | null = null;
  let head: string[] | null = null;
  let kind: CredentialFields['kind'] | null = null;
  let fenced = false;

  const put = (target: Slot, text: string, isBullet: boolean) => {
    const value = plain(text);
    if (!value) return;
    if (!project) {
      if (!employment) return;
      if (target === 'job') employment.job = value;
      else employment.summary = appendText(employment.summary, value);
      return;
    }
    if (target === 'techs' || target === 'own_techs') project[target] = techsOf([...project[target], value].join(', '));
    else if (target === 'decisions' || target === 'problems' || target === 'interview') putPart(project, target, value);
    else if (target === 'evidence') project.evidence.push(value);
    else if (target === 'duties' || target === 'outcomes') project[target].push(...(isBullet ? [value] : splitInline(value)));
    else if (target === 'overview' || target === 'retro') project[target] = appendText(project[target], value);
    else if (target !== 'job') project[target] = value;
  };
  const row = (line: string, at: number) => {
    const values = cells(line);
    if (values.every((v) => /^:?-{2,}:?$/.test(v))) return;
    if (!head) { head = values; return; }
    const get = (re: RegExp) => values[head!.findIndex((h) => re.test(h))] ?? '';
    if (head[0] === '구분') {
      const named = KINDS.find((k) => KIND_LABEL[k] === values[0]);
      const c = named && readCredential(named, values[1] ?? '');
      if (c) out.credentials.push(c); else if (kind) out.skipped.push({ line: at, text: values.join(' | '), reason: '학력·자격증·교육·수상이 아니라 넣지 않았습니다' });
      return;
    }
    if (kind && head.some((h) => h === '기간')) {
      const period = readPeriod(get(/^기간$/));
      const name = [get(/^(학교|이름|자격증|교육)/), get(/^전공/)].filter(Boolean).join(' ');
      if (name) out.credentials.push({ kind, name, issuer: get(/기관/), start_month: period?.start_month ?? null, end_month: period?.end_month ?? null, note: '' });
      return;
    }
    if (!head.includes('기간')) return;
    const period = readPeriod(get(/^기간$/));
    const name = get(/^프로젝트/);
    const company = get(/^회사/);
    if (!period || (!name && !company)) { out.skipped.push({ line: at, text: values.join(' | '), reason: '기간이나 이름을 읽지 못했습니다' }); return; }
    if (!name) { summaryRows.push(newEmployment(company, period, get(/^(직급|부서|소속)/))); return; }
    if (!employment) { out.skipped.push({ line: at, text: values.join(' | '), reason: '어느 회사의 프로젝트인지 알 수 없습니다' }); return; }
    const p = newProject(name, period);
    p.duties = splitInline(get(/^(내용|담당|역할|주요)/));
    p.outcomes = splitInline(get(/성과/));
    p.techs = techsOf(get(/^(개발\s*환경|기술|사용\s*기술)/));
    employment.projects.push(p);
  };

  markdown.replace(/\r\n?/g, '\n').split('\n').forEach((raw, i) => {
    const line = raw.trimEnd();
    if (/^\s*```/.test(line)) { fenced = !fenced; return; }
    if (fenced || /^\s*>/.test(line) || /^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) return;
    if (/^\s*\|/.test(line)) { row(line, i + 1); return; }
    head = null;
    if (!line.trim()) return;

    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      const depth = h[1].length;
      const text = plain(h[2]);
      const period = readPeriod(text);
      slot = null;
      if (!period) {
        // 회사와 같거나 더 큰 제목이면 회사 밖으로 나온 것이다
        if (!level || depth <= level) { employment = null; project = null; kind = null; }
        const credential = KINDS.filter((k) => text.includes(KIND_LABEL[k]));
        if (credential.length) { employment = null; project = null; kind = credential[0]; }
        else if (employment) { slot = slotOf(text) ?? null; if (!slot) project = null; }
        return;
      }
      kind = null;
      const open = text.lastIndexOf('(', period.at);
      const close = text.indexOf(')', period.at + period.length);
      const before = withoutNumber(text.slice(0, open >= 0 && close >= 0 ? open : period.at)).replace(/[\s·|,—–-]+$/, '');
      const after = text.slice(close >= 0 ? close + 1 : period.at + period.length);
      if (!before) { out.skipped.push({ line: i + 1, text, reason: '이름을 읽지 못했습니다' }); return; }
      if (!level) level = depth;
      if (depth <= level) {
        level = depth; project = null;
        employment = newEmployment(before, period, after);
        out.employments.push(employment);
      } else if (employment) {
        project = newProject(before, period);
        employment.projects.push(project);
      }
      return;
    }

    const label = LABEL.exec(line);
    const named = label && (slotOf(label[1] ?? label[2]) ?? DETAILS.find(([, name]) => name === label[1]?.trim())?.[0]);
    if (label && named) {
      put(named, label[3], false);
      slot = ['role', 'public_name', 'job', 'category', 'scope'].includes(named) ? null : named;   // 한 줄짜리 칸은 다음 줄을 받지 않는다
      return;
    }
    if (label?.[1] && employment) slot = null;     // 모르는 항목은 앞 칸에 섞지 않는다
    const item = bullet.exec(line);
    const text = plain(item ? item[1] : line);
    if (kind) {
      const c = item && readCredential(kind, text.replace(/^(학력|자격증|교육|수상)\s*:\s*/, ''));
      if (c) out.credentials.push(c);
      return;
    }
    if (!employment) return;
    if (/연봉|급여|성과급/.test(text)) { out.skipped.push({ line: i + 1, text: '(금액이 있을 수 있어 가림)', reason: '처우 내용은 이력에 넣지 않습니다' }); return; }
    if (slot) put(slot, text, !!item);
    else if (!label?.[1] && (!project || !item)) put('overview', text, false);
    else out.skipped.push({ line: i + 1, text, reason: '어느 칸인지 알 수 없습니다' });
  });

  if (!out.employments.length) out.employments = summaryRows;
  return out;
}

const same = (a: string, b: string) => a.replace(/\s/g, '').toLowerCase() === b.replace(/\s/g, '').toLowerCase();
/** 이미 있는 것을 표시한다. 회사는 이름과 입사 월, 프로젝트는 그 회사 안의 이름과 시작 월이 같으면 있는 것으로 본다 */
export function compareImport(parsed: ParsedCareer, career: Career) {
  return {
    employments: parsed.employments.map((e) => {
      const found = career.employments.find((x) => same(x.company, e.company) && x.start_month === e.start_month);
      return { existingId: found?.id ?? null, projects: e.projects.map((p) => !!found && career.projects.some((x) => x.employment_id === found.id && same(x.name, p.name) && x.start_month === p.start_month)) };
    }),
    credentials: parsed.credentials.map((c) => career.credentials.some((x) => x.kind === c.kind && same(x.name, c.name))),
  };
}

const oneLine = (text: string) => text.replace(/\s*\n\s*/g, ' ').trim();
const partLines = (slot: ListSlot, list: object[]) => list.flatMap((item) => PARTS[slot]
  .filter(([key], i) => !i || (item as Record<string, string>)[key]).map(([key, label], i) => `${i ? '  ' : ''}- ${label}: ${oneLine((item as Record<string, string>)[key])}`));

/** 이력 전체를 Markdown으로. 다시 읽어 들일 수 있는 형식이다. 공개용이면 공개용 이름을 쓰고, notes가 아니면 근거·회고·면접 준비는 싣지 않는다 */
export function careerMarkdown(career: Career, { open = true, notes = !open }: { open?: boolean; notes?: boolean } = {}) {
  const out = ['# 경력기술서', ''];
  if (career.profile.headline) out.push(oneLine(career.profile.headline), '');
  if (career.employments.length) out.push('## 상세 경력', '');
  for (const { employment: e, projects } of timeline(career)) {
    const where = [e.department, e.position].filter(Boolean).join(' ');
    out.push(`### ${e.company} (${showPeriod(e.start_month, e.end_month, '재직 중')})${where ? ` — ${where}` : ''}`, '');
    if (e.job) out.push(`**직무**: ${e.job}`, '');
    if (e.summary) out.push(oneLine(e.summary), '');
    for (const p of projects) {
      out.push(`#### ${open && p.public_name ? p.public_name : p.name} (${showPeriod(p.start_month, p.end_month, '진행 중')})`, '');
      if (notes && p.public_name) out.push(`**공개용 이름**: ${p.public_name}`, '');
      if (p.category) out.push(`**사업 유형**: ${p.category}`, '');
      if (p.role) out.push(`**역할**: ${p.role}`, '');
      if (p.scope) out.push(`**담당 범위**: ${oneLine(p.scope)}`, '');
      if (p.overview) out.push(`**개요**: ${oneLine(p.overview)}`, '');
      if (p.duties.length) out.push('**담당 업무**', ...p.duties.map((d) => `- ${oneLine(d)}`), '');
      if (p.outcomes.length) out.push('**주요 성과**', ...p.outcomes.map((d) => `- ${oneLine(d)}`), '');
      if (p.decisions.length) out.push('**기술적 의사결정**', ...partLines('decisions', p.decisions), '');
      if (p.problems.length) out.push('**문제 해결**', ...partLines('problems', p.problems), '');
      if (p.techs.length) out.push(`**기술**: ${p.techs.join(', ')}`, '');
      if (p.own_techs.length) out.push(`**직접 설계한 기술**: ${p.own_techs.join(', ')}`, '');
      if (!notes) continue;
      if (p.evidence.length) out.push('**근거**', ...p.evidence.map((d) => `- ${oneLine(d)}`), '');
      if (p.retro) out.push(`**회고**: ${oneLine(p.retro)}`, '');
      if (p.interview.length) out.push('**면접 준비**', ...partLines('interview', p.interview), '');
    }
  }
  if (career.credentials.length) {
    out.push('## 학력·자격증', '', '| 구분 | 내용 |', '| --- | --- |');
    for (const kind of KINDS) {
      for (const c of career.credentials.filter((x) => x.kind === kind)) {
        const when = c.start_month ? `${showMonth(c.start_month)} ~ ${showMonth(c.end_month)}`.trim() : showMonth(c.end_month);
        const detail = [when, c.issuer].filter(Boolean).join(', ');
        out.push(`| ${KIND_LABEL[kind]} | ${`${c.name}${detail ? ` (${detail})` : ''}`.replace(/\|/g, '\\|')} |`);
      }
    }
    out.push('');
  }
  return out.join('\n');
}

/** 공개용으로 내보내도 글 속에 본래 이름이 남은 프로젝트 */
export function leakedNames(career: Career) {
  const text = careerMarkdown(career);
  return career.projects.filter((p) => p.public_name && text.includes(p.name)).map((p) => p.name);
}
