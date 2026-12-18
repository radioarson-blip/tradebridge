import template from '../../data/cooperation.js';
import { clone } from './values.js';
import { closeProblems, createCompetition, recordFailure, sampleTasks, stage, transition } from './workflow.js';
import { documentExpectations } from './documents.js';
import { forecastForGroups, operationEstimate } from './cooperation.js';
import { expectedFinance, financeReferences, financialApprovalProblems, invoiceSeed } from './finance.js';
import { currentMaterials } from './materials.js';
import { FIXED_BATCH_ID, sampleBarcode } from './enhancements.js';

const ROLE_NAMES = { A: '跨境商务主管', B: '联运规划专员', C: '单证合规专员', D: '履约调度专员' };

export function standardCompletedState({ batchId = FIXED_BATCH_ID, previousVersion = 0, participants } = {}) {
  let state = createCompetition(template);
  state.competition.instanceId = batchId;
  if (participants) state.competition.participants = clone(participants);
  const apply = (role, type, payload = {}, reason = '按标准业务流程核验完成') => {
    state = transition(state, { type, payload, reason }, { role, name: ROLE_NAMES[role] || `${role}岗` });
  };
  const commercial = state.scenario.commercial;
  const policy = state.scenario.cooperation;
  apply('A', 'ACCEPT_ORDER', { evidence: policy.intakeReference, orderCount: 8, destination: 'MODJO',
    salesCents: commercial.salesCents, costCeilingCents: commercial.salesCents - commercial.minimumContributionCents,
    authorityCents: commercial.additionalAuthorityCents, deadlineAt: state.scenario.orders.find(o => o.id === 'E01').deadlineAt },
    '核8票莫焦东三区，锁30000上限受理');
  apply('B', 'SOLVE', {}, '精确求解四柜原订方案');
  apply('B', 'SUBMIT_PLAN', {}, '比选五船司保急件合规，交P1');
  const representative = state.currentPlan.containers[1];
  const box = state.scenario.containers.find(b => b.id === representative.type);
  apply('D', 'CHECK_INITIAL_LOADING', { containerId: representative.id, planVersion: state.currentPlan.version,
    count: representative.orderIds.reduce((n, id) => n + state.scenario.orders.find(o => o.id === id).count, 0),
    grossG: representative.grossG, vgmG: representative.grossG + box.tareG, evidence: policy.reservationReference },
    'C02计16托VGM24280合规通过');
  apply('A', 'APPROVE', { evidence: commercial.evidenceId }, '核E-M01授权，P1采购29100准批');
  apply('B', 'RECEIVE_EVENT', { id: 'E-EVT-01' }, 'S2小柜取消大柜可用，转重组');

  const propose = (groups, note, basisReason) => {
    apply('B', 'PROPOSE_PLAN', { groups }, note);
    apply('C', 'CHECK_CHANGE_BASIS', { proposalReference: state.cooperation.proposal.reference,
      evidence: policy.clauseReference, wholePalletOnly: true, noSplit: true, preparationOnly: true }, basisReason);
  };
  const assess = (method, opReason, comReason) => {
    apply('D', 'ASSESS_OPERATIONS', { ...operationEstimate(state.scenario, method, state.cooperation.proposal.groups),
      proposalReference: state.cooperation.proposal.reference, evidence: policy.operationReference }, opReason);
    const amountCents = state.cooperation.proposal.transportPreview.plans[0].costCents +
      state.cooperation.operations.chargeCents + forecastForGroups(state.scenario, state.cooperation.proposal.groups).cents;
    apply('A', 'REVIEW_PROPOSAL', { proposalReference: state.cooperation.proposal.reference, evidence: commercial.evidenceId,
      amountCents, additionalCents: amountCents - state.baselineApprovedCostCents, contributionCents: commercial.salesCents - amountCents,
      decision: financialApprovalProblems(state, amountCents).length ? 'return' : state.cooperation.operations.feasible ? 'ready' : 'hold' }, comReason);
  };
  const local = clone(policy.initialGroups);
  local[0].serviceId = 'S5';
  propose(local, '原分柜E01单换S5作备选核验', '核条款未改分柜无拆托，通过');
  assess('unchanged', '未改柜耗时0，S5余量仅3h', 'S5追加2000超权破底线，退回重组');
  propose([
    { type: '40GP', serviceId: 'S2', orderIds: ['E01', 'E02', 'E04'] },
    { type: '20GP', serviceId: 'S3', orderIds: ['E03', 'E08'] },
    { type: '20GP', serviceId: 'S4', orderIds: ['E05', 'E06'] },
    { type: '20GP', serviceId: 'S4', orderIds: ['E07'] }
  ], 'C01换S2大柜合装，C02缩S3小柜', '核条款锁整托不拆托隔离，通过');
  assess('sequential', '串行11h超9h截港窗，不可行', '预算达标但串行11h超窗，待压时');
  assess('parallel', '整托并行7h满足9h截港窗，增费200', '全口径29920、追加820达标，送审');
  apply('B', 'SOLVE', {}, '核算重组正式方案P2');
  apply('B', 'SUBMIT_PLAN', {}, '三岗核通29920并行7h，交P2');
  apply('A', 'APPROVE', { evidence: commercial.evidenceId }, '核E-M01授权，P2预算29920准批');
  apply('A', 'NOTICE', { reference: 'YL-NOTICE-P2-01', content: '方案 P2 四柜排期与对客交付确认通知' }, '登记P2客户履约通知');
  apply('C', 'DOCUMENT_PREFLIGHT', { group: 'all', provider: 'rules' }, '提取P2源凭证并定位差异');
  apply('C', 'DOCUMENT_REVIEW', { fields: documentExpectations(state).map(r => ({ id: r.id, value: r.expected,
    evidence: r.evidence, reason: '已核源凭证并修订一致', checked: true })) }, '13组89项单证核源一致，提交复核');
  const booking = currentMaterials(state, 'booking')[0];
  apply('D', 'CARRIER', { reference: booking.reference, evidence: booking.evidenceId }, '核验E-M09承运订舱回执');
  for (const container of state.currentPlan.containers) {
    const proof = currentMaterials(state, 'tally', { containerId: container.id })[0];
    apply('D', 'LOADING', { ...proof.fields, reference: proof.reference, evidence: proof.evidenceId }, `核验${container.id}理货与VGM`);
  }
  for (const sample of sampleTasks(state)) {
    const correction = currentMaterials(state, 'sample_correction').find(m => m.fields.sampleId === sample.id);
    if (correction && sample.label_container !== sample.expectedContainer) {
      const oldAction = { type: 'SCAN_SAMPLE', payload: { code: sampleBarcode(state, sample, null), physicalChecked: true }, reason: `扫码核验${sample.order}原箱唛` };
      try {
        transition(state, oldAction, { role: 'D', name: ROLE_NAMES.D });
      } catch (error) {
        state = recordFailure(state, oldAction, { role: 'D', name: ROLE_NAMES.D }, error);
      }
    }
    apply('D', 'SCAN_SAMPLE', { code: sampleBarcode(state, sample, correction), physicalChecked: true },
      correction ? `扫码复标${sample.order}放行` : `扫码核验${sample.order}放行`);
  }
  const operation = currentMaterials(state, 'change_operation')[0];
  apply('D', 'COMPLETE_OPERATIONS', { reference: operation.reference, durationHours: operation.fields.durationHours, chargeCents: operation.fields.chargeCents },
    '核7h并行与200班组费，8件扫码放行');
  apply('D', 'DISPATCH', { reference: 'YL-DISPATCH-P2' }, '签发P2分船期派运授权');
  apply('D', 'ADVANCE_CLOCK', { evidence: 'YL-CLOCK-P2' }, '推进至签收与返空节点');
  for (const proof of currentMaterials(state, 'pod')) {
    for (const row of proof.fields.orders) apply('D', 'POD', { ...row, reference: proof.reference }, `核验${row.orderId}按期POD签收`);
  }
  for (const proof of currentMaterials(state, 'return')) apply('D', 'RETURN', { ...proof.fields, reference: proof.reference }, `核验${proof.fields.containerId}返空回执`);

  let invoice = invoiceSeed(state), refs = financeReferences(state);
  apply('A', 'INITIAL_INVOICE_CHECK', { reference: refs.initial, evidence: commercial.evidenceId,
    amountCents: invoice.totalCents, additionalCents: invoice.totalCents - state.baselineApprovedCostCents,
    contributionCents: commercial.salesCents - invoice.totalCents,
    decision: financialApprovalProblems(state, invoice.totalCents).length ? 'return' : 'review' },
    '初账30220超权破底线，退回查证');
  const seen = new Set();
  const duplicate = invoice.lines.find(row => { if (seen.has(row.chargeId)) return true; seen.add(row.chargeId); return false; });
  apply('C', 'DISPUTE', { duplicateCents: invoice.duplicateCents, reference: refs.initial, evidence: refs.dispute, chargeId: duplicate.chargeId },
    '原报价含C02代理费300，提异议');
  invoice = invoiceSeed(state); refs = financeReferences(state);
  apply('D', 'INVOICE', { amountCents: invoice.correctedCents, reference: refs.correction, evidence: refs.correction }, '核验更正账单29920');
  apply('C', 'PAYABLE_REVIEW', { amountCents: invoice.correctedCents, reference: refs.correction }, '核对更正账单29920无误，确认');
  const actualCostCents = expectedFinance(state).actualCostCents;
  apply('A', 'APPROVE_ACTUAL', { reference: state.finance.invoice.reference, evidence: commercial.evidenceId,
    amountCents: actualCostCents, additionalCents: actualCostCents - state.baselineApprovedCostCents, contributionCents: commercial.salesCents - actualCostCents },
    '更正应付29920达标，按E-M01批付');
  const payment = currentMaterials(state, 'payment')[0], paid = payment.fields;
  apply('D', 'LEDGER', { originalPaidCents: paid.originalPaidCents, replacementPaidCents: paid.replacementPaidCents,
    refundReceivedCents: paid.refundReceivedCents, cancellationCents: paid.cancellationCents, otherCents: paid.otherCents,
    boxFeeCents: paid.boxFeeCents, compensationCents: paid.compensationCents, ...paid.references, paymentReference: payment.reference },
    '登记支付核销凭证29920');
  apply('C', 'FEE_REVIEW', { evidence: financeReferences(state).review }, '完成最终费用核销复核');
  apply('D', 'CLOSE', {}, '全批次条件齐全，提交闭单');
  apply('A', 'RECORD_RESOURCE_USE', { baselinePages: 8, actualPages: 3, reference: 'YL-PAPER-P2' }, '登记电子化无纸流转台账8→3页');
  if (closeProblems(state).length) throw new Error('批次快照未通过闭单校验');

  const restoredAt = new Date().toISOString();
  state.competition.standardRestore = { restoredAt, previousVersion, source: 'standard_snapshot', automatic: true };
  // Keep the same barcode batch while making restored snapshots newer than every previous write.
  state.competition.restoreVersionOffset = previousVersion + 1;
  for (const entry of state.audit) entry.source = 'standard_snapshot';
  return state;
}
