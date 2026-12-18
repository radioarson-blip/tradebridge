import test from 'node:test';
import assert from 'node:assert/strict';
import { act, dispatched, enhancedDelivered, reconcile, reconciled, replanned } from './fixtures.mjs';
import { closeProblems, dispatchProblems, stage } from '../src/core/workflow.js';
import { expectedFinance, validActualApproval } from '../src/core/finance.js';
import { currentMaterials, receiptProblem, receiptValid } from '../src/core/materials.js';

function revisePod(state, orderId, deliveredAt, reference = `REVIEW-POD-${orderId}`) {
  const pod = state.execution.pods[orderId];
  let next = act(state, 'teacher', 'ISSUE_RECEIPT', {
    kind: 'pod', orderId, originalReference: pod.reference, reference, at: deliveredAt
  });
  return act(next, 'D', 'POD', { ...pod, reference, deliveredAt });
}

test('首次派运保留完整原运输快照，门禁仍通过', () => {
  const state = dispatched('enhanced');
  assert.equal(state.execution.dispatches.length, 1);
  assert.deepEqual(state.execution.snapshot.plan, state.currentPlan);
  assert.deepEqual(dispatchProblems(state), []);
});

test('首次派运也复检当前方案绑定，不沿用状态漏洞留下的旧条件批准', () => {
  const state = dispatched('enhanced');
  state.execution.snapshot = null; state.execution.dispatches = [];
  state.scenario.services[0].prices['20GP']++;
  assert.throws(() => act(state, 'D', 'DISPATCH', { reference: 'REVIEW-FIRST-DISPATCH' }), /当前运输及接驳条件/);
  assert.equal(state.execution.dispatches.length, 0);
});

test('已出运后不能重新提交原全局解或改柜、改海运的备选', () => {
  let state = dispatched('enhanced');
  state = act(state, 'B', 'SOLVE');
  assert.equal(state.solveResult.plans[2].containers.find(c => c.id === 'C03').serviceId, 'S1');
  for (const index of [0, 1, 2]) assert.throws(() => act(state, 'B', 'SUBMIT_PLAN', { index }), /已出运.*接驳/);
  assert.equal(state.currentPlan.containers.find(c => c.id === 'C03').serviceId, 'S4');
  assert.equal(state.planSequence, 1);
  assert.equal(state.execution.dispatches.length, 1);
});

test('派运门禁独立复检冻结的海运和柜分配，不只依赖提交时的检查', () => {
  const original = dispatched('enhanced');
  for (const change of [
    state => { state.currentPlan.containers.find(c => c.id === 'C03').serviceId = 'S1'; },
    state => { state.currentPlan.containers[0].orderIds.push('E02'); }
  ]) {
    const state = structuredClone(original); change(state);
    assert(dispatchProblems(state).some(p => p.includes('已出运货物')));
    assert.throws(() => act(state, 'D', 'DISPATCH', { reference: 'REVIEW-SECOND-DISPATCH' }), /已出运货物/);
    assert(closeProblems(state).some(p => p.includes('已出运货物')));
  }
});

test('接驳提交与二次派运均复检原锁定计划，不能改写未受影响的海运费用', () => {
  let state = replanned();
  state = act(state, 'B', 'SOLVE');
  const badLock = structuredClone(state); badLock.execution.snapshot.plan.costCents--;
  assert.throws(() => act(badLock, 'B', 'SUBMIT_PLAN'), /原派运计划/);
  assert.throws(() => act(badLock, 'D', 'DISPATCH', { reference: 'REVIEW-BAD-LOCK' }), /原派运计划/);
  const badCharges = structuredClone(state);
  badCharges.currentPlan.containers.find(c => c.id !== badCharges.scenario.replan.affectedContainerId).costCents--;
  assert.throws(() => act(badCharges, 'D', 'DISPATCH', { reference: 'REVIEW-BAD-CHARGES' }), /未受影响的运输/);
});

test('基础合法接驳仍可二次派运并完成17300费用闭单', () => {
  let state = reconciled();
  assert.equal(state.currentPlan.costCents, 1730000);
  assert.equal(state.execution.dispatches.length, 2);
  assert.deepEqual(dispatchProblems(state), []);
  const snapshot = structuredClone(state.execution.snapshot);
  state = act(state, 'D', 'CLOSE');
  assert.equal(stage(state), '已闭单');
  assert.deepEqual(state.execution.snapshot, snapshot);
});

test('已派运接驳方案没有新条件时不能靠重复求解再次派运', () => {
  let state = replanned();
  state = act(state, 'B', 'SOLVE');
  assert.throws(() => act(state, 'B', 'SUBMIT_PLAN'), /已派运.*新条件/);
  assert.equal(state.planSequence, 2);
  assert.equal(state.execution.dispatches.length, 2);
});

test('POD撤回使同柜返空和实际箱费未知，保留旧回执及支付原貌', () => {
  let state = act(reconcile(enhancedDelivered()), 'D', 'CLOSE');
  const container = state.currentPlan.containers.find(c => c.orderIds.includes('E03'));
  const previousReturn = structuredClone(state.execution.returns[container.id]);
  const payment = currentMaterials(state, 'payment')[0].reference;
  state = act(state, 'D', 'WITHDRAW_POD', { orderId: 'E03' });
  assert.equal(receiptValid(state, 'return', state.execution.returns[container.id]), false);
  assert.deepEqual(state.execution.returns[container.id], previousReturn);
  assert.equal(expectedFinance(state).actualBoxCents, null);
  assert.equal(expectedFinance(state).actualCostCents, null);
  assert.equal(validActualApproval(state), false);
  assert(state.packet.records.some(m => m.reference === payment && m.withdrawn));
  assert.throws(() => act(state, 'D', 'CLOSE'), /返空|费用|签收/);
});

test('同柜另一订单的有效POD不能替代缺失订单的签收覆盖', () => {
  const state = reconciled();
  state.execution.pods.L02 = structuredClone(state.execution.pods.L03);
  assert.equal(receiptValid(state, 'return', state.execution.returns.C02), false);
  assert.equal(expectedFinance(state).actualBoxCents, null);
  assert.throws(() => act(state, 'D', 'CLOSE'), /返空|费用/);
});

test('修订POD晚于已返空时间，不能沿用旧返空和零箱费闭单', () => {
  let state = reconciled();
  const previousReturn = structuredClone(state.execution.returns.C02);
  state = revisePod(state, 'L02', '2026-12-01T10:00:00+03:00');
  assert.deepEqual(state.execution.returns.C02, previousReturn);
  assert.match(receiptProblem(state, 'return', previousReturn), /返空早于当前有效签收/);
  assert.equal(receiptValid(state, 'return', previousReturn), false);
  assert.equal(expectedFinance(state).actualBoxCents, null);
  assert.equal(expectedFinance(state).actualCostCents, null);
  assert.equal(stage(state), '待返空');
  assert.throws(() => act(state, 'D', 'LEDGER', { ...state.finance.ledger, boxFeeCents: 0 }), /返空|异常结案/);
  assert.throws(() => act(state, 'D', 'RETURN', previousReturn), /返空早于签收/);
  assert.throws(() => act(state, 'D', 'CLOSE'), /返空|费用/);
});

test('仍早于返空的合法POD修订不误伤旧返空，可重新对账闭单', () => {
  let state = reconciled();
  const previousReturn = structuredClone(state.execution.returns.C02);
  state = revisePod(state, 'L02', '2026-12-01T07:00:00+03:00');
  assert.equal(receiptValid(state, 'return', state.execution.returns.C02), true);
  assert.deepEqual(state.execution.returns.C02, previousReturn);
  assert.equal(expectedFinance(state).actualBoxCents, 0);
  state = act(reconcile(state), 'D', 'CLOSE');
  assert.equal(state.closed, true);
});

test('修订返空使其晚于当前POD后可恢复有效性，按新回执重算实际箱费', () => {
  let state = revisePod(reconciled(), 'L02', '2026-12-01T10:00:00+03:00');
  const oldReturn = state.execution.returns.C02;
  const reference = 'REVIEW-RETURN-C02', returnAt = '2026-12-01T11:00:00+03:00';
  state = act(state, 'teacher', 'ISSUE_RECEIPT', {
    kind: 'return', originalReference: oldReturn.reference, reference, at: returnAt
  });
  state = act(state, 'D', 'RETURN', { ...oldReturn, reference, returnAt, boxFeeCents: undefined });
  assert.equal(receiptValid(state, 'return', state.execution.returns.C02), true);
  assert.equal(expectedFinance(state).actualBoxCents, 18000);
  assert.equal(expectedFinance(state).actualCostCents, 1748000);
  assert(state.packet.records.some(m => m.reference === oldReturn.reference && m.withdrawn));
});
