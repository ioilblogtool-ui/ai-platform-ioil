// Casebook 설정: 사용자별 코드 목록 (패키지·단계·스텝 등). 실제 코드 값은 각 사용자가 넣는다.
const express = require('express');
const supabase = require('../../lib/supabase');
const { requireAuth } = require('../../middleware/auth');
const { wrap, loadCodes } = require('../../middleware/casebook');
const { normalizeCodes, CODE_LISTS } = require('../../lib/casebook/rules');

const router = express.Router();

// GET /api/casebook/settings → { data: { codes, lists } }
router.get('/', requireAuth, wrap(async (req, res) => {
  const stored = await loadCodes(req.user.id);
  const codes = {};
  for (const key of CODE_LISTS) codes[key] = Array.isArray(stored[key]) ? stored[key] : [];
  res.json({ data: { codes, lists: CODE_LISTS } });
}));

// PUT /api/casebook/settings { codes } → 전체 교체
router.put('/', requireAuth, wrap(async (req, res) => {
  const codes = normalizeCodes(req.body && req.body.codes);
  const { data, error } = await supabase
    .from('cb_settings')
    .upsert({ user_id: req.user.id, codes }, { onConflict: 'user_id' })
    .select('codes')
    .single();
  if (error) throw error;
  res.json({ data: { codes: data.codes, lists: CODE_LISTS } });
}));

module.exports = router;
