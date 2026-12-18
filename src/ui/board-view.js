import { esc, icon, pill } from './views.js';
import { displayTime, money } from '../core/values.js';
import { expectedFinance, needsManagementEscalation, validActualApproval, validEscalation, validInitialCheck, validPayableReview } from '../core/finance.js';
import { closeProblems, currentBarcodeSamples, stage, validApproval, validDocumentReview, validNotice } from '../core/workflow.js';
import { actionLabel, decisionComparisonData, scanRejectStats } from '../core/enhancements.js';
import { decisionComparisonChart, operationDiagram, sampleBoardMarkup } from './enhancement-views.js';
import { validChangeBasis, validCommercialReview, validOperationAssessment } from '../core/cooperation.js';
import { brandIconSvg, ROLE_META, ROLE_CODES } from './brand.js';
import { borderlessCorridorMapHtml, maritimeBackdropHtml } from './liquid-glass-visuals.js';

function sceneProgress(s) {
  const steps = [
    { id: '01', name: '收单受理', done: !!s.cooperation?.acceptance },
    { id: '02', name: '原订P1', done: s.planSequence >= 1 },
    { id: '03', name: '预验初批', done: !!s.cooperation?.initialLoading && s.approvals.length > 0 },
    { id: '04', name: '四岗换柜', done: s.planSequence >= 2 },
    { id: '05', name: '批P2通知', done: s.currentPlan?.version === 'P2' && validNotice(s) },
    { id: '06', name: '改单扫码', done: validDocumentReview(s) && currentBarcodeSamples(s).length === 8 },
    { id: '07', name: '授权签收', done: s.execution.dispatches.length > 0 && Object.keys(s.execution.pods).length === 8 && Object.keys(s.execution.returns).length === 4 },
    { id: '08', name: '查账应付', done: validPayableReview(s) },
    { id: '09', name: '批款闭单', done: s.closed && closeProblems(s).length === 0 }
  ];
  const currentIdx = steps.findIndex(st => !st.done);
  return steps.map((st, idx) => ({ ...st, active: idx === currentIdx }));
}

function roleStatusRows(s) {
  const docDone = s.documents.fields.filter(f => f.checked).length;
  const scans = currentBarcodeSamples(s).length;
  const pods = Object.keys(s.execution.pods).length;
  const rets = Object.keys(s.execution.returns).length;
  const c = s.scenario.commercial;
  const ceiling = c.salesCents - c.minimumContributionCents;
  const usd = v => `USD ${new Intl.NumberFormat('en-US', { maximumFractionDigits: (v % 100) ? 2 : 0 }).format((v || 0) / 100)}`;
  const rows = [
    {
      role: 'A', tag: ROLE_META.A.seatShort, name: ROLE_META.A.title,
      state: s.closed ? '已闭单 · 可交简报' : validEscalation(s) ? '已上报上级特批' : needsManagementEscalation(s) ? '超权限待特批上报' : validActualApproval(s) ? '实际费用已批' : validInitialCheck(s) ? '初账退回查证' : validNotice(s) ? `${s.currentPlan.version} 已批已通知` : validApproval(s) ? `${s.currentPlan.version} 已批待通知` : validCommercialReview(s) ? '候选预算已审' : s.cooperation?.acceptance ? '已签发受理单' : '核委托与红线',
      tone: s.closed || validNotice(s) ? 'green' : needsManagementEscalation(s) ? 'red' : s.cooperation?.acceptance ? 'sig' : 'neutral',
      detail: `上限 ${usd(ceiling)} · 追加限额 ${usd(c.additionalAuthorityCents)} · 底线 ${usd(c.minimumContributionCents)}`
    },
    {
      role: 'B', tag: ROLE_META.B.seatShort, name: ROLE_META.B.title,
      state: s.currentPlan?.version === 'P2' ? 'P2 重组已提交' : s.cooperation?.proposal ? `候选 ${s.cooperation.proposal.reference}` : s.planStale ? '箱位取消 · 重组中' : s.currentPlan ? `${s.currentPlan.version} 已提交` : '待受理后求解',
      tone: s.planStale ? 'red' : s.currentPlan ? 'green' : s.cooperation?.proposal ? 'sig' : 'neutral',
      detail: s.currentPlan ? `整数规划采购 ${money(s.currentPlan.transportCostCents ?? s.currentPlan.costCents)} · 余量 ${s.currentPlan.minMarginHours}h` : '0/1 整数规划 · 四柜约束核验'
    },
    {
      role: 'C', tag: ROLE_META.C.seatShort, name: ROLE_META.C.title,
      state: s.finance.review ? '费用终核完成' : validPayableReview(s) ? '更正应付已核' : s.finance.dispute ? '已提异议查证' : validDocumentReview(s) ? '13组89项有效' : validChangeBasis(s) ? '整托条款已预核' : `核验 ${docDone}/${s.documents.fields.length}`,
      tone: validDocumentReview(s) || s.finance.review ? 'green' : s.documents.preflight ? 'sig' : 'neutral',
      detail: s.documents.preflight ? `预审：${s.documents.preflight.provider === 'ollama' ? `本地AI (${s.documents.preflight.model})` : '本地离线核验'}` : '原文定位 · 13组89项复核 · 同码查账'
    },
    {
      role: 'D', tag: ROLE_META.D.seatShort, name: ROLE_META.D.title,
      state: s.closed ? '全批闭单结案' : s.finance.ledger ? '支付已核销' : pods === 8 && rets === 4 ? '8签收4返空齐' : s.execution.dispatches.length ? `分船期授权 · POD ${pods}/8` : scans === 8 ? '8/8 扫码预核齐' : validOperationAssessment(s) ? `排程 ${s.cooperation.operations.durationHours}h` : 'VGM 与 7S 准备',
      tone: s.closed || scans === 8 ? 'green' : s.cooperation?.operations && !s.cooperation.operations.feasible ? 'red' : s.cooperation?.operations ? 'sig' : 'neutral',
      detail: `扫码 ${scans}/8 · SOLAS VI/2 VGM · 7S 物理隔离`
    }
  ];
  return rows.map(c => `<div class="board-role-row role-${c.role}"><div class="board-role-left"><span class="board-role-tag r${c.role}">${esc(c.tag)}</span><div><strong>${esc(c.name)}</strong><div class="board-role-detail">${esc(c.detail)}</div></div></div><span class="board-signal ${c.tone}"><i></i>${esc(c.state)}</span></div>`).join('');
}

function corridorSchematic(s) {
  const docDone = s.documents.fields.filter(f => f.checked).length;
  const totalDocs = s.documents.fields.length;
  const marginText = s.currentPlan ? `+${s.currentPlan.minMarginHours}h` : '待求解';
  const opPolicy = s.scenario.cooperation?.operationPolicy;
  const seqHours = opPolicy ? opPolicy.documentHours + opPolicy.stagingHours + opPolicy.releaseHours : null;
  const opsText = s.cooperation?.operations ? `${s.cooperation.operations.method === 'parallel' && seqHours !== null ? `${seqHours}h→` : ''}${s.cooperation.operations.durationHours}h` : '待排程';
  const comp = decisionComparisonData(s);
  const localRow = comp.rows.find(r => r.id === 'LOCAL' && !r.pending);
  const p2Row = comp.rows.find(r => r.id === 'P2' && !r.pending);
  const savingsText = localRow && p2Row
    ? `${p2Row.transportCents - localRow.transportCents < 0 ? '−' : '+'}USD ${Math.abs((p2Row.transportCents - localRow.transportCents) / 100).toLocaleString('en-US')}`
    : p2Row ? '已重组核算' : '待重组';
  return `<section class="board-corridor lg-board-glass">
    <div class="board-corridor-head">
      <div class="board-corridor-title">${icon('compass')}<h2>中埃海陆多式联运走廊态势</h2></div>
      <div class="board-corridor-meta">青岛港 → 吉布提港转关 → 莫焦干港</div>
    </div>
    <div class="board-corridor-body">
      ${borderlessCorridorMapHtml('board')}
      <div class="board-corridor-stats">
        <div class="board-stat"><span>重组采购优化</span><strong>${savingsText}</strong></div>
        <div class="board-stat"><span>急件交付余量</span><strong class="${s.currentPlan ? 'good' : ''}">${marginText}</strong></div>
        <div class="board-stat"><span>换柜并行耗时</span><strong>${opsText}</strong></div>
        <div class="board-stat"><span>单证源凭证核验</span><strong>${docDone}/${totalDocs}</strong></div>
      </div>
    </div>
  </section>`;
}

function headline(s, {cap, scans, total, pods, returns, wrong, amount, code}) {
  const co = s.cooperation;
  const ops = co.operations;
  const q = co.proposal;
  const plan = s.currentPlan;
  const f = s.finance;
  const dollars = n => money(n).replace(/^USD\s*/, '');
  const initial = f.initialCheck?.amountCents;
  const bill = f.invoice?.amountCents;
  if (s.closed) {
    const local = decisionComparisonData(s).rows.find(r => r.id === 'LOCAL' && !r.pending);
    const diff = local ? local.totalCents - amount : null;
    const comparison = diff == null ? '四岗已复核' : '较单柜换船' + (diff >= 0 ? '少' : '多') + dollars(Math.abs(diff)) + ' 美元';
    return ['履约结案', '已核应付 ' + dollars(amount) + ' 美元', comparison + (ops ? '　·　换柜 ' + ops.durationHours + ' 小时' : '') + '　·　旧标拦截 ' + wrong + ' 件', 'ok'];
  }
  if (f.ledger) return ['核销', f.review ? '费用已复核，待闭单' : '收付已登记，待终核', '逐项核对应付、批付和实际支付'];
  if (validActualApproval(s)) return ['批款','费用批准，等待核销','调度核对收付凭证，单证独立复核'];
  if (bill != null && f.dispute) return ['账单复核','更正账单 ' + dollars(bill) + ' 美元','异议核减 ' + dollars(initial-bill) + ' 美元　·　' + (validPayableReview(s)?'已确认应付':'等待核对应付'),'ok'];
  if (initial != null) return ['查账','初账 ' + dollars(initial) + ' 美元','与预算相差 ' + dollars(Math.abs(initial-amount)) + ' 美元　·　按柜号和费用码回查','warn'];
  if (s.execution.dispatches.length) return ['交付','已核签收 ' + pods + ' / ' + total + ' 票','返空 ' + returns + ' / ' + plan.containers.length + ' 柜　·　核对免费期与还箱回执'];
  if (plan?.version === 'P2') {
    if (scans || wrong) {
      const ok = scans === total;
      return ['货件复验',ok ? '扫码通过，待派运授权' : '扫码通过 ' + scans + ' / ' + total + ' 件',
        'E02：' + code + '　·　累计拦截旧标 ' + wrong + ' 件' + (ok ? '' : '　·　未核清不放行'), ok ? 'ok':'warn'];
    }
    if (validDocumentReview(s)) return ['单证复核','单证复核通过','E02：' + code + '　·　核对实物箱唛与当前柜号','ok'];
    return ['重组方案',validApproval(s) ? '重组已批准' : '重组待审批',
      'E02：' + code + '　·　' + (validNotice(s) ? '客户已通知，待复核单证' : '核对交期与预算')];
  }
  if (q && ops && ops.method !== 'unchanged') {
    const pol = s.scenario.cooperation.operationPolicy;
    const h = pol.documentHours + pol.stagingHours + pol.releaseHours;
    return ['排程',ops.method==='parallel' ? '串行 ' + h + ' 小时 → 并行 ' + ops.durationHours + ' 小时' : '顺序作业 ' + ops.durationHours + ' 小时',
      '截港窗口 ' + (ops.durationHours+ops.marginHours) + ' 小时　·　' + (ops.marginHours>=0?'剩余 ':'超时 ') + Math.abs(ops.marginHours) + ' 小时　·　班组费 ' + dollars(ops.chargeCents) + ' 美元',ops.feasible?'ok':'warn'];
  }
  if (q) {
    const cost = q.transportPreview.plans[0]?.costCents;
    return ['候选比选', cost == null ? '候选待核算' : '运输采购 ' + dollars(cost) + ' 美元',
      (cost > cap ? '超预算 ' + dollars(cost-cap) + ' 美元' : '待复核作业与箱使费') + '　·　' + q.reference,cost>cap?'warn':'normal'];
  }
  if (co.pendingNotice || s.planStale) return ['承运变更','原订方案暂停派运','核实舱位变更　·　比较单柜换船与跨柜重组','warn'];
  if (plan) return ['原订方案','原订采购 ' + dollars(plan.costCents) + ' 美元','E02：' + code + '　·　' + (co.initialLoading ? '代表柜已预验' : '待核代表柜总重')];
  return ['受理', co.acceptance ? '委托已受理，等待配柜' : '青岛港 → 吉布提港 → 莫焦干港','跟踪 E02　·　从配柜、单证到实物复验'];
}
function focusWall(s, ui) {
  const plan = s.currentPlan;
  const ref = plan?.containers.find(b => b.orderIds.includes('E02'));
  const ctx = {
    total: s.scenario.orders.length, scans: currentBarcodeSamples(s).length,
    wrong: scanRejectStats(s).wrongDistinctCount,
    pods: Object.keys(s.execution.pods).length, returns: Object.keys(s.execution.returns).length,
    cap: s.scenario.commercial.salesCents - s.scenario.commercial.minimumContributionCents,
    amount: s.closed ? expectedFinance(s).actualCostCents : plan?.costCents,
    code: s.planStale ? '待重核' : ref ? ref.id + ' · ' + ref.serviceId : '待分配'
  };
  const [label,main,detail,tone='normal'] = headline(s,ctx);
  const facts = [
    [s.closed ? '结算净额' : s.planStale ? '原订基准（已停）' : '方案预算', ctx.amount == null ? '待核算' : money(ctx.amount)],
    ['E02 所在柜与船期', ctx.code],
    ['扫码复验', ctx.scans + ' / ' + ctx.total + ' 件'],
    ['签收核对', ctx.pods + ' / ' + ctx.total + ' 票']
  ];
  const live = !ui.shared ? '单机演练' : ui.saved ? '局域网同步' : '连接中断 · 上次记录';
  return `<main class="tb-stage ${tone}">
    <header><div>${brandIconSvg('ice', 'proj', 24)}豫链山海 <small>跨境集拼 · 重构批次</small></div>
      <div><span class="tb-sync">${esc(live)}</span>
      <button type="button" title="查看完整指挥墙" aria-label="查看完整指挥墙" data-action="wall-detail">${icon('layout-dashboard')}</button>
      ${ui.role !== 'BOARD' ? '<button type="button" data-action="close-board" title="返回岗位" aria-label="返回岗位">'+icon('arrow-left')+'</button>' : ''}</div></header>
    <ol>${sceneProgress(s).map(t => `<li class="${t.done?'finished':t.active?'here':''}"><b>${t.id}</b>${esc(t.name)}</li>`).join('')}</ol>
    <section class="tb-decision"><p>${esc(label)}　/　${esc(stage(s))}</p><h1>${esc(main)}</h1><strong>${esc(detail)}</strong></section>
    <section class="tb-facts">${facts.map(([k,v]) => `<div><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('')}</section>
    <footer>${roleStatusRows(s)}</footer>
  </main>`;
}

export function boardShell(state, ui) {
  if (ui.wallMode === 'focus') return focusWall(state, ui);
  const f = expectedFinance(state);
  const currentCost = state.closed && f ? f.actualCostCents : state.currentPlan?.costCents ?? null;
  const contrib = currentCost !== null ? state.scenario.commercial.salesCents - currentCost : null;
  const scans = currentBarcodeSamples(state).length;
  const scanStats = scanRejectStats(state);
  const nonScanIntercepted = state.audit.filter(a => a.action.startsWith('REJECTED_') && a.action !== 'REJECTED_SCAN_SAMPLE').length;
  const intercepted = scanStats.wrongDistinctCount + nonScanIntercepted;
  const steps = sceneProgress(state);
  const visibleAudit = state.audit.filter(a => a.action !== 'RESTORE_STANDARD');
  const recentAudit = visibleAudit.filter(a => !['SAVE_PROPOSAL_DRAFT', 'SAVE_DOCUMENT_DRAFT'].includes(a.action)).slice(-20).reverse();
  const ceiling = state.scenario.commercial.salesCents - state.scenario.commercial.minimumContributionCents;
  const budgetPct = currentCost ? Math.min(100, (currentCost / ceiling) * 100) : 0;
  const aiStatus = (ui.models || []).length ? `本地 AI (${ui.models[0]}) + 离线核验` : '本地离线核验';

  const isOverlay = ui.role !== 'BOARD' && !!ui.boardOverlay;
  const liveText = ui.shared ? (ui.saved ? '局域网实时同步' : '重连台账中...') : '本地私有台账';
  const interceptParts = [`错柜拦截 ${scanStats.wrongDistinctCount} 件`];
  if (scanStats.duplicateCount) interceptParts.push(`重复扫码 ${scanStats.duplicateCount}`);
  if (scanStats.imeCount + scanStats.otherScanCount) interceptParts.push(`格式防呆 ${scanStats.imeCount + scanStats.otherScanCount}`);
  interceptParts.push(`门禁拦截 ${nonScanIntercepted}`);
  const interceptDetail = interceptParts.join(' · ');
  const totalTons = (state.scenario.orders.reduce((n, o) => n + o.grossG, 0) / 1000000).toFixed(1);
  const totalCbm = (state.scenario.orders.reduce((n, o) => n + o.volumeL, 0) / 1000).toFixed(1);
  const totalPallets = state.scenario.orders.reduce((n, o) => n + o.count, 0);
  const roleReturnLabel = ROLE_META[ui.role] ? `${ROLE_META[ui.role].code} · ${ROLE_META[ui.role].short}` : '操作台';

  return `<div class="board-shell lg-board-shell">
    ${maritimeBackdropHtml('board')}

    <div class="lg-board-inner">
      <header class="board-header lg-pill-bar-ocean">
        <div class="board-title">
          <span class="board-mark">${brandIconSvg('ice', 'bd', 22)}</span>
          <div class="board-title-row">
            <h1>豫链山海 · 中埃海陆联运四岗协同指挥墙</h1>
            <span class="board-title-sep">|</span>
            <span class="board-sub">青岛港 → 吉布提港转关 → 莫焦干港 · ${esc(aiStatus)}</span>
          </div>
        </div>
        <div class="board-meta">
          <button type="button" data-action="wall-focus" class="board-return-btn" title="回到重点看板">重点看板</button>
          ${isOverlay ? `<button type="button" class="board-return-btn" data-action="close-board">${icon('arrow-left')}返回 ${esc(roleReturnLabel)}</button>` : ''}
          <span class="board-badge"><i></i>LIVE MONITOR · 实时态势</span>
          <div class="board-stage">${pill(stage(state), state.closed ? 'green' : state.planStale ? 'red' : 'sig')}</div>
          <div class="board-meta-chip mono">R${state.revision} · ${state.currentPlan?.version || '待提交'} · D${state.documents.version}</div>
          <div class="board-meta-chip">${displayTime(state.clock)} <em>UTC+03</em></div>
          <div class="board-live ${!ui.shared || ui.saved ? 'online' : 'offline'}"><i></i><span>${liveText}</span></div>
        </div>
      </header>

      <div class="board-container">
        <section class="board-timeline lg-board-glass" aria-label="全流程九阶段进度">
          ${steps.map(st => `<div class="board-step ${st.done ? 'done' : st.active ? 'active' : ''}"><span class="step-num">${st.id}</span><span class="step-name">${st.name}</span></div>`).join('')}
        </section>

        <section class="board-kpis">
          <div class="board-kpi lg-board-kpi">
            <div class="kpi-top-line"><span class="kpi-label"><span class="kpi-ico">${icon('box')}</span>联运批次规模</span><span class="kpi-tag">E01 急件 · E07 独柜</span></div>
            <div class="kpi-value">8 票 · 4 柜</div>
            <div class="kpi-note">${totalTons} t · ${totalCbm} m³ · ${totalPallets} 托（1×40GP + 3×20GP）</div>
          </div>
          <div class="board-kpi lg-board-kpi hero">
            <div class="kpi-top-line"><span class="kpi-label"><span class="kpi-ico">${icon('wallet')}</span>${state.closed ? '已核最终结算成本' : '当前完整预算'}</span><span class="kpi-tag danger">红线 ${money(ceiling)}</span></div>
            <div class="kpi-value-row"><div class="kpi-value">${currentCost !== null ? money(currentCost) : '待求解'}</div>${currentCost !== null ? `<span class="kpi-pct">${budgetPct.toFixed(1)}%</span>` : ''}</div>
            <div class="meter"><i style="width:${budgetPct}%"></i></div>
          </div>
          <div class="board-kpi lg-board-kpi">
            <div class="kpi-top-line"><span class="kpi-label"><span class="kpi-ico">${icon('coins')}</span>作业贡献</span><span class="kpi-tag ok">底线 ${money(state.scenario.commercial.minimumContributionCents)}</span></div>
            <div class="kpi-value ${contrib !== null && contrib < state.scenario.commercial.minimumContributionCents ? 'danger-text' : 'good'}">${contrib !== null ? money(contrib) : '待核算'}</div>
            <div class="kpi-note">对客服务价 ${money(state.scenario.commercial.salesCents)} · 同柜同码精准核费</div>
          </div>
          <div class="board-kpi lg-board-kpi">
            <div class="kpi-top-line"><span class="kpi-label"><span class="kpi-ico">${icon('shield-check')}</span>7S 实物扫码与门禁拦截</span><span class="kpi-tag ${scans === 8 ? 'white-ok' : ''}">${scans === 8 ? '全批放行' : '待核验'}</span></div>
            <div class="kpi-value">${scans} / 8 件 · 拦截 ${intercepted}</div>
            <div class="kpi-note">${interceptDetail}${state.resourceUse ? ` ｜ 无纸节约 ${state.resourceUse.baselinePages}→${state.resourceUse.actualPages} 页` : ''}</div>
          </div>
        </section>

        <section class="board-grid board-grid-3col">
          <div class="board-col">
            <div class="board-card lg-board-glass board-card-flush">
              <div class="board-card-head board-card-head-pad"><h2>${icon('users')}四岗并行协同状态</h2><span class="board-head-tag">局域网共享台账</span></div>
              <div class="board-role-list">${roleStatusRows(state)}</div>
            </div>
            <div class="board-card lg-board-glass board-card-grow">
              <div class="board-card-head"><h2>${icon('shield-check')}8 票出运货件 7S 物理隔离矩阵</h2><span class="board-head-tag">扫码放行 · 错柜隔离</span></div>
              ${sampleBoardMarkup(state, true)}
            </div>
          </div>

          <div class="board-col">
            ${corridorSchematic(state)}
            <div class="board-card lg-board-glass board-card-grow">
              <div class="board-card-head"><h2>${icon('bar-chart-3')}同约束决策对比与并行工序图</h2><span class="board-head-tag">0/1 整数规划 · 截港窗口核验</span></div>
              ${decisionComparisonChart(state)}
              ${state.cooperation?.operations ? `<div class="board-gantt-wrap"><h3>换柜作业工序与截港窗口图</h3>${operationDiagram(state)}</div>` : '<div class="board-empty-hint">暂无作业工序数据</div>'}
            </div>
          </div>

          <div class="board-col">
            <div class="board-card lg-board-glass board-card-flush board-card-grow">
              <div class="board-card-head board-card-head-pad"><h2>${icon('activity')}全链路防错审计流</h2><span class="board-head-tag">已记录 ${visibleAudit.length} 条</span></div>
              <div class="board-feed">${recentAudit.length ? recentAudit.map(a => `<div class="board-feed-item ${a.action.startsWith('REJECTED_') ? 'rejected' : ''}"><span class="board-feed-dot"></span><span class="board-actor${ROLE_META[a.actor] ? ` r${a.actor}` : ''}">${esc(ROLE_META[a.actor]?.seatShort || ROLE_CODES[a.actor] || a.actor)}</span><div class="board-feed-body"><strong>${esc(actionLabel(a.action, a))}</strong><div class="board-feed-reason">${esc(a.error || a.reason)}</div></div><span class="board-seq">#${a.sequence}</span></div>`).join('') : '<div class="board-empty-hint" style="padding:18px 22px">暂无业务记录</div>'}</div>
            </div>
          </div>
        </section>
      </div>

      <footer class="board-footer">
        <span>豫链山海 · TradeBridge · 跨境海陆联运四岗协同指挥中心</span>
        <span>局域网私有部署</span>
      </footer>
    </div>
  </div>`;
}
