// 실거래가 조회에 쓰는 시·군·구 코드를 행정표준코드관리시스템(code.go.kr)의 현존 법정동 목록에서 다시 만든다.
// 행정구역이 바뀌면 실행한다: node scripts/realestate-districts.mjs
import { writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const URL_LIST = 'https://www.code.go.kr/stdcode/regCodeL.do';
const OUT = new URL('../backend/lib/realestate/districts.json', import.meta.url);
const optionsOf = (html, name) => {
  const select = html.match(new RegExp(`<select name="${name}"[\\s\\S]*?</select>`))?.[0] ?? '';
  return [...select.matchAll(/<option value="(\d+)"[^>]*>([^<]+)</g)].map(([, code, label]) => ({ code, name: label.trim() }));
};
async function page(sidoCd) {
  const body = new URLSearchParams({ cPage: '1', codeseId: '00002', pageSize: '10', regionCd: '', locataddNm: '', sidoCd, sggCd: '*', umdCd: '*', riCd: '*', disuseAt: '0', searchOk: '0', chkWantCnt: '0' });
  const res = await fetch(URL_LIST, { method: 'POST', body, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

const districts = [];
for (const sido of optionsOf(await page('*'), 'sidoCd')) {
  await sleep(500);
  const found = optionsOf(await page(sido.code), 'sggCd');
  // 구가 있는 시(고양시 등)는 구 단위로만 거래가 나온다
  const list = found.filter((d) => !found.some((o) => o !== d && o.name.startsWith(`${d.name} `)));
  districts.push(...list.map((d) => ({ code: sido.code + d.code, sido: sido.name, name: d.name })));
}
if (districts.length < 200) throw new Error(`시·군·구가 ${districts.length}개뿐입니다. 목록 화면이 바뀌었는지 확인하세요.`);
districts.sort((a, b) => a.code.localeCompare(b.code));
writeFileSync(OUT, `[\n${districts.map((d) => `  ${JSON.stringify(d)}`).join(',\n')}\n]\n`);
console.log(`시·군·구 ${districts.length}개`);
