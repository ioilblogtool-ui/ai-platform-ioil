// 요구사항 자료로 프로젝트 만들기 (Intake): 올리기 → 글자 뽑기 → 분석 → 확인 → 등록
// AA_INTAKE_ENABLED=true일 때만 열린다. 오래 걸리는 작업은 백그라운드로 돌고 화면은 상태를 조회한다.
const express = require('express');
const { randomUUID } = require('node:crypto');
const { requireAuth } = require('../../middleware/auth');
const { aiRateLimit } = require('../../middleware/aiRateLimit');
const db = require('../../lib/supabase');
const { sendError, wrap, UUID_RE } = require('../../lib/aa/errors');
const { createScanStore, contentHash } = require('../../lib/aa/scan-store');
const { INTAKE_MODEL, estimateUsd } = require('../../lib/aa/intake-ai');
const { scanSource, overviewMd } = require('../../lib/aa/intake-check');
const { parseRegistration } = require('../../lib/aa/intake-register');
const intake = require('../../lib/aa/intake');

const router = express.Router();
const scans = createScanStore();
const { must } = intake;
const URL_SECONDS = 60;
const CONTENT_TYPES = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};
// 목록에서는 원문(source_text)과 결과를 읽지 않는다
const META = 'id, project_id, status, source_kind, source_name, source_path, source_size, model, usage, error, runs, created_at, analyzed_at, registered_at';

const missing = (res) => sendError(res, 404, 'NOT_FOUND', '자료를 찾을 수 없습니다.');
const conflict = (res, message, code = 'INVALID_STATE') => sendError(res, 409, code, message);
const invalid = (res, field, message = '입력값을 확인해 주세요.') => sendError(res, 400, 'VALIDATION_FAILED', message, [{ field }]);
const sensitive = (res, issues, scanId = null) => sendError(res, 422, 'SENSITIVE_DATA_DETECTED', scanId
  ? '자료에 IP·내부 도메인·이메일이나 공개 제한 문구로 보이는 내용이 있습니다. 확인한 뒤 계속할 수 있습니다.'
  : '자료에 키·토큰으로 보이는 값이 있어 처리할 수 없습니다. 해당 값을 지운 뒤 다시 넣어 주세요.',
{ issues, confirmable: Boolean(scanId), scanId });

const present = (r) => ({
  id: r.id, status: r.status, projectId: r.project_id, error: r.error,
  source: { kind: r.source_kind, name: r.source_name, size: r.source_size, hasFile: Boolean(r.source_path) },
  model: r.model, usage: r.usage, runs: r.runs,
  createdAt: r.created_at, analyzedAt: r.analyzed_at, registeredAt: r.registered_at,
});

router.use(requireAuth);
router.use((req, res, next) => (intake.enabled() ? next() : missing(res)));

// 소유권: 없거나 다른 사용자의 자료, 버린 자료는 404
router.param('id', wrap(async (req, res, next) => {
  if (!UUID_RE.test(req.params.id)) return missing(res);
  await intake.expireStale(req.user.id);
  const row = await must(db.from('aa_intakes').select('*').eq('id', req.params.id).eq('user_id', req.user.id).maybeSingle());
  if (!row || row.status === 'discarded') return missing(res);
  req.intake = row;
  next();
}));

// GET /api/aa/intakes — 아직 등록하지 않은 자료 (이어서 하기). ?projectId=면 그 프로젝트로 등록한 자료
router.get('/', wrap(async (req, res) => {
  const { projectId } = req.query;
  if (projectId !== undefined && !UUID_RE.test(projectId)) return invalid(res, 'projectId');
  await intake.expireStale(req.user.id);
  const mine = db.from('aa_intakes').select(META).eq('user_id', req.user.id);
  const rows = await must((projectId ? mine.eq('project_id', projectId) : mine.in('status', intake.OPEN))
    .order('created_at', { ascending: false }).limit(50));
  res.json({ data: rows.map(present) });
}));

/** 요청 본문 → 저장할 행. 문제가 있으면 응답을 보내고 null */
function newRow(req, res) {
  const { file, text, name } = req.body;
  const row = { id: randomUUID(), user_id: req.user.id };
  if (file !== undefined) {
    if (typeof file?.name !== 'string' || !file.name.trim() || file.name.length > 200) return invalid(res, 'file.name') && null;
    const kind = file.name.trim().toLowerCase().match(/\.(pdf|docx)$/)?.[1];
    if (!kind) return invalid(res, 'file.name', 'PDF와 Word(.docx) 파일만 올릴 수 있습니다.') && null;
    if (!Number.isInteger(file.size) || file.size < 1) return invalid(res, 'file.size') && null;
    if (file.size > intake.MAX_FILE_BYTES) return sendError(res, 413, 'PAYLOAD_TOO_LARGE', intake.problem('FILE_TOO_LARGE').message) && null;
    return {
      ...row, status: 'uploading', source_kind: kind, source_name: file.name.trim(), source_size: file.size,
      source_path: `${req.user.id}/${row.id}/source.${kind}`, // 원래 파일 이름은 DB에만 둔다
    };
  }
  if (typeof text !== 'string' || !text.trim()) return invalid(res, 'text') && null;
  if (name !== undefined && (typeof name !== 'string' || name.length > 200)) return invalid(res, 'name') && null;
  const clean = text.replace(/\r\n?/g, '\n').replaceAll('\0', '');
  if (intake.charCount(clean) > intake.MAX_CHARS) return sendError(res, 413, 'PAYLOAD_TOO_LARGE', intake.problem('TOO_LONG').message) && null;
  const { blocks } = scanSource(clean);
  if (blocks.length) return sensitive(res, blocks) && null;
  return {
    ...row, status: 'extracted', source_kind: 'text', source_name: name?.trim() || '붙여넣은 글', source_text: clean,
    source_size: Buffer.byteLength(clean), source_sha256: intake.sha256(clean), extractor: 'text',
  };
}

// POST /api/aa/intakes  { rightsConfirmed: true, file: { name, size } } 또는 { rightsConfirmed: true, text, name? }
// 저장하는 순간 자료가 외부(DB·파일 저장소)에 남으므로 먼저 권한 확인을 받는다.
router.post('/', wrap(async (req, res) => {
  const { rightsConfirmed, file, text } = req.body ?? {};
  if (rightsConfirmed !== true) return invalid(res, 'rightsConfirmed', '이 자료를 외부 서비스에 올려도 되는지 먼저 확인해 주세요.');
  if ((file === undefined) === (text === undefined)) return invalid(res, 'file', '파일과 글 중 하나를 넣어 주세요.');
  const row = newRow(req, res);
  if (!row) return;

  const open = await must(db.from('aa_intakes').select('id').eq('user_id', req.user.id).in('status', intake.OPEN).limit(intake.MAX_OPEN));
  if (open.length >= intake.MAX_OPEN) return conflict(res, `등록하지 않은 자료가 ${intake.MAX_OPEN}건 있습니다. 쓰지 않는 자료를 먼저 버려 주세요.`, 'LIMIT_REACHED');

  // 올릴 주소는 이 경로 하나에만 쓸 수 있고, 이미 있는 파일은 덮어쓰지 못한다 (2시간 유효)
  let upload = null;
  if (row.source_path) {
    const { signedUrl } = await must(intake.files().createSignedUploadUrl(row.source_path));
    upload = { url: signedUrl, method: 'PUT', contentType: CONTENT_TYPES[row.source_kind] };
  }
  const saved = await must(db.from('aa_intakes').insert(row).select(META).single());
  res.status(201).json({ data: present(saved), upload });
}));

// GET /api/aa/intakes/:id?include=source — 상태·결과. 원문은 요청할 때만
router.get('/:id', wrap(async (req, res) => {
  const r = req.intake;
  const chars = r.source_text ? intake.charCount(r.source_text) : null;
  res.json({
    data: {
      ...present(r), chars,
      estimate: chars && !r.result ? { usd: estimateUsd(chars), model: INTAKE_MODEL } : null,
      result: r.result,
      readmeMd: r.result ? overviewMd(r.result.extract.overview) : null,
      ...(req.query.include === 'source' ? { sourceText: r.source_text, pages: r.source_pages } : {}),
    },
  });
}));

// GET /api/aa/intakes/:id/file — 원본을 여는 1분짜리 주소
router.get('/:id/file', wrap(async (req, res) => {
  const { source_path: path, source_name: name } = req.intake;
  const signed = path ? await intake.files().createSignedUrl(path, URL_SECONDS, { download: name }) : { error: true };
  if (signed.error) return sendError(res, 404, 'NOT_FOUND', '원본 파일이 없습니다.');
  res.json({ data: { url: signed.data.signedUrl, expiresIn: URL_SECONDS } });
}));

// POST /api/aa/intakes/:id/extract — 올린 파일에서 글자 뽑기 (읽다가 실패했으면 다시)
router.post('/:id/extract', wrap(async (req, res) => {
  const row = req.intake;
  const readable = row.status === 'uploading' || (row.status === 'failed' && !row.source_text);
  if (!row.source_path || !readable) return conflict(res, '지금은 파일을 읽을 수 없는 상태입니다.');
  const job = await intake.claim(row, 'extracting');
  if (!job) return conflict(res, '이미 처리 중입니다.');
  intake.extractJob(job);
  res.status(202).json({ data: present(job) });
}));

async function start(req, res) {
  if (await intake.runsToday(req.user.id) >= intake.DAILY_RUNS) {
    return sendError(res, 429, 'LIMIT_REACHED', `자료 분석은 하루 ${intake.DAILY_RUNS}번까지 할 수 있습니다.`);
  }
  let job;
  try {
    job = await intake.startAnalyze(req.intake);
  } catch (err) {
    if (err.code === 'BUSY') return conflict(res, '다른 자료를 분석하고 있습니다. 끝난 뒤 다시 시도해 주세요.', 'BUSY');
    throw err;
  }
  if (!job) return conflict(res, '이미 처리 중입니다.');
  intake.analyzeJob(job);
  res.status(202).json({ data: present(job) });
}

// POST /api/aa/intakes/:id/analyze  { transferConfirmed: true, acknowledgedScan? }
router.post('/:id/analyze', aiRateLimit, wrap(async (req, res) => {
  const row = req.intake;
  if (row.status !== 'extracted') return conflict(res, '글자를 읽은 자료만 분석할 수 있습니다.');
  const { blocks, warnings } = scanSource(row.source_text);
  if (blocks.length) return sensitive(res, blocks);
  if (req.body?.transferConfirmed !== true) return invalid(res, 'transferConfirmed', '자료를 Claude API로 보내는 것에 동의해 주세요.');
  const binding = { userId: req.user.id, projectId: row.id, revision: 'intake', contentHash: contentHash(row.source_text) };
  if (warnings.length && !scans.verify(req.body.acknowledgedScan, binding)) return sensitive(res, warnings, scans.issue(binding));
  await start(req, res);
}));

// POST /api/aa/intakes/:id/retry — 실패한 호출만 다시 (추출 결과가 있으면 구성도만).
// 같은 글이라 민감정보 검사와 동의는 analyze에서 이미 거쳤다 (runs > 0).
router.post('/:id/retry', aiRateLimit, wrap(async (req, res) => {
  const { status, source_text: text, runs, result } = req.intake;
  const retryable = (status === 'failed' && text && runs > 0) || (status === 'ready' && result?.composeError);
  if (!retryable) return conflict(res, '다시 시도할 작업이 없습니다.');
  await start(req, res);
}));

// POST /api/aa/intakes/:id/register — 확인한 결과를 한 번에 등록. 이미 등록했으면 그 프로젝트를 돌려준다
router.post('/:id/register', wrap(async (req, res) => {
  const row = req.intake;
  if (row.status === 'registered' && row.project_id) return res.json({ data: { projectId: row.project_id, created: false } });
  if (row.status !== 'ready') return conflict(res, '분석이 끝난 자료만 등록할 수 있습니다.');
  const { value, problem } = parseRegistration(req.body, row);
  if (problem) return sendError(res, problem.status ?? 400, problem.code ?? 'VALIDATION_FAILED', problem.message, problem.details);

  const { data, error } = await db.rpc('aa_register_intake', {
    p_intake: row.id, p_user: req.user.id, p_name: value.name, p_description: value.description, p_readme_md: value.readmeMd,
    p_model: value.model, p_requirements: value.requirements, p_notes: value.notes,
  });
  if (error?.message === 'INTAKE_NOT_READY') return conflict(res, '분석이 끝난 자료만 등록할 수 있습니다.');
  if (error) throw error;
  res.status(data.created ? 201 : 200).json({ data });
}));

// DELETE /api/aa/intakes/:id/source — 등록한 뒤 "원본 삭제". 요구사항의 근거 문장은 남는다
router.delete('/:id/source', wrap(async (req, res) => {
  if (req.intake.status !== 'registered') return conflict(res, '등록한 자료만 원본을 따로 지울 수 있습니다.');
  await intake.removeSource(req.intake);
  res.status(204).end();
}));

// DELETE /api/aa/intakes/:id — 버리기 (파일·원문·결과 삭제). 진행 중이면 멈춘다
router.delete('/:id', wrap(async (req, res) => {
  if (req.intake.status === 'registered') return conflict(res, '이미 프로젝트로 등록한 자료입니다. 원본만 지울 수 있습니다.');
  await intake.discard(req.intake);
  res.status(204).end();
}));

module.exports = router;
