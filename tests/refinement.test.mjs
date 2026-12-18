import test from 'node:test';
import assert from 'node:assert/strict';
import { act, scenario, planned, dispatched, replanned, reconciled, reconcile, documents } from './fixtures.mjs';
import { createTraining, closeProblems, stage, validApproval } from '../src/core/workflow.js';
import { currentMaterials, receiptValid } from '../src/core/materials.js';
import { documentExpectations } from '../src/core/documents.js';
import { expectedFinance } from '../src/core/finance.js';
import { optimize } from '../src/core/optimizer.js';
import { applyEvent } from '../src/core/events.js';

function receiveAll(s) {
  s = act(s, 'D', 'ADVANCE_CLOCK', { evidence: `YL-CLOCK-${s.currentPlan.version}` });
  for (const m of currentMaterials(s, 'pod')) for (const row of m.fields.orders) s = act(s, 'D', 'POD', { ...row, reference: m.reference });
  for (const m of currentMaterials(s, 'return')) s = act(s, 'D', 'RETURN', { ...m.fields, reference: m.reference });
  return s;
}

test('缺少箱费条款时不生成免费期、费率或返空凭证，不能填零闭单', () => {
  const input = scenario('enhanced'); input.materials.returnTerms = [];
  let s = createTraining(input); s = act(s, 'B', 'SOLVE'); s = act(s, 'B', 'SUBMIT_PLAN');
  s = dispatched('enhanced', s); s = receiveAll(s);
  assert.equal(currentMaterials(s, 'return_terms').length, 0);
  assert.equal(currentMaterials(s, 'return').length, 0);
  assert.equal(expectedFinance(s).actualCostCents, null);
  const c = s.currentPlan.containers[0];
  assert.throws(() => act(s, 'D', 'RETURN', { containerId: c.id, reference: 'FREE-CLAIM', returnAt: s.clock, freeUntilAt: s.clock, dailyFeeCents: 0 }), /箱费条款/);
  assert.throws(() => act(s, 'D', 'CLOSE'));
});

test('免费期、费率和实际箱费都绑定签发条款，手填零或改箱费无效', () => {
  let s = receiveAll(dispatched('enhanced'));
  const c = s.currentPlan.containers[0], r = s.execution.returns[c.id];
  assert.throws(() => act(s, 'D', 'RETURN', { ...r, dailyFeeCents: 0 }), /费率/);
  const forged = structuredClone(s); forged.execution.returns[c.id].boxFeeCents = 1;
  assert.equal(expectedFinance(forged).actualBoxCents, null);
  assert(closeProblems(forged).some(p => p.includes(c.id)));
});

test('有明确零收费依据的模拟条款可以合法核零费率，不一律拒绝零', () => {
  const input = scenario('enhanced');
  for (const t of input.materials.returnTerms) { t.dailyFees = { '20GP': 0, '40GP': 0 }; t.zeroFeeBasis = '模拟承运方书面免收本轮箱使用费'; }
  let s = createTraining(input); s = act(s, 'B', 'SOLVE'); s = act(s, 'B', 'SUBMIT_PLAN');
  s = receiveAll(dispatched('enhanced', s)); s = reconcile(s); s = act(s, 'D', 'CLOSE');
  assert.equal(s.closed, true); assert.equal(expectedFinance(s).actualBoxCents, 0);
});

test('更换承运服务后重新签发该服务条款，不复用原S1免费期', () => {
  let s = planned(); const changed = structuredClone(s.scenario);
  changed.services.find(v => v.id === 'S1').capacity['40GP'] = 0;
  s = act(s, 'B', 'UPDATE_SCENARIO', { scenario: changed }); s = act(s, 'B', 'SOLVE'); s = act(s, 'B', 'SUBMIT_PLAN');
  s = receiveAll(dispatched('base', s));
  const r = s.execution.returns.C02;
  assert.equal(s.currentPlan.containers.find(c => c.id === 'C02').serviceId, 'S3');
  assert.equal(Date.parse(r.freeUntilAt), Date.parse('2026-11-17T09:00:00+03:00'));
  assert.throws(() => act(s, 'D', 'RETURN', { ...r, freeUntilAt: '2026-12-01T09:00:00+03:00' }), /免费期/);
});

test('增强单证逐票逐柜核当前方案，历史纠错不能代替八单审核', () => {
  const s = planned('enhanced'), rules = documentExpectations(s);
  assert.equal(rules.filter(r => r.group.startsWith('order:')).length, 8 * 8);
  assert.equal(rules.filter(r => r.group.startsWith('container:')).length, s.currentPlan.containers.length * 6);
  const fields = rules.map(r => ({ id: r.id, value: r.expected, evidence: r.evidence, checked: true, reason: '对照当前材料核验' }));
  fields.find(f => f.id === 'order:E03:count').value++;
  assert.throws(() => act(s, 'C', 'DOCUMENT_REVIEW', { fields }), /E03.*件数/);
  assert.throws(() => act(s, 'C', 'DOCUMENT_REVIEW', { fields: fields.filter(f => !f.id.startsWith('order:')) }), /全部单证/);
});

test('单证引用旧P版本材料，即使数值正确也不能复核', () => {
  let s = planned('enhanced'); const old = documentExpectations(s).find(r => r.id === 'order:E03:count').evidence;
  s = act(s, 'teacher', 'EVENT', { type: 'capacity_change', serviceId: 'S2', containerType: '20GP', value: 0 });
  s = act(s, 'B', 'SOLVE'); s = act(s, 'B', 'SUBMIT_PLAN');
  const fields = documentExpectations(s).map(r => ({ id: r.id, value: r.expected, evidence: r.evidence, checked: true, reason: '按版本核验' }));
  fields.find(f => f.id === 'order:E03:count').evidence = old;
  assert.throws(() => act(s, 'C', 'DOCUMENT_REVIEW', { fields }), /证据来源/);
});

test('POD与返空凭证不能用于未覆盖的订单或柜，也不能改签收时间', () => {
  let s = dispatched('enhanced'); s = act(s, 'D', 'ADVANCE_CLOCK', { evidence: `YL-CLOCK-${s.currentPlan.version}` });
  const pods = currentMaterials(s, 'pod'), row = pods[1].fields.orders[0];
  assert.throws(() => act(s, 'D', 'POD', { ...row, reference: pods[0].reference }), /覆盖/);
  assert.throws(() => act(s, 'D', 'POD', { ...row, reference: pods[1].reference, deliveredAt: new Date(Date.parse(row.deliveredAt) + 3600000).toISOString() }), /签收时间/);
  s = receiveAll(s);
  const returns = currentMaterials(s, 'return');
  assert.throws(() => act(s, 'D', 'RETURN', { ...returns[1].fields, reference: returns[0].reference }), /覆盖/);
});

test('修订已签发POD后阶段、费用与签收状态同步待核，不能只信旧P版本号', () => {
  let s = reconciled(); const old = s.execution.pods.L01;
  s = act(s, 'teacher', 'ISSUE_RECEIPT', { kind: 'pod', orderId: 'L01', originalReference: old.reference, reference: 'POD-L01-NEW', at: '2026-11-14T10:00:00+03:00' });
  assert.equal(receiptValid(s, 'pod', s.execution.pods.L01), false);
  assert.equal(stage(s), '运输中'); assert.equal(expectedFinance(s).actualCostCents, null);
});

test('迟到POD保留事实，经客户回函、赔付、再审批后可异常闭单', () => {
  let s = reconciled(); const old = s.execution.pods.L01;
  const at = '2026-11-14T10:00:00+03:00';
  s = act(s, 'teacher', 'ISSUE_RECEIPT', { kind: 'pod', orderId: 'L01', originalReference: old.reference, reference: 'POD-L01-LATE', at });
  s = act(s, 'D', 'POD', { ...old, reference: 'POD-L01-LATE', deliveredAt: at });
  assert.equal(expectedFinance(s).actualCostCents, null);
  s = act(s, 'A', 'NOTICE', { reference: 'UNSTRUCTURED-NOTICE', content: '客户接受晚到' });
  assert.throws(() => act(s, 'D', 'CLOSE'), /超期|结案/);
  const letter = currentMaterials(s, 'late_agreement', { orderId: 'L01' })[0];
  s = act(s, 'A', 'ACCEPT_LATE', { orderId: 'L01', reference: letter.reference });
  assert.equal(expectedFinance(s).compensationCents, 10000);
  assert.equal(expectedFinance(s).actualCostCents, 1740000);
  s = reconcile(s); s = act(s, 'A', 'APPROVE_ACTUAL', { evidence: 'M01' }); s = act(s, 'D', 'CLOSE');
  assert.equal(s.closed, true); assert.equal(s.execution.pods.L01.deliveredAt, at);
  assert.equal(s.scenario.orders[0].deadlineAt, '2026-11-14T09:00:00+03:00');
  s = act(s, 'A', 'WITHDRAW_LATE', { orderId: 'L01' });
  assert.equal(s.closed, false); assert.equal(expectedFinance(s).actualCostCents, null);
});

test('超出客户迟到范围、错订单回函不能当作异常结案授权', () => {
  let s = reconciled(), old = s.execution.pods.L01;
  s = act(s, 'teacher', 'ISSUE_RECEIPT', { kind: 'pod', orderId: 'L01', originalReference: old.reference, reference: 'POD-TOO-LATE', at: '2026-11-14T12:00:00+03:00' });
  s = act(s, 'D', 'POD', { ...old, reference: 'POD-TOO-LATE', deliveredAt: '2026-11-14T12:00:00+03:00' });
  const own = currentMaterials(s, 'late_agreement', { orderId: 'L01' })[0];
  assert.throws(() => act(s, 'A', 'ACCEPT_LATE', { orderId: 'L01', reference: own.reference }), /回函范围/);
  const other = currentMaterials(s, 'late_agreement', { orderId: 'L02' })[0];
  assert.throws(() => act(s, 'A', 'ACCEPT_LATE', { orderId: 'L01', reference: other.reference }), /覆盖/);
});

test('核心出运快照锁住箱体、布置、原支出和锁定方案', () => {
  const s = replanned();
  for (const change of [n => { n.containers[1].lengthMm = 1000; }, n => { n.layouts[0].lengthPositions = 1; }, n => { n.replan.lockedPlan.costCents--; }, n => { n.replan.oldPaidCents = 0; }]) {
    const next = structuredClone(s.scenario); change(next);
    assert.throws(() => act(s, 'B', 'UPDATE_SCENARIO', { scenario: next }), /已执行|锁定|原支出/);
  }
  const next = structuredClone(s.scenario); next.replan.options[0].priceCents = 290000;
  assert.equal(act(s, 'B', 'UPDATE_SCENARIO', { scenario: next }).planStale, true);
});

test('局部修复基准也实际求解同一约束，成本与余量对照不是固定答案', () => {
  const first = planned('enhanced');
  const changed = applyEvent(first.scenario, { type: 'capacity_change', serviceId: 'S2', containerType: '20GP', value: 0 }, first.currentPlan);
  const r = optimize(changed, { comparisonPlan: first.currentPlan });
  assert.equal(r.plans[0].costCents, 2960000); assert.equal(r.comparison.baseline.costCents, 3110000);
  assert.equal(r.comparison.savingCents, 150000); assert.equal(r.comparison.baseline.minMarginHours, 3); assert.equal(r.plans[0].minMarginHours, 24);
  assert.equal(r.comparison.baseline.optimality, 'fixed_groups_optimum');
  const repriced = structuredClone(changed); repriced.services.find(v => v.id === 'S5').prices['20GP'] = 910000;
  assert.equal(optimize(repriced, { comparisonPlan: first.currentPlan }).comparison.baseline.costCents, 3120000);
});

test('八单比赛可由四岗位完成箱位异常及全批闭单，不依赖教师台上操作', () => {
  let s = createTraining(scenario('enhanced'));
  s = act(s, 'teacher', 'START_COMPETITION', { participants: { A: '学生甲', B: '学生乙', C: '学生丙', D: '学生丁' } });
  assert.throws(() => act(s, 'teacher', 'CLOCK', { at: s.scenario.materials.batchCloseAt }), /教师只观察/);
  assert.throws(() => act(s, 'B', 'EVENT', { type: 'capacity_change', serviceId: 'S2', containerType: '20GP', value: 0 }), /已发布通知/);
  s = act(s, 'B', 'SOLVE'); s = act(s, 'B', 'SUBMIT_PLAN'); s = act(s, 'A', 'APPROVE', { evidence: 'E-M01' });
  s = act(s, 'B', 'RECEIVE_EVENT', { id: 'E-EVT-01' }); assert.equal(validApproval(s), false);
  assert.throws(() => act(s, 'B', 'RECEIVE_EVENT', { id: 'E-EVT-01' }), /已处理/);
  s = act(s, 'B', 'SOLVE'); s = act(s, 'B', 'SUBMIT_PLAN');
  assert.equal(s.currentPlan.costCents, 2960000); assert.equal(s.currentPlan.comparison.savingCents, 150000);
  s = dispatched('enhanced', s); s = receiveAll(s); s = reconcile(s); s = act(s, 'D', 'CLOSE');
  assert.equal(s.closed, true); assert.equal(Object.keys(s.execution.pods).length, 8); assert.equal(Object.keys(s.execution.returns).length, 4);
  assert(s.audit.filter(a => a.actor === 'teacher').every(a => a.action === 'START_COMPETITION'));
});

test('超权限提价只能接收指定新回函，A不能自己提高授权', () => {
  let s = createTraining(scenario('enhanced'));
  s = act(s, 'teacher', 'START_COMPETITION', { participants: { A: '甲', B: '乙', C: '丙', D: '丁' } });
  for (const event of [null, 'E-EVT-01', 'E-EVT-02']) {
    if (event) s = act(s, 'B', 'RECEIVE_EVENT', { id: event });
    s = act(s, 'B', 'SOLVE'); s = act(s, 'B', 'SUBMIT_PLAN');
    if (event !== 'E-EVT-02') s = act(s, 'A', 'APPROVE', { evidence: 'E-M01' });
  }
  assert.equal(s.currentPlan.costCents, 3100000);
  assert.throws(() => act(s, 'A', 'APPROVE', { evidence: 'E-M01' }), /权限|贡献/);
  s = act(s, 'A', 'RECEIVE_AUTHORIZATION', { id: 'E-M01-R2' });
  assert.equal(s.scenario.commercial.salesCents, 3650000);
  s = act(s, 'B', 'SOLVE'); s = act(s, 'B', 'SUBMIT_PLAN');
  s = act(s, 'A', 'APPROVE', { evidence: 'E-M01-R2' }); assert(validApproval(s));
});
