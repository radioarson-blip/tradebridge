import { clone } from './values.js';
import { expectedFinance, invoiceSeed, needsManagementEscalation, usesPayableWorkflow, validActualApproval, validEscalation, validPayableReview } from './finance.js';
import { inspectDocuments } from './documents.js';
import { closeProblems, stage, validApproval, validDocumentReview, validNotice } from './workflow.js';
import { arithmeticReference } from './optimizer.js';
import { currentMaterials, lateAcceptanceValid, receiptValid } from './materials.js';
import { scanRejectStats } from './enhancements.js';

export function trainingReport(state) {
  const financials = expectedFinance(state);
  const signed = state.scenario.orders.filter(o => receiptValid(state, 'pod', state.execution.pods[o.id]));
  const late = signed.filter(o => Date.parse(state.execution.pods[o.id].deliveredAt) > Date.parse(o.deadlineAt));
  return {
    title: '豫链山海 · 跨境海陆联运履约报告',
    generatedAt: new Date().toISOString(), source: 'computed', scope: '东非内陆批次（青岛港 → 吉布提港 → 莫焦干港）全链路协同复盘记录',
    scenario: { id: state.scenario.id, name: state.scenario.name, revision: state.revision },
    businessClock: state.clock, status: stage(state),
    orders: clone(state.scenario.orders),
    plan: clone(state.currentPlan), arithmeticReference: state.currentPlan ? arithmeticReference(state.scenario, state.currentPlan) : null, planHistory: clone(state.planHistory),
    approvals: clone(state.approvals), approvalValid: validApproval(state),
    notice: clone(state.notice || null), noticeValid: validNotice(state),
    documents: { version: `D${state.documents.version}`, reviewValid: validDocumentReview(state), fields: inspectDocuments(state) },
    dispatches: clone(state.execution.dispatches), materials: clone(currentMaterials(state)), competition: clone(state.competition), comparison: clone(state.currentPlan?.comparison || null),
    pods: clone(state.execution.pods), returns: clone(state.execution.returns), samples: clone(state.execution.samples), scanStatistics: scanRejectStats(state),
    lateAcceptances: clone(state.execution.lateAcceptances), deliveryStatistics: { total: state.scenario.orders.length, signed: signed.length, onTime: signed.length - late.length, late: late.length, exceptionSettled: late.filter(o => lateAcceptanceValid(state, o.id)).length },
    financials, invoice: invoiceSeed(state),
    settlement: usesPayableWorkflow(state) ? { initialCheck: clone(state.finance.initialCheck), dispute: clone(state.finance.dispute),
      correctedInvoice: clone(state.finance.invoice), payableReview: clone(state.finance.payableReview), payableReviewValid: validPayableReview(state),
      actualApproval: clone(state.finance.actualApproval), actualApprovalValid: validActualApproval(state),
      needsManagementEscalation: needsManagementEscalation(state), escalation: clone(state.finance.escalation || null), escalationValid: validEscalation(state),
      ledger: clone(state.finance.ledger), finalReview: clone(state.finance.review),
      evidenceHistory: clone(state.packet?.records.filter(r => ['initial_invoice', 'corrected_invoice', 'payment'].includes(r.kind)) || []) } : null,
    planningEvents: state.audit.filter(a => ['EVENT', 'RECEIVE_EVENT'].includes(a.action)).length,
    ...(state.cooperation ? { cooperation: clone(state.cooperation) } : {}),
    closeBlockers: closeProblems(state), audit: clone(state.audit)
  };
}
