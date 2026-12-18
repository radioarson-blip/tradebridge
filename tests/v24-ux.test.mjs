import test from 'node:test';
import assert from 'node:assert/strict';
import metadata from '../package.json' with { type: 'json' };
import { createCompetition } from '../src/core/workflow.js';
import { shell } from '../src/ui/views.js';
import { preflightPanel, resultsPanel } from '../src/ui/enhancement-views.js';
import { defaultProposalGroups, initialBaselineGroups, intakePanel, proposalForm } from '../src/ui/cooperation-views.js';
import { clientDocument, evidenceDocument } from '../src/ui/delivery.js';
import { act } from './fixtures.mjs';
import { cancelled, closed, cooperationScenario, delivered, finalPlan, originalApproved } from './cooperation-fixtures.mjs';

const optionValues = (html, selectName) => {
  const re = new RegExp(`<select[^>]*name="${selectName}"[^>]*>([\\s\\S]*?)</select>`);
  const m = html.match(re);
  assert(m, `Missing select[name="${selectName}"]`);
  const vals = [];
  for (const opt of m[1].matchAll(/<option([^>]*)>([^<]*)<\/option>/g)) {
    const valMatch = opt[1].match(/value="([^"]*)"/);
    const v = valMatch ? valMatch[1] : opt[2].trim();
    if (v && !v.startsWith('选择') && !v.startsWith('待选择') && !v.startsWith('未发现')) vals.push(v);
  }
  return vals;
};

test('2.7.0 空白批次与失效状态 DOC 端常驻展示本地私有 AI 就绪状态栏', () => {
  const s = createCompetition(cooperationScenario());
  const htmlWithAi = preflightPanel(s, { role: 'C', models: ['qwen2.5:3b'] });
  assert(htmlWithAi.includes('本地私有AI已就绪 · qwen2.5:3b'), '空白批次应显示本地私有 AI 绿标');
  const htmlRules = preflightPanel(s, { role: 'C', models: [] });
  assert(htmlRules.includes('本地离线核验已就绪'), '无模型时应显示本地离线核验就绪');
});

test('2.7.0 委托受理保留港口与交期多选项下拉（去解题提示）且判断与交接依据恢复纯手填', () => {
  const s = createCompetition(cooperationScenario());
  const html = intakePanel(s);
  const destOpts = optionValues(html, 'destination');
  assert(destOpts.length >= 4 && destOpts.includes('MODJO') && destOpts.includes('DJIBOUTI'));
  const deadlineOpts = optionValues(html, 'deadline');
  assert(deadlineOpts.length >= 4);
  assert(deadlineOpts.includes('2026-11-14T09:00:00+03:00'));
  assert(deadlineOpts.includes('2026-11-14T09:00:00+08:00'));
  assert(!html.includes('data-preset-for'), '不应渲染判断与交接依据快捷下拉');
  assert(!html.includes('reason-preset'), '不应渲染预设下拉样式');
  assert(html.includes('<textarea name="reason"'), '判断与交接依据应为手动输入框');
  for (const banned of ['误按北京时间', '非急件死线', '最终交付地', '海运卸货中转港']) {
    assert(!html.includes(banned), `下拉选项不应包含解题提示: ${banned}`);
  }

  assert.throws(() => act(s, 'A', 'ACCEPT_ORDER', {
      evidence: 'YL-COM-01', orderCount: 8, destination: 'DJIBOUTI',
      salesCents: 3500000, costCeilingCents: 3000000, authorityCents: 100000,
      deadlineAt: '2026-11-14T09:00:00+03:00'
  }, '误选吉布提测试'), /目的地|不符/);

  assert.throws(() => act(s, 'A', 'ACCEPT_ORDER', {
      evidence: 'YL-COM-01', orderCount: 8, destination: 'MODJO',
      salesCents: 3500000, costCeilingCents: 3000000, authorityCents: 100000,
      deadlineAt: '2026-11-14T09:00:00+08:00'
  }, '误选东八区测试'), /急件交期/);
});

test('2.7.0 审批/通知/单证/承运/初账/支付保留真实主数据下拉，全部意见框纯手填且净化解释文案', () => {
  const baseUi = { saved: true, shared: false, models: ['qwen2.5:3b'], subViews: {} };

  // PLN 承运通知干扰项（去“非本批变更”提示，接收依据纯手填）
  const approvedP1 = originalApproved();
  const evtHtml = shell(approvedP1, { ...baseUi, role: 'B', view: 'exceptions', subViews: { 'B:exceptions': 'notices' } });
  const evtOpts = optionValues(evtHtml, 'id');
  assert(evtOpts.includes('E-EVT-01') && evtOpts.includes('INFO-DJB-01'), '承运通知下拉应含真实通知与干扰通告');
  assert(!evtHtml.includes('非本批变更') && !evtHtml.includes('data-preset-for'));
  assert.throws(() => act(approvedP1, 'B', 'RECEIVE_EVENT', { id: 'INFO-DJB-01' }, '误选常规通告'), /不适用/);

  // COM 方案审批干扰池 + 通知编号预填 + 意见框纯手填 + 去“(演练)”与“javascript-lp-solver”
  const p2NoNotice = finalPlan(cooperationScenario(), { withNotice: false });
  const coordHtml = shell(p2NoNotice, { ...baseUi, role: 'A', view: 'coordination', subViews: { 'A:coordination': 'approval' } });
  const approvalEv = optionValues(coordHtml, 'evidence');
  assert(approvalEv.length >= 4 && approvalEv.includes('E-M01') && approvalEv.includes('E-M03'));
  assert(coordHtml.includes('value="YL-NOTICE-P2-01"'), '客户通知编号应自动预填 YL-NOTICE-P2-01');
  assert(!coordHtml.includes('data-preset-for'));
  assert(!coordHtml.includes('（演练）'));
  assert(!coordHtml.includes('javascript-lp-solver'));

  // DOC 本组依据凭证池 + 复核意见纯手填 + 空标签不剧透 E02 / E04
  const docHtml = shell(p2NoNotice, { ...baseUi, role: 'C', view: 'documents', subViews: { 'C:documents': 'review' }, documentGroup: 'order:E02' });
  const docEv = optionValues(docHtml, 'group-evidence');
  assert(docEv.length >= 8 && docEv.includes('YL-ORDER-P2-E02') && docEv.includes('YL-ORDER-P2-E01'));
  assert(!docHtml.includes('data-preset-for'));
  assert(!docHtml.includes('只提取来源与建议，不代替人工核源或正式签发'));

  const blankDocLabels = shell(createCompetition(cooperationScenario()), { ...baseUi, role: 'C', view: 'documents', subViews: { 'C:documents': 'labels' } });
  assert(!blankDocLabels.includes('E02 / E04'), '空白单证页不应提前剧透 E02 / E04');

  // OPS 承运回执业务依据多选项 + 去“不虚构”免责长文
  const dispHtml = shell(p2NoNotice, { ...baseUi, role: 'D', view: 'fulfillment', subViews: { 'D:fulfillment': 'dispatch' } });
  const carrierEv = optionValues(dispHtml, 'evidence');
  assert(carrierEv.length >= 4 && carrierEv.includes('E-M09') && carrierEv.includes('E-M06'));
  assert(!dispHtml.includes('不虚构'));

  // COM 初账判断干扰项（去“跳过查证”提示，意见纯手填）
  const deliv = delivered();
  const finA = shell(deliv, { ...baseUi, role: 'A', view: 'finance', subViews: { 'A:finance': 'initial' } });
  const decOpts = optionValues(finA, 'decision');
  assert(decOpts.includes('return') && decOpts.includes('review') && decOpts.includes('direct_pay'));
  assert(!finA.includes('跳过查证') && !finA.includes('data-preset-for'));
  assert.throws(() => act(deliv, 'A', 'INITIAL_INVOICE_CHECK', {
    reference: 'YL-BILL-P2-B1-R1', evidence: 'E-M01', amountCents: 3022000, additionalCents: 112000, contributionCents: 478000, decision: 'direct_pay'
  }, '测试直付拦截'), /退回核查/);

  // COM 无纸化台账编号预填 YL-PAPER-P2 + 导出件与首页/大屏去版本号和冗余免责
  const finClosed = closed();
  const resHtml = resultsPanel(finClosed, { ...baseUi, role: 'A' });
  assert(resHtml.includes('value="YL-PAPER-P2"'), '无纸化台账应自动预填 YL-PAPER-P2');
  const clientHtml = clientDocument(finClosed);
  assert(!clientHtml.includes('Internal cost figures excluded'));
  assert(!clientHtml.includes(metadata.version));
  const evHtml = evidenceDocument(finClosed);
  assert(!evHtml.includes('仅内部留档，不对外发送客户'));
  const homeHtml = shell(finClosed, { ...baseUi, role: 'A', view: 'overview', showHome: true });
  assert(!homeHtml.includes(metadata.version));
});

test('2.7.0 PLN 重规划默认预载原订 P1 分柜底稿与恢复按钮，保留未改动拦截且无剧透文案', () => {
  const s0 = cancelled();
  assert.equal(s0.cooperation.proposalDraft, null);
  assert.equal(s0.cooperation.proposal, null);

  const groups = defaultProposalGroups(s0);
  assert.equal(groups.length, 4);
  assert.deepEqual(groups[0], { type: '20GP', serviceId: 'S2', orderIds: ['E01'] });
  assert.deepEqual(groups[1], { type: '40GP', serviceId: 'S3', orderIds: ['E02', 'E03', 'E04', 'E08'] });
  assert.deepEqual(groups[2], { type: '20GP', serviceId: 'S4', orderIds: ['E05', 'E06'] });
  assert.deepEqual(groups[3], { type: '20GP', serviceId: 'S4', orderIds: ['E07'] });

  const html = proposalForm(s0);
  assert(html.includes('data-action="reset-proposal-baseline"'), '应渲染恢复原订 P1 分柜按钮');
  assert(html.includes('已载入原方案分柜基线'), '应提示已载入原方案分柜基线');
  assert(!html.includes('直接调整受影响柜位即可'), '不应包含教学式剧透引导语');
  assert(!html.includes('data-preset-for'), '手工分柜草案判断与交接依据应为纯手填');
  assert(html.includes('<option value="S2" selected>'), 'C01 默认选中旧 S2');
  assert(html.includes('<option value="0" selected>C01</option>'), 'E01 默认分在 C01');

  const sUnchanged = act(s0, 'B', 'PROPOSE_PLAN', { groups }, '直接提交未改动的 P1 测试');
  assert.notEqual(sUnchanged.cooperation.proposal.transportPreview.status, 'optimal');

  const cand1Groups = groups.map((g, i) => i === 0 ? { ...g, serviceId: 'S5' } : g);
  const sCand1 = act(s0, 'B', 'PROPOSE_PLAN', { groups: cand1Groups }, '仅将 C01 改为 S5 对照候选');
  assert.equal(sCand1.cooperation.proposal.transportPreview.status, 'optimal');
  assert.equal(sCand1.cooperation.proposal.transportPreview.plans[0].costCents, 3110000);

  assert.equal(defaultProposalGroups(sCand1)[0].serviceId, 'S5');
  assert.equal(initialBaselineGroups(sCand1)[0].serviceId, 'S2');
});
