const express = require('express');
const supabase = require('../lib/supabase');
const { requireAuth } = require('../middleware/auth');
const { readAll } = require('../lib/readAll');
const { escapeLike, normalizeQuery, makeSnippet } = require('../lib/messageSearch');

const SEARCH_MESSAGE_LIMIT = 300; // 맞은 메시지를 이만큼까지만 본다

const router = express.Router();

// GET /api/conversations — 내 대화 목록
router.get('/', requireAuth, async (req, res) => {
  const { project_id } = req.query;

  res.json(await readAll(() => {
    const query = supabase
      .from('conversations')
      .select('id, title, agent_type, created_at, updated_at')
      .eq('user_id', req.user.id)
      .order('updated_at', { ascending: false });
    return project_id ? query.eq('project_id', project_id) : query;
  }));
});

// GET /api/conversations/search?q= — 내 대화 본문 검색. 대화마다 가장 최근에 맞은 메시지 한 줄
// → { data: [{ conversation_id, snippet }] } (최근 순)
router.get('/search', requireAuth, async (req, res) => {
  const q = normalizeQuery(req.query.q);
  if (!q) return res.status(400).json({ error: '검색어는 2~100자로 입력하세요.' });

  const { data, error } = await supabase
    .from('messages')
    .select('conversation_id, content, created_at, conversations!inner(user_id)')
    .eq('conversations.user_id', req.user.id)
    .ilike('content', `%${escapeLike(q)}%`)
    .order('created_at', { ascending: false })
    .limit(SEARCH_MESSAGE_LIMIT);

  if (error) return res.status(500).json({ error: error.message });

  const found = new Map();
  for (const m of data) {
    if (!found.has(m.conversation_id)) found.set(m.conversation_id, makeSnippet(m.content, q));
  }
  res.json({ data: [...found].map(([conversation_id, snippet]) => ({ conversation_id, snippet })) });
});

// GET /api/conversations/:id/messages — 특정 대화의 메시지
router.get('/:id/messages', requireAuth, async (req, res) => {
  // 본인 대화인지 확인
  const { data: conv } = await supabase
    .from('conversations')
    .select('id')
    .eq('id', req.params.id)
    .eq('user_id', req.user.id)
    .single();

  if (!conv) return res.status(404).json({ error: '대화를 찾을 수 없습니다.' });

  res.json(await readAll(() => supabase
    .from('messages')
    .select('id, role, content, tokens_used, created_at')
    .eq('conversation_id', req.params.id)
    .order('created_at', { ascending: true })));
});

// DELETE /api/conversations/:id — 대화 삭제
router.delete('/:id', requireAuth, async (req, res) => {
  const { error } = await supabase
    .from('conversations')
    .delete()
    .eq('id', req.params.id)
    .eq('user_id', req.user.id);

  if (error) return res.status(500).json({ error: error.message });

  res.json({ success: true });
});

// GET /api/conversations/projects — 내 프로젝트 목록
router.get('/projects/list', requireAuth, async (req, res) => {
  const { data, error } = await supabase
    .from('projects')
    .select('id, name, description, stage, created_at')
    .eq('user_id', req.user.id)
    .order('created_at', { ascending: false });

  if (error) return res.status(500).json({ error: error.message });

  res.json(data);
});

// GET /api/conversations/stats — 전체 토큰 통계
router.get('/stats', requireAuth, async (req, res) => {
  const [convs, msgs] = await Promise.all([
    readAll(() => supabase.from('conversations').select('id').eq('user_id', req.user.id)),
    readAll(() => supabase
      .from('messages')
      .select('id, tokens_used, conversation_id, conversations!inner(user_id)')
      .eq('conversations.user_id', req.user.id)),
  ]);

  const total_tokens = msgs.reduce((sum, m) => sum + (m.tokens_used || 0), 0);

  // 대화별 토큰 집계
  const per_conversation = {};
  msgs.forEach(m => {
    if (!per_conversation[m.conversation_id]) per_conversation[m.conversation_id] = 0;
    per_conversation[m.conversation_id] += m.tokens_used || 0;
  });

  res.json({ total_tokens, conversation_count: convs.length, per_conversation });
});

// POST /api/conversations/projects — 새 프로젝트 생성
router.post('/projects', requireAuth, async (req, res) => {
  const { name, description, system_prompt } = req.body;

  if (!name) return res.status(400).json({ error: '프로젝트 이름이 필요합니다.' });

  const { data, error } = await supabase
    .from('projects')
    .insert({
      user_id: req.user.id,
      name,
      description,
      system_prompt: system_prompt || '당신은 1인 기업 운영을 돕는 AI 어시스턴트입니다.',
    })
    .select()
    .single();

  if (error) return res.status(500).json({ error: error.message });

  res.json(data);
});

module.exports = router;
