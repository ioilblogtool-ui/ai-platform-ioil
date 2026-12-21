// 요구사항 자료 분석: 파일 읽기, AI 결과 검사, 등록 요청 검사 (DB·Claude 없음).
// test/fixtures/intake-*는 시험용으로 새로 쓴 가상 문서다. intake-word-*는 Word 2021에서 저장했다.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const JSZip = require('jszip');
const { readInWorker } = require('../lib/aa/intake-read-worker');
const { joinPages } = require('../lib/aa/intake-read');
const { cleanExtract, cleanCompose, checkIds, indexSource, locate, overviewMd, scanSource } = require('../lib/aa/intake-check');
const { parseRegistration } = require('../lib/aa/intake-register');

const fixture = (name) => fs.readFileSync(path.join(__dirname, 'fixtures', name));
const readError = (buffer, kind, options) => readInWorker(buffer, kind, options).then(() => null, (e) => e.code);

for (const kind of ['docx', 'pdf']) {
  test(`${kind}: 요구사항 36개의 번호와 내용이 같은 표 행에 있다`, async () => {
    const { text, pages, extractor } = await readInWorker(fixture(`intake-main.${kind}`), kind);
    const rows = text.split('\n').filter((l) => /^\| [A-Z]{3}-\d{2,3} \|/.test(l));
    assert.equal(rows.length, 36);
    for (const row of rows) assert.ok(row.split('|').every((c, i, all) => i === 0 || i === all.length - 1 || c.trim()), row);
    assert.ok(extractor);
    assert.deepEqual(pages.map((p) => p.page), kind === 'pdf' ? [1, 2, 3, 4, 5] : []);
  });
}

/** Word는 칸 테두리를 짧은 조각으로 나눠 그리고, PDF에서는 글자와 숫자 사이가 벌어진다 → 공백을 빼고 비교 */
const wordRows = async (name, kind) => (await readInWorker(fixture(`intake-word-${name}.${kind}`), kind)).text.split('\n')
  .filter((l) => l.startsWith('|')).map((l) => l.replace(/\s+/g, '').split('|').slice(1, -1));

for (const kind of ['docx', 'pdf']) {
  test(`Word에서 저장한 ${kind}: 합친 칸 때문에 칸이 밀리지 않고, 합친 분류는 행마다 적는다`, async () => {
    const rows = await wordRows('merged', kind);
    assert.deepEqual(rows.filter((r) => /^FUN-/.test(r[1])).map((r) => [r.length, r[0], r[1], r[2]]), [
      [4, '회원', 'FUN-101', '회원가입'], [4, '회원', 'FUN-102', '회원탈퇴'], [4, '회원', 'FUN-103', '등급관리'],
      [4, '상품', 'FUN-201', '상품검색'], [4, '상품', 'FUN-202', '상품비교'],
    ]);
    assert.deepEqual(rows.find((r) => r[2] === 'SEC-001'), ['요구사항고유번호', '', 'SEC-001']);
    assert.deepEqual(rows.filter((r) => r[1] === '세부내용').map((r) => [r[0], r[2].endsWith('-접속기록을1년보관한다.')]), [['상세설명', true], ['상세설명', true]]);
  });

  test(`Word에서 저장한 ${kind}: 합친 분류 칸이 쪽을 넘어가도 요구사항 40개가 한 행씩 남는다`, async () => {
    const rows = (await wordRows('cross', kind)).filter((r) => r[1].startsWith('DAT-'));
    assert.deepEqual(rows.map((r) => [r[0], r[1], r[2]]), Array.from({ length: 40 }, (_, i) =>
      [i < 28 ? '이관' : '검증', `DAT-${String(i + 1).padStart(3, '0')}`, `자료${i + 1}번이관`]));
    rows.forEach((r, i) => assert.equal(r[3], `자료${i + 1}번을옮기고건수를대조한다.${`이관결과${i + 1}은담당자가확인한다.`.repeat(i % 5 + 1)}`));
  });
}

test('Word 자동 번호를 Word 화면에 보이는 그대로 적는다', async () => {
  const { text } = await readInWorker(fixture('intake-word-numbers.docx'), 'docx');
  // 기대값은 Word의 ListString에서 가져왔다: 제목 번호, 앞글자·자릿수, 하위 단계, 가나다·원·로마 숫자, 번호 다시 매기기
  const expected = ['# 1. 개요', '## 1.1 배경', '## 1.2 범위', '# 2. 관리 기능', '## 2.1 사용자', 'ADM-01 관리자는', '1-1) 추가할', '1-2) 추가하면',
    'ADM-02 관리자는', 'ADM-03 관리자는', '3-1) 예약은', '## 2.2 접근', 'SFR-007 로그인은', 'SFR-008 접속', '가. 첫째', '나. 둘째', '① 원', '② 원',
    '(I) 로마', '(II) 로마', '-   글머리표', '# 3. 새 목록', 'ADM-01 번호를', 'ADM-02 다시', '| SFR-009 | 비밀번호 |', '| SFR-010 | 잠금 |', '| SFR-011 | 세션 |', '| SFR-012 | 알림 |'];
  let at = 0;
  for (const line of expected) {
    const found = text.indexOf(`\n${line}`, at);
    assert.ok(found >= 0, `순서대로 없음: ${line}`);
    at = found + 1;
  }
});

test('Word 번호 규칙이 없거나 어긋나도 본문은 읽는다', async () => {
  const change = async (edit) => {
    const zip = await JSZip.loadAsync(fixture('intake-word-numbers.docx'));
    await edit(zip);
    return (await readInWorker(await zip.generateAsync({ type: 'nodebuffer' }), 'docx')).text;
  };
  const numbering = 'word/numbering.xml';
  for (const text of [
    await change((zip) => zip.remove(numbering)),
    await change(async (zip) => zip.file(numbering, (await zip.file(numbering).async('string')).replace(/<w:abstractNumId w:val="\d+"\/>/g, '<w:abstractNumId w:val="999"/>'))),
  ]) {
    assert.match(text, /관리자는 사용자를 추가할 수 있어야 한다/);
    assert.ok(!text.includes('ADM-01'));
  }
});

test('읽을 수 없는 파일은 이유를 알려 준다', async () => {
  const pdf = fixture('intake-main.pdf');
  assert.equal(await readError(pdf, 'docx'), 'WRONG_TYPE');
  assert.equal(await readError(Buffer.from('그냥 글'), 'pdf'), 'WRONG_TYPE');
  assert.equal(await readError(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0]), 'docx'), 'ENCRYPTED');
  assert.equal(await readError(Buffer.from('%PDF-1.4 깨진 파일'), 'pdf'), 'UNREADABLE');
  assert.equal(await readError(pdf, 'pdf', { timeoutMs: 1 }), 'READ_TIMEOUT');
});

test('PDF 쪽 잇기: 머리글을 빼고, 쪽을 넘은 표와 나뉜 행을 잇는다', () => {
  const page = (blocks) => ({ height: 800, blocks: [{ y: 790, s: '가상 문서' }, ...blocks] });
  const { text, pages } = joinPages([
    page([{ y: 700, rows: [['번호', '내용'], ['A-01', '첫째'], ['A-02', '둘째 앞']] }]),
    page([{ y: 700, rows: [['번호', '내용'], ['', '둘째 뒤'], ['A-03', '셋째']] }, { y: 300, s: '끝' }]),
  ]);
  assert.ok(!text.includes('가상 문서'));
  assert.match(text, /\| A-02 \| 둘째 앞 둘째 뒤 \|\n\| A-03 \| 셋째 \|/);
  assert.equal(pages[1].page, 2);
  assert.ok(text.slice(pages[1].offset).startsWith('| A-03'));
});

const TEXT = '# 사업\n| PER-01 | 응답 | 95%가 1초<br>이내여야 한다 |\n| PER-02 | 처리량 | 초당 300건 |\n서버는 PostgreSQL 16을 쓴다. 암호화는 AES-256.';
const req = (over) => ({
  key: 'x', externalId: 'PER-01', section: '1', quote: '95%가 1초 이내여야 한다', kind: 'nfr', category: 'performance', area: 'design',
  title: '응답', description: '95%가 1초 이내', target: '1초', priority: 'must', ...over,
});
const extracted = (requirements) => cleanExtract({
  overview: { projectName: '시험', summary: '요약', goals: ['목표'], inScope: ['범위'], outOfScope: [] }, requirements, questions: [], decisions: [],
}, TEXT, [{ page: 1, offset: 0 }, { page: 2, offset: TEXT.indexOf('| PER-02') }]);

test('근거: 표 기호·줄바꿈이 달라도 찾고 원문 위치와 쪽을 돌려준다', () => {
  const index = indexSource(TEXT, [{ page: 3, offset: 0 }]);
  const at = locate(index, '95%가 1초 이내여야 한다');
  assert.equal(TEXT.slice(at.start, at.end), '95%가 1초<br>이내여야 한다');
  assert.equal(at.page, 3);
  assert.equal(locate(index, '99%가 1초 이내여야 한다'), null);
  assert.equal(locate(index, '1초'), null, '너무 짧은 문장은 근거로 보지 않는다');
});

test('추출 결과: 빠진 번호·없는 근거·같은 문구를 표시하고 별칭을 다시 매긴다', () => {
  const { extract, checks } = extracted([req(), req({ externalId: '', quote: '원문에 없는 문장', title: 'ㄱ'.repeat(130) })]);
  assert.deepEqual(extract.requirements.map((r) => r.key), ['R1', 'R2']);
  assert.deepEqual(extract.requirements[0].sameAs, ['R2']);
  assert.equal(extract.requirements[1].title.length, 120);
  assert.deepEqual(checks.missingIds, ['PER-02']);
  assert.deepEqual(checks.noEvidence, ['R2']);
  assert.equal(checks.unnumbered, 1);
});

test('번호 검사: 통째로 빠진 번호 묶음을 알리고, 비슷한 낱말은 세지 않는다', () => {
  const text = 'SFR-001 SFR-002 DAR-001 DAR-002 DAR-003 AES-256 SFR-0011';
  assert.deepEqual(checkIds(text, ['SFR-001']), {
    sourceIds: 2, missingIds: ['SFR-002'], otherIds: [{ count: 3, examples: ['DAR-001', 'DAR-002', 'DAR-003'] }],
  });
});

test('구성도: 원문에 없는 제품은 지우고, 없는 대상·수행 요구사항 연결은 뺀다', () => {
  const { extract } = extracted([req(), req({ externalId: 'PER-02', area: 'delivery' })]);
  const c = (key, technology, requirementKeys = []) => ({ key, type: 'service', name: key, technology, basis: 'stated', requirementKeys });
  const { compose, checks } = cleanCompose({
    components: [c('a', 'PostgreSQL 16', ['R1', 'R2', 'R9', 'R1']), c('b', 'Oracle 19c'), c('d', '')],
    relations: [{ from: 'a', to: 'b', label: '', protocol: '', mode: 'sync' }, { from: 'a', to: 'zz', label: '', protocol: '', mode: 'sync' }],
  }, extract, TEXT);
  assert.deepEqual(compose.components.map((x) => x.technology), ['PostgreSQL 16', '', '']);
  assert.deepEqual(compose.components[0].requirementKeys, ['R1']);
  assert.deepEqual(checks.removedTechnology, [{ key: 'C2', technology: 'Oracle 19c' }]);
  assert.equal(checks.removedRelations, 1);
});

test('보내기 전 검사: 키는 막고, 주소·공개 제한 문구는 줄 번호와 함께 경고한다', () => {
  const { blocks, warnings } = scanSource(`첫 줄\n키 AKIA${'A'.repeat(16)}\n주소 10.0.0.1\n본 문서는 대외비이며 무단 배포를 금지한다`);
  assert.deepEqual(blocks.map((b) => [b.rule, b.line]), [['aws_key', 2]]);
  assert.deepEqual(warnings.map((w) => [w.rule, w.line]), [['ip_address', 3], ['confidential', 4]]);
  assert.ok(!JSON.stringify([blocks, warnings]).includes('10.0.0.1'));
});

// ── 등록 요청 ──
const ROW = { id: '00000000-0000-4000-8000-000000000001', source_name: '가상.pdf', result: extracted([req(), req({ externalId: 'PER-02', quote: '원문에 없음' })]) };
const input = (over) => ({
  name: '시험', notes: [{ kind: 'question', title: '질문', bodyMd: '본문' }],
  requirements: ['R1', 'R2', 'N1'].map((key) => ({ key, kind: 'nfr', category: null, title: key, priority: 'must' })), ...over,
});
const model = (requirementIds) => ({
  schemaVersion: 1, relations: {}, flows: {},
  components: { cmp_a0000001: { id: 'cmp_a0000001', type: 'service', layer: 'logical', name: '주문', properties: {}, requirementIds } },
  views: [{ id: 'view_logical', kind: 'logical', name: 'Logical', edges: [], nodes: [{ id: 'nd_1', kind: 'component', componentId: 'cmp_a0000001', position: { x: 0, y: 0 } }] }],
});

test('등록: 별칭을 실제 id로 바꾸고, 근거는 저장된 결과에서만 가져온다', () => {
  const body = input({ model: model(['R1']) });
  body.requirements[2].source = { quote: '화면이 보낸 가짜 근거' };
  const { value } = parseRegistration(body, ROW);
  assert.deepEqual(value.model.components.cmp_a0000001.requirementIds, [value.requirements[0].id]);
  assert.deepEqual(value.requirements.map((r) => r.source), [
    { intakeId: ROW.id, area: 'design', externalIds: ['PER-01'], section: '1', quote: '95%가 1초 이내여야 한다', page: 1 },
    { intakeId: ROW.id, area: 'design', externalIds: ['PER-02'], section: '1' },
    { intakeId: ROW.id },
  ]);
  assert.equal(value.notes[0].source, '자료: 가상.pdf');
  assert.equal(value.readmeMd, overviewMd(ROW.result.extract.overview));
});

test('등록: 잘못된 값·키·등록하지 않는 요구사항 연결은 거부한다', () => {
  const problemOf = (over) => parseRegistration(input(over), ROW).problem;
  assert.equal(problemOf({ name: ' ' }).details[0].field, 'name');
  assert.equal(problemOf({ requirements: [{ key: 'R1' }] }).details[0].field, 'requirements[0].kind');
  assert.equal(problemOf({ requirements: [...input().requirements, input().requirements[0]] }).details[0].field, 'requirements[3].key');
  assert.equal(problemOf({ model: model(['R9']) }).details[0].field, 'model.components.cmp_a0000001.requirementIds');
  assert.equal(problemOf({ model: { ...model([]), views: 'x' } }).details[0].rule, 'STRUCTURE');
  assert.equal(problemOf({ description: `AKIA${'B'.repeat(16)}` }).code, 'SENSITIVE_DATA_DETECTED');
  assert.equal(parseRegistration(null, ROW).problem.details[0].field, 'body');
});
