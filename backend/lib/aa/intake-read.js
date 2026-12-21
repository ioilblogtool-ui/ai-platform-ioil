// 올린 파일(.docx·.pdf) → Markdown. 별도 스레드(intake-read-worker.js)에서만 부른다.
// PDF는 글자 위치와 표 테두리 선으로 칸을 되살린다. 줄 순서로만 읽으면 요구사항 번호가 문장 사이에 끼어든다.
const mammoth = require('mammoth');
const TurndownService = require('turndown');

const EXTRACTOR = {
  docx: `mammoth@${require('mammoth/package.json').version}+turndown@${require('turndown/package.json').version}`,
  pdf: 'unpdf@3.1.0+rulings-1',
};
const MAX_RULINGS = 4000;
const MAX_UNZIPPED = 200 * 1024 * 1024;
const MIN_CHARS = 50;
const MIN_CHARS_PER_PAGE = 20;

const fail = (code) => Object.assign(new Error(code), { code });

/** 파일 앞부분으로 실제 형식을 확인한다 (이름·Content-Type은 믿지 않는다) */
function sniff(buffer) {
  if (buffer.subarray(0, 1024).includes('%PDF-')) return 'pdf';
  if (buffer.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 3, 4]))) return buffer.includes('word/document.xml') ? 'docx' : null;
  if (buffer.subarray(0, 4).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0]))) return 'ole'; // 옛 .doc 또는 암호가 걸린 .docx
  return null;
}

/** zip 목차에 적힌 압축 푼 크기의 합. 작은 파일이 메모리를 다 쓰는 것을 막는다 */
function unzippedSize(buffer) {
  let total = 0;
  for (let i = buffer.indexOf('PK\x01\x02', 0, 'latin1'); i >= 0 && i + 28 <= buffer.length; i = buffer.indexOf('PK\x01\x02', i + 46, 'latin1')) total += buffer.readUInt32LE(i + 24);
  return total;
}

const cell = (s) => s.replace(/\s+/g, ' ').replace(/\|/g, '\\|').trim();
function tableLines(rows) {
  const n = Math.max(...rows.map((r) => r.length));
  const line = (r) => `| ${Array.from({ length: n }, (_, i) => cell(r[i] ?? '')).join(' | ')} |`;
  return [line(rows[0]), `|${'---|'.repeat(n)}`, ...rows.slice(1).map(line)];
}

async function readDocx(buffer) {
  if (unzippedSize(buffer) > MAX_UNZIPPED) throw fail('UNREADABLE');
  const { value } = await mammoth.convertToHtml({ buffer }, { convertImage: mammoth.images.imgElement(async () => ({ src: '' })) });
  const td = new TurndownService({ headingStyle: 'atx', bulletListMarker: '-' });
  td.escape = (s) => s; // 근거 문장을 원문 그대로 두기 위해 역슬래시를 넣지 않는다
  td.remove('img');
  const text = (el) => Array.from(el.childNodes).map((x) => x.textContent).join(' ');
  td.addRule('table', {
    filter: 'table',
    replacement: (_, node) => {
      const rows = Array.from(node.querySelectorAll('tr')).map((tr) => Array.from(tr.childNodes).filter((c) => /^T[DH]$/.test(c.nodeName)).map(text));
      return rows.length ? `\n\n${tableLines(rows).join('\n')}\n\n` : '';
    },
  });
  return { text: td.turndown(value).replace(/\n{3,}/g, '\n\n').trim(), pages: [] };
}

const mul = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
const uniq = (v, t = 3) => v.sort((a, b) => a - b).filter((x, i, a) => !i || x - a[i - 1] > t);

/** 페이지의 가로선·세로선 (얇은 사각형, 선, 큰 사각형의 네 변) */
async function rulings(page, OPS) {
  const { fnArray, argsArray } = await page.getOperatorList();
  const H = [], V = [], stack = []; let m = [1, 0, 0, 1, 0, 0];
  fnArray.forEach((fn, i) => {
    const a = argsArray[i];
    if (fn === OPS.save) stack.push(m);
    else if (fn === OPS.restore) m = stack.pop() ?? m;
    else if (fn === OPS.transform) m = mul(m, a);
    else if (fn === OPS.constructPath && a[2] && a[0] !== OPS.endPath) {
      const b = a[2], p = [[b[0], b[1]], [b[2], b[3]]].map(([x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]);
      const [x0, x1] = [p[0][0], p[1][0]].sort((x, y) => x - y), [y0, y1] = [p[0][1], p[1][1]].sort((x, y) => x - y);
      const w = x1 - x0, h = y1 - y0;
      if (h < 3 && w > 5) H.push({ y: (y0 + y1) / 2, x0, x1 });
      else if (w < 3 && h > 5) V.push({ x: (x0 + x1) / 2, y0, y1 });
      else if (w > 15 && h > 8 && h < 780) { H.push({ y: y0, x0, x1 }, { y: y1, x0, x1 }); V.push({ x: x0, y0, y1 }, { x: x1, y0, y1 }); }
    }
  });
  return { H, V };
}
/** 이어진 선끼리 묶어 표 격자로 만든다 */
function grids({ H, V }) {
  if (H.length + V.length > MAX_RULINGS) return []; // 도면처럼 선이 많은 쪽은 표로 보지 않는다
  const T = 3, segs = [...H.map((h) => ({ h: 1, x0: h.x0, x1: h.x1, y0: h.y, y1: h.y })), ...V.map((v) => ({ x0: v.x, x1: v.x, y0: v.y0, y1: v.y1 }))];
  const id = segs.map((_, i) => i), root = (i) => (id[i] === i ? i : (id[i] = root(id[i])));
  for (let i = 0; i < segs.length; i++) for (let j = i + 1; j < segs.length; j++) {
    const a = segs[i], b = segs[j];
    if (a.x0 <= b.x1 + T && b.x0 <= a.x1 + T && a.y0 <= b.y1 + T && b.y0 <= a.y1 + T) id[root(i)] = root(j);
  }
  const g = new Map(); segs.forEach((s, i) => g.set(root(i), [...(g.get(root(i)) ?? []), s]));
  return [...g.values()].map((s) => {
    const h = s.filter((x) => x.h), v = s.filter((x) => !x.h);
    return { h, v, xs: uniq(v.map((x) => x.x0)), ys: uniq(h.map((x) => x.y0)).reverse() };
  }).filter((t) => t.xs.length > 2 && t.ys.length > 1);
}
/** 글자 조각 → 위에서 아래, 왼쪽에서 오른쪽 줄 */
function toLines(items) {
  const lines = [];
  for (const t of [...items].sort((a, b) => b.y - a.y || a.x - b.x)) {
    const l = lines.find((k) => Math.abs(k.y - t.y) < Math.max(2, t.h * 0.4));
    if (l) l.items.push(t); else lines.push({ y: t.y, items: [t] });
  }
  return lines.map((l) => {
    let s = '', end = null;
    for (const t of l.items.sort((a, b) => a.x - b.x)) { if (end !== null && t.x - end > t.h * 0.15 && !s.endsWith(' ')) s += ' '; s += t.s; end = t.x + t.w; }
    return { y: l.y, s: s.trim() };
  }).filter((l) => l.s);
}

async function readPdf(buffer) {
  const { getDocumentProxy, getResolvedPDFJS } = await import('unpdf');
  const pdf = await getDocumentProxy(new Uint8Array(buffer));
  const { OPS } = await getResolvedPDFJS();
  const pages = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    const items = (await page.getTextContent()).items.filter((t) => t.str?.trim()).map((t) => ({ s: t.str, x: t.transform[4], y: t.transform[5], w: t.width, h: Math.abs(t.transform[3]) || 10 }));
    const blocks = [];
    let rest = items;
    for (const g of grids(await rulings(page, OPS))) {
      const { xs, ys, h, v } = g, cells = new Map(), used = new Set();
      for (const t of rest) {
        const cx = t.x + Math.min(t.w / 2, 6), cy = t.y + t.h * 0.35;
        let c = xs.findIndex((x, i) => cx >= x && cx < (xs[i + 1] ?? -1)), r = ys.findIndex((y, i) => cy <= y && cy > (ys[i + 1] ?? Infinity));
        if (c < 0 || r < 0) continue;
        // 사이에 선이 없으면 합쳐진 칸이다 → 왼쪽·위 칸으로 모은다
        const my = (ys[r] + ys[r + 1]) / 2; while (c > 0 && !v.some((s) => Math.abs(s.x0 - xs[c]) < 4 && s.y0 <= my && s.y1 >= my)) c--;
        const mx = (xs[c] + xs[c + 1]) / 2; while (r > 0 && !h.some((s) => Math.abs(s.y0 - ys[r]) < 4 && s.x0 <= mx && s.x1 >= mx)) r--;
        used.add(t); const k = `${r},${c}`; cells.set(k, [...(cells.get(k) ?? []), t]);
      }
      if (!used.size) continue;
      rest = rest.filter((t) => !used.has(t));
      const rows = ys.slice(0, -1).map((_, r) => xs.slice(0, -1).map((_, c) => toLines(cells.get(`${r},${c}`) ?? []).map((l) => l.s).join(' '))).filter((r) => r.some(Boolean));
      blocks.push({ y: ys[0], rows });
    }
    blocks.push(...toLines(rest));
    pages.push({ height: page.view[3], blocks: blocks.sort((a, b) => b.y - a.y) });
  }
  return { ...joinPages(pages), pageCount: pages.length };
}

/** 되풀이되는 머리글·쪽번호를 빼고, 쪽을 넘어간 표를 잇는다. pages는 각 쪽이 시작하는 글자 위치 */
function joinPages(pages) {
  const sig = (b) => `${Math.round(b.y / 4)}:${b.s?.replace(/\d+/g, '#')}`, count = {};
  for (const p of pages) for (const b of p.blocks) if (b.s) count[sig(b)] = (count[sig(b)] ?? 0) + 1;
  const repeated = (p, b) => b.s && pages.length > 1 && count[sig(b)] >= Math.max(2, pages.length * 0.5) && (b.y > p.height * 0.9 || b.y < p.height * 0.1);
  const out = [];
  pages.forEach((p, index) => {
    let first = true;
    for (const b of p.blocks) {
      if (repeated(p, b)) continue;
      const prev = out.at(-1);
      if (b.rows && first && prev?.rows && prev.rows[0].length === b.rows[0].length) { // 쪽을 넘어 이어진 표
        let rows = b.rows;
        if (rows[0].join() === prev.rows[0].join()) rows = rows.slice(1);
        if (rows[0] && !rows[0][0] && rows[0].some(Boolean)) { // 첫 칸이 비었으면 앞쪽 마지막 행의 나머지
          const q = prev.rows.at(-1);
          rows[0].forEach((c, i) => { if (c) q[i] = `${q[i]} ${c}`.trim(); });
          rows = rows.slice(1);
        }
        prev.rows.push(...rows);
        prev.pages.push(...rows.map(() => index + 1));
      } else out.push(b.rows ? { rows: b.rows, pages: b.rows.map(() => index + 1) } : { s: b.s, page: index + 1 });
      first = false;
    }
  });
  let text = '';
  const marks = [];
  const add = (line, page) => {
    if (page && marks.at(-1)?.page !== page) marks.push({ page, offset: text.length });
    text += `${line.replaceAll('\0', '')}\n`; // DB는 NUL 문자를 받지 않는다
  };
  for (const b of out) {
    if (!b.rows) { add(b.s, b.page); continue; }
    add('');
    tableLines(b.rows).forEach((line, i) => add(line, b.pages[i < 2 ? 0 : i - 1]));
    add('');
  }
  return { text: text.trimEnd(), pages: marks };
}

/** @returns {{ text, pages: {page, offset}[], extractor }} 읽을 수 없으면 code가 붙은 오류 */
async function readSource(buffer, kind) {
  const actual = sniff(buffer);
  if (actual === 'ole') throw fail('ENCRYPTED');
  if (actual !== kind) throw fail('WRONG_TYPE');
  let out;
  try {
    out = await (kind === 'pdf' ? readPdf : readDocx)(buffer);
  } catch (err) {
    if (err.name === 'PasswordException') throw fail('ENCRYPTED');
    throw fail('UNREADABLE');
  }
  const chars = out.text.replace(/[\s|-]/g, '').length;
  if (chars < MIN_CHARS || chars < (out.pageCount ?? 0) * MIN_CHARS_PER_PAGE) throw fail('NO_TEXT');
  return { text: out.text, pages: out.pages, extractor: EXTRACTOR[kind] };
}

module.exports = { readSource, sniff, joinPages, EXTRACTOR };
