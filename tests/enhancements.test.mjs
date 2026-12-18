import test from 'node:test';
import assert from 'node:assert/strict';
import { accepted, assessed, basis, closed, commerciallyReviewed, cooperationScenario, delivered, finalPlan, operationComplete, proposed } from './cooperation-fixtures.mjs';
import { act, actualApprovalInput, disputeInput, documents, initialInvoiceInput, reconcile } from './fixtures.mjs';
import { currentMaterials } from '../src/core/materials.js';
import { actionLabel, createPreflight, decisionComparisonData, FIXED_BATCH_ID, sampleBarcode, sampleCode, scanRejectStats } from '../src/core/enhancements.js';
import { encodeCode128Bars, encodeCode128Svg } from '../src/core/code128.js';
import { closeProblems, createCompetition, dispatchProblems, recordFailure, stage, validApproval, validDocumentReview, validNotice } from '../src/core/workflow.js';
import { expectedFinance, financeReferences, invoiceSeed, needsManagementEscalation, validEscalation } from '../src/core/finance.js';
import { labelRows, operationDiagram, sampleBoardMarkup } from '../src/ui/enhancement-views.js';
import { clientDocument, evidenceDocument, labelsDocument } from '../src/ui/delivery.js';
import { boardShell } from '../src/ui/board-view.js';
import { shell, subPages, activeSubView } from '../src/ui/views.js';
import { documentExpectations } from '../src/core/documents.js';
import { trainingReport } from '../src/core/report.js';

test('规则预审有本轮来源与差异，单项采用不自动核验或改原稿', () => {
  let s = finalPlan();
  s.documents.fields.find(f => f.id === 'order:E03:count').value = '5';
  s = act(s, 'C', 'DOCUMENT_PREFLIGHT', { group: 'order:E03', provider: 'rules' });
  const row = s.documents.preflight.rows.find(r => r.id === 'order:E03:count');
  assert.equal(row.value, '4'); assert.equal(row.differs, true); assert.ok(row.sourceText.includes('count'));
  const original = s.documents.fields.find(f => f.id === row.id).original;
  s = act(s, 'C', 'APPLY_DOCUMENT_SUGGESTION', { id: row.id });
  const draft = s.documents.draft.find(f => f.id === row.id);
  assert.equal(draft.value, '4'); assert.equal(draft.original, original); assert.equal(draft.checked, false); assert.equal(draft.evidence, '');
  assert.equal(validDocumentReview(s), false);
});
test('预审不可越权、使用其他字段或沿用变更前的预审', () => {
  let s = finalPlan();
  assert.throws(() => act(s, 'B', 'DOCUMENT_PREFLIGHT', { provider: 'rules' }), /岗位不能/);
  s = act(s, 'C', 'DOCUMENT_PREFLIGHT', { group: 'order:E03', provider: 'rules' });
  assert.throws(() => act(s, 'C', 'APPLY_DOCUMENT_SUGGESTION', { id: 'order:E02:count' }), /没有本字段/);
  s.planStale = true;
  assert.throws(() => act(s, 'C', 'APPLY_DOCUMENT_SUGGESTION', { id: 'order:E03:count' }), /过期/);
});
test('本地模型不完整输出明确失败，错误建议仍不能成为正式核验', () => {
  const s = finalPlan();
  assert.throws(() => createPreflight(s, { provider: 'ollama', extracted: [] }), /字段不完整/);
  let next = act(s, 'C', 'DOCUMENT_PREFLIGHT', { group: 'order:E03', provider: 'rules' });
  const rows = next.documents.preflight.rows.map(r => ({ id: r.id, value: r.id.endsWith(':count') ? '5' : r.value }));
  next = act(next, 'C', 'DOCUMENT_PREFLIGHT', { group: 'order:E03', provider: 'ollama', model: 'test-only', extracted: rows });
  next = act(next, 'C', 'APPLY_DOCUMENT_SUGGESTION', { id: 'order:E03:count' });
  assert.equal(next.documents.draft.find(f => f.id === 'order:E03:count').value, '5');
  assert.throws(() => act(next, 'C', 'DOCUMENT_REVIEW', { fields: next.documents.draft }), /尚未核对|未正确/);
});
test('扫码先要求C当前正式核验，旧柜位、错批次和旧更正版本被阻断', () => {
  let s = finalPlan(); const sample = s.cooperation.originalSamples.find(r => r.order === 'E02');
  assert.throws(() => act(s, 'D', 'SCAN_SAMPLE', { code: sampleCode(s, sample) }), /单证合规专员当前正式/);
  s = documents(s);
  assert.throws(() => act(s, 'D', 'SCAN_SAMPLE', { code: sampleCode(s, sample) }), /柜位不符/);
  const proof = currentMaterials(s, 'sample_correction').find(m => m.fields.sampleId === sample.id);
  const code = sampleCode(s, sample, proof);
  assert.throws(() => act(s, 'D', 'SCAN_SAMPLE', { code: code.replace(s.competition.instanceId, 'other-batch') }), /其他批次/);
  assert.throws(() => act(s, 'D', 'SCAN_SAMPLE', { code: code.replace('|P2|', '|P1|') }), /旧方案版本/);
  assert.throws(() => act(s, 'C', 'SCAN_SAMPLE', { code }), /岗位不能/);
});
test('八件均可扫码复验，保留原观察，重复扫描不增加有效件数', () => {
  let s = operationComplete();
  for (const sample of s.cooperation.originalSamples) {
    const correction = currentMaterials(s, 'sample_correction').find(m => m.fields.sampleId === sample.id);
    s = act(s, 'D', 'SCAN_SAMPLE', { code: sampleCode(s, sample, correction), physicalChecked: true });
  }
  assert.equal(Object.values(s.execution.samples).filter(r => r.verificationMethod === 'barcode').length, 8);
  assert.deepEqual(dispatchProblems(s), []);
  const e02 = s.execution.samples['SAMPLE-E02']; assert.equal(e02.observedContainer, 'C02'); assert.equal(e02.correctedContainer, 'C01');
  assert.throws(() => act(s, 'D', 'SCAN_SAMPLE', { code: e02.scanCode }), /不重复登记/);
  s.documents.version++;
  assert.ok(dispatchProblems(s).some(r => r.includes('旧单证版本')));
});
test('工序图使用同一作业计算规则，并随工时参数变化', () => {
  const s = finalPlan(); assert.ok(operationDiagram(s, 'parallel').includes('data-duration="7"'));
  assert.ok(operationDiagram(s, 'sequential').includes('data-duration="11"'));
  const scenario = cooperationScenario(); scenario.cooperation.operationPolicy.documentHours = 6;
  const changed = finalPlan(scenario); assert.ok(operationDiagram(changed, 'parallel').includes('data-duration="8"'));
});
test('打印登记明确为业务员记录，无依据或负数不通过，不生成碳减排', () => {
  let s = finalPlan(); assert.ok(evidenceDocument(s).includes('待登记'));
  assert.throws(() => act(s, 'A', 'RECORD_RESOURCE_USE', { baselinePages: -1, actualPages: 0, reference: 'R' }), /页数/);
  s = act(s, 'A', 'RECORD_RESOURCE_USE', { baselinePages: 8, actualPages: 3, reference: 'PRINT-RUN-1' });
  assert.equal(s.resourceUse.source, 'operator_record'); assert.ok(evidenceDocument(s).includes('批次核实登记'));
});
test('码串正确也必须由D确认本件外观和标签', () => {
  const s = documents(finalPlan()); const sample = s.cooperation.originalSamples[0];
  assert.throws(() => act(s, 'D', 'SCAN_SAMPLE', { code: sampleCode(s, sample) }), /人工核对/);
});
test('C草稿审计只记录变化字段，完整草稿仍保存', () => {
  let s = finalPlan(); const fields = structuredClone(s.documents.fields); fields[0].value = 'TEST-DRAFT';
  s = act(s, 'C', 'SAVE_DOCUMENT_DRAFT', { fields });
  assert.equal(s.documents.draft.length, 89); assert.equal(s.audit.at(-1).input.fields.length, 1);
});

test('C本组凭证和意见可随重绘恢复，不减少审核范围或自动勾核', () => {
  const s = finalPlan(), group = 'order:E01';
  const evidence = documentExpectations(s).find(r => r.group === group).evidence;
  const ui = { role: 'C', view: 'documents', shared: true, saved: true, documentGroup: group,
    documentGroupInputs: { [group]: { evidence, reason: '按"本组"来源核验' } } };
  const html = shell(s, ui);
  assert.ok(html.includes(`<option selected>${evidence}</option>`));
  assert.ok(html.includes('name="group-reason" value="按&quot;本组&quot;来源核验"'));
  assert.equal([...html.matchAll(/name="[^"]+:checked"/g)].length, 89);
  assert.equal(s.documents.fields.filter(f => f.checked).length, 0);
  assert.equal(validDocumentReview(s), false);
});

test('中文输入法全角扫码被精准拦截提示，且副屏BOARD与中文成果页正常渲染', () => {
  const s = documents(finalPlan());
  const sample = s.cooperation.originalSamples[0];
  const fullWidth = sampleCode(s, sample).replaceAll('|', '｜');
  assert.throws(() => act(s, 'D', 'SCAN_SAMPLE', { code: fullWidth, physicalChecked: true }), /中文输入法/);
  const boardHtml = shell(s, { role: 'BOARD', view: 'board', shared: true, saved: true, models: ['qwen2.5:3b'] });
  assert.ok(boardHtml.includes('豫链山海 · 中埃海陆联运四岗协同指挥墙'));
  assert.ok(boardHtml.includes('qwen2.5:3b'));
  assert.ok(boardHtml.includes('7S 物理隔离矩阵'));
  assert.ok(!boardHtml.includes('<form '));
  const reportHtml = evidenceDocument(s);
  assert.ok(reportHtml.includes('海陆多式联运走廊管控'));
  assert.ok(reportHtml.includes('内网私有部署与数据安全'));
});

test('B岗核算正式方案按钮位于正式方案核算上方，C岗单证显示无差异一键核验与实时差异状态', () => {
  let s = finalPlan();
  const solveBtnPos = shell(s, { role: 'B', view: 'optimization', shared: true, saved: true }).indexOf('data-action="solve"');
  assert.ok(solveBtnPos > 0);
  // 模拟已有核算结果时，核算按钮仍在正式方案核算卡片上方
  s.solveResult = { status: 'optimal', plans: [s.currentPlan] };
  const bHtml = shell(s, { role: 'B', view: 'optimization', shared: true, saved: true });
  assert.ok(bHtml.indexOf('data-action="solve"') < bHtml.indexOf('<h2>正式方案核算</h2>'));

  // C岗单证草稿页面包含无差异组一键核验按钮与实时预审差异更新
  s = act(s, 'C', 'DOCUMENT_PREFLIGHT', { group: 'order:E02', provider: 'rules' });
  const cBefore = shell(s, { role: 'C', view: 'documents', shared: true, saved: true, documentGroup: 'order:E02' });
  assert.ok(cBefore.includes('data-action="check-clean-groups"'));
  assert.ok(cBefore.includes('一键核验 9 个无差异组'));
  assert.ok(cBefore.includes('data-action="apply-group-suggestions"'));
  assert.ok(cBefore.includes('发现 2 项差异'));

  s = act(s, 'C', 'APPLY_DOCUMENT_SUGGESTION', { id: 'order:E02:container' });
  const cAfterOne = shell(s, { role: 'C', view: 'documents', shared: true, saved: true, documentGroup: 'order:E02', documentDraft: s.documents.draft });
  assert.ok(cAfterOne.includes('发现 1 项差异'));
  s = act(s, 'C', 'APPLY_DOCUMENT_SUGGESTION', { id: 'order:E02:service' });
  const cAfterAll = shell(s, { role: 'C', view: 'documents', shared: true, saved: true, documentGroup: 'order:E02', documentDraft: s.documents.draft });
  assert.ok(cAfterAll.includes('本组与源凭证一致'));
});

test('四岗二级菜单按阶段智能定位且仅展示当前子面板，不改变一级导航白名单', () => {
  const s = finalPlan();
  // A 岗审批页 3 个二级菜单
  assert.deepEqual(subPages(s, 'A', 'coordination').map(x => x.id), ['intake', 'proposal', 'approval']);
  assert.equal(activeSubView(s, { role: 'A', view: 'coordination' }), 'approval');
  const aHtml = shell(s, { role: 'A', view: 'coordination', subViews: { 'A:coordination': 'intake' }, saved: true, shared: true });
  assert.ok(aHtml.includes('data-subpane="intake">'));
  assert.ok(aHtml.includes('data-subpane="approval" hidden>'));

  // B 岗 P2 阶段 3 个二级菜单
  assert.deepEqual(subPages(s, 'B', 'optimization').map(x => x.id), ['analysis', 'proposal', 'solve']);
  assert.equal(activeSubView(s, { role: 'B', view: 'optimization' }), 'analysis');

  // C 岗单证页 3 个二级菜单
  assert.deepEqual(subPages(s, 'C', 'documents').map(x => x.id), ['basis', 'review', 'labels']);
  assert.equal(activeSubView(s, { role: 'C', view: 'documents' }), 'review');

  // D 岗出运页 4 个二级菜单 + 折叠手工备用
  assert.deepEqual(subPages(s, 'D', 'fulfillment').map(x => x.id), ['schedule', 'scan', 'dispatch', 'receipts']);
  const dHtml = shell(s, { role: 'D', view: 'fulfillment', subViews: { 'D:fulfillment': 'scan' }, saved: true, shared: true });
  assert.ok(dHtml.includes('data-subpane="scan">'));
  assert.ok(dHtml.includes('data-subpane="dispatch" hidden>'));
  assert.ok(dHtml.includes('<details class="backup-samples">'));
});

test('2.2 硬伤1修复：空白批次大屏不预填答案或超权退回，改班组费对比图实时联动', () => {
  const blank = createCompetition(cooperationScenario());
  const blankComp = decisionComparisonData(blank);
  assert.equal(blankComp.hasAny, false);
  assert.ok(blankComp.rows.every(r => r.pending && r.totalCents === null && !r.rejected));
  const blankBoard = boardShell(blank, { role: 'BOARD', shared: true, saved: true, models: [] });
  assert.ok(!blankBoard.includes('31,100'));
  assert.ok(!blankBoard.includes('29,920'));
  assert.ok(!blankBoard.includes('超权退回'));
  assert.ok(!blankBoard.includes('11 h → 7 h'));
  assert.ok(blankBoard.includes('待核算'));

  // 发布局部换船候选但尚未退回时，不亮“超权退回”
  const input = cooperationScenario();
  const direct = structuredClone(input.cooperation.initialGroups); direct[0].serviceId = 'S5';
  const beforeReturn = assessed(basis(proposed(input, direct)), 'unchanged');
  const localBefore = decisionComparisonData(beforeReturn).rows.find(r => r.id === 'LOCAL');
  assert.equal(localBefore.totalCents, 3110000);
  assert.equal(localBefore.rejected, false);
  assert.ok(!localBefore.status.includes('超权退回'));
  // 商务实际退回后才亮“超权退回”
  const afterReturn = commerciallyReviewed(beforeReturn);
  const localAfter = decisionComparisonData(afterReturn).rows.find(r => r.id === 'LOCAL');
  assert.equal(localAfter.rejected, true);
  assert.ok(localAfter.status.includes('超权退回'));

  // 班组费从 200 调到 250，预算、对比图与大屏均同步反映 29,970
  const mod = cooperationScenario();
  mod.cooperation.operationPolicy.parallelChargeCents = 25000;
  const modClosed = closed(mod);
  assert.equal(expectedFinance(modClosed).actualCostCents, 2997000);
  assert.equal(decisionComparisonData(modClosed).rows.find(r => r.id === 'P2').totalCents, 2997000);
  const modBoard = boardShell(modClosed, { role: 'BOARD', shared: true, saved: true, models: [] });
  assert.ok(modBoard.includes('29,970'));
  assert.ok(!modBoard.includes('29,920'));
});

test('2.2 硬伤2修复：四柜按备齐与船期明确区分当期实放与全批计划预核，不虚构未备齐柜完工', () => {
  const s = operationComplete();
  const c01Tally = currentMaterials(s, 'tally', { containerId: 'C01' })[0];
  const c02Tally = currentMaterials(s, 'tally', { containerId: 'C02' })[0];
  const c03Tally = currentMaterials(s, 'tally', { containerId: 'C03' })[0];
  const c04Tally = currentMaterials(s, 'tally', { containerId: 'C04' })[0];
  assert.equal(c01Tally.fields.releaseMode, 'immediate_release');
  assert.equal(c02Tally.fields.releaseMode, 'scheduled_precheck');
  assert.equal(c03Tally.fields.releaseMode, 'scheduled_precheck');
  assert.equal(c04Tally.fields.releaseMode, 'scheduled_precheck');
  assert.ok(c02Tally.title.includes('计划预核'));
  const opProof = currentMaterials(s, 'change_operation')[0];
  assert.ok(!opProof.title.includes('完工回执'));
  assert.ok(opProof.title.includes('预核与班组费确认单'));
  const dispatched = act(s, 'D', 'DISPATCH', { reference: 'YL-DISPATCH-P2' });
  const legs = dispatched.execution.dispatches[0].legs;
  assert.equal(dispatched.execution.dispatches[0].dispatchMode, 'staggered_wave_authorization');
  assert.equal(legs.find(l => l.containerId === 'C01').releaseMode, 'immediate_release');
  assert.equal(legs.find(l => l.containerId === 'C02').releaseMode, 'scheduled_precheck');
  assert.equal(legs.find(l => l.containerId === 'C03').releaseMode, 'scheduled_precheck');
  assert.equal(legs.find(l => l.containerId === 'C04').releaseMode, 'scheduled_precheck');
});

test('2.2 硬伤3修复：批准前禁止正式登记客户通知，无通知不得将第05步标绿或闭单', () => {
  let submitted = act(commerciallyReviewed(), 'B', 'SOLVE');
  submitted = act(submitted, 'B', 'SUBMIT_PLAN');
  assert.equal(validApproval(submitted), false);
  // 批准前尝试正式登记通知必须被阻断
  assert.throws(() => act(submitted, 'A', 'NOTICE', { reference: 'EARLY-NOTICE', content: '未批准提前发送' }), /正式批准/);
  // 界面允许先生成草稿，但“登记客户通知”按钮处于禁用态
  const preHtml = shell(submitted, { role: 'A', view: 'coordination', subViews: { 'A:coordination': 'approval' }, saved: true, shared: true });
  assert.ok(preHtml.includes('data-action="draft-notice"'));
  assert.ok(preHtml.includes('批准后开放正式登记'));

  // 批准后如果不登记通知，第05步不亮绿，且无法闭单
  const approvedNoNotice = act(submitted, 'A', 'APPROVE', { evidence: submitted.scenario.commercial.evidenceId });
  assert.equal(validNotice(approvedNoNotice), false);
  const boardNoNotice = boardShell(approvedNoNotice, { role: 'BOARD', shared: true, saved: true, models: [] });
  assert.ok(!boardNoNotice.includes('board-step done"><span class="step-num">05</span>'));
  assert.ok(closeProblems(approvedNoNotice).some(r => r.includes('客户通知')));

  // 走完整流程但故意跳过通知，闭单必须被阻断
  let s = documents(finalPlan(cooperationScenario(), { withNotice: false }));
  const booking = currentMaterials(s, 'booking')[0];
  s = act(s, 'D', 'CARRIER', { reference: booking.reference, evidence: booking.evidenceId });
  for (const c of s.currentPlan.containers) {
    const proof = currentMaterials(s, 'tally', { containerId: c.id })[0];
    s = act(s, 'D', 'LOADING', { ...proof.fields, reference: proof.reference, evidence: proof.evidenceId });
  }
  for (const t of s.cooperation.originalSamples) {
    const target = s.currentPlan.containers.find(c => c.orderIds.includes(t.order)).id;
    const changed = t.label_container !== target;
    const corr = changed && currentMaterials(s, 'sample_correction', { orderId: t.order })[0];
    s = act(s, 'D', 'SAMPLE', { id: t.id, observedContainer: t.label_container, appearance: t.appearance,
      resolution: changed ? '已改柜号' : '正常', correctedContainer: changed ? target : '', reference: changed ? corr.reference : t.reference });
  }
  const op = currentMaterials(s, 'change_operation')[0];
  s = act(s, 'D', 'COMPLETE_OPERATIONS', { reference: op.reference, durationHours: op.fields.durationHours, chargeCents: op.fields.chargeCents });
  s = act(s, 'D', 'DISPATCH', { reference: 'YL-DISPATCH-P2' });
  s = act(s, 'D', 'ADVANCE_CLOCK', { evidence: 'YL-CLOCK-P2' });
  for (const proof of currentMaterials(s, 'pod')) for (const row of proof.fields.orders) s = act(s, 'D', 'POD', { ...row, reference: proof.reference });
  for (const proof of currentMaterials(s, 'return')) s = act(s, 'D', 'RETURN', { ...proof.fields, reference: proof.reference });
  s = reconcile(s);
  assert.throws(() => act(s, 'D', 'CLOSE'), /客户通知/);
  // 补登通知后，第05步亮绿且可正常闭单
  s = act(s, 'A', 'NOTICE', { reference: 'YL-NOTICE-P2-01', content: '补登客户通知' });
  s = act(s, 'D', 'CLOSE');
  assert.equal(s.closed, true);
  assert.ok(boardShell(s, { role: 'BOARD', shared: true, saved: true, models: [] }).includes('board-step done"><span class="step-num">05</span>'));
});

test('2.2 异常1修复：E01迟到1小时客户接受免赔，对客简报如实列明7票按期1票迟到确认', () => {
  const late = cooperationScenario();
  const urgent = late.orders.find(o => o.id === 'E01');
  late.materials.pod.push({ orderId: 'E01', serviceId: 'S2', count: urgent.count, deliveredAt: '2026-11-14T10:00:00+03:00', reference: 'YL-POD-LATE-E01' });
  late.materials.exceptionPolicy.compensationCents = 0;
  let s = delivered(late);
  const letter = currentMaterials(s, 'late_agreement', { orderId: 'E01' })[0];
  s = act(s, 'A', 'ACCEPT_LATE', { orderId: 'E01', reference: letter.reference });
  s = act(reconcile(s), 'D', 'CLOSE');
  const rep = trainingReport(s);
  assert.deepEqual(rep.deliveryStatistics, { total: 8, signed: 8, onTime: 7, late: 1, exceptionSettled: 1 });
  const brief = clientDocument(s);
  assert.equal((brief.match(/On Time · 按期签收/g) || []).length, 7);
  assert.equal((brief.match(/迟到经客户确认/g) || []).length, 1);
  assert.ok(!brief.includes('8 票出口货物均已在埃塞俄比亚莫焦干港按期完好签收'));
  assert.ok(brief.includes('7 票按期签收'));
  assert.ok(brief.includes('E01 迟到 1 小时'));
});

test('2.2 异常2修复：C02晚返36小时触发超底线保护，如实停在待上级特批并提供上报出口', () => {
  const extra = cooperationScenario();
  extra.materials.settlementPolicy.lateReturnHours = 36;
  let s = delivered(extra);
  s = act(s, 'A', 'INITIAL_INVOICE_CHECK', initialInvoiceInput(s));
  s = act(s, 'C', 'DISPUTE', disputeInput(s));
  const inv = invoiceSeed(s), corrRef = financeReferences(s).correction;
  s = act(s, 'D', 'INVOICE', { reference: corrRef, evidence: corrRef, amountCents: inv.correctedCents });
  s = act(s, 'C', 'PAYABLE_REVIEW', { reference: corrRef, amountCents: inv.correctedCents });
  const f = expectedFinance(s);
  assert.equal(f.actualBoxCents, 24000);
  assert.equal(f.actualCostCents, 3004000);
  assert.equal(f.contributionCents, 496000);
  assert.equal(needsManagementEscalation(s), true);
  assert.equal(stage(s), '应付已核·超权限待上级特批');
  assert.throws(() => act(s, 'A', 'APPROVE_ACTUAL', actualApprovalInput(s)), /最低作业贡献/);
  // COM 可正式提交上级异常特批上报，状态停在待批复且不可擅自闭单或扣费
  s = act(s, 'A', 'ESCALATE_OVERBUDGET', { reference: corrRef, escalationReference: 'YL-ESC-P2-01', amountCents: 3004000 }, '合法费用核实无误，上报上级特批与损益确认');
  assert.equal(validEscalation(s), true);
  assert.equal(stage(s), '已上报上级特批·待批复');
  assert.throws(() => act(s, 'D', 'CLOSE'), /上级异常特批/);
  const html = shell(s, { role: 'A', view: 'finance', subViews: { 'A:finance': 'actual' }, saved: true, shared: true });
  assert.ok(html.includes('已上报上级特批 · YL-ESC-P2-01'));
});

test('2.2 异常3修复：重复扫描正确箱唛与全角输入法不计入错柜拦截，分开准确统计', () => {
  let s = documents(finalPlan());
  const e01 = s.cooperation.originalSamples.find(r => r.order === 'E01');
  const e01Code = sampleCode(s, e01);
  s = act(s, 'D', 'SCAN_SAMPLE', { code: e01Code, physicalChecked: true });
  // 误扫同一张正确标签第二次
  try { act(s, 'D', 'SCAN_SAMPLE', { code: e01Code, physicalChecked: true }); assert.fail(); }
  catch (err) { s = recordFailure(s, { type: 'SCAN_SAMPLE', payload: { code: e01Code, physicalChecked: true }, reason: '误扫重复' }, { role: 'D', name: 'D岗' }, err); }
  // 再触发一次全角中文输入法
  const fullWidth = e01Code.replaceAll('|', '｜');
  try { act(s, 'D', 'SCAN_SAMPLE', { code: fullWidth, physicalChecked: true }); assert.fail(); }
  catch (err) { s = recordFailure(s, { type: 'SCAN_SAMPLE', payload: { code: fullWidth, physicalChecked: true }, reason: '全角输入' }, { role: 'D', name: 'D岗' }, err); }
  const stats1 = scanRejectStats(s);
  assert.equal(stats1.wrongDistinctCount, 0);
  assert.equal(stats1.duplicateCount, 1);
  assert.equal(stats1.imeCount, 1);
  assert.ok(actionLabel(s.audit.at(-2).action, s.audit.at(-2)).includes('重复扫码'));
  assert.ok(actionLabel(s.audit.at(-1).action, s.audit.at(-1)).includes('全角'));
  const board1 = boardShell(s, { role: 'BOARD', shared: true, saved: true, models: [] });
  assert.ok(board1.includes('错柜拦截 0 件'));
  assert.ok(board1.includes('重复扫码 1'));

  // 扫 E02 旧码两次（模拟误连扫），按不同货件仍只计错柜拦截 1 件
  const e02 = s.cooperation.originalSamples.find(r => r.order === 'E02');
  const e02Old = sampleCode(s, e02);
  for (let i = 0; i < 2; i++) {
    try { act(s, 'D', 'SCAN_SAMPLE', { code: e02Old, physicalChecked: true }); assert.fail(); }
    catch (err) { s = recordFailure(s, { type: 'SCAN_SAMPLE', payload: { code: e02Old, physicalChecked: true }, reason: '扫旧码' }, { role: 'D', name: 'D岗' }, err); }
  }
  const stats2 = scanRejectStats(s);
  assert.equal(stats2.wrongDistinctCount, 1);
  assert.equal(stats2.wrongCount, 2);
  assert.ok(boardShell(s, { role: 'BOARD', shared: true, saved: true, models: [] }).includes('错柜拦截 1 件'));
});

test('固定比赛二维码：批次锁定 YL-2026-MODJO，更正码跨单证修订版本 D3/D4 仍有效且保留全部防错拦截', () => {
  let s = finalPlan();
  s.competition.instanceId = FIXED_BATCH_ID;
  const e01 = s.cooperation.originalSamples.find(r => r.order === 'E01');
  const e02 = s.cooperation.originalSamples.find(r => r.order === 'E02');
  const e04 = s.cooperation.originalSamples.find(r => r.order === 'E04');
  assert.equal(sampleCode(s, e01), 'TB15|YL-2026-MODJO|ORIG|SAMPLE-E01|C01|YL-CARGO-E01');
  assert.equal(sampleCode(s, e02), 'TB15|YL-2026-MODJO|ORIG|SAMPLE-E02|C02|YL-CARGO-E02');
  // 单证复核未提交前，提前扫固定更正码依然拦截
  const fixedE02 = 'TB15|YL-2026-MODJO|P2|SAMPLE-E02|C01|YL-LABEL-P2-E02';
  const fixedE04 = 'TB15|YL-2026-MODJO|P2|SAMPLE-E04|C01|YL-LABEL-P2-E04';
  assert.throws(() => act(s, 'D', 'SCAN_SAMPLE', { code: fixedE02, physicalChecked: true }), /单证合规专员当前正式/);
  // 正常提交单证复核 (D3) 后，导出更正码与固定码完全一致
  s = documents(s);
  const corrE02 = currentMaterials(s, 'sample_correction').find(m => m.fields.sampleId === e02.id);
  const corrE04 = currentMaterials(s, 'sample_correction').find(m => m.fields.sampleId === e04.id);
  assert.equal(sampleCode(s, e02, corrE02), fixedE02);
  assert.equal(sampleCode(s, e04, corrE04), fixedE04);
  // 模拟 C 岗误点撤回单证复核且单证版本递增（D3 -> D4），预印的固定更正码仍一扫即过
  s = act(s, 'C', 'WITHDRAW_DOCUMENT', {}, '模拟误撤回');
  assert.throws(() => act(s, 'D', 'SCAN_SAMPLE', { code: fixedE02, physicalChecked: true }), /单证合规专员当前正式/);
  s.documents.version++;
  s = documents(s);
  assert.equal(s.documents.version, 4);
  s = act(s, 'D', 'SCAN_SAMPLE', { code: fixedE02, physicalChecked: true });
  s = act(s, 'D', 'SCAN_SAMPLE', { code: fixedE04, physicalChecked: true });
  assert.equal(s.execution.samples['SAMPLE-E02'].reference, 'YL-LABEL-P2-D4-E02');
  assert.equal(s.execution.samples['SAMPLE-E04'].reference, 'YL-LABEL-P2-D4-E04');
  // 错批次与旧方案依然被严格拦截
  assert.throws(() => act(s, 'D', 'SCAN_SAMPLE', { code: fixedE02.replace('YL-2026-MODJO', 'WRONG-BATCH'), physicalChecked: true }), /其他批次/);
  assert.throws(() => act(s, 'D', 'SCAN_SAMPLE', { code: fixedE02.replace('|P2|', '|P1|'), physicalChecked: true }), /旧方案版本/);
});

test('一维 Code 128 条形码：编码校验、10枚永久码全流程核验、CapsLock容错、全角拦截与错柜统计', () => {
  let s = finalPlan();
  s.competition.instanceId = FIXED_BATCH_ID;
  const byOrder = Object.fromEntries(s.cooperation.originalSamples.map(r => [r.order, r]));
  assert.equal(sampleBarcode(s, byOrder.E01), 'TB-YL26-O-E01-C01');
  assert.equal(sampleBarcode(s, byOrder.E02), 'TB-YL26-O-E02-C02');
  assert.equal(sampleBarcode(s, byOrder.E04), 'TB-YL26-O-E04-C02');
  assert.equal(sampleBarcode(s, byOrder.E08), 'TB-YL26-O-E08-C02');

  // 验证 Code 128 编码模块数与 SVG 输出
  assert.equal(encodeCode128Bars('TB-YL26-O-E01-C01').modules, 222);
  assert.equal(encodeCode128Bars('TB-YL26-P2-E02-C01').modules, 233);
  const svg = encodeCode128Svg('TB-YL26-O-E01-C01');
  assert.ok(svg.includes('<svg') && svg.includes('data-symbology="code128"') && svg.includes('shape-rendering="crispEdges"'));

  // 单证未复核前，提前扫更正条码被阻断
  assert.throws(() => act(s, 'D', 'SCAN_SAMPLE', { code: 'TB-YL26-P2-E02-C01', physicalChecked: true }), /单证合规专员当前正式/);

  // 正式提交单证复核
  s = documents(s);
  const corrE02 = currentMaterials(s, 'sample_correction').find(m => m.fields.sampleId === 'SAMPLE-E02');
  const corrE04 = currentMaterials(s, 'sample_correction').find(m => m.fields.sampleId === 'SAMPLE-E04');
  assert.equal(sampleBarcode(s, byOrder.E02, corrE02), 'TB-YL26-P2-E02-C01');
  assert.equal(sampleBarcode(s, byOrder.E04, corrE04), 'TB-YL26-P2-E04-C01');

  // 导出标签页使用一维条形码
  const origRows = labelRows(s, true);
  assert.equal(origRows.length, 8);
  assert.equal(origRows[0].code, 'TB-YL26-O-E01-C01');
  const corrRows = labelRows(s, false);
  assert.equal(corrRows.length, 2);
  assert.deepEqual(corrRows.map(r => r.code), ['TB-YL26-P2-E02-C01', 'TB-YL26-P2-E04-C01']);
  const docHtml = labelsDocument(s, { 'SAMPLE-E02': svg, 'SAMPLE-E04': svg }, false);
  assert.ok(docHtml.includes('TB-YL26-P2-E02-C01') && docHtml.includes('barcode-wrap'));

  // 扫 E02/E04 旧条形码触发错柜拦截并精准映射到 7S 隔离板
  for (const oldCode of ['TB-YL26-O-E02-C02', 'TB-YL26-O-E02-C02', 'TB-YL26-O-E04-C02']) {
    try { act(s, 'D', 'SCAN_SAMPLE', { code: oldCode, physicalChecked: true }); assert.fail(); }
    catch (err) {
      assert.match(err.message, /柜位不符/);
      s = recordFailure(s, { type: 'SCAN_SAMPLE', payload: { code: oldCode, physicalChecked: true }, reason: '扫旧条形码' }, { role: 'D', name: 'D岗' }, err);
    }
  }
  const rejectStats = scanRejectStats(s);
  assert.equal(rejectStats.wrongDistinctCount, 2);
  assert.deepEqual(rejectStats.wrongSampleIds.sort(), ['SAMPLE-E02', 'SAMPLE-E04']);
  assert.ok(sampleBoardMarkup(s).includes('已拦截·待复标'));

  // 全角中文破折号被中文输入法防呆精准拦截
  assert.throws(() => act(s, 'D', 'SCAN_SAMPLE', { code: 'TB－YL26－O－E01－C01', physicalChecked: true }), /中文输入法/);
  // 错批次、旧方案版本、未签发更正凭证严格阻断
  assert.throws(() => act(s, 'D', 'SCAN_SAMPLE', { code: 'TB-WRONG-P2-E02-C01', physicalChecked: true }), /其他批次/);
  assert.throws(() => act(s, 'D', 'SCAN_SAMPLE', { code: 'TB-YL26-P1-E02-C01', physicalChecked: true }), /旧方案版本/);
  assert.throws(() => act(s, 'D', 'SCAN_SAMPLE', { code: 'TB-YL26-P2-E01-C01', physicalChecked: true }), /缺少单证合规专员本件当前更正凭证/);

  // CapsLock 小写容错：E01 小写一扫即过，重复扫描被阻断
  s = act(s, 'D', 'SCAN_SAMPLE', { code: 'tb-yl26-o-e01-c01', physicalChecked: true });
  assert.throws(() => act(s, 'D', 'SCAN_SAMPLE', { code: 'TB-YL26-O-E01-C01', physicalChecked: true }), /不重复登记/);

  // 其余 7 票通过一维条形码全量放行（含 E02/E04 P2 更正条码）
  for (const code of ['TB-YL26-P2-E02-C01', 'TB-YL26-O-E03-C02', 'TB-YL26-P2-E04-C01', 'TB-YL26-O-E05-C03', 'TB-YL26-O-E06-C03', 'TB-YL26-O-E07-C04', 'TB-YL26-O-E08-C02']) {
    s = act(s, 'D', 'SCAN_SAMPLE', { code, physicalChecked: true });
  }
  assert.equal(Object.values(s.execution.samples).filter(r => r.verificationMethod === 'barcode').length, 8);
  assert.equal(s.execution.samples['SAMPLE-E02'].correctedContainer, 'C01');
  assert.equal(s.execution.samples['SAMPLE-E04'].correctedContainer, 'C01');
});

test('单机版与联机版永久固定条形码完全一致，且兼容旧单机存档（无 instanceId）', () => {
  // 1. 单机离线新建状态无需服务端注入即锁定 YL-2026-MODJO
  const fresh = createCompetition(cooperationScenario());
  assert.equal(fresh.competition.instanceId, FIXED_BATCH_ID);
  assert.deepEqual(labelRows(fresh, true).map(r => r.code), [
    'TB-YL26-O-E01-C01', 'TB-YL26-O-E02-C02', 'TB-YL26-O-E03-C02', 'TB-YL26-O-E04-C02',
    'TB-YL26-O-E05-C03', 'TB-YL26-O-E06-C03', 'TB-YL26-O-E07-C04', 'TB-YL26-O-E08-C02'
  ]);

  // 2. 单机版走完单证复核后，更正码与联机版及印刷 10 枚永久码逐字一致
  let standalone = documents(finalPlan());
  assert.equal(standalone.competition.instanceId, FIXED_BATCH_ID);
  assert.deepEqual(labelRows(standalone, false).map(r => r.code), [
    'TB-YL26-P2-E02-C01', 'TB-YL26-P2-E04-C01'
  ]);
  for (const code of ['TB-YL26-O-E01-C01', 'TB-YL26-P2-E02-C01', 'TB-YL26-O-E03-C02', 'TB-YL26-P2-E04-C01', 'TB-YL26-O-E05-C03', 'TB-YL26-O-E06-C03', 'TB-YL26-O-E07-C04', 'TB-YL26-O-E08-C02']) {
    standalone = act(standalone, 'D', 'SCAN_SAMPLE', { code, physicalChecked: true });
  }
  assert.equal(Object.values(standalone.execution.samples).filter(r => r.verificationMethod === 'barcode').length, 8);

  // 3. 兼容学生浏览器里之前保存的旧单机 localStorage 存档（无 instanceId 字段、只有 startedAt 时间戳）
  let legacyStandalone = documents(finalPlan());
  delete legacyStandalone.competition.instanceId;
  assert.deepEqual(labelRows(legacyStandalone, true).map(r => r.code), [
    'TB-YL26-O-E01-C01', 'TB-YL26-O-E02-C02', 'TB-YL26-O-E03-C02', 'TB-YL26-O-E04-C02',
    'TB-YL26-O-E05-C03', 'TB-YL26-O-E06-C03', 'TB-YL26-O-E07-C04', 'TB-YL26-O-E08-C02'
  ]);
  assert.deepEqual(labelRows(legacyStandalone, false).map(r => r.code), [
    'TB-YL26-P2-E02-C01', 'TB-YL26-P2-E04-C01'
  ]);
  for (const code of ['TB-YL26-O-E01-C01', 'TB-YL26-P2-E02-C01', 'TB-YL26-O-E03-C02', 'TB-YL26-P2-E04-C01', 'TB-YL26-O-E05-C03', 'TB-YL26-O-E06-C03', 'TB-YL26-O-E07-C04', 'TB-YL26-O-E08-C02']) {
    legacyStandalone = act(legacyStandalone, 'D', 'SCAN_SAMPLE', { code, physicalChecked: true });
  }
  assert.equal(Object.values(legacyStandalone.execution.samples).filter(r => r.verificationMethod === 'barcode').length, 8);
});
