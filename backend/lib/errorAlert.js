// 운영 오류를 웹훅(Slack·Discord 등)으로 알린다. ERROR_ALERT_WEBHOOK_URL이 없으면 아무 일도 하지 않는다.
// 보내는 것은 위치(라우트 패턴·작업 종류), 상태 코드, 오류 종류뿐이다. 오류 문구(message·stack)에는
// DB 값이나 사용자 글이 섞일 수 있어 받지도 보내지도 않는다. 원문은 서버 로그에서 본다.
const WINDOW_MS = 30 * 60_000;   // 같은 오류는 이 시간 동안 한 번만 알린다
const MAX_PER_WINDOW = 10;       // 서로 다른 오류를 합쳐 이 시간 동안 보내는 최대 개수
const KEEP_GROUP_MS = 24 * 60 * 60_000;
const TIMEOUT_MS = 3000;

const NAME_RE = /^[A-Za-z]{1,40}$/;
const CODE_RE = /^(?:(?=.*[A-Za-z])[A-Za-z0-9_]{2,40}|\d{5})$/; // PGRST301, ECONNRESET, SQLSTATE(23505)

/** 예외에서 이름·코드·HTTP 상태만 뽑는다. 정해진 모양이 아니면 버린다 */
function errorKind(err) {
  const name = err?.constructor?.name;
  const code = err?.code ?? err?.cause?.code;
  const parts = [
    typeof name === 'string' && NAME_RE.test(name) && !['Object', 'String', 'Number'].includes(name) ? name : null,
    typeof code === 'string' && CODE_RE.test(code) ? code : null,
    Number.isInteger(err?.status) && err.status >= 400 && err.status <= 599 ? String(err.status) : null,
  ];
  return parts.filter(Boolean).join(' ') || null;
}

const decode = (segment) => { try { return decodeURIComponent(segment); } catch { return segment; } };

/**
 * 요청의 라우트 패턴. 하위 라우터의 baseUrl에는 실제 ID가 들어 있으므로 파라미터 이름으로 바꾼다.
 * 이름을 모르는 조각도 고정 경로 모양(영문 소문자·하이픈)이 아니면 `:id`로 가린다.
 */
function routeTemplate(req) {
  const names = new Map(Object.entries(req.params ?? {}).map(([name, value]) => [value, name]));
  const base = (req.baseUrl ?? '').split('/').map((segment) => {
    if (!segment) return segment;
    const name = names.get(decode(segment));
    if (name) return `:${name}`;
    return /^[a-z][a-z-]*$/.test(segment) ? segment : ':id';
  }).join('/');
  const route = req.route?.path;
  if (typeof route !== 'string') return base ? `${base}/…` : '(라우트 밖)';
  return route === '/' && base ? base : `${base}${route}`;
}

function parseEndpoint(value) {
  try {
    const url = new URL(value.trim());
    return url.protocol === 'https:' ? url : null;
  } catch { return null; }
}

/** Discord는 content, Slack과 그 호환 서비스는 text를 읽는다 */
function payloadFor(endpoint, text) {
  return /(^|\.)discord(app)?\.com$/.test(endpoint.hostname)
    ? { content: text, allowed_mentions: { parse: [] } }
    : { text };
}

function createErrorAlerter({
  url = process.env.ERROR_ALERT_WEBHOOK_URL,
  fetch: send = (...args) => globalThis.fetch(...args),
  now = Date.now,
  log = console,
} = {}) {
  const endpoint = url ? parseEndpoint(url) : null;
  // 웹훅 주소는 그 자체가 비밀값이라 로그에 적지 않는다
  if (url && !endpoint) log.warn('[alert] ERROR_ALERT_WEBHOOK_URL은 https 주소여야 합니다. 오류 알림을 켜지 않습니다.');

  const groups = new Map(); // 오류 → { sentAt, repeated }
  let recent = [];          // 최근 WINDOW_MS 동안 보낸 시각
  let skipped = 0;          // 개수 한도로 보내지 못한 알림

  async function deliver({ where, status, kind }) {
    const at = now();
    const key = JSON.stringify([where, status, kind]);
    const group = groups.get(key);
    if (group && at - group.sentAt < WINDOW_MS) { group.repeated += 1; return false; }

    recent = recent.filter((t) => at - t < WINDOW_MS);
    if (recent.length >= MAX_PER_WINDOW) { skipped += 1; return false; }
    recent.push(at);
    for (const [k, g] of groups) if (at - g.sentAt > KEEP_GROUP_MS) groups.delete(k);

    const repeated = group?.repeated ?? 0;
    const omitted = skipped;
    const current = { sentAt: at, repeated: 0 };
    groups.set(key, current);
    skipped = 0;

    const minutes = WINDOW_MS / 60_000;
    const text = [
      '[AI Platform] 서버 오류',
      [where, status, kind].filter(Boolean).map((part) => `\`${part}\``).join(' · '),
      repeated ? `지난 알림 뒤 같은 오류가 ${repeated}번 더 있었습니다.` : null,
      omitted ? `알림이 많아 다른 오류 ${omitted}건은 보내지 않았습니다.` : null,
      `자세한 내용은 서버 로그에서 확인하세요. 같은 오류는 ${minutes}분 동안 다시 알리지 않습니다.`,
    ].filter(Boolean).join('\n');

    try {
      const res = await send(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payloadFor(endpoint, text)),
        redirect: 'error',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      res.body?.cancel().catch(() => {});
      if (!res.ok) throw Object.assign(new Error('webhook'), { status: res.status });
      return true;
    } catch (err) {
      // 전달되지 않았으므로 같은 오류가 다시 나면 또 시도한다 (횟수는 MAX_PER_WINDOW가 막는다)
      current.sentAt = at - WINDOW_MS;
      current.repeated += repeated + 1;
      skipped += omitted;
      log.error('[alert] 오류 알림 전송 실패:', errorKind(err) ?? '알 수 없음');
      return false;
    }
  }

  /** 보냈으면 true. 던지지 않으므로 기다리지 않고 불러도 된다 */
  async function alertError(event) {
    if (!endpoint) return false;
    try {
      return await deliver(event);
    } catch (err) {
      log.error('[alert] 오류 알림 처리 실패:', errorKind(err) ?? '알 수 없음');
      return false;
    }
  }

  return { enabled: Boolean(endpoint), alertError };
}

/**
 * 처리되지 않은 예외·Promise 거부가 나면 알린 뒤 종료한다.
 * Node의 원래 동작(원문 출력 후 종료 코드 1)을 유지해 Railway가 다시 시작하게 한다.
 * 알림이 꺼져 있으면 핸들러를 달지 않는다.
 */
function installCrashAlert(alerter, proc = process, log = console) {
  if (!alerter.enabled) return;
  let exiting = false;
  proc.on('uncaughtException', async (err, origin) => {
    log.error(err);
    if (exiting) return;
    exiting = true;
    proc.exitCode = 1;
    await alerter.alertError({
      where: origin === 'unhandledRejection' ? '처리되지 않은 Promise 거부 (서버 재시작)' : '처리되지 않은 예외 (서버 재시작)',
      kind: errorKind(err),
    });
    proc.exit(1);
  });
}

const alerter = createErrorAlerter();

module.exports = {
  WINDOW_MS, MAX_PER_WINDOW, errorKind, routeTemplate, createErrorAlerter, installCrashAlert,
  alerter, alertError: alerter.alertError,
};
