// 채용 페이지 HTML을 줄 단위 글로 바꾼다.
const NAMED = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', middot: '·', bull: '•', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', ndash: '–', hellip: '…' };

const codePoint = (n) => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '');
const decode = (s) => s
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => codePoint(parseInt(n, 16)))
  .replace(/&#(\d+);/g, (_, n) => codePoint(+n))
  .replace(/&([a-z]+);/gi, (m, n) => NAMED[n.toLowerCase()] ?? m);

// 두 번 푸는 이유: 본문을 이스케이프한 HTML로 넣는 사이트가 있다
const toLines = (html) => decode(decode(String(html || '')
  .replace(/<!--[\s\S]*?-->|<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, '')
  .replace(/\s*\n\s*/g, ' ')
  .replace(/<\/?(br|p|li|ul|ol|div|h\d|tr|td|th|dl|dt|dd|section|table)\b[^>]*>/gi, '\n')
  .replace(/<[^>]+>/g, '')))
  .split('\n').map((l) => l.replace(/[\s\u200b]+/g, ' ').trim()).filter(Boolean);

/** 시작 문구 뒤부터 끝 문구 앞까지. 문구를 못 찾으면 null (페이지 구조가 바뀐 것) */
function between(lines, start, end) {
  const from = lines.findIndex((l) => start.test(l));
  if (from < 0) return null;
  const rest = lines.slice(from + 1);
  const to = rest.findIndex((l) => end.test(l));
  return to < 0 ? null : rest.slice(0, to);
}

module.exports = { decode, toLines, between };
