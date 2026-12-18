import test from 'node:test';
import assert from 'node:assert/strict';
import { act, actualApprovalInput, disputeInput, enhancedDelivered, initialInvoiceInput, paymentInput, reconcile, scenario } from './fixtures.mjs';
import { closeProblems, hydrateTraining, stage } from '../src/core/workflow.js';
import { expectedFinance, financeReferences, invoiceSeed, validActualApproval, validPayableReview } from '../src/core/finance.js';
import { currentMaterials } from '../src/core/materials.js';
import { trainingReport } from '../src/core/report.js';

function corrected(s = enhancedDelivered()) {
  s = act(s, 'A', 'INITIAL_INVOICE_CHECK', initialInvoiceInput(s));
  s = act(s, 'C', 'DISPUTE', disputeInput(s));
  const ref = financeReferences(s).correction;
  return act(s, 'D', 'INVOICE', { reference: ref, evidence: ref, amountCents: invoiceSeed(s).correctedCents });
}

function approved(s = corrected()) {
  s = act(s, 'C', 'PAYABLE_REVIEW', { reference: s.finance.invoice.reference, amountCents: expectedFinance(s).actualCostCents });
  return act(s, 'A', 'APPROVE_ACTUAL', actualApprovalInput(s));
}

test('八单主线保持29100/29600规划成本，实际晚返空12小时产生120箱费', () => {
  const s = enhancedDelivered(), f = expectedFinance(s), inv = invoiceSeed(s);
  assert.equal(s.planHistory[0].costCents, 2910000);
  assert.equal(s.currentPlan.costCents, 2960000);
  assert.equal(f.actualBoxCents, 12000); assert.equal(f.actualCostCents, 2972000);
  assert.equal(inv.totalCents, 3002000); assert.equal(inv.duplicateCents, 30000); assert.equal(inv.correctedCents, 2972000);
  const r = s.execution.returns.C02;
  assert.equal((Date.parse(r.returnAt) - Date.parse(r.freeUntilAt)) / 3600000, 12);
  assert.equal(r.dailyFeeCents, 12000);
  assert.equal(stage(s), '初账待商务核查');
  assert.equal(currentMaterials(s, 'corrected_invoice').length, 0);
  assert.equal(currentMaterials(s, 'payment').length, 0);
});

test('A必须独立核30020/4980/920并退回，错误金额或送审判断被阻止', () => {
  const s = enhancedDelivered(), p = initialInvoiceInput(s);
  assert.equal(p.amountCents, 3002000); assert.equal(p.contributionCents, 498000); assert.equal(p.additionalCents, 92000);
  assert.throws(() => act(s, 'A', 'INITIAL_INVOICE_CHECK', { ...p, decision: 'review' }), /须退回/);
  assert.throws(() => act(s, 'A', 'INITIAL_INVOICE_CHECK', { ...p, contributionCents: 500000 }), /贡献核算/);
  assert.throws(() => act(s, 'A', 'INITIAL_INVOICE_CHECK', { ...p, additionalCents: 42000 }), /初批准/);
  assert.throws(() => act(s, 'B', 'INITIAL_INVOICE_CHECK', p), /岗位不能/);
  assert.equal(stage(act(s, 'A', 'INITIAL_INVOICE_CHECK', p)), '初账退回待核查');
});

test('不能跳过A初账核查、C查证或D更正，付款前不签发支付材料', () => {
  let s = enhancedDelivered();
  assert.throws(() => act(s, 'C', 'DISPUTE', disputeInput(s)), /先由跨境商务主管/);
  assert.throws(() => act(s, 'C', 'PAYABLE_REVIEW', { reference: 'FAKE', amountCents: 2972000 }), /先由跨境商务主管|更正账单/);
  assert.throws(() => act(s, 'A', 'APPROVE_ACTUAL', { evidence: 'E-M01' }), /应付复核/);
  assert.throws(() => act(s, 'D', 'LEDGER', { originalPaidCents: 2960000, replacementPaidCents: 0, refundReceivedCents: 0,
    cancellationCents: 0, otherCents: 0, boxFeeCents: 12000, compensationCents: 0, originalReference: 'X', replacementReference: 'X', refundReference: 'X', chargesReference: 'X' }), /先由单证合规专员/);
  s = act(s, 'A', 'INITIAL_INVOICE_CHECK', initialInvoiceInput(s));
  const p = disputeInput(s);
  assert.throws(() => act(s, 'C', 'DISPUTE', { ...p, duplicateCents: 0 }), /识别金额/);
  assert.throws(() => act(s, 'C', 'DISPUTE', { ...p, chargeId: 'C01:transport' }), /收费识别码/);
  const other = currentMaterials(s, 'quote').find(q => q.reference !== p.evidence);
  assert.throws(() => act(s, 'C', 'DISPUTE', { ...p, evidence: other.reference }), /依据错误/);
  s = act(s, 'C', 'DISPUTE', p);
  assert.equal(currentMaterials(s, 'corrected_invoice').length, 1);
  assert.equal(currentMaterials(s, 'payment').length, 0);
  assert.throws(() => act(s, 'C', 'PAYABLE_REVIEW', { reference: financeReferences(s).correction, amountCents: 2972000 }), /先由履约调度专员/);
});

test('C定位报价已含300，独立更正确认保留合法120并保存初账原貌', () => {
  let s = enhancedDelivered();
  const original = structuredClone(currentMaterials(s, 'initial_invoice')[0]);
  s = corrected(s);
  assert.deepEqual(currentMaterials(s, 'initial_invoice')[0], original);
  const proof = currentMaterials(s, 'corrected_invoice')[0];
  assert.equal(proof.fields.totalCents, 2972000); assert.equal(proof.fields.removedCents, 30000);
  assert.equal(proof.fields.lines.find(r => r.chargeId === 'actual:detention').cents, 12000);
  assert.equal(new Set(proof.fields.lines.map(r => r.chargeId)).size, proof.fields.lines.length);
  assert.throws(() => act(s, 'D', 'INVOICE', { reference: proof.reference, evidence: proof.reference, amountCents: 2960000 }), /金额|适用/);
  assert.throws(() => act(s, 'D', 'INVOICE', { reference: 'SIM-BILL-P1-B1-R2', evidence: proof.reference, amountCents: 2972000 }), /凭证编号/);
});

test('C在未付款时核应付，A核620/5280后批准，支付材料才可见', () => {
  let s = corrected();
  assert.equal(s.finance.ledger, null);
  s = act(s, 'C', 'PAYABLE_REVIEW', { reference: s.finance.invoice.reference, amountCents: 2972000 });
  assert(validPayableReview(s)); assert.equal(s.finance.ledger, null);
  const p = actualApprovalInput(s);
  assert.equal(p.additionalCents, 62000); assert.equal(p.contributionCents, 528000);
  assert.throws(() => act(s, 'A', 'APPROVE_ACTUAL', { ...p, additionalCents: 12000 }), /初批准/);
  assert.throws(() => act(s, 'A', 'APPROVE_ACTUAL', { ...p, reference: 'OLD-BILL' }), /审批对象/);
  s = act(s, 'A', 'APPROVE_ACTUAL', p);
  assert(validActualApproval(s)); assert.equal(currentMaterials(s, 'payment').length, 1);
  assert.equal(currentMaterials(s, 'payment')[0].fields.totalCents, 2972000);
});

test('重复300不能付款，合法120不能删除，错对象或杜撰支付凭证被拒绝', () => {
  const s = approved(), p = paymentInput(s);
  assert.throws(() => act(s, 'D', 'LEDGER', { ...p, boxFeeCents: 0 }), /支付回执/);
  assert.throws(() => act(s, 'D', 'LEDGER', { ...p, otherCents: 30000 }), /支付回执/);
  assert.throws(() => act(s, 'D', 'LEDGER', { ...p, paymentReference: 'SIM-PAY-P1-B1' }), /凭证编号/);
  assert.throws(() => act(s, 'D', 'LEDGER', { ...p, chargesReference: 'ANY-NONEMPTY' }), /适用的支付/);
  assert.equal(act(s, 'D', 'LEDGER', p).finance.ledger.boxFeeCents, 12000);
});

test('同金额支付登记不作废A费用批准，重复核销只撤销C终核，不形成审批循环', () => {
  let s = approved(); const approval = structuredClone(s.finance.actualApproval);
  s = act(s, 'D', 'LEDGER', paymentInput(s));
  assert.deepEqual(s.finance.actualApproval, approval); assert(validActualApproval(s));
  s = act(s, 'C', 'FEE_REVIEW', { evidence: financeReferences(s).review }); s = act(s, 'D', 'CLOSE');
  assert.equal(s.closed, true);
  s = act(s, 'D', 'LEDGER', paymentInput(s));
  assert.equal(s.closed, false); assert.equal(s.finance.review, null); assert(validActualApproval(s));
  s = act(s, 'C', 'FEE_REVIEW', { evidence: financeReferences(s).review }); s = act(s, 'D', 'CLOSE');
  assert.equal(stage(s), '已闭单');
});

test('返空或费用依据撤回后，初账、应付、批准及旧支付均失效，旧原貌留在审计材料中', () => {
  let s = approved(); const oldPayment = paymentInput(s), oldBill = s.finance.invoice.reference;
  const ret = structuredClone(s.execution.returns.C02);
  s = act(s, 'D', 'WITHDRAW_RETURN', { containerId: 'C02' });
  assert.equal(s.finance.initialCheck, null); assert.equal(s.finance.payableReview, null);
  assert(!validActualApproval(s)); assert.equal(currentMaterials(s, 'payment').length, 0);
  assert(s.packet.records.some(m => m.reference === oldBill && m.withdrawn));
  assert.throws(() => act(s, 'D', 'CLOSE'), /返空|费用/);
  s = act(s, 'D', 'RETURN', ret); s = approved(corrected(s));
  assert.notEqual(s.finance.invoice.reference, oldBill);
  assert.throws(() => act(s, 'D', 'LEDGER', oldPayment), /凭证编号/);
});

test('重新应付复核暂停支付权限，已有支付材料不能代替新A批准', () => {
  let s = approved(); const oldPayment = paymentInput(s);
  s = act(s, 'C', 'PAYABLE_REVIEW', { reference: s.finance.invoice.reference, amountCents: 2972000 });
  assert.equal(currentMaterials(s, 'payment').length, 0);
  assert.throws(() => act(s, 'D', 'LEDGER', oldPayment), /先由单证合规专员/);
  s = act(s, 'A', 'APPROVE_ACTUAL', actualApprovalInput(s));
  assert.equal(currentMaterials(s, 'payment').length, 1);
});

test('变费率的八单模拟参数重新核算，不硬套120/29720参考值', () => {
  const input = scenario('enhanced'); input.materials.returnTerms.find(t => t.serviceId === 'S3').dailyFees['20GP'] = 15000;
  let s = enhancedDelivered(input);
  assert.equal(expectedFinance(s).actualBoxCents, 15000); assert.equal(invoiceSeed(s).totalCents, 3005000);
  s = reconcile(s); s = act(s, 'D', 'CLOSE');
  assert.equal(s.closed, true); assert.equal(expectedFinance(s).actualCostCents, 2975000);
  assert.equal(s.finance.actualApproval.contributionCents, 525000);
});

test('商务条件允许送审时不强迫表演退回，仍须查证、纠费、批准及核销', () => {
  const input = scenario('enhanced'); input.commercial.minimumContributionCents = 450000;
  let s = enhancedDelivered(input);
  assert.equal(initialInvoiceInput(s).decision, 'review');
  assert.throws(() => act(s, 'A', 'INITIAL_INVOICE_CHECK', { ...initialInvoiceInput(s), decision: 'return' }), /无依据退回/);
  s = reconcile(s); s = act(s, 'D', 'CLOSE');
  assert.equal(s.closed, true); assert.equal(s.finance.initialCheck.decision, 'review');
});

test('闭单报告记录完整跨岗费用链及材料来源，导入存档不能恢复旧执行权限', () => {
  let s = reconcile(enhancedDelivered()); s = act(s, 'D', 'CLOSE');
  const report = trainingReport(s), a = report.audit;
  assert.equal(report.settlement.initialCheck.decision, 'return');
  assert(report.settlement.payableReviewValid && report.settlement.actualApprovalValid);
  assert.equal(report.deliveryStatistics.onTime, 8);
  const sequence = ['INITIAL_INVOICE_CHECK', 'DISPUTE', 'INVOICE', 'PAYABLE_REVIEW', 'APPROVE_ACTUAL', 'LEDGER', 'FEE_REVIEW', 'CLOSE'].map(action => a.findIndex(row => row.action === action));
  assert(sequence.every((n, i) => n >= 0 && (i === 0 || n > sequence[i - 1])));
  assert(report.settlement.evidenceHistory.every(m => m.source === 'simulated'));
  assert.equal(hydrateTraining(s).planStale, true);
  assert(closeProblems(hydrateTraining(s)).length > 0);
});
