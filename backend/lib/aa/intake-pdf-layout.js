// PDF 글자 배치를 바로잡는 규칙. 글자 조각은 { s: 글, x, y, w: 폭, h: 글자 크기 } (y는 위로 갈수록 크다)
const ID_CELL = /^[A-Za-z가-힣]{1,12}([-_. ]?[A-Za-z0-9]{1,8}){0,3}[-_. ]?\d{1,5}$/;
const HANGUL = /[가-힣]/;

/** 굵게 보이려고 거의 같은 자리에 겹쳐 찍은 글을 하나만 남긴다 */
function dropOverlays(items) {
  const seen = new Map();
  return items.filter((t) => {
    const same = seen.get(t.s) ?? [];
    if (same.some((o) => Math.abs(o.x - t.x) < Math.min(t.h * 0.3, t.w * 0.4) && Math.abs(o.y - t.y) < t.h * 0.2)) return false;
    seen.set(t.s, [...same, t]);
    return true;
  });
}

/** 자간이 넓은 줄("가 상  주 문")은 조각 안의 띄어쓰기를 지운다. 낱말은 다른 조각으로 나뉘어 있다 */
function closeSpacing(line) {
  const chars = line.map((t) => t.s.replace(/\s/g, '')).join('');
  const tokens = line.flatMap((t) => t.s.trim().split(/\s+/)).length;
  const spaced = line.length > 1 && tokens >= 4 && tokens > line.length && chars.length / tokens <= 1.3 && HANGUL.test(chars);
  return spaced ? line.map((t) => ({ ...t, s: t.s.replace(/\s/g, '') })) : line;
}

/** 글자를 벌려 쓰거나 줄이 나뉜 번호·칸 이름: "S F R - 0 0 1" → "SFR-001", "SFR- 001" → "SFR-001", "구 분" → "구분" */
function closeLabel(s, inCell) {
  const joined = s.replace(/\s/g, '');
  if (joined === s) return s;
  if (inCell && /^[가-힣](\s[가-힣]){1,5}$/.test(s)) return joined;
  const tokens = s.split(/\s+/);
  const letters = tokens.length >= 4 && joined.length / tokens.length <= 1.3;
  const wrapped = inCell && /^\S+[-_]\s\d{1,5}$/.test(s);
  return (letters || wrapped) && /^[A-Za-z가-힣]+[-_.]?[A-Za-z0-9]*[-_.]?\d+$/.test(joined) && ID_CELL.test(joined) ? joined : s;
}

/** 양옆 테두리가 없는 표: 가로선 두 개 이상이 세로선 바깥까지 이어지면 그 끝을 칸의 경계로 본다 */
function openSides(xs, h) {
  if (!xs.length) return xs;
  const MIN = 12;
  const left = h.map((s) => s.x0).filter((x) => x < xs[0] - MIN), right = h.map((s) => s.x1).filter((x) => x > xs.at(-1) + MIN);
  return [...(left.length > 1 ? [Math.min(...left)] : []), ...xs, ...(right.length > 1 ? [Math.max(...right)] : [])];
}

const MIN_COLUMN_LINES = 5;

/** 한쪽 단이 문장으로 채워져 있는지. 짧은 이름만 늘어선 선 없는 표와 구분한다 */
function isColumn(lines, pageWidth) {
  if (lines.length < MIN_COLUMN_LINES) return false;
  const from = lines.map((l) => Math.min(...l.map((t) => t.x))), to = lines.map((l) => Math.max(...l.map((t) => t.x + t.w)));
  const x0 = Math.min(...from), width = Math.max(...to) - x0;
  return width > pageWidth * 0.3 && to.filter((x, i) => x - from[i] > width * 0.75).length >= lines.length * 0.4
    && from.filter((x) => x - x0 < 25).length >= lines.length * 0.7;
}

/**
 * 2단으로 짠 구간을 찾는다. lines는 위에서 아래로, 각 줄은 글자 조각 배열이다.
 * 확실하지 않으면 null (줄 순서대로 읽는다).
 * @returns {{ start, end, left, right } | null} start~end(끝은 제외) 줄을 왼쪽 단·오른쪽 단의 줄로 나눈 것
 */
function findColumns(lines, pageWidth) {
  let best = null;
  for (let x = pageWidth * 0.35; x <= pageWidth * 0.65; x += 3) {
    for (let start = 0, i = 0; i <= lines.length; i++) {
      if (i < lines.length && !lines[i].some((t) => t.x < x && t.x + t.w > x)) continue;
      if (i - start > (best ? best.end - best.start : MIN_COLUMN_LINES - 1)) {
        const part = lines.slice(start, i), side = (f) => part.map((l) => l.filter(f)).filter((l) => l.length);
        const left = side((t) => t.x < x), right = side((t) => t.x >= x);
        if (isColumn(left, pageWidth) && isColumn(right, pageWidth)) best = { start, end: i, left, right };
      }
      start = i + 1;
    }
  }
  return best;
}

module.exports = { ID_CELL, dropOverlays, closeSpacing, closeLabel, openSides, findColumns };
