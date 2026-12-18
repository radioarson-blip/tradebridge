import test from 'node:test';
import assert from 'node:assert/strict';
import packageInfo from '../package.json' with { type: 'json' };
import { act, actualApprovalInput, disputeInput, documents, initialInvoiceInput, paymentInput, reconcile, scenario } from './fixtures.mjs';
import { createCompetition, createTraining, closeProblems, dispatchProblems, sampleTasks, stage, validApproval, validDocumentReview } from '../src/core/workflow.js';
import { expectedFinance, financeReferences, invoiceSeed, validActualApproval } from '../src/core/finance.js';
import { currentMaterials, receiptValid } from '../src/core/materials.js';
import { trainingReport } from '../src/core/report.js';

function planned() {
  let state = createCompetition(scenario('enhanced'));
  state = act(state, 'B', 'SOLVE');
  return act(state, 'B', 'SUBMIT_PLAN');
}

function regrouped() {
  let state = act(planned(), 'A', 'APPROVE', { evidence: 'E-M01' });
  state = act(state, 'B', 'RECEIVE_EVENT', { id: 'E-EVT-01' });
  state = act(state, 'B', 'SOLVE');
  return act(state, 'B', 'SUBMIT_PLAN');
}

function checkedForDispatch() {
  let state = act(regrouped(), 'A', 'APPROVE', { evidence: 'E-M01' });
  state = documents(state);
  const booking = currentMaterials(state, 'booking')[0];
  state = act(state, 'D', 'CARRIER', { reference: booking.reference, evidence: booking.evidenceId });
  for (const container of state.currentPlan.containers) {
    const tally = currentMaterials(state, 'tally', { containerId: container.id })[0];
    state = act(state, 'D', 'LOADING', { ...tally.fields, reference: tally.reference, evidence: tally.evidenceId });
  }
  for (const sample of sampleTasks(state)) {
    state = act(state, 'D', 'SAMPLE', { id: sample.id, observedContainer: sample.label_container,
      appearance: sample.appearance, resolution: sample.appearance === '包装破损' ? '换包已确认' :
        sample.label_container !== sample.expectedContainer ? '已改柜号' : '正常',
      correctedContainer: sample.expectedContainer, reference: 'COMPETITION-SAMPLE-CHECK' });
  }
  return state;
}

function dispatched() {
  return act(checkedForDispatch(), 'D', 'DISPATCH', { reference: 'COMPETITION-DISPATCH-P2' });
}

function delivered() {
  let state = dispatched();
  state = act(state, 'D', 'ADVANCE_CLOCK', { evidence: `YL-CLOCK-${state.currentPlan.version}` });
  for (const pod of currentMaterials(state, 'pod')) {
    for (const row of pod.fields.orders) state = act(state, 'D', 'POD', { ...row, reference: pod.reference });
  }
  for (const receipt of currentMaterials(state, 'return')) {
    state = act(state, 'D', 'RETURN', { ...receipt.fields, reference: receipt.reference });
  }
  return state;
}

function payableReviewed() {
  let state = delivered();
  state = act(state, 'A', 'INITIAL_INVOICE_CHECK', initialInvoiceInput(state));
  state = act(state, 'C', 'DISPUTE', disputeInput(state));
  const invoice = invoiceSeed(state), references = financeReferences(state);
  state = act(state, 'D', 'INVOICE', { amountCents: invoice.correctedCents,
    reference: references.correction, evidence: references.correction });
  return act(state, 'C', 'PAYABLE_REVIEW', { amountCents: invoice.correctedCents, reference: references.correction });
}

test('比赛任务直接启用八单四岗，不生成队员姓名或教师操作', () => {
  const input = scenario('enhanced'), state = createCompetition(input);
  assert.equal(state.appVersion, packageInfo.version);
  assert.equal(state.scenario.id, 'enhanced');
  assert.equal(state.scenario.orders.length, 8);
  assert.equal(state.competition.profile, 'competition');
  assert.equal(state.competition.active, true);
  assert.deepEqual(state.competition.participants, { A: '', B: '', C: '', D: '' });
  assert.deepEqual(state.competition.receivedEvents, []);
  assert.deepEqual(state.competition.receivedAuthorizations, []);
  assert.deepEqual(state.audit, []);
  assert.equal(stage(state), '待规划');
  assert.notEqual(state.scenario, input);
  assert.equal(createTraining(input).competition, null);
});

test('基础任务和非八单数据不能成为比赛任务', () => {
  assert.throws(() => createCompetition(scenario('base')), /八票集拼业务批次/);
  const incomplete = scenario('enhanced'); incomplete.orders.pop();
  assert.throws(() => createCompetition(incomplete), /八票集拼业务批次/);
});

test('比赛版所有业务都拒绝教师或未知岗位', () => {
  const state = createCompetition(scenario('enhanced'));
  for (const role of ['teacher', 'admin', '']) {
    for (const type of ['SOLVE', 'END_COMPETITION', 'CLOCK', 'WITHDRAW_POD']) {
      assert.throws(() => act(state, role, type), /已授权的业务岗位/);
    }
  }
  assert.equal(state.competition.active, true);
  assert.deepEqual(state.audit, []);
});

test('比赛版无法通过教学命令开关、任改数据或注入凭证', () => {
  const state = createCompetition(scenario('enhanced'));
  for (const type of ['START_COMPETITION', 'END_COMPETITION', 'UPDATE_SCENARIO', 'EVENT',
    'DOCUMENT_ERROR', 'SAMPLE_ERROR', 'ISSUE_RECEIPT', 'CLOCK']) {
    for (const role of ['A', 'B', 'C', 'D']) {
      assert.throws(() => act(state, role, type, { scenario: scenario('base') }), /不支持非业务指令/);
    }
  }
  assert.equal(state.scenario.id, 'enhanced');
  assert.equal(state.revision, 1);
});

test('比赛控制被关闭时拒绝后续业务，不落回教学模式', () => {
  const state = createCompetition(scenario('enhanced')); state.competition.active = false;
  assert.throws(() => act(state, 'B', 'SOLVE'), /不可关闭权限控制/);
  assert.throws(() => act(state, 'A', 'END_COMPETITION'), /不可关闭权限控制/);
  assert.equal(state.solveResult, null);
});

test('四岗权限仍独立，未求解、批准或全批复核不能跳步派运', () => {
  const state = createCompetition(scenario('enhanced'));
  assert.throws(() => act(state, 'A', 'SOLVE'), /岗位不能/);
  assert.throws(() => act(state, 'B', 'SUBMIT_PLAN'), /精确求解/);
  const plan = planned();
  assert.throws(() => act(plan, 'B', 'APPROVE', { evidence: 'E-M01' }), /岗位不能/);
  assert.throws(() => act(plan, 'A', 'DOCUMENT_REVIEW'), /岗位不能/);
  assert.throws(() => act(plan, 'C', 'DISPATCH'), /岗位不能/);
  assert.throws(() => act(plan, 'D', 'DISPATCH', { reference: 'COMPETITION-EARLY' }), /商务主管审批|单证合规专员复核/);
});

test('箱位通知必须在当前方案批准后接收，旧批准自动失效且通知不能重复', () => {
  let state = planned();
  assert.equal(state.currentPlan.costCents, 2910000);
  assert.throws(() => act(state, 'B', 'RECEIVE_EVENT', { id: 'E-EVT-01' }), /当前方案批准/);
  state = act(state, 'A', 'APPROVE', { evidence: 'E-M01' });
  state = act(state, 'B', 'RECEIVE_EVENT', { id: 'E-EVT-01' });
  assert.equal(validApproval(state), false);
  assert.equal(state.planStale, true);
  assert.equal(state.solveResult, null);
  assert.throws(() => act(state, 'B', 'RECEIVE_EVENT', { id: 'E-EVT-01' }), /已处理/);
  assert.throws(() => act(state, 'A', 'RECEIVE_AUTHORIZATION', { id: 'E-M01-R2' }), /回函不适用/);
});

test('重规划保留旧版本并产生实际计算的29600和1500比较差额', () => {
  const state = regrouped();
  assert.equal(state.currentPlan.version, 'P2');
  assert.equal(state.currentPlan.costCents, 2960000);
  assert.equal(state.currentPlan.comparison.savingCents, 150000);
  assert.deepEqual(state.planHistory.map(plan => plan.costCents), [2910000, 2960000]);
  assert.equal(validApproval(state), false);
  assert.equal(validDocumentReview(state), false);
  assert(state.audit.every(record => ['A', 'B', 'C', 'D'].includes(record.actor)));
  assert(state.audit.every(record => record.operator === `${record.actor}岗`));
});

test('撤回C复核会使派运立即被阻断，不能靠旧材料绕过', () => {
  const state = act(checkedForDispatch(), 'C', 'WITHDRAW_DOCUMENT');
  assert.equal(validDocumentReview(state), false);
  assert(dispatchProblems(state).some(problem => problem.includes('单证合规专员复核')));
  assert.throws(() => act(state, 'D', 'DISPATCH', { reference: 'COMPETITION-NO-CHECK' }), /单证合规专员复核/);
});

test('样箱或理货记录缺失会阻止派运', () => {
  const checked = checkedForDispatch();
  const withoutSample = structuredClone(checked);
  delete withoutSample.execution.samples[sampleTasks(checked)[0].id];
  assert.throws(() => act(withoutSample, 'D', 'DISPATCH', { reference: 'COMPETITION-NO-SAMPLE' }), /出运货件未核验/);
  const withoutTally = structuredClone(checked);
  delete withoutTally.execution.loading[checked.currentPlan.containers[0].id];
  assert.throws(() => act(withoutTally, 'D', 'DISPATCH', { reference: 'COMPETITION-NO-TALLY' }), /理货与计量/);
});

test('已出运不得重复派运或再次提交改柜海运方案', () => {
  let state = dispatched();
  assert.throws(() => act(state, 'D', 'DISPATCH', { reference: 'COMPETITION-DUPLICATE' }), /不重复执行/);
  state = act(state, 'B', 'SOLVE');
  assert.throws(() => act(state, 'B', 'SUBMIT_PLAN'), /已出运.*接驳/);
  assert.equal(state.execution.dispatches.length, 1);
  assert.equal(state.planSequence, 2);
});

test('D节点推进要求当前派运和本版本凭证', () => {
  assert.throws(() => act(regrouped(), 'D', 'ADVANCE_CLOCK', { evidence: 'YL-CLOCK-P2' }), /当前版本派运/);
  const state = dispatched();
  assert.throws(() => act(state, 'D', 'ADVANCE_CLOCK', { evidence: 'YL-CLOCK-P1' }), /当前批次业务回执/);
  const advanced = act(state, 'D', 'ADVANCE_CLOCK', { evidence: 'YL-CLOCK-P2' });
  assert.equal(Date.parse(advanced.clock), Date.parse(advanced.packet.closeAt));
});

test('缺本柜全票POD或返空早于签收都不能核返空', () => {
  let state = dispatched();
  state = act(state, 'D', 'ADVANCE_CLOCK', { evidence: 'YL-CLOCK-P2' });
  const receipt = currentMaterials(state, 'return')[0];
  assert.throws(() => act(state, 'D', 'RETURN', { ...receipt.fields, reference: receipt.reference }), /当前有效POD|签收/);
  for (const pod of currentMaterials(state, 'pod')) {
    for (const row of pod.fields.orders) state = act(state, 'D', 'POD', { ...row, reference: pod.reference });
  }
  const lastSignedAt = Math.max(...state.currentPlan.containers.find(container => container.id === receipt.fields.containerId)
    .orderIds.map(id => Date.parse(state.execution.pods[id].deliveredAt)));
  assert.throws(() => act(state, 'D', 'RETURN', { ...receipt.fields, reference: receipt.reference,
    returnAt: new Date(lastSignedAt - 1000).toISOString() }), /返空早于签收|回执/);
});

test('应付未经A批准不得登记支付，当前批准后支付只重置最终核销', () => {
  let state = payableReviewed();
  assert.equal(validActualApproval(state), false);
  assert.equal(currentMaterials(state, 'payment').length, 0);
  const approved = act(state, 'A', 'APPROVE_ACTUAL', actualApprovalInput(state));
  const payment = paymentInput(approved);
  assert.throws(() => act(state, 'D', 'LEDGER', payment), /先由单证合规专员确认应付费用、跨境商务主管批准/);
  state = act(approved, 'D', 'LEDGER', payment);
  assert.equal(validActualApproval(state), true);
  assert.equal(state.finance.review, null);
  assert.throws(() => act(state, 'D', 'CLOSE'), /最终复核/);
});

test('重复300与合法箱费120分开处理，不能删合法费用或支付重复项', () => {
  let state = delivered();
  const invoice = invoiceSeed(state);
  assert.equal(invoice.totalCents, 3002000);
  assert.equal(invoice.duplicateCents, 30000);
  assert.equal(expectedFinance(state).actualBoxCents, 12000);
  state = act(state, 'A', 'INITIAL_INVOICE_CHECK', initialInvoiceInput(state));
  state = act(state, 'C', 'DISPUTE', disputeInput(state));
  const references = financeReferences(state);
  for (const amountCents of [invoice.totalCents, invoice.correctedCents - 12000]) {
    assert.throws(() => act(state, 'D', 'INVOICE', { amountCents, reference: references.correction,
      evidence: references.correction }), /更正|金额|重复/);
  }
});

test('比赛八单四岗完整费用闭环无教师，最终29720、贡献5280', () => {
  const state = act(reconcile(delivered()), 'D', 'CLOSE');
  assert.equal(stage(state), '已闭单');
  assert.deepEqual(closeProblems(state), []);
  assert.equal(Object.keys(state.execution.pods).length, 8);
  assert.equal(Object.keys(state.execution.returns).length, 4);
  assert.equal(state.finance.initialCheck.decision, 'return');
  assert.equal(expectedFinance(state).actualCostCents, 2972000);
  assert.equal(expectedFinance(state).contributionCents, 528000);
  assert(state.audit.every(record => ['A', 'B', 'C', 'D'].includes(record.actor)));
  const actions = ['INITIAL_INVOICE_CHECK', 'DISPUTE', 'INVOICE', 'PAYABLE_REVIEW',
    'APPROVE_ACTUAL', 'LEDGER', 'FEE_REVIEW', 'CLOSE'];
  const sequence = actions.map(action => state.audit.find(record => record.action === action).sequence);
  assert(sequence.every((value, index) => index === 0 || sequence[index - 1] < value));
  const report = trainingReport(state);
  assert.match(report.scope, /莫焦干港/);
  assert.deepEqual(report.competition.participants, { A: '', B: '', C: '', D: '' });
  assert.equal(report.status, '已闭单');
  assert.equal(report.deliveryStatistics.onTime, 8);
});

test('闭单后撤回POD仍使同柜返空与费用失效，不隐藏旧业务凭证', () => {
  let state = act(reconcile(delivered()), 'D', 'CLOSE');
  const container = state.currentPlan.containers.find(item => item.orderIds.includes('E03'));
  const receipt = structuredClone(state.execution.returns[container.id]);
  state = act(state, 'D', 'WITHDRAW_POD', { orderId: 'E03' });
  assert.equal(receiptValid(state, 'return', state.execution.returns[container.id]), false);
  assert.deepEqual(state.execution.returns[container.id], receipt);
  assert.equal(expectedFinance(state).actualCostCents, null);
  assert.equal(validActualApproval(state), false);
  assert.equal(state.closed, false);
  assert.throws(() => act(state, 'D', 'CLOSE'), /签收|返空|费用/);
});
