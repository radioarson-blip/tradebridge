import fs from 'node:fs';
import { createTraining, transition, sampleTasks } from '../src/core/workflow.js';
import { documentExpectations } from '../src/core/documents.js';
import { expectedFinance, financeReferences, financialApprovalProblems, invoiceSeed, usesPayableWorkflow } from '../src/core/finance.js';
import { currentMaterials } from '../src/core/materials.js';
export const scenario = id => JSON.parse(fs.readFileSync(new URL(`../data/${id}.json`, import.meta.url), 'utf8'));
export function act(state, role, type, payload = {}, reason = '依据本轮训练材料核验') {
  return transition(state, { type, payload, reason }, { role, name: `测试岗位${role}` });
}
export function planned(id = 'base') {
  let s = createTraining(scenario(id));
  s = act(s, 'B', 'SOLVE');
  return act(s, 'B', 'SUBMIT_PLAN', { index: 0 });
}
export function documents(s) {
  return act(s, 'C', 'DOCUMENT_REVIEW', { fields: documentExpectations(s).map(r => ({ id: r.id, value: r.expected, evidence: r.evidence, reason: `核对${r.evidence}对应字段`, checked: true })) });
}
export function dispatched(id = 'base', initial = null) {
  let s = initial || planned(id);
  s = act(s, 'A', 'APPROVE', { evidence: s.scenario.commercial.evidenceId });
  s = documents(s);
  const booking = currentMaterials(s, 'booking')[0];
  s = act(s, 'D', 'CARRIER', { reference: booking.reference, evidence: booking.evidenceId });
  for (const c of s.currentPlan.containers) {
    const tally = currentMaterials(s, 'tally', { containerId: c.id })[0];
    s = act(s, 'D', 'LOADING', { ...tally.fields, reference: tally.reference, evidence: tally.evidenceId });
  }
  for (const t of sampleTasks(s)) s = act(s, 'D', 'SAMPLE', { id: t.id, observedContainer: t.label_container, appearance: t.appearance, resolution: t.appearance === '包装破损' ? '换包已确认' : t.label_container !== t.expectedContainer ? '已改柜号' : '正常', correctedContainer: t.expectedContainer, reference: 'TR-REPACK-RELABEL' });
  return act(s, 'D', 'DISPATCH', { reference: 'DISPATCH-P1' });
}
export function replanned() {
  let s = dispatched();
  s = act(s, 'teacher', 'EVENT', { type: 'truck_cancel' });
  s = act(s, 'B', 'SOLVE');
  s = act(s, 'B', 'SUBMIT_PLAN', { index: 0 });
  s = act(s, 'A', 'APPROVE', { evidence: 'M01' });
  s = documents(s);
  const booking = currentMaterials(s, 'booking')[0];
  s = act(s, 'D', 'CARRIER', { reference: booking.reference, evidence: booking.evidenceId });
  return act(s, 'D', 'DISPATCH', { reference: 'DISPATCH-P2' });
}
export function delivered({ missingReturn = false } = {}) {
  let s = replanned();
  s = act(s, 'teacher', 'CLOCK', { at: s.scenario.materials.batchCloseAt });
  for (const pod of currentMaterials(s, 'pod')) {
    for (const row of pod.fields.orders) s = act(s, 'D', 'POD', { ...row, reference: pod.reference });
  }
  for (const ret of currentMaterials(s, 'return')) {
    if (!missingReturn || ret.fields.containerId !== 'C02') s = act(s, 'D', 'RETURN', { ...ret.fields, reference: ret.reference });
  }
  return s;
}
export function reconciled(options) {
  if (options?.missingReturn) return act(reconciled(), 'D', 'WITHDRAW_RETURN', { containerId: 'C02' });
  let s = delivered(options);
  return reconcile(s);
}
export function reconcile(s) {
  if (usesPayableWorkflow(s)) return reconcilePayable(s);
  const f = expectedFinance(s);
  s = act(s, 'D', 'LEDGER', { originalPaidCents: f.originalPaidCents, replacementPaidCents: f.replacementPaidCents, refundReceivedCents: f.confirmedRefundCents, cancellationCents: f.cancellationCents, otherCents: f.otherCents, boxFeeCents: f.actualBoxCents, compensationCents: f.compensationCents, originalReference: 'M11-PAY01', replacementReference: 'M11-PAY02', refundReference: 'REFUND-L01', chargesReference: 'M08/M10/M14' });
  const inv = invoiceSeed(s);
  s = act(s, 'C', 'DISPUTE', { duplicateCents: inv.duplicateCents, evidence: financeReferences(s).dispute });
  s = act(s, 'D', 'INVOICE', { amountCents: inv.correctedCents, reference: 'TR-INV-REV01', evidence: financeReferences(s).correction });
  return act(s, 'C', 'FEE_REVIEW', { evidence: financeReferences(s).review });
}

export function initialInvoiceInput(s) {
  const inv = invoiceSeed(s);
  return { reference: financeReferences(s).initial, evidence: s.scenario.commercial.evidenceId,
    amountCents: inv.totalCents, additionalCents: inv.totalCents - s.baselineApprovedCostCents,
    contributionCents: s.scenario.commercial.salesCents - inv.totalCents,
    decision: financialApprovalProblems(s, inv.totalCents).length ? 'return' : 'review' };
}

export function disputeInput(s) {
  const inv = invoiceSeed(s), seen = new Set();
  const duplicate = inv.lines.find(row => { if (seen.has(row.chargeId)) return true; seen.add(row.chargeId); return false; });
  return { duplicateCents: inv.duplicateCents, reference: financeReferences(s).initial, evidence: financeReferences(s).dispute, chargeId: duplicate?.chargeId || '' };
}

export function actualApprovalInput(s) {
  const amountCents = expectedFinance(s).actualCostCents;
  return { reference: s.finance.invoice.reference, evidence: s.scenario.commercial.evidenceId, amountCents,
    additionalCents: amountCents - s.baselineApprovedCostCents, contributionCents: s.scenario.commercial.salesCents - amountCents };
}

export function paymentInput(s) {
  const proof = currentMaterials(s, 'payment')[0], f = proof.fields;
  return { originalPaidCents: f.originalPaidCents, replacementPaidCents: f.replacementPaidCents, refundReceivedCents: f.refundReceivedCents,
    cancellationCents: f.cancellationCents, otherCents: f.otherCents, boxFeeCents: f.boxFeeCents, compensationCents: f.compensationCents,
    ...f.references, paymentReference: proof.reference };
}

export function reconcilePayable(s) {
  s = act(s, 'A', 'INITIAL_INVOICE_CHECK', initialInvoiceInput(s));
  s = act(s, 'C', 'DISPUTE', disputeInput(s));
  const inv = invoiceSeed(s), refs = financeReferences(s);
  s = act(s, 'D', 'INVOICE', { amountCents: inv.correctedCents, reference: refs.correction, evidence: refs.correction });
  s = act(s, 'C', 'PAYABLE_REVIEW', { amountCents: inv.correctedCents, reference: refs.correction });
  s = act(s, 'A', 'APPROVE_ACTUAL', actualApprovalInput(s));
  s = act(s, 'D', 'LEDGER', paymentInput(s));
  return act(s, 'C', 'FEE_REVIEW', { evidence: financeReferences(s).review });
}

export function enhancedDelivered(input = scenario('enhanced')) {
  let s = createTraining(input);
  s = act(s, 'teacher', 'START_COMPETITION', { participants: { A: '学生甲', B: '学生乙', C: '学生丙', D: '学生丁' } });
  s = act(s, 'B', 'SOLVE'); s = act(s, 'B', 'SUBMIT_PLAN'); s = act(s, 'A', 'APPROVE', { evidence: s.scenario.commercial.evidenceId });
  s = act(s, 'B', 'RECEIVE_EVENT', { id: 'E-EVT-01' }); s = act(s, 'B', 'SOLVE'); s = act(s, 'B', 'SUBMIT_PLAN');
  s = dispatched('enhanced', s);
  s = act(s, 'D', 'ADVANCE_CLOCK', { evidence: `YL-CLOCK-${s.currentPlan.version}` });
  for (const pod of currentMaterials(s, 'pod')) for (const row of pod.fields.orders) s = act(s, 'D', 'POD', { ...row, reference: pod.reference });
  for (const ret of currentMaterials(s, 'return')) s = act(s, 'D', 'RETURN', { ...ret.fields, reference: ret.reference });
  return s;
}
