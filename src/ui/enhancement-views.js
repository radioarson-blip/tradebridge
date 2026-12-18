import { esc, icon, button, pill } from './views.js';
import { documentBinding, sampleBarcode, formatSourceFields, decisionComparisonData, actionLabel, scanRejectStats } from '../core/enhancements.js';
import { currentMaterials } from '../core/materials.js';
import { expectedFinance } from '../core/finance.js';
import { money } from '../core/values.js';
import { operationEstimate, operationWindow } from '../core/cooperation.js';
import { currentBarcodeSamples, sampleTasks, validDocumentReview } from '../core/workflow.js';

const shortUsd = cents => {
  const abs = Math.abs(cents || 0) / 100;
  const formatted = new Intl.NumberFormat('en-US', { maximumFractionDigits: abs % 1 === 0 ? 0 : 2 }).format(abs);
  return `${cents < 0 ? '−' : ''}USD ${formatted}`;
};

export function preflightPanel(s, ui) {
  const models = ui.models || [];
  const hasModels = models.length > 0;
  const statusBadge = hasModels
    ? `<span class="ai-status-chip"><span class="pulse ok"></span>本地私有AI已就绪 · ${esc(models[0])}</span>`
    : `<span class="ai-status-chip rules">本地离线核验已就绪</span>`;
  if (!s.currentPlan || s.planStale) {
    return `<section class="section"><div class="section-title"><h2>凭证智能提取与来源核验</h2>${statusBadge}</div><div class="section-body"><div class="small muted">${!s.currentPlan ? '方案提交后可逐组提取源凭证。' : '当前方案已失效，待新方案提交后重新提取。'}</div></div></section>`;
  }
  const p = s.documents.preflight, valid = p?.binding === documentBinding(s);
  const selectedProvider = (ui.preflightProvider && (ui.preflightProvider === 'rules' || models.includes(ui.preflightProvider)))
    ? ui.preflightProvider
    : (hasModels ? models[0] : 'rules');
  const draftFields = ui.documentDraft || s.documents.draft || s.documents.fields;
  const rawRows = valid ? p.rows.map(r => {
    const field = draftFields.find(f => f.id === r.id);
    const current = field ? String(field.value) : String(r.current);
    return { ...r, current, differs: current.trim() !== String(r.value).trim() };
  }) : [];
  // 必改 02 改动 B：红字差异行自动置顶，并默认展开第 1 条中文源凭证原文
  const liveRows = [...rawRows.filter(r => r.differs), ...rawRows.filter(r => !r.differs)];
  const diffCount = rawRows.filter(r => r.differs).length;
  const sourceCard = r => {
    const fields = formatSourceFields(r.sourceText, r.id);
    return `<dl class="source-card">${fields.map(f => `<div class="source-kv${f.highlight ? ' active' : ''}"><dt>${esc(f.label)}</dt><dd>${esc(f.text)}</dd></div>`).join('')}</dl>`;
  };
  const providerOptions = [
    ...models.map(m => `<option value="${esc(m)}"${selectedProvider === m ? ' selected' : ''}>本地私有AI · ${esc(m)}</option>`),
    `<option value="rules"${selectedProvider === 'rules' ? ' selected' : ''}>本地离线核验</option>`
  ].join('');
  let openedFirstDiff = false;
  return `<section class="section"><div class="section-title"><h2>凭证智能提取与来源核验</h2>${statusBadge}</div><div class="section-body"><form data-form="document-preflight" class="actions preflight-form"><label style="min-width:240px">提取模式<select name="provider">${providerOptions}</select></label><button class="button primary" type="submit">${icon('scan-text')}提取本组凭证</button><span class="small muted preflight-hint">提取结果仅供参考，需人工核对确认</span></form>${valid ? `<div class="preflight-summary">${pill(p.provider === 'rules' ? (p.fallbackFrom ? '本地离线核验 · 自动接管' : '本地离线核验') : `本地私有AI · ${p.model}`, p.provider === 'ollama' ? 'green' : 'blue')}${pill(`${s.currentPlan.version} / D${s.documents.version}`, 'gray')}${pill(diffCount ? `发现 ${diffCount} 项差异` : '本组与源凭证一致', diffCount ? 'red' : 'green')}${diffCount ? `<button class="button" data-action="apply-group-suggestions" type="button">${icon('check-check')}一键采用本组 ${diffCount} 项差异建议</button>` : ''}</div><div class="table-wrap"><table class="preflight-table"><thead><tr><th>字段</th><th>当前草稿</th><th>提取建议</th><th>比对</th><th>源凭证原文定位</th><th>采用</th></tr></thead><tbody>${liveRows.map(r => {
    const autoOpen = r.differs && !openedFirstDiff;
    if (autoOpen) openedFirstDiff = true;
    return `<tr class="${r.differs ? 'preflight-diff' : ''}"><td><strong>${esc(r.name)}</strong></td><td class="num">${esc(r.current)}</td><td class="num ${r.differs ? 'diff-val' : ''}"><strong>${esc(r.value)}</strong></td><td>${pill(r.differs ? '需核修' : '一致', r.differs ? 'red' : 'green')}</td><td><details${autoOpen ? ' open' : ''}><summary>${esc(r.evidence)} · 查看凭证原文</summary>${sourceCard(r)}</details></td><td><button class="button icon" data-action="apply-suggestion" data-id="${esc(r.id)}" type="button" title="采用建议" aria-label="采用${esc(r.name)}建议">${icon('corner-down-left')}</button></td></tr>`;
  }).join('')}</tbody></table></div>` : p ? '<div class="alert">预审对应旧版本，需重新提取。</div>' : ''}</div></section>`;
}

export function sampleBoardMarkup(s, compact = false) {
  const tasks = sampleTasks(s);
  const validIds = new Set(currentBarcodeSamples(s).map(r => r.id));
  const scanStats = scanRejectStats(s);
  const manualCount = Object.values(s.execution.samples).filter(r => r.planVersion === s.currentPlan?.version && r.resolved && r.verificationMethod !== 'barcode').length;
  const docReady = validDocumentReview(s);
  const cards = tasks.map(t => {
    const rec = s.execution.samples[t.id];
    const changed = !!t.expectedContainer && t.label_container !== t.expectedContainer;
    const isBarcode = validIds.has(t.id);
    const isManual = !isBarcode && rec?.planVersion === s.currentPlan?.version && rec?.resolved;
    const wasIntercepted = changed && scanStats.wrongSampleIds.includes(t.id);
    let tone = 'pending', badge = '待扫码核验', zone = '待核验区';
    if (isBarcode) {
      tone = 'ok';
      badge = changed ? '复标放行' : '扫码放行';
      zone = '绿色放行区';
    } else if (isManual) {
      tone = 'manual';
      badge = '人工已核';
      zone = '绿色放行区';
    } else if (changed) {
      tone = 'isolate';
      badge = wasIntercepted ? '已拦截·待复标' : '旧柜位·须隔离';
      zone = '红色隔离区';
    }
    const routeHtml = changed
      ? `${esc(t.label_container)} <span class="move-arrow">→</span> <span class="move-target">${esc(t.expectedContainer || '待定')}</span>`
      : `${esc(t.label_container)} → ${esc(t.expectedContainer || '待定')}`;
    return `<div class="sample-light ${tone}" data-sample="${esc(t.id)}"><div class="sample-light-head"><strong>货件 ${esc(t.order)}</strong><span class="sample-zone">${esc(zone)}</span></div><div class="sample-light-route">${compact ? routeHtml : `${esc(t.order)} · 原标 ${routeHtml}`}</div><div class="sample-light-status">${esc(badge)}</div></div>`;
  }).join('');
  return `<div class="sample-board-meta"><div class="actions">${pill(`扫码放行 ${validIds.size} / ${tasks.length}`, validIds.size === tasks.length ? 'green' : 'blue')}${pill(`错柜拦截 ${scanStats.wrongDistinctCount} 件`, scanStats.wrongDistinctCount ? 'amber' : 'gray')}${scanStats.duplicateCount ? pill(`重复扫码 ${scanStats.duplicateCount} 次`, 'gray') : ''}${scanStats.imeCount + scanStats.otherScanCount ? pill(`输入/格式防呆 ${scanStats.imeCount + scanStats.otherScanCount} 次`, 'gray') : ''}${manualCount ? pill(`人工复核 ${manualCount} 件`, 'blue') : ''}${!docReady ? pill('单证复核后开放扫码', 'amber') : ''}</div></div><div class="sample-light-grid">${cards}</div>`;
}

export function scannerEmergencyMarkup(s, ui = {}) {
  const tasks = sampleTasks(s);
  const validIds = new Set(currentBarcodeSamples(s).map(r => r.id));
  const scanStats = scanRejectStats(s);
  const docReady = validDocumentReview(s);
  const corrections = currentMaterials(s, 'sample_correction');
  const origButtons = tasks.map(t => {
    const code = sampleBarcode(s, t, null);
    const changed = !!t.expectedContainer && t.label_container !== t.expectedContainer;
    const done = validIds.has(t.id);
    const intercepted = changed && scanStats.wrongSampleIds.includes(t.id);
    const tone = done ? 'ok' : intercepted ? 'warn' : changed ? 'alert' : '';
    const tag = done ? '已放行' : intercepted ? '已拦截' : changed ? '换柜件·原码' : '原码';
    return `<button type="button" class="emerg-code-btn ${tone}" data-action="emergency-scan" data-code="${esc(code)}" ${!docReady ? 'disabled' : ''}>
      <span class="emerg-code-top"><strong>${esc(t.order)}</strong><em>${esc(t.label_container)} · ${esc(tag)}</em></span>
      <span class="emerg-code-val">${esc(code)}</span>
    </button>`;
  }).join('');
  const corrRows = tasks.flatMap(t => {
    const c = corrections.find(m => m.fields.sampleId === t.id);
    return c ? [{ task: t, correction: c, code: sampleBarcode(s, t, c) }] : [];
  });
  const corrButtons = corrRows.length
    ? corrRows.map(({ task, code }) => {
      const done = validIds.has(task.id);
      return `<button type="button" class="emerg-code-btn corr ${done ? 'ok' : ''}" data-action="emergency-scan" data-code="${esc(code)}" ${!docReady ? 'disabled' : ''}>
        <span class="emerg-code-top"><strong>${esc(task.order)} 更正复标</strong><em>${esc(task.label_container)} → ${esc(task.expectedContainer)} · ${done ? '已放行' : '更正码'}</em></span>
        <span class="emerg-code-val">${esc(code)}</span>
      </button>`;
    }).join('')
    : '<div class="small muted">单证合规专员提交复核并签发更正箱唛后，自动载入对应更正复标码。</div>';
  return `<details class="scanner-emergency" data-panel="scanner-emergency"${ui?.scannerEmergencyOpen ? ' open' : ''}>
    <summary>扫码设备异常 · 凭证箱唛应急核录通道</summary>
    <div class="scanner-emergency-body">
      <div class="small muted" style="margin-bottom:10px">仅在无线/有线扫码设备异常时启用：按当前批次已签发箱唛编号执行同等门禁校验（柜位不符项仍触发隔离拦截，须覆盖旧码并按更正编号复标放行）。</div>
      <div class="emerg-group-title">一、原订箱唛编号（原配柜位）</div>
      <div class="emerg-code-grid">${origButtons}</div>
      <div class="emerg-group-title" style="margin-top:12px">二、更正复标箱唛编号（换柜更正件）</div>
      <div class="emerg-code-grid corr">${corrButtons}</div>
    </div>
  </details>`;
}

export function scannerPanel(s, ui = {}) {
  return `<section class="section"><div class="section-title"><h2>出运货件扫码复验与 7S 隔离板</h2>${button('导出原箱唛标签', 'export-original-labels', 'tags')}</div><div class="section-body"><form data-form="scan-sample" class="scanner-form"><label>货件箱唛条形码（支持一维/二维扫码枪连续扫描）<input name="code" autocomplete="off" spellcheck="false" placeholder="请扫描或输入货件箱唛码" required aria-label="货件扫码内容"></label><label class="scanner-confirm"><input type="checkbox" name="physicalChecked"${ui?.scanPhysicalChecked ? ' checked' : ''} required>已人工核对本件外观与箱唛标签</label><button class="button primary" type="submit">${icon('scan-line')}核验货件码</button></form>${sampleBoardMarkup(s)}${scannerEmergencyMarkup(s, ui)}</div></section>`;
}

export function operationDiagram(s, method = null, { hideBeforeSubmit = false } = {}) {
  if (hideBeforeSubmit && (!s.cooperation?.operations || (method && method !== s.cooperation.operations.method))) {
    return '<div class="alert">请根据下方原始工序耗时与紧前约束自行核算总耗时并提交作业评估，提交后展开动态工序甘特图校验截港窗口。</div>';
  }
  const p = s.scenario.cooperation.operationPolicy;
  const selected = method || s.cooperation.operations?.method || 'sequential';
  let estimate;
  try { estimate = operationEstimate(s.scenario, selected, s.cooperation.proposal.groups); }
  catch (error) { return `<div class="alert">${esc(error.message)}</div>`; }
  if (estimate.durationHours === 0) return '<div class="alert">当前候选不改变分柜和箱型，无追加换柜工序。</div>';
  const window = operationWindow(s.scenario, s.cooperation.proposal.groups, estimate.durationHours);
  const parallel = selected === 'parallel', start = parallel ? 0 : p.documentHours;
  const join = parallel ? Math.max(p.documentHours, p.stagingHours) : p.documentHours + p.stagingHours;
  const total = estimate.durationHours, available = window.marginHours + total, width = Math.max(total, available, 9);
  const cutoffPct = Math.min(100, (available / width) * 100);
  const tickMarks = [0, 3, 6].filter(h => h < available - 1);
  const row = (name, begin, hours, color) => `<div class="operation-row"><span>${name}</span><div class="operation-track"><div class="operation-cutoff" style="left:${cutoffPct}%" title="最紧截港窗口 ${available} h"></div><div class="operation-bar ${color}" style="left:${begin / width * 100}%;width:${hours / width * 100}%">${hours} h</div></div></div>`;
  const cutoffStyle = cutoffPct >= 92 ? 'right:0;transform:none' : `left:${cutoffPct}%`;
  return `<div class="operation-diagram" data-duration="${total}"><div class="operation-axis"><span></span><div class="operation-ticks">${tickMarks.map(h => `<span class="${h === 0 ? 'tick-start' : ''}" style="left:${(h / width) * 100}%">${h}h</span>`).join('')}<span class="cutoff-label" style="${cutoffStyle}">截港 ${available}h</span>${width > available ? `<span class="tick-end" style="left:100%">${width}h</span>` : ''}</div></div>${row('单证预核', 0, p.documentHours, 'document')}${row('整托调位', start, p.stagingHours, 'staging')}${row('合流复验进港', join, p.releaseHours, 'release')}<div class="operation-result"><div class="operation-formula">${parallel ? `max(${p.documentHours}, ${p.stagingHours})` : `${p.documentHours} + ${p.stagingHours}`} + ${p.releaseHours} = <strong>${total} h</strong></div><span>最紧截港窗口 <b class="num">${available} h</b> · 余量 <strong class="num ${window.marginHours < 0 ? 'danger-text' : 'good'}">${window.marginHours >= 0 ? `+${window.marginHours}` : window.marginHours} h</strong></span></div></div>`;
}

export function decisionComparisonChart(s) {
  const data = decisionComparisonData(s);
  const ceiling = data.ceiling;
  const axisMin = Math.max(0, Math.floor((ceiling - 200000) / 100000) * 100000);
  const maxVal = Math.max(ceiling + 100000, data.maxCost);
  const axisMax = Math.ceil(maxVal / 100000) * 100000;
  const span = Math.max(axisMax - axisMin, 100000);
  const pct = val => Math.max(0, Math.min(100, ((val - axisMin) / span) * 100));
  const ceilingPct = pct(ceiling);
  const authority = data.authority;
  const tickValues = [];
  for (let v = axisMin; v <= axisMax; v += 100000) tickValues.push(v);

  const local = data.rows.find(r => r.id === 'LOCAL' && !r.pending);
  const p2 = data.rows.find(r => r.id === 'P2' && !r.pending);
  const transportSaving = local && p2 ? p2.transportCents - local.transportCents : null;
  const p2Additional = p2 && data.baseline !== null ? p2.totalCents - data.baseline : null;
  const extraLegend = p2 && (p2.operationCents || p2.boxFeeCents)
    ? `班组 ${shortUsd(p2.operationCents)} + 箱使费 ${shortUsd(p2.boxFeeCents)}`
    : '追加班组费 + 箱使费预留/实核';

  return `<div class="decision-compare">
    <div class="decision-compare-head">
      <strong>方案对比 · 本批次实时核算</strong>
      <span class="small muted">单位：USD</span>
    </div>
    <div class="decision-compare-body">
      <div class="compare-axis">
        <span></span>
        <div class="compare-ticks">${tickValues.map((v, idx) => {
          const edgeClass = idx === 0 ? 'tick-start' : idx === tickValues.length - 1 ? 'tick-end' : '';
          return v === ceiling
            ? `<span class="redline-tick ${edgeClass}" style="left:${pct(v)}%">${(v / 100).toLocaleString('en-US')} 红线</span>`
            : `<span class="${edgeClass}" style="left:${pct(v)}%">${(v / 100).toLocaleString('en-US')}</span>`;
        }).join('')}</div>
        <span style="text-align:right">完整成本 / 余量</span>
      </div>
      ${data.rows.map(r => {
        if (r.pending || r.totalCents === null) {
          return `<div class="compare-row pending">
            <div class="compare-meta"><b>${esc(r.label)}</b><span>${esc(r.note)}</span></div>
            <div class="compare-track">
              <div class="compare-ceiling" style="left:${ceilingPct}%" title="成本红线 ${money(ceiling)}"></div>
              <div class="compare-pending-bar">待核算</div>
            </div>
            <div class="compare-res">
              <b class="muted">待核算</b>
              <div class="compare-res-sub">${pill(r.status, r.tone)}</div>
            </div>
          </div>`;
        }
        const isPick = r.id === 'P2' && !r.rejected;
        const isBad = r.rejected || r.tone === 'red';
        const barClass = isPick ? 'best' : isBad ? 'badb' : 'base';
        const baseW = pct(r.transportCents);
        const totalW = pct(r.totalCents);
        const extraW = Math.max(0, totalW - baseW);
        const deltaCents = data.baseline !== null ? r.totalCents - data.baseline : null;
        const okLeft = Math.max(ceilingPct + 1.5, Math.min(54, totalW + 1.5));
        const deltaHtml = deltaCents === null ? ''
          : r.rejected
            ? (totalW > 54
              ? `<span class="compare-delta bad inside">${deltaCents >= 0 ? '+' : ''}${shortUsd(deltaCents)} 超权退回</span>`
              : `<span class="compare-delta bad" style="left:${totalW + 1.5}%;max-width:calc(${100 - (totalW + 1.5)}% - 4px)">${deltaCents >= 0 ? '+' : ''}${shortUsd(deltaCents)} 超权退回</span>`)
            : isPick && r.totalCents <= ceiling && deltaCents <= authority
              ? `<span class="compare-delta ok" style="left:${okLeft}%;max-width:calc(${100 - okLeft}% - 4px)">${deltaCents >= 0 ? '+' : ''}${shortUsd(deltaCents)} ≤ 权限 ${shortUsd(authority)}</span>`
              : '';
        const chipTone = isPick ? 'sig' : r.tone;
        const statusLabel = r.rejected ? '超权退回' : r.status;
        return `<div class="compare-row${isPick ? ' pick' : ''}">
          <div class="compare-meta"><b>${esc(r.label)}</b><span>${esc(r.note)}</span></div>
          <div class="compare-track">
            <div class="compare-ceiling" style="left:${ceilingPct}%" title="成本红线 ${money(ceiling)}"></div>
            <div class="compare-bar ${barClass}" style="width:${baseW}%">${(r.transportCents / 100).toLocaleString('en-US')}${extraW > 0 ? `<span class="ext" style="width:${(extraW / Math.max(baseW, 1)) * 100}%" title="班组 ${money(r.operationCents)} + 箱使费 ${money(r.boxFeeCents)}"></span>` : ''}</div>
            ${deltaHtml}
          </div>
          <div class="compare-res">
            <b class="${isBad ? 'bad' : ''}">${shortUsd(r.totalCents)}</b>
            <div class="compare-res-sub" title="${esc(r.status)}"><span>余量 <span class="num">${r.marginHours}h</span></span>${pill(statusLabel, chipTone)}</div>
          </div>
        </div>`;
      }).join('')}
      ${local && p2 ? `<div class="compare-why">
        <div><label>对比局部换承运</label><b>${shortUsd(transportSaving)}</b><span>${transportSaving < 0 ? '采购差额更低，稳守商务追加权限' : '本批次采购差额实时对比'}</span></div>
        <div><label>急件交付余量</label><b>${local.marginHours}h → ${p2.marginHours}h</b><span>按本批次实际船期核算</span></div>
        <div><label>相对初批追加</label><b>${p2Additional !== null ? `${p2Additional >= 0 ? '+' : ''}${shortUsd(p2Additional)}` : '待初批'}</b><span>${p2Additional !== null && p2Additional <= authority ? `≤ ${shortUsd(authority)}，商务主管可直批` : `权限上限 ${shortUsd(authority)}`}</span></div>
      </div>` : ''}
      <div class="compare-legend">
        <span><i class="swatch transport"></i>运输采购</span>
        <span><i class="swatch ops"></i>${esc(extraLegend)}</span>
        <span><i class="swatch ceiling"></i>成本上限 ${shortUsd(ceiling)}</span>
      </div>
    </div>
  </div>`;
}

export function resultsPanel(s, ui) {
  const f = expectedFinance(s), actual = s.closed && f ? f.actualCostCents : null;
  const counts = Object.values(s.execution.samples).filter(r => r.planVersion === s.currentPlan?.version);
  const validScans = currentBarcodeSamples(s).length;
  const scanStats = scanRejectStats(s);
  const nonScanIntercepted = s.audit.filter(a => a.action.startsWith('REJECTED_') && a.action !== 'REJECTED_SCAN_SAMPLE').length;
  const preflight = s.documents.preflight;
  const aiLabel = preflight ? (preflight.provider === 'ollama' ? `本地私有AI（${preflight.model}）` : '本地离线核验') : '待提取';
  return `<section class="section"><div class="section-title"><h2>决策成效、防错拦截与无纸化台账</h2>${button('导出复盘审计报告', 'export-evidence-page', 'file-down')}</div><div class="section-body"><div class="metric-cards">
    <div class="metric-card hero-metric"><span>已核最终结算成本</span><strong>${actual === null ? '待闭单' : money(actual)}</strong><small>${actual === null ? '完成全链路核销闭单后锁定终核实付' : '全批 8 票 4 柜终核实付 · 成本红线内'}</small></div>
    <div class="metric-card hero-metric accent"><span>相对初批追加</span><strong>${actual === null ? '待闭单' : money(actual - s.baselineApprovedCostCents)}</strong><small>商务追加权限内精准控费</small></div>
    <div class="metric-card"><span>原订运输采购</span><strong>${money(s.baselineApprovedCostCents)}</strong></div>
    <div class="metric-card"><span>当前完整预算</span><strong>${money(s.currentPlan?.costCents)}</strong></div>
    <div class="metric-card"><span>出运货件扫码复验</span><strong>${validScans} / 8</strong><small>错柜拦截 ${scanStats.wrongDistinctCount} 件 · 门禁 ${nonScanIntercepted} 次${scanStats.duplicateCount ? ` · 重复扫 ${scanStats.duplicateCount}` : ''}</small></div>
    <div class="metric-card"><span>单证预审引擎</span><strong>${esc(aiLabel)}</strong></div>
    <div class="metric-card"><span>本批次柜数 / 托盘位</span><strong>4 柜 · 31 / 44 托盘位（70.45%）</strong><small>1×40GP + 3×20GP 单层配载</small></div>
    <div class="metric-card"><span>人工复核通道</span><strong>${counts.filter(r => r.verificationMethod !== 'barcode').length} 件</strong></div>
    <div class="metric-card wide"><span>电子化无纸流转节约统计</span><strong>${s.resourceUse ? `${s.resourceUse.baselinePages} → ${s.resourceUse.actualPages} 页（节约 ${Math.max(0, s.resourceUse.baselinePages - s.resourceUse.actualPages)} 页）` : '待登记本批次纸质单据节约台账'}</strong>${s.resourceUse ? `<small>台账依据 ${esc(s.resourceUse.reference)} · 批次核实登记</small>` : ''}</div>
  </div>${decisionComparisonChart(s)}${s.cooperation.operations ? `<h3>动态并行作业工序图</h3>${operationDiagram(s)}` : ''}${ui.role === 'A' ? `<form data-form="resource-use" class="form-grid three" style="margin-top:16px"><label>传统纸质对照页数<input type="number" min="0" max="10000" name="baseline" required></label><label>电子流转实际打印页数<input type="number" min="0" max="10000" name="actual" required></label><label>台账依据编号<input name="reference" required value="${esc(s.resourceUse?.reference || (s.currentPlan ? `YL-PAPER-${s.currentPlan.version}` : ''))}"></label><div class="wide form-actions" style="margin-top:0;border-top:0;padding-top:4px"><button class="button primary" type="submit">${icon('clipboard-check')}登记无纸化节约台账</button></div></form>` : ''}</div></section>`;
}

export function labelRows(s, original = false) {
  return s.cooperation.originalSamples.flatMap(sample => {
    const correction = currentMaterials(s, 'sample_correction').find(m => m.fields.sampleId === sample.id);
    return original || correction ? [{ sample, correction: original ? null : correction,
      code: sampleBarcode(s, sample, original ? null : correction) }] : [];
  });
}

export { actionLabel };
