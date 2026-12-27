// 실거래 자료에서 단지를 구분하는 규칙. 매매에는 단지 일련번호가 있지만 전월세에는 없어서
// 전월세는 법정동·지번·이름으로 잇는다. 같은 단지도 자료마다 이름 표기가 조금씩 다르다.

const normName = (name) => String(name ?? '').normalize('NFKC').toLowerCase().replace(/아파트|[\s()[\]{}.,·\-_'"]/g, '');
/** 전용 84.93㎡와 84.97㎡를 같은 "84㎡"로 본다 */
const areaGroup = (area) => Math.floor(Number(area));
const lotOf = (t) => `${t.umd}|${t.jibun}`;

/** 거래 목록 → 고를 수 있는 단지 목록 */
function listComplexes(trades) {
  const lots = new Map();
  // 일련번호가 있는 거래(매매)로 단지를 먼저 만들고 나머지를 거기에 붙인다
  for (const t of [...trades].sort((a, b) => (b.seq ? 1 : 0) - (a.seq ? 1 : 0))) {
    if (!t.umd || !t.name) continue;
    const lot = lots.get(lotOf(t)) ?? lots.set(lotOf(t), []).get(lotOf(t));
    const norm = normName(t.name);
    let found = t.seq
      ? lot.find((c) => c.seq === t.seq)
      : lot.find((c) => c.names.includes(norm)) ?? (lot.length === 1 && lot[0].seq ? lot[0] : undefined);
    if (!found) {
      found = { key: t.seq ?? norm, seq: t.seq, umd: t.umd, jibun: t.jibun, name: t.name, names: [], buildYear: null, areas: [], sales: 0, rents: 0, lastDate: '' };
      lot.push(found);
    }
    if (!found.names.includes(norm)) found.names.push(norm);
    if (!found.areas.includes(areaGroup(t.area))) found.areas.push(areaGroup(t.area));
    found.buildYear ??= t.buildYear;
    if (t.kind === 'sale') found.sales += 1; else found.rents += 1;
    if (t.date > found.lastDate) found.lastDate = t.date;
  }
  return [...lots.values()].flatMap((lot) => lot.map((c) => ({ ...c, areas: c.areas.sort((a, b) => a - b), soleOnLot: lot.length === 1 })))
    .sort((a, b) => a.name.localeCompare(b.name, 'ko') || a.umd.localeCompare(b.umd, 'ko'));
}

/** 저장한 단지(apt_complexes 행)의 거래인지 */
function belongsTo(complex, t) {
  if (t.seq && complex.apt_seq) return t.seq === complex.apt_seq;
  if (t.umd !== complex.umd || t.jibun !== complex.jibun) return false;
  return complex.sole_on_lot || complex.names.includes(normName(t.name));
}

module.exports = { normName, areaGroup, listComplexes, belongsTo };
