import { canonical, clone, requireValue, text, integer, displayTime } from './values.js';
import { documentExpectations } from './documents.js';
import { currentMaterials } from './materials.js';
import { forecastForGroups, groupsChanged } from './cooperation.js';
import { expectedFinance } from './finance.js';

export const ACTION_LABELS = {
  RESET_COMPETITION: '跨境商务主管重置业务批次',
  ACCEPT_ORDER: '跨境商务主管签发运输委托受理单',
  SOLVE: '联运规划专员运行 0/1 整数规划求解',
  SUBMIT_PLAN: '联运规划专员提交正式联运方案',
  CHECK_INITIAL_LOADING: '履约调度专员登记原订代表柜 VGM 预验',
  APPROVE: '跨境商务主管批准当前正式方案',
  NOTICE: '跨境商务主管发送客户履约通知',
  RECEIVE_EVENT: '联运规划专员接收承运箱位变更通知',
  RECEIVE_AUTHORIZATION: '跨境商务主管接收客户/上级授权批复',
  SAVE_PROPOSAL_DRAFT: '联运规划专员保存分柜重规划草案',
  PROPOSE_PLAN: '联运规划专员发布分柜候选并核采购',
  CHECK_CHANGE_BASIS: '单证合规专员签发整托移柜条款预核',
  ASSESS_OPERATIONS: '履约调度专员登记作业排程与截港评估',
  REVIEW_PROPOSAL: '跨境商务主管审定候选预算与权限',
  DOCUMENT_PREFLIGHT: '单证合规专员提取本组源凭证并定位差异',
  SAVE_DOCUMENT_DRAFT: '单证合规专员保存单证核验草稿',
  APPLY_DOCUMENT_SUGGESTION: '单证合规专员核源后逐项采纳修订建议',
  DOCUMENT_REVIEW: '单证合规专员提交 13 组 89 项正式复核',
  WITHDRAW_DOCUMENT: '单证合规专员撤回单证复核重核',
  CARRIER: '履约调度专员核验承运订舱回执',
  LOADING: '履约调度专员提交整柜理货与 VGM 核验',
  SAMPLE: '履约调度专员提交货件人工复核',
  SCAN_SAMPLE: '履约调度专员扫码复验出运货件（含外观核对）',
  COMPLETE_OPERATIONS: '履约调度专员核验换柜排程预核与班组费依据',
  DISPATCH: '履约调度专员签发全批门禁预核与分船期派运授权',
  ADVANCE_CLOCK: '履约调度专员同步在途签收与返空节点',
  POD: '履约调度专员核验莫焦干港 POD 签收',
  RETURN: '履约调度专员核验集装箱返空与箱使费',
  INITIAL_INVOICE_CHECK: '跨境商务主管核验初账并判断退回查证',
  DISPUTE: '单证合规专员凭同柜同码报价提交异议',
  INVOICE: '履约调度专员核验结算中心更正账单',
  PAYABLE_REVIEW: '单证合规专员复核确认更正应付费用',
  APPROVE_ACTUAL: '跨境商务主管批准已核实际应付费用',
  ESCALATE_OVERBUDGET: '跨境商务主管提交超权限/破底线费用上级特批上报',
  LEDGER: '履约调度专员登记支付水单与财务核销',
  FEE_REVIEW: '单证合规专员完成最终费用核销复核',
  CLOSE: '履约调度专员提交全批次闭单结案',
  RECORD_RESOURCE_USE: '跨境商务主管登记电子化无纸流转台账',
  RESTORE_STANDARD: '系统同步批次快照',
  ACCEPT_LATE: '跨境商务主管登记客户迟到异常结案',
  WITHDRAW_POD: '履约调度专员撤回签收凭证重核',
  WITHDRAW_RETURN: '履约调度专员撤回返空凭证重核',
  WITHDRAW_LATE: '跨境商务主管撤回迟到结案确认',
  REJECTED_SCAN_SAMPLE: '履约调度专员扫码校验拦截',
  REJECTED_COMPLETE_OPERATIONS: '履约调度专员拦截不符工时或班组费',
  REJECTED_DISPATCH: '履约调度专员前置条件未齐阻断授权',
  REJECTED_APPROVE: '跨境商务主管超权或条件未齐阻断审批',
  REJECTED_APPROVE_ACTUAL: '跨境商务主管实际费用超权阻断批款',
  REJECTED_ESCALATE_OVERBUDGET: '跨境商务主管特批上报条件不符阻断提交',
  REJECTED_NOTICE: '跨境商务主管未批准前阻断登记正式通知',
  REJECTED_DOCUMENT_REVIEW: '单证合规专员单证差异未清阻断签发',
  REJECTED_CLOSE: '履约调度专员结案条件未齐阻断闭单',
  REJECTED_ASSESS_OPERATIONS: '履约调度专员排程数据不符阻断登记',
  REJECTED_REVIEW_PROPOSAL: '跨境商务主管预算口径不符阻断提交'
};

export function actionLabel(code, entry = null) {
  if (!code) return '未知操作';
  if (code === 'REJECTED_SCAN_SAMPLE' && entry) {
    if (entry.code === 'SCAN_WRONG_CONTAINER' || /柜位不符/.test(entry.error || '')) return '履约调度专员扫码拦截错柜货件并隔离';
    if (entry.code === 'SCAN_DUPLICATE' || /不重复登记/.test(entry.error || '')) return '履约调度专员重复扫码防呆拦截（不重复登记）';
    if (entry.code === 'SCAN_IME_ERROR' || /中文输入法/.test(entry.error || '')) return '履约调度专员全角/中文输入法防呆拦截';
    return '履约调度专员扫码格式或前置条件拦截';
  }
  if (ACTION_LABELS[code]) return ACTION_LABELS[code];
  if (code.startsWith('REJECTED_')) {
    const base = ACTION_LABELS[code.slice(9)];
    return base ? `系统拦截：${base}` : `系统防错拦截（${code.slice(9)}）`;
  }
  return code;
}

function extractSampleIdFromCode(code) {
  const raw = String(code || '').trim();
  if (!raw) return '';
  if (raw.includes('|')) return raw.split('|')[3] || '';
  const upper = raw.toUpperCase();
  if (upper.startsWith('TB-')) {
    const order = upper.split('-')[3] || '';
    return /^E\d+$/.test(order) ? `SAMPLE-${order}` : order;
  }
  return '';
}

export function scanRejectStats(state) {
  const rejected = (state.audit || []).filter(a => a.action === 'REJECTED_SCAN_SAMPLE');
  const wrongEvents = rejected.filter(a => a.code === 'SCAN_WRONG_CONTAINER' || (!a.code && /柜位不符/.test(a.error || '')));
  const wrongSampleIds = [...new Set(wrongEvents.map(a => extractSampleIdFromCode(a.input?.code)).filter(Boolean))];
  const duplicateCount = rejected.filter(a => a.code === 'SCAN_DUPLICATE' || /不重复登记/.test(a.error || '')).length;
  const imeCount = rejected.filter(a => a.code === 'SCAN_IME_ERROR' || /中文输入法/.test(a.error || '')).length;
  const otherScanCount = Math.max(0, rejected.length - wrongEvents.length - duplicateCount - imeCount);
  return {
    total: rejected.length,
    wrongCount: wrongEvents.length,
    wrongDistinctCount: wrongSampleIds.length || wrongEvents.length,
    wrongSampleIds,
    duplicateCount,
    imeCount,
    otherScanCount
  };
}

const SOURCE_FIELD_MAP = [
  ['orderId', '订单编号', v => v],
  ['customerId', '客户代码', v => v],
  ['goods', '货物名称', v => v],
  ['count', '委托件数（托）', v => `${v} 托`],
  ['netG', '净重', v => `${Number(v) / 1000} kg`],
  ['grossG', '毛重', v => `${Number(v) / 1000} kg`],
  ['vgmG', '验证总重 VGM', v => `${Number(v) / 1000} kg`],
  ['containerId', '分配柜号', v => v],
  ['type', '集装箱箱型', v => v],
  ['orderIds', '柜内订单覆盖', v => Array.isArray(v) ? v.join(' / ') : String(v)],
  ['serviceId', '承运服务', v => v],
  ['origin', '起运港', v => v],
  ['destination', '最终交付地', v => v],
  ['departureAt', '计划开航 UTC+03', v => displayTime(v)],
  ['deadlineAt', '客户交期 UTC+03', v => displayTime(v)],
  ['allowMix', '合装条件', v => v ? '允许按相容组合装' : '要求独立装柜'],
  ['packaging', '包装规格', v => v && typeof v === 'object' ? `${v.lengthMm / 10}×${v.widthMm / 10}×${v.heightMm / 10} cm · 单托 ${v.unitGrossG / 1000} kg` : String(v)],
  ['reference', '凭证编号', v => v]
];

const TARGET_SOURCE_KEY = {
  goods: 'goods', count: 'count', netKg: 'netG', grossKg: 'grossG',
  container: 'containerId', service: 'serviceId', destination: 'destination', deadline: 'deadlineAt',
  type: 'type', orders: 'orderIds', departure: 'departureAt', vgmKg: 'vgmG', trainingDeparture: 'departureAt'
};

export function formatSourceFields(sourceText, fieldId = '') {
  const suffix = String(fieldId).split(':').at(-1);
  const highlightKey = TARGET_SOURCE_KEY[suffix] || '';
  try {
    const parsed = JSON.parse(sourceText);
    const rows = [];
    for (const [key, label, format] of SOURCE_FIELD_MAP) {
      if (parsed[key] !== undefined && parsed[key] !== null && parsed[key] !== '') {
        rows.push({ key, label, text: String(format(parsed[key])), highlight: key === highlightKey });
      }
    }
    if (rows.length) return rows;
  } catch {}
  return [{ key: 'raw', label: '原始摘录', text: String(sourceText), highlight: true }];
}

const fmtUsd = cents => {
  const abs = Math.abs(cents || 0) / 100;
  const formatted = new Intl.NumberFormat('en-US', { maximumFractionDigits: abs % 1 === 0 ? 0 : 2 }).format(abs);
  return `${cents < 0 ? '−' : ''}USD ${formatted}`;
};

export function decisionComparisonData(s) {
  const sales = s.scenario.commercial.salesCents;
  const minContrib = s.scenario.commercial.minimumContributionCents;
  const authority = s.scenario.commercial.additionalAuthorityCents;
  const ceiling = sales - minContrib;
  const p1Plan = (s.planHistory || []).find(p => p.version === 'P1') || (s.currentPlan?.version === 'P1' ? s.currentPlan : null);
  const p2Plan = [...(s.planHistory || [])].reverse().find(p => p.version !== 'P1') || (s.currentPlan && s.currentPlan.version !== 'P1' ? s.currentPlan : null);
  const baseline = s.baselineApprovedCostCents ?? p1Plan?.costCents ?? null;
  const hasEvent = (s.competition?.receivedEvents?.length || 0) > 0;
  const currentApproved = !s.planStale && !!s.currentPlan && (s.approvals || []).some(a => a.status === 'valid' && a.planVersion === s.currentPlan.version && a.revision === s.revision && a.costCents === s.currentPlan.costCents);

  const proposalEntries = s.cooperation ? [
    ...(s.cooperation.history || []),
    ...(s.cooperation.proposal ? [{ proposal: s.cooperation.proposal, basis: s.cooperation.basis, operations: s.cooperation.operations, commercialReview: s.cooperation.commercialReview }] : [])
  ].filter(e => e?.proposal?.transportPreview?.status === 'optimal') : [];

  const localEntry = [...proposalEntries].reverse().find(e => !groupsChanged(s.scenario, e.proposal.groups)) || null;
  const regroupEntry = [...proposalEntries].reverse().find(e => groupsChanged(s.scenario, e.proposal.groups)) || null;

  const p1Row = p1Plan ? (() => {
    const cost = p1Plan.costCents;
    const contrib = sales - cost;
    const p1Approved = (s.approvals || []).some(a => a.planVersion === 'P1');
    return {
      id: 'P1', label: '原订初案（P1）', pending: false, rejected: false,
      transportCents: p1Plan.transportCostCents ?? cost, operationCents: 0, boxFeeCents: 0, totalCents: cost,
      marginHours: p1Plan.minMarginHours, opHours: null,
      status: hasEvent ? '箱位取消失效' : (currentApproved && s.currentPlan?.version === 'P1') ? '初批准基准' : p1Approved ? '已初批·待接通知' : '已提交·待预验审批',
      tone: hasEvent ? 'gray' : p1Approved ? 'green' : 'blue',
      note: `${p1Plan.containers.length}柜 · 贡献 ${fmtUsd(contrib)} · ${p1Approved ? '首次批准基准' : '本批次原订求解'}`
    };
  })() : {
    id: 'P1', label: '原订初案（P1）', pending: true, rejected: false,
    transportCents: null, operationCents: 0, boxFeeCents: 0, totalCents: null,
    marginHours: null, opHours: null, status: '待核算', tone: 'gray',
    note: '等待联运规划求解并提交原订方案'
  };

  const localRow = localEntry ? (() => {
    const previewPlan = localEntry.proposal.transportPreview.plans[0];
    const transportCents = previewPlan.costCents;
    const operationCents = localEntry.operations?.chargeCents ?? 0;
    const boxFeeCents = forecastForGroups(s.scenario, localEntry.proposal.groups).cents;
    const totalCents = localEntry.commercialReview?.amountCents ?? (transportCents + operationCents + boxFeeCents);
    const contrib = sales - totalCents;
    const rev = localEntry.commercialReview;
    const rejected = rev?.decision === 'return';
    const add = rev ? rev.additionalCents : (baseline !== null ? totalCents - baseline : null);
    let status = '候选已发·待会审', tone = 'amber';
    if (rejected) {
      status = `超权退回（追加${add !== null ? fmtUsd(add) : ''}）`;
      tone = 'red';
    } else if (rev?.decision === 'hold') {
      status = '待作业整改';
      tone = 'amber';
    } else if (rev?.decision === 'ready') {
      status = '商务同意送审';
      tone = 'green';
    }
    return {
      id: 'LOCAL', label: '原分柜局部换船', pending: false, rejected,
      transportCents, operationCents, boxFeeCents, totalCents,
      marginHours: previewPlan.minMarginHours, opHours: localEntry.operations?.durationHours ?? null,
      status, tone,
      note: `保留原分柜备选 · 贡献 ${fmtUsd(contrib)}${contrib < minContrib ? ` 不足 ${fmtUsd(minContrib)}` : ''}`
    };
  })() : {
    id: 'LOCAL', label: '原分柜局部换船', pending: true, rejected: false,
    transportCents: null, operationCents: 0, boxFeeCents: 0, totalCents: null,
    marginHours: null, opHours: null,
    status: hasEvent ? '待核算' : '待变更触发', tone: 'gray',
    note: hasEvent ? '如提交保留原分柜备选方案，将在此实时核算' : '未收到箱位取消通知，尚无备选对比记录'
  };

  const f = expectedFinance(s);
  const p2Row = p2Plan ? (() => {
    const useActual = s.closed && f && f.actualCostCents !== null;
    const transportCents = p2Plan.transportCostCents ?? p2Plan.costCents;
    const operationCents = useActual ? (f.actualOperationCents ?? 0) : (p2Plan.operationCents ?? 0);
    const boxFeeCents = useActual ? (f.actualBoxCents ?? 0) : p2Plan.containers.reduce((n, c) => n + (c.boxFeeCents || 0), 0);
    const totalCents = useActual ? f.actualCostCents : p2Plan.costCents;
    const contrib = sales - totalCents;
    const opHours = s.cooperation?.actualOperations?.fields?.durationHours ?? s.cooperation?.operations?.durationHours ?? null;
    const status = s.closed ? '已闭单实核' : (currentApproved && s.currentPlan?.version === p2Plan.version) ? '已批准执行' : '已提交·待审批';
    return {
      id: 'P2', label: `整批重组并行（${p2Plan.version}）`, pending: false, rejected: false,
      transportCents, operationCents, boxFeeCents, totalCents,
      marginHours: p2Plan.minMarginHours, opHours,
      status, tone: 'green',
      note: `采购 ${fmtUsd(transportCents)} + 班组 ${fmtUsd(operationCents)} + 箱费 ${fmtUsd(boxFeeCents)} · 贡献 ${fmtUsd(contrib)}`
    };
  })() : regroupEntry ? (() => {
    const previewPlan = regroupEntry.proposal.transportPreview.plans[0];
    const transportCents = previewPlan.costCents;
    const operationCents = regroupEntry.operations?.chargeCents ?? 0;
    const boxFeeCents = forecastForGroups(s.scenario, regroupEntry.proposal.groups).cents;
    const totalCents = regroupEntry.commercialReview?.amountCents ?? (transportCents + operationCents + boxFeeCents);
    const contrib = sales - totalCents;
    const rev = regroupEntry.commercialReview;
    const ops = regroupEntry.operations;
    const rejected = rev?.decision === 'return';
    let status = '候选已发·待跨岗核验', tone = 'blue';
    if (rejected) { status = '超权退回'; tone = 'red'; }
    else if (rev?.decision === 'ready') { status = '三岗核通·待提交'; tone = 'green'; }
    else if (rev?.decision === 'hold' || (ops && !ops.feasible)) { status = ops ? `${ops.durationHours}h 撞线·待整改` : '待作业整改'; tone = 'amber'; }
    else if (ops?.feasible) { status = `${ops.durationHours}h 排程通过·待审`; tone = 'blue'; }
    return {
      id: 'P2', label: '整批重组候选', pending: false, rejected,
      transportCents, operationCents, boxFeeCents, totalCents,
      marginHours: previewPlan.minMarginHours, opHours: ops?.durationHours ?? null,
      status, tone,
      note: `采购 ${fmtUsd(transportCents)} + 班组 ${fmtUsd(operationCents)} + 预留箱费 ${fmtUsd(boxFeeCents)} · 贡献 ${fmtUsd(contrib)}`
    };
  })() : {
    id: 'P2', label: '整批重组方案（P2）', pending: true, rejected: false,
    transportCents: null, operationCents: 0, boxFeeCents: 0, totalCents: null,
    marginHours: null, opHours: null,
    status: '待核算', tone: 'gray',
    note: '等待发布全局重组候选并完成跨岗核验'
  };

  const rows = [p1Row, localRow, p2Row];
  const totals = rows.filter(r => !r.pending && r.totalCents !== null).map(r => r.totalCents);
  const maxCost = Math.max(ceiling + 100000, ...totals, s.currentPlan?.costCents || 0);
  return { baseline, ceiling, authority, maxCost, hasAny: totals.length > 0, rows };
}

export function documentBinding(s) {
  return canonical({ batch: s.competition.instanceId || FIXED_BATCH_ID, revision: s.revision,
    plan: s.currentPlan?.version, stale: s.planStale, document: s.documents.version,
    proposal: s.cooperation?.proposal?.reference });
}

export function preflightSources(s, group = 'all') {
  requireValue(s.currentPlan && !s.planStale, '先取得当前有效运输方案');
  const rules = documentExpectations(s).filter(r => group === 'all' || r.group === group);
  requireValue(rules.length > 0, '没有适用的本组单证');
  return rules.map(r => {
    const source = currentMaterials(s).find(m => m.reference === r.evidence);
    return { id: r.id, name: r.name, evidence: r.evidence,
      sourceText: source ? JSON.stringify(source.fields) : JSON.stringify({ departureAt: r.expected, reference: r.evidence }),
      value: String(r.expected) };
  });
}

export function createPreflight(s, { group = 'all', provider = 'rules', model = '', extracted = null, fallbackFrom = '' } = {}) {
  const sources = preflightSources(s, group);
  requireValue(['rules', 'ollama'].includes(provider), '预审模式无效');
  if (provider === 'ollama') {
    requireValue(Array.isArray(extracted) && extracted.length === sources.length, '本地模型字段不完整，未作为核验结果');
    requireValue(new Set(extracted.map(r => r.id)).size === sources.length && extracted.every(r => sources.some(s => s.id === r.id)), '本地模型字段编号不适用');
  }
  const draft = s.documents.draft || s.documents.fields;
  return { binding: documentBinding(s), group, provider, model, ...(fallbackFrom ? { fallbackFrom } : {}), createdAt: new Date().toISOString(), rows: sources.map(r => {
    const field = draft.find(f => f.id === r.id);
    const value = provider === 'rules' ? r.value : extracted.find(f => f.id === r.id).value;
    requireValue(['string', 'number'].includes(typeof value) && String(value).length <= 4000, '提取值格式无效');
    return { ...r, value: String(value), original: field.original, current: field.value,
      differs: String(field.value).trim() !== String(value).trim() };
  }) };
}

export const FIXED_BATCH_ID = 'YL-2026-MODJO';

export function batchBarcodeToken(batch) {
  const raw = String(batch || '').trim();
  if (raw === FIXED_BATCH_ID) return 'YL26';
  let hash = 2166136261;
  for (let i = 0; i < raw.length; i++) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return `B${hash.toString(36).toUpperCase().padStart(7, '0').slice(0, 7)}`;
}

export function sampleBarcode(s, sample, correction = null) {
  const batch = s.competition.instanceId || FIXED_BATCH_ID;
  const token = batchBarcodeToken(batch);
  const ver = correction ? s.currentPlan.version : 'O';
  const container = correction ? correction.fields.correctedContainer : sample.label_container;
  return `TB-${token}-${ver}-${sample.order}-${container}`;
}

export function sampleCode(s, sample, correction = null) {
  const batch = s.competition.instanceId || FIXED_BATCH_ID;
  return ['TB15', batch, correction ? s.currentPlan.version : 'ORIG', sample.id,
    correction ? correction.fields.correctedContainer : sample.label_container,
    correction ? `YL-LABEL-${s.currentPlan.version}-${sample.order}` : sample.reference].join('|');
}

export function resolveSampleCode(s, code, { allowExisting = false } = {}) {
  requireValue(typeof code === 'string' && code.length < 500, '货件标签码格式无效', 'SCAN_INVALID_FORMAT');
  const trimmed = code.trim();
  requireValue(!/[｜－—–＿：，。　\u4e00-\u9fff]/.test(trimmed) && !(trimmed.toUpperCase().startsWith('TB15') && !trimmed.includes('|')),
    '检测到中文输入法或全角符号，请切换为纯英文输入法后重新扫码', 'SCAN_IME_ERROR');
  const expectedBatch = s.competition.instanceId || FIXED_BATCH_ID;
  let version, id, container, reference, isCompact = false;
  if (/^TB-/i.test(trimmed)) {
    isCompact = true;
    const parts = trimmed.toUpperCase().split('-');
    requireValue(parts.length === 5 && parts[0] === 'TB' && parts.slice(1).every(p => /^[A-Z0-9]{1,24}$/.test(p)), '不是本系统有效货件标签码', 'SCAN_INVALID_FORMAT');
    const [, token, ver, orderId, ctr] = parts;
    requireValue(token === batchBarcodeToken(expectedBatch), '货件标签码属于其他批次', 'SCAN_INVALID_FORMAT');
    requireValue(s.currentPlan && !s.planStale, '当前方案尚未有效，不能核验出运货件', 'SCAN_INVALID_FORMAT');
    const found = s.cooperation.originalSamples.find(t => t.order === orderId);
    requireValue(found, '货件不属于本批次八票货物', 'SCAN_INVALID_FORMAT');
    version = ver === 'O' ? 'ORIG' : ver;
    id = found.id;
    container = ctr;
    reference = version === 'ORIG' ? found.reference : `YL-LABEL-${version}-${found.order}`;
  } else {
    const parts = trimmed.split('|');
    requireValue(parts.length === 6 && parts[0] === 'TB15' && parts.slice(1).every(p => /^[A-Za-z0-9_.:+-]{1,120}$/.test(p)), '不是本系统有效货件标签码', 'SCAN_INVALID_FORMAT');
    const [, batch, ver, sampleId, ctr, ref] = parts;
    requireValue(batch === expectedBatch, '货件标签码属于其他批次', 'SCAN_INVALID_FORMAT');
    requireValue(s.currentPlan && !s.planStale, '当前方案尚未有效，不能核验出运货件', 'SCAN_INVALID_FORMAT');
    version = ver;
    id = sampleId;
    container = ctr;
    reference = ref;
  }
  const sample = s.cooperation.originalSamples.find(t => t.id === id);
  requireValue(sample, '货件不属于本批次八票货物', 'SCAN_INVALID_FORMAT');
  const target = s.currentPlan.containers.find(c => c.orderIds.includes(sample.order));
  requireValue(container === target.id, '原箱唛标签与当前柜位不符，保持隔离，等待单证合规专员签发更正标签', 'SCAN_WRONG_CONTAINER');
  let resolvedReference = reference;
  if (version === 'ORIG') {
    requireValue((isCompact || reference === sample.reference) && container === sample.label_container, '原箱唛标签来源不适用', 'SCAN_INVALID_FORMAT');
  } else {
    requireValue(version === s.currentPlan.version, '更正标签为旧方案版本', 'SCAN_INVALID_FORMAT');
    const fixedRef = `YL-LABEL-${s.currentPlan.version}-${sample.order}`;
    const correction = currentMaterials(s, 'sample_correction').find(m =>
      m.fields.sampleId === id && m.fields.correctedContainer === container && (isCompact || m.reference === reference || reference === fixedRef)
    );
    requireValue(correction, '缺少单证合规专员本件当前更正凭证', 'SCAN_INVALID_FORMAT');
    resolvedReference = correction.reference;
  }
  requireValue(allowExisting || !(s.execution.samples[id]?.verificationMethod === 'barcode' && s.execution.samples[id]?.planVersion === s.currentPlan.version && s.execution.samples[id]?.documentVersion === s.documents.version), '本件已扫码复验，不重复登记', 'SCAN_DUPLICATE');
  return { id, observedContainer: sample.label_container, appearance: sample.appearance,
    resolution: sample.label_container === target.id ? '正常' : '已改柜号',
    correctedContainer: sample.label_container === target.id ? '' : target.id, reference: resolvedReference };
}

export function handleEnhancements(s, action, p) {
  if (action.type === 'DOCUMENT_PREFLIGHT') {
    s.documents.preflight = createPreflight(s, p);
    return true;
  }
  if (action.type === 'SAVE_DOCUMENT_DRAFT') {
    requireValue(Array.isArray(p.fields) && p.fields.length === s.documents.fields.length, '单证草稿范围不完整');
    requireValue(new Set(p.fields.map(f => f.id)).size === p.fields.length && p.fields.every(f => s.documents.fields.some(r => r.id === f.id)), '草稿字段不适用');
    s.documents.draft = p.fields.map(f => ({ ...clone(f), original: s.documents.fields.find(r => r.id === f.id).original }));
    return true;
  }
  if (action.type === 'APPLY_DOCUMENT_SUGGESTION') {
    requireValue(s.documents.review?.status !== 'valid', '正式复核有效，先撤回复核再修订');
    const preview = s.documents.preflight;
    requireValue(preview && preview.binding === documentBinding(s), '预审依据已过期，请按当前版本重新提取');
    const row = preview.rows.find(r => r.id === p.id);
    requireValue(row, '没有本字段的提取建议');
    s.documents.draft ||= clone(s.documents.fields);
    const field = s.documents.draft.find(f => f.id === p.id);
    Object.assign(field, { value: row.value, evidence: '', reason: '', checked: false });
    return true;
  }
  if (action.type === 'RECORD_RESOURCE_USE') {
    text(p.reference, '打印记录依据');
    s.resourceUse = { baselinePages: integer(p.baselinePages, '对照打印页数', 0), actualPages: integer(p.actualPages, '本批次打印页数', 0),
      reference: p.reference, source: 'operator_record', scope: '本批次电子化无纸流转实测台账', recordedAt: new Date().toISOString() };
    requireValue(s.resourceUse.baselinePages <= 10000 && s.resourceUse.actualPages <= 10000, '打印页数超出本批次记录范围');
    return true;
  }
  return false;
}
