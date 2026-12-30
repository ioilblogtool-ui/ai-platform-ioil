// Markdown 문서를 Word 파일(DOCX)로 만든다. 브라우저 안에서만 만들고, 제목·문단·목록·표·굵게만 옮긴다.
// 이름과 연락처는 파일에만 넣는다. 구조를 고치면 실제 Word에서 복구 경고 없이 열리는지 확인한다
import { marked, type Token, type Tokens } from 'marked';
import { zip } from '../aa/zip.ts';

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006';
const TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml';
const PAGE_WIDTH = 9638;    // A4에서 양쪽 여백 2cm를 뺀 폭 (1/20pt)
const MAX_LEVEL = 2;

// XML에 넣을 수 없는 제어 문자는 뺀다
const xml = (text: string) => text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const ENTITY: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };
const plain = (text: string) => text.replace(/&(?:amp|lt|gt|quot|#39);/g, (e) => ENTITY[e]);

const run = (text: string, bold: boolean) => text.split('\n')
  .map((t, i) => `<w:r>${bold ? '<w:rPr><w:b/></w:rPr>' : ''}${i ? '<w:br/>' : ''}<w:t xml:space="preserve">${xml(t)}</w:t></w:r>`).join('');
function runs(tokens: Token[] | undefined, bold = false): string {
  return (tokens ?? []).map((t) => {
    if (t.type === 'br') return '<w:r><w:br/></w:r>';
    const inner = (t as { tokens?: Token[] }).tokens;
    if (inner?.length) return runs(inner, bold || t.type === 'strong');
    return run(plain((t as { text?: string }).text ?? t.raw), bold || t.type === 'strong');
  }).join('');
}
const para = (inner: string, style = '', more = '') => `<w:p><w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ''}${more}</w:pPr>${inner}</w:p>`;

interface Numbers { count: number }
function blocks(tokens: Token[], numbers: Numbers, level = 0): string {
  return tokens.map((t) => {
    if (t.type === 'heading') return para(runs(t.tokens), `Heading${Math.min((t as Tokens.Heading).depth, 4)}`);
    if (t.type === 'list') return list(t as Tokens.List, numbers, level);
    if (t.type === 'table') return table(t as Tokens.Table);
    if (t.type === 'blockquote') return blocks(t.tokens ?? [], numbers, level);
    if (t.type === 'paragraph' || t.type === 'text') return para(runs(t.tokens ?? [t]));
    if (t.type === 'code' || t.type === 'html') return para(run((t as { text: string }).text.trimEnd(), false));
    return '';     // 빈 줄, 가로줄
  }).join('');
}
function list(token: Tokens.List, numbers: Numbers, level: number): string {
  // 번호 목록마다 1부터 다시 센다. 1은 점 목록이다
  const id = token.ordered ? (numbers.count += 1) : 1;
  const mark = `<w:numPr><w:ilvl w:val="${Math.min(level, MAX_LEVEL)}"/><w:numId w:val="${id}"/></w:numPr>`;
  return token.items.map((item) => {
    const [first, ...rest] = item.tokens.filter((t) => t.type !== 'space');
    const text = first && (first.type === 'text' || first.type === 'paragraph') ? first : null;
    return para(text ? runs((text as Tokens.Text).tokens ?? [text]) : '', 'ListParagraph', mark) + blocks(text || !first ? rest : [first, ...rest], numbers, level + 1);
  }).join('');
}
function table(token: Tokens.Table): string {
  const width = Math.floor(PAGE_WIDTH / token.header.length);
  const row = (cells: Tokens.TableCell[], head: boolean) => `<w:tr>${head ? '<w:trPr><w:tblHeader/></w:trPr>' : ''}${cells.map((c) => `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/>${head ? '<w:shd w:val="clear" w:color="auto" w:fill="E8EAED"/>' : ''}</w:tcPr>${para(runs(c.tokens, head))}</w:tc>`).join('')}</w:tr>`;
  const border = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((side) => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/>`).join('');
  return `<w:tbl><w:tblPr><w:tblW w:w="${width * token.header.length}" w:type="dxa"/><w:tblBorders>${border}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="40" w:type="dxa"/><w:left w:w="100" w:type="dxa"/><w:bottom w:w="40" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${token.header.map(() => `<w:gridCol w:w="${width}"/>`).join('')}</w:tblGrid>${row(token.header, true)}${token.rows.map((r) => row(r, false)).join('')}</w:tbl>${para('')}`;
}

function styles() {
  const heading = (level: number, size: number, before: number, extra = '') => `<w:style w:type="paragraph" w:styleId="Heading${level}"><w:name w:val="heading ${level}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/>${extra}<w:spacing w:before="${before}" w:after="80"/><w:outlineLvl w:val="${level - 1}"/></w:pPr><w:rPr><w:b/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/></w:rPr></w:style>`;
  return `${HEAD}<w:styles xmlns:w="${W}"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="맑은 고딕" w:eastAsia="맑은 고딕" w:hAnsi="맑은 고딕"/><w:sz w:val="20"/><w:szCs w:val="20"/><w:lang w:val="en-US" w:eastAsia="ko-KR"/></w:rPr></w:rPrDefault>`
    + '<w:pPrDefault><w:pPr><w:spacing w:after="80" w:line="240" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>'
    + heading(1, 36, 0) + heading(2, 26, 320, '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="2" w:color="7F7F7F"/></w:pBdr>') + heading(3, 22, 240) + heading(4, 20, 160)
    + '<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="40"/></w:pPr></w:style></w:styles>';
}
function numbering(count: number) {
  const level = (i: number, format: string, text: string) => `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${format}"/><w:lvlText w:val="${text}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${360 * (i + 1)}" w:hanging="280"/></w:pPr></w:lvl>`;
  const levels = Array.from({ length: MAX_LEVEL + 1 }, (_, i) => i);
  return `${HEAD}<w:numbering xmlns:w="${W}"><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>${levels.map((i) => level(i, 'bullet', i % 2 ? '–' : '•')).join('')}</w:abstractNum>`
    + `<w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/>${levels.map((i) => level(i, 'decimal', `%${i + 1}.`)).join('')}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>`
    + `${Array.from({ length: count - 1 }, (_, i) => `<w:num w:numId="${i + 2}"><w:abstractNumId w:val="1"/>${levels.map((l) => `<w:lvlOverride w:ilvl="${l}"><w:startOverride w:val="1"/></w:lvlOverride>`).join('')}</w:num>`).join('')}</w:numbering>`;
}

/** contact는 줄마다 한 문단이다. 첫 제목 바로 아래에 이름과 함께 넣는다 */
export function buildDocx(markdown: string, { name = '', contact = '' }: { name?: string; contact?: string } = {}): Uint8Array<ArrayBuffer> {
  const tokens = marked.lexer(markdown, { gfm: true, breaks: true });
  const numbers = { count: 1 };
  const person = [name.trim() && para(run(name.trim(), true)), ...contact.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => para(run(l, false)))].filter(Boolean).join('');
  const at = tokens.findIndex((t) => t.type !== 'space');
  const split = at >= 0 && tokens[at].type === 'heading' ? at + 1 : 0;
  const body = blocks(tokens.slice(0, split), numbers) + person + blocks(tokens.slice(split), numbers);
  const rels = (items: [string, string][]) => `${HEAD}<Relationships xmlns="${PACKAGE}/relationships">${items.map(([type, target], i) => `<Relationship Id="rId${i + 1}" Type="${REL}/${type}" Target="${target}"/>`).join('')}</Relationships>`;
  const part = (path: string, type: string) => `<Override PartName="/word/${path}.xml" ContentType="${TYPE}.${type}+xml"/>`;
  return zip([
    { name: '[Content_Types].xml', data: `${HEAD}<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${part('document', 'document.main')}${part('styles', 'styles')}${part('numbering', 'numbering')}${part('footer1', 'footer')}</Types>` },
    { name: '_rels/.rels', data: rels([['officeDocument', 'word/document.xml']]) },
    { name: 'word/document.xml', data: `${HEAD}<w:document xmlns:w="${W}" xmlns:r="${REL}"><w:body>${body || para('')}<w:sectPr><w:footerReference w:type="default" r:id="rId3"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr></w:body></w:document>` },
    { name: 'word/_rels/document.xml.rels', data: rels([['styles', 'styles.xml'], ['numbering', 'numbering.xml'], ['footer', 'footer1.xml']]) },
    { name: 'word/styles.xml', data: styles() },
    { name: 'word/numbering.xml', data: numbering(numbers.count) },
    { name: 'word/footer1.xml', data: `${HEAD}<w:ftr xmlns:w="${W}"><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:fldSimple w:instr=" PAGE "><w:r><w:t>1</w:t></w:r></w:fldSimple></w:p></w:ftr>` },
  ]);
}
