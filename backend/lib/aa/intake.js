// 요구사항 자료 분석(Intake)의 상태 변경과 백그라운드 작업. 라우트는 routes/aa/intakes.js.
//
// 상태: uploading → extracting → extracted → running → ready → registered, 그 외 failed · discarded
// 작업은 이 서버 프로세스에서 돌고 15초마다 heartbeat_at을 남긴다. 60초 넘게 끊기면(배포·재시작) failed로 본다.
// 작업마다 run_id가 다르다. 버리거나 다시 시도해서 run_id·상태가 달라졌으면 그 작업의 결과는 저장되지 않는다.
// 원문과 AI 응답은 로그에 남기지 않는다 (오류 메시지에도 섞일 수 있어 code만 적는다).
const { createHash, randomUUID } = require('node:crypto');
const db = require('../supabase');
const { alertError, errorKind } = require('../errorAlert');
const { readInWorker } = require('./intake-read-worker');
const { INTAKE_MODEL, extractItems, composeDraft } = require('./intake-ai');
const { cleanExtract, composeInput, cleanCompose } = require('./intake-check');

const BUCKET = 'aa-intake';
const MAX_FILE_BYTES = 20 * 1024 * 1024;
const MAX_CHARS = 50_000;
const DAILY_RUNS = 10;
const MAX_OPEN = 20;
const DAY_MS = 24 * 60 * 60 * 1000;
const KEEP_MS = 7 * DAY_MS;
const HEARTBEAT_MS = 15_000;
const STALE_MS = 60_000;
const ACTIVE = ['extracting', 'running'];
const OPEN = ['uploading', 'extracting', 'extracted', 'running', 'ready', 'failed'];

const MESSAGES = {
  FILE_MISSING: '올린 파일을 찾을 수 없습니다. 파일을 다시 올려 주세요.',
  FILE_TOO_LARGE: '파일이 20MB를 넘습니다.',
  WRONG_TYPE: '파일 내용이 PDF·Word(.docx) 형식이 아닙니다.',
  ENCRYPTED: '암호가 걸렸거나 옛 형식(.doc)인 파일은 읽을 수 없습니다. 내용을 붙여넣어 주세요.',
  NO_TEXT: '글자를 읽을 수 없습니다. 스캔한 문서라면 내용을 붙여넣어 주세요.',
  READ_TIMEOUT: '파일을 읽는 데 너무 오래 걸려 멈췄습니다. 필요한 부분만 붙여넣어 주세요.',
  UNREADABLE: '파일을 읽지 못했습니다. 내용을 붙여넣어 주세요.',
  TOO_LONG: `자료가 ${MAX_CHARS.toLocaleString('ko-KR')}자를 넘습니다. 필요한 부분만 나눠 넣어 주세요.`,
  AI_TRUNCATED: '자료가 길어 AI가 정리를 끝내지 못했습니다. 자료를 나눠 넣어 주세요.',
  AI_REFUSED: 'AI가 이 자료를 처리할 수 없다고 응답했습니다.',
  AI_UNAVAILABLE: 'AI 서비스가 응답하지 않습니다. 잠시 뒤 다시 시도해 주세요.',
  INTERRUPTED: '서버가 다시 시작되어 작업이 멈췄습니다. 다시 시도해 주세요.',
  FAILED: '처리하지 못했습니다. 다시 시도해 주세요.',
};
const problem = (code) => ({ code, message: MESSAGES[code] });
const fail = (code) => Object.assign(new Error(code), { code });

/** 예외 → { code, message }. Claude SDK 오류는 status가 있거나 연결 오류다 */
function toProblem(err) {
  if (Object.hasOwn(MESSAGES, err?.code ?? '')) return problem(err.code);
  return problem(err?.status || /Connection/.test(err?.constructor?.name ?? '') ? 'AI_UNAVAILABLE' : 'FAILED');
}
const cause = (err) => err?.code ?? err?.status ?? err?.name;
/** 파일 형식·길이 같은 자료 문제는 화면에서 안내하므로 서버·AI 장애만 알린다 */
const alertFailure = (step, code, err) => {
  if (['FAILED', 'AI_UNAVAILABLE'].includes(code)) alertError({ where: `요구사항 자료 분석 ${step}`, kind: errorKind(err) });
};

const sha256 = (data) => createHash('sha256').update(data).digest('hex');
const charCount = (text) => [...text].length;
const isoAgo = (ms) => new Date(Date.now() - ms).toISOString();
const files = () => db.storage.from(BUCKET);

async function must(query) {
  const { data, error } = await query;
  if (error) throw error;
  return data;
}

/** 끊긴 작업을 failed로 바꾼다. 조회·시작 전에 부른다 */
const expireStale = (userId) => must(db.from('aa_intakes')
  .update({ status: 'failed', error: problem('INTERRUPTED') })
  .eq('user_id', userId).in('status', ACTIVE).lt('heartbeat_at', isoAgo(STALE_MS)));

/** 작업 시작을 예약한다. 그 사이 상태가 바뀌었으면 null, 이미 도는 분석이 있으면 code 'BUSY' */
async function claim(row, status, fields = {}) {
  const { data, error } = await db.from('aa_intakes')
    .update({ status, run_id: randomUUID(), heartbeat_at: new Date().toISOString(), error: null, ...fields })
    .eq('id', row.id).eq('status', row.status).eq('runs', row.runs).select('*').maybeSingle();
  if (error?.code === '23505') throw fail('BUSY');
  if (error) throw error;
  return data;
}

async function runJob(row, work, { heartbeatMs = HEARTBEAT_MS } = {}) {
  const stop = new AbortController();
  const save = async (fields) => {
    const saved = await must(db.from('aa_intakes').update(fields)
      .eq('id', row.id).eq('run_id', row.run_id).in('status', ACTIVE).select('id'));
    if (!saved.length) stop.abort(); // 버렸거나 다시 시작했다 → 진행 중인 Claude 호출도 멈춘다
    return saved.length > 0;
  };
  const beat = setInterval(() => save({ heartbeat_at: new Date().toISOString() }).catch(() => {}), heartbeatMs);
  try {
    await work(save, stop.signal);
  } catch (err) {
    if (stop.signal.aborted) return;
    const error = toProblem(err);
    console.error('[aa] intake failed', { id: row.id, step: row.status, code: error.code, cause: cause(err) });
    alertFailure(row.status, error.code, err);
    await save({ status: 'failed', error }).catch(() => {}); // 못 남기면 heartbeat가 끊겨 INTERRUPTED가 된다
  } finally {
    clearInterval(beat);
  }
}

/** 파일 내려받기 → 형식·크기 확인 → 글자 뽑기 */
const extractJob = (row, options) => runJob(row, async (save) => {
  const { data: blob, error } = await files().download(row.source_path);
  if (error) throw fail('FILE_MISSING');
  if (blob.size > MAX_FILE_BYTES) throw fail('FILE_TOO_LARGE');
  const buffer = Buffer.from(await blob.arrayBuffer());
  const { text, pages, extractor } = await readInWorker(buffer, row.source_kind);
  if (charCount(text) > MAX_CHARS) throw fail('TOO_LONG');
  await save({
    status: 'extracted', source_text: text, source_pages: pages, extractor,
    source_size: buffer.length, source_sha256: sha256(buffer),
  });
}, options);

/** A 추출(이미 했으면 건너뜀) → B 구성. B가 실패해도 요구사항은 등록할 수 있게 ready로 둔다 */
const analyzeJob = (row, options) => runJob(row, async (save, signal) => {
  const caller = { userId: row.user_id, signal };
  let { result, usage } = row;
  if (!result?.extract) {
    const a = await extractItems(row.source_text, caller);
    result = cleanExtract(a.data, row.source_text, row.source_pages);
    usage = { extract: a.usage };
    if (!(await save({ result, usage }))) return;
  }
  result = { ...result, compose: null, composeError: null };
  try {
    const b = await composeDraft(composeInput(result.extract), caller);
    const { compose, checks } = cleanCompose(b.data, result.extract, row.source_text);
    result = { ...result, compose, checks: { ...result.checks, ...checks } };
    usage = { ...usage, compose: b.usage };
  } catch (err) {
    if (signal.aborted) return;
    result.composeError = toProblem(err);
    console.error('[aa] intake compose failed', { id: row.id, code: result.composeError.code, cause: cause(err) });
    alertFailure('compose', result.composeError.code, err);
  }
  await save({ status: 'ready', result, usage });
}, options);

const startAnalyze = (row) => claim(row, 'running', { runs: row.runs + 1, analyzed_at: new Date().toISOString(), model: INTAKE_MODEL });

/** 최근 24시간 분석 횟수 (재시도 포함) */
async function runsToday(userId) {
  const rows = await must(db.from('aa_intakes').select('runs').eq('user_id', userId).gte('analyzed_at', isoAgo(DAY_MS)));
  return rows.reduce((sum, r) => sum + r.runs, 0);
}

async function removeFile(path) {
  if (!path) return;
  const { error } = await files().remove([path]); // 없는 파일은 오류가 아니다
  if (error) throw error;
}

const EMPTY = { source_text: null, source_pages: [], result: null };

/** 버리기: 파일을 먼저 지우고 내용을 비운다. 행은 하루 한도 계산과 늦게 올라온 파일 정리에 쓰고 7일 뒤 지운다 */
async function discard(row) {
  await removeFile(row.source_path);
  await must(db.from('aa_intakes').update({ ...EMPTY, source_name: null, status: 'discarded', error: null })
    .eq('id', row.id).neq('status', 'registered'));
}

/** 등록한 뒤 "원본 삭제": 파일·Markdown·분석 결과를 지운다. 요구사항의 근거 문장은 남는다 */
async function removeSource(row) {
  await removeFile(row.source_path);
  await must(db.from('aa_intakes').update({ ...EMPTY, source_path: null }).eq('id', row.id));
}

/** 등록하지 않고 7일 지난 자료, 프로젝트가 지워진 자료를 정리한다. userId가 없으면 모든 사용자 */
async function cleanup(userId) {
  const find = (narrow) => {
    const query = narrow(db.from('aa_intakes').select('id, source_path'));
    return must((userId ? query.eq('user_id', userId) : query).limit(200));
  };
  const rows = [
    ...await find((q) => q.lt('created_at', isoAgo(KEEP_MS)).in('status', ['uploading', 'extracted', 'ready', 'failed', 'discarded'])),
    ...await find((q) => q.eq('status', 'registered').is('project_id', null)),
  ];
  for (const row of rows) {
    await removeFile(row.source_path);
    await must(db.from('aa_intakes').delete().eq('id', row.id));
  }
  return rows.length;
}

const enabled = () => process.env.AA_INTAKE_ENABLED === 'true';

/** 서버가 뜰 때와 6시간마다 정리 */
function startCleanup() {
  if (!enabled()) return;
  const run = () => cleanup().catch((err) => console.error('[aa] intake cleanup failed', cause(err)));
  run();
  setInterval(run, 6 * 60 * 60 * 1000).unref();
}

module.exports = {
  DAILY_RUNS, MAX_CHARS, MAX_FILE_BYTES, MAX_OPEN, OPEN,
  analyzeJob, charCount, claim, cleanup, discard, enabled, expireStale, extractJob, files, must,
  problem, removeSource, runsToday, sha256, startAnalyze, startCleanup,
};
