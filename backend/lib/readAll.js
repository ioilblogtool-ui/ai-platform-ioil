const PAGE = 1000; // Supabase가 한 번에 돌려주는 최대 행 수. 넘으면 조용히 잘리므로 나눠 읽는다

/** buildQuery()가 만든 조회의 모든 행. 쪽마다 새 쿼리가 필요해 함수로 받고, id 열을 select해야 한다 */
async function readAll(buildQuery) {
  const rows = [];
  for (;;) {
    const { data, error } = await buildQuery().order('id').range(rows.length, rows.length + PAGE - 1);
    if (error) throw error;
    rows.push(...data);
    if (data.length < PAGE) return rows;
  }
}

module.exports = { readAll };
