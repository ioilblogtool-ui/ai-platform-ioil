// AI 사용량: 기능별·모델별·월별 토큰과 예상 비용
const express = require('express');
const supabase = require('../lib/supabase');
const { requireAuth } = require('../middleware/auth');
const { readAll } = require('../lib/readAll');
const { monthsAgoStart, summarizeUsage } = require('../lib/aiUsage');
const { PRICES_CHECKED_AT } = require('../lib/claudeModels');

const router = express.Router();
const MONTHS = 12;

// GET /api/ai-usage — 최근 12개월 (한국 시간 기준)
router.get('/', requireAuth, async (req, res) => {
  try {
    const rows = await readAll(() => supabase.from('ai_usage')
      .select('id, feature, model, input_tokens, output_tokens, created_at')
      .eq('user_id', req.user.id)
      .gte('created_at', monthsAgoStart(MONTHS)));
    res.json({ data: { months: summarizeUsage(rows), prices_checked_at: PRICES_CHECKED_AT } });
  } catch (err) {
    console.error('AI usage error:', err);
    res.status(500).json({ error: 'AI 사용량을 불러오지 못했습니다.' });
  }
});

module.exports = router;
