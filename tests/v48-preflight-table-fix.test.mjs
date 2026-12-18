import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { preflightPanel } from '../src/ui/enhancement-views.js';
import { act } from './fixtures.mjs';
import { finalPlan } from './cooperation-fixtures.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('4.8.0 修复暗色主题表格悬停整行变灰：styles.css 与 enhancements.css 必须按 td 级覆盖悬停与差异底色', async () => {
  const styles = await fs.readFile(path.join(root, 'src/ui/styles.css'), 'utf8');
  const enhancements = await fs.readFile(path.join(root, 'src/ui/enhancements.css'), 'utf8');

  assert(!styles.includes('rgba(242,245,248,.65)'), 'styles.css 不得保留亮灰表格悬停硬编码');
  assert(styles.includes('tbody tr:hover td{background:var(--surface-3)}'), 'styles.css 表格悬停应使用主题变量 --surface-3');
  assert(!styles.includes('background:#FEF7F7'), 'styles.css 不得保留浅粉硬编码背景');

  assert(enhancements.includes('.lg-workbench-frame tbody tr:hover td'), 'enhancements.css 必须覆盖暗色工作台 td 悬停背景');
  assert(enhancements.includes('.lg-workbench-frame tbody tr.preflight-diff td'), 'enhancements.css 必须覆盖暗色差异行 td 背景');
  assert(enhancements.includes('.lg-workbench-frame tbody tr.preflight-diff:hover td'), 'enhancements.css 必须覆盖暗色差异行悬停 td 背景');
});

test('4.8.0 修复单证智能提取差异行超长与草稿表裁切：源凭证卡片紧凑双列限高、高亮项置顶且 textarea 不固定 58px 高度', async () => {
  const enhancements = await fs.readFile(path.join(root, 'src/ui/enhancements.css'), 'utf8');
  const server = await fs.readFile(path.join(root, 'scripts/four-host-server.mjs'), 'utf8');

  assert(enhancements.includes('.lg-workbench-frame .preflight-table .source-card'), '应存在 preflight-table 专属 .source-card 紧凑布局');
  assert(enhancements.includes('max-height: 210px'), '.source-card 必须限高防止单条差异行拉长出屏');
  assert(enhancements.includes('order: -1'), '高亮命中字段应置顶展示');
  assert(enhancements.includes('.lg-workbench-frame[data-role] .doc-table textarea') && enhancements.includes('height: auto;'), '.doc-table textarea 必须取消固定 58px 高度防止文字裁切');

  const s = act(finalPlan(), 'C', 'DOCUMENT_PREFLIGHT', { group: 'order:E02', provider: 'rules' }, '测试单证预审表格结构');
  const html = preflightPanel(s, { role: 'C', models: ['qwen2.5:3b'] });
  assert(html.includes('<table class="preflight-table">'), 'preflightPanel 应渲染带 preflight-table 类名的表格');
  assert(html.includes('<tr class="preflight-diff">'), '差异行应标记 preflight-diff');
  assert(html.includes('<details open>') && html.includes('class="source-card"'), '首条差异行保持默认展开源凭证定位卡片');

  assert(server.includes('num_predict: 512'), 'Ollama 小模型提取应限制最大生成 token 数防止异常重复拉长');
  assert(server.includes('length > 240'), 'Ollama 小模型异常超长字段应触发保护或无感兜底');
});

test('4.8.0 跨端顶部栏标题与航线胶囊保持单行并排：适配 Windows 125%/150% 缩放与 Mac 宽度一致', async () => {
  const enhancements = await fs.readFile(path.join(root, 'src/ui/enhancements.css'), 'utf8');
  assert(enhancements.includes('.lg-workbench-frame[data-role] .cmd-row { flex-wrap: nowrap;'), '桌面端 .cmd-row 应保持同行');
  assert(enhancements.includes('flex-wrap: nowrap; align-items: center; white-space: nowrap;'), '.cmd-title 与航线胶囊桌面端应同行不换行');
  assert(enhancements.includes('@media (max-width: 1620px)'), '应包含 1620px 断点覆盖 Windows 125% (1536px) 缩放');
  assert(enhancements.includes('@media (max-width: 1480px)'), '应包含 1480px 断点覆盖 1440px、1366px 与 Windows 150% (1280px) 笔记本');
});
