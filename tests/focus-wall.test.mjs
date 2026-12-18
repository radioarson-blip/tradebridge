import test from 'node:test';
import assert from 'node:assert/strict';
import { accepted, originalApproved, basis, assessed, finalPlan, closed } from './cooperation-fixtures.mjs';
import { standardCompletedState } from '../src/core/standard-restore.js';
import { boardShell } from '../src/ui/board-view.js';
import { operationDiagram } from '../src/ui/enhancement-views.js';

const wall = s => boardShell(s,{role:'BOARD',wallMode:'focus',shared:true,saved:true});
test('重点看板不提前发布结果，跟随改柜和作业排程', () => {
  const blank = wall(accepted());
  assert.doesNotMatch(blank,/29,920|31,100|1,180|restore-standard/);
  assert.match(wall(originalApproved()),/暂停派运/);
  assert.match(wall(assessed()),/11 小时 → 并行 7 小时/);
  assert.match(wall(finalPlan()),/C01 · S2/);
  assert.match(wall(closed()),/旧标拦截 0 件/);
});
test('切换方案后需要重新提交，不能显示尚未完成的排程', () => {
  const s=assessed(basis(),'sequential');
  assert.doesNotMatch(operationDiagram(s,'parallel',{hideBeforeSubmit:true}), /data-duration/);
  assert.match(wall(s),/超时 2 小时/);
});
test('有对照、有真实扫描记录的程序样例才展示对应金额和件数', () => {
  const html=wall(standardCompletedState());
  assert.match(html,/29,920/);
  assert.match(html,/1,180/);
  assert.match(html,/旧标拦截 2 件/);
});
