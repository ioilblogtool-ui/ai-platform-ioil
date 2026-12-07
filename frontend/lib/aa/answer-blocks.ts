// Sprint 12 Q2 — 외부 AI 답변을 Finding 발췌 단위(블록)로 나눈다. 순수 함수 (런타임 import 없음, Node 테스트 대상)
// 규칙: 줄바꿈을 LF로 맞춘 뒤 빈 줄로 나눈다. 코드 펜스(``` / ~~~) 안의 빈 줄은 나누지 않는다.
// 각 블록의 text는 LF 정규화한 원문의 부분 문자열 그대로다 → 서버의 발췌 포함 검사(EXCERPT_NOT_IN_ANSWER)를 항상 통과한다.

export const EXCERPT_MAX = 4000;

export type AnswerBlockKind = 'heading' | 'code' | 'list' | 'table' | 'quote' | 'text';

export interface AnswerBlock {
  index: number;
  /** LF 정규화한 원문에서의 위치 [start, end) */
  start: number;
  end: number;
  text: string;
  kind: AnswerBlockKind;
  /** Finding 만들기 버튼을 보일지: 제목만 있는 블록·4,000자 초과는 제외 */
  selectable: boolean;
}

export const toLf = (s: string) => s.replace(/\r\n?/g, '\n');

const FENCE = /^ {0,3}(`{3,}|~{3,})/;

function kindOf(text: string): AnswerBlockKind {
  const first = text.split('\n')[0];
  const lines = text.split('\n');
  if (FENCE.test(first)) return 'code';
  if (lines.every((l) => /^ {0,3}#{1,6}\s/.test(l))) return 'heading';
  if (/^ {0,3}\|/.test(first) && lines.length > 1 && /^ {0,3}\|?\s*:?-{3,}/.test(lines[1])) return 'table';
  if (/^ {0,3}>/.test(first)) return 'quote';
  if (/^ {0,3}([-*+]|\d{1,9}[.)])\s/.test(first)) return 'list';
  return 'text';
}

export function splitAnswerBlocks(answerMd: string): AnswerBlock[] {
  const src = toLf(answerMd ?? '');
  const blocks: AnswerBlock[] = [];
  let pos = 0;
  let blockStart = -1;
  let blockEnd = -1;
  let fence: string | null = null;

  const flush = () => {
    if (blockStart < 0) return;
    const text = src.slice(blockStart, blockEnd);
    const kind = kindOf(text);
    blocks.push({
      index: blocks.length, start: blockStart, end: blockEnd, text, kind,
      selectable: kind !== 'heading' && text.trim().length > 0 && text.length <= EXCERPT_MAX,
    });
    blockStart = -1;
  };

  while (pos <= src.length) {
    const nl = src.indexOf('\n', pos);
    const lineEnd = nl === -1 ? src.length : nl;
    const line = src.slice(pos, lineEnd);
    const blank = line.trim() === '';

    if (fence) {
      if (blockStart < 0) blockStart = pos;
      blockEnd = lineEnd;
      const m = FENCE.exec(line);
      if (m && m[1][0] === fence[0] && m[1].length >= fence.length && line.trim() === m[1]) fence = null;
    } else if (blank) {
      flush();
    } else {
      const m = FENCE.exec(line);
      if (m) fence = m[1];
      if (blockStart < 0) blockStart = pos;
      blockEnd = lineEnd;
    }
    if (nl === -1) break;
    pos = nl + 1;
  }
  flush();
  return blocks;
}

/** 발췌 첫 줄로 제목 미리 채우기: Markdown 기호를 걷어내고 120자로 자른다 */
export function titleFromExcerpt(text: string, max = 120): string {
  const first = toLf(text).split('\n').map((l) => l.trim()).find((l) => l && !FENCE.test(l)) ?? '';
  const plain = first
    .replace(/^#{1,6}\s+/, '')
    .replace(/^>\s*/, '')
    .replace(/^([-*+]|\d{1,9}[.)])\s+/, '')
    .replace(/^\|/, '').replace(/\|$/, '').replace(/\s*\|\s*/g, ' · ')
    .replace(/\*\*(.+?)\*\*|__(.+?)__/g, '$1$2')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .trim();
  return plain.length > max ? `${plain.slice(0, max - 1)}…` : plain;
}
