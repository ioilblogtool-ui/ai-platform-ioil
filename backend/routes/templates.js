const express = require('express');
const supabase = require('../lib/supabase');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

// doc_templates의 content_type·doc_type CHECK 제약과 같은 값 (supabase/migrations/ baseline)
const VALID_CONTENT_TYPES = ['calculator', 'report'];
const VALID_DOC_TYPES = ['plan', 'design', 'dev_request'];

// GET /api/templates?doc_type=&content_type=
router.get('/', requireAuth, async (req, res) => {
  const { doc_type, content_type } = req.query;

  // content_type은 PostgREST .or() 필터 문자열에 들어가므로 허용 값만 받는다
  if (content_type && !VALID_CONTENT_TYPES.includes(content_type)) {
    return res.status(400).json({ error: `content_type은 ${VALID_CONTENT_TYPES.join('|')} 중 하나입니다.` });
  }

  let query = supabase
    .from('doc_templates')
    .select('*')
    .eq('user_id', req.user.id)
    .order('is_default', { ascending: false })
    .order('created_at', { ascending: false });

  if (doc_type)     query = query.eq('doc_type', doc_type);
  if (content_type) query = query.or(`content_type.eq.${content_type},content_type.is.null`);

  const { data, error } = await query;
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

// POST /api/templates
router.post('/', requireAuth, async (req, res) => {
  const { name, doc_type, content_type, content, is_default } = req.body;
  if (!name || !doc_type || !content) {
    return res.status(400).json({ error: 'name, doc_type, content는 필수입니다.' });
  }

  // is_default 설정 시 기존 default 해제
  if (is_default) {
    await supabase
      .from('doc_templates')
      .update({ is_default: false })
      .eq('user_id', req.user.id)
      .eq('doc_type', doc_type)
      .eq('is_default', true);
  }

  const { data, error } = await supabase
    .from('doc_templates')
    .insert({ user_id: req.user.id, name, doc_type, content_type: content_type || null, content, is_default: is_default || false })
    .select()
    .single();

  if (error) return res.status(500).json({ error: error.message });
  res.status(201).json(data);
});

// PATCH /api/templates/:id
router.patch('/:id', requireAuth, async (req, res) => {
  const { data: existing } = await supabase
    .from('doc_templates')
    .select('id, doc_type, is_default')
    .eq('id', req.params.id)
    .eq('user_id', req.user.id)
    .single();
  if (!existing) return res.status(404).json({ error: '템플릿을 찾을 수 없습니다.' });

  const allowed = ['name', 'doc_type', 'content_type', 'content', 'is_default'];
  const updates = {};
  for (const key of allowed) {
    if (req.body[key] !== undefined) updates[key] = req.body[key];
  }
  if (updates.content_type === '') updates.content_type = null; // 공통 (모든 타입)

  if (updates.doc_type !== undefined && !VALID_DOC_TYPES.includes(updates.doc_type)) {
    return res.status(400).json({ error: `doc_type은 ${VALID_DOC_TYPES.join('|')} 중 하나입니다.` });
  }
  if (updates.content_type && !VALID_CONTENT_TYPES.includes(updates.content_type)) {
    return res.status(400).json({ error: `content_type은 ${VALID_CONTENT_TYPES.join('|')} 중 하나입니다.` });
  }

  // 기본 템플릿이 되거나 기본인 채로 문서 유형이 바뀌면, 그 유형의 이전 기본을 해제
  if (updates.is_default ?? existing.is_default) {
    await supabase
      .from('doc_templates')
      .update({ is_default: false })
      .eq('user_id', req.user.id)
      .eq('doc_type', updates.doc_type ?? existing.doc_type)
      .eq('is_default', true)
      .neq('id', req.params.id);
  }

  const { data, error } = await supabase
    .from('doc_templates')
    .update(updates)
    .eq('id', req.params.id)
    .select()
    .single();

  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

// DELETE /api/templates/:id
router.delete('/:id', requireAuth, async (req, res) => {
  const { data: existing } = await supabase
    .from('doc_templates')
    .select('id')
    .eq('id', req.params.id)
    .eq('user_id', req.user.id)
    .single();
  if (!existing) return res.status(404).json({ error: '템플릿을 찾을 수 없습니다.' });

  const { error } = await supabase.from('doc_templates').delete().eq('id', req.params.id);
  if (error) return res.status(500).json({ error: error.message });
  res.json({ success: true });
});

module.exports = router;
