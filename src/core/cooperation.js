import { canonical, clone, detentionCents, integer, requireValue, time } from './values.js';

export const isCooperation = value => (value.scenario || value).cooperation?.id === 'cooperation-v1';
export const groupKey = group => `${group.type}:${[...group.orderIds].sort().join('/')}`;

export function validateCooperation(s) {
  if (!isCooperation(s)) return;
  const c = s.cooperation;
  for (const key of ['intakeReference', 'reservationReference', 'clauseReference', 'operationReference', 'forecastReference']) requireValue(typeof c[key] === 'string' && c[key].trim(), `缺少协作依据${key}`);
  for (const key of ['documentHours', 'stagingHours', 'releaseHours', 'parallelChargeCents']) integer(c.operationPolicy[key], key, 1);
  integer(c.returnForecast.lateHours, '预计晚返空小时数', 1);
  normalizeGroups(s, c.initialGroups);
}

export function createCooperation(s) {
  validateCooperation(s);
  return {
    acceptance: null, initialLoading: null, pendingNotice: null,
    proposalSequence: 0, proposal: null, proposalDraft: null, history: [],
    basis: null, operations: null, commercialReview: null, actualOperations: null,
    originalSamples: s.orders.map(o => ({
      id: `SAMPLE-${o.id}`, order: o.id,
      label_container: `C${String(s.cooperation.initialGroups.findIndex(g => g.orderIds.includes(o.id)) + 1).padStart(2, '0')}`,
      appearance: '完好', reference: `YL-CARGO-${o.id}`, source: 'simulated'
    }))
  };
}

export function normalizeGroups(s, input) {
  requireValue(Array.isArray(input) && input.length === 4, '必须明确填写四个柜位');
  const groups = input.map(g => {
    requireValue(s.containers.some(c => c.id === g.type) && s.services.some(v => v.id === g.serviceId), '箱型或承运服务无效');
    requireValue(Array.isArray(g.orderIds) && g.orderIds.length && g.orderIds.every(id => s.orders.some(o => o.id === id)), '每柜须有本批订单');
    return { type: g.type, serviceId: g.serviceId, orderIds: s.orders.filter(o => g.orderIds.includes(o.id)).map(o => o.id) };
  });
  const ids = input.flatMap(g => g.orderIds);
  requireValue(ids.length === s.orders.length && new Set(ids).size === s.orders.length, '八票必须全部覆盖且不得重复');
  return groups;
}

export function groupsChanged(s, groups) {
  const original = new Set(s.cooperation.initialGroups.map(groupKey));
  return groups.some(g => !original.has(groupKey(g)));
}

export function operationEstimate(s, method, groups) {
  const changed = groupsChanged(s, groups);
  if (!changed) {
    requireValue(method === 'unchanged', '未改变分柜与箱型，应按无需仓内换柜核验');
    return { method, durationHours: 0, chargeCents: 0 };
  }
  requireValue(['sequential', 'parallel'].includes(method), '须明确采用顺序或并行作业');
  const p = s.cooperation.operationPolicy;
  return { method,
    durationHours: (method === 'parallel' ? Math.max(p.documentHours, p.stagingHours) : p.documentHours + p.stagingHours) + p.releaseHours,
    chargeCents: method === 'parallel' ? p.parallelChargeCents : 0 };
}

export function operationWindow(s, groups, durationHours) {
  const original = new Set(s.cooperation.initialGroups.map(groupKey));
  const changed = groups.filter(g => !original.has(groupKey(g)));
  const windows = changed.map(g => {
    const readyAt = Math.max(...g.orderIds.map(id => time(s.orders.find(o => o.id === id).readyAt))) + s.originOperationHours * 3600000;
    const cutoffAt = s.services.find(v => v.id === g.serviceId).cutoffAt;
    return { group: groupKey(g), serviceId: g.serviceId, readyAt: new Date(readyAt).toISOString(), cutoffAt,
      availableHours: (time(cutoffAt) - readyAt) / 3600000,
      finishAt: new Date(readyAt + durationHours * 3600000).toISOString(),
      marginHours: (time(cutoffAt) - readyAt) / 3600000 - durationHours };
  });
  return { windows, feasible: windows.every(w => w.marginHours >= 0), marginHours: windows.length ? Math.min(...windows.map(w => w.marginHours)) : null };
}

export function forecastForGroups(s, groups) {
  const p = s.cooperation.returnForecast;
  const target = groups.find(g => g.serviceId === p.serviceId && g.type === p.containerType);
  if (!target) return { group: null, cents: 0, evidence: s.cooperation.forecastReference };
  const terms = s.materials.returnTerms.find(t => t.serviceId === p.serviceId);
  requireValue(terms && terms.dailyFees[p.containerType] !== undefined, '预算缺少适用箱费条款');
  return { group: groupKey(target), cents: detentionCents(new Date(p.lateHours * 3600000).toISOString(), new Date(0).toISOString(), terms.dailyFees[p.containerType]), evidence: s.cooperation.forecastReference };
}

export function proposalBinding(state) {
  const p = state.cooperation?.proposal;
  return p ? canonical({ revision: state.revision, reference: p.reference, groups: p.groups }) : null;
}

export const validChangeBasis = state => !!state.cooperation?.basis && state.cooperation.basis.binding === proposalBinding(state);
export const validOperationAssessment = state => !!state.cooperation?.operations && validChangeBasis(state) && state.cooperation.operations.binding === proposalBinding(state) && state.cooperation.operations.basisReference === state.cooperation.basis.reference;
export const validCommercialReview = state => !!state.cooperation?.commercialReview && state.cooperation.commercialReview.binding === planningBinding(state);

export function proposalCost(state) {
  requireValue(state.cooperation?.proposal?.transportPreview.status === 'optimal' && validOperationAssessment(state), '先完成候选采购验证与履约调度作业评估');
  const transportCents = state.cooperation.proposal.transportPreview.plans[0].costCents;
  const operationCents = state.cooperation.operations.chargeCents;
  const reserveCents = forecastForGroups(state.scenario, state.cooperation.proposal.groups).cents;
  return { transportCents, operationCents, reserveCents, totalCents: transportCents + operationCents + reserveCents };
}

export function planningOptions(state) {
  if (!isCooperation(state)) return {};
  requireValue(state.cooperation?.acceptance, '先由跨境商务主管核受理条件并签发受理单');
  if (!state.competition.receivedEvents.length) return { alternatives: 1, fixedGroups: clone(state.scenario.cooperation.initialGroups), fixServices: true, preserveSlots: true };
  requireValue(state.cooperation.proposal, '先由联运规划专员发布手工分柜候选');
  requireValue(validChangeBasis(state), '先由单证合规专员核候选的整托移动与隔离作业依据');
  requireValue(validOperationAssessment(state), '先由履约调度专员登记本候选的作业评估');
  requireValue(state.cooperation.operations.feasible, '当前作业排程赶不上截港，须调整候选或作业安排');
  requireValue(validCommercialReview(state) && state.cooperation.commercialReview.decision === 'ready', '先由跨境商务主管核候选总预算与权限并同意送审');
  const groups = state.cooperation.proposal.groups;
  return { alternatives: 1, fixedGroups: clone(groups), fixServices: true, preserveSlots: true, operations: {
    initialGroupKeys: state.scenario.cooperation.initialGroups.map(groupKey),
    durationHours: state.cooperation.operations.durationHours,
    chargeCents: state.cooperation.operations.chargeCents,
    reserve: forecastForGroups(state.scenario, groups),
    binding: canonical({ proposal: proposalBinding(state), basis: state.cooperation.basis, operations: state.cooperation.operations })
  } };
}

export function operationCompletionValid(state) {
  const r = state.cooperation?.actualOperations;
  if (!r || !state.currentPlan || r.planVersion !== state.currentPlan.version || r.revision !== state.revision) return false;
  const proof = state.packet?.records.find(m => m.kind === 'change_operation' && !m.withdrawn && m.reference === r.reference && m.planVersion === state.currentPlan.version);
  return !!proof && canonical(proof.fields) === canonical(r.fields);
}

export function cooperationBlockers(state, execution = false) {
  if (!isCooperation(state)) return [];
  const c = state.cooperation, problems = [];
  if (!c?.acceptance) problems.push('缺少跨境商务主管受理单');
  if (!state.competition.receivedEvents.length) {
    if (c?.pendingNotice) problems.push('承运取消通知尚未处理，原订方案暂停派运');
    if (!c?.initialLoading || c.initialLoading.planVersion !== state.currentPlan?.version) problems.push('缺少履约调度原订代表柜预验意见');
  } else {
    if (!validChangeBasis(state)) problems.push('缺少当前候选单证合规变更预核');
    if (!validOperationAssessment(state) || !c.operations.feasible) problems.push('缺少当前候选可执行的履约调度作业评估');
    if (!validCommercialReview(state) || c.commercialReview.decision !== 'ready') problems.push('缺少跨境商务主管当前候选判断');
    if (state.currentPlan?.cooperationBinding !== planningBinding(state)) problems.push('正式方案未对应当前候选与作业依据');
    if (execution && !operationCompletionValid(state)) problems.push('当前换柜作业尚未按签发凭证核验完成');
  }
  return problems;
}

export function planningBinding(state) {
  if (!validChangeBasis(state) || !validOperationAssessment(state)) return null;
  return canonical({ proposal: proposalBinding(state), basis: state.cooperation.basis, operations: state.cooperation.operations });
}
