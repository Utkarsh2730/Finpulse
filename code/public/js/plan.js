async function showPlan() {
  const card = document.getElementById('planCard');
  if (!card) {
    return;
  }
  let plan;
  try {
    plan = await getData('/company/plan');
  } catch (error) {
    console.error(error);
    return;
  }
  card.hidden = false;

  let usage = plan.activeUsers + ' of ' + plan.freeUsers + ' active users this month';
  if (plan.overFree) {
    usage = plural(plan.activeUsers, 'active user') + ' this month · the free plan covers ' + plan.freeUsers;
  }
  document.getElementById('planUsage').textContent = usage;

  const bar = document.getElementById('planBar');
  const share = Math.min(100, Math.round(plan.activeUsers / plan.freeUsers * 100));
  document.getElementById('planFill').style.width = share + '%';
  bar.className = 'budget-bar';
  if (plan.overFree) {
    bar.className = 'budget-bar over';
  } else if (plan.activeUsers === plan.freeUsers) {
    bar.className = 'budget-bar near';
  }

  const names = document.getElementById('planNames');
  if (plan.names.length > 0) {
    names.textContent = 'Active this month: ' + plan.names.join(', ');
  } else {
    names.textContent = 'Nobody has sent or decided a claim this month yet.';
  }

  const note = document.getElementById('planNote');
  if (plan.overFree) {
    const extra = plan.activeUsers - plan.freeUsers;
    note.className = 'plan-note over';
    note.textContent = 'You have ' + plural(plan.activeUsers, 'active user') + ' this month, ' + extra + ' more than the free plan. ' +
      'Finpulse is free for every team during our pilots, so nothing changes and nobody is blocked. ' +
      'On the paid plan this month would cost ' + money(plan.paidPlanCost) + ' (' + plan.activeUsers + ' × ' + money(plan.pricePerUser) + ').';
  } else {
    note.className = 'plan-note';
    note.textContent = 'Free for up to ' + plan.freeUsers + ' active users a month. An active user is anyone who sends or decides a claim that month.';
  }
}
