import test from 'node:test';
import assert from 'node:assert/strict';
import { closed, cooperationScenario, finalPlan, originalApproved, proposed, basis } from './cooperation-fixtures.mjs';
import { documents } from './fixtures.mjs';
import { expectedFinance } from '../src/core/finance.js';
import { currentMaterials } from '../src/core/materials.js';
import { shell } from '../src/ui/views.js';
import { operationDiagram, labelRows } from '../src/ui/enhancement-views.js';
import { evidenceDocument, clientDocument } from '../src/ui/delivery.js';
import { ROLE_META } from '../src/ui/brand.js';

test('4.9.1 方案A物理与国际标准精修：E07升至6托(35/44托=79.5%)，20GP自重2100kg，替换国内公路国标', () => {
  const s = cooperationScenario();
  const c20 = s.containers.find(c => c.id === '20GP');
  const e07 = s.orders.find(o => o.id === 'E07');
  assert.equal(c20.tareG, 2100000);
  assert.equal(e07.count, 6);
  assert.equal(e07.grossG, 7200000);
  assert.equal(s.orders.reduce((n, o) => n + o.count, 0), 35);
  assert.equal(s.orders.reduce((n, o) => n + o.grossG, 0), 42800000);

  const standards = Object.values(ROLE_META).map(r => r.standard).join(' ');
  assert.ok(standards.includes('UNCTAD/ICC') && standards.includes('Incoterms® 2020 FOB'));
  assert.ok(!standards.includes('GB/T 44430'));

  // 代表柜 C02 (40GP) 初验 VGM 仍为 24,280 kg 不变
  const p1 = originalApproved();
  assert.equal(p1.cooperation.initialLoading.vgmG, 24280000);

  // P2 四柜 VGM 精确对应 2,100kg 实拍门重与 E07 6托
  const p2 = finalPlan();
  const vgmByBox = Object.fromEntries(p2.currentPlan.containers.map(c => [c.id, currentMaterials(p2, 'tally', { containerId: c.id })[0].fields.vgmG]));
  assert.deepEqual(vgmByBox, { C01: 21080000, C02: 12500000, C03: 9900000, C04: 9300000 });
});

test('4.9.1 方案A轻度去开卷化且100%保4.8流程：提交前隐藏VGM条/工序图/封志预填，保留89项一键核验与10枚永久码', () => {
  const p2 = documents(finalPlan());
  const dHtml = shell(p2, { role: 'D', view: 'fulfillment', subViews: { 'D:fulfillment': 'dispatch' }, saved: true, shared: true });
  assert.ok(!dHtml.includes('value="YL-SEAL-C01"'), '未提交前不应预填封志号');
  assert.ok(!dHtml.includes('class="csc-meters"'), '未提交前不应展示已达标 CSC 进度条');
  assert.ok(dHtml.includes('YL-SEAL-C01'), '输入框 placeholder 保留规范格式提示');

  const unassessed = basis(proposed());
  assert.ok(operationDiagram(unassessed, null, { hideBeforeSubmit: true }).includes('提交后展开动态工序甘特图'));

  // 完整保留 4.8 流程：89项单证 + 一键核验无差异组 + 10枚永久码 + 29,920/5,080 闭单
  const cHtml = shell(p2, { role: 'C', view: 'documents', subViews: { 'C:documents': 'review' }, documentGroup: 'order:E02', saved: true, shared: true });
  assert.ok(cHtml.includes('data-action="check-clean-groups"'));
  assert.equal(labelRows(p2, true).length, 8);
  assert.equal(labelRows(p2, false).length, 2);

  const done = closed();
  assert.equal(done.currentPlan.version, 'P2');
  assert.equal(done.documents.fields.length, 89);
  assert.equal(expectedFinance(done).actualCostCents, 2992000);
  assert.equal(expectedFinance(done).contributionCents, 508000);
  assert.ok(evidenceDocument(done).includes('35 / 44 单层托盘位'));
  assert.ok(clientDocument(done).includes('35 Pallets'));
});
