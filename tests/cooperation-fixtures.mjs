import template from '../data/cooperation.js';
import { clone } from '../src/core/values.js';
import { createCompetition, sampleTasks } from '../src/core/workflow.js';
import { forecastForGroups, operationEstimate, planningBinding } from '../src/core/cooperation.js';
import { financialApprovalProblems } from '../src/core/finance.js';
import { currentMaterials } from '../src/core/materials.js';
import { act, documents, reconcile } from './fixtures.mjs';

export const cooperationScenario = () => clone(template);
export const regroup = () => [
  { type: '40GP', serviceId: 'S2', orderIds: ['E01', 'E02', 'E04'] },
  { type: '20GP', serviceId: 'S3', orderIds: ['E03', 'E08'] },
  { type: '20GP', serviceId: 'S4', orderIds: ['E05', 'E06'] },
  { type: '20GP', serviceId: 'S4', orderIds: ['E07'] }
];
export function accepted(input = cooperationScenario()) {
  let s = createCompetition(input);
  return act(s, 'A', 'ACCEPT_ORDER', { evidence: input.cooperation.intakeReference, orderCount: 8, destination: 'MODJO',
    salesCents: input.commercial.salesCents, costCeilingCents: input.commercial.salesCents - input.commercial.minimumContributionCents,
    authorityCents: input.commercial.additionalAuthorityCents, deadlineAt: input.orders.find(o => o.id === 'E01').deadlineAt });
}
export function originalApproved(input = cooperationScenario()) {
  let s = act(accepted(input), 'B', 'SOLVE');
  s = act(s, 'B', 'SUBMIT_PLAN');
  const c = s.currentPlan.containers[1], box = s.scenario.containers.find(b => b.id === c.type);
  s = act(s, 'D', 'CHECK_INITIAL_LOADING', { containerId: c.id, planVersion: s.currentPlan.version,
    count: c.orderIds.reduce((n, id) => n + s.scenario.orders.find(o => o.id === id).count, 0), grossG: c.grossG, vgmG: c.grossG + box.tareG, evidence: input.cooperation.reservationReference });
  return act(s, 'A', 'APPROVE', { evidence: input.commercial.evidenceId });
}
export function cancelled(input = cooperationScenario()) {
  return act(originalApproved(input), 'B', 'RECEIVE_EVENT', { id: 'E-EVT-01' });
}
export function proposed(input = cooperationScenario(), groups = regroup()) {
  return act(cancelled(input), 'B', 'PROPOSE_PLAN', { groups });
}
export function basis(s = proposed()) {
  return act(s, 'C', 'CHECK_CHANGE_BASIS', { proposalReference: s.cooperation.proposal.reference,
    evidence: s.scenario.cooperation.clauseReference, wholePalletOnly: true, noSplit: true, preparationOnly: true });
}
export function assessed(s = basis(), method = 'parallel') {
  const estimate = operationEstimate(s.scenario, method, s.cooperation.proposal.groups);
  return act(s, 'D', 'ASSESS_OPERATIONS', { ...estimate, proposalReference: s.cooperation.proposal.reference, evidence: s.scenario.cooperation.operationReference });
}
export function commerciallyReviewed(s = assessed()) {
  const amountCents = s.cooperation.proposal.transportPreview.plans[0].costCents + s.cooperation.operations.chargeCents + forecastForGroups(s.scenario, s.cooperation.proposal.groups).cents;
  const issues = financialApprovalProblems(s, amountCents);
  return act(s, 'A', 'REVIEW_PROPOSAL', { proposalReference: s.cooperation.proposal.reference, evidence: s.scenario.commercial.evidenceId,
    amountCents, additionalCents: amountCents - s.baselineApprovedCostCents, contributionCents: s.scenario.commercial.salesCents - amountCents,
    decision: issues.length ? 'return' : s.cooperation.operations.feasible ? 'ready' : 'hold' });
}
export function finalPlan(input = cooperationScenario(), { withNotice = true } = {}) {
  let s = commerciallyReviewed(assessed(basis(proposed(input))));
  s = act(s, 'B', 'SOLVE'); s = act(s, 'B', 'SUBMIT_PLAN');
  if (s.currentPlan.cooperationBinding !== planningBinding(s)) throw new Error('Fixture plan binding mismatch');
  s = act(s, 'A', 'APPROVE', { evidence: s.scenario.commercial.evidenceId });
  if (withNotice) s = act(s, 'A', 'NOTICE', { reference: 'YL-NOTICE-P2-01', content: '方案 P2 四柜排期与对客交付确认通知（不含内部成本）' });
  return s;
}
export function operationComplete(input = cooperationScenario()) {
  let s = documents(finalPlan(input));
  const booking = currentMaterials(s, 'booking')[0];
  s = act(s, 'D', 'CARRIER', { reference: booking.reference, evidence: booking.evidenceId });
  for (const c of s.currentPlan.containers) {
    const proof = currentMaterials(s, 'tally', { containerId: c.id })[0];
    s = act(s, 'D', 'LOADING', { ...proof.fields, reference: proof.reference, evidence: proof.evidenceId });
  }
  for (const t of sampleTasks(s)) {
    const changed = t.label_container !== t.expectedContainer;
    const correction = changed && currentMaterials(s, 'sample_correction', { orderId: t.order })[0];
    s = act(s, 'D', 'SAMPLE', { id: t.id, observedContainer: t.label_container, appearance: t.appearance,
      resolution: changed ? '已改柜号' : '正常', correctedContainer: changed ? t.expectedContainer : '', reference: changed ? correction.reference : t.reference });
  }
  const proof = currentMaterials(s, 'change_operation')[0];
  return act(s, 'D', 'COMPLETE_OPERATIONS', { reference: proof.reference, durationHours: proof.fields.durationHours, chargeCents: proof.fields.chargeCents });
}
export function delivered(input = cooperationScenario()) {
  let s = act(operationComplete(input), 'D', 'DISPATCH', { reference: 'YL-DISPATCH-P2' });
  s = act(s, 'D', 'ADVANCE_CLOCK', { evidence: `YL-CLOCK-${s.currentPlan.version}` });
  for (const proof of currentMaterials(s, 'pod')) for (const row of proof.fields.orders) s = act(s, 'D', 'POD', { ...row, reference: proof.reference });
  for (const proof of currentMaterials(s, 'return')) s = act(s, 'D', 'RETURN', { ...proof.fields, reference: proof.reference });
  return s;
}
export const closed = (input = cooperationScenario()) => act(reconcile(delivered(input)), 'D', 'CLOSE');
