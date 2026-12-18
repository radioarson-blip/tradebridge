import { canonical, clone, detentionCents, requireValue, integer, text } from './values.js';
import { currentMaterials, evidenceRecord, lateAcceptanceValid, material, receiptValid } from './materials.js';
import { isCooperation, operationCompletionValid } from './cooperation.js';

export const usesPayableWorkflow = state => !!state.scenario.materials.settlementPolicy;

export function financeReferences(state) {
  if (usesPayableWorkflow(state)) {
    const policy = state.scenario.materials.settlementPolicy;
    const target = state.currentPlan?.containers.find(c => c.serviceId === policy.serviceId && c.type === policy.containerType);
    const quote = currentMaterials(state, 'quote', target ? { containerId: target.id } : {})[0];
    const initial = currentMaterials(state, 'initial_invoice')[0]?.reference || '';
    const correction = currentMaterials(state, 'corrected_invoice')[0]?.reference || '';
    const payment = currentMaterials(state, 'payment')[0]?.reference || '';
    return { initial, dispute: quote?.reference || '', correction, payment, review: [correction, payment].filter(Boolean).join('/') };
  }
  const p = state.scenario.id === 'enhanced' ? 'E-' : '';
  return { dispute: `${p}M03/${p}M11`, correction: `${p}M12`, review: `${p}M11/${p}M12` };
}

export function expectedFinance(state) {
  if (!state.currentPlan || state.planStale) return null;
  const plan = state.currentPlan;
  const r = state.scenario.replan;
  if (r && ['oldBudgetCents', 'oldPaidCents', 'confirmedRefundCents', 'cancellationCents', 'otherChangeCents'].some(key => r[key] === null)) return null;
  const affected = r ? plan.containers.find(c => c.id === r.affectedContainerId) : null;
  const returnsComplete = plan.containers.every(c => receiptValid(state, 'return', state.execution.returns[c.id]));
  const actualBoxCents = returnsComplete ? plan.containers.reduce((n, c) => { const r = state.execution.returns[c.id]; return n + detentionCents(r.returnAt, r.freeUntilAt, r.dailyFeeCents); }, 0) : null;
  const lateOrders = state.scenario.orders.filter(o => state.execution.pods[o.id]?.planVersion === plan.version && Date.parse(state.execution.pods[o.id].deliveredAt) > Date.parse(o.deadlineAt));
  const operationKnown = !isCooperation(state) || !state.currentPlan.cooperationBinding || operationCompletionValid(state);
  const operationCents = isCooperation(state) && state.currentPlan.cooperationBinding ? operationKnown ? state.cooperation.actualOperations.fields.chargeCents : null : 0;
  const settlementKnown = operationKnown && state.scenario.orders.every(o => receiptValid(state, 'pod', state.execution.pods[o.id])) && lateOrders.every(o => lateAcceptanceValid(state, o.id));
  const compensationCents = settlementKnown ? lateOrders.reduce((n, o) => n + state.execution.lateAcceptances[o.id].compensationCents, 0) : null;
  const predictedBoxCents = plan.containers.reduce((n, c) => n + (c.boxFeeCents || 0), 0);
  return {
    originalPaidCents: r ? r.lockedPlan.costCents - r.oldBudgetCents + r.oldPaidCents : plan.transportCostCents ?? plan.costCents,
    replacementPaidCents: affected?.inlandPriceCents ?? 0,
    confirmedRefundCents: r ? r.confirmedRefundCents : 0,
    cancellationCents: r ? r.cancellationCents : 0,
    otherCents: r ? r.otherChangeCents : operationCents,
    actualBoxCents, predictedBoxCents, returnsComplete, compensationCents, settlementKnown,
    plannedCostCents: plan.costCents,
    ...(isCooperation(state) ? { transportCostCents: plan.transportCostCents ?? plan.costCents, plannedOperationCents: plan.operationCents ?? 0, actualOperationCents: operationCents } : {}),
    actualCostCents: returnsComplete && settlementKnown ? plan.costCents - predictedBoxCents - (plan.operationCents ?? 0) + operationCents + actualBoxCents + compensationCents : null,
    salesCents: state.scenario.commercial.salesCents,
    contributionCents: returnsComplete && settlementKnown ? state.scenario.commercial.salesCents - plan.costCents + predictedBoxCents + (plan.operationCents ?? 0) - operationCents - actualBoxCents - compensationCents : null,
    cashNetCents: state.finance.ledger ? state.finance.ledger.originalPaidCents + state.finance.ledger.replacementPaidCents - state.finance.ledger.refundReceivedCents + state.finance.ledger.cancellationCents + state.finance.ledger.otherCents + state.finance.ledger.boxFeeCents + (state.finance.ledger.compensationCents || 0) : null,
    refundReceivableCents: state.finance.ledger ? (r?.confirmedRefundCents ?? 0) - state.finance.ledger.refundReceivedCents : null,
    unrecoverableOldCents: r ? r.oldPaidCents - r.confirmedRefundCents : 0
  };
}

export function invoiceSeed(state) {
  if (!state.currentPlan) return { lines: [], totalCents: null, correctedCents: null, duplicateCents: null };
  const r = state.scenario.replan;
  const original = r?.lockedPlan || state.currentPlan;
  const lines = original.containers.flatMap(c => c.breakdown.map(row => ({ ...clone(row), chargeId: `${c.id}:${row.code}`, name: `${c.id} ${row.name}` })));
  const expected = expectedFinance(state);
  if (!expected || !expected.returnsComplete || !expected.settlementKnown) return { lines: [], totalCents: null, correctedCents: null, duplicateCents: null, source: 'simulated', reasons: ['返空计费或客户异常结案依据尚未齐全'] };
  if (r) lines.push(
    { chargeId: 'change:unpaid-cancelled', name: '原预算中未支付且取消部分', cents: r.oldPaidCents - r.oldBudgetCents },
    { chargeId: 'change:replacement', name: '替代运输', cents: expected.replacementPaidCents },
    { chargeId: 'change:refund', name: '旧款抵减', cents: -r.confirmedRefundCents },
    { chargeId: 'change:cancel', name: '取消费', cents: r.cancellationCents },
    { chargeId: 'change:other', name: '其他变更费', cents: r.otherChangeCents }
  );
  if (expected.actualBoxCents) lines.push({ chargeId: 'actual:detention', name: '实际箱使用费', cents: expected.actualBoxCents });
  if (isCooperation(state) && expected.actualOperationCents) lines.push({ chargeId: 'actual:rehandling', name: '已核独立班组换柜作业费', cents: expected.actualOperationCents });
  if (expected.compensationCents) lines.push({ chargeId: 'actual:compensation', name: '客户回函约定赔付', cents: expected.compensationCents });
  const policy = state.scenario.materials.settlementPolicy;
  const target = policy && original.containers.find(c => c.serviceId === policy.serviceId && c.type === policy.containerType);
  const duplicate = policy ? lines.find(row => row.chargeId === `${target?.id}:${policy.duplicateChargeCode}` && row.cents > 0) : lines.find(row => row.chargeId.endsWith(':surcharge') && row.cents > 0);
  if (duplicate) lines.push({ ...clone(duplicate), name: policy ? duplicate.name : `${duplicate.name}（再次列收）` });
  const seen = new Set();
  let duplicateCents = 0;
  for (const row of lines) {
    if (seen.has(row.chargeId)) duplicateCents += row.cents;
    seen.add(row.chargeId);
  }
  const totalCents = lines.reduce((n, row) => n + row.cents, 0);
  return { lines, totalCents, duplicateCents, correctedCents: totalCents - duplicateCents, source: 'simulated', evidenceId: financeReferences(state).review };
}

export function ledgerProblems(state) {
  const expected = expectedFinance(state);
  const ledger = state.finance.ledger;
  if (!expected || !ledger) return ['收付凭证尚未录入'];
  if (!expected.returnsComplete) return ['缺少全部返空计费依据，实际箱费尚不能核准为零'];
  if (!expected.settlementKnown) return ['客户异常结案与赔付尚未核清'];
  const problems = [];
  if (ledger.planVersion !== state.currentPlan.version) problems.push('收付凭证未对应当前运输版本');
  if (usesPayableWorkflow(state)) {
    if (!validActualApproval(state)) problems.push('缺少当前应付费用的跨境商务主管批准');
    const proof = currentMaterials(state, 'payment').find(m => m.reference === ledger.paymentReference);
    if (!proof || proof.basisBinding !== invoiceBinding(state)) problems.push('支付凭证未对应当前费用依据');
    else for (const key of ['originalReference', 'replacementReference', 'refundReference', 'chargesReference']) {
      if (ledger[key] !== proof.fields.references[key]) problems.push(`${key}与支付回执不符`);
    }
  }
  for (const key of ['originalPaidCents', 'replacementPaidCents', 'cancellationCents', 'otherCents']) if (ledger[key] !== expected[key]) problems.push(`${key}与当前采购或变更依据不一致`);
  if (ledger.refundReceivedCents !== expected.confirmedRefundCents) problems.push('确认可退与实际到账不一致，退款尚未核清');
  if (ledger.boxFeeCents !== expected.actualBoxCents) problems.push('实际箱费未正确入账或存在重复入账');
  if (ledger.compensationCents !== expected.compensationCents) problems.push('客户约定赔付未正确入账');
  const cashCents = ledger.originalPaidCents + ledger.replacementPaidCents - ledger.refundReceivedCents + ledger.cancellationCents + ledger.otherCents + ledger.boxFeeCents + ledger.compensationCents;
  if (cashCents !== expected.actualCostCents) problems.push('实际收付净额与应核成本不同');
  return problems;
}

export function recordLedger(state, input) {
  const keys = ['originalPaidCents', 'replacementPaidCents', 'refundReceivedCents', 'cancellationCents', 'otherCents', 'boxFeeCents'];
  for (const key of keys) integer(input[key], `收付${key}`);
  for (const key of ['originalReference', 'replacementReference', 'refundReference', 'chargesReference']) text(input[key], `${key}凭证编号或明确零费用依据`);
  const expected = expectedFinance(state);
  requireValue(expected && expected.actualCostCents !== null, '返空条款或异常结案未齐，不能核销最终费用');
  const compensationCents = input.compensationCents ?? (expected.compensationCents === 0 ? 0 : undefined);
  integer(compensationCents, '客户约定赔付');
  requireValue(input.refundReceivedCents <= expectedFinance(state).confirmedRefundCents, '到账退款不能超过当前确认可退金额');
  if (usesPayableWorkflow(state)) {
    requireValue(validActualApproval(state), '先由单证合规专员确认应付费用、跨境商务主管批准，再核验支付水单');
    const proof = evidenceRecord(state, 'payment', input.paymentReference);
    requireValue(proof.basisBinding === invoiceBinding(state), '支付回执已不适用于当前费用');
    const values = { ...input, compensationCents };
    for (const key of ['originalPaidCents', 'replacementPaidCents', 'refundReceivedCents', 'cancellationCents', 'otherCents', 'boxFeeCents', 'compensationCents']) {
      requireValue(values[key] === proof.fields[key], `${key}与已签发支付回执不一致`);
    }
    for (const key of ['originalReference', 'replacementReference', 'refundReference', 'chargesReference']) {
      requireValue(input[key] === proof.fields.references[key], `${key}不是本轮适用的支付或零费用依据`);
    }
  }
  state.finance.revision++;
  state.finance.ledger = { ...clone(input), compensationCents, planVersion: state.currentPlan.version };
  state.finance.review = null;
  if (!usesPayableWorkflow(state)) state.finance.actualApproval = null;
  state.closed = false;
}

export function financialApprovalProblems(state, costCents) {
  const c = state.scenario.commercial;
  const baseline = state.baselineApprovedCostCents ?? costCents;
  const problems = [];
  if (costCents - baseline > c.additionalAuthorityCents) problems.push('追加费用超过跨境商务主管审批权限，需上级调整授权或重新规划');
  if (c.salesCents - costCents < c.minimumContributionCents) problems.push('低于最低作业贡献，不能沿用现有授权');
  return problems;
}

// Fee authority is bound to source documents and receipts, never to subsequent payment entry.
export function invoiceBinding(state) {
  const invoice = invoiceSeed(state);
  if (invoice.correctedCents === null) return null;
  return canonical({ planVersion: state.currentPlan.version, revision: state.revision, lines: invoice.lines,
    commercial: state.scenario.commercial, baseline: state.baselineApprovedCostCents,
    pods: state.execution.pods, returns: state.execution.returns, lateAcceptances: state.execution.lateAcceptances,
    ...(isCooperation(state) ? { operation: state.cooperation.actualOperations } : {}) });
}

export function validInitialCheck(state) {
  const r = state.finance.initialCheck, inv = invoiceSeed(state), refs = financeReferences(state);
  if (!r || !refs.initial || r.basisBinding !== invoiceBinding(state) || r.reference !== refs.initial) return false;
  const decision = financialApprovalProblems(state, inv.totalCents).length ? 'return' : 'review';
  return r.decision === decision && r.amountCents === inv.totalCents && r.evidence === state.scenario.commercial.evidenceId &&
    r.contributionCents === state.scenario.commercial.salesCents - inv.totalCents &&
    r.additionalCents === inv.totalCents - state.baselineApprovedCostCents;
}

export function payableProblems(state) {
  if (!usesPayableWorkflow(state)) return [];
  const errors = [], binding = invoiceBinding(state), f = state.finance, expected = expectedFinance(state);
  if (!binding) return ['全批签收、返空或费用依据尚未核齐'];
  if (!validInitialCheck(state)) errors.push('先由跨境商务主管核初账并作出退回或送审判断');
  if (f.dispute?.basisBinding !== binding) errors.push('缺少单证合规专员对当前初账的收费核查');
  const proof = currentMaterials(state, 'corrected_invoice').find(m => m.reference === f.invoice?.reference);
  if (!proof || proof.basisBinding !== binding || f.invoice?.basisBinding !== binding ||
      f.invoice.amountCents !== expected.actualCostCents || f.invoice.amountCents !== proof.fields.totalCents) errors.push('先由履约调度专员核验适用的更正账单');
  return errors;
}

export function validPayableReview(state) {
  const r = state.finance.payableReview;
  return !!r && payableProblems(state).length === 0 && r.basisBinding === invoiceBinding(state) &&
    r.reference === state.finance.invoice.reference && r.amountCents === expectedFinance(state).actualCostCents;
}

export function validActualApproval(state) {
  const a = state.finance.actualApproval, expected = expectedFinance(state);
  if (!a || !expected || expected.actualCostCents === null || a.planVersion !== state.currentPlan.version || a.costCents !== expected.actualCostCents) return false;
  if (!usesPayableWorkflow(state)) return a.financeRevision === state.finance.revision;
  return validPayableReview(state) && a.basisBinding === invoiceBinding(state) && a.invoiceReference === state.finance.invoice.reference &&
    a.evidence === state.scenario.commercial.evidenceId && financialApprovalProblems(state, a.costCents).length === 0;
}

export function needsManagementEscalation(state) {
  if (!usesPayableWorkflow(state) || !validPayableReview(state) || validActualApproval(state)) return false;
  const expected = expectedFinance(state);
  return !!expected && expected.actualCostCents !== null && financialApprovalProblems(state, expected.actualCostCents).length > 0;
}

export function validEscalation(state) {
  const e = state.finance.escalation, expected = expectedFinance(state);
  return !!e && needsManagementEscalation(state) && e.basisBinding === invoiceBinding(state) &&
    e.invoiceReference === state.finance.invoice?.reference && e.amountCents === expected?.actualCostCents;
}

function addFinanceMaterial(state, kind, reference, title, fields, binding, supersedes) {
  const record = material(kind, reference, title, fields, state.scenario.orders.map(o => o.id), state.currentPlan.containers.map(c => c.id), reference);
  Object.assign(record, { planVersion: state.currentPlan.version, issuedAt: state.clock, basisBinding: binding, issuer: '代理及承运结算汇总中心' });
  if (supersedes) record.supersedes = supersedes;
  state.packet.records.push(record);
  return record;
}

export function syncInitialInvoice(state) {
  if (!usesPayableWorkflow(state) || !state.packet) return;
  const binding = invoiceBinding(state), old = currentMaterials(state, 'initial_invoice')[0];
  if (old?.basisBinding === binding && binding) return;
  for (const r of state.packet.records) if (['initial_invoice', 'corrected_invoice', 'payment'].includes(r.kind)) r.withdrawn = true;
  Object.assign(state.finance, { initialCheck: null, payableReview: null, dispute: null, invoice: null, actualApproval: null, escalation: null, review: null });
  if (!binding) return;
  state.finance.invoiceSequence = (state.finance.invoiceSequence || 0) + 1;
  const reference = `YL-BILL-${state.currentPlan.version}-B${state.finance.invoiceSequence}-R1`, invoice = invoiceSeed(state);
  addFinanceMaterial(state, 'initial_invoice', reference, '本批次应付汇总初账（含外包作业）', { lines: invoice.lines, totalCents: invoice.totalCents }, binding);
}

export function checkInitialInvoice(state, input, reason) {
  const proof = evidenceRecord(state, 'initial_invoice', input.reference), invoice = invoiceSeed(state), binding = invoiceBinding(state);
  requireValue(proof.basisBinding === binding && input.evidence === state.scenario.commercial.evidenceId, '初账或商务授权不是当前适用依据');
  requireValue(state.baselineApprovedCostCents !== null, '尚无初批准成本基准');
  requireValue(input.amountCents === proof.fields.totalCents && input.amountCents === invoice.totalCents, '初账合计核算错误');
  requireValue(input.contributionCents === state.scenario.commercial.salesCents - invoice.totalCents, '初账对应的作业贡献核算错误');
  requireValue(input.additionalCents === invoice.totalCents - state.baselineApprovedCostCents, '追加费用必须相对初批准成本核算');
  const issues = financialApprovalProblems(state, invoice.totalCents), decision = issues.length ? 'return' : 'review';
  requireValue(input.decision === decision, issues.length ? '初账不满足权限或贡献条件，须退回核查' : '初账满足商务条件，送单证合规专员查证费用，不作无依据退回');
  state.finance.initialCheck = { ...clone(input), basisBinding: binding, planVersion: state.currentPlan.version, reason, issues, checkedAt: new Date().toISOString() };
}

export function issueCorrectedInvoice(state) {
  const refs = financeReferences(state), initial = evidenceRecord(state, 'initial_invoice', refs.initial), invoice = invoiceSeed(state);
  const reference = initial.reference.replace(/-R1$/, '-R2');
  if (currentMaterials(state, 'corrected_invoice').some(m => m.reference === reference)) return;
  const seen = new Set(), lines = invoice.lines.filter(r => { if (seen.has(r.chargeId)) return false; seen.add(r.chargeId); return true; });
  addFinanceMaterial(state, 'corrected_invoice', reference, '本批次应付更正确认单', { lines, totalCents: invoice.correctedCents, removedCents: invoice.duplicateCents }, invoiceBinding(state), initial.reference);
}

export function issuePaymentMaterial(state) {
  requireValue(validActualApproval(state), '当前应付费用未获有效批准');
  const initial = evidenceRecord(state, 'initial_invoice', financeReferences(state).initial);
  const reference = initial.reference.replace(/^YL-BILL-/, 'YL-PAY-').replace(/-R1$/, '');
  if (currentMaterials(state, 'payment').some(m => m.reference === reference)) return;
  const f = expectedFinance(state);
  addFinanceMaterial(state, 'payment', reference, '应付结算支付水单与零费用声明', {
    originalPaidCents: f.originalPaidCents, replacementPaidCents: f.replacementPaidCents, refundReceivedCents: f.confirmedRefundCents,
    cancellationCents: f.cancellationCents, otherCents: f.otherCents, boxFeeCents: f.actualBoxCents, compensationCents: f.compensationCents,
    totalCents: f.actualCostCents, references: { originalReference: `${reference}-BASE`, replacementReference: `${reference}-REPLACEMENT`, refundReference: `${reference}-REFUND`, chargesReference: `${reference}-EXTRA` },
    zeroBasis: '本回执列为0的替代运输、退款、取消费、其他费用及赔付分别声明本批无此收付；非默认未知为0'
  }, invoiceBinding(state), state.finance.invoice.reference);
}
