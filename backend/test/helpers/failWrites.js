// 고른 테이블의 저장(insert·update)이 DB 오류로 실패하게 한다. 돌려주는 함수를 부르면 원래대로 돌아간다
function failWrites(supabase, { table, method }) {
  const from = supabase.from;
  supabase.from = (name) => {
    const query = from.call(supabase, name);
    if (name !== table) return query;
    const result = { data: null, error: { message: '가짜 DB 오류' } };
    const failed = { single: async () => result, then: (ok, no) => Promise.resolve(result).then(ok, no) };
    for (const chain of ['eq', 'neq', 'select']) failed[chain] = () => failed;
    query[method] = () => failed;
    return query;
  };
  return () => { supabase.from = from; };
}

module.exports = { failWrites };
