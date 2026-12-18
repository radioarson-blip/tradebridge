import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { shell } from '../src/ui/views.js';
import { createCompetition } from '../src/core/workflow.js';
import { cooperationScenario } from './cooperation-fixtures.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('4.6.0 顶部九阶段进度条（.cmd-step）文字必须居中显示', async () => {
  const styles = await fs.readFile(path.join(root, 'src/ui/styles.css'), 'utf8');
  const enhancements = await fs.readFile(path.join(root, 'src/ui/enhancements.css'), 'utf8');
  const baseStepBlock = styles.match(/\.cmd-step\{[^}]+\}/)?.[0] || '';
  const lgStepBlock = enhancements.match(/\.lg-workbench-frame \.cmd-step \{[^}]+\}/)?.[0] || '';
  assert(baseStepBlock.includes('text-align:center'), 'styles.css .cmd-step 缺少 text-align:center');
  assert(lgStepBlock.includes('text-align: center'), 'enhancements.css .lg-workbench-frame .cmd-step 缺少 text-align: center');
});

test('4.6.0 跨境商务主管委托受理页与二级菜单保持全宽，不再使用 single-focus 窄框', () => {
  const state = createCompetition(cooperationScenario());
  const html = shell(state, {
    role: 'A',
    view: 'coordination',
    subview: { coordination: 'intake' },
    fixedRole: true,
    showHome: false,
    shared: true,
    saved: true
  });
  assert(html.includes('跨境商务主管｜委托受理'), '应渲染委托受理面板');
  assert(!html.includes('single-focus'), '委托受理页及二级菜单不应再套用 single-focus 窄框');
});
