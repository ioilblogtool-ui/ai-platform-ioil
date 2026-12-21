// Word 자동 번호(1.1, SFR-001, 가. …)를 글자로 바꾼다. 번호는 본문에 없고 numbering.xml의 규칙으로만 있어서,
// 그대로 읽으면 요구사항 번호가 "1."이 되거나 사라진다. 글머리표는 건드리지 않는다.
const JSZip = require('jszip');
const { DOMParser, XMLSerializer } = require('@xmldom/xmldom');

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const MC = 'http://schemas.openxmlformats.org/markup-compatibility/2006';
const all = (node, name) => Array.from(node.getElementsByTagNameNS(W, name));
const kids = (node, name) => (node ? Array.from(node.childNodes).filter((n) => n.namespaceURI === W && n.localName === name) : []);
const kid = (node, name) => kids(node, name)[0];
const attr = (node, name) => (node?.getAttributeNS(W, name) || null);
const val = (node, name) => attr(kid(node, name), 'val');

const letters = (n, chars) => chars[(n - 1) % chars.length].repeat(Math.ceil(n / chars.length)); // z 다음은 aa, bb (Word 방식)
function roman(n) {
  let out = '';
  for (const [v, s] of [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']]) while (n >= v) { out += s; n -= v; }
  return out;
}
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const FORMATS = {
  decimalZero: (n) => String(n).padStart(2, '0'),
  upperLetter: (n) => letters(n, ALPHABET),
  lowerLetter: (n) => letters(n, ALPHABET.toLowerCase()),
  upperRoman: roman,
  lowerRoman: (n) => roman(n).toLowerCase(),
  ganada: (n) => letters(n, '가나다라마바사아자차카타파하'),
  chosung: (n) => letters(n, 'ㄱㄴㄷㄹㅁㅂㅅㅇㅈㅊㅋㅌㅍㅎ'),
  decimalEnclosedCircle: (n) => (n <= 20 ? String.fromCodePoint(0x2460 + n - 1) : String(n)),
  none: () => '',
};
/** 표시 형식을 모르면 아라비아 숫자로 적는다 */
const show = (n, { format, width }) => (n < 1 || !FORMATS[format] ? String(n).padStart(width, '0') : FORMATS[format](n));

function readLevel(lvl) {
  // "001, 002, …" 꼴은 Word 2010부터의 확장이라 AlternateContent 안에 있다
  const numFmt = kid(lvl, 'numFmt') ?? all(lvl, 'numFmt')[0];
  const format = attr(numFmt, 'val') ?? 'decimal';
  const restart = val(lvl, 'lvlRestart');
  return {
    format, width: format === 'custom' ? (attr(numFmt, 'format')?.match(/^0*\d+/)?.[0].length ?? 1) : 1,
    start: Number(val(lvl, 'start') ?? 0), text: val(lvl, 'lvlText') ?? '', style: val(lvl, 'pStyle'),
    legal: Boolean(kid(lvl, 'isLgl')) && !['0', 'false'].includes(val(lvl, 'isLgl')),
    restart: restart === null ? null : Number(restart),
  };
}
const readLevels = (node) => new Map(kids(node, 'lvl').map((l) => [Number(attr(l, 'ilvl')), readLevel(l)]));

/** numbering.xml과 styles.xml → 문단의 번호 규칙을 찾는 함수 */
function numberingRules(numbering, styles) {
  const styleOf = new Map((styles ? all(styles, 'style') : []).map((s) => [attr(s, 'styleId'), { base: val(s, 'basedOn'), numPr: kid(kid(s, 'pPr'), 'numPr') }]));
  const abstracts = new Map(all(numbering, 'abstractNum').map((a) => [attr(a, 'abstractNumId'), { id: attr(a, 'abstractNumId'), link: val(a, 'numStyleLink'), levels: readLevels(a) }]));
  const nums = new Map(all(numbering, 'num').map((n) => [attr(n, 'numId'), {
    id: attr(n, 'numId'), abstractId: val(n, 'abstractNumId'),
    overrides: new Map(kids(n, 'lvlOverride').map((o) => [Number(attr(o, 'ilvl')), { start: val(o, 'startOverride'), level: kid(o, 'lvl') && readLevel(kid(o, 'lvl')) }])),
  }]));
  function abstractOf(num) {
    let found = abstracts.get(num.abstractId);
    for (let i = 0; found?.link && i < 5; i++) found = abstracts.get(nums.get(val(styleOf.get(found.link)?.numPr, 'numId'))?.abstractId);
    return found;
  }
  return (pPr) => {
    const direct = kid(pPr, 'numPr');
    let numId = val(direct, 'numId'), level = val(direct, 'ilvl');
    const chain = [];
    for (let id = val(pPr, 'pStyle'); id && styleOf.has(id) && !chain.includes(id); id = styleOf.get(id).base) chain.push(id);
    if (numId === null) numId = chain.map((id) => val(styleOf.get(id).numPr, 'numId')).find((x) => x !== null) ?? null;
    const num = nums.get(numId); // numId 0은 "번호 없음"
    const abstract = num && abstractOf(num);
    if (!abstract) return null;
    if (level === null) { // 스타일에 걸린 번호는 단계가 스타일마다 정해져 있다
      level = chain.map((id) => [...abstract.levels].find(([, l]) => l.style === id)?.[0] ?? val(styleOf.get(id).numPr, 'ilvl')).find((x) => x !== null && x !== undefined) ?? 0;
    }
    return { num, abstract, level: Number(level) };
  };
}

/** 같은 목록(abstractNum)을 쓰는 문단끼리 번호를 이어 센다 */
function counter() {
  const counts = new Map(), started = new Set();
  return ({ num, abstract, level }) => {
    const rule = (i) => num.overrides.get(i)?.level ?? abstract.levels.get(i);
    const now = rule(level);
    if (!now) return null;
    if (!counts.has(abstract.id)) counts.set(abstract.id, []);
    const c = counts.get(abstract.id);
    for (const [i, o] of num.overrides) { // "번호 다시 매기기"는 그 목록이 처음 나올 때 한 번만 적용한다
      if (o.start === null || started.has(`${num.id}:${i}`) || i > level) continue;
      started.add(`${num.id}:${i}`);
      c[i] = i === level ? Number(o.start) - 1 : Number(o.start);
    }
    for (let i = 0; i < level; i++) c[i] ??= rule(i)?.start ?? 1;
    c[level] = c[level] === undefined ? now.start : c[level] + 1;
    for (let i = level + 1; i < 9; i++) { // 위 단계가 나오면 아래 단계는 처음부터. restart 0은 계속 이어 센다
      const restart = rule(i)?.restart ?? null;
      if (restart === null || (restart > 0 && level < restart)) c[i] = undefined;
    }
    if (now.format === 'bullet') return null;
    return now.text.replace(/%([1-9])/g, (_, d) => {
      const i = Number(d) - 1, r = rule(i);
      return r && c[i] !== undefined ? show(c[i], now.legal && i < level ? { width: 1 } : r) : '';
    }).trim();
  };
}

const inside = (node, name) => { for (let p = node.parentNode; p; p = p.parentNode) if (p.namespaceURI === MC && p.localName === name) return true; return false; };

/** .docx → 자동 번호를 글자로 적은 .docx. 번호가 없는 문서는 그대로 돌려준다 */
async function writeNumbers(buffer) {
  const zip = await JSZip.loadAsync(buffer);
  const parse = async (name) => { const file = zip.file(name); return file ? new DOMParser().parseFromString(await file.async('string'), 'text/xml') : null; };
  const [numbering, styles, doc] = [await parse('word/numbering.xml'), await parse('word/styles.xml'), await parse('word/document.xml')];
  if (!numbering || !doc) return buffer;
  const ruleOf = numberingRules(numbering, styles), next = counter();
  let changed = false;
  for (const p of all(doc, 'p')) {
    if (inside(p, 'Choice')) continue; // 글상자는 같은 내용이 두 번 들어 있다. mammoth는 Fallback을 읽는다
    const pPr = kid(p, 'pPr');
    const found = pPr && ruleOf(pPr);
    const label = found && next(found);
    if (!label) continue;
    const el = (name, value) => { const e = doc.createElementNS(W, `w:${name}`); if (value !== undefined) e.setAttributeNS(W, 'w:val', value); return e; };
    // 목록 표시를 끄고(numId 0) 번호를 본문 글자로 넣는다
    const numPr = el('numPr');
    numPr.appendChild(el('ilvl', '0'));
    numPr.appendChild(el('numId', '0'));
    const old = kid(pPr, 'numPr');
    if (old) pPr.replaceChild(numPr, old); else pPr.appendChild(numPr);
    const run = el('r'), t = el('t');
    t.setAttribute('xml:space', 'preserve');
    t.appendChild(doc.createTextNode(`${label} `));
    run.appendChild(t);
    p.insertBefore(run, pPr.nextSibling);
    changed = true;
  }
  if (!changed) return buffer;
  zip.file('word/document.xml', new XMLSerializer().serializeToString(doc));
  return zip.generateAsync({ type: 'nodebuffer' });
}

module.exports = { writeNumbers };
