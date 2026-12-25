// Casebook 전체 요약: 스텝별 평균 시간, 월별 건수
const express = require('express');
const supabase = require('../../lib/supabase');
const { requireAuth } = require('../../middleware/auth');
const { wrap } = require('../../middleware/casebook');
const R = require('../../lib/casebook/rules');
const { readAll } = require('../../lib/readAll');
const { summarize } = require('../../lib/casebook/summary');

const router = express.Router();
router.use(requireAuth);

// GET /api/casebook/summary?kind=
router.get('/', wrap(async (req, res) => {
  const kind = R.checkEnum(req.query.kind, 'kind', R.KINDS);
  const [cases, events] = await Promise.all([
    readAll(() => {
      const query = supabase.from('cb_cases').select('id, kind, started_month').eq('user_id', req.user.id);
      return kind ? query.eq('kind', kind) : query;
    }),
    readAll(() => supabase.from('cb_events').select('id, case_id, step_code, minutes').eq('user_id', req.user.id)),
  ]);
  res.json({ data: summarize(cases, events) });
}));

module.exports = router;
