#!/usr/bin/env node
// 기능 지도(docs/feature-map.html)를 만든다. 화면·API·테이블 연결은 코드에서 읽고(analyze.js),
// 이름·설명·상태(완료/일부/미개발)는 features.json에 사람이 적는다.
//
// 실행 (저장소 루트):  node scripts/feature-map/build.js
// 최신인지 확인만:      node scripts/feature-map/build.js --check   (다르면 종료 코드 1)
const fs = require('node:fs');
const path = require('node:path');
const { analyze, ROOT } = require('./analyze');

const OUTPUT = path.join(ROOT, 'docs/feature-map.html');
const features = JSON.parse(fs.readFileSync(path.join(__dirname, 'features.json'), 'utf8'));
const template = fs.readFileSync(path.join(__dirname, 'template.html'), 'utf8').replace(/\r\n/g, '\n');

const code = analyze();
const items = features.services.flatMap((s) => s.groups.flatMap((g) => g.items));
const screens = new Map(code.screens.map((s) => [s.route, s]));

// features.json과 코드가 어긋나면 알린다
const errors = [];
const warnings = [];
for (const item of items) {
  if (!['done', 'partial', 'planned'].includes(item.status)) errors.push(`${item.name}: 상태 값이 잘못됨 (${item.status})`);
  if (item.route && !screens.has(item.route)) errors.push(`${item.name}: 화면 ${item.route}가 코드에 없음`);
}
const listed = new Set([...items.map((i) => i.route), ...Object.keys(features.redirects)]);
const unlisted = code.screens.filter((s) => !listed.has(s.route));
for (const s of unlisted) warnings.push(`화면 ${s.route}가 features.json에 없음 (지도에는 "상태 미등록"으로 표시)`);
for (const t of code.tables) if (!features.tables[t]) warnings.push(`테이블 ${t}의 한글 이름이 features.json에 없음`);
if (errors.length) {
  console.error(errors.map((e) => `오류: ${e}`).join('\n'));
  process.exit(1);
}

const attach = (item) => {
  const screen = item.route && screens.get(item.route);
  return {
    ...item,
    ...(screen && { file: screen.file, apis: screen.apis, layoutApis: screen.layoutApis }),
    ...(item.background === 'scheduler' && { file: 'backend/lib/scheduler.js', tables: code.schedulerTables }),
  };
};
const services = features.services.map((s) => ({ ...s, groups: s.groups.map((g) => ({ ...g, items: g.items.map(attach) })) }));
if (unlisted.length) {
  services.at(-1).groups.push({ name: '상태 미등록', items: unlisted.map((s) => attach({ route: s.route, name: s.route, status: 'unknown' })) });
}

const data = {
  services,
  redirects: features.redirects,
  endpoints: code.endpoints,
  tables: code.tables.map((name) => ({ name, label: features.tables[name] ?? '' })),
  unusedApis: code.unusedApis,
  unusedTables: code.unusedTables,
  problems: code.problems.map((text) => ({
    text,
    note: Object.entries(features.problemNotes).find(([key]) => text.includes(key))?.[1] ?? '',
  })),
};
const html = template.replace('/*DATA*/null', () => JSON.stringify(data).replace(/</g, '\\u003c'));

warnings.forEach((w) => console.warn(`주의: ${w}`));
if (process.argv.includes('--check')) {
  const current = fs.existsSync(OUTPUT) ? fs.readFileSync(OUTPUT, 'utf8').replace(/\r\n/g, '\n') : '';
  if (current !== html) {
    console.error('docs/feature-map.html이 코드와 다릅니다. node scripts/feature-map/build.js를 실행하세요.');
    process.exit(1);
  }
  console.log('docs/feature-map.html이 최신입니다.');
} else {
  fs.writeFileSync(OUTPUT, html);
  const count = (status) => items.filter((i) => i.status === status).length;
  console.log(`docs/feature-map.html 생성: 화면 ${code.screens.length - Object.keys(features.redirects).length}, API ${code.endpoints.length}, 테이블 ${code.tables.length}`);
  console.log(`상태: 완료 ${count('done')}, 일부 ${count('partial')}, 미개발 ${count('planned')}`);
}
