// 한동안 쓰지 않으면 DB를 읽는 첫 요청이 몇 초씩 걸려서, 정해진 간격으로 DB를 가볍게 조회한다.
// DB_KEEP_WARM_MINUTES(1~60)를 넣어야 켜진다. 데이터를 바꾸지 않고, 조회한 값은 쓰지 않는다.
const TABLES = ['aa_projects', 'aa_requirements', 'content_items'];
const NO_USER = '00000000-0000-0000-0000-000000000000';
const SLOW_MS = 1000;

/** 켜져 있으면 간격(ms), 꺼져 있거나 값이 잘못됐으면 null */
function keepWarmInterval(value) {
  const minutes = Number(value);
  return Number.isFinite(minutes) && minutes >= 1 && minutes <= 60 ? minutes * 60_000 : null;
}

/** 로그인 확인이 쓰는 auth 쪽과 자료를 읽는 REST 쪽을 한 번씩 조회하고 걸린 시간을 남긴다. 던지지 않는다 */
async function warmDb(supabase, log = console) {
  const started = Date.now();
  const checks = [
    // 없는 사용자를 찾으므로 404가 정상이다 (사용자 정보를 가져오지 않는다)
    ['auth', () => supabase.auth.admin.getUserById(NO_USER), (error) => error.status === 404],
    ...TABLES.map((table) => [table, () => supabase.from(table).select('id').limit(1), () => false]),
  ];
  const results = await Promise.all(checks.map(async ([name, run, expected]) => {
    try {
      const { error } = await run();
      return error && !expected(error) ? `${name}: ${error.message}` : null;
    } catch (err) {
      return `${name}: ${err.message}`;
    }
  }));
  const ms = Date.now() - started;
  const failed = results.filter(Boolean);
  if (failed.length) log.error(`[DB] 깨워 두기 실패 (${ms}ms) ${failed.join(', ')}`);
  else if (ms >= SLOW_MS) log.warn(`[DB] 깨워 두기 조회가 느림 (${ms}ms)`);
  return { ms, failed };
}

/** 켜져 있으면 바로 한 번, 그다음 간격마다 조회한다. 앞 조회가 끝나지 않았으면 건너뛴다 */
function startDbKeepWarm(supabase, { value = process.env.DB_KEEP_WARM_MINUTES, log = console } = {}) {
  const interval = keepWarmInterval(value);
  if (!interval) {
    if (value) log.warn('[DB] DB_KEEP_WARM_MINUTES는 1~60 사이 숫자여야 합니다. 깨워 두기를 켜지 않습니다.');
    return null;
  }
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try { await warmDb(supabase, log); } finally { running = false; }
  };
  tick();
  const timer = setInterval(tick, interval);
  timer.unref();
  log.log(`[DB] ${interval / 60_000}분마다 DB 깨워 두기 켜짐`);
  return timer;
}

module.exports = { keepWarmInterval, warmDb, startDbKeepWarm };
