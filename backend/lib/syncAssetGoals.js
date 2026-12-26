// 자산 기록이나 목표가 바뀐 뒤 목표의 달성 표시와 목표 마일스톤을 기록에 맞춘다.
const supabase = require('./supabase');
const { readAll } = require('./readAll');
const { goalAchievedAt } = require('./assetGoals');

async function must(query) {
  const { data, error } = await query;
  if (error) throw error;
  return data;
}

/** 이미 저장한 기록·목표를 실패로 돌리지 않도록 오류는 로그만 남긴다. 다음에 저장할 때 다시 맞춘다 */
async function syncAssetGoals(userId) {
  try {
    const [snapshots, goals, milestones] = await Promise.all([
      readAll(() => supabase.from('user_asset_snapshots').select('id, snapshot_date, net_worth').eq('user_id', userId)),
      must(supabase.from('user_asset_goals').select('*').eq('user_id', userId)),
      must(supabase.from('user_asset_milestones').select('milestone_key, achieved_at').eq('user_id', userId)),
    ]);
    for (const goal of goals) {
      const achievedAt = goalAchievedAt(goal, snapshots);
      if (Boolean(goal.is_achieved) !== Boolean(achievedAt) || (goal.achieved_at?.slice(0, 10) ?? null) !== achievedAt) {
        await must(supabase.from('user_asset_goals').update({ is_achieved: Boolean(achievedAt), achieved_at: achievedAt }).eq('id', goal.id).eq('user_id', userId));
      }
      const key = `${goal.goal_type}_goal_${goal.id}`;
      const saved = milestones.find((m) => m.milestone_key === key);
      if ((saved?.achieved_at ?? null) === achievedAt) continue;
      if (!achievedAt) {
        await must(supabase.from('user_asset_milestones').delete().eq('user_id', userId).eq('milestone_key', key));
        continue;
      }
      await must(supabase.from('user_asset_milestones').upsert({
        user_id: userId, milestone_key: key, goal_id: goal.id, achieved_at: achievedAt,
        net_worth: snapshots.find((s) => s.snapshot_date === achievedAt).net_worth,
        label: goal.goal_type === 'annual' ? `🎯 ${goal.target_year}년 목표 달성! (${goal.name})` : `🏆 장기 목표 달성! (${goal.name})`,
      }, { onConflict: 'user_id,milestone_key' }));
    }
  } catch (err) {
    console.error('[asset-goals] 목표 달성 표시를 맞추지 못했습니다', { cause: err.code || err.name });
  }
}

module.exports = { syncAssetGoals };
