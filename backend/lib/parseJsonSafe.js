// Claude 응답에서 JSON 객체를 꺼낸다.
// 응답이 ```json 마크다운 블록으로 감싸져 있거나 앞뒤에 설명 문장이 붙어 있어도 처리한다.
// 파싱할 수 없으면 null을 반환한다 (예외를 던지지 않는다).
function parseJsonSafe(text) {
  if (typeof text !== 'string') return null;
  const stripped = text
    .replace(/^```json?\s*/im, '')
    .replace(/```\s*$/im, '')
    .trim();
  const match = stripped.match(/\{[\s\S]*\}/);
  if (!match) return null;
  try { return JSON.parse(match[0]); } catch { return null; }
}

module.exports = { parseJsonSafe };
