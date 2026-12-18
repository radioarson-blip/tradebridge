import metadata from '../../package.json' with { type: 'json' };
import { displayTime, money } from '../core/values.js';
import { actionLabel, scanRejectStats } from '../core/enhancements.js';
import { labelRows, operationDiagram, decisionComparisonChart } from './enhancement-views.js';
import { expectedFinance } from '../core/finance.js';
import { currentBarcodeSamples } from '../core/workflow.js';
import { lateAcceptanceValid } from '../core/materials.js';
import { brandIconSvg, ROLE_META } from './brand.js';

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function document(title, body, subtitle = '豫链山海 · TRADEBRIDGE · 跨境海陆联运协同工作台') {
  const logo = brandIconSvg('light', 'doclogo', 42);
  body = '<style>.operation-axis,.operation-row{display:grid;grid-template-columns:110px 1fr;gap:10px;align-items:center;margin:8px 0}.operation-ticks{position:relative;height:18px;font-size:11px;color:#5E6E80}.operation-ticks span{position:absolute;transform:translateX(-50%);white-space:nowrap}.operation-ticks span.tick-start{transform:translateX(0)}.operation-ticks span.tick-end{transform:translateX(-100%)}.operation-ticks .cutoff-label{color:#D63B3B;font-weight:700}.operation-track{height:32px;position:relative;background:#EDF1F5;border:1px solid #DCE3EA;border-radius:4px}.operation-cutoff{position:absolute;top:-3px;bottom:-3px;width:0;border-left:2px dashed #D63B3B;z-index:2}.operation-bar{position:absolute;top:3px;bottom:3px;border-radius:4px;display:flex;align-items:center;justify-content:center;color:white;font-size:12px;font-weight:700}.operation-bar.document{background:#15324F}.operation-bar.staging{background:#0A84FF}.operation-bar.release{background:#0284C7}.operation-result{margin:12px 0;padding:10px 14px;background:#F6F8FA;border:1px solid #DCE3EA;border-radius:6px;display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap}.decision-compare{margin:16px 0;border:1px solid #DCE3EA;border-radius:10px;background:#fff;overflow:hidden}.decision-compare-head{display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:12px 16px;border-bottom:1px solid #E8EDF2}.decision-compare-body{padding:14px 16px}.compare-axis,.compare-row{display:grid;grid-template-columns:170px 1fr 150px;gap:12px;align-items:center;padding:10px 0}.compare-row{border-top:1px dashed #DCE3EA}.compare-row.pick{background:#EFF6FF;margin:0 -16px;padding:10px 16px;border-left:4px solid #0A84FF}.compare-ticks{position:relative;height:18px;font-size:11px;color:#5E6E80}.compare-ticks span{position:absolute;transform:translateX(-50%);white-space:nowrap}.compare-ticks span.tick-start{transform:translateX(0)}.compare-ticks span.tick-end{transform:translateX(-100%)}.compare-ticks .redline-tick{color:#D63B3B;font-weight:700}.compare-meta b{display:block;font-size:13px}.compare-meta span{font-size:11px;color:#5E6E80}.compare-track{position:relative;height:32px;background:#F6F8FA;border-radius:6px}.compare-ceiling{position:absolute;top:-6px;bottom:-6px;width:0;border-left:2px dashed #D63B3B;z-index:2}.compare-bar{position:absolute;left:0;top:5px;bottom:5px;border-radius:0 5px 5px 0;display:flex;align-items:center;justify-content:flex-end;padding-right:8px;color:#fff;font-size:12px;font-weight:700}.compare-bar.base{background:#73869A}.compare-bar.badb{background:#D63B3B}.compare-bar.best{background:#0A84FF}.compare-bar.best .ext{position:absolute;right:0;top:0;bottom:0;transform:translateX(100%);background:#38BDF8;border-radius:0 5px 5px 0}.compare-delta{position:absolute;top:50%;transform:translateY(-50%);font-size:11px;font-weight:700;background:rgba(255,255,255,.94);padding:1px 6px;border-radius:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:calc(100% - 10px);z-index:3}.compare-delta.bad{color:#D63B3B}.compare-delta.bad.inside{left:6px;background:rgba(255,255,255,.92);color:#B91C1C}.compare-delta.ok{color:#0369A1}.compare-res{text-align:right}.compare-res b{display:block;font-size:16px}.compare-res b.bad{color:#D63B3B}.compare-res-sub{font-size:11px;color:#5E6E80;white-space:nowrap}.compare-why{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-top:14px}.compare-why>div{border:1px solid #DCE3EA;border-radius:6px;padding:10px;background:#F6F8FA}.compare-why label{display:block;font-size:11px;color:#5E6E80}.compare-why b{display:block;font-size:18px;margin:2px 0}.compare-why span{font-size:11px;color:#5E6E80}.compare-legend{display:flex;gap:14px;flex-wrap:wrap;margin-top:12px;font-size:11px;color:#5E6E80}.swatch{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:4px;vertical-align:middle}.swatch.transport{background:#0A84FF}.swatch.ops{background:#38BDF8}.swatch.ceiling{border-left:2px dashed #D63B3B;width:0;height:11px}.pill{display:inline-block;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:600;background:#F6F8FA;color:#5E6E80}.pill.green{background:#E0F2FE;color:#0369A1}.pill.red{background:#FDECEC;color:#D63B3B}.pill.amber{background:#FEF3C7;color:#B45309}.pill.sig{background:#EFF6FF;color:#0A66C2}.pill.gray{background:#EDF1F5;color:#5E6E80}.compare-pending-bar{position:absolute;inset:5px 12px;border:1px dashed #CBD5E1;border-radius:5px;display:flex;align-items:center;padding:0 10px;font-size:11.5px;color:#64748B;background:#F8FAFC}.good{color:#0369A1}.danger-text{color:#D63B3B}</style>' + body;
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>*{box-sizing:border-box;letter-spacing:0}body{max-width:980px;margin:24px auto;padding:0 22px 32px;color:#0E1C2B;font:14px/1.7 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",system-ui,sans-serif}.doc-head{display:flex;align-items:center;gap:14px;padding-bottom:14px;margin-bottom:18px;border-bottom:2px solid #0C1F33}.doc-head-brand{flex:none;width:48px;height:48px;border-radius:10px;background:#F6F8FA;border:1px solid #DCE3EA;display:grid;place-items:center}.doc-head h1{font-size:22px;line-height:1.3;margin:0;color:#0C1F33}.doc-head .doc-sub{font-size:12.5px;color:#5E6E80;margin-top:2px}h2{font-size:16.5px;margin-top:22px;color:#0C1F33;border-left:4px solid #B45309;padding-left:10px}table{width:100%;border-collapse:collapse;font-size:12.5px}th,td{text-align:left;border:1px solid #DCE3EA;padding:9px;overflow-wrap:anywhere}th{background:#F6F8FA;color:#334155}.labels{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}.label{border:1.5px solid #15324F;border-radius:8px;padding:16px;break-inside:avoid}.barcode-wrap{margin:10px 0;padding:8px 6px;background:#fff;border:1px solid #DCE3EA;border-radius:6px;display:flex;justify-content:center}.barcode-wrap svg{width:100%;max-width:340px;height:78px;display:block}.target{font-size:24px;font-weight:700;color:#0369A1;margin:6px 0}.reference{overflow-wrap:anywhere;font-family:Menlo,Consolas,monospace;font-size:12px}.barcode-text{font-family:Menlo,Consolas,monospace;font-size:14px;font-weight:700;letter-spacing:0.06em;text-align:center;margin:4px 0 8px;color:#0E1C2B}.muted{color:#5E6E80;font-size:12px}.value-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin:12px 0}.value-box{border:1px solid #DCE3EA;border-radius:8px;padding:12px;background:#F6F8FA}.value-box h3{font-size:13.5px;margin:0 0 6px;color:#15324F}.value-box p{margin:0;font-size:12.5px;line-height:1.6}.bilingual-banner{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin:14px 0 18px}.bilingual-banner>div{background:#F6F8FA;border:1px solid #DCE3EA;border-radius:8px;padding:10px 14px}.bilingual-banner label{display:block;font-size:11.5px;color:#5E6E80}.bilingual-banner strong{font-size:14.5px;color:#0C1F33}.doc-signoff{margin-top:16px;padding:10px 14px;background:#F6F8FA;border:1px solid #DCE3EA;border-left:4px solid #0369A1;border-radius:6px;font-size:12.5px;color:#334155}.brief-table th,.brief-table td{padding:7px 8px;overflow-wrap:break-word;word-break:normal}.brief-table .nowrap{white-space:nowrap}.brief-table .pill{white-space:nowrap}@media(max-width:620px){.labels,.value-grid,.compare-why,.bilingual-banner{grid-template-columns:1fr}}@page{size:A4;margin:12mm}@media print{body{margin:0;padding:0}h2{margin:14px 0 8px;font-size:15px}.doc-head{padding-bottom:10px;margin-bottom:12px}.bilingual-banner{margin:10px 0 12px}.brief-table{font-size:11.5px;line-height:1.45}.brief-table th,.brief-table td{padding:5px 7px}.doc-signoff{margin-top:12px;padding:9px 12px;font-size:11.5px}tr,.value-box,.doc-signoff{break-inside:avoid}}</style></head><body><header class="doc-head"><div class="doc-head-brand">${logo}</div><div><h1>${esc(title)}</h1><div class="doc-sub">${esc(subtitle)}</div></div></header>${body}</body></html>`;
}

export function labelsDocument(state, markup = {}, original = false) {
  const rows = labelRows(state, original);
  return document(
    `豫链山海 · ${original ? '出运货件原箱唛条形码标签' : `${state.currentPlan.version} 更正箱唛与整托移柜条形码标签`}`,
    `<p class="muted">本批次集拼出运货件 Code 128 一维条形码标签（兼容一维/二维扫码枪）；原箱唛与原始委托均留档备查。${original ? '初批出运原箱唛标签' : `单证合规专员已签发当前单证 ${state.documents.review.documentVersion} 更正依据`}</p><div class="labels">${rows.map(({ sample, correction, code }) => `<section class="label"><h2>货件 ${esc(sample.order)}</h2><div class="barcode-wrap">${markup[sample.id] || ''}</div><p class="barcode-text">${esc(code)}</p><p>原柜位 ${esc(sample.label_container)}</p><p class="target">${correction ? '更正' : '原分配'}柜位 ${esc(correction?.fields.correctedContainer || sample.label_container)}</p><p class="reference">凭证 ${esc(correction?.reference || sample.reference)}</p></section>`).join('')}</div>`
  );
}

export function evidenceDocument(state) {
  const f = expectedFinance(state), final = state.closed ? f : null;
  const scanned = currentBarcodeSamples(state).length;
  const scanStats = scanRejectStats(state);
  const nonScanIntercepted = state.audit.filter(a => a.action.startsWith('REJECTED_') && a.action !== 'REJECTED_SCAN_SAMPLE').length;
  const preflight = state.documents.preflight;
  const engineName = preflight ? (preflight.provider === 'ollama' ? `本地私有 AI（${preflight.model}）` : '本地离线核验') : '待提取';
  const totalPallets = state.scenario.orders.reduce((n, o) => n + o.count, 0);
  const totalSlots = (state.currentPlan?.containers || []).reduce((n, c) => n + (c.type === '40GP' ? 20 : 8), 0) || 44;
  const slotPct = ((totalPallets / Math.max(totalSlots, 1)) * 100).toFixed(2);
  const records = state.audit.filter(a => /SCAN_SAMPLE|DOCUMENT_PREFLIGHT|APPLY_DOCUMENT_SUGGESTION|DISPUTE|ESCALATE_OVERBUDGET|NOTICE|REJECTED_/.test(a.action));
  return document('豫链山海 · 批次履约复盘与全链路防错审计报告', `<p class="muted">内部复盘与审计留档</p>
  <h2>一、核心量化决策与核验结果</h2>
  <table><tbody>
    <tr><th>原订方案采购基准（P1）</th><td>${money(state.baselineApprovedCostCents)}</td><th>当前完整预算（${esc(state.currentPlan?.version || 'P2')}）</th><td>${money(state.currentPlan?.costCents)}</td></tr>
    <tr><th>已核最终结算成本</th><td>${final ? money(final.actualCostCents) : '待闭单'}</td><th>相对初批追加 / 权限上限</th><td>${final ? `${money(final.actualCostCents - state.baselineApprovedCostCents)} / ${money(state.scenario.commercial.additionalAuthorityCents)}` : '待闭单'}</td></tr>
    <tr><th>已核作业贡献 / 底线要求</th><td>${final ? `${money(final.contributionCents)} / ${money(state.scenario.commercial.minimumContributionCents)}` : '待闭单'}</td><th>单证预审引擎</th><td>${esc(engineName)}（13 组 89 项全量人工复核）</td></tr>
    <tr><th>出运货件扫码复验</th><td>${scanned} / 8 件（错柜拦截 ${scanStats.wrongDistinctCount} 件 · 门禁拦截 ${nonScanIntercepted} 次${scanStats.duplicateCount ? ` · 重复扫码 ${scanStats.duplicateCount} 次` : ''}）</td><th>配载柜数与托盘位</th><td>4 柜（1×40GP + 3×20GP）；${totalPallets} / ${totalSlots} 单层托盘位（${slotPct}%）</td></tr>
    <tr><th>无纸化流转打印节约台账</th><td colspan="3">${state.resourceUse ? `常规纸质 ${state.resourceUse.baselinePages} 页 → 电子流转 ${state.resourceUse.actualPages} 页（节约 ${Math.max(0, state.resourceUse.baselinePages - state.resourceUse.actualPages)} 页）；台账依据 ${esc(state.resourceUse.reference)}（批次核实登记）` : '待登记本批次纸质单据节约台账'}</td></tr>
  </tbody></table>
  <h2>二、同约束多方案对比与并行工序图</h2>
  ${decisionComparisonChart(state)}
  ${state.cooperation.operations ? operationDiagram(state) : ''}
  <h2>三、合规边界与内网归档说明</h2>
  <div class="value-grid">
    <div class="value-box"><h3>海陆多式联运走廊管控</h3><p>围绕青岛港 → 吉布提港转关 → 埃塞俄比亚莫焦干港（Modjo Dry Port）全链路，对箱位变动、截港窗口冲突、单证错漏与重复计费执行全节点硬门禁核验。</p></div>
    <div class="value-box"><h3>内网私有部署与数据安全</h3><p>系统运行于企业内部局域网环境，业务台账、客户单证、采购底价及本地智能提取数据全程留存内网，按岗位权责隔离并全量留痕审计。</p></div>
    <div class="value-box"><h3>国际规则与现场作业对标</h3><p>严格执行 Incoterms® 2020 FOB Qingdao、UNCTAD/ICC 多式联运规则、SOLAS VI/2（VGM 2,100kg 实拍门重校准）、CY TO CY · STC 货主自装封责任边界及 7S 物理隔离复验规范。</p></div>
  </div>
  <h2>四、本批次智能核源、扫码与防错审计记录（共 ${records.length} 条）</h2>
  <table><thead><tr><th>序号</th><th>岗位</th><th>业务动作</th><th>核验结果 / 拦截依据</th></tr></thead><tbody>${records.map(a => {
    const meta = ROLE_META[a.actor];
    return `<tr><td>#${a.sequence}</td><td>${esc(meta ? `${meta.code} ${meta.title}` : a.actor)}</td><td><strong>${esc(actionLabel(a.action, a))}</strong></td><td>${esc(a.error || a.reason)}</td></tr>`;
  }).join('')}</tbody></table>`);
}

export function clientDocument(state) {
  const version = state.currentPlan?.version || 'P2';
  const totalPallets = state.scenario.orders.reduce((n, o) => n + o.count, 0);
  const containers = state.currentPlan?.containers || [];
  const waveGroups = [];
  for (const c of containers) {
    const etd = c.departureAt ? displayTime(c.departureAt, 'Asia/Shanghai').slice(0, 10) : '—';
    const key = `${etd}|${c.serviceId}`;
    let g = waveGroups.find(x => x.key === key);
    if (!g) { g = { key, etd, serviceId: c.serviceId, containers: [], orders: [] }; waveGroups.push(g); }
    g.containers.push(`${c.id} (${c.type})`);
    g.orders.push(...c.orderIds);
  }
  const waveRows = waveGroups.map((g, idx) => `<tr>
      <td class="nowrap"><strong>Batch ${idx + 1} / 第 ${idx + 1} 批</strong></td>
      <td class="reference nowrap">${esc(g.etd)}</td>
      <td class="nowrap"><strong>${esc(g.serviceId)}</strong></td>
      <td>${esc(g.containers.join(' · '))}</td>
      <td>${esc(g.orders.join(', '))}</td>
    </tr>`).join('');
  const orderDetails = state.scenario.orders.map(o => {
    const r = state.execution.pods[o.id];
    const ctn = containers.find(c => c.id === r.containerId || c.orderIds.includes(o.id));
    const etd = ctn?.departureAt ? displayTime(ctn.departureAt, 'Asia/Shanghai').slice(0, 10) : '—';
    const svc = ctn?.serviceId || '—';
    const isLate = !!r && Date.parse(r.deliveredAt) > Date.parse(o.deadlineAt);
    const delayHours = isLate ? Math.round(((Date.parse(r.deliveredAt) - Date.parse(o.deadlineAt)) / 3600000) * 10) / 10 : 0;
    const accepted = isLate && lateAcceptanceValid(state, o.id);
    const acceptRef = accepted ? state.execution.lateAcceptances[o.id]?.reference : '';
    return { o, r, ctn, etd, svc, isLate, delayHours, accepted, acceptRef };
  });
  const total = orderDetails.length;
  const lateItems = orderDetails.filter(d => d.isLate);
  const onTimeCount = total - lateItems.length;
  const allOnTime = lateItems.length === 0;
  const rows = orderDetails.map(({ o, r, etd, svc, isLate, delayHours, accepted, acceptRef }) => {
    const statusHtml = !isLate
      ? '<span class="pill green">On Time · 按期签收</span>'
      : accepted
        ? `<span class="pill amber">Late (+${delayHours}h) · 迟到经客户确认</span>`
        : `<span class="pill red">Late (+${delayHours}h) · 迟到待确认</span>`;
    return `<tr>
      <td><strong>${esc(o.id)}</strong><div class="muted">${esc(o.goods)}</div></td>
      <td class="nowrap"><strong>${esc(r.containerId)}</strong></td>
      <td class="nowrap"><strong>${esc(svc)}</strong><div class="muted">ETD ${esc(etd)}</div></td>
      <td class="nowrap">${o.count} Pallets<div class="muted">${o.count} 托</div></td>
      <td class="nowrap">${esc(displayTime(r.deliveredAt))}<div class="muted">交期 ${esc(displayTime(o.deadlineAt))}</div></td>
      <td class="reference nowrap">${esc(r.reference)}${acceptRef ? `<div class="muted">Exception: ${esc(acceptRef)}</div>` : ''}</td>
      <td class="nowrap">${statusHtml}</td>
    </tr>`;
  }).join('');
  const closureBanner = allOnTime
    ? '<strong class="good">Closed · 八票按期签收返空结案</strong>'
    : `<strong style="color:#B45309">Closed (Exception Confirmed) · ${onTimeCount} 票按期 / ${lateItems.length} 票迟到已确认</strong>`;
  const enConfirm = allOnTime
    ? `All ${total} shipments have been verified as delivered on time in good order at Modjo Dry Port (Ethiopia) and all 4 empty containers have been duly returned.`
    : `${onTimeCount} of ${total} shipments were delivered on time at Modjo Dry Port (Ethiopia); ${lateItems.length} shipment(s) (${lateItems.map(d => `${d.o.id} +${d.delayHours}h`).join(', ')}) arrived past the contracted deadline and were closed under written customer exception confirmation (${lateItems.map(d => d.acceptRef || 'pending').join(', ')}). All 4 empty containers have been duly returned.`;
  const zhConfirm = allOnTime
    ? `本批次 ${total} 票出口货物均已在埃塞俄比亚莫焦干港按期完好签收，4 只集装箱全部完成返空核销与业务闭单。`
    : `本批次 ${total} 票出口货物已完成莫焦干港签收与 4 只集装箱返空核销闭单，其中 ${onTimeCount} 票按期签收，${lateItems.length} 票（${lateItems.map(d => `${d.o.id} 迟到 ${d.delayHours} 小时`).join('、')}）晚于约定交期送达并已取得客户书面异常结案确认（依据 ${lateItems.map(d => d.acceptRef || '待补').join('、')}），不计入按期签收。`;
  return document(
    `莫焦干港交付简报 · Modjo Dry Port Delivery Brief (${version})`,
    `<div class="bilingual-banner">
      <div><label>Corridor / 联运走廊</label><strong>Qingdao → Djibouti → Modjo Dry Port</strong></div>
      <div><label>Batch Scale / 交付批次</label><strong>${total} Orders · 4 Containers · ${totalPallets} Pallets</strong></div>
      <div><label>Closure Status / 履约状态</label>${closureBanner}</div>
    </div>
    ${waveGroups.length ? `<h2>Sailing Batches / 分批船期与开航排期</h2>
    <table class="brief-table">
      <thead><tr>
        <th class="nowrap">Wave / 批次</th>
        <th class="nowrap">ETD (UTC+08) / 开航日期</th>
        <th class="nowrap">Service / 船期</th>
        <th>Containers / 集装箱</th>
        <th>Orders / 订单归属</th>
      </tr></thead>
      <tbody>${waveRows}</tbody>
    </table>` : ''}
    <h2>Delivery Confirmation Schedule / 订单签收确认明细</h2>
    <table class="brief-table">
      <thead><tr>
        <th class="nowrap">Order / 订单与货物</th>
        <th class="nowrap">Container<br>柜号</th>
        <th class="nowrap">Sailing / 船期</th>
        <th class="nowrap">Qty<br>件数</th>
        <th class="nowrap">POD (UTC+03) / 签收时刻</th>
        <th class="nowrap">POD Ref / 凭证</th>
        <th class="nowrap">Status / 状态</th>
      </tr></thead>
      <tbody>${rows}</tbody>
    </table>
    <div class="doc-signoff">
      <strong>Confirmation / 交付确认：</strong>${esc(enConfirm)}<br>
      ${esc(zhConfirm)}
    </div>`,
    '豫链山海 · TRADEBRIDGE · Cross-Border Intermodal Delivery Brief'
  );
}
