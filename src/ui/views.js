import { displayTime, money } from '../core/values.js';
import { expectedFinance, ledgerProblems, needsManagementEscalation, payableProblems, validActualApproval, validEscalation, validInitialCheck, validPayableReview } from '../core/finance.js';
import { documentExpectations, inspectDocuments } from '../core/documents.js';
import { approvalProblems, closeProblems, currentBarcodeSamples, dispatchProblems, sampleTasks, stage, validApproval, validDocumentReview, validNotice } from '../core/workflow.js';
import { trainingReport } from '../core/report.js';
import { containerWaveInfo, currentMaterials, lateAcceptanceValid, receiptValid } from '../core/materials.js';
import metadata from '../../package.json' with { type: 'json' };
import { isCooperation, validChangeBasis, validCommercialReview, validOperationAssessment } from '../core/cooperation.js';
import {
  basisPanel, candidatePanel, commercialPanel, completionPanel, cooperationOptimization,
  cooperationPanel, cscSafetyMeter, initialLoadingPanel, intakePanel, labelPanel, operationPanel, proposalForm, solvePanel
} from './cooperation-views.js';
import { preflightPanel, scannerPanel, operationDiagram, resultsPanel, decisionComparisonChart, actionLabel } from './enhancement-views.js';
import { boardShell } from './board-view.js';
import { homeShell } from './home-view.js';
import { brandIconSvg, ROLE_META, ROLE_NAMES, ROLE_CODES, ROLE_SEATS } from './brand.js';
import { maritimeBackdropHtml } from './liquid-glass-visuals.js';
import { authEvidenceSelect, carrierEvidenceSelect, groupEvidencePool, reasonInput, reasonTextarea } from './presets.js';

export const pages = [
  ['coordination', '审批与客户通知', 'git-pull-request', 'A'],
  ['optimization', '联运优化决策', 'network', 'B'],
  ['documents', '单证风险防控', 'file-check-2', 'C'],
  ['fulfillment', '出运与签收', 'truck', 'D'],
  ['finance', { A: '费用审批', C: '费用复核', D: '账单与收付' }, 'receipt-text', 'ACD'],
  ['late', '迟到确认', 'clock-alert', 'A'],
  ['orders', '订单与承运资源', 'clipboard-list', 'B'],
  ['exceptions', '异常重规划', 'triangle-alert', 'B'],
  ['overview', '履约总览', 'layout-dashboard'],
  ['materials', '业务凭证', 'files'],
  ['report', '成果与审计', 'chart-no-axes-combined']
];
export const roleNames = ROLE_NAMES;
const roleSeats = ROLE_SEATS;
export const canView = (role, view) => pages.some(([id, , , roles]) => id === view && (!roles || roles.includes(role)));
export const roleHome = role => pages.find(([, , , roles]) => roles === role)?.[0];
const pageLabel = (label, role) => typeof label === 'string' ? label : label[role];
export const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const icon = name => `<i data-lucide="${name}" aria-hidden="true"></i>`;
export const pill = (value, color = 'gray') => `<span class="pill ${color}">${esc(value)}</span>`;
export const button = (label, action, symbol = 'check', attrs = '') => `<button type="button" class="button" data-action="${action}" ${attrs}>${icon(symbol)}${esc(label)}</button>`;
const toolButton = (label, action, symbol, attrs = '') => `<button type="button" class="button icon" data-action="${action}" title="${esc(label)}" aria-label="${esc(label)}" ${attrs}>${icon(symbol)}</button>`;
const disabled = (ui, roles) => roles.includes(ui.role) ? '' : 'disabled';
const num = (value, places = 1) => new Intl.NumberFormat('zh-CN', { maximumFractionDigits: places }).format(value);
const dt = value => value ? displayTime(value) : '未确认';
const submit = (label, symbol, attrs = '') => `<button type="submit" class="button primary" ${attrs}>${icon(symbol)}${esc(label)}</button>`;
const section = (title, content, actions = '', extraClass = '') => `<section class="section${extraClass ? ` ${extraClass}` : ''}"><div class="section-title"><h2>${title}</h2><div class="actions">${actions}</div></div><div class="section-body">${content}</div></section>`;
const gateList = reasons => `<ul class="gate-list">${reasons.length ? reasons.map(r => `<li>${icon('circle-alert')}<span>${esc(r)}</span></li>`).join('') : `<li class="ok">${icon('circle-check')}<span>本批次必要条件已齐</span></li>`}</ul>`;

const CHECK_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>`;
const WARN_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 8v5"/><circle cx="12" cy="16.5" r=".8" fill="#fff"/></svg>`;
const ORDER_COLORS = {
  E01: '#0B3C66', E02: '#2D6FA8', E03: '#1B8A9A', E04: '#62A3D6',
  E05: '#5B54B8', E06: '#8F86DB', E07: '#F2661B', E08: '#4FB7B0',
  L01: '#0B3C66', L02: '#2D6FA8', L03: '#1B8A9A', L04: '#62A3D6',
  L05: '#5B54B8', L06: '#8F86DB', L07: '#F2661B', L08: '#4FB7B0'
};

export function storageNotice(ui) {
  if (ui.shared && ui.storageConflict) return `<div class="alert error" role="alert">上游依据已更新，未提交输入已保留。<div class="actions">${button('导出未提交输入', 'export-pending', 'file-down')}${button('核对当前版本', 'ack-current', 'refresh-cw')}</div></div>`;
  if (ui.shared && ui.saveError) return `<div class="alert error" role="alert">共享台账连接未完成：${esc(ui.saveError)}。未写入本地替代台账。${button('重新连接', 'reload-saved', 'refresh-cw')}</div>`;
  const draftBackup = ui.documentDraft ? button('导出草稿', 'export-draft', 'file-down') : '';
  if (ui.storageConflict) return `<div class="alert error storage-alert" role="alert"><span>本地存档已由另一业务页更新，本页未覆盖新记录。</span><div class="actions">${button('重新载入', 'reload-saved', 'refresh-cw')}${button('导出业务存档', 'export-state', 'download')}${draftBackup}</div></div>`;
  if (ui.saveError) return `<div class="alert error storage-alert" role="alert"><span>${ui.saveScope === 'draft' ? '草稿' : '业务'}保存未完成：${esc(ui.saveError)}。本页记录仍在内存。</span><div class="actions">${button('重试保存', 'retry-save', 'save', ui.storageInvalid ? 'disabled' : '')}${button('导出业务存档', 'export-state', 'download')}${draftBackup}${button('重新载入', 'reload-saved', 'refresh-cw')}</div></div>`;
  if (ui.lockWarning) return `<div class="alert storage-alert" role="status">${esc(ui.lockWarning)}</div>`;
  return '';
}

function pendingNavCount(state, role, viewId) {
  if (role === 'B' && viewId === 'exceptions') {
    return state.scenario.competition.events.filter(e => e.role === 'B' && !state.competition.receivedEvents.includes(e.id) && (!e.after || state.competition.receivedEvents.includes(e.after))).length;
  }
  if (role === 'C' && viewId === 'documents' && state.currentPlan && !state.planStale && !validDocumentReview(state)) return 1;
  if (role === 'A' && viewId === 'coordination' && isCooperation(state) && !state.cooperation?.acceptance) return 1;
  return 0;
}

export function subPages(s, role, view) {
  const coop = isCooperation(s);
  if (role === 'A' && view === 'coordination' && coop) {
    const frozen = !!s.currentPlan?.cooperationBinding && !s.planStale;
    return [
      { id: 'intake', label: '委托受理', status: s.cooperation.acceptance ? 'done' : 'todo' },
      { id: 'proposal', label: '候选预算判断', status: validCommercialReview(s) ? 'done' : (s.cooperation.proposal && !frozen && validOperationAssessment(s)) ? 'todo' : 'idle' },
      { id: 'approval', label: '方案审批与通知', status: validNotice(s) ? 'done' : (s.currentPlan && !s.planStale && !validNotice(s)) ? 'todo' : 'idle' }
    ];
  }
  if (role === 'A' && view === 'finance') {
    return [
      { id: 'initial', label: '初账判断', status: validInitialCheck(s) ? 'done' : currentMaterials(s, 'initial_invoice').length ? 'todo' : 'idle' },
      { id: 'actual', label: '实际费用批准', status: validActualApproval(s) ? 'done' : validPayableReview(s) ? 'todo' : 'idle' }
    ];
  }
  if (role === 'B' && view === 'optimization' && coop && s.competition.receivedEvents.length) {
    const ready = validCommercialReview(s) && s.cooperation.commercialReview.decision === 'ready';
    const submitted = !!s.currentPlan?.cooperationBinding && !s.planStale;
    return [
      { id: 'analysis', label: '方案分析与装箱', status: submitted ? 'done' : 'idle' },
      { id: 'proposal', label: '手工分柜草案', status: ready ? 'done' : (!s.cooperation.proposal || s.cooperation.commercialReview?.decision === 'return') ? 'todo' : 'idle' },
      { id: 'solve', label: '正式方案核算', status: submitted ? 'done' : ready ? 'todo' : 'idle' }
    ];
  }
  if (role === 'B' && view === 'orders') {
    return [
      { id: 'orders', label: '订单台账', status: 'idle' },
      { id: 'resources', label: '承运与箱位', status: 'idle' },
      { id: 'containers', label: '箱型与装载', status: 'idle' }
    ];
  }
  if (role === 'B' && view === 'exceptions' && coop) {
    const hasNotice = s.scenario.competition.events.some(e => e.role === 'B' && !s.competition.receivedEvents.includes(e.id) && (!e.after || s.competition.receivedEvents.includes(e.after)));
    const items = [{ id: 'notices', label: '承运通知接收', status: s.competition.receivedEvents.length ? 'done' : hasNotice ? 'todo' : 'idle' }];
    if (s.competition.receivedEvents.length) {
      items.push({ id: 'replan', label: '重规划分柜与核算', status: (s.currentPlan?.cooperationBinding && !s.planStale) ? 'done' : 'todo' });
    }
    return items;
  }
  if (role === 'C' && view === 'documents' && coop) {
    const frozen = !!s.currentPlan?.cooperationBinding && !s.planStale;
    return [
      { id: 'basis', label: '候选条款预核', status: validChangeBasis(s) ? 'done' : (s.cooperation.proposal && !frozen) ? 'todo' : 'idle' },
      { id: 'review', label: '单证核源与复核', status: validDocumentReview(s) ? 'done' : (s.currentPlan?.cooperationBinding && !s.planStale && validApproval(s)) ? 'todo' : 'idle' },
      { id: 'labels', label: '更正标签与草稿', status: currentMaterials(s, 'sample_correction').length ? (validDocumentReview(s) ? 'done' : 'todo') : 'idle' }
    ];
  }
  if (role === 'C' && view === 'finance') {
    return [
      { id: 'dispute', label: '收费查证与异议', status: s.finance.dispute ? 'done' : validInitialCheck(s) ? 'todo' : 'idle' },
      { id: 'payable', label: '应付复核', status: validPayableReview(s) ? 'done' : (s.finance.invoice && currentMaterials(s, 'corrected_invoice').length) ? 'todo' : 'idle' },
      { id: 'final', label: '最终费用复核', status: s.finance.review?.status === 'valid' ? 'done' : !ledgerProblems(s).length ? 'todo' : 'idle' }
    ];
  }
  if (role === 'D' && view === 'fulfillment' && coop) {
    const dispatched = s.execution.dispatches.some(d => d.planVersion === s.currentPlan?.version);
    const scannedAll = currentBarcodeSamples(s).length === s.scenario.orders.length && !!s.cooperation.actualOperations;
    const receiptsDone = Object.keys(s.execution.pods).length === s.scenario.orders.length && Object.keys(s.execution.returns).length === (s.currentPlan?.containers.length || 4);
    const scheduleStatus = !s.competition.receivedEvents.length
      ? (s.cooperation.initialLoading ? 'done' : s.currentPlan ? 'todo' : 'idle')
      : (validOperationAssessment(s) && s.cooperation.operations.feasible ? 'done' : (s.cooperation.proposal && validChangeBasis(s)) ? 'todo' : 'idle');
    return [
      { id: 'schedule', label: '预验与作业排程', status: scheduleStatus },
      { id: 'scan', label: '7S 扫码与换柜核验', status: scannedAll ? 'done' : (s.currentPlan?.cooperationBinding && validDocumentReview(s) && !dispatched) ? 'todo' : 'idle' },
      { id: 'dispatch', label: '承运、VGM 与派运', status: dispatched ? 'done' : (s.currentPlan?.cooperationBinding && validApproval(s)) ? 'todo' : 'idle' },
      { id: 'receipts', label: '签收与返空', status: receiptsDone ? 'done' : dispatched ? 'todo' : 'idle' }
    ];
  }
  if (role === 'D' && view === 'finance') {
    return [
      { id: 'invoice', label: '更正账单核验', status: s.finance.invoice ? 'done' : currentMaterials(s, 'corrected_invoice').length ? 'todo' : 'idle' },
      { id: 'payment', label: '应付支付与核销', status: s.finance.ledger ? 'done' : validActualApproval(s) ? 'todo' : 'idle' }
    ];
  }
  return [];
}

export function activeSubView(s, ui, view = ui.view) {
  const subs = subPages(s, ui.role, view);
  if (!subs.length) return '';
  if (ui.role === 'B' && view === 'orders' && ui.dataTab && subs.some(x => x.id === ui.dataTab)) return ui.dataTab;
  if (ui.role === 'D' && view === 'fulfillment' && ui.fulfillmentTab === 'receipts' && subs.some(x => x.id === 'receipts')) return 'receipts';
  const explicit = ui.subViews?.[`${ui.role}:${view}`];
  if (explicit && subs.some(x => x.id === explicit)) return explicit;
  if (ui.role === 'A' && view === 'coordination') {
    if (!s.cooperation?.acceptance) return 'intake';
    if (s.cooperation?.proposal && (!s.currentPlan?.cooperationBinding || s.planStale) && (!validCommercialReview(s) || s.cooperation.commercialReview.decision !== 'ready')) return 'proposal';
    return 'approval';
  }
  if (ui.role === 'B' && view === 'optimization') {
    const ready = validCommercialReview(s) && s.cooperation.commercialReview.decision === 'ready';
    if (s.solveResult || (ready && (!s.currentPlan?.cooperationBinding || s.planStale))) return 'solve';
    if (!s.cooperation.proposal || s.cooperation.commercialReview?.decision === 'return') return 'proposal';
    return 'analysis';
  }
  if (ui.role === 'C' && view === 'documents') {
    if (s.cooperation?.proposal && (!s.currentPlan?.cooperationBinding || s.planStale) && !validChangeBasis(s)) return 'basis';
    if (validDocumentReview(s) && currentMaterials(s, 'sample_correction').length) return 'labels';
    return 'review';
  }
  if (ui.role === 'D' && view === 'fulfillment') {
    if (s.execution.dispatches.some(d => d.planVersion === s.currentPlan?.version)) return 'receipts';
    if (!s.competition.receivedEvents.length) return 'schedule';
    if (s.cooperation?.proposal && (!s.currentPlan?.cooperationBinding || s.planStale)) return 'schedule';
    if (s.currentPlan?.cooperationBinding && validDocumentReview(s) && (currentBarcodeSamples(s).length < s.scenario.orders.length || !s.cooperation.actualOperations)) return 'scan';
    return 'dispatch';
  }
  return subs.find(x => x.status === 'todo')?.id || subs[0].id;
}

const subpane = (id, active, content) => `<div class="subpane" data-subpane="${id}"${id === active ? '' : ' hidden'}>${content}</div>`;

function subnavBar(s, ui) {
  const subs = subPages(s, ui.role, ui.view);
  if (!subs.length) return '';
  const active = activeSubView(s, ui, ui.view);
  return `<div class="subtabs-wrap"><div class="subtabs" role="tablist" aria-label="本页二级菜单">${subs.map(sub => `<button type="button" role="tab" aria-selected="${sub.id === active}" class="subtab ${sub.id === active ? 'active' : ''}" data-action="subnav" data-parent="${ui.view}" data-sub="${sub.id}"><span class="sub-dot ${sub.status}"></span><span>${esc(sub.label)}</span></button>`).join('')}</div></div>`;
}

function navigation(state, ui) {
  const link = ([id, label, symbol]) => {
    const cnt = pendingNavCount(state, ui.role, id);
    const isCurrent = ui.view === id;
    return `<div class="nav-group"><button type="button" class="nav-button ${isCurrent ? 'active' : ''}" data-action="navigate" data-view="${id}" ${isCurrent ? 'aria-current="page"' : ''}>${icon(symbol)}<span>${pageLabel(label, ui.role)}</span>${cnt ? `<span class="nav-cnt">${cnt}</span>` : ''}</button></div>`;
  };
  const roles = Object.entries(roleNames).filter(([role]) => !ui.fixedRole || role === ui.role).map(([role, name]) => {
    const active = ui.role === role;
    const meta = ROLE_META[role];
    if (active) {
      return `<button type="button" class="nav-button role-entry active" data-action="role" data-role="${role}" aria-expanded="true"><span class="role-card-toprow"><span class="role-seat-chip">${esc(meta.seatLabel)}</span><span class="role-seat-sub">${esc(meta.badgeTag)}</span></span><span class="role-card-title">${esc(name)}</span><span class="role-card-mantra">${esc(meta.mantra)}</span></button><div class="nav-caption">本岗工作</div><div class="role-pages">${pages.filter(([, , , roles]) => roles?.includes(role)).map(link).join('')}</div>`;
    }
    const sub = ui.fixedRole ? `固定工位 · ${roleSeats[role]}` : `协同工位 · ${roleSeats[role]}`;
    return `<button type="button" class="nav-button role-entry" data-action="role" data-role="${role}" aria-expanded="false"><span class="role-key role-key-${role}">${esc(meta.seatShort)}</span><span class="role-entry-meta"><strong>${esc(name)}</strong><span>${sub}</span></span>${icon('chevron-right')}</button>`;
  }).join('');
  return `<nav aria-label="业务导航">${roles}<div class="shared-pages"><div class="nav-caption">批次共用</div>${pages.filter(([, , , roles]) => !roles).map(link).join('')}<button type="button" class="nav-button nav-board-entry" data-action="open-board">${icon('monitor')}<span>实时监控大屏</span></button></div></nav>`;
}

function commandSteps(s) {
  const hasCoop = isCooperation(s);
  const steps = [
    { id: '01', name: '收单受理', done: hasCoop ? !!s.cooperation?.acceptance : s.planSequence >= 1 },
    { id: '02', name: s.planSequence >= 1 ? '原订 P1' : '原订方案', done: s.planSequence >= 1 },
    { id: '03', name: '预验初批', done: (hasCoop ? !!s.cooperation?.initialLoading : true) && s.approvals.length > 0 },
    { id: '04', name: '四岗换柜', done: s.planSequence >= 2 },
    { id: '05', name: s.planSequence >= 2 ? '批准 P2 通知' : '批准通知', done: s.planSequence >= 2 && validNotice(s) },
    { id: '06', name: '改单扫码', done: validDocumentReview(s) && (hasCoop ? currentBarcodeSamples(s).length === 8 : Object.values(s.execution.samples).filter(r => r.resolved).length > 0) },
    { id: '07', name: '派运签收', done: s.execution.dispatches.length > 0 && Object.keys(s.execution.pods).length === s.scenario.orders.length && Object.keys(s.execution.returns).length === (s.currentPlan?.containers.length || 4) },
    { id: '08', name: '查账应付', done: validPayableReview(s) },
    { id: '09', name: '批款闭单', done: s.closed && closeProblems(s).length === 0 }
  ];
  const currentIdx = steps.findIndex(st => !st.done);
  return steps.map((st, idx) => `<div class="cmd-step ${st.done ? 'done' : idx === currentIdx ? 'now' : ''}"><b>${st.id}</b>${st.name}</div>`).join('');
}

function commandHeadline(state, viewLabel) {
  if (state.currentPlan && state.planSequence >= 2) return `整批重组 · 方案 ${state.currentPlan.version}`;
  if (state.currentPlan) return `联运规划 · 方案 ${state.currentPlan.version}`;
  return `豫链山海 · ${viewLabel}`;
}

function roleInstruments(state, ui) {
  const c = state.scenario.commercial;
  const ceiling = c.salesCents - c.minimumContributionCents;
  if (ui.role === 'A') {
    return [
      ['成本红线', money(ceiling)],
      ['贡献底线', money(c.minimumContributionCents)],
      ['追加权限', money(c.additionalAuthorityCents)]
    ];
  }
  if (ui.role === 'B') {
    const containers = state.currentPlan?.containers || [];
    const cnt40 = containers.filter(x => x.type === '40GP').length;
    const cnt20 = containers.filter(x => x.type === '20GP').length;
    const mix = containers.length ? `${cnt40 ? `${cnt40}×40GP` : ''}${cnt40 && cnt20 ? '+' : ''}${cnt20 ? `${cnt20}×20GP` : ''}` : '待求解';
    const cost = state.currentPlan ? money(state.currentPlan.transportCostCents ?? state.currentPlan.costCents) : '待核算';
    const margin = state.currentPlan ? `+${state.currentPlan.minMarginHours}h` : '待验';
    return [
      ['四柜编组', mix],
      ['采购底账', cost],
      ['急件余量', margin]
    ];
  }
  if (ui.role === 'C') {
    const aiName = (ui.models || []).length ? ui.models[0] : '离线核验';
    const docDone = state.documents.fields.filter(f => f.checked).length;
    const docTotal = state.documents.fields.length;
    return [
      ['私有 AI', aiName],
      ['单证核验', `${docDone} / ${docTotal} 项`],
      ['内网边界', '数据不出网']
    ];
  }
  const scans = currentBarcodeSamples(state).length;
  const op = state.cooperation?.operations;
  const opStr = op ? `${op.durationHours}h / 9h窗` : '待排程';
  const vgmState = state.execution.dispatches.length ? '已授权派运' : state.cooperation?.initialLoading ? '79.7% 达标' : '待核重';
  return [
    ['CSC 核重', vgmState],
    ['并行工时', opStr],
    ['扫码进度', `${scans} / ${state.scenario.orders.length} 件`]
  ];
}

export function shell(state, ui) {
  if (ui.showHome || ui.homeOverlay) return homeShell(state, ui);
  if (ui.role === 'BOARD' || ui.boardOverlay) return boardShell(state, ui);
  const meta = ROLE_META[ui.role] || ROLE_META.A;
  const viewLabel = pageLabel(pages.find(p => p[0] === ui.view)?.[1] || '', ui.role);
  const activeSubs = subPages(state, ui.role, ui.view);
  const activeSubId = activeSubs.length ? activeSubView(state, ui, ui.view) : '';
  const activeSubLabel = activeSubs.find(x => x.id === activeSubId)?.label || '';
  const currentStage = stage(state);
  const stageClass = state.closed ? 'ok-stage' : state.planStale ? 'bad-stage' : '';
  const syncHtml = ['A', 'B', 'C', 'D'].map(r => `<i class="s-${r}${r === ui.role ? ' me' : ''}">${ROLE_META[r].seatShort}</i>`).join('');
  const headline = commandHeadline(state, viewLabel);
  const instHtml = roleInstruments(state, ui).map(([k, v]) => `<span class="role-inst-chip"><span>${esc(k)}</span><b>${esc(v)}</b></span>`).join('');

  return `<div class="app-frame lg-workbench-frame" data-role="${esc(ui.role)}">
  ${maritimeBackdropHtml('workbench')}
  <aside id="work-sidebar" class="sidebar ${ui.menuOpen ? 'open' : ''}">
    <div class="brand">
      <button type="button" class="brand-home-trigger" data-action="open-home" title="返回豫链山海门户首页">
        <span class="brand-mark">${brandIconSvg('ice', 'side', 24)}</span>
        <div><strong>豫链山海</strong><div class="small">TRADEBRIDGE</div></div>
      </button>
      <button type="button" class="sidebar-close" data-action="close-menu" title="关闭导航" aria-label="关闭导航">${icon('x')}</button>
    </div>
    ${navigation(state, ui)}
    <div class="side-bottom">
      <small>${ui.shared ? '局域网实时同步 · 同一批次' : '四岗协同工作台'}</small>
      <div class="sync-bar">${syncHtml}</div>
      <strong>${esc(meta.badgeTag)} · ${esc(meta.title)}</strong>
      <small class="side-mode-label">${ui.shared ? '局域网共享台账 · 数据不出内网' : '本地协同台账 · 数据不出内网'}</small>
    </div>
  </aside>
  ${ui.menuOpen ? '<button type="button" class="nav-scrim" data-action="close-menu" aria-label="关闭导航" tabindex="-1"></button>' : ''}
  <div class="shell">
    <header class="topbar cmd">
      <div class="role-id-banner">
        <div class="role-id-left">
          <button type="button" class="cmd-btn icon mobile-menu" data-action="menu" title="导航" aria-label="导航" aria-controls="work-sidebar" aria-expanded="${ui.menuOpen}">${icon('menu')}</button>
          <span class="role-seat-pill">${esc(meta.title)}</span>
          <span class="role-mantra">${esc(meta.mantra)}</span>
        </div>
        <div class="role-instrument-strip">${instHtml}</div>
      </div>
      <div class="cmd-row">
        <div class="cmd-left">
          <div class="cmd-crumb">
            <strong class="current-role">${viewLabel}</strong>
            ${activeSubLabel ? `<span class="sep">/</span><span class="sub-name">${esc(activeSubLabel)}</span>` : ''}
            <span class="sep">·</span>
            <span class="view-name">依据：${esc(meta.standard)}</span>
          </div>
          <h1 class="cmd-title">${esc(headline)}<em>青岛港 → 吉布提港 → 莫焦干港</em></h1>
        </div>
        <div class="cmd-right">
          <div class="cmd-tools">
            <span class="save-state ${ui.saved || !state.audit.length ? '' : 'danger-text'}">${ui.storageConflict ? '存档已更新' : ui.saved ? '业务已保存' : '业务未保存'}</span>
            <button type="button" class="cmd-btn" data-action="open-board">${icon('monitor')}<span>监控大屏</span></button>
            <button type="button" class="cmd-btn icon" data-action="export-state" title="导出业务存档" aria-label="导出业务存档">${icon('download')}</button>
          </div>
          <div class="cmd-status">
            <div class="cmd-stat stage ${stageClass}${ui.flashStage ? ' flash' : ''}"><label>阶段</label><b><span class="pulse${state.closed ? ' ok' : ''}"></span>${esc(currentStage)}</b></div>
            <div class="cmd-stat version${ui.flashVersion ? ' flash' : ''}"><label>版本</label><b>R${state.revision} / ${state.currentPlan?.version || '未提交'}</b></div>
            <div class="cmd-stat"><label>时钟 UTC+03</label><b>${dt(state.clock)}</b></div>
          </div>
        </div>
      </div>
      <div class="cmd-steps">${commandSteps(state)}</div>
    </header>
    <main class="content">
      <div id="storage-notice">${storageNotice(ui)}</div>
      ${subnavBar(state, ui)}
      ${renderView(state, ui)}
      <div class="foot-note"><span>豫链山海 · 跨境海陆联运四岗协同平台</span><span>TradeBridge · 统一 USD</span></div>
    </main>
  </div>
</div>`;
}

function renderView(s, ui) {
  if (!canView(ui.role, ui.view)) return overview(s);
  if (ui.view === 'coordination') return coordination(s, ui);
  if (ui.view === 'optimization') return optimization(s, ui);
  if (ui.view === 'documents') return documentsPage(s, ui);
  if (ui.view === 'fulfillment') return fulfillment(s, ui);
  if (ui.view === 'exceptions') return exceptions(s, ui);
  let content = cooperationPanel(s, ui) + ({ overview, orders, materials, finance: settlementFinancial, late, report })[ui.view](s, ui);
  if (s.cooperation && ui.view === 'report') content = resultsPanel(s, ui) + content;
  if (ui.view === 'report') {
    const r = trainingReport(s), d = r.deliveryStatistics;
    return `${r.comparison && !s.planStale ? comparisonTable(r.comparison, s.currentPlan) : ''}${section('本批次交付签收统计', `<div class="table-wrap"><table><thead><tr><th>总订单</th><th>已核签收</th><th>按期</th><th>迟到</th><th>迟到经客户确认</th></tr></thead><tbody><tr><td class="num">${d.total}</td><td class="num">${d.signed}</td><td class="num">${d.onTime}</td><td class="num">${d.late}</td><td class="num">${d.exceptionSettled}</td></tr></tbody></table></div>`)}${content}`;
  }
  return content;
}

function authorizationInbox(s, ui) {
  if (!s.competition?.active) return '';
  const letters = s.scenario.competition.authorizations.filter(l => s.competition.receivedEvents.includes(l.after) && !s.competition.receivedAuthorizations.includes(l.id));
  if (!letters.length) return '';
  return section('客户及上级授权批复收件箱', `${letters.map(l => `<div class="material-document"><div class="section-title"><h3>${esc(l.title)}</h3><span class="chip navy mono">${esc(l.id)}</span></div><div class="material-meta"><span>委托客户及商务上级</span></div><dl><dt>服务价</dt><dd class="num">${money(l.commercial.salesCents)}</dd><dt>最低贡献</dt><dd class="num">${money(l.commercial.minimumContributionCents)}</dd><dt>商务主管追加权限</dt><dd class="num">${money(l.commercial.additionalAuthorityCents)}</dd></dl></div>`).join('')}<form data-form="authorization"><div class="form-grid two"><label>适用回函<select name="id">${letters.map(l => `<option>${esc(l.id)}</option>`).join('')}</select></label><label>商务主管核验意见<input name="reason" required></label></div><div class="form-actions">${submit('接收授权回函', 'mail-check', disabled(ui, ['A']))}</div></form>`);
}

function kpis(s, plan = s.currentPlan) {
  const totalG = s.scenario.orders.reduce((n, o) => n + o.grossG, 0);
  const totalVol = s.scenario.orders.reduce((n, o) => n + o.volumeL, 0);
  const final = s.closed && plan === s.currentPlan ? expectedFinance(s) : null;
  const cost = final?.actualCostCents ?? plan?.costCents;
  const ceiling = s.scenario.commercial.salesCents - s.scenario.commercial.minimumContributionCents;
  const contrib = plan ? (final?.contributionCents ?? (s.scenario.commercial.salesCents - cost)) : null;
  const overCeiling = cost !== undefined && cost !== null && cost > ceiling;
  const costPct = cost ? Math.min(100, (cost / (ceiling * 1.05)) * 100) : 0;
  const redPct = (ceiling / (ceiling * 1.05)) * 100;
  const ops = s.cooperation?.operations;
  const opsLimit = ops && ops.marginHours !== null ? ops.durationHours + ops.marginHours : 9;
  const opsPct = ops ? Math.min(100, (ops.durationHours / Math.max(opsLimit, ops.durationHours, 1)) * 100) : 0;

  return `<div class="kpis">
    <div class="kpi hero">
      <div class="kpi-top"><span class="kpi-label">客户订单</span>${plan?.version ? `<span class="chip sig">${esc(plan.version)} · ${plan.containers.length} 柜</span>` : `<span class="chip mute">${s.scenario.orders.length} 票整批</span>`}</div>
      <div class="kpi-value">${s.scenario.orders.length}<small>票</small></div>
      <div class="kpi-note">${num(totalG / 1000000, 3)} t · ${num(totalVol / 1000)} m³ · ${s.scenario.orders.reduce((n, o) => n + o.count, 0)} 托</div>
    </div>
    <div class="kpi">
      <div class="kpi-top"><span class="kpi-label">${final ? '实际直接成本' : '规划直接成本'}</span>${plan ? `<span class="chip ${overCeiling ? 'bad' : 'ok'}">${overCeiling ? '超红线' : '红线内'}</span>` : '<span class="chip mute">待求解</span>'}</div>
      <div class="kpi-value">${plan ? money(cost) : '未求解'}</div>
      ${plan ? `<div class="meter ${overCeiling ? 'bad' : ''}"><i style="width:${costPct}%"></i><u style="left:${redPct}%"></u></div><div class="meter-legend"><span>${s.planStale ? '旧版费用，待重算' : `${plan.containers.length} 柜 · ${plan.version || '预览'}`}</span><span class="danger-text">红线 ${money(ceiling)}</span></div>` : `<div class="kpi-note">${s.planStale ? '旧版费用，待重新求解' : '红线 ' + money(ceiling)}</div>`}
    </div>
    <div class="kpi">
      <div class="kpi-top"><span class="kpi-label">作业贡献</span>${contrib !== null ? `<span class="chip ${contrib >= s.scenario.commercial.minimumContributionCents ? 'ok' : 'bad'}">${contrib >= s.scenario.commercial.minimumContributionCents ? '底线以上' : '不足底线'}</span>` : '<span class="chip mute">待核算</span>'}</div>
      <div class="kpi-value">${contrib !== null ? money(contrib) : '未核算'}</div>
      <div class="kpi-note">服务销售价 ${money(s.scenario.commercial.salesCents)} · 最低贡献 ${money(s.scenario.commercial.minimumContributionCents)}</div>
    </div>
    <div class="kpi">
      <div class="kpi-top"><span class="kpi-label">最小交付余量</span>${ops ? `<span class="chip ${ops.feasible ? 'ok' : 'bad'}">作业 ${ops.durationHours}h / ${opsLimit}h</span>` : '<span class="chip mute">硬交期约束</span>'}</div>
      <div class="kpi-value">${plan ? `${num(plan.minMarginHours)}<small>h</small>` : '未求解'}</div>
      ${ops ? `<div class="meter ${ops.feasible ? 'ok' : 'bad'}"><i style="width:${opsPct}%"></i><u style="left:100%"></u></div><div class="meter-legend"><span>${ops.method === 'parallel' ? '并行排程' : '顺序作业'} ${ops.durationHours}h</span><span class="danger-text">截港窗口 ${opsLimit}h</span></div>` : `<div class="kpi-note">${plan?.pendingLoading?.length ? `${plan.pendingLoading.length} 柜需装载依据` : '按客户硬交期约束'}</div>`}
    </div>
  </div>`;
}

function overview(s) {
  const tasks = [
    ['A', validApproval(s) ? '当前方案已批准' : '运输费用与授权待核', validApproval(s) ? 'task-ok' : 'task-sig'],
    ['B', s.planStale ? '条件已变化，重新求解' : s.currentPlan ? '检查方案及运输约束' : '建立运输组合并求解', s.planStale ? 'task-sig' : s.currentPlan ? 'task-ok' : 'task-warn'],
    ['C', validDocumentReview(s) ? '单证已核验，跟进账费' : '核对字段、证据与版本', validDocumentReview(s) ? 'task-ok' : 'task-warn'],
    ['D', closeProblems(s).length ? '检查作业、签收、返空与费用' : '本轮可提交闭单', closeProblems(s).length ? 'task-warn' : 'task-ok']
  ];
  return `${kpis(s)}<div class="route-band"><img src="assets/route-map.png" alt="青岛港经吉布提港至埃塞俄比亚莫焦干港海陆多式联运走廊"><span class="route-caption">中埃海陆多式联运走廊 · 青岛港 → 吉布提港转关 → 莫焦干港</span></div>${section('四岗协同待办', `<div class="task-grid">${tasks.map(([role, task, tone]) => `<div class="task ${tone}"><div class="task-head"><span class="task-badge">${ROLE_CODES[role]}</span><strong>${roleNames[role]}</strong></div><p>${task}</p></div>`).join('')}</div>`)}${section('订单台账', ordersTable(s))}${s.currentPlan ? palletPackingCard(s, s.currentPlan) : ''}`;
}

function ordersTable(s) {
  return `<div class="table-wrap"><table class="data-table"><thead><tr><th>订单 / 客户</th><th>货物</th><th class="num-col">件数</th><th class="num-col">毛重 kg</th><th class="num-col">体积 m³</th><th>货好 UTC+08</th><th>交期 UTC+03</th><th>合装</th></tr></thead><tbody>${s.scenario.orders.map(o => `<tr><td>${esc(o.id)}<div class="small muted">${esc(o.customerId)}</div></td><td>${esc(o.goods)}<div class="small muted">${esc(o.compatibility)}</div></td><td class="num-col">${o.count}</td><td class="num-col">${num(o.grossG / 1000, 3)}</td><td class="num-col">${num(o.volumeL / 1000, 3)}</td><td class="nowrap num">${displayTime(o.readyAt, 'Asia/Shanghai')}</td><td class="nowrap num">${dt(o.deadlineAt)}</td><td>${pill(o.allowMix ? '可合装' : '独立柜', o.allowMix ? 'green' : 'amber')}</td></tr>`).join('')}</tbody></table></div>`;
}

function orders(s, ui) {
  const tab = activeSubView(s, ui, 'orders') || ui.dataTab || 'orders';
  return tab === 'orders' ? section('订单台账', ordersTable(s)) : tab === 'resources' ? section('承运与箱位资源', resourceTable(s)) : containerTable(s);
}

function resourceTable(s) {
  return `<div class="table-wrap"><table class="data-table"><thead><tr><th>承运服务</th><th>截港 UTC+08</th><th>预计交付 UTC+03</th><th class="num-col">20GP USD</th><th class="num-col">20GP 箱位</th><th class="num-col">40GP USD</th><th class="num-col">40GP 箱位</th><th>状态</th></tr></thead><tbody>${s.scenario.services.map(v => `<tr><td>${esc(v.id)} ${esc(v.name)}</td><td class="nowrap num">${displayTime(v.cutoffAt, 'Asia/Shanghai')}</td><td class="nowrap num">${dt(v.deliveryAt)}</td><td class="num-col">${money(v.prices['20GP'])}</td><td class="num-col">${v.capacity['20GP']}</td><td class="num-col">${money(v.prices['40GP'])}</td><td class="num-col">${v.capacity['40GP']}</td><td>${pill(v.active ? '可用' : '不可用', v.active ? 'green' : 'gray')}</td></tr>`).join('')}</tbody></table></div>`;
}

function containerTable(s) {
  return `${section('箱型参数', `<div class="table-wrap"><table><thead><tr><th>箱型</th><th class="num-col">载荷 t</th><th class="num-col">容积 m³</th><th class="num-col">自重 kg</th><th class="num-col">总重上限 t</th><th>有效长 × 宽 × 高 cm</th></tr></thead><tbody>${s.scenario.containers.map(c => `<tr><td class="num">${c.id}</td><td class="num-col">${c.payloadG / 1000000}</td><td class="num-col">${c.volumeL / 1000}</td><td class="num-col">${c.tareG / 1000}</td><td class="num-col">${c.maxGrossG / 1000000}</td><td class="num">${c.lengthMm / 10} × ${c.widthMm / 10} × ${c.heightMm / 10}</td></tr>`).join('')}</tbody></table></div>`)}${section('包装与装载依据', `<div class="table-wrap"><table><thead><tr><th>订单</th><th>长 × 宽 × 高 cm</th><th class="num-col">单件 kg</th><th class="num-col">允许层数</th><th class="num-col">上载 kg</th><th>依据</th></tr></thead><tbody>${s.scenario.orders.map(o => `<tr><td class="num">${o.id}</td><td class="num">${o.packaging ? `${o.packaging.lengthMm / 10} × ${o.packaging.widthMm / 10} × ${o.packaging.heightMm / 10}` : pill('缺少完整参数', 'amber')}</td><td class="num-col">${o.packaging ? o.packaging.unitGrossG / 1000 : '未提供'}</td><td class="num-col">${o.packaging?.maxLayers ?? '未提供'}</td><td class="num-col">${o.packaging ? o.packaging.topLoadG / 1000 : '未提供'}</td><td>${o.packaging ? esc(o.packaging.evidenceId) : 'M04原型无外形尺寸'}</td></tr>`).join('')}</tbody></table></div>`)}`;
}

function solveButton(s, ui) {
  return `<button class="button primary ${ui.solving ? 'busy' : ''}" data-action="solve" ${disabled(ui, ['B'])} ${ui.solving || s.execution.dispatches.length ? 'disabled' : ''}>${icon(ui.solving ? 'loader-circle' : 'play')}${ui.solving ? '正在求解' : '运行求解'}</button>`;
}

function constraintChecksCard(s, plan) {
  const ceiling = s.scenario.commercial.salesCents - s.scenario.commercial.minimumContributionCents;
  const auth = s.scenario.commercial.additionalAuthorityCents;
  const ops = s.cooperation?.operations;
  const e07Container = plan?.containers?.find(c => c.orderIds.includes('E07'))?.id || '待分配';
  const deadlineOk = !!plan && plan.minMarginHours >= 0;
  const mixOk = !!plan;
  const soloOk = !!plan && plan.containers.some(c => c.orderIds.length === 1 && (c.orderIds[0] === 'E07' || !s.scenario.orders.find(o => o.id === c.orderIds[0])?.allowMix));
  const capOk = !!plan && !s.planStale;
  const opsOk = ops ? ops.feasible : !s.competition?.receivedEvents?.length;
  const budgetOk = !!plan && plan.costCents <= ceiling && (!s.baselineApprovedCostCents || plan.costCents - s.baselineApprovedCostCents <= auth);
  const items = [
    { ok: deadlineOk, title: '客户硬交期', sub: plan ? `${s.scenario.orders.length} 票按期，最小余量 ${num(plan.minMarginHours)}h` : '待运行求解核验交期', val: plan ? `${s.scenario.orders.length}/${s.scenario.orders.length}` : '待核' },
    { ok: mixOk, title: '货物相容性', sub: '食品密封件与设备件分柜', val: plan ? '分柜' : '待核' },
    { ok: soloOk, title: 'E07 独柜要求', sub: '食用原料不得合装', val: e07Container },
    { ok: capOk, title: '承运箱位', sub: s.competition?.receivedEvents?.length ? '已核承运箱位变更约束' : '当前服务可用箱位核验', val: s.competition?.receivedEvents?.at(-1) || (plan ? '通过' : '待核') },
    { ok: opsOk, title: '截港作业窗口', sub: ops ? `${ops.method === 'parallel' ? '并行排程' : '顺序作业'} ${ops.durationHours}h` : '基础进港作业窗口', val: ops ? `${ops.marginHours >= 0 ? '+' : ''}${ops.marginHours}h` : `${s.scenario.originOperationHours}h` },
    { ok: budgetOk, title: '预算与追加权限', sub: plan ? `${money(plan.costCents)} ≤ ${money(ceiling)}` : `上限 ${money(ceiling)}`, val: budgetOk ? '商务可批' : plan ? '待核' : '待算' }
  ];
  const passed = items.filter(i => i.ok).length;
  return `<section class="section s4"><div class="section-title"><h2>约束核验${plan?.version ? ` · ${esc(plan.version)}` : ''}</h2><span class="chip ${passed === items.length ? 'ok' : 'warn'}">${passed} / ${items.length} 通过</span></div><div class="section-body" style="padding-top:8px"><ul class="checks">${items.map(i => `<li><span class="tick ${i.ok ? '' : plan ? 'bad' : 'warn'}">${i.ok ? CHECK_SVG : WARN_SVG}</span><div><b>${esc(i.title)}</b><span>${esc(i.sub)}</span></div><span class="val">${esc(i.val)}</span></li>`).join('')}</ul><div class="verdict ${passed === items.length ? '' : 'warn'}">${icon(passed === items.length ? 'shield-check' : 'clock')}<span>${passed === items.length ? '能运 · 可执行 · 可批准 三项同时成立' : '完成求解与协同核验后全部通过'}</span></div></div></section>`;
}

function palletPackingCard(s, plan) {
  const containers = plan?.containers || s.cooperation?.proposal?.transportPreview?.plans?.[0]?.containers || null;
  if (!containers?.length) {
    return `<section class="section s8"><div class="section-title"><h2>装箱方案 · 四柜托盘位与 CSC 限重</h2><span class="sub">单层托盘配载 · SOLAS VGM &amp; CSC 核验</span></div><div class="section-body"><div class="empty">${icon('container')}<h2>运行求解后显示装箱方案</h2><p>求解后显示各柜配载、载重率与 VGM 限重。</p></div></div></section>`;
  }
  const initialGroups = s.scenario.cooperation?.initialGroups || [];
  const totalPallets = containers.reduce((sum, c) => sum + c.orderIds.reduce((n, id) => n + (s.scenario.orders.find(o => o.id === id)?.count || 0), 0), 0);
  const totalSlots = containers.reduce((sum, c) => sum + (c.type === '40GP' ? 20 : 8), 0);
  const boxHtml = containers.map((c, idx) => {
    const box = s.scenario.containers.find(b => b.id === c.type);
    const cols = c.type === '40GP' ? 10 : 4;
    const capSlots = cols * 2;
    const slots = [];
    for (const id of c.orderIds) {
      const order = s.scenario.orders.find(o => o.id === id);
      const count = order?.count || 0;
      for (let k = 0; k < count; k++) slots.push(id);
    }
    const pallets = slots.length;
    const vgmKg = Math.round((c.grossG + (box?.tareG || 0)) / 1000);
    const prevOrders = initialGroups[idx]?.orderIds || [];
    const added = initialGroups.length ? c.orderIds.filter(id => !prevOrders.includes(id)) : [];
    const changed = added.length > 0;
    const slotCells = Array.from({ length: capSlots }, (_, i) => {
      const oid = slots[i];
      if (!oid) return `<div class="slot"></div>`;
      const color = ORDER_COLORS[oid] || '#15324F';
      return `<div class="slot f" style="background:${color}" title="${esc(oid)}">${esc(oid.replace(/^[A-Z]/, ''))}</div>`;
    }).join('');
    const goodsLabel = [...new Set(c.orderIds.map(id => s.scenario.orders.find(o => o.id === id)?.compatibility || ''))].filter(Boolean).join(' / ');
    return `<div class="box ${c.type === '40GP' ? 'box-40' : 'box-20'}${changed ? ' changed' : ''}">
      ${changed ? `<span class="chip sig tag-move">${esc(added.join(' · '))} 移入</span>` : ''}
      <div class="box-h"><b>${esc(c.id)} · ${esc(c.type)}</b><span>${esc(c.inlandName || c.serviceId)} · ${money(c.transportCostCents ?? c.costCents)}</span></div>
      <div class="box-meta">${esc(c.orderIds.join(' + '))}${goodsLabel ? ` · ${esc(goodsLabel)}` : ''}</div>
      <div class="ctr"><div class="pallet-grid" style="grid-template-columns:repeat(${cols},minmax(0,1fr))">${slotCells}</div></div>
      <div class="box-foot"><span>托盘 <b>${pallets}/${capSlots}</b></span><span>VGM <b>${vgmKg.toLocaleString('en-US')}</b> kg</span></div>
      ${box ? cscSafetyMeter(c.grossG, box.tareG, box.payloadG, box.maxGrossG) : `<div class="cap"><i style="width:${Math.min(100, (pallets / capSlots) * 100)}%"></i></div>`}
    </div>`;
  }).join('');
  const legend = s.scenario.orders.map(o => `<span><i style="background:${ORDER_COLORS[o.id] || '#15324F'}"></i>${esc(o.id)} ${esc(o.goods.slice(0, 6))}</span>`).join('');
  return `<section class="section s8"><div class="section-title"><h2>装箱方案${plan?.version ? ` · ${esc(plan.version)}` : ''} 四柜托盘位与 CSC 限重</h2><span class="sub">单层托盘位 ${totalPallets} / ${totalSlots}（${((totalPallets / Math.max(totalSlots, 1)) * 100).toFixed(1)}%）· SOLAS VI/2 VGM 校验</span></div><div class="section-body"><div class="boxes">${boxHtml}</div><div class="orders-legend">${legend}</div></div></section>`;
}

function deliverySlackCard(s, plan) {
  const containers = plan?.containers || s.cooperation?.proposal?.transportPreview?.plans?.[0]?.containers || null;
  if (!containers?.length) {
    return `<section class="section s4"><div class="section-title"><h2>交期余量 · ${s.scenario.orders.length} 票</h2><span class="sub">预计送达距客户交期</span></div><div class="section-body"><div class="empty">${icon('clock')}<h2>运行求解后显示交期余量</h2><p>按预计送达与客户交期（UTC+03）核算。</p></div></div></section>`;
  }
  const rows = s.scenario.orders.map(o => {
    const c = containers.find(box => box.orderIds.includes(o.id));
    const hours = c?.deliveryAt ? Math.round((Date.parse(o.deadlineAt) - Date.parse(c.deliveryAt)) / 3600000) : 0;
    return { id: o.id, hours, serviceId: c?.serviceId || '' };
  });
  const maxH = Math.max(...rows.map(r => Math.max(r.hours, 0)), 24);
  const tightest = rows.reduce((best, r) => r.hours < best.hours ? r : best, rows[0]);
  return `<section class="section s4"><div class="section-title"><h2>交期余量 · ${rows.length} 票</h2><span class="sub">预计送达距客户交期</span></div><div class="section-body">${rows.map(r => {
    const hot = r.hours <= 24;
    const width = Math.max(4, (Math.max(0, r.hours) / maxH) * 100);
    const label = Math.abs(r.hours) < 48 ? `${r.hours} h` : `${num(r.hours / 24, 1)} 天`;
    return `<div class="slack${hot ? ' hot' : ''}"><b>${esc(r.id)}</b><div class="ln"><i class="${hot ? 'tight' : ''}" style="width:${width}%"></i></div><em>${label}</em></div>`;
  }).join('')}<div class="slack-note">最紧 <b class="num">${esc(tightest.id)}</b> 余量 <b class="num">${tightest.hours} h</b>（${esc(tightest.serviceId)}）；全部按客户硬交期（UTC+03）约束校验。</div></div></section>`;
}

function optimization(s, ui) {
  const activePlan = s.solveResult?.plans?.[ui.selectedPlan] || s.currentPlan || s.cooperation?.proposal?.transportPreview?.plans?.[0] || null;
  if (isCooperation(s) && s.competition.receivedEvents.length) {
    const sub = activeSubView(s, ui, 'optimization');
    const analysisPane = `${kpis(s, activePlan)}
      <div class="grid-12"><div class="s8">${decisionComparisonChart(s)}</div>${constraintChecksCard(s, activePlan)}</div>
      <div class="grid-12">${palletPackingCard(s, activePlan)}${deliverySlackCard(s, activePlan)}</div>`;
    const proposalPane = `${candidatePanel(s)}${proposalForm(s)}`;
    const solvePane = `${candidatePanel(s)}${solvePanel(s)}`;
    return subpane('analysis', sub, analysisPane) + subpane('proposal', sub, proposalPane) + subpane('solve', sub, solvePane);
  }
  const result = s.solveResult;
  const plan = result?.plans?.[ui.selectedPlan] || s.currentPlan;
  const planTitle = isCooperation(s) ? '原订采购确认核验' : result?.status === 'optimal' ? ui.selectedPlan === 0 ? '最优规划解' : `可行备选方案 ${ui.selectedPlan + 1}` : `${s.currentPlan?.version || ''} 已提交方案`;
  const choices = result?.plans?.length ? `<select id="plan-choice" aria-label="可行备选方案">${result.plans.map((p, i) => `<option value="${i}" ${ui.selectedPlan === i ? 'selected' : ''}>方案 ${i + 1} · ${money(p.costCents)}</option>`).join('')}</select>${button('提交方案', 'submit-plan', 'send', `${disabled(ui, ['B'])} ${s.execution.dispatches.length ? 'disabled' : ''}`)}` : '';
  if (!plan) {
    const prepOrders = `<div class="prep-orders">${s.scenario.orders.map(o => `<div class="prep-card"><div class="prep-card-top"><strong><span class="order-dot"></span>${o.id}</strong>${pill(o.allowMix ? '可合装' : '独立柜', o.allowMix ? 'green' : 'amber')}</div><div class="prep-card-meta">${esc(o.goods)}</div><div class="prep-card-num num">${num(o.grossG / 1000, 1)} t · ${num(o.volumeL / 1000, 1)} m³ · ${o.count} 托</div></div>`).join('')}</div>`;
    const prepParams = `<div class="prep-params"><div><span>进港作业</span><b class="num">${s.scenario.originOperationHours} h</b></div><div><span>最低交期余量</span><b class="num">${s.scenario.minimumMarginHours || 0} h</b></div><div><span>装载依据</span><b>${s.scenario.requireVerifiedLoading ? '须有完整核验' : '规划预筛 · 执行复核'}</b></div></div>`;
    const prepRules = `<ul class="gate-list">${['全订单覆盖且不重复', '重量、容积及货物相容', '货好、截港与客户交期', '产品可用与共享箱位'].map(v => `<li class="ok">${icon('shield-check')}<span>${v}</span></li>`).join('')}</ul>`;
    const prepAction = `<div class="prep-cta">${solveButton(s, ui)}</div>`;
    return `${kpis(s, plan)}<div class="prep-grid">${section(`待规划订单 · ${s.scenario.orders.length} 票整批`, prepOrders)}${section('求解约束与一键启动', prepParams + prepRules + prepAction)}</div>`;
  }
  return `${kpis(s, plan)}<div class="workspace"><aside class="rail"><h2>待规划订单</h2><div class="rail-orders">${s.scenario.orders.map(o => `<div class="order-line"><div><strong><span class="order-dot"></span>${o.id}</strong><div class="small num">${num(o.grossG / 1000000, 3)} t / ${num(o.volumeL / 1000)} m³</div></div><span class="small">${o.allowMix ? '可合装' : '独立柜'}</span></div>`).join('')}</div><div class="rail-section"><h2>求解约束</h2><dl class="constraint-summary"><dt>进港作业</dt><dd>${s.scenario.originOperationHours} h</dd><dt>最低交期余量</dt><dd>${s.scenario.minimumMarginHours || 0} h</dd><dt>装载依据</dt><dd>${s.scenario.requireVerifiedLoading ? '须有完整核验' : '规划预筛 · 执行复核'}</dd></dl></div><div class="rail-section"><div class="small muted">硬约束</div><ul class="gate-list">${['全订单覆盖且不重复', '重量、容积及货物相容', '货好、截港与客户交期', '产品可用与共享箱位'].map(v => `<li class="ok">${icon('shield-check')}<span>${v}</span></li>`).join('')}</ul></div><div class="rail-section">${solveButton(s, ui)}</div></aside><div class="main-work">
    ${s.planStale ? '<div class="alert error">条件已变：旧方案与审批已失效。当前展示的旧版结果不能用于执行。</div>' : ''}
    ${result && result.status !== 'optimal' ? `<div class="alert error"><strong>${result.status === 'infeasible' ? '无可行解' : result.status === 'timeout' ? '求解超时，未证明最优' : '无法求解'}</strong><br>${result.reasons.map(esc).join('<br>')}</div>` : ''}
    ${section(planTitle, `${result?.status === 'optimal' ? reasonTextarea('联运规划专员｜方案选择与约束判断', 'decisionReason', '', 'planP1', { extraClass: 'decision-field' }) : ''}<div class="small muted" style="margin-bottom:14px">${result ? `${result.candidates?.length || 0} 个可行候选 · 精确整数规划` : '当前提交版本'}${plan.pendingLoading.length ? ` · ${plan.pendingLoading.join(' / ')}装载待核` : ''}</div>`, choices)}
    <div class="grid-12">${palletPackingCard(s, plan)}${deliverySlackCard(s, plan)}</div>
    ${ui.selectedPlan === 0 && !s.planStale ? comparisonTable(result?.comparison || plan.comparison, plan) : ''}
    ${section('运输时间轴 · UTC+03', timeline(plan))}
    ${section('成本构成', costBars(plan, s.scenario))}
    ${result ? section('备选方案与约束排除', excludedTable(result, ui), button(ui.showExcluded ? '收起排除明细' : '查看排除明细', 'toggle-excluded', 'filter')) : ''}
  </div></div>`;
}

function containerCards(plan, scenario) {
  return `<div class="container-list">${plan.containers.map(c => {
    const box = scenario.containers.find(b => b.id === c.type);
    const weight = c.grossG / box.payloadG * 100, volume = c.volumeL / box.volumeL * 100;
    return `<article class="container-item"><div class="container-top"><strong>${c.id} <span class="muted small">${c.type}</span></strong>${pill(c.inlandName || c.serviceId, c.inlandId ? 'green' : 'blue')}</div><div class="allocation">${c.orderIds.map(id => `<span>${esc(id)}</span>`).join('')}</div><div class="metrics-row"><span>载荷 ${num(c.grossG / 1000000, 3)} t</span><span class="num">${num(weight)}%</span></div><div class="meter"><i style="width:${Math.min(weight, 100)}%"></i></div><div class="metrics-row"><span>容积 ${num(c.volumeL / 1000)} m³</span><span class="num">${num(volume)}%</span></div><div class="meter blue"><i style="width:${Math.min(volume, 100)}%"></i></div><div class="item-footer"><span>${pill(c.loading.status === 'verified' ? '给定布置通过' : '装载待复核', c.loading.status === 'verified' ? 'green' : 'amber')}</span><strong>${money(c.transportCostCents ?? c.costCents)}</strong></div></article>`;
  }).join('')}</div>`;
}

function timeline(plan) {
  return `<div class="table-wrap"><table><thead><tr><th>柜 / 服务</th><th>开航</th><th>到港</th><th>放行</th><th>交付</th><th>替代接驳</th></tr></thead><tbody>${plan.containers.map(c => `<tr><td class="nowrap num">${c.id} / ${c.serviceId}</td>${[c.departureAt, c.arrivalAt, c.releaseAt, c.deliveryAt].map(d => `<td class="nowrap num">${dt(d)}</td>`).join('')}<td>${esc(c.inlandName || '原联运安排')}</td></tr>`).join('')}</tbody></table></div>`;
}

function costBars(plan, scenario) {
  const rows = plan.containers.map(c => ({ name: `${c.id} / ${c.inlandId || c.serviceId}`, cost: c.costCents }));
  const max = Math.max(...rows.map(r => r.cost), 1);
  return `<div class="cost-bars">${rows.map(r => `<div class="cost-bar"><span class="num">${r.name}</span><div class="meter"><i style="width:${r.cost / max * 100}%"></i></div><span class="amount">${money(r.cost)}</span></div>`).join('')}</div><div class="table-wrap"><table><thead><tr><th>柜</th><th>费用项目</th><th class="num-col">USD</th><th>属性</th></tr></thead><tbody>${plan.containers.flatMap(c => c.breakdown.filter(row => row.cents !== 0).map(row => `<tr><td class="num">${c.id}</td><td>${esc(row.name)}</td><td class="num-col">${money(row.cents)}</td><td>${pill('计算结果', 'blue')}</td></tr>`)).join('')}</tbody></table></div>`;
}

function excludedTable(result, ui) {
  const summary = {};
  for (const row of result.excluded || []) for (const reason of row.reasons) summary[reason] = (summary[reason] || 0) + 1;
  return `<div class="actions small">${Object.entries(summary).slice(0, 8).map(([reason, count]) => pill(`${reason} · ${count}`, 'gray')).join('')}</div>${ui.showExcluded ? `<div class="table-wrap" style="margin-top:14px;max-height:330px;overflow:auto"><table><thead><tr><th>订单组合</th><th>箱型 / 服务</th><th>排除理由</th><th class="num-col">内陆合价</th></tr></thead><tbody>${(result.excluded || []).map(row => `<tr><td class="num">${row.orderIds.join(' + ')}</td><td class="num">${row.type} / ${row.inlandId || row.serviceId}</td><td>${row.reasons.map(esc).join('；')}</td><td class="num-col">${row.quoteTotalCents === undefined ? '-' : money(row.quoteTotalCents)}</td></tr>`).join('')}</tbody></table></div>` : ''}`;
}

function comparisonTable(comparison, plan) {
  if (!comparison) return '';
  if (comparison.status !== 'optimal') return section('可行基准对照', `<div class="alert">保留原合柜与箱型后无可行修复，不与不可行方案计算降本比例。</div>`);
  const base = comparison.baseline;
  return section('同约束可行方案对照', `<div class="table-wrap"><table><thead><tr><th>指标</th><th class="num-col">保留原分配的局部修复</th><th class="num-col">全局重新优化</th></tr></thead><tbody><tr><td>规划直接成本</td><td class="num-col">${money(base.costCents)}</td><td class="num-col">${money(plan.costCents)}</td></tr><tr><td>最小交期余量</td><td class="num-col">${num(base.minMarginHours)} h</td><td class="num-col">${num(plan.minMarginHours)} h</td></tr><tr><td>柜数</td><td class="num-col">${base.containers.length}</td><td class="num-col">${plan.containers.length}</td></tr></tbody></table></div><div class="report-line"><span>同约束采购优化差额</span><strong>${money(comparison.savingCents)} · ${num(comparison.savingCents / base.costCents * 100, 2)}%</strong></div><div class="small muted">${esc(comparison.scope)} · 对照基准：${esc(comparison.referenceVersion)}</div>`);
}

function materialCard(m) {
  const f = m.fields;
  let rows;
  if (m.kind === 'order') rows = [['订单 / 客户', `${f.orderId} / ${f.customerId}`], ['货物', f.goods], ['件数', f.count], ['净重 / 毛重 kg', `${f.netG / 1000} / ${f.grossG / 1000}`], ['柜 / 服务', `${f.containerId} / ${f.serviceId}`], ['起运 / 交付', `${f.origin} / ${f.destination}`], ['交期 UTC+03', dt(f.deadlineAt)], ['合装授权', f.allowMix ? '允许' : '不允许'], ['包装 cm', f.packaging ? `${f.packaging.lengthMm / 10} × ${f.packaging.widthMm / 10} × ${f.packaging.heightMm / 10}` : '外形参数待复核']];
  else if (m.kind === 'shipping') rows = [['柜 / 箱型', `${f.containerId} / ${f.type}`], ['订单覆盖', f.orderIds.join(' / ')], ['承运服务', f.serviceId], ['开航 UTC+03', dt(f.departureAt)], ['毛重 / VGM kg', `${f.grossG / 1000} / ${f.vgmG / 1000}`], ['交付地', f.destination], ['装载依据', f.loadingStatus === 'verified' ? '配载与限重核验通过' : '规划预筛，装柜现场复核']];
  else if (m.kind === 'tally') rows = [['柜', f.containerId], ['理货件数', f.count], ['毛重 / VGM kg', `${f.grossG / 1000} / ${f.vgmG / 1000}`], ['集装箱封志号', f.seal], ...(f.cargoReadyAt ? [['货件最晚备齐 UTC+08', displayTime(f.cargoReadyAt, 'Asia/Shanghai')], ['截港时刻 UTC+08', displayTime(f.cutoffAt, 'Asia/Shanghai')], ['放行波次定位', f.releaseMode === 'immediate_release' ? '当期已备齐 · 核验待放（授权后实放）' : '全批计划预核 · 待备齐后分船期核放']] : []), ['范围', f.physicalScope]];
  else if (m.kind === 'return_terms' || m.kind === 'return') rows = [['柜 / 服务', `${m.containerIds.join('/')} / ${f.serviceId}`], ['箱型', f.containerType], ['免费期截止 UTC+03', dt(f.freeUntilAt)], ['USD / 每24h', money(f.dailyFeeCents)], ...(m.kind === 'return' ? [['返空 UTC+03', dt(f.returnAt)], ['条款编号', f.termsReference]] : [['起算 UTC+03', dt(f.startsAt)]]), ...(f.zeroFeeBasis ? [['零收费依据', f.zeroFeeBasis]] : [])];
  else if (m.kind === 'late_agreement') rows = [['订单 / 客户', `${f.orderId} / ${f.customerId}`], ['原交期 UTC+03', dt(f.deadlineAt)], ['接受迟到范围', `${f.maximumDelayHours} h`], ['约定赔付', money(f.compensationCents)], ['承担方', f.feePayer], ['适用条件', f.condition]];
  else if (m.kind === 'pod') rows = f.orders.flatMap(o => [['订单 / 柜', `${o.orderId} / ${o.containerId}`], ['签收件数', o.count], ['签收 UTC+03', dt(o.deliveredAt)]]);
  else if (['quote', 'initial_invoice', 'corrected_invoice'].includes(m.kind)) rows = [
    ...(m.kind === 'quote' ? [['柜 / 服务 / 箱型', `${f.containerId} / ${f.serviceId} / ${f.containerType}`]] : []),
    ...f.lines.map(r => [`${r.chargeId || `${f.containerId}:${r.code}`} · ${r.name}`, money(r.cents)]),
    ['合计', money(f.totalCents)], ...(m.supersedes ? [['对应初账', m.supersedes]] : []), ...(f.condition ? [['报价条件', f.condition]] : [])
  ];
  else if (m.kind === 'payment') rows = [['原采购已付', money(f.originalPaidCents)], ['替代运输已付', money(f.replacementPaidCents)], ['退款到账', money(f.refundReceivedCents)],
    ['取消费 / 其他费', `${money(f.cancellationCents)} / ${money(f.otherCents)}`], ['箱使费 / 赔付', `${money(f.boxFeeCents)} / ${money(f.compensationCents)}`],
    ['实付结算净额', money(f.totalCents)], ...Object.entries(f.references), ['零金额依据', f.zeroBasis]];
  else if (m.kind === 'change_operation') rows = [['关联候选 / 评估', `${f.proposalReference} / ${f.assessmentReference}`], ['作业方式', f.method === 'parallel' ? '并行隔离准备' : '顺序作业'], ['并行耗时', `${f.durationHours} h`], ['依约班组费', money(f.chargeCents)], ...(f.executionScope ? [['分船期执行边界', f.executionScope]] : []), ...f.windows.map(w => [`${w.group} / 截港`, `${dt(w.cutoffAt)}；预计完成 ${dt(w.finishAt)}`])];
  else if (m.kind === 'sample_correction') rows = [['出运货件 / 订单', `货件 ${f.orderId} / ${f.orderId}`], ['原柜 / 更正柜', `${f.originalContainer} → ${f.correctedContainer}`], ['原箱唛编号', f.originalReference], ['当前箱型', f.type], ['作业范围', f.scope]];
  else rows = f.assignment.map(a => [`${a.containerId} / ${a.type}`, `${a.orderIds.join('/')} · ${a.serviceId}${a.inlandId ? ` / ${a.inlandId}` : ''}`]);
  return `<div class="material-document"><div class="section-title"><h3>${esc(m.title)}</h3><div class="actions"><span class="evidence-ref">${esc(m.reference)}</span>${pill(m.carriedFrom ? `沿用 ${m.carriedFrom} 原回执` : '已签发业务凭证', 'blue')}</div></div><div class="material-meta"><span>${esc(m.issuer)} · ${esc(m.evidenceId)} · ${m.planVersion}</span></div><dl>${rows.map(([key, value]) => `<dt>${esc(key)}</dt><dd class="num">${esc(value)}</dd>`).join('')}</dl></div>`;
}

function materials(s, ui) {
  const kinds = [['order', '运输委托'], ['shipping', '提单指示'], ['booking', '承运确认'], ['tally', '理货/VGM'], ['pod', '签收POD'], ['return_terms', '箱使费条款'], ['return', '返空回执'], ['late_agreement', '客户回函'],
    ['quote', '采购报价'], ['initial_invoice', '初步账单'], ['corrected_invoice', '更正确认'], ['payment', '支付水单'], ...(isCooperation(s) ? [['sample_correction', '更正箱唛'], ['change_operation', '换柜作业回执']] : [])];
  const kind = ui.materialKind || 'order', records = currentMaterials(s, kind);
  return `${section('本批次业务凭证', `<div class="actions"><label style="min-width:220px">凭证类型<select id="material-kind">${kinds.map(([id, name]) => `<option value="${id}" ${kind === id ? 'selected' : ''}>${name}</option>`).join('')}</select></label>${s.packet ? button('导出本批次凭证', 'export-materials', 'download', 'style="align-self:flex-end"') : ''}</div>`)}${s.planStale ? '<div class="alert error">原版凭证仅供追溯，当前条件尚需重新规划和签发。</div>' : ''}${records.length ? records.map(materialCard).join('') : '<div class="empty"><h2>尚无适用的已签发凭证</h2></div>'}`;
}

function documents(s, ui) {
  const fields = ui.documentDraft || s.documents.fields;
  const h = s.scenario.historical, rules = documentExpectations(s), scan = inspectDocuments({ ...s, documents: { ...s.documents, fields } });
  const groups = [...new Set(rules.map(r => r.group))], group = groups.includes(ui.documentGroup) ? ui.documentGroup : groups[0];
  const groupInput = ui.documentGroupInputs?.[group] || {};
  const source = currentMaterials(s).find(m => m.reference === rules.find(r => r.group === group)?.evidence);
  const groupStatus = id => {
    const gRules = rules.filter(r => r.group === id);
    const diffs = gRules.filter(r => !scan.find(x => x.id === r.id)?.matches).length;
    const allChecked = gRules.every(r => fields.find(f => f.id === r.id)?.checked);
    return diffs ? ` · ${diffs}项差异` : allChecked ? ' · 已核' : ' · 无差异待核';
  };
  const cleanGroups = groups.filter(id => {
    const gRules = rules.filter(r => r.group === id);
    return gRules.every(r => scan.find(x => x.id === r.id)?.matches) &&
      gRules.some(r => !fields.find(f => f.id === r.id)?.checked);
  });
  const groupEvidenceOptions = groupEvidencePool(s, group, rules, currentMaterials(s));
  return `<div class="two-col"><div>${section(`单证草稿 D${s.documents.version} / ${s.currentPlan?.version || '尚无方案'}`, `<form data-form="documents"><div class="document-controls"><label>审核对象<select id="document-group">${groups.map(id => `<option value="${id}" ${group === id ? 'selected' : ''}>${id === 'historical' ? 'M04 历史原型' : id === 'context' ? '本轮开航依据' : id.replace('order:', '订单 ').replace('container:', '柜 ')}${groupStatus(id)}</option>`).join('')}</select></label><label>本组依据<select name="group-evidence"><option value="">选择凭证</option>${groupEvidenceOptions.map(ref => `<option${groupInput.evidence === ref ? ' selected' : ''}>${esc(ref)}</option>`).join('')}</select></label>${reasonInput('本组复核意见', 'group-reason', groupInput.reason || '', 'docGroup', { required: false })}<div class="actions" style="grid-column:1/-1">${button('登记本组核验', 'check-document-group', 'list-checks', disabled(ui, ['C']))}${button(cleanGroups.length ? `一键核验 ${cleanGroups.length} 个无差异组` : '无差异组已全核', 'check-clean-groups', 'check-check', `${disabled(ui, ['C'])} ${cleanGroups.length ? '' : 'disabled'}`)}</div></div><div class="small muted document-progress">已核 <span class="num">${fields.filter(f => f.checked).length} / ${fields.length}</span> 项<span class="draft-state ${ui.documentDraft && !ui.draftSaved ? 'danger-text' : ''}">${ui.documentDraft ? ui.draftSaved ? '草稿已保存，未提交' : '草稿待保存，未提交' : ''}</span></div><div class="table-wrap"><table class="doc-table"><thead><tr><th>字段</th><th>原稿值</th><th>修订值</th><th>资料</th><th>核验说明</th><th>已核对</th></tr></thead><tbody>${fields.map(f => {
    const rule = rules.find(r => r.id === f.id), issue = scan.find(r => r.id === f.id);
    const editor = String(f.value).length > 18 ? `<textarea name="${f.id}:value" rows="2" aria-label="${esc(rule.name)}修订值" ${disabled(ui, ['C'])}>${esc(f.value)}</textarea>` : `<input type="text" name="${f.id}:value" value="${esc(f.value)}" aria-label="${esc(rule.name)}修订值" ${disabled(ui, ['C'])}>`;
    return `<tr ${rule.group !== group ? 'hidden' : ''}><td>${esc(rule.name)}${ui.documentScan && !issue.matches ? `<div class="small danger-text">与依据不一致</div>` : ''}</td><td class="original">${esc(f.original)}</td><td>${editor}</td><td><select class="evidence" name="${f.id}:evidence" aria-label="${esc(rule.name)}依据" ${disabled(ui, ['C'])}><option value="">选择</option>${[...new Set([rule.evidence, 'M04', 'M03', 'M01'])].map(v => `<option${f.evidence === v ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select></td><td><input type="text" class="reason" name="${f.id}:reason" value="${esc(f.reason)}" aria-label="${esc(rule.name)}核验说明" ${disabled(ui, ['C'])}></td><td><input type="checkbox" name="${f.id}:checked" aria-label="${esc(rule.name)}已核对" ${f.checked ? 'checked' : ''} ${disabled(ui, ['C'])}></td></tr>`;
  }).join('')}</tbody></table></div><div class="form-actions">${submit('提交单证复核', 'file-check-2', `${disabled(ui, ['C'])} ${!s.currentPlan || s.planStale || isCooperation(s) && (!s.currentPlan.cooperationBinding || !validApproval(s)) ? 'disabled' : ''}`)}${button('导出草稿', 'export-draft', 'file-down', ui.documentDraft ? '' : 'disabled')}${button('识别字段差异', 'scan-documents', 'scan-text')}${button('撤回复核', 'withdraw-documents', 'undo-2', `${disabled(ui, ['C'])} ${!s.documents.review ? 'disabled' : ''}`)}${pill(validDocumentReview(s) ? '当前版本复核有效' : '待核验', validDocumentReview(s) ? 'green' : 'amber')}</div></form>`)}${ui.documentScan ? `<div class="alert ${scan.some(r => !r.matches) ? 'error' : 'success'}">${scan.filter(r => !r.matches).length} 项字段差异</div>` : ''}</div><aside>${source ? materialCard(source) : isCooperation(s) ? `<div class="source-box"><h3>本批次开航依据 · E-M03</h3>${s.currentPlan ? timeline(s.currentPlan) : '<p>尚无正式方案</p>'}</div>` : `<div class="source-box"><h3>历史原型摘录 · M04</h3><dl>${[['贸易卖方', h.seller], ['买方 / 托运人', h.buyer], ['净重 / 毛重', '15526.8 / 16552.8 kg'], ['件数 / 体积', '1710 / 28 m³'], ['货物价值', `${h.goods_value} USD`], ['押金 / 合计', `${h.packaging_deposit} / ${h.contract_total} USD`], ['原型箱号', h.container_number], ['起运 / 卸货', `${h.loading_port} / ${h.discharge_port}`], ['最终地点', h.delivery_place], ['Loaded', h.loaded_date], ['历史装船', h.shipped_on_board_date]].map(([a, b]) => `<dt>${a}</dt><dd>${esc(b)}</dd>`).join('')}</dl></div>`}${group === 'context' && s.currentPlan ? section('本批次船期与运输依据', timeline(s.currentPlan)) : ''}<div style="margin-top:14px">${button('业务凭证', 'navigate', 'files', 'data-view="materials"')}</div></aside></div>`;
}

function documentsPage(s, ui) {
  if (!isCooperation(s)) return documents(s, ui);
  const sub = activeSubView(s, ui, 'documents');
  const basisContent = s.cooperation.proposal
    ? `${candidatePanel(s)}${basisPanel(s)}`
    : section('单证合规专员｜候选作业依据预核', '<div class="small muted">暂无待预核候选方案。</div>');
  const reviewContent = `${preflightPanel(s, ui)}${documents(s, ui)}`;
  const labelsCard = labelPanel(s, 'C') || section('原箱唛标签与当前更正依据', '<div class="small muted">单证复核通过后生成更正箱唛标签。</div>');
  const prevDraft = s.documents.history.some(h => h.status === 'unsubmitted')
    ? `<div class="actions" style="margin-bottom:16px">${button('导出留存旧草稿', 'export-previous-draft', 'download')}</div>`
    : '';
  return subpane('basis', sub, basisContent) + subpane('review', sub, reviewContent) + subpane('labels', sub, labelsCard + prevDraft);
}

function eventForm(s, ui) {
  const notices = s.scenario.competition.events.filter(e => e.role === ui.role && !s.competition.receivedEvents.includes(e.id) && (!e.after || s.competition.receivedEvents.includes(e.after)));
  return notices.length ? `<form data-form="competition-event"><div class="form-grid two"><label>承运通知<select name="id" required><option value="">选择待处理承运通知</option>${notices.map(e => `<option value="${e.id}">${esc(e.id)} · ${esc(e.title)}</option>`).join('')}<option value="INFO-DJB-01">INFO-DJB-01 · 吉布提港堆场例行作业通告</option></select></label>${reasonInput('接收与处置依据', 'reason', '', 'receiveEvent')}</div><div class="form-actions">${submit('接收本轮通知', 'mail-check')}</div></form><div class="notice-list">${notices.map(e => `<div><strong>${esc(e.title)}</strong><span>${esc(e.id)} · ${e.event.serviceId || '目的港接驳'} ${e.event.containerType || ''} ${e.event.value !== undefined ? `→ ${e.event.type === 'price_change' ? money(e.event.value) : e.event.value}` : ''}</span></div>`).join('')}</div>` : '<div class="small muted">本岗位暂无未处理通知</div>';
}

function exceptions(s, ui) {
  if (isCooperation(s)) {
    const sub = activeSubView(s, ui, 'exceptions');
    const noticePane = subpane('notices', sub, section('承运通知与版本变更', eventForm(s, ui)));
    const replanPane = s.competition.receivedEvents.length
      ? subpane('replan', sub, `${candidatePanel(s)}${cooperationOptimization(s)}`)
      : '';
    return noticePane + replanPane;
  }
  const result = s.solveResult;
  return `${section('承运通知与版本变更', eventForm(s, ui))}${s.planStale ? '<div class="alert error">条件已变化，原批准与单证复核已失效。</div>' : ''}<div class="actions" style="margin-bottom:18px">${solveButton(s, ui)}</div>${result ? result.status === 'optimal' ? section('本轮重规划', `${containerCards(result.plans[0], s.scenario)}${comparisonTable(result.comparison, result.plans[0])}<label class="decision-field">B · 方案选择与约束判断<textarea name="decisionReason" required></textarea></label><div class="form-actions">${button('提交新方案', 'submit-plan', 'send', `${disabled(ui, ['B'])} ${s.execution.dispatches.length ? 'disabled' : ''}`)}</div>`) : `<div class="alert error">${result.reasons.map(esc).join('；')}</div>` : ''}${s.currentPlan ? section('当前提交方案', timeline(s.currentPlan)) : ''}`;
}

function coordination(s, ui) {
  const plan = s.currentPlan, errors = approvalProblems(s);
  const c = s.scenario.commercial;
  const ceiling = c.salesCents - c.minimumContributionCents;
  const authChecks = `<ul class="checks">
    <li><span class="tick">${CHECK_SVG}</span><div><b>服务销售价</b><span>本批次对客包干服务报价</span></div><span class="val">${money(c.salesCents)}</span></li>
    <li><span class="tick">${CHECK_SVG}</span><div><b>最低作业贡献</b><span>最低毛贡献要求</span></div><span class="val">${money(c.minimumContributionCents)}</span></li>
    <li><span class="tick">${CHECK_SVG}</span><div><b>商务成本红线</b><span>最高直接成本上限</span></div><span class="val">${money(ceiling)}</span></li>
    <li><span class="tick">${CHECK_SVG}</span><div><b>商务主管追加权限</b><span>相对初批准基准上限</span></div><span class="val">${money(c.additionalAuthorityCents)}</span></li>
    <li><span class="tick ${s.baselineApprovedCostCents ? '' : 'warn'}">${s.baselineApprovedCostCents ? CHECK_SVG : WARN_SVG}</span><div><b>初批准基准</b><span>${s.baselineApprovedCostCents ? '首次批准基准已锁定' : '待首次批准锁定'}</span></div><span class="val">${money(s.baselineApprovedCostCents)}</span></li>
  </ul>`;
  const approvalHistory = section('审批历史', s.approvals.length
    ? `<div class="table-wrap"><table><thead><tr><th>方案</th><th class="num-col">成本</th><th>依据</th><th>状态</th></tr></thead><tbody>${s.approvals.map(a => `<tr><td class="num">${a.planVersion}</td><td class="num-col">${money(a.costCents)}</td><td class="mono">${esc(a.evidence)}</td><td>${pill(a.status === 'valid' ? '有效' : '已失效', a.status === 'valid' ? 'green' : 'red')}</td></tr>`).join('')}</tbody></table></div>`
    : '<div class="small muted">尚无审批记录，提交首次审批后自动留痕。</div>');
  const noticeStatus = validNotice(s) ? pill('本版客户通知已登记', 'green') : validApproval(s) ? pill('方案已批 · 待登记客户通知', 'amber') : pill('可先拟草稿 · 批准后开放正式登记', 'gray');
  const defaultNoticeRef = plan && s.notice?.planVersion === plan.version ? s.notice.reference : (plan ? `YL-NOTICE-${plan.version}-01` : '');
  const approvalMain = `${section('跨境商务主管｜方案与变更审批', `<form data-form="approval"><div class="form-grid two">${authEvidenceSelect('客户 / 上级授权来源', 'evidence', s.scenario, '', true)}<label>审批对象<input readonly value="${plan?.version || '尚无方案'} / R${s.revision}"></label>${reasonTextarea('审批意见与依据', 'reason', '', 'approval')}</div><div class="form-actions">${submit('批准当前方案', 'badge-check', `${disabled(ui, ['A'])} ${!plan || errors.length ? 'disabled' : ''}`)}${pill(validApproval(s) ? '当前批准有效' : '待商务主管批准', validApproval(s) ? 'green' : 'amber')}</div></form>${gateList(errors)}`)}${section('跨境商务主管｜客户通知', `<form data-form="notice"><div class="form-grid two"><label>通知编号<input name="reference" value="${esc(defaultNoticeRef)}" required></label><label>运输版本<input readonly value="${plan?.version || '未提交'}"></label><label class="wide">通知内容<textarea name="content" id="notice-text" required>${esc(plan && s.notice?.planVersion === plan.version ? s.notice.content : '')}</textarea></label></div><div class="form-actions">${button('生成通知草稿', 'draft-notice', 'file-pen-line', `${disabled(ui, ['A'])} ${!plan || s.planStale ? 'disabled' : ''}`)}${submit('登记客户通知', 'save', `${disabled(ui, ['A'])} ${!validApproval(s) ? 'disabled' : ''}`)}${noticeStatus}</div></form>`)}`;
  const asideFull = `<aside class="coordination-context" aria-label="审批参考与交接状态">${section('本批次授权条件', authChecks)}${section('履约调度专员｜执行前置条件', gateList(dispatchProblems(s)))}${section('单证版本', `<div class="report-line"><span class="num">D${s.documents.version}</span>${pill(validDocumentReview(s) ? '当前计划复核有效' : '待单证复核', validDocumentReview(s) ? 'green' : 'amber')}</div>`)}${approvalHistory}</aside>`;
  if (!isCooperation(s)) {
    return `${kpis(s)}${authorizationInbox(s, ui)}<div class="two-col"><div>${approvalMain}</div>${asideFull}</div>`;
  }
  const sub = activeSubView(s, ui, 'coordination');
  const intakePane = intakePanel(s);
  const proposalPane = s.cooperation.proposal
    ? `<div class="two-col"><div>${candidatePanel(s)}${commercialPanel(s)}</div><aside class="coordination-context">${section('本批次授权条件', authChecks)}</aside></div>`
    : section('跨境商务主管｜候选预算与权限判断', '<div class="small muted">暂无待审候选方案。</div>');
  const approvalPane = `${kpis(s)}${authorizationInbox(s, ui)}<div class="two-col"><div>${approvalMain}</div>${asideFull}</div>`;
  return subpane('intake', sub, intakePane) + subpane('proposal', sub, proposalPane) + subpane('approval', sub, approvalPane);
}

function fulfillment(s, ui) {
  if (!isCooperation(s)) {
    return `<div class="section" style="margin-bottom:20px"><div class="section-title"><div class="segments">${[['loading', '出运交接'], ['receipts', '签收与返空']].map(([id, label]) => `<button data-action="fulfillment-tab" data-tab="${id}" class="${ui.fulfillmentTab === id ? 'active' : ''}">${label}</button>`).join('')}</div><div class="actions">${button('进入签收节点', 'advance-batch', 'fast-forward', `${disabled(ui, ['D'])} ${!s.execution.dispatches.some(d => d.planVersion === s.currentPlan?.version) || s.closed ? 'disabled' : ''}`)}${button('提交闭单', 'close', 'circle-check-big', `${disabled(ui, ['D'])} ${s.closed || closeProblems(s).length ? 'disabled' : ''}`)}</div></div></div>${!s.currentPlan ? '<div class="empty"><h2>尚无已提交运输方案</h2></div>' : ui.fulfillmentTab === 'receipts' ? receipts(s, ui) : loading(s, ui)}`;
  }
  const sub = activeSubView(s, ui, 'fulfillment');
  const actionBar = `<div class="sub-action-bar"><span class="small muted">节点快捷操作</span><div class="actions">${button('进入签收节点', 'advance-batch', 'fast-forward', `${disabled(ui, ['D'])} ${!s.execution.dispatches.some(d => d.planVersion === s.currentPlan?.version) || s.closed ? 'disabled' : ''}`)}${button('提交闭单', 'close', 'circle-check-big', `${disabled(ui, ['D'])} ${s.closed || closeProblems(s).length ? 'disabled' : ''}`)}</div></div>`;
  const scheduleContent = (initialLoadingPanel(s) + (s.cooperation.proposal ? `${candidatePanel(s)}${section('追加作业工序与窗口', `<div id="operation-diagram">${operationDiagram(s, null, { hideBeforeSubmit: true })}</div>`)}${operationPanel(s)}` : ''))
    || section('预验与作业排程', '<div class="small muted">暂无待预验或待排程任务。</div>');
  const sampleCorrections = currentMaterials(s, 'sample_correction');
  const manualSamples = s.currentPlan ? `<details class="backup-samples"><summary>人工复核备用通道（货件外观核验与异常处置）</summary><div class="sample-grid" style="margin-top:12px">${sampleTasks(s).map(t => {
    const r = s.execution.samples[t.id];
    const changed = !!t.expectedContainer && t.label_container !== t.expectedContainer;
    const corr = sampleCorrections.find(m => m.fields.sampleId === t.id);
    const defaultRes = r?.resolution || (changed ? '已改柜号' : '正常');
    const defaultCtr = r?.correctedContainer || (changed ? (t.expectedContainer || '') : '');
    const defaultRef = r?.reference || (changed ? (corr?.reference || '') : `YL-CARGO-${t.order}`);
    return `<form class="sample-item" data-form="sample" data-id="${t.id}"><h3>货件 ${esc(t.order)} ${pill(r?.resolved ? '已处理' : '待核验', r?.resolved ? 'green' : 'gray')}</h3><div class="small num">订单 ${t.order} · 目标柜 ${t.expectedContainer}</div><div class="small">原箱唛 <span class="num">${t.label_container}</span> · 外观 ${t.appearance}</div><label>处理结果<select name="resolution" required><option value="">选择处置</option>${['正常', '已改柜号', '换包已确认', '隔离待处理'].map(v => `<option ${defaultRes === v ? 'selected' : ''}>${v}</option>`).join('')}</select></label><label>更正柜号<input name="correctedContainer" value="${esc(defaultCtr)}"></label><label>处理回执<input name="reference" value="${esc(defaultRef)}"></label><div class="form-actions">${submit('核验此件', 'package-check', disabled(ui, ['D']))}</div></form>`;
  }).join('')}</div></details>` : '';
  const scanContent = `${scannerPanel(s, ui)}${labelPanel(s, 'D')}${completionPanel(s)}${manualSamples}`;
  const dispatchContent = !s.currentPlan ? '<div class="empty"><h2>尚无已提交运输方案</h2></div>' : loadingDispatchOnly(s, ui);
  const receiptsContent = !s.currentPlan ? '<div class="empty"><h2>尚无已提交运输方案</h2></div>' : receipts(s, ui);
  return actionBar + subpane('schedule', sub, scheduleContent) + subpane('scan', sub, scanContent) + subpane('dispatch', sub, dispatchContent) + subpane('receipts', sub, receiptsContent);
}

function waveScheduleTable(s) {
  if (!isCooperation(s) || !s.currentPlan) return '';
  const rows = s.currentPlan.containers.map(c => {
    const w = containerWaveInfo(s.scenario, c, s.clock);
    return `<tr>
      <td class="num"><strong>${esc(c.id)}</strong> · ${esc(c.type)}</td>
      <td class="num">${esc(c.orderIds.join(' / '))}</td>
      <td class="num">${esc(c.serviceId)}</td>
      <td class="nowrap num">${displayTime(w.cargoReadyAt, 'Asia/Shanghai')}</td>
      <td class="nowrap num">${displayTime(c.cutoffAt, 'Asia/Shanghai')}</td>
      <td>${pill(w.readyNow ? (s.execution.dispatches.length ? '当期已备齐 · 已授权实放' : '当期已备齐 · 核验待放') : '未备齐 · 计划预核（备齐后核放）', w.readyNow ? 'green' : 'amber')}</td>
    </tr>`;
  }).join('');
  return `<div class="alert" style="margin-bottom:14px">当前时钟 ${displayTime(s.clock, 'Asia/Shanghai')}（UTC+08）· 已备齐柜完成核验并签发派运授权后按当期截港放行，其余柜按船期分批核放。</div><div class="table-wrap" style="margin-bottom:14px"><table><thead><tr><th>柜 / 箱型</th><th>订单</th><th>船期</th><th>最晚备齐 UTC+08</th><th>截港 UTC+08</th><th>当前波次定位</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

function loadingDispatchOnly(s, ui) {
  const booking = currentMaterials(s, 'booking')[0];
  const carrierEvidence = s.execution.carrier?.planVersion === s.currentPlan.version ? s.execution.carrier.evidence : '';
  return `${section('承运订舱确认与分船期派运授权', `${waveScheduleTable(s)}${booking ? materialCard(booking) : ''}<form data-form="carrier"><div class="form-grid three"><label>当前方案<input readonly value="${s.currentPlan.version}"></label><label>确认回执<input name="reference" required value="${esc(s.execution.carrier?.planVersion === s.currentPlan.version ? s.execution.carrier.reference : booking?.reference || '')}"></label>${carrierEvidenceSelect(booking, carrierEvidence)}</div><div class="form-actions">${submit('核验承运回执', 'file-check-2', disabled(ui, ['D']))}${button('签发分船期派运授权', 'dispatch', 'send', `${disabled(ui, ['D'])} ${dispatchProblems(s).length || s.execution.dispatches.length ? 'disabled' : ''}`)}</div></form>${gateList(dispatchProblems(s))}`)}${section('整柜理货与 SOLAS VGM 核验', `<div class="receipt-forms">${s.currentPlan.containers.map(c => {
    const box = s.scenario.containers.find(b => b.id === c.type), r = s.execution.loading[c.id];
    const verifiedCurrent = r?.planVersion === s.currentPlan.version;
    const proof = currentMaterials(s, 'tally', { containerId: c.id })[0];
    const wave = containerWaveInfo(s.scenario, c, s.clock);
    const netSum = c.orderIds.reduce((n, id) => n + s.scenario.orders.find(o => o.id === id).netG, 0);
    const pkgSum = c.grossG - netSum;
    const meterHtml = verifiedCurrent
      ? cscSafetyMeter(c.grossG, box.tareG, box.payloadG, box.maxGrossG)
      : `<div class="small muted" style="margin:6px 0">净重 ${num(netSum / 1000, 3)}kg + 包装托盘 ${num(pkgSum / 1000, 3)}kg = 货毛重 ${num(c.grossG / 1000, 3)}kg · 箱门自重 ${num(box.tareG / 1000)}kg · CSC 限重 ${num(box.maxGrossG / 1000)}kg · 截港 ${displayTime(c.cutoffAt, 'Asia/Shanghai')}（提交后点亮 CSC 校核条）</div>`;
    return `<form class="receipt-form" data-form="loading" data-id="${c.id}"><h3><span class="num">${c.id} · ${c.type} · ${c.orderIds.join(' + ')}</span> ${pill(verifiedCurrent ? (wave.readyNow ? (s.execution.dispatches.length ? '当期已核 · 已派运' : '当期装柜已核（待派运）') : '计划预核已登记') : '待核验', verifiedCurrent ? 'green' : 'gray')} ${pill(wave.readyNow ? '已备齐' : `待 ${displayTime(wave.cargoReadyAt, 'Asia/Shanghai').slice(5, 10)} 备齐`, wave.readyNow ? 'blue' : 'amber')}</h3>${meterHtml}${proof ? `<details><summary>${wave.readyNow ? '理货与 VGM 计量凭证' : '计划预核理货与 VGM 核算单'}</summary>${materialCard(proof)}</details>` : ''}<input type="hidden" name="evidence" value="${esc(proof?.evidenceId || '')}"><div class="form-grid two" style="margin-top:12px"><label>理货件数<input name="count" type="number" min="1" step="1" required value="${verifiedCurrent ? r.count : ''}"></label><label>报告毛重 kg<input name="grossKg" type="number" min="0.001" step="0.001" required value="${verifiedCurrent ? r.grossG / 1000 : ''}"></label><label>报告VGM kg<input name="vgmKg" type="number" min="0.001" step="0.001" required value="${verifiedCurrent ? r.vgmG / 1000 : ''}"></label><label>集装箱封志号（手录或扫码直扫）<input name="seal" placeholder="输入或扫码铅封号（如 YL-SEAL-${c.id}）" required value="${esc(verifiedCurrent ? r.seal : '')}"></label><label class="wide">理货 / 计量回执<input name="reference" required value="${esc(verifiedCurrent ? r.reference : proof?.reference || '')}"></label></div><div class="form-actions">${submit(wave.readyNow ? '提交装柜核验' : '提交计划预核', 'clipboard-check', disabled(ui, ['D']))}</div></form>`;
  }).join('')}</div>`)}${section('已签发分船期派运执行授权', s.execution.dispatches.length ? `<div class="table-wrap"><table><thead><tr><th>授权编号</th><th>方案</th><th>单证</th><th>承运回执</th><th>分船期波次与预计交付</th></tr></thead><tbody>${s.execution.dispatches.map(d => `<tr><td class="mono">${esc(d.id)}</td><td class="num">${d.planVersion}</td><td class="num">${d.documentVersion}</td><td class="mono">${esc(d.carrierReference)}</td><td class="num">${d.legs.map(l => `${l.containerId}（${l.releaseMode === 'immediate_release' ? '当期实放' : '计划预核·分船期实放'}）${l.serviceId} / 交付 ${dt(l.expectedDeliveryAt)}`).join('<br>')}</td></tr>`).join('')}</tbody></table></div>` : '<div class="small muted">尚未签发分船期派运授权。</div>')}`;
}

function loading(s, ui) {
  const booking = currentMaterials(s, 'booking')[0];
  const carrierEvidence = s.execution.carrier?.planVersion === s.currentPlan.version ? s.execution.carrier.evidence : '';
  return `${section('承运订舱确认与派运', `${booking ? materialCard(booking) : ''}<form data-form="carrier"><div class="form-grid three"><label>当前方案<input readonly value="${s.currentPlan.version}"></label><label>确认回执<input name="reference" required value="${esc(s.execution.carrier?.planVersion === s.currentPlan.version ? s.execution.carrier.reference : booking?.reference || '')}"></label>${carrierEvidenceSelect(booking, carrierEvidence)}</div><div class="form-actions">${submit('核验承运回执', 'file-check-2', disabled(ui, ['D']))}${button('下达派运指令', 'dispatch', 'send', `${disabled(ui, ['D'])} ${dispatchProblems(s).length || s.execution.dispatches.length ? 'disabled' : ''}`)}</div></form>${gateList(dispatchProblems(s))}`)}${section('整柜理货与 SOLAS VGM 核验', `<div class="receipt-forms">${s.currentPlan.containers.map(c => {
    const box = s.scenario.containers.find(b => b.id === c.type), r = s.execution.loading[c.id];
    const proof = currentMaterials(s, 'tally', { containerId: c.id })[0];
    return `<form class="receipt-form" data-form="loading" data-id="${c.id}"><h3><span class="num">${c.id} · ${c.type} · ${c.orderIds.join(' + ')}</span> ${pill(r?.planVersion === s.currentPlan.version ? '已核验' : '待核验', r?.planVersion === s.currentPlan.version ? 'green' : 'gray')}</h3><div class="small muted num">委托毛重 ${num(c.grossG / 1000, 3)}kg · 柜体自重 ${num(box.tareG / 1000)}kg · CSC 总重上限 ${num(box.maxGrossG / 1000)}kg</div>${cscSafetyMeter(c.grossG, box.tareG, box.payloadG, box.maxGrossG)}${proof ? `<details><summary>理货与 VGM 计量凭证</summary>${materialCard(proof)}</details>` : ''}<input type="hidden" name="evidence" value="${esc(proof?.evidenceId || '')}"><div class="form-grid two" style="margin-top:12px"><label>理货件数<input name="count" type="number" min="1" step="1" required value="${r?.count || ''}"></label><label>报告毛重 kg<input name="grossKg" type="number" min="0.001" step="0.001" required value="${r ? r.grossG / 1000 : ''}"></label><label>报告VGM kg<input name="vgmKg" type="number" min="0.001" step="0.001" required value="${r ? r.vgmG / 1000 : ''}"></label><label>集装箱封志号<input name="seal" required value="${esc(r?.seal || proof?.fields.seal || '')}"></label><label class="wide">理货 / 计量回执<input name="reference" required value="${esc(r?.reference || proof?.reference || '')}"></label></div><div class="form-actions">${submit('提交作业核验', 'clipboard-check', disabled(ui, ['D']))}</div></form>`;
  }).join('')}</div>`)}${section('出运货件观察与异常处理', `<div class="sample-grid">${sampleTasks(s).map(t => {
    const r = s.execution.samples[t.id];
    return `<form class="sample-item" data-form="sample" data-id="${t.id}"><h3>货件 ${esc(t.order)} ${pill(r?.resolved ? '已处理' : '待核验', r?.resolved ? 'green' : 'gray')}</h3><div class="small num">订单 ${t.order} · 目标柜 ${t.expectedContainer}</div><div class="small">原箱唛 <span class="num">${t.label_container}</span> · 外观 ${t.appearance}</div><label>处理结果<select name="resolution" required><option value="">选择处置</option>${['正常', '已改柜号', '换包已确认', '隔离待处理'].map(v => `<option ${r?.resolution === v ? 'selected' : ''}>${v}</option>`).join('')}</select></label><label>更正柜号<input name="correctedContainer" value="${esc(r?.correctedContainer || '')}"></label><label>处理回执<input name="reference" value="${esc(r?.reference || '')}"></label><div class="form-actions">${submit('核验此件', 'package-check', disabled(ui, ['D']))}</div></form>`;
  }).join('')}</div>`)}${section('已下达派运指令', s.execution.dispatches.length ? `<div class="table-wrap"><table><thead><tr><th>指令编号</th><th>方案</th><th>单证</th><th>承运回执</th><th>柜与预计交付</th></tr></thead><tbody>${s.execution.dispatches.map(d => `<tr><td class="mono">${esc(d.id)}</td><td class="num">${d.planVersion}</td><td class="num">${d.documentVersion}</td><td class="mono">${esc(d.carrierReference)}</td><td class="num">${d.legs.map(l => `${l.containerId} ${l.inlandId} / ${dt(l.expectedDeliveryAt)}`).join('<br>')}</td></tr>`).join('')}</tbody></table></div>` : '<div class="small muted">尚未下达派运指令，完成全部前置条件后点击上方“下达派运指令”。</div>')}`;
}

function receipts(s, ui) {
  return `${section('全订单签收凭证（POD）', `<div class="receipt-forms">${s.scenario.orders.map(o => {
    const c = s.currentPlan.containers.find(c => c.orderIds.includes(o.id)), record = receiptValid(s, 'pod', s.execution.pods[o.id]) ? s.execution.pods[o.id] : null;
    const proof = currentMaterials(s, 'pod', { orderId: o.id })[0], row = proof?.fields.orders.find(p => p.orderId === o.id);
    return `<form class="receipt-form" data-form="pod" data-id="${o.id}"><h3><span class="num">${o.id} / ${c.id}</span> ${pill(record?.planVersion === s.currentPlan.version ? '已签收核验' : '待核验', record?.planVersion === s.currentPlan.version ? 'green' : 'gray')}</h3><div class="small muted num">交期 ${dt(o.deadlineAt)} UTC+03 · ${o.count}件</div>${proof ? `<details><summary>签收凭证原文</summary>${materialCard(proof)}</details>` : ''}<div class="form-grid two" style="margin-top:12px"><label>POD 签收单号<input name="reference" required value="${esc(record?.reference || proof?.reference || '')}"></label><label>签收件数<input name="count" type="number" min="1" required value="${record?.count ?? row?.count ?? ''}"></label><label class="wide">签收时间（含时区）<input name="deliveredAt" required value="${esc(record?.deliveredAt || row?.deliveredAt || '')}"></label></div><div class="form-actions">${submit('核验签收凭证', 'package-check', disabled(ui, ['D']))}${record ? button('撤回', 'withdraw-pod', 'undo-2', `data-id="${o.id}" ${disabled(ui, ['D'])}`) : ''}</div></form>`;
  }).join('')}</div>`)}${section('全柜返空与箱使费（Detention）核算', `<div class="receipt-forms">${s.currentPlan.containers.map(c => {
    const r = receiptValid(s, 'return', s.execution.returns[c.id]) ? s.execution.returns[c.id] : null, proof = currentMaterials(s, 'return', { containerId: c.id })[0];
    const terms = currentMaterials(s, 'return_terms', { containerId: c.id })[0], f = proof?.fields;
    return `<form class="receipt-form" data-form="return" data-id="${c.id}"><h3><span class="num">${c.id} · ${c.orderIds.join(' + ')}</span> ${pill(r?.planVersion === s.currentPlan.version ? '返空已核验' : terms ? '待核验' : '缺箱使费条款', r?.planVersion === s.currentPlan.version ? 'green' : terms ? 'gray' : 'red')}</h3>${terms ? `<details><summary>适用服务与超期箱使费（Detention）条款</summary>${materialCard(terms)}${proof ? materialCard(proof) : ''}</details>` : ''}<div class="form-grid two"><label>返空回执<input name="reference" required value="${esc(r?.reference || proof?.reference || '')}"></label><label>箱使费 USD/24h<input name="dailyFee" type="number" min="0" step="0.01" required value="${r ? r.dailyFeeCents / 100 : f ? f.dailyFeeCents / 100 : ''}"></label><label class="wide">返空时间（含时区）<input name="returnAt" required value="${esc(r?.returnAt || f?.returnAt || '')}"></label><label class="wide">免费期截止（含时区）<input name="freeUntilAt" required value="${esc(r?.freeUntilAt || f?.freeUntilAt || '')}"></label></div><div class="form-actions">${submit('核验返空凭证', 'container', `${disabled(ui, ['D'])} ${!terms || !proof ? 'disabled' : ''}`)}${r ? button('撤回返空', 'withdraw-return', 'undo-2', `data-id="${c.id}" ${disabled(ui, ['D'])}`) : ''}${r ? pill(`实计箱使费 ${money(r.boxFeeCents)}`, r.boxFeeCents ? 'amber' : 'green') : ''}</div></form>`;
  }).join('')}</div>`)}${lateHandoff(s)}`;
}

function lateOrders(s) {
  if (!s.currentPlan) return [];
  return s.scenario.orders.filter(o => {
    const pod = s.execution.pods[o.id];
    return receiptValid(s, 'pod', pod) && Date.parse(pod.deliveredAt) > Date.parse(o.deadlineAt);
  });
}

function lateHandoff(s) {
  const pending = lateOrders(s).filter(o => !lateAcceptanceValid(s, o.id));
  return pending.length ? `<div class="alert">${pending.map(o => esc(o.id)).join('、')} · 待跨境商务主管核验客户迟到回函</div>` : '';
}

function late(s, ui) {
  const orders = lateOrders(s);
  if (!orders.length) return section('迟到确认', '<div class="small muted">当前没有已核验的迟到签收记录。</div>');
  return section('客户异常结案', orders.map(o => {
    const letter = currentMaterials(s, 'late_agreement', { orderId: o.id })[0];
    return `<form class="receipt-form" data-form="accept-late" data-id="${o.id}"><h3>${o.id} ${pill(lateAcceptanceValid(s, o.id) ? '客户异常确认有效' : '待客户依据', lateAcceptanceValid(s, o.id) ? 'green' : 'red')}</h3>${letter ? materialCard(letter) : ''}<div class="form-grid two"><label>客户回函编号<input name="reference" required value="${esc(letter?.reference || '')}"></label><label>核验与责任处理意见<input name="reason" required></label></div><div class="form-actions">${submit('确认异常结案依据', 'file-check-2', disabled(ui, ['A']))}${s.execution.lateAcceptances[o.id] ? button('撤回确认', 'withdraw-late', 'undo-2', `data-id="${o.id}" ${disabled(ui, ['A'])}`) : ''}</div></form>`;
  }).join(''));
}

function settlementHandoff(s) {
  const phase = stage(s);
  const next = {
    '初账待商务核查': '待跨境商务主管核查初账',
    '初账退回待核查': '待单证合规专员查证收费',
    '费用待单证查证': '待单证合规专员查证收费',
    '更正账单待核': '待履约调度专员核验更正账单',
    '应付费用待复核': '待单证合规专员复核应付',
    '实际费用待批准': '待跨境商务主管批准实际费用',
    '应付已核·超权限待上级特批': '应付已核清，超出审批权限或贡献底线，待提交上级特批',
    '已上报上级特批·待批复': '已提交上级特批，待批复',
    '待财务支付核销': '待履约调度专员登记支付核销',
    '费用待最终复核': '待单证合规专员最终复核',
    '待对账': closeProblems(s).length ? '尚有闭单事项待处理' : '待履约调度专员提交闭单'
  }[phase] || phase;
  return `<div class="report-line" role="status"><span>${esc(next)}</span></div>`;
}

function settlementFinancial(s, ui) {
  const initial = currentMaterials(s, 'initial_invoice')[0], f = s.finance;
  if (!initial) return section('本批次费用依据', lateHandoff(s) + gateList(payableProblems(s)));
  const corrected = currentMaterials(s, 'corrected_invoice')[0], paid = currentMaterials(s, 'payment')[0];
  const initialCheck = validInitialCheck(s) ? f.initialCheck : null;
  const quotes = currentMaterials(s, 'quote'), ids = [...new Set(initial.fields.lines.map(r => r.chargeId))];
  const amountInput = (label, name, value) => `<label>${label} USD<input name="${name}" type="number" step="0.01" required value="${value === undefined || value === null ? '' : value / 100}"></label>`;
  const initialForm = `<form data-form="initial-invoice-check"><div class="form-grid three"><label>初账编号<input name="reference" readonly value="${esc(initial.reference)}"></label>${authEvidenceSelect('客户 / 上级授权', 'evidence', s.scenario, initialCheck?.evidence || '', true)}<label>处理判断<select name="decision" required><option value="">选择处理</option><option value="return" ${initialCheck?.decision === 'return' ? 'selected' : ''}>退回核查</option><option value="review" ${initialCheck?.decision === 'review' ? 'selected' : ''}>送单证查证费用</option><option value="direct_pay">同意按初账付款</option></select></label>${amountInput('核算初账合计', 'amount', initialCheck?.amountCents)}${amountInput('相对初批准追加', 'additional', initialCheck?.additionalCents)}${amountInput('初账对应作业贡献', 'contribution', initialCheck?.contributionCents)}${reasonTextarea('商务主管判断与交接意见', 'reason', initialCheck?.reason || '', 'initialInvoice')}</div><div class="form-actions">${submit('提交初账判断', 'file-output', disabled(ui, ['A']))}${initialCheck ? pill(initialCheck.decision === 'return' ? '已退回核查' : '已送费用查证', initialCheck.decision === 'return' ? 'amber' : 'green') : ''}</div></form>`;
  const dispute = `<form data-form="dispute" class="spaced-form"><div class="form-grid two"><label>初账编号<input name="reference" readonly value="${esc(initial.reference)}"></label><label>报价含项依据<select name="evidence" required><option value="">选择采购报价</option>${quotes.map(q => `<option ${f.dispute?.evidence === q.reference ? 'selected' : ''}>${esc(q.reference)}</option>`).join('')}</select></label><label>重复收费识别码<select name="chargeId"><option value="">未发现重复</option>${ids.map(id => `<option ${f.dispute?.chargeId === id ? 'selected' : ''}>${esc(id)}</option>`).join('')}</select></label>${amountInput('识别重复收费', 'duplicate', f.dispute?.duplicateCents)}${reasonTextarea('单证合规查证及异议理由', 'reason', f.dispute?.reason || '', 'dispute')}</div><div class="form-actions">${submit('提交费用异议', 'message-square-warning', `${disabled(ui, ['C'])} ${!initialCheck ? 'disabled' : ''}`)}</div></form>`;
  const correctionForm = `<form data-form="invoice"><div class="form-grid two"><label>更正回执编号<input name="reference" readonly value="${esc(corrected?.reference || '')}"></label>${amountInput('核验更正应付', 'amount', f.invoice?.amountCents)}</div><div class="form-actions">${submit('核验修订账单', 'file-check-2', `${disabled(ui, ['D'])} ${!corrected ? 'disabled' : ''}`)}</div></form>`;
  const payable = `<form data-form="payable-review" class="spaced-form"><div class="form-grid two"><label>适用更正账单<input name="reference" readonly value="${esc(f.invoice?.reference || '')}"></label>${amountInput('单证确认应付', 'amount', f.payableReview?.amountCents)}${reasonTextarea('应付依据与交接意见', 'reason', f.payableReview?.reason || '', 'payable')}</div><div class="form-actions">${submit('确认应付费用', 'clipboard-check', `${disabled(ui, ['C'])} ${payableProblems(s).length ? 'disabled' : ''}`)}${pill(validPayableReview(s) ? '应付已复核' : '应付待核', validPayableReview(s) ? 'green' : 'amber')}</div></form>`;
  const escalationNeeded = needsManagementEscalation(s);
  const escExpected = expectedFinance(s);
  const escalationBlock = escalationNeeded ? `<div class="alert error" style="margin-top:14px"><strong>超出审批权限：</strong>已核应付 <b>${money(escExpected?.actualCostCents)}</b>（贡献 <b>${money(escExpected?.contributionCents)}</b>），${esc(approvalProblems(s, true).join('；'))}，需提交上级特批。</div>${validEscalation(s) ? `<div class="report-line" style="margin-top:10px"><span>已上报上级特批 · ${esc(f.escalation.reference)} · 待上级批复</span><strong>${money(f.escalation.amountCents)}</strong></div>` : `<form data-form="escalate-overbudget" class="spaced-form"><div class="form-grid two"><label>特批上报编号<input name="escalationReference" required value="${esc(`YL-ESC-${s.currentPlan.version}`)}"></label><label>已核合法应付对象<input name="reference" readonly value="${esc(f.invoice?.reference || '')}"></label><input type="hidden" name="amount" value="${esc((escExpected?.actualCostCents || 0) / 100)}"><label class="wide">上级异常特批与损益确认上报说明<textarea name="reason" placeholder="请填写特批上报原因与核验情况" required></textarea></label></div><div class="form-actions">${submit('提交上级异常特批上报', 'shield-alert', disabled(ui, ['A']))}${pill('超权限待上报', 'amber')}</div></form>`}` : '';
  const approval = `<form data-form="actual-approval" class="spaced-form"><div class="form-grid three"><label>费用审批对象<input name="reference" readonly value="${esc(f.invoice?.reference || '')}"></label>${authEvidenceSelect('授权来源', 'evidence', s.scenario, f.actualApproval?.evidence || '', true)}${amountInput('实际应付', 'amount', f.actualApproval?.costCents)}${amountInput('相对初批准追加', 'additional', f.actualApproval?.additionalCents)}${amountInput('实际作业贡献', 'contribution', f.actualApproval?.contributionCents)}${reasonTextarea('商务主管费用批准与责任意见', 'reason', f.actualApproval?.reason || '', 'actualApproval')}</div><div class="form-actions">${submit('批准实际费用', 'badge-check', `${disabled(ui, ['A'])} ${!validPayableReview(s) || approvalProblems(s, true).length ? 'disabled' : ''}`)}${pill(validActualApproval(s) ? '当前费用批准有效' : escalationNeeded ? '超权限不可直批' : '待费用批准', validActualApproval(s) ? 'green' : escalationNeeded ? 'red' : 'amber')}</div></form>${escalationBlock}`;
  const rows = [['originalPaid', '原采购已付款', 'originalPaidCents', false], ['replacementPaid', '替代运输已付款', 'replacementPaidCents', true], ['refundReceived', '退款实际到账', 'refundReceivedCents', true], ['cancellation', '明确取消费', 'cancellationCents', true], ['other', '其他实际费', 'otherCents', false], ['boxFee', '已核实际箱使费', 'boxFeeCents', false], ['compensation', '客户约定赔付', 'compensationCents', true]];
  // 2.4 增强：自动带出已签发支付水单 4 组长回执编号；合作模式下无发生 0 项预填 0，保留 3 笔真实发生额人工核填
  const ledgerDefaultVal = (key, zeroPrefill) => {
    if (f.ledger?.[key] !== undefined && f.ledger?.[key] !== null) return f.ledger[key];
    if (isCooperation(s) && zeroPrefill && paid && paid.fields?.[key] === 0) return 0;
    return null;
  };
  const payment = `<form data-form="ledger"><div class="form-grid three"><label class="wide">银行支付水单回执<input name="paymentReference" readonly value="${esc(paid?.reference || '')}"></label>${rows.map(([name, label, key, zeroPrefill]) => amountInput(label, name, ledgerDefaultVal(key, zeroPrefill))).join('')}${[['originalReference', '原款支付编号'], ['replacementReference', '替代支付或零费用依据'], ['refundReference', '到账或不退依据'], ['chargesReference', '箱使费及其他费用依据']].map(([name, label]) => `<label>${label}<input name="${name}" required value="${esc(f.ledger?.[name] || paid?.fields.references?.[name] || '')}"></label>`).join('')}</div><div class="form-actions">${submit('登记支付核销凭证', 'receipt-text', `${disabled(ui, ['D'])} ${!paid || !validActualApproval(s) ? 'disabled' : ''}`)}</div></form>`;
  const terms = `<dl><dt>服务销售价</dt><dd>${money(s.scenario.commercial.salesCents)}</dd><dt>初批准成本</dt><dd>${money(s.baselineApprovedCostCents)}</dd><dt>追加权限</dt><dd>${money(s.scenario.commercial.additionalAuthorityCents)}</dd><dt>最低作业贡献</dt><dd>${money(s.scenario.commercial.minimumContributionCents)}</dd><dt>当前阶段</dt><dd>${esc(stage(s))}</dd></dl>`;
  const initialProof = `<details open><summary>${esc(initial.reference)} · 初版账单明细</summary>${materialCard(initial)}</details>`;
  const correctedProof = corrected ? materialCard(corrected) : '<div class="small muted">结算中心更正确认单尚未签发</div>';
  const paymentProof = paid ? `<details><summary>${esc(paid.reference)} · 支付水单依据</summary>${materialCard(paid)}</details>` : '<div class="small muted">尚无适用的银行支付水单回执</div>';
  const quoteProofs = `<div class="receipt-forms">${quotes.map(q => `<details><summary>${esc(q.reference)} · ${esc(q.fields.containerId)}采购报价</summary>${materialCard(q)}</details>`).join('')}</div>`;
  const sub = activeSubView(s, ui, 'finance');
  let work;
  if (ui.role === 'A') {
    work = subpane('initial', sub, section('初账判断', initialProof + initialForm)) +
      subpane('actual', sub, section('实际费用批准', correctedProof + approval));
  } else if (ui.role === 'C') {
    const reviewButton = button('提交最终费用复核', 'fee-review', 'badge-check', ledgerProblems(s).length ? 'disabled' : '');
    work = subpane('dispute', sub, section('收费查证与异议', initialProof + quoteProofs + dispute)) +
      subpane('payable', sub, section('应付复核', correctedProof + payable)) +
      subpane('final', sub, section('最终费用复核', paymentProof + gateList(ledgerProblems(s)), reviewButton));
  } else {
    work = subpane('invoice', sub, section('更正账单核验', correctedProof + correctionForm)) +
      subpane('payment', sub, section('应付支付与核销', paymentProof + payment));
  }
  const finish = ui.role === 'D' ? button('提交闭单', 'close', 'circle-check-big', s.closed || closeProblems(s).length ? 'disabled' : '') : '';
  return `<div class="two-col"><div>${work}</div><aside class="coordination-context">${section('费用交接', settlementHandoff(s))}${section('本批次商务条件', terms)}${section('全批闭单检查', gateList(closeProblems(s)), finish)}</aside></div>`;
}

function auditTable(audit) {
  const rows = audit.filter(a => a.action !== 'RESTORE_STANDARD');
  return `<div class="table-wrap"><table class="log-table"><thead><tr><th class="num-col">序号</th><th>岗位</th><th>操作</th><th>版本</th><th>操作时刻 UTC+08</th><th>依据 / 原因 / 错误</th></tr></thead><tbody>${[...rows].reverse().map(a => `<tr><td class="num-col">${a.sequence}</td><td><strong class="num">${esc(ROLE_CODES[a.actor] || a.actor)}</strong><div class="small muted">${esc(roleNames[a.actor] || a.operator || '')}</div></td><td><strong>${esc(actionLabel(a.action, a))}</strong></td><td class="num">${esc(a.newValue?.planVersion || '-')}</td><td class="nowrap num">${displayTime(a.timestamp || a.at, 'Asia/Taipei')}</td><td>${esc(a.error || a.reason)}</td></tr>`).join('')}</tbody></table></div>`;
}

function settlementSummary(r) {
  const f = r.settlement;
  const rows = [
    ['跨境商务主管', '初账判断', f.initialCheck?.decision === 'return' ? '退回核查' : f.initialCheck ? '送费用查证' : '待核', f.initialCheck?.reference, f.initialCheck?.amountCents],
    ['单证合规专员', '收费异议', f.dispute?.chargeId || '待核', f.dispute?.evidence, f.dispute?.duplicateCents],
    ['履约调度专员', '更正确认', f.correctedInvoice ? '已核' : '待核', f.correctedInvoice?.reference, f.correctedInvoice?.amountCents],
    ['单证合规专员', '应付复核', f.payableReviewValid ? '有效' : '待核', f.payableReview?.reference, f.payableReview?.amountCents],
    ['跨境商务主管', '费用批准', f.actualApprovalValid ? '有效' : '待批', f.actualApproval?.invoiceReference, f.actualApproval?.costCents],
    ['履约调度专员', '支付核销', f.ledger ? '已登记' : '待核销', f.ledger?.paymentReference, r.financials?.cashNetCents],
    ['单证合规专员', '最终核销', f.finalReview ? '已复核' : '待核', f.finalReview?.evidence, f.finalReview ? r.financials?.actualCostCents : null]
  ];
  return section('岗位费用交接', `<div class="table-wrap"><table><thead><tr><th>岗位</th><th>业务产物</th><th>判断 / 状态</th><th>适用依据</th><th class="num-col">USD</th></tr></thead><tbody>${rows.map(([role, task, status, source, amount]) => `<tr><td class="nowrap">${esc(role)}</td><td>${esc(task)}</td><td>${esc(status)}</td><td class="mono">${esc(source || '尚未提交')}</td><td class="num-col">${money(amount)}</td></tr>`).join('')}</tbody></table></div>`);
}

function report(s, ui) {
  const r = trainingReport(s);
  const financeCards = r.financials ? `<div class="metric-cards">
    <div class="metric-card"><span>规划直接成本</span><strong>${money(r.financials.plannedCostCents)}</strong></div>
    <div class="metric-card"><span>应核实际直接成本</span><strong>${money(r.financials.actualCostCents)}</strong></div>
    <div class="metric-card"><span>作业贡献</span><strong>${money(r.financials.contributionCents)}</strong></div>
    <div class="metric-card"><span>异常变更次数</span><strong>${r.planningEvents}</strong></div>
    <div class="metric-card wide"><span>有效审批 / 单证</span><strong>${r.approvalValid ? '是' : '否'} / ${r.documents.reviewValid ? '是' : '否'}</strong></div>
  </div>` : '<p class="muted">条件尚未完整确认。</p>';

  const undoBtn = ui.shared && s.competition?.standardRestore ? `<button type="button" class="button" data-action="undo-restore">${icon('undo-2')}已完成</button>` : '';
  const resetFold = ui.role === 'A' ? `<details class="danger-zone-fold no-print"><summary>批次运维设置</summary><div class="danger-zone-body"><span class="small muted">重置业务批次将清空当前局域网共享台账并生成新批次编码（原有热敏标签将失效）。</span>${undoBtn}<button type="button" class="button danger" data-action="new-competition">${icon('rotate-ccw')}重置业务批次</button></div></details>` : '';

  return `${section('豫链山海 · 本批次海陆联运履约复盘', `<div class="small muted" style="margin-bottom:16px">${esc(s.scenario.name)} · ${r.status} · R${s.revision} · ${s.currentPlan?.version || '未提交'} / D${s.documents.version}</div><article class="report-area">${kpis(s)}<h3>运输决策与约束</h3>${s.currentPlan ? containerCards(s.currentPlan, s.scenario) + timeline(s.currentPlan) : '<p class="muted">尚无已提交方案。</p>'}<h3>费用与结算明细</h3>${financeCards}${r.settlement ? settlementSummary(r) : ''}<h3>签收与返空</h3><div class="table-wrap"><table><thead><tr><th>对象</th><th>凭证</th><th>实际时刻 UTC+03</th><th class="num-col">金额 / 数量</th></tr></thead><tbody>${Object.values(r.pods).map(p => `<tr><td class="num">${p.orderId} / ${p.containerId}</td><td class="mono">${esc(p.reference)}</td><td class="num">${dt(p.deliveredAt)}</td><td class="num-col">${p.count}件</td></tr>`).join('')}${Object.values(r.returns).map(p => `<tr><td class="num">${p.containerId} 返空</td><td class="mono">${esc(p.reference)}</td><td class="num">${dt(p.returnAt)}</td><td class="num-col">箱使费 ${money(p.boxFeeCents)}</td></tr>`).join('')}</tbody></table></div><h3>全批业务检查</h3>${gateList(r.closeBlockers)}<h3>全链路防错审计记录</h3>${auditTable(r.audit.slice(-20))}</article>${resetFold}`, `<div class="actions no-print">${toolButton('打印报告', 'print', 'printer')}${toolButton('导出报告', 'export-report', 'file-down')}${toolButton('导出完整审计', 'export-audit', 'scroll-text')}</div>`)}`;
}
