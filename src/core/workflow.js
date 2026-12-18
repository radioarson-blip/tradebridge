import { clone, canonical, integer, requireValue, scenarioBinding, text, time } from './values.js';
import { validateScenario } from './validation.js';
import { generateCandidates, materializePlan, optimize, detentionCents } from './optimizer.js';
import { applyEvent } from './events.js';
import { createDocuments, reviewDocuments } from './documents.js';
import { checkInitialInvoice, expectedFinance, financialApprovalProblems, financeReferences, invoiceBinding, invoiceSeed, issueCorrectedInvoice, issuePaymentMaterial, ledgerProblems, needsManagementEscalation, payableProblems, recordLedger, syncInitialInvoice, usesPayableWorkflow, validActualApproval, validEscalation, validInitialCheck, validPayableReview } from './finance.js';
import { containerWaveInfo, createPacket, currentMaterials, evidenceRecord, lateAcceptanceValid, receiptProblem, receiptValid, reviseReceipt, transportBinding } from './materials.js';
import packageInfo from '../../package.json' with { type: 'json' };
import { cooperationBlockers, createCooperation, forecastForGroups, isCooperation, normalizeGroups, operationCompletionValid, operationEstimate, operationWindow, planningBinding, planningOptions, proposalBinding, proposalCost, validChangeBasis, validCommercialReview, validOperationAssessment } from './cooperation.js';
import { issueDeliveryMaterials, issueOperationMaterial, issueSampleCorrections } from './materials.js';
import { FIXED_BATCH_ID, handleEnhancements, resolveSampleCode } from './enhancements.js';

export function createTraining(scenario) {
  validateScenario(scenario);
  const s = clone(scenario);
  return { schemaVersion: 2, appVersion: packageInfo.version, scenario: s, revision: 1, clock: s.businessClock, planSequence: 0, currentPlan: null, planStale: false, planHistory: [], solveResult: null, comparisonReference: null, packet: null, packetHistory: [], competition: null, baselineApprovedCostCents: null, approvals: [], documents: createDocuments(s), execution: { carrier: null, loading: {}, samples: {}, dispatches: [], pods: {}, returns: {}, lateAcceptances: {}, snapshot: null }, finance: { revision: 0, invoiceSequence: 0, initialCheck: null, payableReview: null, ledger: null, dispute: null, invoice: null, review: null, actualApproval: null, escalation: null }, closed: false, closureHistory: [], audit: [] };
}

export function createCompetition(scenario) {
  requireValue(scenario?.id === 'enhanced' && scenario.orders?.length === 8, '仅支持八票集拼业务批次');
  const state = createTraining(scenario);
  state.competition = { active: true, profile: 'competition', instanceId: FIXED_BATCH_ID, participants: { A: '', B: '', C: '', D: '' },
    receivedEvents: [], receivedAuthorizations: [], startedAt: new Date().toISOString() };
  if (isCooperation(scenario)) state.cooperation = createCooperation(scenario);
  return state;
}

export function validApproval(state) {
  return !state.planStale && !!state.currentPlan && state.approvals.some(a => a.status === 'valid' && a.planVersion === state.currentPlan.version && a.revision === state.revision && a.costCents === state.currentPlan.costCents);
}

export function validNotice(state) {
  return validApproval(state) && !!state.notice && state.notice.planVersion === state.currentPlan?.version &&
    (state.notice.revision === undefined || state.notice.revision === state.revision);
}

export function validDocumentReview(state) {
  const r = state.documents.review;
  return !state.planStale && !!state.currentPlan && r?.status === 'valid' && r.planVersion === state.currentPlan.version && r.revision === state.revision && r.documentVersion === `D${state.documents.version}`;
}

export function approvalProblems(state, actual = false) {
  if (!state.currentPlan) return ['尚无运输方案'];
  if (state.planStale || state.currentPlan.revision !== state.revision) return ['运输条件已变，必须重新求解并提交新方案'];
  const cost = actual ? expectedFinance(state)?.actualCostCents : state.currentPlan.costCents;
  if (cost === null || cost === undefined) return ['实际返空与箱费依据未齐，不能批准最终费用'];
  if (actual && usesPayableWorkflow(state) && !validPayableReview(state)) return ['先由单证合规专员完成当前更正账单的应付复核'];
  return [...cooperationBlockers(state), ...financialApprovalProblems(state, cost)];
}

export function sampleTasks(state) {
  if (isCooperation(state)) return state.cooperation.originalSamples.map(row => ({ ...clone(row), expectedContainer: state.currentPlan?.containers.find(c => c.orderIds.includes(row.order))?.id }));
  const source = state.scenario.materials.samples;
  if (source.length) return source.map(row => ({ ...clone(row), expectedContainer: state.currentPlan?.containers.find(c => c.orderIds.includes(row.order))?.id || row.expected_container }));
  return state.scenario.orders.map(o => ({ id: `SAMPLE-${o.id}`, order: o.id, label_container: state.currentPlan?.containers.find(c => c.orderIds.includes(o.id))?.id, expectedContainer: state.currentPlan?.containers.find(c => c.orderIds.includes(o.id))?.id, appearance: '完好', resolution: '正常', source: 'simulated' }));
}

export function dispatchProblems(state) {
  if (!state.currentPlan) return ['尚无运输方案'];
  const p = state.currentPlan;
  const reasons = cooperationBlockers(state, true);
  const frozenProblem = frozenTransportProblem(state, p);
  if (frozenProblem) reasons.push(frozenProblem);
  if (state.planStale) reasons.push('方案已失效');
  if (!validApproval(state)) reasons.push('缺少当前版本跨境商务主管审批');
  if (!validDocumentReview(state)) reasons.push('缺少当前版本单证合规专员复核');
  if (state.execution.carrier?.planVersion !== p.version) reasons.push('承运回执未对应当前方案');
  for (const c of p.containers) if (state.execution.loading[c.id]?.planVersion !== p.version || !loadingRecordValid(state, c, state.execution.loading[c.id])) reasons.push(`${c.id}理货与计量尚未核验`);
  for (const task of sampleTasks(state)) {
    const sample = state.execution.samples[task.id];
    if (!sample || sample.planVersion !== p.version || !sampleResolved(task, sample)) reasons.push(`${task.order}出运货件未核验或异常未解决`);
    if (sample?.verificationMethod === 'barcode') {
      try {
        requireValue(sample.documentVersion === state.documents.version, '扫码复验属于旧单证版本');
        resolveSampleCode(state, sample.scanCode, { allowExisting: true });
      } catch (error) { reasons.push(`${task.id}条码依据待重新核验：${error.message}`); }
    }
  }
  return reasons;
}

function frozenTransportProblem(state, plan) {
  if (plan.scenarioBinding !== undefined && plan.scenarioBinding !== scenarioBinding(state.scenario)) return '运输方案未对应当前运输及接驳条件';
  const snapshot = state.execution.snapshot;
  if (!snapshot) return null;
  if (transportBinding(state.scenario) !== snapshot.binding) return '已执行运输快照被修改，不能继续执行';
  const replan = state.scenario.replan;
  if (replan && canonical(replan.lockedPlan) !== canonical(snapshot.plan)) return '锁定的原派运计划不能被改写';
  if (!replan && plan.version !== snapshot.plan.version) return '已出运后仅能提交适用的接驳重规划，不能重新派运海运方案';
  // Inland replans may change only the affected container's onward transport and charges.
  const assignment = value => value.containers.map(container => {
    const keys = ['id', 'orderIds', 'type', 'serviceId', 'grossG', 'volumeL', 'cutoffAt', 'departureAt', 'arrivalAt', 'releaseAt', 'loading'];
    if (container.id !== replan?.affectedContainerId) keys.push('costCents', 'breakdown', 'deliveryAt', 'expectedReturnAt', 'inlandId', 'inlandName', 'inlandPriceCents', 'freeUntilAt', 'dailyFeeCents', 'boxFeeCents');
    return Object.fromEntries(keys.map(key => [key, container[key]]));
  }).sort((a, b) => a.id.localeCompare(b.id));
  if (canonical(assignment(plan)) !== canonical(assignment(snapshot.plan))) return '已出运货物、柜号、箱型、海运或未受影响的运输不能被改写';
  return null;
}

function loadingRecordValid(state, container, record) {
  if (!record) return false;
  const proof = currentMaterials(state, 'tally', { containerId: container.id }).find(r => r.reference === record.reference);
  if (!proof || proof.evidenceId !== record.evidence || proof.fields.seal !== record.seal) return false;
  const box = state.scenario.containers.find(b => b.id === container.type);
  const count = container.orderIds.reduce((n, id) => n + state.scenario.orders.find(o => o.id === id).count, 0);
  return record.count === count && record.count === proof.fields.count && record.grossG === container.grossG && record.grossG === proof.fields.grossG && record.vgmG === proof.fields.vgmG && record.vgmG === record.grossG + box.tareG && record.vgmG <= box.maxGrossG;
}

function sampleResolved(task, sample) {
  if (sample.observedContainer !== task.label_container || sample.appearance !== task.appearance) return false;
  if (sample.resolution === '正常') return sample.observedContainer === task.expectedContainer && sample.appearance === '完好';
  if (sample.resolution === '已改柜号') return sample.correctedContainer === task.expectedContainer && sample.appearance === '完好' && typeof sample.reference === 'string' && !!sample.reference.trim();
  if (sample.resolution === '换包已确认') return sample.observedContainer === task.expectedContainer && sample.appearance === '包装破损' && typeof sample.reference === 'string' && !!sample.reference.trim();
  return false;
}

export function closeProblems(state) {
  const reasons = dispatchProblems(state);
  if (!state.currentPlan) return reasons;
  if (state.planStale || !expectedFinance(state)) return [...reasons, '当前运输/费用条件尚待重新求解确认'];
  const p = state.currentPlan;
  if (isCooperation(state) && !validNotice(state)) reasons.push('缺少当前已批准方案的客户通知登记');
  if (!state.execution.dispatches.some(d => d.planVersion === p.version)) reasons.push('当前版本派运尚未执行');
  for (const o of state.scenario.orders) {
    const pod = state.execution.pods[o.id];
    if (!pod || pod.planVersion !== p.version || receiptProblem(state, 'pod', pod)) reasons.push(`${o.id}缺少适用签收凭证`);
    else if (time(pod.deliveredAt) > time(o.deadlineAt) && !lateAcceptanceValid(state, o.id)) reasons.push(`${o.id}实际签收超期，尚需客户异常结案依据`);
  }
  for (const c of p.containers) {
    const r = state.execution.returns[c.id];
    if (!r || r.planVersion !== p.version || receiptProblem(state, 'return', r)) reasons.push(`${c.id}缺少适用返空凭证或箱费依据`);
  }
  reasons.push(...ledgerProblems(state));
  const f = state.finance;
  if (f.invoice?.planVersion !== p.version) reasons.push('缺少修订账单与更正确认');
  if (f.review?.planVersion !== p.version || f.review?.revision !== f.revision) reasons.push('当前费用尚未经单证合规专员最终复核');
  const actual = expectedFinance(state).actualCostCents;
  if (needsManagementEscalation(state)) {
    reasons.push(validEscalation(state)
      ? '合法应付已核清并已上报上级异常特批，待批复后处理，不得删扣合法费用'
      : '合法应付已核清但超权限/破底线，须提交上级异常特批上报，不得删扣合法费用');
  } else if ((actual !== p.costCents || usesPayableWorkflow(state)) && !validActualApproval(state)) {
    reasons.push('实际箱费等费用变更尚未经跨境商务主管重新批准');
  }
  if (usesPayableWorkflow(state)) {
    reasons.push(...payableProblems(state));
    if (!validPayableReview(state)) reasons.push('当前应付费用尚未经单证合规专员复核');
  }
  reasons.push(...approvalProblems(state, true));
  return [...new Set(reasons)];
}

export function currentBarcodeSamples(state) {
  if (!validDocumentReview(state)) return [];
  return Object.values(state.execution.samples).filter(sample => {
    if (sample.verificationMethod !== 'barcode' || sample.planVersion !== state.currentPlan.version || sample.documentVersion !== state.documents.version || sample.physicalChecked !== true) return false;
    try { resolveSampleCode(state, sample.scanCode, { allowExisting: true }); return true; }
    catch { return false; }
  });
}

export function stage(state) {
  if (isCooperation(state) && !state.cooperation?.acceptance) return '待商务受理';
  if (isCooperation(state) && state.cooperation?.pendingNotice) return '取消通知待处理';
  if (state.closed && closeProblems(state).length === 0) return '已闭单';
  if (state.planStale) return '异常待重规划';
  if (!state.currentPlan) return '待规划';
  if (!validApproval(state)) return '方案待审';
  if (!validDocumentReview(state)) return '单证待核';
  if (!state.execution.dispatches.some(d => d.planVersion === state.currentPlan.version)) return '待执行';
  if (!state.scenario.orders.every(o => receiptValid(state, 'pod', state.execution.pods[o.id]))) return '运输中';
  if (!state.currentPlan.containers.every(c => receiptValid(state, 'return', state.execution.returns[c.id]))) return '待返空';
  if (usesPayableWorkflow(state)) {
    if (!validInitialCheck(state)) return '初账待商务核查';
    if (state.finance.dispute?.basisBinding !== invoiceBinding(state)) return state.finance.initialCheck.decision === 'return' ? '初账退回待核查' : '费用待单证查证';
    if (payableProblems(state).length) return '更正账单待核';
    if (!validPayableReview(state)) return '应付费用待复核';
    if (!validActualApproval(state)) return validEscalation(state) ? '已上报上级特批·待批复' : needsManagementEscalation(state) ? '应付已核·超权限待上级特批' : '实际费用待批准';
    if (ledgerProblems(state).length) return '待财务支付核销';
    if (state.finance.review?.revision !== state.finance.revision) return '费用待最终复核';
  }
  return '待对账';
}

function invalidate(state, reason) {
  state.planStale = !!state.currentPlan;
  state.solveResult = null;
  for (const a of state.approvals) if (a.status === 'valid') { a.status = 'invalidated'; a.invalidatedReason = reason; }
  if (state.documents.review) { state.documents.review.status = 'invalidated'; state.documents.review.reason = reason; }
  state.finance.review = null; state.finance.actualApproval = null; state.finance.escalation = null;
  state.closed = false;
}

function requireCurrent(state) {
  requireValue(state.currentPlan && !state.planStale && state.currentPlan.revision === state.revision, '缺少当前有效运输方案');
}

function enforceRole(actor, roles) {
  requireValue(roles.includes(actor.role), `${actor.role}岗位不能执行此操作`, 'WRONG_ROLE');
}

const permissions = {
  DOCUMENT_PREFLIGHT: ['C'], SAVE_DOCUMENT_DRAFT: ['C'], APPLY_DOCUMENT_SUGGESTION: ['C'], RECORD_RESOURCE_USE: ['A'],
  ACCEPT_ORDER: ['A'], PROPOSE_PLAN: ['B'], SAVE_PROPOSAL_DRAFT: ['B'], CHECK_INITIAL_LOADING: ['D'],
  CHECK_CHANGE_BASIS: ['C'], ASSESS_OPERATIONS: ['D'], REVIEW_PROPOSAL: ['A'], COMPLETE_OPERATIONS: ['D'],
  SOLVE: ['B', 'teacher'], SUBMIT_PLAN: ['B'], UPDATE_SCENARIO: ['B', 'teacher'], EVENT: ['B', 'teacher'], APPROVE: ['A'], APPROVE_ACTUAL: ['A'], ESCALATE_OVERBUDGET: ['A'], NOTICE: ['A'], DOCUMENT_REVIEW: ['C'], WITHDRAW_DOCUMENT: ['C'], DOCUMENT_ERROR: ['teacher'], SAMPLE_ERROR: ['teacher'], CARRIER: ['D'], LOADING: ['D'], SAMPLE: ['D'], DISPATCH: ['D'], POD: ['D'], RETURN: ['D'], WITHDRAW_RETURN: ['D', 'teacher'], WITHDRAW_POD: ['D', 'teacher'], LEDGER: ['D'], DISPUTE: ['C'], INVOICE: ['D'], FEE_REVIEW: ['C'], CLOSE: ['D'], CLOCK: ['teacher'],
  ISSUE_RECEIPT: ['teacher'], ACCEPT_LATE: ['A'], WITHDRAW_LATE: ['A'], START_COMPETITION: ['teacher'], END_COMPETITION: ['teacher'], RECEIVE_EVENT: ['B', 'D'], RECEIVE_AUTHORIZATION: ['A'], ADVANCE_CLOCK: ['D'], INITIAL_INVOICE_CHECK: ['A'], PAYABLE_REVIEW: ['C']
};

const competitionCommands = new Set([
  'DOCUMENT_PREFLIGHT', 'SAVE_DOCUMENT_DRAFT', 'APPLY_DOCUMENT_SUGGESTION', 'RECORD_RESOURCE_USE',
  'ACCEPT_ORDER', 'PROPOSE_PLAN', 'SAVE_PROPOSAL_DRAFT', 'CHECK_INITIAL_LOADING', 'CHECK_CHANGE_BASIS', 'ASSESS_OPERATIONS', 'REVIEW_PROPOSAL', 'COMPLETE_OPERATIONS',
  'SOLVE', 'SUBMIT_PLAN', 'APPROVE', 'APPROVE_ACTUAL', 'ESCALATE_OVERBUDGET', 'NOTICE',
  'DOCUMENT_REVIEW', 'WITHDRAW_DOCUMENT', 'CARRIER', 'LOADING', 'SAMPLE',
  'DISPATCH', 'POD', 'RETURN', 'WITHDRAW_RETURN', 'WITHDRAW_POD',
  'LEDGER', 'DISPUTE', 'INVOICE', 'FEE_REVIEW', 'CLOSE', 'ACCEPT_LATE', 'WITHDRAW_LATE',
  'RECEIVE_EVENT', 'RECEIVE_AUTHORIZATION', 'ADVANCE_CLOCK', 'INITIAL_INVOICE_CHECK', 'PAYABLE_REVIEW'
]);

export function transition(original, action, actor = { role: 'B', name: '联运规划专员' }) {
  if (action.type === 'SCAN_SAMPLE') {
    enforceRole(actor, ['D']);
    requireValue(validDocumentReview(original), '先完成单证合规专员当前正式复核，再进行货件扫码复验', 'SCAN_INVALID_FORMAT');
    const payload = resolveSampleCode(original, action.payload?.code);
    requireValue(action.payload.physicalChecked === true, '先人工核对本件外观与标签，不以码串代替现场确认', 'SCAN_INVALID_FORMAT');
    const next = transition(original, { ...action, type: 'SAMPLE', payload }, actor);
    next.execution.samples[payload.id].verificationMethod = 'barcode';
    next.execution.samples[payload.id].documentVersion = original.documents.version;
    next.execution.samples[payload.id].physicalChecked = true;
    next.execution.samples[payload.id].scanCode = action.payload.code.trim();
    next.audit.at(-1).action = 'SCAN_SAMPLE';
    next.audit.at(-1).input = { ...next.audit.at(-1).input, code: action.payload.code.trim(), physicalChecked: true };
    return next;
  }
  if (original.competition?.profile === 'competition') {
    requireValue(original.competition.active === true, '生产运行模式不可关闭权限控制');
    requireValue(['A', 'B', 'C', 'D'].includes(actor.role), '仅允许已授权的业务岗位（A/B/C/D）操作');
    requireValue(competitionCommands.has(action.type), '当前生产模式不支持非业务指令或任意变更');
    actor = { role: actor.role, name: `${actor.role}岗` };
  }
  requireValue(permissions[action.type], '不支持的业务操作');
  enforceRole(actor, permissions[action.type]);
  if (original.competition?.active) {
    requireValue(actor.role !== 'teacher' || action.type === 'END_COMPETITION', '比赛中教师只观察，不能代替队员操作');
    requireValue(action.type !== 'EVENT', '比赛变化必须对应已发布通知');
  }
  if (original.execution.snapshot) requireValue(transportBinding(original.scenario) === original.execution.snapshot.binding, '已执行运输快照被修改，不能继续执行');
  text(action.reason, '操作原因');
  const state = clone(original);
  const before = { revision: state.revision, planVersion: state.currentPlan?.version || null, status: stage(state), costCents: state.currentPlan?.costCents || null };
  const p = action.payload || {};
  const auditBefore = changeObject(state, action.type, p);
  if (handleEnhancements(state, action, p) || handleCooperation(state, action, p)) {
    // Cooperation commands register evidence; they do not edit source contracts or prices.
  } else if (action.type === 'SOLVE') {
    const result = isCooperation(state) ? optimize(state.scenario, planningOptions(state)) : action.result || optimize(state.scenario, { comparisonPlan: state.comparisonReference });
    requireValue(result.binding === scenarioBinding(state.scenario), '求解基于旧条件，不能提交此结果');
    state.solveResult = clone(result);
  } else if (['UPDATE_SCENARIO', 'EVENT', 'RECEIVE_EVENT', 'RECEIVE_AUTHORIZATION'].includes(action.type)) {
    let next;
    if (action.type === 'RECEIVE_EVENT') {
      const notice = state.scenario.competition?.events.find(e => e.id === p.id);
      requireValue(state.competition?.active && notice && notice.role === actor.role, '通知或接收岗位不适用');
      requireValue(!state.competition.receivedEvents.includes(notice.id), '该通知已处理，不能重复变更');
      requireValue(!notice.after || state.competition.receivedEvents.includes(notice.after), '前序通知尚未处理');
      requireCurrent(state);
      if (notice.phase === 'approved') requireValue(validApproval(state) && state.execution.dispatches.length === 0, '先完成当前方案批准；该通知仅用于出运前');
      else requireValue(state.execution.dispatches.length > 0, '先完成原方案出运交接');
      next = applyEvent(state.scenario, notice.event, state.currentPlan);
      state.competition.receivedEvents.push(notice.id);
      if (isCooperation(state)) {
        state.cooperation.pendingNotice = null;
        if (Array.isArray(p.documentDraft)) {
          requireValue(p.documentDraft.length === state.documents.fields.length && p.documentDraft.every(f => state.documents.fields.some(old => old.id === f.id)), '留存草稿须对应通知前单证');
          state.documents.history.push({ version: state.documents.version, fields: clone(p.documentDraft), review: null, status: 'unsubmitted', planVersion: state.documents.planVersion });
        }
      }
    } else if (action.type === 'RECEIVE_AUTHORIZATION') {
      const notice = state.scenario.competition?.authorizations.find(e => e.id === p.id);
      requireValue(state.competition?.active && notice && state.competition.receivedEvents.includes(notice.after), '客户/上级回函不适用');
      requireValue(!state.competition.receivedAuthorizations.includes(notice.id), '该回函已接收');
      next = clone(state.scenario); next.commercial = clone(notice.commercial);
      state.competition.receivedAuthorizations.push(notice.id);
    } else next = action.type === 'EVENT' ? applyEvent(state.scenario, p, state.currentPlan) : clone(p.scenario);
    requireValue(canonical(next.historical) === canonical(state.scenario.historical), '历史原型只读，不能被训练方案覆盖');
    if (actor.role !== 'teacher' && action.type !== 'RECEIVE_AUTHORIZATION') requireValue(canonical(next.commercial) === canonical(state.scenario.commercial), '授权、最低贡献与对客价只能依据客户/上级训练材料更新');
    if (state.competition?.active && action.type === 'UPDATE_SCENARIO') {
      const check = { ...clone(next), originOperationHours: state.scenario.originOperationHours, minimumMarginHours: state.scenario.minimumMarginHours, requireVerifiedLoading: state.scenario.requireVerifiedLoading };
      requireValue(canonical(check) === canonical(state.scenario), '比赛业务数据只按已发布通知变化，B仅可设置规划约束');
    }
    if (state.execution.dispatches.length && action.type === 'EVENT') requireValue(['truck_cancel', 'refund_change', 'replacement_price', 'inland_unavailable'].includes(p.type), '已执行后的海运历史不能直接改写；须采用适用的在途异常模型');
    if (state.execution.snapshot) {
      requireValue(transportBinding(next) === state.execution.snapshot.binding, '已执行后不可改写货物、箱体、布置、海运或原条款');
      if (next.replan) requireValue(canonical(next.replan.lockedPlan) === canonical(state.execution.snapshot.plan), '锁定的原派运计划不能被改写');
      if (next.replan) for (const key of ['oldBudgetCents', 'oldPaidCents', 'releaseAt', 'freeUntilAt', 'dailyFeeCents']) requireValue(canonical(next.replan[key]) === canonical(next.inlandTemplate[key]), '原支出、放行及箱费条款不能被重规划改写');
    }
    validateScenario(next, { allowIncomplete: true });
    if (next.replan && !state.scenario.replan) {
      requireValue(state.execution.dispatches.length > 0, '先完成原方案出运交接，再进入目的港卡车取消情境');
      if (time(state.clock) < time(next.replan.releaseAt)) state.clock = next.replan.releaseAt;
    }
    if (!state.scenario.replan && state.currentPlan) state.comparisonReference = clone(state.currentPlan);
    state.scenario = next; state.revision++;
    invalidate(state, action.reason);
  } else if (action.type === 'SUBMIT_PLAN') {
    requireValue(!state.execution.snapshot || state.scenario.replan, '已出运后仅能提交适用的接驳重规划，不能重新派运海运方案');
    requireValue(state.solveResult?.status === 'optimal' && state.solveResult.binding === scenarioBinding(state.scenario), '必须先在当前条件下完成精确求解');
    const selected = state.solveResult.plans[p.index ?? 0];
    const comparison = clone(state.solveResult.comparison || null);
    requireValue(selected, '所选备选方案不存在');
    const options = isCooperation(state) ? planningOptions(state) : {};
    if (options.operations) requireValue(state.solveResult.cooperationBinding === options.operations.binding, '求解未对应当前候选与跨岗意见');
    const fresh = generateCandidates(state.scenario, options).candidates;
    const chosen = selected.containers.map(c => fresh.find(v => v.id === c.candidateId));
    requireValue(chosen.every(Boolean), '备选方案已不适用');
    const verified = materializePlan(state.scenario, chosen);
    requireValue(verified.costCents === selected.costCents, '提交方案费用与求解数据不同');
    const frozenProblem = frozenTransportProblem(state, verified);
    requireValue(!frozenProblem, frozenProblem);
    requireValue(state.planStale || !state.execution.dispatches.some(d => d.planVersion === state.currentPlan?.version),
      '当前方案已派运，仅能按适用的新条件提交接驳重规划，不能反复提交再次派运');
    const old = state.currentPlan;
    invalidate(state, '新运输方案已提交');
    state.planSequence++;
    state.currentPlan = { ...verified, ...(options.operations ? { cooperationBinding: options.operations.binding } : {}), optimality: selected.optimality, comparison: (p.index ?? 0) === 0 ? comparison : null, decisionReason: action.reason, version: `P${state.planSequence}`, revision: state.revision, submittedAt: new Date().toISOString(), selectedRank: (p.index ?? 0) + 1, scenarioBinding: scenarioBinding(state.scenario) };
    state.planStale = false;
    state.planHistory.push(clone(state.currentPlan));
    state.finance.dispute = null; state.finance.invoice = null;
    // Only unchanged, already-checked physical cargo evidence can carry forward across an inland-only replan.
    if (old && state.scenario.replan) for (const c of state.currentPlan.containers) {
      const previous = old.containers.find(v => v.id === c.id);
      if (previous && canonical(previous.orderIds) === canonical(c.orderIds) && previous.type === c.type && previous.grossG === c.grossG && previous.volumeL === c.volumeL) {
        const record = state.execution.loading[c.id];
        if (record?.planVersion === old.version) { record.carriedFrom = old.version; record.planVersion = state.currentPlan.version; }
        for (const sample of Object.values(state.execution.samples)) if (sample.containerId === c.id && sample.planVersion === old.version && sample.resolved) { sample.carriedFrom = old.version; sample.planVersion = state.currentPlan.version; }
      }
    }
    if (state.packet) state.packetHistory.push(clone(state.packet));
    state.packet = createPacket(state);
    if (isCooperation(state) && Array.isArray(p.documentDraft)) {
      requireValue(p.documentDraft.length === state.documents.fields.length && p.documentDraft.every(f => state.documents.fields.some(old => old.id === f.id)), '留存草稿须对应变更前的单证字段');
      state.documents.history.push({ version: state.documents.version, fields: clone(p.documentDraft), review: null, status: 'unsubmitted', planVersion: state.documents.planVersion });
    }
    state.documents = createDocuments(state.scenario, { plan: state.currentPlan, packet: state.packet, previous: state.documents });
    state.execution.lateAcceptances = {};
  } else if (action.type === 'APPROVE' || action.type === 'APPROVE_ACTUAL') {
    requireCurrent(state);
    const actual = action.type === 'APPROVE_ACTUAL';
    const reasons = approvalProblems(state, actual);
    requireValue(reasons.length === 0, reasons.join('；'));
    requireValue(p.evidence === state.scenario.commercial.evidenceId, '审批依据未对应本轮授权');
    const costCents = actual ? expectedFinance(state).actualCostCents : state.currentPlan.costCents;
    if (actual && usesPayableWorkflow(state)) {
      requireValue(p.reference === state.finance.invoice.reference && p.amountCents === costCents, '审批对象不是当前已核应付账单');
      requireValue(p.additionalCents === costCents - state.baselineApprovedCostCents, '实际费用增量须相对初批准基准核算');
      requireValue(p.contributionCents === state.scenario.commercial.salesCents - costCents, '实际费用对应贡献核算错误');
    }
    const record = { status: 'valid', role: 'A', planVersion: state.currentPlan.version, revision: state.revision, costCents, evidence: p.evidence, reason: action.reason, approvedAt: new Date().toISOString() };
    if (actual) {
      state.finance.actualApproval = { ...record, financeRevision: state.finance.revision,
        ...(usesPayableWorkflow(state) ? { basisBinding: invoiceBinding(state), invoiceReference: p.reference, additionalCents: p.additionalCents, contributionCents: p.contributionCents } : {}) };
      if (usesPayableWorkflow(state)) issuePaymentMaterial(state);
    }
    else {
      state.approvals.push(record); state.baselineApprovedCostCents ??= costCents;
      if (isCooperation(state)) {
        if (!state.competition.receivedEvents.length) state.cooperation.pendingNotice = state.scenario.competition.events[0].id;
        else issueOperationMaterial(state);
      }
    }
  } else if (action.type === 'ESCALATE_OVERBUDGET') {
    requireCurrent(state);
    requireValue(usesPayableWorkflow(state) && validPayableReview(state), '须先完成当前更正账单的应付复核');
    const expected = expectedFinance(state);
    const problems = financialApprovalProblems(state, expected.actualCostCents);
    requireValue(problems.length > 0, '当前应付费用在普通商务权限与贡献底线内，可直接批准，无须上级异常特批');
    requireValue(p.reference === state.finance.invoice.reference && p.amountCents === expected.actualCostCents, '特批上报对象或金额与当前已核应付不一致');
    state.finance.escalation = {
      reference: text(p.escalationReference || `YL-ESC-${state.currentPlan.version}`, '特批上报编号'),
      invoiceReference: p.reference,
      amountCents: expected.actualCostCents,
      additionalCents: expected.actualCostCents - state.baselineApprovedCostCents,
      contributionCents: expected.contributionCents,
      problems,
      basisBinding: invoiceBinding(state),
      planVersion: state.currentPlan.version,
      reason: action.reason,
      escalatedAt: new Date().toISOString(),
      status: 'pending_management_decision'
    };
  } else if (action.type === 'INITIAL_INVOICE_CHECK') {
    requireCurrent(state);
    requireValue(usesPayableWorkflow(state), '本任务没有独立的初账送审流程');
    checkInitialInvoice(state, p, action.reason);
  } else if (action.type === 'NOTICE') {
    requireCurrent(state);
    requireValue(validApproval(state), '须先由跨境商务主管正式批准当前方案，再登记发送客户通知');
    state.notice = { planVersion: state.currentPlan.version, revision: state.revision, content: text(p.content, '客户通知内容'), source: 'student_input', reference: text(p.reference, '客户通知编号'), recordedAt: new Date().toISOString() };
  } else if (action.type === 'DOCUMENT_REVIEW') {
    if (isCooperation(state)) requireValue(validApproval(state) && state.currentPlan.cooperationBinding, '先取得当前变更方案的跨境商务主管正式批准');
    requireCurrent(state); reviewDocuments(state, p, actor); state.closed = false;
    if (isCooperation(state)) issueSampleCorrections(state);
  } else if (action.type === 'WITHDRAW_DOCUMENT') {
    state.documents.history.push({ version: state.documents.version, fields: clone(state.documents.fields), review: clone(state.documents.review) });
    if (state.documents.review) state.documents.review.status = 'withdrawn';
    state.finance.review = null; state.closed = false;
  } else if (action.type === 'DOCUMENT_ERROR') {
    const field = state.documents.fields.find(f => f.id === p.id);
    requireValue(field, '单证字段不存在');
    state.documents.history.push({ version: state.documents.version, fields: clone(state.documents.fields), review: clone(state.documents.review) });
    state.documents.version++; field.value = p.value; field.checked = false; field.evidence = ''; field.reason = '';
    if (state.documents.review) state.documents.review.status = 'invalidated';
    state.finance.review = null; state.closed = false;
  } else if (action.type === 'SAMPLE_ERROR') {
    const task = state.scenario.materials.samples.find(v => v.id === p.id);
    requireValue(task, '样箱材料不存在');
    task.appearance = text(p.appearance, '观察记录');
    delete state.execution.samples[p.id]; state.closed = false; state.finance.review = null;
  } else if (action.type === 'CLOCK') {
    requireValue(time(p.at) >= time(state.clock), '业务时钟不能倒退；新一轮请复位情境');
    state.clock = p.at;
  } else if (action.type === 'ADVANCE_CLOCK') {
    requireCurrent(state);
    requireValue(state.execution.dispatches.some(d => d.planVersion === state.currentPlan.version), '先完成当前版本派运');
    requireValue(p.evidence === `YL-CLOCK-${state.currentPlan.version}`, '节点同步必须引用当前批次业务回执');
    state.clock = new Date(Math.max(time(state.clock), time(state.packet.closeAt))).toISOString();
    issueDeliveryMaterials(state);
  } else if (action.type === 'START_COMPETITION') {
    requireValue(!state.currentPlan && !state.competition?.active, '先发布新任务，再开始比赛');
    const participants = Object.fromEntries(['A', 'B', 'C', 'D'].map(role => [role, text(p.participants?.[role], `${role}岗位队员`)]));
    const count = new Set(Object.values(participants)).size;
    requireValue(count >= 2 && count <= 4, '参赛队员须为2至4人，四个岗位均需分配');
    state.competition = { active: true, instanceId: state.competition?.instanceId || FIXED_BATCH_ID, participants, receivedEvents: [], receivedAuthorizations: [], startedAt: new Date().toISOString() };
  } else if (action.type === 'END_COMPETITION') {
    requireValue(state.competition?.active, '当前不在比赛模式'); state.competition.active = false;
  } else if (action.type === 'ISSUE_RECEIPT') {
    requireCurrent(state); reviseReceipt(state, p);
    state.finance.revision++; state.finance.review = null; state.finance.actualApproval = null; state.closed = false;
  } else if (action.type === 'ACCEPT_LATE') {
    requireCurrent(state);
    const pod = state.execution.pods[p.orderId], order = state.scenario.orders.find(o => o.id === p.orderId);
    requireValue(pod && order && !receiptProblem(state, 'pod', pod), '先核适用的实际POD');
    const letter = evidenceRecord(state, 'late_agreement', p.reference, { orderId: p.orderId });
    const hours = (time(pod.deliveredAt) - time(order.deadlineAt)) / 3600000;
    requireValue(hours > 0 && hours <= letter.fields.maximumDelayHours, '实际迟到超出客户回函范围');
    requireValue(letter.fields.customerId === order.customerId, '客户回函对象不符');
    state.execution.lateAcceptances[p.orderId] = { orderId: p.orderId, reference: p.reference, planVersion: state.currentPlan.version, podBinding: canonical(pod), compensationCents: letter.fields.compensationCents, feePayer: letter.fields.feePayer, reason: action.reason };
    state.finance.revision++; state.finance.review = null; state.finance.actualApproval = null; state.closed = false;
  } else if (action.type === 'WITHDRAW_LATE') {
    requireValue(state.execution.lateAcceptances[p.orderId], '没有可撤回的异常结案确认');
    delete state.execution.lateAcceptances[p.orderId];
    state.finance.revision++; state.finance.review = null; state.finance.actualApproval = null; state.closed = false;
  } else if (action.type === 'WITHDRAW_RETURN' || action.type === 'WITHDRAW_POD') {
    const records = action.type === 'WITHDRAW_RETURN' ? state.execution.returns : state.execution.pods;
    const id = p.containerId || p.orderId;
    requireValue(records[id], '没有可撤回的凭证');
    delete records[id]; state.finance.revision++; state.finance.review = null; state.finance.actualApproval = null; state.closed = false;
  } else {
    requireCurrent(state);
    handleExecution(state, action, p, actor);
  }
  syncInitialInvoice(state);
  let auditInput = clone(p);
  if (action.type === 'SAVE_DOCUMENT_DRAFT') {
    const prior = original.documents.draft || original.documents.fields;
    const normalized = f => canonical({ value: String(f.value), evidence: f.evidence, reason: f.reason, checked: f.checked });
    auditInput = { count: p.fields.length, fields: p.fields.filter(f => normalized(f) !== normalized(prior.find(r => r.id === f.id))) };
  }
  state.audit.push({ sequence: state.audit.length + 1, actor: actor.role, operator: actor.name || actor.role, timestamp: new Date().toISOString(), businessClock: state.clock, action: action.type, reason: action.reason, evidence: p.evidence || p.reference || null, oldValue: before, newValue: { revision: state.revision, planVersion: state.currentPlan?.version || null, status: stage(state), costCents: state.currentPlan?.costCents || null }, change: { before: auditBefore, after: changeObject(state, action.type, p) }, input: auditInput, source: actor.role === 'teacher' ? 'simulated' : 'student_input' });
  return state;
}

function handleCooperation(state, action, p) {
  const types = ['ACCEPT_ORDER', 'PROPOSE_PLAN', 'SAVE_PROPOSAL_DRAFT', 'CHECK_INITIAL_LOADING', 'CHECK_CHANGE_BASIS', 'ASSESS_OPERATIONS', 'REVIEW_PROPOSAL', 'COMPLETE_OPERATIONS'];
  if (!types.includes(action.type)) return false;
  requireValue(isCooperation(state) && state.cooperation, '此操作仅适用于多岗协同批次');
  const c = state.cooperation, s = state.scenario, policy = s.cooperation;
  requireValue(!state.execution.dispatches.length, '已派运，协作候选和仓内作业依据已冻结');
  if (action.type === 'ACCEPT_ORDER') {
    requireValue(!state.currentPlan, '原订方案已提交，受理依据不能中途改写');
    requireValue(p.evidence === policy.intakeReference && p.orderCount === s.orders.length && p.destination === 'MODJO', '受理批次、票数、目的地或依据不符');
    requireValue(p.salesCents === s.commercial.salesCents && p.costCeilingCents === s.commercial.salesCents - s.commercial.minimumContributionCents && p.authorityCents === s.commercial.additionalAuthorityCents, '受理服务价、成本上限或追加权限核算错误');
    requireValue(time(p.deadlineAt) === time(s.orders.find(o => o.id === 'E01').deadlineAt), '急件交期未对应原委托');
    c.acceptance = { ...clone(p), reference: 'YL-ACCEPT-01', reason: action.reason, acceptedAt: new Date().toISOString() };
    return true;
  }
  requireValue(c.acceptance, '先由跨境商务主管完成委托受理');
  if (action.type === 'CHECK_INITIAL_LOADING') {
    requireValue(state.currentPlan && !state.planStale && !state.competition.receivedEvents.length, '须核尚未变更的原订方案');
    const container = state.currentPlan.containers.find(v => v.id === p.containerId);
    requireValue(container, '代表柜不存在');
    const representative = [...state.currentPlan.containers].sort((a, b) => b.orderIds.reduce((n, id) => n + s.orders.find(o => o.id === id).count, 0) - a.orderIds.reduce((n, id) => n + s.orders.find(o => o.id === id).count, 0))[0];
    requireValue(container.id === representative.id, '须核原订托盘数最多的代表柜');
    const count = container.orderIds.reduce((n, id) => n + s.orders.find(o => o.id === id).count, 0);
    const box = s.containers.find(v => v.id === container.type);
    requireValue(p.evidence === policy.reservationReference && p.planVersion === state.currentPlan.version && p.count === count && p.grossG === container.grossG && p.vgmG === container.grossG + box.tareG && p.vgmG <= box.maxGrossG && container.loading.status === 'verified', '代表柜件数、毛重、VGM、装载或原订依据核验错误');
    c.initialLoading = { ...clone(p), planVersion: state.currentPlan.version, reason: action.reason };
    return true;
  }
  requireValue(state.competition.receivedEvents.includes('E-EVT-01'), '先接收本轮小柜取消通知');
  if (action.type === 'SAVE_PROPOSAL_DRAFT') {
    requireValue(Array.isArray(p.groups) && p.groups.length === 4, '分柜草稿须保留四个柜位');
    const ids = p.groups.flatMap(g => g.orderIds || []);
    requireValue(ids.every(id => s.orders.some(o => o.id === id)) && new Set(ids).size === ids.length, '草稿订单无效或重复');
    requireValue(p.groups.every(g => Array.isArray(g.orderIds) && (!g.type || s.containers.some(v => v.id === g.type)) && (!g.serviceId || s.services.some(v => v.id === g.serviceId))), '草稿箱型或服务无效');
    c.proposalDraft = { groups: clone(p.groups), revision: state.revision, note: typeof p.note === 'string' ? p.note : '' };
    return true;
  }
  if (action.type === 'PROPOSE_PLAN') {
    const groups = normalizeGroups(s, p.groups);
    if (c.proposal) c.history.push(clone({ proposal: c.proposal, basis: c.basis, operations: c.operations, commercialReview: c.commercialReview }));
    c.proposalSequence++;
    const preview = optimize(s, { alternatives: 1, fixedGroups: groups, fixServices: true, preserveSlots: true });
    c.proposal = { reference: `YL-CAND-${c.proposalSequence}`, groups, reason: action.reason,
      transportPreview: { status: preview.status, plans: preview.plans, reasons: [...new Set([...preview.reasons, ...(preview.status === 'optimal' ? [] : (preview.excluded || []).flatMap(row => row.reasons))])], binding: preview.binding } };
    c.proposalDraft = { groups: clone(groups), revision: state.revision, note: action.reason };
    c.basis = null; c.operations = null; c.commercialReview = null; c.actualOperations = null;
    invalidate(state, '联运规划专员发布新的分柜候选，原跨岗意见不再适用');
    return true;
  }
  if (action.type === 'COMPLETE_OPERATIONS') {
    requireValue(validApproval(state) && validDocumentReview(state) && state.currentPlan.cooperationBinding === planningBinding(state), '作业完成须对应当前批准、正式单证及候选依据');
    const missing = dispatchProblems(state).filter(reason => reason !== '当前换柜作业尚未按签发凭证核验完成');
    requireValue(!missing.length, missing.join('；'));
    const proof = evidenceRecord(state, 'change_operation', p.reference);
    requireValue(p.durationHours === proof.fields.durationHours && p.chargeCents === proof.fields.chargeCents, '作业耗时或合法班组费与当前回执不符');
    c.actualOperations = { reference: proof.reference, fields: clone(proof.fields), planVersion: state.currentPlan.version, revision: state.revision, source: 'student_input', reason: action.reason };
    state.finance.revision++; state.finance.review = null; state.finance.actualApproval = null;
    return true;
  }
  requireValue(c.proposal?.transportPreview.status === 'optimal' && p.proposalReference === c.proposal.reference, '须引用已通过采购可行性验证的当前候选');
  requireValue(!state.currentPlan?.cooperationBinding || state.planStale, '正式候选意见已冻结，需由联运规划专员先发布新的变更候选');
  if (action.type === 'CHECK_CHANGE_BASIS') {
    requireValue(p.evidence === policy.clauseReference && policy.movementClause.wholePalletOnly && policy.movementClause.preparationBeforeFinalDocuments && p.wholePalletOnly === true && p.noSplit === true && p.preparationOnly === true, '须核整托、不拆托及仅隔离准备的原始作业条件');
    c.basis = { ...clone(p), reference: `YL-PRECHECK-${c.proposalSequence}`, binding: proposalBinding(state), reason: action.reason };
    c.operations = null; c.commercialReview = null; state.solveResult = null;
    return true;
  }
  requireValue(validChangeBasis(state), '先由单证合规专员核当前候选作业依据');
  if (action.type === 'ASSESS_OPERATIONS') {
    requireValue(p.evidence === policy.operationReference, '作业评估须引用当前排班与班组报价');
    const estimate = operationEstimate(s, p.method, c.proposal.groups);
    requireValue(p.durationHours === estimate.durationHours && p.chargeCents === estimate.chargeCents, '作业耗时或追加费核算错误，不能手改原始工时与报价');
    c.operations = { ...estimate, ...operationWindow(s, c.proposal.groups, estimate.durationHours),
      reference: `YL-ASSESS-${c.proposalSequence}-${p.method}`, evidence: p.evidence,
      binding: proposalBinding(state), basisReference: c.basis.reference, reason: action.reason };
    c.commercialReview = null; state.solveResult = null;
    return true;
  }
  if (action.type === 'REVIEW_PROPOSAL') {
    requireValue(validOperationAssessment(state), '先由履约调度专员登记候选作业评估');
    const cost = proposalCost(state);
    requireValue(p.evidence === s.commercial.evidenceId && p.amountCents === cost.totalCents && p.additionalCents === cost.totalCents - state.baselineApprovedCostCents && p.contributionCents === s.commercial.salesCents - cost.totalCents, '候选总预算、相对初批追加或贡献核算错误');
    const issues = financialApprovalProblems(state, cost.totalCents);
    const decision = issues.length ? 'return' : c.operations.feasible ? 'ready' : 'hold';
    requireValue(p.decision === decision, '候选判断须同时对应费用权限与作业可执行性');
    c.commercialReview = { ...clone(p), binding: planningBinding(state), costs: cost, issues, reason: action.reason };
    state.solveResult = null;
    return true;
  }
  return false;
}

function changeObject(state, type, p) {
  const cooperationSlots = { ACCEPT_ORDER: 'acceptance', SAVE_PROPOSAL_DRAFT: 'proposalDraft', CHECK_INITIAL_LOADING: 'initialLoading', CHECK_CHANGE_BASIS: 'basis', ASSESS_OPERATIONS: 'operations', REVIEW_PROPOSAL: 'commercialReview', COMPLETE_OPERATIONS: 'actualOperations' };
  if (cooperationSlots[type]) return clone(state.cooperation?.[cooperationSlots[type]] || null);
  if (type === 'PROPOSE_PLAN') return clone({ proposal: state.cooperation.proposal, basisReference: state.cooperation.basis?.reference || null, operationReference: state.cooperation.operations?.reference || null, commercialDecision: state.cooperation.commercialReview?.decision || null });
  if (['UPDATE_SCENARIO', 'EVENT', 'RECEIVE_EVENT', 'RECEIVE_AUTHORIZATION'].includes(type)) return clone(state.scenario);
  if (['DOCUMENT_REVIEW', 'DOCUMENT_ERROR', 'WITHDRAW_DOCUMENT'].includes(type)) return clone({ version: state.documents.version, fields: state.documents.fields, review: state.documents.review });
  if (type === 'CLOCK' || type === 'ADVANCE_CLOCK') return state.clock;
  if (['START_COMPETITION', 'END_COMPETITION'].includes(type)) return clone(state.competition);
  if (type === 'ISSUE_RECEIPT') return clone(state.packet);
  if (['ACCEPT_LATE', 'WITHDRAW_LATE'].includes(type)) return clone(state.execution.lateAcceptances[p.orderId] || null);
  if (['POD', 'WITHDRAW_POD'].includes(type)) return clone(state.execution.pods[p.orderId] || null);
  if (['RETURN', 'WITHDRAW_RETURN'].includes(type)) return clone(state.execution.returns[p.containerId] || null);
  if (type === 'SAMPLE') return clone(state.execution.samples[p.id] || null);
  if (type === 'LOADING') return clone(state.execution.loading[p.containerId] || null);
  if (['LEDGER', 'DISPUTE', 'INVOICE', 'PAYABLE_REVIEW', 'INITIAL_INVOICE_CHECK', 'FEE_REVIEW', 'APPROVE_ACTUAL', 'ESCALATE_OVERBUDGET'].includes(type)) return clone(state.finance);
  return clone({ planVersion: state.currentPlan?.version || null, documentVersion: state.documents.version, status: stage(state) });
}

function handleExecution(state, action, p) {
  const plan = state.currentPlan;
  const container = p.containerId ? plan.containers.find(c => c.id === p.containerId) : null;
  if (action.type === 'CARRIER') {
    const proof = evidenceRecord(state, 'booking', p.reference);
    requireValue(p.evidence === proof.evidenceId, '承运确认来源不适用');
    state.execution.carrier = { ...clone(p), planVersion: plan.version, assignment: plan.containers.map(c => ({ id: c.id, orderIds: c.orderIds, type: c.type, serviceId: c.serviceId, inlandId: c.inlandId || null })), source: 'simulated' };
  } else if (action.type === 'LOADING') {
    requireValue(container, '集装箱不存在');
    integer(p.count, '理货件数', 1); integer(p.grossG, '报告毛重', 1); integer(p.vgmG, '报告VGM', 1);
    const box = state.scenario.containers.find(v => v.id === container.type);
    const count = container.orderIds.reduce((n, id) => n + state.scenario.orders.find(o => o.id === id).count, 0);
    requireValue(p.count === count && p.grossG === container.grossG && p.vgmG === p.grossG + box.tareG && p.vgmG <= box.maxGrossG, '理货件数、毛重或VGM与当前方案不一致');
    text(p.reference, '理货与计量回执'); text(p.seal, '集装箱封志号');
    const proof = evidenceRecord(state, 'tally', p.reference, { containerId: container.id });
    requireValue(p.evidence === proof.evidenceId && p.seal === proof.fields.seal && p.count === proof.fields.count && p.grossG === proof.fields.grossG && p.vgmG === proof.fields.vgmG, '理货/计量值与已签发的本批次材料不一致');
    state.execution.loading[container.id] = { ...clone(p), planVersion: plan.version, source: 'simulated' };
  } else if (action.type === 'SAMPLE') {
    const task = sampleTasks(state).find(t => t.id === p.id);
    requireValue(task, '出运货件不存在');
    requireValue(p.observedContainer === task.label_container && p.appearance === task.appearance, '核验观察值与原货件记录不一致，不能覆盖原异常');
    const resolved = sampleResolved(task, p);
    if (isCooperation(state)) {
      if (p.resolution === '已改柜号') {
        requireValue(validDocumentReview(state), '先由单证合规专员完成当前单证并签发更正标签');
        const correction = evidenceRecord(state, 'sample_correction', p.reference, { orderId: task.order });
        requireValue(correction.fields.sampleId === task.id && correction.fields.correctedContainer === p.correctedContainer, '更正标签依据未覆盖此件或当前柜位');
      } else if (p.resolution === '正常') requireValue(p.reference === task.reference, '正常货件也须引用本件原箱唛编号');
    }
    requireValue(['正常', '已改柜号', '换包已确认', '隔离待处理'].includes(p.resolution), '货件处理结果无效');
    state.execution.samples[task.id] = { ...clone(p), resolved, containerId: task.expectedContainer, planVersion: plan.version, source: 'student_input' };
    state.closed = false; state.finance.review = null;
  } else if (action.type === 'DISPATCH') {
    requireValue(dispatchProblems(state).length === 0, dispatchProblems(state).join('；'));
    text(p.reference, '派运指令编号');
    requireValue(!state.execution.dispatches.some(d => d.planVersion === plan.version), '该方案已提交派运，不重复执行');
    if (!state.execution.snapshot) state.execution.snapshot = { binding: transportBinding(state.scenario), plan: clone(plan),
      materials: currentMaterials(state, 'tally').filter(r => Object.values(state.execution.loading).some(l => l.reference === r.reference)).map(clone) };
    state.execution.dispatches.push({
      id: p.reference, planVersion: plan.version, at: state.clock,
      dispatchMode: isCooperation(state) ? 'staggered_wave_authorization' : 'standard',
      legs: plan.containers.map(c => {
        const wave = containerWaveInfo(state.scenario, c, state.clock);
        return {
          containerId: c.id, orderIds: clone(c.orderIds), serviceId: c.serviceId, inlandId: c.inlandId || 'ORIGINAL',
          cargoReadyAt: wave.cargoReadyAt, cutoffAt: c.cutoffAt, departureAt: c.departureAt,
          releaseMode: wave.releaseMode, waveLabel: wave.waveLabel,
          expectedDeliveryAt: c.deliveryAt, expectedReturnAt: c.expectedReturnAt || null
        };
      }),
      carrierReference: state.execution.carrier.reference, approvalVersion: plan.version, documentVersion: state.documents.review.documentVersion, source: 'simulated'
    });
  } else if (action.type === 'POD' || action.type === 'RETURN') {
    requireValue(state.execution.dispatches.some(d => d.planVersion === plan.version) && dispatchProblems(state).length === 0, '缺少适用的有效派运或复核');
    text(p.reference, '凭证编号');
    if (action.type === 'POD') {
      const order = state.scenario.orders.find(o => o.id === p.orderId);
      const box = plan.containers.find(c => c.orderIds.includes(p.orderId));
      requireValue(order && p.containerId === box.id && p.count === order.count, 'POD订单、柜号或签收件数不一致');
      requireValue(time(p.deliveredAt) >= time(box.releaseAt) && time(p.deliveredAt) <= time(state.clock), '签收早于放行或晚于当前业务时钟');
      const problem = receiptProblem(state, 'pod', p); requireValue(!problem, problem);
      state.execution.pods[p.orderId] = { ...clone(p), planVersion: plan.version, source: 'simulated' };
      delete state.execution.lateAcceptances[p.orderId];
    } else {
      requireValue(container, '返空柜不存在');
      requireValue(container.orderIds.every(id => receiptValid(state, 'pod', state.execution.pods[id])), '该柜订单尚未全部签收或凭证尚未核验');
      const lastPod = Math.max(...container.orderIds.map(id => time(state.execution.pods[id].deliveredAt)));
      requireValue(time(p.returnAt) >= lastPod && time(p.returnAt) <= time(state.clock), '返空早于签收或晚于业务时钟');
      integer(p.dailyFeeCents, '箱费日费率'); time(p.freeUntilAt, '免费期截止');
      const problem = receiptProblem(state, 'return', p); requireValue(!problem, problem);
      state.execution.returns[container.id] = { ...clone(p), boxFeeCents: detentionCents(p.returnAt, p.freeUntilAt, p.dailyFeeCents), planVersion: plan.version, source: 'simulated' };
    }
    state.finance.revision++; state.finance.review = null; state.finance.actualApproval = null; state.closed = false;
  } else if (action.type === 'LEDGER') {
    recordLedger(state, p);
  } else if (action.type === 'DISPUTE') {
    const invoice = invoiceSeed(state);
    requireValue(invoice.duplicateCents !== null, '先核验全部返空计费依据，再生成本批次对账材料');
    requireValue(p.duplicateCents === invoice.duplicateCents && p.evidence === financeReferences(state).dispute, '重复收费识别金额或依据错误');
    if (usesPayableWorkflow(state)) {
      requireValue(validInitialCheck(state), '先由跨境商务主管核初账、退回核查或送单证合规查证');
      requireValue(p.reference === financeReferences(state).initial, '异议未对应当前初账');
      const quote = evidenceRecord(state, 'quote', p.evidence), seen = new Set(), duplicateIds = [];
      for (const row of invoice.lines) { if (seen.has(row.chargeId)) duplicateIds.push(row.chargeId); seen.add(row.chargeId); }
      requireValue(p.chargeId === (duplicateIds[0] || ''), '须定位当前重复列收的收费识别码');
      if (duplicateIds.length) requireValue(quote.fields.lines.some(r => `${quote.fields.containerId}:${r.code}` === p.chargeId && r.cents === p.duplicateCents), '所选报价不能证明该收费已包含');
    }
    state.finance.dispute = { ...clone(p), planVersion: plan.version, invoiceTotalCents: invoice.totalCents, source: 'student_input',
      ...(usesPayableWorkflow(state) ? { basisBinding: invoiceBinding(state) } : {}) };
    if (usesPayableWorkflow(state)) issueCorrectedInvoice(state);
  } else if (action.type === 'INVOICE') {
    const invoice = invoiceSeed(state);
    requireValue(state.finance.dispute?.planVersion === plan.version, '先由单证合规专员提出有依据的对账异议');
    requireValue(p.amountCents === invoice.correctedCents && p.evidence === financeReferences(state).correction, '修订账单金额或更正确认不适用');
    text(p.reference, '修订账单回执');
    if (usesPayableWorkflow(state)) {
      const proof = evidenceRecord(state, 'corrected_invoice', p.reference);
      requireValue(proof.basisBinding === invoiceBinding(state) && proof.fields.totalCents === p.amountCents, '更正确认金额或费用依据不适用');
      state.finance.payableReview = null; state.finance.actualApproval = null;
    }
    state.finance.revision++;
    state.finance.invoice = { ...clone(p), planVersion: plan.version, source: 'simulated',
      ...(usesPayableWorkflow(state) ? { basisBinding: invoiceBinding(state) } : {}) }; state.finance.review = null; state.closed = false;
  } else if (action.type === 'PAYABLE_REVIEW') {
    requireValue(usesPayableWorkflow(state), '本任务没有独立应付复核流程');
    const errors = payableProblems(state);
    requireValue(errors.length === 0, errors.join('；'));
    requireValue(p.reference === state.finance.invoice.reference && p.amountCents === expectedFinance(state).actualCostCents, '应付复核金额或更正账单不一致');
    state.finance.payableReview = { ...clone(p), basisBinding: invoiceBinding(state), planVersion: plan.version, reason: action.reason, reviewedAt: new Date().toISOString() };
    state.finance.actualApproval = null; state.finance.review = null; state.closed = false;
  } else if (action.type === 'FEE_REVIEW') {
    if (usesPayableWorkflow(state)) requireValue(validActualApproval(state), '先完成当前应付费用批准和支付核验');
    const errors = ledgerProblems(state);
    requireValue(errors.length === 0, errors.join('；'));
    requireValue(state.finance.invoice?.planVersion === plan.version && state.finance.invoice.amountCents === expectedFinance(state).actualCostCents, '修订账单与实际费用尚未核清');
    requireValue(p.evidence === financeReferences(state).review, '费用复核必须对应收付凭证与修订账单');
    state.finance.review = { planVersion: plan.version, revision: state.finance.revision, evidence: p.evidence, source: 'student_input' };
  } else if (action.type === 'CLOSE') {
    const errors = closeProblems(state);
    requireValue(errors.length === 0, errors.join('；'));
    state.closed = true;
    state.closureHistory.push({ planVersion: plan.version, documentVersion: `D${state.documents.version}`, clock: state.clock, financials: expectedFinance(state), source: 'computed' });
  }
}

export function hydrateTraining(value) {
  requireValue(value?.schemaVersion === 2, '旧版存档不能恢复新版权限；请保留为历史资料并发布1.2新任务');
  validateScenario(value.scenario, { allowIncomplete: true });
  requireValue(Array.isArray(value.audit) && Array.isArray(value.planHistory) && value.execution && value.finance && value.documents, '训练存档结构不完整');
  const state = clone(value);
  for (const plan of [...state.planHistory, ...(state.currentPlan ? [state.currentPlan] : [])]) {
    requireValue(/^P\d+$/.test(plan.version), '存档方案版本格式无效'); integer(plan.costCents, '存档方案成本');
  }
  integer(state.documents.version, '存档单证版本', 1);
  requireValue(state.packetHistory && state.execution.lateAcceptances && (!state.currentPlan || state.packet), '缺少新版本的材料与执行结构');
  if (state.execution.snapshot) requireValue(transportBinding(state.scenario) === state.execution.snapshot.binding, '存档运输快照不一致');
  const fieldIds = documentExpectationsForImport(state).map(f => f.id).sort().join('|');
  requireValue(state.documents.fields.map(f => f.id).sort().join('|') === fieldIds, '存档单证字段无效');
  // Imported snapshots are data, not authority: all approvals and reviews require reconfirmation.
  invalidate(state, '导入存档后需重新求解、审批与复核');
  if (state.competition) state.competition.active = false;
  return state;
}

function documentExpectationsForImport(state) {
  return createDocuments(state.scenario, { plan: state.currentPlan, packet: state.packet }).fields;
}

export function recordFailure(state, action, actor, error) {
  const next = clone(state);
  next.audit.push({ sequence: next.audit.length + 1, actor: actor.role, operator: actor.name || actor.role, timestamp: new Date().toISOString(), businessClock: next.clock, action: `REJECTED_${action.type}`, reason: action.reason || '操作被阻止', evidence: action.payload?.evidence || null, error: error.message, code: error.code || 'ERROR', input: clone(action.payload || {}), source: 'student_input' });
  return next;
}
