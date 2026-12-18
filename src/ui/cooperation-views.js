import { displayTime, money } from '../core/values.js';
import { isCooperation, operationWindow, proposalCost, validChangeBasis, validCommercialReview, validOperationAssessment } from '../core/cooperation.js';
import { currentMaterials } from '../core/materials.js';
import { dispatchProblems } from '../core/workflow.js';
import { DESTINATION_OPTIONS, deadlineOptions, reasonTextarea } from './presets.js';

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const icon = name => `<i data-lucide="${name}" aria-hidden="true"></i>`;
const submit = (label, name, blocked = false) => `<button class="button primary" type="submit" ${blocked ? 'disabled' : ''}>${icon(name)}${label}</button>`;
const section = (title, body) => `<section class="section cooperation-section"><div class="section-title"><h2>${title}</h2></div><div class="section-body">${body}</div></section>`;
const evidence = (title, ref, body) => `<div class="cooperation-evidence"><div class="evidence-head"><strong>${esc(title)}</strong><span class="evidence-ref">${esc(ref)}</span></div>${body}</div>`;
const number = (label, name, value, step = '1') => `<label>${label}<input name="${name}" type="number" min="0" step="${step}" required value="${value ?? ''}"></label>`;
const hidden = (name, value) => `<input type="hidden" name="${name}" value="${esc(value)}">`;
const reason = (value, presetKey = '') => presetKey
  ? reasonTextarea('判断与交接依据', 'reason', value, presetKey)
  : `<label class="wide">判断与交接依据<textarea name="reason" required>${esc(value)}</textarea></label>`;
const select = (label, name, options, selected = '') => `<label>${label}<select name="${name}" required><option value="">待选择</option>${options.map(([v, text]) => `<option value="${esc(v)}" ${v === selected ? 'selected' : ''}>${esc(text)}</option>`).join('')}</select></label>`;
const frozen = s => !!s.currentPlan?.cooperationBinding && !s.planStale;

export function cscSafetyMeter(grossG, tareG, payloadG, maxGrossG) {
  const vgmG = grossG + tareG;
  const loadPct = Math.min(100, (grossG / Math.max(payloadG, 1)) * 100);
  const cscPct = Math.min(100, (vgmG / Math.max(maxGrossG, 1)) * 100);
  const safe = vgmG <= maxGrossG && grossG <= payloadG;
  const tone = !safe ? 'bad' : cscPct >= 90 ? 'warn' : 'ok';
  return `<div class="csc-meters">
    <div class="csc-row">
      <span>载重率 <b>${(grossG / 1000).toLocaleString('en-US')} / ${(payloadG / 1000).toLocaleString('en-US')} kg</b></span>
      <span class="num">${loadPct.toFixed(1)}%</span>
    </div>
    <div class="csc-bar"><i class="load" style="width:${loadPct.toFixed(1)}%"></i></div>
    <div class="csc-row">
      <span>CSC 箱门限重（VGM）<b>${(vgmG / 1000).toLocaleString('en-US')} / ${(maxGrossG / 1000).toLocaleString('en-US')} kg</b></span>
      <span class="num ${tone === 'ok' ? 'good' : 'danger-text'}">${cscPct.toFixed(1)}% · ${safe ? 'CSC 安全' : '超限拦截'}</span>
    </div>
    <div class="csc-bar"><i class="csc ${tone}" style="width:${cscPct.toFixed(1)}%"></i></div>
  </div>`;
}

export function proposalBoard(s, groups) {
  return groups.map((g, i) => `<div class="proposal-column"><h3>C${String(i + 1).padStart(2, '0')} <span class="small muted">${esc(g.type || '待定箱型')} / ${esc(g.serviceId || '待定服务')}</span></h3><div class="proposal-cargo">${g.orderIds.map(id => `<div class="proposal-token">${icon('package')}<strong>${esc(id)}</strong><span>${s.scenario.orders.find(o => o.id === id).count}托</span></div>`).join('')}</div><div class="small muted num">${g.orderIds.length}票 · ${g.orderIds.reduce((n, id) => n + s.scenario.orders.find(o => o.id === id).count, 0)}托</div></div>`).join('');
}

export function initialBaselineGroups(s) {
  const src = s.scenario?.cooperation?.initialGroups
    || (s.currentPlan?.containers?.length === 4 ? s.currentPlan.containers : null);
  if (Array.isArray(src) && src.length === 4) {
    return src.map(g => ({
      type: g.type || '',
      serviceId: g.serviceId || '',
      orderIds: [...(g.orderIds || [])]
    }));
  }
  return Array.from({ length: 4 }, () => ({ type: '', serviceId: '', orderIds: [] }));
}

export function defaultProposalGroups(s) {
  const draft = s.cooperation?.proposalDraft;
  if (draft?.groups) return draft.groups;
  const published = s.cooperation?.proposal;
  if (published?.groups?.length === 4) {
    return published.groups.map(g => ({
      type: g.type || '',
      serviceId: g.serviceId || '',
      orderIds: [...(g.orderIds || [])]
    }));
  }
  return initialBaselineGroups(s);
}

export function proposalForm(s) {
  const draft = s.cooperation.proposalDraft;
  const published = s.cooperation.proposal;
  const groups = defaultProposalGroups(s);
  const statusLabel = draft
    ? '草稿已保存'
    : published
      ? `已载入 ${esc(published.reference)}`
      : '已载入原方案分柜基线';
  return section('联运规划专员｜手工分柜草案', `<form data-form="cooperation-proposal"><fieldset class="proposal-fieldset" ${s.execution.dispatches.length ? 'disabled' : ''}><div id="proposal-board" class="proposal-board">${proposalBoard(s, groups)}</div><div class="proposal-controls">${groups.map((g, i) => `<div><h3>C${String(i + 1).padStart(2, '0')}</h3>${select('箱型', `box:${i}:type`, s.scenario.containers.map(b => [b.id, b.id]), g.type)}${select('承运服务', `box:${i}:service`, s.scenario.services.map(v => [v.id, `${v.id} ${v.name}`]), g.serviceId)}</div>`).join('')}</div><div class="table-wrap"><table><thead><tr><th>订单</th><th>货物 / 托盘</th><th>交期 UTC+03</th><th>分配柜位</th></tr></thead><tbody>${s.scenario.orders.map(o => {
    const index = groups.findIndex(g => g.orderIds.includes(o.id));
    return `<tr><td class="num">${o.id}</td><td>${esc(o.goods)} · <span class="num">${o.count}</span>托</td><td class="num nowrap">${displayTime(o.deadlineAt)}</td><td><select name="assign:${o.id}" aria-label="${o.id}分配柜位"><option value="">待分柜</option>${groups.map((g, i) => `<option value="${i}" ${i === index ? 'selected' : ''}>C${String(i + 1).padStart(2, '0')}</option>`).join('')}</select></td></tr>`;
  }).join('')}</tbody></table></div><div class="form-grid" style="margin-top:16px">${reason(draft?.note, 'proposal')}</div><div class="form-actions">${submit('发布候选并核采购', 'send', !!s.execution.dispatches.length)}<button class="button" type="button" data-action="reset-proposal-baseline" ${s.execution.dispatches.length ? 'disabled' : ''}>${icon('rotate-ccw')}恢复原订 P1 分柜</button><span class="small muted">${statusLabel}</span></div></fieldset></form>`);
}

export function candidatePanel(s) {
  if (!s.cooperation?.proposal) return '';
  const p = s.cooperation.proposal, preview = p.transportPreview, window = operationWindow(s.scenario, p.groups, 0);
  return section(`候选交接 · ${esc(p.reference)}`, `<div class="cooperation-status"><span>采购候选 <b class="num">${preview.status === 'optimal' ? money(preview.plans[0].costCents) : '未通过'}</b></span><span>单证预核：${validChangeBasis(s) ? '已登记' : '待核'}</span><span>调度作业：${validOperationAssessment(s) ? s.cooperation.operations.feasible ? '可执行' : '赶不上截港' : '待评估'}</span><span>商务判断：${validCommercialReview(s) ? ({ ready: '同意送审', hold: '待作业整改', return: '退回' }[s.cooperation.commercialReview.decision]) : '待核'}</span></div><div class="table-wrap"><table><thead><tr><th>柜位</th><th>箱型 / 服务</th><th>订单</th></tr></thead><tbody>${p.groups.map((g, i) => `<tr><td class="num">C${String(i + 1).padStart(2, '0')}</td><td class="num">${g.type} / ${g.serviceId}</td><td class="num">${g.orderIds.join(' / ')}</td></tr>`).join('')}</tbody></table></div>${preview.status !== 'optimal' ? `<div class="alert error">${preview.reasons.map(esc).join('；')}</div>` : ''}${window.windows.length ? `<div class="small muted" style="margin-top:10px">最紧截港窗口 <b class="num">${Math.min(...window.windows.map(w => w.availableHours))}</b> 小时</div>` : ''}`);
}

export function intakePanel(s) {
  const p = s.scenario.cooperation, a = s.cooperation.acceptance, urgent = s.scenario.orders.find(o => o.id === 'E01'), c = s.scenario.commercial;
  const source = evidence('客户运输委托与商务授权书', p.intakeReference, `<dl><dt>目的地 / 附件</dt><dd>MODJO / 8票</dd><dt>急件交期 UTC+03</dt><dd>${displayTime(urgent.deadlineAt)}</dd><dt>物流服务价</dt><dd>${money(c.salesCents)}</dd><dt>最低贡献 / 追加权限</dt><dd>${money(c.minimumContributionCents)} / ${money(c.additionalAuthorityCents)}</dd><dt>独柜货物</dt><dd>E07</dd></dl>`);
  return section('跨境商务主管｜委托受理', source + (a ? `<div class="report-line"><span>${a.reference} · 八票受理已登记</span><strong>成本上限 ${money(a.costCeilingCents)}</strong></div>` : `<form data-form="cooperation-intake">${hidden('evidence', p.intakeReference)}<div class="form-grid three">${number('核附件票数', 'orderCount')}${select('交付地', 'destination', DESTINATION_OPTIONS)}${number('核服务价 USD', 'sales', '', '0.01')}${number('成本上限 USD', 'ceiling', '', '0.01')}${number('初批后追加权限 USD', 'authority', '', '0.01')}${select('急件交期（含时区）', 'deadline', deadlineOptions(s.scenario))}${reason('', 'intake')}</div><div class="form-actions">${submit('签发受理单', 'file-check-2')}</div></form>`));
}

export function initialLoadingPanel(s) {
  if (!s.currentPlan || s.competition.receivedEvents.length) return '';
  const c = s.currentPlan.containers[1], box = s.scenario.containers.find(v => v.id === c.type), r = s.cooperation.initialLoading;
  const submitted = r?.planVersion === s.currentPlan.version;
  const orderRows = c.orderIds.map(id => {
    const o = s.scenario.orders.find(row => row.id === id);
    return `${o.id}（${o.count}托 · 净重 ${o.netG / 1000}kg / 毛重 ${o.grossG / 1000}kg）`;
  }).join('；');
  const meterHtml = submitted
    ? cscSafetyMeter(c.grossG, box.tareG, box.payloadG, box.maxGrossG)
    : '<div class="small muted" style="margin:6px 0">请根据上方托盘件数、货毛重与箱门自重自行核算 SOLAS VGM 并提交预验（提交后点亮 CSC 校核条）。</div>';
  return section('履约调度专员｜原订代表柜 VGM 预验', `${evidence(`原订代表柜配载与 CSC 限重依据 · ${c.id} / ${c.type}`, s.scenario.cooperation.reservationReference, `<p>${orderRows}</p><p>箱门实拍自重 <span class="num">${box.tareG / 1000}</span> kg；最大载荷 <span class="num">${box.payloadG / 1000}</span> kg；CSC 最大总重 <span class="num">${box.maxGrossG / 1000}</span> kg</p>${meterHtml}`)}<form data-form="cooperation-initial-loading">${hidden('containerId', c.id)}${hidden('planVersion', s.currentPlan.version)}${hidden('evidence', s.scenario.cooperation.reservationReference)}<div class="form-grid three">${number('托盘单元合计', 'count', r?.count)}${number('货物毛重 kg', 'gross', r ? r.grossG / 1000 : '', '0.001')}${number('VGM kg', 'vgm', r ? r.vgmG / 1000 : '', '0.001')}${reason(r?.reason, 'initialLoading')}</div><div class="form-actions">${submit('登记原订预验', 'clipboard-check', !!s.cooperation.pendingNotice)}${r ? '<span class="chip ok">当前原订预验已登记</span>' : ''}</div></form>`);
}

export function basisPanel(s) {
  if (!s.cooperation?.proposal) return '';
  const p = s.scenario.cooperation, r = s.cooperation.basis;
  return section('单证合规专员｜候选作业依据预核', `${evidence('整托移动作业条款', p.clauseReference, `<p>${esc(p.movementClause.conditions)}</p>`)}<form data-form="cooperation-basis">${hidden('proposalReference', s.cooperation.proposal.reference)}${hidden('evidence', p.clauseReference)}<div class="cooperation-checks"><label><input type="checkbox" name="whole" ${r?.wholePalletOnly ? 'checked' : ''}>按原包装整托移动</label><label><input type="checkbox" name="noSplit" ${r?.noSplit ? 'checked' : ''}>不得拆托改变原委托</label><label><input type="checkbox" name="preparation" ${r?.preparationOnly ? 'checked' : ''}>提前作业仅限隔离准备</label></div><div class="form-grid">${reason(r?.reason, 'basis')}</div><div class="form-actions">${submit('签发候选预核意见', 'file-check-2', frozen(s))}${r ? `<span class="chip ok mono">${esc(r.reference)}</span>` : ''}</div></form>`);
}

export function operationPanel(s) {
  if (!s.cooperation?.proposal) return '';
  const p = s.scenario.cooperation, policy = p.operationPolicy, r = s.cooperation.operations;
  return section('履约调度专员｜作业排程与班组报价', `${evidence('仓内作业排班与班组报价', p.operationReference, `<dl><dt>单证预核</dt><dd>${policy.documentHours}小时</dd><dt>仓内整托调位</dt><dd>${policy.stagingHours}小时</dd><dt>合流后复验与进港</dt><dd>${policy.releaseHours}小时</dd><dt>独立班组追加报价</dt><dd>${money(policy.parallelChargeCents)}</dd></dl><p>变更追加工时；基础进港作业另按${s.scenario.originOperationHours}小时计入。</p><p>${esc(policy.parallelScope)}</p><p>${esc(policy.zeroSequentialBasis)}</p>`)}<form data-form="cooperation-operations">${hidden('proposalReference', s.cooperation.proposal.reference)}${hidden('evidence', p.operationReference)}<div class="form-grid three">${select('作业方式', 'method', [['sequential', '顺序作业'], ['parallel', '并行隔离准备'], ['unchanged', '不改变分柜与箱型']], r?.method)}${number('核追加作业耗时 h', 'hours', r?.durationHours)}${number('追加作业费 USD', 'charge', r ? r.chargeCents / 100 : '', '0.01')}${reason(r?.reason, 'operations')}</div><div class="form-actions">${submit('登记作业评估', 'calendar-check', frozen(s) || !validChangeBasis(s))}</div></form>${r ? `<div class="alert ${r.feasible ? 'success' : 'error'}">${r.feasible ? '作业窗口满足' : '作业完成后错过截港'}${r.marginHours === null ? '' : ` · 最紧余量 ${r.marginHours}小时`}</div>` : ''}`);
}

export function commercialPanel(s) {
  if (!s.cooperation?.proposal) return '';
  const r = s.cooperation.commercialReview, cost = validOperationAssessment(s) ? proposalCost(s) : null;
  return section('跨境商务主管｜候选预算与权限判断', `${evidence('目的港返空排班计划', s.scenario.cooperation.forecastReference, `<p>${esc(s.scenario.cooperation.returnForecast.scope)}</p>`)}${cost ? `<div class="table-wrap" style="margin-bottom:16px"><table><thead><tr><th>采购报价</th><th>作业采购</th><th>预计箱使费预留</th></tr></thead><tbody><tr><td class="num">${money(cost.transportCents)}</td><td class="num">${money(cost.operationCents)}</td><td class="num">${money(cost.reserveCents)}</td></tr></tbody></table></div>` : ''}<form data-form="cooperation-commercial">${hidden('proposalReference', s.cooperation.proposal.reference)}${hidden('evidence', s.scenario.commercial.evidenceId)}<div class="form-grid two">${number('核预计总成本 USD', 'amount', r ? r.amountCents / 100 : '', '0.01')}${number('相对初批追加 USD', 'additional', r ? r.additionalCents / 100 : '', '0.01')}${number('预计作业贡献 USD', 'contribution', r ? r.contributionCents / 100 : '', '0.01')}${select('候选判断', 'decision', [['return', '退回费用整改'], ['hold', '待作业整改'], ['ready', '同意送正式方案']], r?.decision)}${reason(r?.reason, 'commercial')}</div><div class="form-actions">${submit('登记候选商务判断', 'scale', frozen(s) || !cost)}</div></form>`);
}

export function completionPanel(s) {
  if (!s.cooperation?.proposal) return '';
  const proof = currentMaterials(s, 'change_operation')[0];
  if (!proof) return '';
  const r = s.cooperation.actualOperations, blocked = dispatchProblems(s).some(p => p !== '当前换柜作业尚未按签发凭证核验完成');
  return section('履约调度专员｜换柜排程预核与班组费核验', `${evidence('换柜并行作业预核与班组费确认单', proof.reference, `<p>并行排程耗时 <span class="num">${proof.fields.durationHours}</span>小时；依约外包班组费 <span class="num">${money(proof.fields.chargeCents)}</span></p><p>关联 <span class="mono">${esc(proof.fields.proposalReference)}</span> / <span class="mono">${esc(proof.fields.assessmentReference)}</span></p>${proof.fields.executionScope ? `<p class="small muted">${esc(proof.fields.executionScope)}</p>` : ''}`)}<form data-form="cooperation-complete">${hidden('reference', proof.reference)}<div class="form-grid two">${number('核排程耗时 h', 'hours', r?.fields.durationHours)}${number('核班组费 USD', 'charge', r ? r.fields.chargeCents / 100 : '', '0.01')}${reason(r?.reason, 'completeOps')}</div><div class="form-actions">${submit('核验换柜预核与班组费', 'clipboard-check', blocked || !!r || !!s.execution.dispatches.length)}${r ? '<span class="chip ok">当前换柜预核与班组费已核验</span>' : ''}</div></form>`);
}

export function solvePanel(s) {
  if (!s.competition?.receivedEvents?.length) return '';
  const p = s.cooperation.proposal, result = s.solveResult;
  const solveAction = `<div class="actions" style="margin-bottom:18px"><button class="button primary" data-action="solve" ${!p || !validCommercialReview(s) || s.cooperation.commercialReview.decision !== 'ready' || s.execution.dispatches.length ? 'disabled' : ''}>${icon('calculator')}核算正式方案</button></div>`;
  const solvedSection = result ? section('正式方案核算', result.status === 'optimal' ? `<div class="table-wrap"><table><thead><tr><th>运输采购</th><th>合法作业采购</th><th>预计总成本含箱使费预留</th></tr></thead><tbody><tr><td class="num">${money(result.plans[0].transportCostCents)}</td><td class="num">${money(result.plans[0].operationCents)}</td><td class="num">${money(result.plans[0].costCents)}</td></tr></tbody></table></div>${reasonTextarea('联运规划专员｜正式方案与交接依据', 'decisionReason', '', 'planP2', { extraClass: 'decision-field' })}<div class="form-actions"><button class="button primary" data-action="submit-plan">${icon('send')}提交正式方案</button></div>` : `<div class="alert error">${result.reasons.map(esc).join('；')}</div>`) : '';
  return solveAction + solvedSection;
}

export function cooperationPanel(s, ui) {
  if (!isCooperation(s)) return '';
  let out = '';
  if (ui.role === 'A' && ui.view === 'report' && s.closed) out += section('跨境商务主管｜客户双语交付', `<button class="button primary" data-action="export-client-brief">${icon('file-down')}导出中英双语莫焦交付简报</button>`);
  if (ui.role === 'A' && ui.view === 'coordination') out += intakePanel(s);
  if (ui.role === 'D' && ui.view === 'fulfillment' && ui.fulfillmentTab !== 'receipts') out += initialLoadingPanel(s);
  if (s.cooperation.proposal && ['coordination', 'documents', 'fulfillment', 'optimization', 'exceptions'].includes(ui.view)) {
    out += candidatePanel(s);
    if (ui.role === 'C' && ui.view === 'documents') out += basisPanel(s) + labelPanel(s, 'C') + (s.documents.history.some(h => h.status === 'unsubmitted') ? `<div class="actions" style="margin-bottom:16px"><button class="button" data-action="export-previous-draft">${icon('download')}导出留存旧草稿</button></div>` : '');
    if (ui.role === 'D' && ui.view === 'fulfillment' && ui.fulfillmentTab !== 'receipts') out += operationPanel(s) + labelPanel(s, 'D') + completionPanel(s);
    if (ui.role === 'A' && ui.view === 'coordination') out += commercialPanel(s);
  }
  return out;
}

export function cooperationOptimization(s) {
  if (!s.competition.receivedEvents.length) return null;
  return proposalForm(s) + solvePanel(s);
}

export function labelPanel(s, role) {
  const corrections = currentMaterials(s, 'sample_correction');
  if (!s.currentPlan?.cooperationBinding) return '';
  const rows = role === 'C' ? s.cooperation.originalSamples.filter(t => corrections.some(m => m.fields.sampleId === t.id)) : s.cooperation.originalSamples;
  if (!rows.length) return '';
  return section('原箱唛标签与当前更正依据', `<div class="table-wrap"><table><thead><tr><th>出运货件</th><th>原分配柜位</th><th>原箱唛编号</th><th>单证合规更正凭证</th></tr></thead><tbody>${rows.map(t => {
    const proof = corrections.find(m => m.fields.sampleId === t.id);
    return `<tr><td class="num">货件 ${esc(t.order)}</td><td class="num">${t.label_container}</td><td class="mono">${t.reference}</td><td class="mono">${proof ? `${proof.fields.correctedContainer} / ${esc(proof.reference)}` : '无须更正'}</td></tr>`;
  }).join('')}</tbody></table></div>${role === 'C' ? `<div class="form-actions"><button class="button" data-action="export-labels">${icon('download')}导出更正箱唛标签</button></div>` : ''}`);
}
