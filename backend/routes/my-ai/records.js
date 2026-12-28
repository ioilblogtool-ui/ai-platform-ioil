const express = require('express');
const supabase = require('../../lib/supabase');
const { requireAuth } = require('../../middleware/auth');
const { readAll } = require('../../lib/readAll');

const router = express.Router();

const VALID_MODULES = ['portfolio', 'health', 'career', 'learning'];

// GET /api/my-ai/records?module_key=&record_type=&limit= — 최신순. limit을 주지 않으면 전체
router.get('/', requireAuth, async (req, res) => {
  const { module_key, record_type, limit } = req.query;
  if (!module_key) return res.status(400).json({ error: 'module_key는 필수입니다.' });

  const buildQuery = () => {
    const query = supabase
      .from('user_module_records')
      .select('*')
      .eq('user_id', req.user.id)
      .eq('module_key', module_key)
      .order('recorded_at', { ascending: false });
    return record_type ? query.eq('record_type', record_type) : query;
  };

  if (!limit) return res.json({ data: await readAll(buildQuery) });

  const { data, error } = await buildQuery().limit(Number(limit));
  if (error) return res.status(500).json({ error: error.message });
  res.json({ data });
});

// POST /api/my-ai/records
router.post('/', requireAuth, async (req, res) => {
  const { module_key, record_type, data: recordData, recorded_at } = req.body;
  if (!module_key) return res.status(400).json({ error: 'module_key는 필수입니다.' });
  if (!VALID_MODULES.includes(module_key)) return res.status(400).json({ error: '유효하지 않은 module_key입니다.' });

  const { data, error } = await supabase
    .from('user_module_records')
    .insert({ user_id: req.user.id, module_key, record_type, data: recordData, recorded_at })
    .select()
    .single();

  if (error) return res.status(500).json({ error: error.message });
  res.status(201).json({ data });
});

// DELETE /api/my-ai/records/:id
router.delete('/:id', requireAuth, async (req, res) => {
  const { error } = await supabase
    .from('user_module_records')
    .delete()
    .eq('id', req.params.id)
    .eq('user_id', req.user.id);

  if (error) return res.status(500).json({ error: error.message });
  res.json({ success: true });
});

module.exports = router;
