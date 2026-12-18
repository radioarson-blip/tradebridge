import solver from 'javascript-lp-solver';
import { validateScenario } from './validation.js';
import { checkLoading } from './loading.js';
import { canonical, clone, detentionCents, requireValue, scenarioBinding, time } from './values.js';
import { groupKey } from './cooperation.js';

export { detentionCents } from './values.js';

export function serviceBreakdown(service, type) {
  const rows = clone(service.breakdown?.[type] || []);
  if (!rows.length) return [{ code: 'transport', name: '全程采购报价', cents: service.prices[type] }];
  const delta = service.prices[type] - rows.reduce((n, r) => n + r.cents, 0);
  if (delta) rows.push({ code: 'price-adjustment', name: '本轮报价调整', cents: delta });
  return rows;
}

export function generateCandidates(scenario, { operations = null, fixedGroups = null, preserveSlots = false } = {}) {
  validateScenario(scenario);
  if (scenario.replan) return replanCandidates(scenario);
  const candidates = [];
  const excluded = [];
  const n = scenario.orders.length;
  for (let mask = 1; mask < (1 << n); mask++) {
    const orders = scenario.orders.filter((_, i) => mask & (1 << i));
    const grossG = orders.reduce((total, o) => total + o.grossG, 0);
    const volumeL = orders.reduce((total, o) => total + o.volumeL, 0);
    for (const box of scenario.containers) for (const service of scenario.services) {
      const reasons = [];
      if (orders.length > 1 && orders.some(o => !o.allowMix)) reasons.push('客户不允许合柜');
      if (new Set(orders.map(o => o.compatibility)).size > 1) reasons.push('货物不相容');
      if (orders.some(o => o.origin !== service.origin || o.destination !== service.destination)) reasons.push('起讫地不匹配');
      if (orders.some(o => o.allowedTypes && !o.allowedTypes.includes(box.id))) reasons.push('订单箱型限制');
      if (grossG > box.payloadG || grossG + box.tareG > box.maxGrossG) reasons.push('超载');
      if (volumeL > box.volumeL) reasons.push('超容积');
      if (!service.active) reasons.push('服务停运');
      if (service.prices[box.id] === null) reasons.push('不提供该箱型');
      if (service.capacity[box.id] === 0) reasons.push('无可用箱位');
      const ready = Math.max(...orders.map(o => time(o.readyAt))) + scenario.originOperationHours * 3600000;
      if (ready > time(service.cutoffAt)) reasons.push('货好与作业时间赶不上截港');
      const physicalChange = operations && !operations.initialGroupKeys.includes(groupKey({ type: box.id, orderIds: orders.map(o => o.id) }));
      if (physicalChange && ready + operations.durationHours * 3600000 > time(service.cutoffAt)) reasons.push('换柜作业完成后赶不上截港');
      if (orders.some(o => time(service.deliveryAt) > time(o.deadlineAt))) reasons.push('超出客户交期');
      if (scenario.minimumMarginHours > 0 && orders.some(o => (time(o.deadlineAt) - time(service.deliveryAt)) / 3600000 < scenario.minimumMarginHours)) reasons.push('不足本轮要求的交期余量');
      const loading = checkLoading(scenario, orders, box);
      if (loading.status === 'invalid') reasons.push(...loading.reasons);
      if (scenario.requireVerifiedLoading && loading.status !== 'verified') reasons.push('尚未获得完整装载复核');
      const entry = { id: `V${mask}_${box.id}_${service.id}`, mask, orderIds: orders.map(o => o.id), type: box.id, serviceId: service.id };
      if (reasons.length) {
        excluded.push({ ...entry, reasons: [...new Set(reasons)] });
        continue;
      }
      const operationCents = operations && orders.some(o => o.id === 'E01') ? operations.chargeCents : 0;
      const boxReserveCents = operations && operations.reserve.group === groupKey(entry) && service.id === scenario.cooperation.returnForecast.serviceId ? operations.reserve.cents : 0;
      const slot = preserveSlots && fixedGroups ? fixedGroups.findIndex(g => g.type === box.id && g.serviceId === service.id && groupKey(g) === groupKey(entry)) : -1;
      candidates.push({ ...entry, grossG, volumeL, costCents: service.prices[box.id] + operationCents + boxReserveCents,
        ...(slot >= 0 ? { plannedContainerId: `C${String(slot + 1).padStart(2, '0')}` } : {}),
        ...(operations ? { transportCostCents: service.prices[box.id], operationCents, boxFeeCents: boxReserveCents } : {}),
        breakdown: serviceBreakdown(service, box.id), resource: `${service.id}|${box.id}`, resourceCapacity: service.capacity[box.id], departureAt: service.departureAt, arrivalAt: service.arrivalAt, releaseAt: service.releaseAt, deliveryAt: service.deliveryAt, cutoffAt: service.cutoffAt, loading, source: 'computed' });
    }
  }
  return { candidates, excluded };
}

function replanCandidates(s) {
  const { replan: r } = s;
  const candidates = [];
  const excluded = [];
  for (const original of r.lockedPlan.containers) {
    const mask = original.orderIds.reduce((value, id) => value | (1 << s.orders.findIndex(o => o.id === id)), 0);
    if (original.id !== r.affectedContainerId) {
      candidates.push({ ...clone(original), id: `LOCK_${original.id}`, mask, resource: `LOCK_${original.id}`, resourceCapacity: 1, lockedContainerId: original.id });
      continue;
    }
    for (const v of r.options) {
      const reasons = [];
      const boxFee = detentionCents(v.returnAt, r.freeUntilAt, r.dailyFeeCents);
      if (!v.capacity) reasons.push('替代承运运力为零');
      if (original.orderIds.some(id => time(v.deliveryAt) > time(s.orders.find(o => o.id === id).deadlineAt))) reasons.push('超出客户交期');
      if (s.minimumMarginHours > 0 && original.orderIds.some(id => (time(s.orders.find(o => o.id === id).deadlineAt) - time(v.deliveryAt)) / 3600000 < s.minimumMarginHours)) reasons.push('不足本轮要求的交期余量');
      const quoteTotalCents = v.priceCents + boxFee;
      if (reasons.length) {
        excluded.push({ id: `${original.id}_${v.id}`, orderIds: original.orderIds, type: original.type, serviceId: original.serviceId, inlandId: v.id, quoteTotalCents, boxFeeCents: boxFee, deliveryAt: v.deliveryAt, reasons });
        continue;
      }
      const costCents = original.costCents - r.oldBudgetCents + r.oldPaidCents - r.confirmedRefundCents + r.cancellationCents + r.otherChangeCents + quoteTotalCents;
      const breakdown = [
        { code: 'committed-other', name: '保留海运及其他采购', cents: original.costCents - r.oldBudgetCents },
        { code: 'unrecoverable', name: '旧款不可回收', cents: r.oldPaidCents - r.confirmedRefundCents },
        { code: 'replacement', name: v.name, cents: v.priceCents },
        { code: 'detention', name: '预计箱使用费', cents: boxFee },
        { code: 'cancel', name: '取消费', cents: r.cancellationCents },
        { code: 'other-change', name: '其他变更费', cents: r.otherChangeCents }
      ];
      candidates.push({ ...clone(original), id: `RE_${original.id}_${v.id}`, mask, lockedContainerId: original.id, inlandId: v.id, inlandName: v.name, inlandPriceCents: v.priceCents, costCents, breakdown, deliveryAt: v.deliveryAt, expectedReturnAt: v.returnAt, freeUntilAt: r.freeUntilAt, dailyFeeCents: r.dailyFeeCents, boxFeeCents: boxFee, resource: v.id, resourceCapacity: v.capacity, source: 'computed' });
    }
  }
  return { candidates, excluded };
}

export function buildModel(scenario, candidates, previousSelections = []) {
  const constraints = {};
  for (let i = 0; i < scenario.orders.length; i++) constraints[`order${i}`] = { equal: 1 };
  for (const c of candidates) constraints[`resource:${c.resource}`] = { max: c.resourceCapacity };
  previousSelections.forEach((selection, i) => { constraints[`different${i}`] = { max: selection.length - 1 }; });
  const variables = {};
  const ints = {};
  for (const c of candidates) {
    const variable = { objective: c.costCents * (scenario.orders.length + 1) + 1, [`resource:${c.resource}`]: 1 };
    for (let i = 0; i < scenario.orders.length; i++) if (c.mask & (1 << i)) variable[`order${i}`] = 1;
    previousSelections.forEach((selection, i) => { if (selection.includes(c.id)) variable[`different${i}`] = 1; });
    variables[c.id] = variable; ints[c.id] = 1;
    constraints[`binary:${c.id}`] = { max: 1 };
    variable[`binary:${c.id}`] = 1;
  }
  return { optimize: 'objective', opType: 'min', constraints, variables, ints, tolerance: 0 };
}

export function verifySelection(scenario, selected) {
  let covered = 0;
  const resources = new Map();
  for (const c of selected) {
    requireValue((covered & c.mask) === 0, '优化结果重复覆盖订单', 'SOLVER_ERROR');
    covered |= c.mask;
    const amount = (resources.get(c.resource) || 0) + 1;
    requireValue(amount <= c.resourceCapacity, '优化结果超出运力', 'SOLVER_ERROR');
    resources.set(c.resource, amount);
  }
  requireValue(covered === (1 << scenario.orders.length) - 1, '优化结果遗漏订单', 'SOLVER_ERROR');
}

export function materializePlan(s, selected) {
  verifySelection(s, selected);
  const ordered = [...selected].sort((a, b) => Math.min(...a.orderIds.map(id => s.orders.findIndex(o => o.id === id))) - Math.min(...b.orderIds.map(id => s.orders.findIndex(o => o.id === id))));
  const containers = ordered.map((c, index) => ({ ...clone(c), candidateId: c.id, id: c.lockedContainerId || c.plannedContainerId || `C${String(index + 1).padStart(2, '0')}` }));
  const marginHours = Math.min(...containers.flatMap(c => c.orderIds.map(id => (time(s.orders.find(o => o.id === id).deadlineAt) - time(c.deliveryAt)) / 3600000)));
  return { costCents: containers.reduce((n, c) => n + c.costCents, 0),
    ...(containers.some(c => c.transportCostCents !== undefined) ? {
      transportCostCents: containers.reduce((n, c) => n + c.transportCostCents, 0),
      operationCents: containers.reduce((n, c) => n + c.operationCents, 0)
    } : {}),
    containers, minMarginHours: marginHours, pendingLoading: containers.filter(c => c.loading.status === 'pending').map(c => c.id), source: 'computed', method: '完整候选集上的精确0/1整数规划，零相对最优性容差' };
}

export function optimize(scenario, { alternatives = 3, fixedGroups = null, comparisonPlan = null, operations = null, fixServices = false, preserveSlots = false } = {}) {
  const started = performance.now();
  try {
    const generated = generateCandidates(scenario, { operations, fixedGroups, preserveSlots });
    const excluded = fixServices && fixedGroups ? generated.excluded.filter(c => fixedGroups.some(g => g.type === c.type && g.serviceId === c.serviceId && canonical([...g.orderIds].sort()) === canonical([...c.orderIds].sort()))) : generated.excluded;
    const candidates = fixedGroups ? generated.candidates.filter(c => fixedGroups.some(g => g.type === c.type && (!fixServices || g.serviceId === c.serviceId) && canonical([...g.orderIds].sort()) === canonical([...c.orderIds].sort()))) : generated.candidates;
    const uncovered = scenario.orders.filter((_, i) => !candidates.some(c => c.mask & (1 << i))).map(o => o.id);
    if (uncovered.length) return { status: 'infeasible', plans: [], candidates, excluded, reasons: [`无候选覆盖订单：${uncovered.join('、')}`], binding: scenarioBinding(scenario) };
    const previous = [];
    const plans = [];
    for (let index = 0; index < alternatives; index++) {
      const result = solver.Solve(buildModel(scenario, candidates, previous), 1e-9);
      if (!result.feasible) break;
      requireValue(result.bounded, '优化模型无界', 'SOLVER_ERROR');
      const selected = candidates.filter(c => result[c.id] > 0.5);
      requireValue(selected.every(c => Math.abs(result[c.id] - 1) < 1e-6), '整数求解结果异常', 'SOLVER_ERROR');
      const plan = materializePlan(scenario, selected);
      const objective = plan.costCents * (scenario.orders.length + 1) + selected.length;
      requireValue(Math.abs(objective - result.result) < 0.001, '优化目标与实际方案金额不一致', 'SOLVER_ERROR');
      plans.push({ ...plan, optimality: index === 0 ? fixedGroups ? 'fixed_groups_optimum' : 'global_optimum' : 'alternative', rank: index + 1 }); previous.push(selected.map(c => c.id));
    }
    const result = { status: plans.length ? 'optimal' : 'infeasible', plans, candidates, excluded, reasons: plans.length ? [] : ['候选单独可行，但组合无法同时满足全订单覆盖和箱位约束'], binding: scenarioBinding(scenario), elapsedMs: Math.round(performance.now() - started), source: 'computed', ...(operations ? { cooperationBinding: operations.binding } : {}) };
    if (comparisonPlan && plans.length && !fixedGroups && !scenario.replan) {
      const local = optimize(scenario, { alternatives: 1, fixedGroups: comparisonPlan.containers });
      result.comparison = { status: local.status, referenceVersion: comparisonPlan.version || '原分配', scope: '同一当前约束下保留原合柜与箱型、重新选择承运服务的局部修复',
        binding: result.binding, baseline: local.plans[0] || null, reasons: local.reasons, source: 'computed',
        savingCents: local.plans.length ? local.plans[0].costCents - plans[0].costCents : null,
        marginImprovementHours: local.plans.length ? plans[0].minMarginHours - local.plans[0].minMarginHours : null };
    }
    return result;
  } catch (error) {
    return { status: error.code === 'SOLVER_ERROR' ? 'error' : 'invalid', plans: [], reasons: [error.message], binding: scenarioBinding(scenario), elapsedMs: Math.round(performance.now() - started) };
  }
}

export function arithmeticReference(s, plan) {
  if (s.id !== 'base' || s.orders.map(o => o.id).sort().join() !== 'L01,L02,L03') return null;
  const primary = s.services.find(v => v.id === 'S2')?.prices['20GP'];
  const regular = s.services.find(v => v.id === 'S1')?.prices['20GP'];
  if (!Number.isSafeInteger(primary) || !Number.isSafeInteger(regular)) return null;
  const costCents = primary + 2 * regular;
  return { costCents, differenceCents: costCents - plan.costCents, percentage: (costCents - plan.costCents) / costCents * 100, feasibleLoadingProven: false, source: 'computed', scope: '原三小柜算术参考，未通过当前包装布置约束；非企业实绩' };
}
