// 국토교통부 아파트 실거래가 API (매매 상세 15126468, 전월세 15126474). 시·군·구와 계약월 단위로만 조회된다.
// 인증키가 주소에 들어가므로 요청 주소와 원래 오류 문구를 로그나 응답에 남기지 않는다.
const { setTimeout: sleep } = require('node:timers/promises');

const BASE = 'https://apis.data.go.kr/1613000';
const PATHS = {
  sale: '/RTMSDataSvcAptTradeDev/getRTMSDataSvcAptTradeDev',
  rent: '/RTMSDataSvcAptRent/getRTMSDataSvcAptRent',
};
const PAGE = 1000;
const MAX_PAGES = 20;
const TIMEOUT_MS = 20_000;

class MolitError extends Error {
  constructor(message, code, retry = false) { super(message); this.code = code; this.retry = retry; }
}

/** 포털은 인증키를 두 형태(인코딩·디코딩)로 준다. 어느 쪽을 넣어도 되게 원래 값으로 되돌린다 */
function serviceKey() {
  const key = (process.env.MOLIT_API_KEY || '').trim();
  if (!key.includes('%')) return key;
  try { return decodeURIComponent(key); } catch { return key; }
}
const isEnabled = () => !!serviceKey();

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (s) => s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (all, dec, hex, name) =>
  (dec || hex ? String.fromCodePoint(parseInt(dec || hex, dec ? 10 : 16)) : ENTITIES[name] ?? all));
/** 태그 하나의 값. 이 API의 항목은 한 겹이라 XML 해석기가 필요 없다 */
function tag(xml, name) {
  const m = xml.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`));
  return m ? decode(m[1].replace(/^<!\[CDATA\[([\s\S]*)\]\]>$/, '$1')).trim() : '';
}

const KEY_CODES = ['20', '30', '31', '32'];
function parsePage(xml) {
  const gateway = tag(xml, 'returnReasonCode');
  if (gateway === '22') throw new MolitError('실거래가 API의 하루 호출 한도를 넘었습니다.', 'MOLIT_LIMIT');
  if (KEY_CODES.includes(gateway)) throw new MolitError('실거래가 API 인증키를 쓸 수 없습니다. 키와 활용신청 상태를 확인해 주세요.', 'MOLIT_KEY');
  const result = tag(xml, 'resultCode');
  if (gateway || !/^0+$/.test(result)) throw new MolitError(`실거래가 API가 오류를 보냈습니다 (${(gateway || result || '알 수 없음').slice(0, 10)}).`, 'MOLIT_RESPONSE', true);
  const total = Number(tag(xml, 'totalCount') || NaN);
  if (!Number.isInteger(total)) throw new MolitError('실거래가 API 응답에서 건수를 읽지 못했습니다.', 'MOLIT_RESPONSE', true);
  return { total, items: [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map((m) => m[1]) };
}

const won = (text) => {
  const digits = text.replace(/[,\s]/g, '');
  return /^\d+$/.test(digits) ? Number(digits) * 10_000 : null;
};
const int = (text) => (/^-?\d+$/.test(text) ? Number(text) : null);

/** 항목 하나 → 저장할 거래. 날짜·면적·금액을 읽지 못하면 null */
function toTrade(item, source) {
  const t = (name) => tag(item, name);
  const [y, m, d] = ['dealYear', 'dealMonth', 'dealDay'].map((k) => t(k).padStart(2, '0'));
  const date = `${y}-${m}-${d}`;
  const area = Number(t('excluUseAr'));
  const price = won(t(source === 'sale' ? 'dealAmount' : 'deposit'));
  const monthlyRent = source === 'sale' ? 0 : won(t('monthlyRent') || '0');
  const time = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(time.getTime()) || time.toISOString().slice(0, 10) !== date || !(area > 0) || price === null || monthlyRent === null) return null;
  return {
    umd: t('umdNm'), jibun: t('jibun'), name: t('aptNm'), seq: t('aptSeq') || null, buildYear: int(t('buildYear')),
    kind: source === 'sale' ? 'sale' : monthlyRent > 0 ? 'wolse' : 'jeonse',
    date, area, floor: int(t('floor')) ?? 0, price, monthlyRent,
    canceled: t('cdealType').toUpperCase() === 'O',
    contract: t('contractType').slice(0, 10), renewalRight: t('useRRRight') === '사용', dealing: t('dealingGbn').slice(0, 10),
  };
}

async function fetchPage(source, lawdCd, ym, pageNo) {
  const query = new URLSearchParams({ serviceKey: serviceKey(), LAWD_CD: lawdCd, DEAL_YMD: ym, pageNo: String(pageNo), numOfRows: String(PAGE) });
  let res, text;
  try {
    res = await globalThis.fetch(`${BASE}${PATHS[source]}?${query}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    text = await res.text();
  } catch {
    throw new MolitError('실거래가 API에 연결하지 못했습니다.', 'MOLIT_NETWORK', true);
  }
  if (text.includes('<returnReasonCode>') || res.ok) return parsePage(text);
  if (res.status === 401 || res.status === 403) throw new MolitError('실거래가 API 인증키를 쓸 수 없습니다. 키와 활용신청 상태를 확인해 주세요.', 'MOLIT_KEY');
  if (res.status === 429) throw new MolitError('실거래가 API의 호출 한도를 넘었습니다.', 'MOLIT_LIMIT');
  throw new MolitError(`실거래가 API가 응답하지 않습니다 (HTTP ${res.status}).`, 'MOLIT_NETWORK', true);
}

/** 한 시·군·구의 한 달 거래 전부. 끝까지 읽지 못하면 던진다 (일부만 읽고 나머지를 지우지 않게) */
async function fetchMonth(source, lawdCd, ym, { wait = sleep } = {}) {
  const items = [];
  for (let pageNo = 1; pageNo <= MAX_PAGES; pageNo++) {
    let page;
    try {
      page = await fetchPage(source, lawdCd, ym, pageNo);
    } catch (err) {
      if (!err.retry) throw err;
      await wait(1500);
      page = await fetchPage(source, lawdCd, ym, pageNo);
    }
    // 쪽 번호가 듣지 않으면 같은 쪽이 다시 온다
    if (pageNo > 1 && page.items.length && page.items[0] === items[0] && page.items.at(-1) === items[page.items.length - 1]) break;
    items.push(...page.items);
    if (items.length >= page.total) return items.map((i) => toTrade(i, source)).filter(Boolean);
    if (!page.items.length) break;
  }
  throw new MolitError(`실거래가 ${ym} 자료를 끝까지 읽지 못했습니다.`, 'MOLIT_INCOMPLETE');
}

module.exports = { fetchMonth, isEnabled, parsePage, toTrade, MolitError };
