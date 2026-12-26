// 참조 아키텍처 패턴. 원본은 patterns/*.json 이고, 파일을 더하면 목록에 나온다.
// 화면이 modelFragment의 ID를 새로 만들어 프로젝트에 넣는다. 패턴을 고쳐도 이미 넣은 설계는 바뀌지 않는다.
const fs = require('node:fs');
const path = require('node:path');

const DIR = path.join(__dirname, 'patterns');

const PATTERNS = fs.readdirSync(DIR).filter((name) => name.endsWith('.json'))
  .map((name) => JSON.parse(fs.readFileSync(path.join(DIR, name), 'utf8')))
  .sort((a, b) => a.order - b.order);

module.exports = { PATTERNS };
