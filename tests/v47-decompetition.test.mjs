import test from 'node:test';
import assert from 'node:assert/strict';
import { shell } from '../src/ui/views.js';
import { boardShell } from '../src/ui/board-view.js';
import { homeShell } from '../src/ui/home-view.js';
import { clientDocument, evidenceDocument, labelsDocument } from '../src/ui/delivery.js';
import { standardCompletedState } from '../src/core/standard-restore.js';
import { createCompetition } from '../src/core/workflow.js';
import { cooperationScenario, delivered, finalPlan } from './cooperation-fixtures.mjs';

const BANNED = [
  '双语脱敏简报',
  '四机实时同步',
  '四机共享台账',
  '四台普通办公主机',
  '零商业 SaaS 年费',
  '业务价值：豫货出海',
  '中亚、拉美',
  '内置本批次 10 枚箱唛码',
  'E02/E04 原码同样触发错柜拦截',
  '自动显示 2 枚更正复标码',
  '历史提单原型',
  '非 10-10 提前实物封柜',
  '初账原貌',
  '货件原观察',
  '8箱全绿',
  '原分柜E01单换S5作对照',
  '跑赢9h窗',
  '业务员实测登记',
  '双击切换标准完成状态',
  'RESET_COMPETITION',
  '总控恢复标准完成快照',
  '局部换承运（对照）',
  '离线协同台账'
];

test('4.7.0 全部可见页面与导出 HTML 均不含比赛/路演/剧透文案，且保留学生熟记的按钮标题', () => {
  const blank = createCompetition(cooperationScenario());
  const mid = finalPlan();
  const deliv = delivered();
  const done = standardCompletedState();
  const baseUi = { shared: true, saved: true, models: ['qwen2.5:3b'], subViews: {}, scannerEmergencyOpen: true };

  const outputs = [
    homeShell(blank, { ...baseUi, showHome: true }),
    homeShell(done, { ...baseUi, showHome: true }),
    boardShell(blank, { ...baseUi, role: 'BOARD' }),
    boardShell(done, { ...baseUi, role: 'BOARD' }),
    evidenceDocument(done),
    clientDocument(done),
    labelsDocument(done, {}, false),
    labelsDocument(done, {}, true)
  ];

  for (const s of [blank, mid, deliv, done]) {
    for (const [role, views] of [
      ['A', ['coordination', 'finance', 'overview', 'materials', 'report']],
      ['B', ['optimization', 'orders', 'exceptions', 'overview', 'materials', 'report']],
      ['C', ['documents', 'finance', 'overview', 'materials', 'report']],
      ['D', ['fulfillment', 'finance', 'overview', 'materials', 'report']]
    ]) {
      for (const view of views) {
        outputs.push(shell(s, { ...baseUi, role, view }));
      }
    }
  }

  const allHtml = outputs.join('\n');
  for (const phrase of BANNED) {
    assert(!allHtml.includes(phrase), `界面或导出件中仍包含不应显示的文案: ${phrase}`);
  }

  // 确认学生操作手册熟记的按钮标题保持不变（零影响）
  const scanHtml = shell(mid, { ...baseUi, role: 'D', view: 'fulfillment', subViews: { 'D:fulfillment': 'scan' } });
  assert(scanHtml.includes('扫码设备异常 · 凭证箱唛应急核录通道'));
  assert(scanHtml.includes('进入签收节点'));
  const docHtml = shell(mid, { ...baseUi, role: 'C', view: 'documents', subViews: { 'C:documents': 'review' } });
  assert(docHtml.includes('一键核验'));
  const repHtml = shell(done, { ...baseUi, role: 'A', view: 'report' });
  assert(repHtml.includes('传统纸质对照页数'));
  assert(repHtml.includes('登记无纸化节约台账'));
});
