const express = require('express');
const supabase = require('../lib/supabase');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

// prompt_library의 CHECK 제약과 같은 값 (supabase/migrations/ baseline)
const VALID_VALUES = {
  target_model: ['claude', 'gpt', 'gemini', 'codex'],
  usage_type: ['idea', 'plan', 'design', 'dev_request'],
};

/** 허용하지 않는 값이면 오류 문구, 괜찮으면 null (보내지 않은 칸은 보지 않는다) */
function invalidValue(body) {
  for (const [key, values] of Object.entries(VALID_VALUES)) {
    if (body[key] !== undefined && !values.includes(body[key])) return `${key}은 ${values.join('|')} 중 하나입니다.`;
  }
  return null;
}

// GET /api/prompts?usage_type=&target_model= — 최근에 쓴(복사한) 순서, 쓴 적이 없으면 뒤에 최근에 만든 순서
router.get('/', requireAuth, async (req, res) => {
  const { usage_type, target_model, category } = req.query;

  let query = supabase
    .from('prompt_library')
    .select('*')
    .eq('user_id', req.user.id)
    .order('last_used_at', { ascending: false, nullsFirst: false })
    .order('created_at', { ascending: false });

  if (usage_type)   query = query.eq('usage_type', usage_type);
  if (target_model) query = query.eq('target_model', target_model);
  if (category)     query = query.eq('category', category);

  const { data, error } = await query;
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

// POST /api/prompts
router.post('/', requireAuth, async (req, res) => {
  const { title, target_model, usage_type, category, content } = req.body;
  if (!title || !target_model || !usage_type || !content) {
    return res.status(400).json({ error: 'title, target_model, usage_type, content는 필수입니다.' });
  }
  const invalid = invalidValue(req.body);
  if (invalid) return res.status(400).json({ error: invalid });

  const { data, error } = await supabase
    .from('prompt_library')
    .insert({ user_id: req.user.id, title, target_model, usage_type, category, content })
    .select()
    .single();

  if (error) return res.status(500).json({ error: error.message });
  res.status(201).json(data);
});

// PATCH /api/prompts/:id
router.patch('/:id', requireAuth, async (req, res) => {
  const { data: existing } = await supabase
    .from('prompt_library')
    .select('id')
    .eq('id', req.params.id)
    .eq('user_id', req.user.id)
    .single();
  if (!existing) return res.status(404).json({ error: '프롬프트를 찾을 수 없습니다.' });

  const allowed = ['title', 'target_model', 'usage_type', 'category', 'content', 'last_used_at'];
  const updates = {};
  for (const key of allowed) {
    if (req.body[key] !== undefined) updates[key] = req.body[key];
  }
  const invalid = invalidValue(updates);
  if (invalid) return res.status(400).json({ error: invalid });

  const { data, error } = await supabase
    .from('prompt_library')
    .update(updates)
    .eq('id', req.params.id)
    .select()
    .single();

  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

// DELETE /api/prompts/:id
router.delete('/:id', requireAuth, async (req, res) => {
  const { data: existing } = await supabase
    .from('prompt_library')
    .select('id')
    .eq('id', req.params.id)
    .eq('user_id', req.user.id)
    .single();
  if (!existing) return res.status(404).json({ error: '프롬프트를 찾을 수 없습니다.' });

  const { error } = await supabase.from('prompt_library').delete().eq('id', req.params.id);
  if (error) return res.status(500).json({ error: error.message });
  res.json({ success: true });
});

module.exports = router;
