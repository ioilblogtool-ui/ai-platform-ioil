// 생성 작업(generation_jobs)이 살아 있는지 표시하고, 서버 재시작 등으로 끊긴 작업을 실패로 바꾼다.
// 살아 있다는 표시는 updated_at이다 (DB 트리거가 UPDATE마다 현재 시각으로 바꾼다).
const supabase = require('./supabase');

const HEARTBEAT_MS = 30 * 1000;
const STALE_MS = 3 * 60 * 1000;
const INTERRUPTED = '서버가 다시 시작되어 작업이 중단되었습니다. 재시도해 주세요.';

/** 작업이 도는 동안 주기적으로 살아 있다고 표시한다. 돌려준 함수를 부르면 멈춘다 */
function keepAlive(jobId, intervalMs = HEARTBEAT_MS) {
  const timer = setInterval(async () => {
    try {
      const { error } = await supabase.from('generation_jobs')
        .update({ status: 'running' }).eq('id', jobId).eq('status', 'running');
      if (error) console.error('[jobs] 작업 생존 표시 실패:', error.message);
    } catch (err) {
      console.error('[jobs] 작업 생존 표시 실패:', err.message);
    }
  }, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}

/** 이 사용자의 끊긴 작업을 failed로 바꾼다. 실패해도 조회는 계속할 수 있게 로그만 남긴다 */
async function expireStaleJobs(userId, now = Date.now()) {
  const { error } = await supabase.from('generation_jobs')
    .update({ status: 'failed', error_message: INTERRUPTED })
    .eq('user_id', userId)
    .in('status', ['queued', 'running'])
    .lt('updated_at', new Date(now - STALE_MS).toISOString());
  if (error) console.error('[jobs] 끊긴 작업 정리 실패:', error.message);
}

/** 이 콘텐츠에서 지금 도는 같은 종류의 작업. 없으면 null (끊긴 작업은 먼저 정리한다) */
async function findActiveJob(userId, contentItemId, jobType) {
  await expireStaleJobs(userId);
  const { data, error } = await supabase.from('generation_jobs')
    .select('id, status')
    .eq('user_id', userId).eq('content_item_id', contentItemId).eq('job_type', jobType)
    .in('status', ['queued', 'running'])
    .order('created_at', { ascending: false }).limit(1).maybeSingle();
  if (error) throw error;
  return data;
}

module.exports = { STALE_MS, keepAlive, expireStaleJobs, findActiveJob };
