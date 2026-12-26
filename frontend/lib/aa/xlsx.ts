// 표 여러 장을 XLSX로 만든다. 쓰기만 하고, 글자는 모두 글자로 넣어 '='로 시작해도 수식이 되지 않는다.
import { xml } from './diagram-export.ts';
import { zip } from './zip.ts';

/** formula는 같은 행의 다른 칸으로 계산하는 식. value는 Excel이 다시 계산하기 전에 보일 값이다 */
export type Cell = string | number | null | { formula: string; value: number };
export type Sheet = { name: string; columns: { title: string; width: number }[]; rows: Cell[][] };

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006';
const TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
const MAX_TEXT = 32767;   // Excel 한 칸의 한도
const STYLE = { body: 1, head: 2 };

/** 0 → A, 26 → AA */
export const columnName = (index: number): string => (index >= 26 ? columnName(Math.floor(index / 26) - 1) : '') + String.fromCharCode(65 + (index % 26));

function cellXml(cell: Cell, ref: string, style: number): string {
  if (cell === null || cell === '') return `<c r="${ref}" s="${style}"/>`;
  if (typeof cell === 'number') return Number.isFinite(cell) ? `<c r="${ref}" s="${style}"><v>${cell}</v></c>` : `<c r="${ref}" s="${style}"/>`;
  if (typeof cell === 'object') return `<c r="${ref}" s="${style}"><f>${xml(cell.formula)}</f><v>${cell.value}</v></c>`;
  const text = cell.length > MAX_TEXT ? `${cell.slice(0, MAX_TEXT - 1)}…` : cell;
  // _x000D_ 같은 글자는 Excel이 문자 코드로 읽는다. 밑줄을 풀어 써서 그대로 보이게 한다
  return `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${xml(text.replace(/\r\n?/g, '\n').replace(/_(?=x[0-9A-Fa-f]{4}_)/g, '_x005F_'))}</t></is></c>`;
}

function sheetXml({ columns, rows }: Sheet, first: boolean): string {
  const line = (cells: Cell[], r: number, style: number) => `<row r="${r}">${cells.map((c, i) => cellXml(c, `${columnName(i)}${r}`, style)).join('')}</row>`;
  const range = `A1:${columnName(columns.length - 1)}${rows.length + 1}`;
  return `${HEAD}<worksheet xmlns="${MAIN}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="${range}"/>`
    + `<sheetViews><sheetView${first ? ' tabSelected="1"' : ''} workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews>`
    + `<cols>${columns.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.width}" customWidth="1"/>`).join('')}</cols>`
    + `<sheetData>${line(columns.map((c) => c.title), 1, STYLE.head)}${rows.map((r, i) => line(r, i + 2, STYLE.body)).join('')}</sheetData>`
    + `<autoFilter ref="${range}"/><pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="landscape" fitToHeight="0"/></worksheet>`;
}

const styles = () => {
  const align = '<alignment vertical="top" wrapText="1"/>', font = '<name val="맑은 고딕"/>';
  return `${HEAD}<styleSheet xmlns="${MAIN}"><fonts count="2"><font><sz val="10"/>${font}</font><font><b/><sz val="10"/>${font}</font></fonts>`
    + '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE8EAED"/><bgColor indexed="64"/></patternFill></fill></fills>'
    + '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
    + `<cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1">${align}</xf><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1">${align}</xf></cellXfs>`
    + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
};

/** 시트 이름은 31자 이하이고 \ / ? * [ ] : 를 쓰지 않는다 (부르는 쪽이 정한 고정 이름) */
export function buildXlsx(sheets: Sheet[]): Uint8Array<ArrayBuffer> {
  const rel = (id: number, type: string, target: string) => `<Relationship Id="rId${id}" Type="${REL}/${type}" Target="${target}"/>`;
  const rels = (items: string[]) => `${HEAD}<Relationships xmlns="${PACKAGE}/relationships">${items.join('')}</Relationships>`;
  return zip([
    { name: '[Content_Types].xml', data: `${HEAD}<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${TYPE}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${TYPE}.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${TYPE}.worksheet+xml"/>`).join('')}</Types>` },
    { name: '_rels/.rels', data: rels([rel(1, 'officeDocument', 'xl/workbook.xml')]) },
    { name: 'xl/workbook.xml', data: `${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets>${sheets.map((s, i) => `<sheet name="${xml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>` },
    { name: 'xl/_rels/workbook.xml.rels', data: rels([...sheets.map((_, i) => rel(i + 1, 'worksheet', `worksheets/sheet${i + 1}.xml`)), rel(sheets.length + 1, 'styles', 'styles.xml')]) },
    { name: 'xl/styles.xml', data: styles() },
    ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: sheetXml(s, i === 0) })),
  ]);
}
