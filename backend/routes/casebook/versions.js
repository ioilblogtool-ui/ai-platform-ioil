// Casebook 버전 이력: 대상(rubric/pattern/command/template)별 버전과 변경 메모
const express = require('express');
const supabase = require('../../lib/supabase');
const { requireAuth } = require('../../middleware/auth');
const { wrap, notFound, sendError } = require('../../middleware/casebook');
const R = require('../../lib/casebook/rules');

const router = express.Router();
router.use(requireAuth);

const SPEC = {
  target_type: v => R.checkEnum(v, 'target_type', R.TARGET_TYPES, { required: true }),
  version: v => R.checkVersion(v, 'version', { required: true }),
  released_at: v => R.checkDate(v, 'released_at', { required: true }),
  change_note: v => R.checkNote(v, 'change_note'),
};

async function findOwn(id, userId) {
  if (!R.UUID_RE.test(String(id))) return null;
  const { data, error } = await supabase.from('cb_versions').select('*')
    .eq('id', id).eq('user_id', userId).maybeSingle();
  if (error) throw error;
  return data;
}

/** 같은 대상·버전이 이미 있으면 true (자기 자신 exceptId 제외) */
async function duplicate(userId, targetType, version, exceptId) {
  const { data, error } = await supabase.from('cb_versions').select('id')
    .eq('user_id', userId).eq('target_type', targetType).eq('version', version);
  if (error) throw error;
  return data.some(r => r.id !== exceptId);
}

const duplicateError = (res) => sendError(res, 409, 'DUPLICATE', '같은 대상에 같은 버전이 이미 있습니다.', { field: 'version' });

// GET /api/casebook/versions?target_type=
router.get('/', wrap(async (req, res) => {
  let query = supabase.from('cb_versions').select('*').eq('user_id', req.user.id)
    .order('released_at', { ascending: false }).order('created_at', { ascending: false });
  if (req.query.target_type) query = query.eq('target_type', String(req.query.target_type));
  const { data, error } = await query;
  if (error) throw error;
  res.json({ data, total: data.length });
}));

// POST /api/casebook/versions (released_at을 비우면 오늘)
router.post('/', wrap(async (req, res) => {
  const body = { released_at: new Date().toISOString().slice(0, 10), ...req.body };
  if (!body.released_at) body.released_at = new Date().toISOString().slice(0, 10);
  const fields = R.pickFields(body, SPEC);
  if (await duplicate(req.user.id, fields.target_type, fields.version)) return duplicateError(res);
  const { data, error } = await supabase.from('cb_versions').insert({ ...fields, user_id: req.user.id }).select().single();
  if (error) throw error;
  res.status(201).json({ data });
}));

// PATCH /api/casebook/versions/:id
router.patch('/:id', wrap(async (req, res) => {
  const current = await findOwn(req.params.id, req.user.id);
  if (!current) return notFound(res, '버전');
  const fields = R.pickFields(req.body, SPEC, { partial: true });
  const targetType = fields.target_type || current.target_type;
  const version = fields.version || current.version;
  if ((fields.target_type || fields.version) && await duplicate(req.user.id, targetType, version, current.id)) {
    return duplicateError(res);
  }
  const { data, error } = await supabase.from('cb_versions').update(fields)
    .eq('id', current.id).eq('user_id', req.user.id).select().maybeSingle();
  if (error) throw error;
  if (!data) return notFound(res, '버전');
  res.json({ data });
}));

// DELETE /api/casebook/versions/:id
router.delete('/:id', wrap(async (req, res) => {
  const current = await findOwn(req.params.id, req.user.id);
  if (!current) return notFound(res, '버전');
  const { error } = await supabase.from('cb_versions').delete().eq('id', current.id).eq('user_id', req.user.id);
  if (error) throw error;
  res.json({ success: true });
}));

module.exports = router;
