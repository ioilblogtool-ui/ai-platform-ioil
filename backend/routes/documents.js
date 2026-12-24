const express = require('express');
const supabase = require('../lib/supabase');
const { requireAuth } = require('../middleware/auth');
const { logActivity } = require('../lib/activity');
const { statusAfterApproval } = require('../lib/contentStatus');

const router = express.Router();

// GET /api/documents?content_item_id=&doc_type=&status=&limit=&offset=
router.get('/', requireAuth, async (req, res) => {
  const { content_item_id, doc_type, status, limit = 20, offset = 0 } = req.query;

  // content_item_id로 필터링 시 content 포함 (탭 에디터용), 전체 목록은 본문 대신 콘텐츠 제목을 준다
  const fields = content_item_id
    ? '*'
    : 'id, content_item_id, doc_type, version, status, file_path, generated_by, created_at, updated_at, content_items(title)';

  let query = supabase
    .from('documents')
    .select(fields, { count: 'exact' })
    .eq('user_id', req.user.id)
    .order('updated_at', { ascending: false })
    .range(Number(offset), Number(offset) + Number(limit) - 1);

  if (content_item_id) query = query.eq('content_item_id', content_item_id);
  if (doc_type)        query = query.eq('doc_type', doc_type);
  if (status)          query = query.eq('status', status);

  const { data, error, count } = await query;
  if (error) return res.status(500).json({ error: error.message });
  res.json({ data, total: count });
});

// GET /api/documents/:id
router.get('/:id', requireAuth, async (req, res) => {
  const { data, error } = await supabase
    .from('documents')
    .select('*, content_items(title, status, content_type)')
    .eq('id', req.params.id)
    .eq('user_id', req.user.id)
    .single();

  if (error || !data) return res.status(404).json({ error: '문서를 찾을 수 없습니다.' });
  res.json(data);
});

// POST /api/documents
router.post('/', requireAuth, async (req, res) => {
  const { content_item_id, doc_type, version, file_path, content, generated_by } = req.body;
  if (!content_item_id || !doc_type) {
    return res.status(400).json({ error: 'content_item_id, doc_type은 필수입니다.' });
  }

  // 해당 content_item 소유 확인
  const { data: item } = await supabase
    .from('content_items')
    .select('id')
    .eq('id', content_item_id)
    .eq('user_id', req.user.id)
    .single();
  if (!item) return res.status(404).json({ error: '콘텐츠를 찾을 수 없습니다.' });

  const { data, error } = await supabase
    .from('documents')
    .insert({
      content_item_id,
      user_id: req.user.id,
      doc_type,
      version: version || 'v1',
      file_path,
      content,
      generated_by: generated_by || 'manual',
    })
    .select()
    .single();

  if (error) return res.status(500).json({ error: error.message });

  await logActivity({
    content_item_id,
    user_id: req.user.id,
    event_type: 'document_generated',
    description: `${doc_type} 문서 생성`,
    metadata: { doc_id: data.id, doc_type, generated_by },
  });

  res.status(201).json(data);
});

// PATCH /api/documents/:id
router.patch('/:id', requireAuth, async (req, res) => {
  const { data: existing } = await supabase
    .from('documents')
    .select('id')
    .eq('id', req.params.id)
    .eq('user_id', req.user.id)
    .single();

  if (!existing) return res.status(404).json({ error: '문서를 찾을 수 없습니다.' });

  const allowed = ['version', 'file_path', 'content', 'status'];
  const updates = {};
  for (const key of allowed) {
    if (req.body[key] !== undefined) updates[key] = req.body[key];
  }

  const { data, error } = await supabase
    .from('documents')
    .update(updates)
    .eq('id', req.params.id)
    .select()
    .single();

  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

// POST /api/documents/:id/approve — 승인 + 콘텐츠 상태 자동 전이 (앞으로만, 이미 지난 단계로 되돌리지 않는다)
router.post('/:id/approve', requireAuth, async (req, res) => {
  const { data: doc } = await supabase
    .from('documents')
    .select('*, content_items!inner(id, status)')
    .eq('id', req.params.id)
    .eq('user_id', req.user.id)
    .eq('content_items.user_id', req.user.id)
    .single();

  if (!doc) return res.status(404).json({ error: '문서를 찾을 수 없습니다.' });

  // 문서 승인
  const { error: approveError } = await supabase
    .from('documents')
    .update({ status: 'approved' })
    .eq('id', req.params.id)
    .eq('user_id', req.user.id)
    .eq('content_item_id', doc.content_item_id)
    .select('id')
    .single();
  if (approveError) return res.status(500).json({ error: '문서를 승인하지 못했습니다.' });

  const currentStatus = doc.content_items.status;
  const nextStatus = statusAfterApproval(currentStatus, doc.doc_type);
  let updatedItem = null;

  if (nextStatus) {
    const { data: item, error: transitionError } = await supabase
      .from('content_items')
      .update({ status: nextStatus })
      .eq('id', doc.content_item_id)
      .eq('user_id', req.user.id)
      .select()
      .single();
    if (transitionError) {
      return res.status(500).json({ error: '문서는 승인됐지만 콘텐츠 상태를 변경하지 못했습니다.' });
    }
    updatedItem = item;
  }

  await logActivity({
    content_item_id: doc.content_item_id,
    user_id: req.user.id,
    event_type: 'document_approved',
    description: nextStatus ? `${doc.doc_type} 승인 → 상태 ${nextStatus}` : `${doc.doc_type} 승인 (상태 ${currentStatus} 유지)`,
    metadata: { doc_id: doc.id, from: currentStatus, to: nextStatus ?? currentStatus },
  });

  res.json({ success: true, content_item: updatedItem });
});

// DELETE /api/documents/:id
router.delete('/:id', requireAuth, async (req, res) => {
  const { data: existing } = await supabase
    .from('documents')
    .select('id')
    .eq('id', req.params.id)
    .eq('user_id', req.user.id)
    .single();

  if (!existing) return res.status(404).json({ error: '문서를 찾을 수 없습니다.' });

  const { error } = await supabase.from('documents').delete().eq('id', req.params.id);
  if (error) return res.status(500).json({ error: error.message });
  res.json({ success: true });
});

module.exports = router;
