/** 한국 시간 기준 날짜 'YYYY-MM-DD'. 서버는 UTC라 그냥 쓰면 오전 9시 전에는 전날(월초에는 전달)이 된다 */
function kstDate(now = new Date()) {
  return new Date(now.getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

module.exports = { kstDate };
