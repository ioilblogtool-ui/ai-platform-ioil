// 자산 목표를 언제 이뤘는지 (순수 함수). 저장된 달성 표시는 목표 금액을 고치면 틀려지므로 늘 기록에서 다시 계산한다

/**
 * 목표 금액에 처음 닿은 기록의 날짜. 없으면 null.
 * 연간 목표는 그 해의 기록만 본다 (2025년 기록으로 2026년 목표를 이룬 것이 되지 않게)
 */
function goalAchievedAt(goal, snapshots) {
  const year = goal.goal_type === 'annual' ? `${goal.target_year}-` : '';
  return snapshots
    .filter((s) => s.snapshot_date.startsWith(year) && Number(s.net_worth) >= Number(goal.target_amount))
    .map((s) => s.snapshot_date)
    .sort()[0] ?? null;
}

module.exports = { goalAchievedAt };
