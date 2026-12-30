const express = require('express');
const supabase = require('../lib/supabase');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

// doc_templates의 content_type·doc_type CHECK 제약과 같은 값 (supabase/migrations/ baseline)
const VALID_CONTENT_TYPES = ['calculator', 'report'];
const VALID_DOC_TYPES = ['plan', 'design', 'dev_request'];

/** 허용하지 않는 유형이면 오류 문구, 괜찮으면 null (보내지 않은 칸은 보지 않는다) */
function invalidType({ doc_type, content_type }) {
  if (doc_type !== undefined && !VALID_DOC_TYPES.includes(doc_type)) return `doc_type은 ${VALID_DOC_TYPES.join('|')} 중 하나입니다.`;
  if (content_type && !VALID_CONTENT_TYPES.includes(content_type)) return `content_type은 ${VALID_CONTENT_TYPES.join('|')} 중 하나입니다.`;
  return null;
}

/** 문서 유형마다 기본은 하나: 방금 저장한 것 말고는 해제한다. 저장에 실패했을 때 기본이 사라지지 않도록 저장한 뒤에 부른다 */
const clearOtherDefaults = (userId, { id, doc_type }) => supabase
  .from('doc_templates')
  .update({ is_default: false })
  .eq('user_id', userId)
  .eq('doc_type', doc_type)
  .eq('is_default', true)
  .neq('id', id);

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

  const invalid = invalidType(req.body);
  if (invalid) return res.status(400).json({ error: invalid });

  const { data, error } = await supabase
    .from('doc_templates')
    .insert({ user_id: req.user.id, name, doc_type, content_type: content_type || null, content, is_default: is_default || false })
    .select()
    .single();

  if (error) return res.status(500).json({ error: error.message });
  if (data.is_default) {
    const { error: clearError } = await clearOtherDefaults(req.user.id, data);
    if (clearError) {
      // 기본이 둘이 되지 않게 방금 만든 것을 지운다. 다시 저장해도 같은 템플릿이 두 개 생기지 않는다
      await supabase.from('doc_templates').delete().eq('id', data.id);
      return res.status(500).json({ error: clearError.message });
    }
  }
  res.status(201).json(data);
});

// PATCH /api/templates/:id
router.patch('/:id', requireAuth, async (req, res) => {
  const { data: existing } = await supabase
    .from('doc_templates')
    .select('id')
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

  const invalid = invalidType(updates);
  if (invalid) return res.status(400).json({ error: invalid });

  const { data, error } = await supabase
    .from('doc_templates')
    .update(updates)
    .eq('id', req.params.id)
    .select()
    .single();

  if (error) return res.status(500).json({ error: error.message });
  // 기본 템플릿이 되거나 기본인 채로 문서 유형이 바뀌면, 그 유형의 이전 기본을 해제
  if (data.is_default) {
    const { error: clearError } = await clearOtherDefaults(req.user.id, data);
    if (clearError) return res.status(500).json({ error: clearError.message });
  }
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
