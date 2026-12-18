import test from 'node:test';
import assert from 'node:assert/strict';
import { accepted, assessed, basis, cancelled, closed, commerciallyReviewed, cooperationScenario, delivered, finalPlan, operationComplete, originalApproved, proposed, regroup } from './cooperation-fixtures.mjs';
import { act, documents, initialInvoiceInput, disputeInput } from './fixtures.mjs';
import { createCompetition, dispatchProblems, sampleTasks, validApproval } from '../src/core/workflow.js';
import { documentExpectations, inspectDocuments } from '../src/core/documents.js';
import { currentMaterials } from '../src/core/materials.js';
import { expectedFinance, invoiceSeed } from '../src/core/finance.js';
import { normalizeGroups, planningBinding } from '../src/core/cooperation.js';
import { optimize } from '../src/core/optimizer.js';
import { trainingReport } from '../src/core/report.js';

test('受理前不能求解，A须独立核成本上限、权限及交期', () => {
  const s = createCompetition(cooperationScenario());
  assert.throws(() => act(s, 'B', 'SOLVE'), /受理/);
  assert.throws(() => act(s, 'B', 'ACCEPT_ORDER'), /岗位不能/);
  const a = accepted();
  assert.equal(a.cooperation.acceptance.costCeilingCents, 3000000);
  assert.throws(() => act(s, 'A', 'ACCEPT_ORDER', { ...a.cooperation.acceptance, costCeilingCents: 3100000 }), /核算错误/);
});

test('原订方案按采购确认核验，D代表柜预验不可省略或挑小柜替代', () => {
  let s = act(accepted(), 'B', 'SOLVE'); s = act(s, 'B', 'SUBMIT_PLAN');
  assert.equal(s.currentPlan.costCents, 2910000);
  assert.throws(() => act(s, 'A', 'APPROVE', { evidence: 'E-M01' }), /代表柜/);
  assert.throws(() => act(s, 'D', 'CHECK_INITIAL_LOADING', { containerId: 'C01' }), /最多/);
  assert.equal(originalApproved().cooperation.initialLoading.count, 16);
});

test('取消通知自动挂起，不能不接通知就走完原订闭环', () => {
  const s = originalApproved();
  assert.equal(validApproval(s), true);
  assert.equal(s.cooperation.pendingNotice, 'E-EVT-01');
  assert(dispatchProblems(s).some(p => /通知/.test(p)));
  assert.throws(() => act(s, 'D', 'DISPATCH', { reference: 'BYPASS' }), /取消通知/);
  assert.equal(cancelled().cooperation.pendingNotice, null);
});

test('未来签收、返空与未批准作业材料不提前暴露', () => {
  let s = act(accepted(), 'B', 'SOLVE'); s = act(s, 'B', 'SUBMIT_PLAN');
  for (const kind of ['pod', 'return', 'booking', 'tally']) assert.equal(currentMaterials(s, kind).length, 0);
  s = finalPlan();
  assert.equal(currentMaterials(s, 'pod').length, 0);
  assert.equal(currentMaterials(s, 'return').length, 0);
  assert.equal(currentMaterials(s, 'change_operation').length, 1);
});

test('手工分柜必须八票齐全且不重复，发布后不能沿用旧C和D意见', () => {
  assert.throws(() => normalizeGroups(cooperationScenario(), [...regroup().slice(0, 3), { ...regroup()[3], orderIds: ['E01'] }]), /全部覆盖/);
  let s = commerciallyReviewed();
  s = act(s, 'B', 'PROPOSE_PLAN', { groups: regroup() });
  assert.equal(s.cooperation.history.length, 1);
  assert.equal(s.cooperation.basis, null);
  assert.equal(s.cooperation.operations, null);
  assert.throws(() => act(s, 'B', 'SOLVE'), /单证合规专员核/);
});

test('采购候选不是正式可执行方案，C作业预核必须有原始条款', () => {
  const s = proposed();
  assert.equal(s.cooperation.proposal.transportPreview.plans[0].costCents, 2960000);
  assert.throws(() => act(s, 'B', 'SUBMIT_PLAN'), /精确求解/);
  assert.throws(() => act(s, 'D', 'ASSESS_OPERATIONS', {}), /候选|C核/);
  assert.throws(() => act(s, 'C', 'CHECK_CHANGE_BASIS', { proposalReference: s.cooperation.proposal.reference, evidence: 'FAKE', wholePalletOnly: true, noSplit: true, preparationOnly: true }), /原始作业条件/);
});

test('顺序11小时赶不上9小时窗口，不能把耗时直接手填7', () => {
  const s = assessed(basis(), 'sequential');
  assert.equal(s.cooperation.operations.durationHours, 11);
  assert.equal(s.cooperation.operations.marginHours, -2);
  assert.equal(commerciallyReviewed(s).cooperation.commercialReview.decision, 'hold');
  assert.throws(() => act(s, 'B', 'SOLVE'), /赶不上截港/);
  assert.throws(() => act(basis(), 'D', 'ASSESS_OPERATIONS', { proposalReference: s.cooperation.proposal.reference, evidence: 'YL-OPS-01', method: 'sequential', durationHours: 7, chargeCents: 0 }), /核算错误/);
});

test('并行7小时与200班组费须一起核，A将120预算预留纳入权限判断', () => {
  const s = commerciallyReviewed();
  assert.equal(s.cooperation.operations.durationHours, 7);
  assert.equal(s.cooperation.operations.marginHours, 2);
  assert.equal(s.cooperation.commercialReview.amountCents, 2992000);
  assert.equal(s.cooperation.commercialReview.additionalCents, 82000);
  assert.equal(s.cooperation.commercialReview.contributionCents, 508000);
  assert.throws(() => act(assessed(), 'A', 'REVIEW_PROPOSAL', { ...s.cooperation.commercialReview, proposalReference: s.cooperation.proposal.reference, amountCents: 2960000 }), /核算错误/);
  const p = finalPlan().currentPlan;
  assert.equal(p.transportCostCents, 2960000);
  assert.equal(p.operationCents, 20000);
  assert.equal(p.costCents, 2992000);
});

test('不改柜换S5虽然能运，但31100必须由A退回，不能另成成功结局', () => {
  const input = cooperationScenario(), groups = structuredClone(input.cooperation.initialGroups); groups[0].serviceId = 'S5';
  const s = commerciallyReviewed(assessed(basis(proposed(input, groups)), 'unchanged'));
  assert.equal(s.cooperation.commercialReview.amountCents, 3110000);
  assert.equal(s.cooperation.commercialReview.decision, 'return');
  assert.throws(() => act(s, 'B', 'SOLVE'), /跨境商务主管核/);
});

test('候选与正式方案绑定，只有一个原数据预算可行的重组，未硬编码订单答案', () => {
  const s = cancelled(), candidates = optimize(s.scenario, { alternatives: 12 }).plans;
  assert.equal(candidates[0].costCents, 2960000);
  assert(candidates.slice(1).every(p => p.costCents > 3000000));
  const p = finalPlan();
  assert.equal(p.currentPlan.cooperationBinding, planningBinding(p));
});

test('只核当前89项，P1草稿留住旧箱型与柜位，换柜后原样箱标签不自动变正确', () => {
  const s = finalPlan();
  assert.equal(documentExpectations(s).length, 89);
  assert(!documentExpectations(s).some(r => r.group === 'historical'));
  assert(inspectDocuments(s).some(r => r.id === 'container:C02:type' && !r.matches));
  const changed = sampleTasks(s).filter(t => t.label_container !== t.expectedContainer);
  assert.deepEqual(changed.map(t => t.order), ['E02', 'E04']);
  assert(changed.every(t => t.label_container === 'C02' && t.expectedContainer === 'C01'));
  assert.equal(currentMaterials(s, 'sample_correction').length, 0);
});

test('C签发更正标签后D须引用本件当前凭证，非空假编号不算整改完成', () => {
  let s = documents(finalPlan());
  assert.equal(currentMaterials(s, 'sample_correction').length, 2);
  const task = sampleTasks(s).find(t => t.order === 'E02');
  assert.throws(() => act(s, 'D', 'SAMPLE', { id: task.id, observedContainer: 'C02', appearance: '完好', resolution: '已改柜号', correctedContainer: 'C01', reference: 'MADE-UP' }), /凭证编号/);
  const proof = currentMaterials(s, 'sample_correction', { orderId: 'E04' })[0];
  assert.throws(() => act(s, 'D', 'SAMPLE', { id: task.id, observedContainer: 'C02', appearance: '完好', resolution: '已改柜号', correctedContainer: 'C01', reference: proof.reference }), /凭证编号/);
});

test('当前班组费作业未核或填零，不得派运或形成实际费用', () => {
  const s = documents(finalPlan());
  assert(dispatchProblems(s).some(p => /换柜作业/.test(p)));
  assert.equal(expectedFinance(s).actualOperationCents, null);
  assert.throws(() => act(s, 'D', 'COMPLETE_OPERATIONS', { reference: 'YL-OP-P2', durationHours: 7, chargeCents: 0 }), /理货|货件|样箱/);
  assert.deepEqual(dispatchProblems(operationComplete()), []);
});

test('运输29600、实际作业200和箱费120只计一次，重复300单独撤销', () => {
  const s = delivered(), f = expectedFinance(s), invoice = invoiceSeed(s);
  assert.equal(f.originalPaidCents, 2960000);
  assert.equal(f.otherCents, 20000);
  assert.equal(f.actualBoxCents, 12000);
  assert.equal(f.actualCostCents, 2992000);
  assert.equal(invoice.totalCents, 3022000);
  assert.equal(invoice.duplicateCents, 30000);
  const checked = act(s, 'A', 'INITIAL_INVOICE_CHECK', initialInvoiceInput(s));
  assert.throws(() => act(checked, 'C', 'DISPUTE', { ...disputeInput(checked), duplicateCents: 62000 }), /识别金额/);
});

test('四岗端到端闭单为29920/5080，完整审计保留跨岗依据，无教师代操作', () => {
  const s = closed(), r = trainingReport(s);
  assert.equal(r.status, '已闭单');
  assert.equal(r.financials.actualCostCents, 2992000);
  assert.equal(r.financials.contributionCents, 508000);
  assert.equal(r.documents.fields.length, 89);
  assert.equal(Object.keys(r.pods).length, 8);
  assert.equal(Object.keys(r.returns).length, 4);
  assert(r.audit.every(a => ['A', 'B', 'C', 'D'].includes(a.actor)));
  assert.deepEqual(r.closeBlockers, []);
});

test('改变模拟班组报价与日费率后重新算预算和结算，不写死29920', () => {
  const input = cooperationScenario(); input.cooperation.operationPolicy.parallelChargeCents = 25000;
  input.materials.returnTerms.find(t => t.serviceId === 'S3').dailyFees['20GP'] = 13000;
  const s = closed(input);
  assert.equal(s.currentPlan.costCents, 2998000);
  assert.equal(expectedFinance(s).actualCostCents, 2998000);
  assert.equal(invoiceSeed(s).totalCents, 3028000);
});

test('B未发布分柜草稿可保存和恢复，但不改变已发布意见或产生放行权', () => {
  const s = act(cancelled(), 'B', 'SAVE_PROPOSAL_DRAFT', { groups: [{ type: '', serviceId: '', orderIds: ['E01'] }, ...Array.from({ length: 3 }, () => ({ type: '', serviceId: '', orderIds: [] }))] });
  assert.equal(s.cooperation.proposalDraft.groups[0].orderIds[0], 'E01');
  assert.equal(s.cooperation.proposal, null);
  assert.throws(() => act(s, 'C', 'SAVE_PROPOSAL_DRAFT', { groups: regroup() }), /岗位不能/);
});

test('草稿审计只记录本次对象，不反复复制全部候选和历史挤爆本地存储', () => {
  let s = commerciallyReviewed();
  for (let i = 0; i < 30; i++) s = act(s, 'B', 'SAVE_PROPOSAL_DRAFT', { groups: regroup(), note: `revision ${i}` });
  assert(Buffer.byteLength(JSON.stringify(s)) < 1000000);
  assert.equal(s.audit.at(-1).change.after.note, 'revision 29');
  assert(!('transportPreview' in s.audit.at(-1).change.after));
});

test('手工选择的柜位不会被求解器按订单顺序悄悄重编号', () => {
  const groups = regroup(), reordered = [groups[3], groups[0], groups[2], groups[1]];
  let s = commerciallyReviewed(assessed(basis(proposed(cooperationScenario(), reordered))));
  s = act(s, 'B', 'SOLVE'); s = act(s, 'B', 'SUBMIT_PLAN');
  assert.equal(s.currentPlan.containers.find(c => c.orderIds.includes('E01')).id, 'C02');
  assert.equal(s.currentPlan.containers.find(c => c.orderIds.includes('E03')).id, 'C04');
  assert.equal(s.currentPlan.costCents, 2992000);
  assert.deepEqual(s.cooperation.proposal.groups.map(g => g.orderIds), reordered.map(g => g.orderIds));
});
