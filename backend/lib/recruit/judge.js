// 공고 하나를 관심 조건으로 판단한다. AI를 쓰지 않고 단어로 비교하며, 점수마다 공고 문장을 짧게 근거로 붙인다.
const { findNeeds } = require('./needs');

const cut = (s, n = 90) => (s.length > n ? s.slice(0, n) + '…' : s);
const findLine = (lines, re) => lines.find((l) => re.test(l));

const HEAD = {
  prefer: /우대|preferred|더욱 좋|더 좋아요|있으면 좋/i,
  require: /자격|필요 ?역량|필수|요건|함께 ?하고 ?싶|찾습니다|찾고 있|looking for|이런 분|requirements/i,
  duty: /담당 ?업무|주요 ?업무|수행 ?업무|직무 ?소개|업무 ?내용|함께 ?할 업무|하게 될 업무|하는 일|합류하시면|what you|responsibilit|역할/i,
  etc: /전형|복리|복지|근무지|기타 ?(사항|안내)|유의|제출|합류해요|한 ?마디|recruiting process|please read|조직 ?소개|팀을? ?소개/i,
};

/** 본문 줄을 담당업무·자격요건·우대사항·그 밖으로 나눈다 */
function sections(lines) {
  const out = { duty: [], require: [], prefer: [], etc: [], intro: [] };
  let cur = 'intro';
  for (const l of lines) {
    const bullet = /^\s*[-·•ㆍ*▪]/.test(l);
    if (l.length <= 45 && !bullet && !/(하신|있으신|가능하신) 분\s*$|경험\s*$/.test(l)) {
      const hit = Object.keys(HEAD).find((k) => HEAD[k].test(l));
      if (hit) { cur = hit; continue; }
    }
    out[cur].push(l);
  }
  return out;
}

/** 목록의 경력 표시 → experienced | entry | any | unknown */
function careerOf(p) {
  const t = `${p.careerText || ''} ${p.title}`;
  if (/경력 ?무관|any experience/i.test(t)) return 'any';
  const entry = /신입|entry-level/i.test(t);
  const experienced = /경력|experienced/i.test(t) || p.minYears > 0;
  if (entry && experienced) return 'any';
  if (experienced) return 'experienced';
  return entry || /인턴|아르바이트|\bintern\b/i.test(t) ? 'entry' : 'unknown';
}

/** 본문에서 요구 연차를 찾는다 */
function yearsOf(lines) {
  for (const l of lines) {
    if (!/경력|경험|experience/i.test(l)) continue;
    let m = l.match(/(\d{1,2})\s*년?\s*[~\-–]\s*(\d{1,2})\s*년/);
    if (m) return { min: +m[1], max: +m[2], line: l };
    m = l.match(/(\d{1,2})\s*년\s*(이상|↑|내외|\+)/) || l.match(/(\d{1,2})\s*\+?\s*years/i);
    if (m) return { min: +m[1], max: null, line: l };
  }
  return null;
}

// "○○ 경력채용"처럼 직무가 적히지 않은 통합 공고
function isUmbrella(p) {
  const words = p.title.replace(/\[[^\]]*\]|\d{4}년|\d{1,2}월|상반기|하반기/g, ' ').split(/\s+/).filter(Boolean);
  return !/신입/.test(p.title) && words.every((w) => /^(경력|채용|모집|공개채용|수시채용|경력채용|경력직|경력사원)+$/.test(w) || p.company.includes(w));
}

const inField = (p, c) => c.fields.test(`${p.title} | ${p.category || ''}`);

/**
 * @param p     목록 항목 (career 포함)
 * @param lines 본문 줄. 못 읽었으면 null
 * @param c     compileCriteria() 결과
 * @returns {{ verdict: '추천'|'검토'|'확인 필요'|'낮음'|'제외', score, known, items, concerns, unknown, reason, techs, years, needs }}  needs: 공고가 요구하는 역량. 본문을 읽지 못했으면 없다
 */
function judge(p, lines, c, { listOnly = false } = {}) {
  const W = c.weights;
  const v = { verdict: '', score: null, known: 0, items: [], concerns: [], unknown: [], reason: '', techs: [], years: null };
  const done = (verdict, reason) => ({ ...v, verdict, reason });

  if (!inField(p, c)) {
    return isUmbrella(p)
      ? done('확인 필요', '직무가 적히지 않은 통합 공고입니다. 관심 직무가 있는지 직접 확인하세요.')
      : done('제외', `관심 직군 아님 (직군: ${p.category || '표시 없음'})`);
  }
  if (p.career === 'entry') return done('제외', '신입·인턴 대상 공고');

  const titleRole = c.roles.filter((r) => r.re.test(p.title)).sort((a, b) => b.fit - a.fit)[0];
  const coreTitle = c.roles.some((r) => r.core && r.re.test(p.title));
  const other = c.others.find((o) => o.re.test(p.title));
  if (!lines && listOnly) {
    const elsewhere = other || c.others.find((o) => o.re.test(p.category || ''));
    if (elsewhere && !coreTitle) return done('낮음', `제목만 보고 판단: ${elsewhere.name} 직무 (상세는 자동으로 읽지 못함)`);
    return done('확인 필요', '제목만 확인됨. 상세는 자동으로 읽지 못해 직접 확인이 필요합니다.');
  }
  if (!lines) return done('확인 필요', '상세 내용을 읽지 못했습니다. 공고를 직접 확인하세요.');

  const s = sections(lines);
  const duty = s.duty.length ? s.duty : s.intro;
  v.needs = findNeeds({ ...s, duty });
  const core = [...duty, ...s.require];
  const body = [...core, ...s.prefer].join('\n');
  const add = (name, max, got, quote, note) => v.items.push({ name, max, got, quote: quote ? cut(quote) : '', note });

  // 피하고 싶은 업무가 담당업무의 절반 이상이거나 제목까지 그 직무면 제외한다
  const avoided = (l) => c.avoid.duties.test(l) && !c.avoid.except.test(l);
  const badDuty = duty.filter(avoided);
  const badTitle = c.avoid.titles.test(p.title);
  const badRequire = s.require.find(avoided);
  const degree = findLine(s.require, /박사|석사 ?(이상|학위)|ph\.?d|master['’]?s? degree/i);
  if (badDuty.length && (badTitle || badDuty.length * 2 >= duty.length)) return done('제외', `피하고 싶은 업무가 주 업무: "${cut(badDuty[0])}"`);
  let check = '';
  if (badDuty.length) check = `담당업무에 피하고 싶은 업무가 섞여 있음: "${cut(badDuty[0])}"`;
  else if (badTitle) check = '제목이 피하고 싶은 직무로 보임';
  else if (badRequire) check = `자격요건에 피하고 싶은 업무 경험: "${cut(badRequire)}"`;
  else if (degree && !/우대/.test(degree)) check = `학위 요건: "${cut(degree)}"`;
  const badPrefer = s.prefer.find(avoided);
  if (badPrefer) v.concerns.push(`피하고 싶은 업무 경험 우대: "${cut(badPrefer)}"`);

  // 직무: 제목에 있으면 그대로, 담당업무에만 있으면 3/4
  let role = { fit: 15, name: '관심 직군', quote: '' };
  for (const r of c.roles) {
    const line = findLine(duty, r.re);
    const fit = r === titleRole || r.re.test(p.title) ? r.fit : line ? r.fit * 0.77 : 0;
    if (fit > role.fit) role = { fit, name: r.name, quote: line || p.title };
  }
  if (other) {
    role.fit = Math.min(role.fit, coreTitle ? 80 : 34);
    v.concerns.push(`직무 방향이 다를 수 있음: ${other.name}`);
  }
  add('직무', W.role, Math.round(role.fit * W.role / 100), role.quote, role.name);

  // 기술
  const hits = c.techs.filter((t) => t.re.test(body));
  v.techs = hits.map((h) => h.name);
  if (hits.length) {
    const points = Math.min(25, hits.reduce((a, h) => a + h.points, 0));
    add('기술', W.tech, Math.round(points * W.tech / 25), findLine(core, hits[0].re) || findLine(s.prefer, hits[0].re), v.techs.join(', '));
  } else if (c.techs.length && /경험|기술|개발|language|언어/i.test(body)) add('기술', W.tech, 0, '', '내 기술과 겹치는 항목이 공고에 없음');
  else v.unknown.push('기술');

  // 경력
  const y = yearsOf([...s.require, ...duty, ...s.etc]) || (p.minYears > 0 ? { min: p.minYears, max: null, line: `경력 ${p.minYears}년 이상(목록 표기)` } : null);
  const mine = c.years;
  if (y) v.years = { min: y.min, max: y.max };
  if (!y || mine === null) v.unknown.push('요구 연차');
  else {
    let f = 1;
    if (y.min > mine) { f = 0.3; v.concerns.push(`요구 연차 ${y.min}년이 내 경력 ${mine}년보다 높음`); }
    else if (y.max && y.max < mine) { f = 0.5; v.concerns.push(`상한 ${y.max}년: 직급이 낮을 수 있음`); }
    else if (y.min <= 3 && mine >= 7) { f = 0.7; v.concerns.push(`${y.min}년 이상 공고: 직급이 낮을 수 있음`); }
    add('경력', W.career, Math.round(W.career * f), y.line, `요구 ${y.min}년${y.max ? `~${y.max}년` : ' 이상'}`);
  }

  // 지역
  const placeLines = [p.location, ...lines.filter((l) => /근무지|근무 ?장소|근무 ?지역|위치/.test(l) && l.length < 160)].filter(Boolean);
  const idx = lines.findIndex((l) => /근무지는|^근무지|근무 ?장소/.test(l));
  if (idx >= 0 && lines[idx + 1]?.length < 80) placeLines.unshift(lines[idx + 1]);
  let place = null;
  for (const r of c.places) {
    const line = findLine(placeLines, r.re);
    if (line) { place = { ...r, line }; break; }
  }
  if (place) {
    add('지역', W.place, Math.round(place.fit * W.place / 100), place.line, place.name);
    if (place.fit < 50) v.concerns.push(`${place.name}: ${cut(place.line, 40)}`);
  } else v.unknown.push(p.location ? `상세 근무지(${p.location})` : '근무지');

  // 근무 조건
  const flex = findLine(lines, /유연 ?근무|선택적? ?근로|재택|자율 ?출퇴근|거점 ?오피스|하이브리드 근무|flexible/i);
  const night = findLine(lines, /교대 ?근무|야간|주말 ?(근무|대응)|24시간|24\/7|온콜|on-?call/i);
  if (flex || night) {
    add('근무 조건', W.work, Math.round(W.work * (night ? (flex ? 0.5 : 0.2) : 1)), night || flex, night ? '야간·주말 대응 언급' : '유연근무 언급');
    if (night) v.concerns.push(`야간·주말 대응: "${cut(night, 60)}"`);
  } else v.unknown.push('근무 형태');
  if (/contract|계약직/i.test(`${p.employment} ${p.title}`)) v.concerns.push('계약직');

  // 모르는 항목은 0점이 아니라 계산에서 빼고, 확인된 항목만으로 100점 환산한다
  v.known = v.items.reduce((a, i) => a + i.max, 0);
  v.score = Math.round(v.items.reduce((a, i) => a + i.got, 0) / v.known * 100);
  if (check) return done('확인 필요', check);
  if (!s.duty.length && !s.require.length) return done('확인 필요', '담당업무·자격요건 구분을 읽지 못함');
  if (v.score >= c.thresholds.recommend && role.fit >= 60 && !(y && mine !== null && y.min > mine)) return done('추천', `${role.name} 직무`);
  if (v.score >= c.thresholds.consider && role.fit >= 50) return done('검토', `${role.name} 직무, 일부 조건이 약함`);
  return done('낮음', role.fit < 50 ? '직무가 맞지 않음' : '조건 점수가 낮음');
}

module.exports = { judge, inField, careerOf, yearsOf, sections };
