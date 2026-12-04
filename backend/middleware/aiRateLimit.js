// Claude API를 호출하는 엔드포인트용 사용자별 요청 제한 (고정 윈도우, 프로세스 메모리).
// 단일 인스턴스 기준이다. 인스턴스를 여러 개 띄우면 인스턴스마다 따로 센다.
// requireAuth 뒤에 붙여야 한다 (req.user.id 기준).

const WINDOW_MS = Number(process.env.AI_RATE_LIMIT_WINDOW_MS) || 10 * 60 * 1000; // 기본 10분
const MAX_REQUESTS = Number(process.env.AI_RATE_LIMIT_MAX) || 30;                // 기본 10분당 30회

const buckets = new Map(); // userId → { count, resetAt }

// 만료된 버킷 정리 (메모리 누수 방지)
setInterval(() => {
  const now = Date.now();
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key);
  }
}, WINDOW_MS).unref();

function aiRateLimit(req, res, next) {
  const userId = req.user?.id;
  if (!userId) return res.status(401).json({ error: '인증 토큰이 필요합니다.' });

  const now = Date.now();
  let bucket = buckets.get(userId);
  if (!bucket || bucket.resetAt <= now) {
    bucket = { count: 0, resetAt: now + WINDOW_MS };
    buckets.set(userId, bucket);
  }

  bucket.count += 1;
  if (bucket.count > MAX_REQUESTS) {
    const retryAfterSec = Math.ceil((bucket.resetAt - now) / 1000);
    res.setHeader('Retry-After', String(retryAfterSec));
    return res.status(429).json({
      error: `AI 요청이 너무 많습니다. ${Math.ceil(retryAfterSec / 60)}분 뒤에 다시 시도해 주세요.`,
      code: 'AI_RATE_LIMITED',
    });
  }
  next();
}

module.exports = { aiRateLimit };
