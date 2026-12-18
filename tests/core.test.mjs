import test from 'node:test';
import assert from 'node:assert/strict';
import { scenario, act, planned, dispatched, replanned, delivered, reconciled } from './fixtures.mjs';
import { exhaustiveCost } from './oracle.mjs';
import { optimize, generateCandidates } from '../src/core/optimizer.js';
import { applyEvent } from '../src/core/events.js';
import { checkLoading } from '../src/core/loading.js';
import { createTraining, closeProblems, dispatchProblems, hydrateTraining, sampleTasks, stage, validApproval } from '../src/core/workflow.js';
import { inspectDocuments, documentExpectations } from '../src/core/documents.js';
import { expectedFinance, invoiceSeed } from '../src/core/finance.js';
import { cents } from '../src/core/values.js';

test('P0-1 多订单真正求最优：三订单与独立穷举目标一致', () => {
  const s = scenario('base'), r = optimize(s);
  assert.equal(r.status, 'optimal'); assert.equal(r.plans[0].costCents, 1700000);
  assert.equal(r.plans[0].costCents, exhaustiveCost(s));
  assert.deepEqual(r.plans[0].containers.map(c => [c.orderIds, c.type, c.serviceId]), [[['L01'], '20GP', 'S2'], [['L02', 'L03'], '40GP', 'S1']]);
  const reference = s.services.find(v => v.id === 'S2').prices['20GP'] + 2 * s.services.find(v => v.id === 'S1').prices['20GP'];
  assert.equal(reference, 2000000);
  assert.deepEqual(r.plans[0].pendingLoading, ['C01']);
});

test('P0-1 八订单多柜优化与独立穷举一致，存在多个可比较方案', () => {
  const s = scenario('enhanced'), r = optimize(s);
  assert.equal(r.status, 'optimal'); assert.equal(r.plans[0].costCents, exhaustiveCost(s));
  assert.equal(r.plans.length, 3); assert(r.plans[1].costCents >= r.plans[0].costCents);
  assert.equal(r.plans[0].containers.flatMap(c => c.orderIds).length, 8);
});

test('P0-2 运力变化后重新求解，不沿用原分配或固定费用', () => {
  const s = scenario('enhanced'), first = optimize(s).plans[0];
  const affected = first.containers.find(c => c.serviceId === 'S2');
  assert(affected);
  const changed = applyEvent(s, { type: 'capacity_change', serviceId: affected.serviceId, containerType: affected.type, value: 0 }, first);
  const next = optimize(changed);
  assert.equal(next.status, 'optimal'); assert.notEqual(next.plans[0].costCents, first.costCents);
  assert(!next.plans[0].containers.some(c => c.serviceId === affected.serviceId && c.type === affected.type));
  assert.equal(next.plans[0].costCents, exhaustiveCost(changed));
});

test('P0-3 条件变化立即使旧审批失效，新P版本必须重新批准', () => {
  let s = planned(); s = act(s, 'A', 'APPROVE', { evidence: 'M01' });
  assert(validApproval(s));
  s = act(s, 'teacher', 'EVENT', { type: 'price_change', serviceId: 'S1', containerType: '40GP', value: 1010000 });
  assert.equal(validApproval(s), false); assert.equal(s.approvals[0].status, 'invalidated');
  assert.throws(() => act(s, 'D', 'DISPATCH', { reference: 'OLD-APPROVAL' }));
  s = act(s, 'B', 'SOLVE'); s = act(s, 'B', 'SUBMIT_PLAN', { index: 0 });
  assert.equal(s.currentPlan.version, 'P2'); assert.equal(s.currentPlan.costCents, 1710000); assert.equal(validApproval(s), false);
  s = act(s, 'A', 'APPROVE', { evidence: 'M01' }); assert(validApproval(s));
  assert.equal(s.planHistory[0].costCents, 1700000);
});

test('固定随机案例交叉验证整数规划与独立穷举', () => {
  let seed = 739;
  const rnd = max => { seed = (seed * 16807) % 2147483647; return seed % max; };
  for (let run = 0; run < 12; run++) {
    const s = scenario('enhanced'); s.orders = s.orders.slice(0, 2 + rnd(4)); s.layouts = [];
    for (const [i, o] of s.orders.entries()) {
      o.id = `T${i + 1}`; o.allowMix = rnd(5) !== 0; o.compatibility = rnd(3) ? 'food-sealed' : 'equipment';
      o.count = 1 + rnd(5); o.packaging.unitGrossG = 800000; o.netG = o.count * 770000; o.grossG = o.count * 800000; o.volumeL = o.count * 1800;
      o.readyAt = '2026-10-10T09:00:00+08:00'; o.deadlineAt = '2026-12-10T09:00:00+03:00';
    }
    s.services = s.services.slice(0, 2);
    delete s.materials.settlementPolicy;
    s.materials.returnTerms = s.materials.returnTerms.filter(t => s.services.some(v => v.id === t.serviceId));
    for (const v of s.services) for (const t of ['20GP', '40GP']) { v.prices[t] = 400000 + rnd(700000); v.capacity[t] = 1 + rnd(3); }
    const reference = exhaustiveCost(s), result = optimize(s, { alternatives: 1 });
    assert.equal(result.status === 'infeasible' ? Infinity : result.plans[0].costCents, reference, `random case ${run}`);
  }
});

test('尺寸52变65后，给定20底位布置因占长1300cm不可行', () => {
  const s = scenario('base'); s.orders[1].packaging.lengthMm = 650;
  const result = checkLoading(s, s.orders.slice(1), s.containers.find(c => c.id === '40GP'));
  assert.equal(result.status, 'invalid'); assert(result.reasons.some(r => r.includes('1300cm')));
});

test('硬交期排除S3主票；S2无箱位时不能伪造可行方案', () => {
  const s = scenario('base'); const candidates = generateCandidates(s).candidates;
  assert(!candidates.some(c => c.serviceId === 'S3' && c.orderIds.includes('L01')));
  s.services.find(v => v.id === 'S2').capacity['20GP'] = 0;
  assert.equal(optimize(s).status, 'infeasible');
});

test('卡车取消后在已锁定海运分配上精确选择替代服务：17300与铁路2740', () => {
  const first = optimize(scenario('base')).plans[0];
  const changed = applyEvent(scenario('base'), { type: 'truck_cancel' }, first);
  const r = optimize(changed);
  assert.equal(r.plans[0].costCents, 1730000);
  assert.equal(r.plans[0].containers.find(c => c.orderIds.includes('L01')).inlandId, 'ROAD');
  const rail = r.excluded.find(v => v.inlandId === 'RAIL'); assert.equal(rail.quoteTotalCents, 274000); assert(rail.reasons.includes('超出客户交期'));
  assert.equal(r.plans[0].containers[0].departureAt, first.containers[0].departureAt);
});

test('不退款时19800；新车4000时18500；权限与贡献阻止批准', () => {
  for (const [event, expected] of [[{ type: 'refund_change', value: 0 }, 1980000], [{ type: 'replacement_price', optionId: 'ROAD', value: 400000 }, 1850000]]) {
    let s = dispatched(); s = act(s, 'teacher', 'EVENT', { type: 'truck_cancel' }); s = act(s, 'teacher', 'EVENT', event);
    s = act(s, 'B', 'SOLVE'); s = act(s, 'B', 'SUBMIT_PLAN');
    assert.equal(s.currentPlan.costCents, expected); assert.throws(() => act(s, 'A', 'APPROVE', { evidence: 'M01' }), /权限|贡献/);
  }
});

test('未知退款或取消费必须停止计算并立即撤销批准，不按零处理', () => {
  for (const key of ['confirmedRefundCents', 'cancellationCents']) {
    let s = replanned(); const next = structuredClone(s.scenario); next.replan[key] = null;
    s = act(s, 'teacher', 'UPDATE_SCENARIO', { scenario: next });
    assert.equal(validApproval(s), false); assert.equal(optimize(s.scenario).status, 'invalid'); assert.throws(() => act(s, 'D', 'CLOSE'));
  }
});

test('M05四项差异被识别；正确数字但错误来源不能完成单证复核', () => {
  const s = planned(); assert.equal(inspectDocuments(s).filter(r => !r.matches).length, 4);
  const fields = documentExpectations(s).map(r => ({ id: r.id, value: r.expected, evidence: r.evidence, reason: '已核对应资料', checked: true }));
  fields[3].evidence = 'M01'; assert.throws(() => act(s, 'C', 'DOCUMENT_REVIEW', { fields }), /证据来源/);
  assert.equal(s.scenario.historical.seller, '中原食品工业示范有限公司'); assert.equal(s.scenario.historical.shipper, 'DEMO HARBOR TRADING LTD.');
});

test('完整跨岗位基础业务可闭单，费用和版本均来自本轮数据', () => {
  let s = reconciled(); assert.deepEqual(closeProblems(s), []);
  assert.equal(invoiceSeed(s).totalCents, 1830000); assert.equal(invoiceSeed(s).duplicateCents, 100000);
  assert.equal(expectedFinance(s).actualCostCents, 1730000); assert.equal(expectedFinance(s).contributionCents, 250000);
  s = act(s, 'D', 'CLOSE'); assert.equal(stage(s), '已闭单'); assert(s.documents.version >= 2);
  assert.equal(s.execution.dispatches.length, 2); assert.equal(s.audit.some(a => a.action === 'EVENT'), true);
});

test('缺C02返空、撤回单证、其他样箱隔离，均不能闭单', () => {
  let s = reconciled({ missingReturn: true }); assert(closeProblems(s).some(r => r.includes('C02'))); assert.throws(() => act(s, 'D', 'CLOSE'));
  s = act(reconciled(), 'D', 'CLOSE'); s = act(s, 'C', 'WITHDRAW_DOCUMENT'); assert.notEqual(stage(s), '已闭单'); assert.throws(() => act(s, 'D', 'CLOSE'));
  s = reconciled(); const t = sampleTasks(s)[0]; s = act(s, 'D', 'SAMPLE', { id: t.id, observedContainer: t.label_container, appearance: t.appearance, resolution: '隔离待处理', reference: 'TR-HOLD' });
  assert(dispatchProblems(s).some(r => r.includes(t.order))); assert.throws(() => act(s, 'D', 'CLOSE'));
});

test('实际多出240箱费不能沿用17300账费与批准闭单', () => {
  let s = reconciled(); const old = s.execution.returns.C01;
  s = act(s, 'teacher', 'ISSUE_RECEIPT', { kind: 'return', originalReference: old.reference, reference: 'RET-C01-REV2', at: '2026-11-18T09:00:00+03:00' });
  s = act(s, 'D', 'RETURN', { ...old, reference: 'RET-C01-REV2', boxFeeCents: undefined, returnAt: '2026-11-18T09:00:00+03:00' });
  assert.equal(s.execution.returns.C01.boxFeeCents, 24000); assert.equal(expectedFinance(s).actualCostCents, 1754000);
  assert(closeProblems(s).length > 0); assert.throws(() => act(s, 'D', 'CLOSE')); assert.throws(() => act(s, 'A', 'APPROVE_ACTUAL', { evidence: 'M01' }), /权限/);
});

test('岗位越权、旧求解结果、篡改存档完成状态不能绕过业务控制', () => {
  let s = planned(); assert.throws(() => act(s, 'B', 'APPROVE', { evidence: 'M01' }), /岗位/);
  const oldResult = optimize(s.scenario); s = act(s, 'teacher', 'EVENT', { type: 'price_change', serviceId: 'S1', containerType: '40GP', value: 1010000 });
  assert.throws(() => transitionOld(s, oldResult), /当前条件/);
  const imported = hydrateTraining(act(reconciled(), 'D', 'CLOSE')); assert.equal(imported.closed, false); assert.equal(validApproval(imported), false);
  assert.throws(() => hydrateTraining({ schemaVersion: 1 }), /发布1\.2新任务/);
});

function transitionOld(s, result) {
  const next = structuredClone(s); next.solveResult = result;
  return act(next, 'B', 'SUBMIT_PLAN');
}

test('金额按整数美分处理；缺失、负数和额外小数被拒绝', () => {
  assert.equal(cents('0.29'), 29); assert.equal(cents('17300.00'), 1730000);
  for (const v of ['', null, '-1', '1.005', '2500USD']) assert.throws(() => cents(v));
  const s = scenario('base'); s.orders[0].readyAt = '2026-10-10 09:00'; assert.equal(optimize(s).status, 'invalid');
});
