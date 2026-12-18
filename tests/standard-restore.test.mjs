import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import metadata from '../package.json' with { type: 'json' };
import { standardCompletedState } from '../src/core/standard-restore.js';
import { closeProblems, createCompetition, currentBarcodeSamples, stage } from '../src/core/workflow.js';
import { expectedFinance } from '../src/core/finance.js';
import { decisionComparisonData, scanRejectStats } from '../src/core/enhancements.js';
import { boardShell } from '../src/ui/board-view.js';
import { shell } from '../src/ui/views.js';
import { evidenceDocument, clientDocument } from '../src/ui/delivery.js';
import { createServer } from '../scripts/four-host-server.mjs';
import { accepted, cancelled, cooperationScenario, delivered, closed } from './cooperation-fixtures.mjs';

function correct(state) {
  assert.equal(state.appVersion, metadata.version);
  assert.equal(stage(state), '已闭单');
  assert.deepEqual(closeProblems(state), []);
  assert.equal(state.currentPlan.version, 'P2');
  assert.equal(state.documents.fields.length, 89);
  assert.equal(state.documents.fields.filter(f => f.checked).length, 89);
  assert.equal(currentBarcodeSamples(state).length, 8);
  assert.equal(Object.keys(state.execution.pods).length, 8);
  assert.equal(Object.keys(state.execution.returns).length, 4);
  assert.equal(expectedFinance(state).actualCostCents, 2992000);
  assert.equal(state.scenario.commercial.salesCents - expectedFinance(state).actualCostCents, 508000);
  const scanStats = scanRejectStats(state);
  assert.equal(scanStats.wrongDistinctCount, 2);
  assert.equal(scanStats.wrongCount, 2);
  assert.equal(state.audit.filter(a => a.action.startsWith('REJECTED_') && a.action !== 'REJECTED_SCAN_SAMPLE').length, 0);
  assert.equal(state.resourceUse?.baselinePages, 8);
  assert.equal(state.resourceUse?.actualPages, 3);
  assert.equal(state.resourceUse?.reference, 'YL-PAPER-P2');
  assert.equal(decisionComparisonData(state).rows.some(r => r.pending), false);
  const lastAudit = state.audit.at(-1);
  assert.equal(lastAudit.action, 'RECORD_RESOURCE_USE');
  assert.equal(state.audit.some(a => a.action === 'RESTORE_STANDARD'), false);
  assert.match(lastAudit.timestamp, /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(lastAudit.businessClock, state.clock);
  assert.equal(lastAudit.newValue.planVersion, 'P2');
  assert.equal(state.competition.standardRestore.source, 'standard_snapshot');
}

test('标准恢复通过原有业务门禁，产生完整无失误的P2闭单快照，四岗全部页面（含成果与审计）与导出件均正常渲染', () => {
  const state = standardCompletedState({ batchId: 'kept-batch', previousVersion: 1000 });
  correct(state);
  assert.equal(state.competition.instanceId, 'kept-batch');
  assert(state.audit.length + state.competition.restoreVersionOffset > 1000);
  for (const role of ['A', 'B', 'C', 'D', 'BOARD']) {
    for (const view of ['overview', 'coordination', 'orders', 'planning', 'documents', 'fulfillment', 'settlement', 'report', 'board']) {
      const html = shell(state, { role, view, shared: true, saved: true, subViews: {}, documentGroup: 'context',
        documentGroupInputs: {}, dataTab: 'orders', materialKind: 'order', fulfillmentTab: 'loading', selectedPlan: 0 });
      if (role === 'A' && view === 'report') {
        assert.match(html, /data-action="export-client-brief"/);
        assert.match(html, /data-action="export-evidence-page"/);
        assert.match(html, /data-action="undo-restore"/);
        assert.doesNotMatch(html, /总控恢复标准完成快照/);
      }
    }
  }
  assert.match(evidenceDocument(state), /USD 29,920/);
  assert.match(clientDocument(state), /P2/);
  const boardHtml = boardShell(state, { shared: true, role: 'BOARD', saved: true });
  assert.match(boardHtml, /8 \/ 8 件 · 拦截 2/);
  assert.match(boardHtml, /错柜拦截 2 件 · 门禁拦截 0 ｜ 无纸节约 8→3 页/);
  assert.doesNotMatch(boardHtml, /总控恢复标准完成快照/);
});

test('投屏只读，主屏和四岗浮层均不提供隐形跳步', () => {
  const state = accepted();
  const markup = boardShell(state, { shared: true, role: 'BOARD', saved: true });
  assert.doesNotMatch(markup, /data-action="restore-standard"/);
  assert.doesNotMatch(markup, /width:40px;height:40px.*opacity:0;cursor:pointer/);
  for (const role of ['A', 'B', 'C', 'D']) {
    const overlayMarkup = boardShell(state, { shared: true, role, boardOverlay: true, saved: true });
    assert.doesNotMatch(overlayMarkup, /data-action="restore-standard"/);
    assert.doesNotMatch(overlayMarkup, /width:40px;height:40px.*opacity:0;cursor:pointer/);
    const workMarkup = shell(state, { shared: true, role, view: 'overview', boardOverlay: false, saved: true, subViews: {},
      documentGroup: 'context', documentGroupInputs: {}, dataTab: 'orders', materialKind: 'order', fulfillmentTab: 'loading', selectedPlan: 0 });
    assert.doesNotMatch(workMarkup, /data-action="restore-standard"/);
  }
  assert.doesNotMatch(boardShell(state, { shared: false, role: 'BOARD' }), /data-action="restore-standard"/);
  assert.doesNotMatch(boardShell(state, { shared: false, role: 'A', boardOverlay: true }), /data-action="restore-standard"/);
});

async function serve(t, initial) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'tradebridge-restore-'));
  const savePath = path.join(dir, 'state.json');
  const service = createServer({ root: dir, savePath, initial });
  service.server.listen(0, '127.0.0.1');
  await once(service.server, 'listening');
  t.after(async () => {
    await new Promise(resolve => service.server.close(resolve));
    await fs.rm(dir, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${service.server.address().port}`;
  const request = async (url, token, options = {}) => {
    const res = await fetch(base + url, { ...options, headers: { 'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`, Origin: base, ...options.headers } });
    return { status: res.status, body: await res.json() };
  };
  const sessions = {};
  for (const role of ['A', 'B', 'C', 'D', 'BOARD']) sessions[role] = (await request(`/api/session?role=${role}`)).body;
  return { ...service, request, sessions, dir, savePath };
}

for (const [name, fixture] of [['空白未操作', () => createCompetition(cooperationScenario())], ['已受理', accepted], ['取消后失效', cancelled], ['签收待结算', delivered], ['大量失误及错数据', closed]]) {
  test(`从${name}一键恢复，保留批次与原始备份，四岗同账且持久化可重启`, async t => {
    const initial = fixture();
    initial.competition.instanceId = 'same-batch';
    if (name === '大量失误及错数据') {
      initial.scenario.commercial.salesCents = 1;
      initial.documents.fields[0].value = '错误输入';
      for (let i = 0; i < 500; i++) initial.audit.push({ sequence: initial.audit.length + 1, action: 'REJECTED_SCAN_SAMPLE' });
    }
    const before = structuredClone(initial);
    const api = await serve(t, initial);
    const result = await api.request('/api/restore-standard', api.sessions.BOARD.token, {
      method: 'POST', body: JSON.stringify({ batchId: 'same-batch', version: -1 }) });
    assert.equal(result.status, 200);
    correct(result.body.state);
    assert.equal(result.body.batchId, 'same-batch');
    assert(result.body.version > before.audit.length);
    for (const role of ['A', 'B', 'C', 'D', 'BOARD']) {
      assert.deepEqual((await api.request('/api/state', api.sessions[role].token)).body, result.body);
    }
    const backups = await fs.readdir(path.join(api.dir, 'recovery-backups'));
    assert.equal(backups.length, 1);
    assert.deepEqual(JSON.parse(await fs.readFile(path.join(api.dir, 'recovery-backups', backups[0]), 'utf8')), before);
    const saved = JSON.parse(await fs.readFile(api.savePath, 'utf8'));
    assert.deepEqual(saved, result.body.state);
    const restarted = createServer({ root: api.dir, savePath: api.savePath, initial: saved });
    assert.deepEqual(restarted.snapshot(), result.body);
    const updated = await api.request('/api/action', api.sessions.D.token, { method: 'POST',
      body: JSON.stringify({ batchId: 'same-batch', version: result.body.version, action: { type: 'WITHDRAW_POD', payload: { orderId: 'E01' }, reason: '验证恢复后原业务仍可操作' } }) });
    assert.equal(updated.status, 200);
    assert.equal(updated.body.version, result.body.version + 1);
    const again = await api.request('/api/restore-standard', api.sessions.BOARD.token, { method: 'POST', body: JSON.stringify({ batchId: 'same-batch' }) });
    assert.equal(again.status, 200);
    correct(again.body.state);
    assert(again.body.version > updated.body.version);
  });
}

test('恢复仍检查会话、同源和批次，四岗浮层与总控均可触发且旧业务提交不能覆盖恢复结果', async t => {
  const initial = accepted(); initial.competition.instanceId = 'safe-batch';
  const api = await serve(t, initial);
  const body = JSON.stringify({ batchId: 'safe-batch' });
  assert.equal((await api.request('/api/restore-standard', '', { method: 'POST', body })).status, 401);
  assert.equal((await api.request('/api/restore-standard', api.sessions.BOARD.token, { method: 'POST', body, headers: { Origin: 'http://other.test' } })).status, 403);
  assert.equal((await api.request('/api/restore-standard', api.sessions.BOARD.token, { method: 'POST', body: JSON.stringify({ batchId: 'old-batch' }) })).status, 409);
  assert.deepEqual(api.snapshot().state, initial);
  const restored = await api.request('/api/restore-standard', api.sessions.A.token, { method: 'POST', body });
  assert.equal(restored.status, 200);
  assert.equal(restored.body.state.competition.standardRestore.triggeredBy, 'A');
  const stale = { batchId: 'safe-batch', version: initial.audit.length, action: { type: 'RECORD_RESOURCE_USE', payload: { baselinePages: 8, actualPages: 3, reference: 'OLD' }, reason: '旧请求' } };
  assert.equal((await api.request('/api/action', api.sessions.A.token, { method: 'POST', body: JSON.stringify(stale) })).status, 409);
  assert.equal((await api.request('/api/action', api.sessions.BOARD.token, { method: 'POST', body: JSON.stringify(stale) })).status, 403);
  assert.deepEqual(api.snapshot(), restored.body);
});

test('无法创建恢复前备份时明确失败且不覆盖原状态', async t => {
  const api = await serve(t, accepted());
  await fs.writeFile(path.join(api.dir, 'recovery-backups'), 'block-backup-directory');
  const before = api.snapshot();
  const result = await api.request('/api/restore-standard', api.sessions.BOARD.token, { method: 'POST', body: JSON.stringify({ batchId: before.batchId }) });
  assert.notEqual(result.status, 200);
  assert.deepEqual(api.snapshot(), before);
  assert.deepEqual(JSON.parse(await fs.readFile(api.savePath, 'utf8')), before.state);
});

test('误点恢复后可通过撤回接口还原恢复前原始状态，总控与四岗浮层均支持双向切换，版本号单调递增且跨重启有效', async t => {
  const initial = accepted();
  initial.competition.instanceId = 'undo-batch';
  const api = await serve(t, initial);
  const body = JSON.stringify({ batchId: 'undo-batch' });
  assert.equal((await api.request('/api/undo-restore', api.sessions.BOARD.token, { method: 'POST', body })).status, 400);
  const restored = await api.request('/api/restore-standard', api.sessions.BOARD.token, { method: 'POST', body });
  assert.equal(restored.status, 200);
  assert.match(restored.body.state.competition.standardRestore.backupFile, /^state-before-restore-\d+-[a-f0-9-]+\.json$/);
  assert.equal((await api.request('/api/undo-restore', '', { method: 'POST', body })).status, 401);
  assert.equal((await api.request('/api/undo-restore', api.sessions.BOARD.token, { method: 'POST', body, headers: { Origin: 'http://other.test' } })).status, 403);
  assert.equal((await api.request('/api/undo-restore', api.sessions.BOARD.token, { method: 'POST', body: JSON.stringify({ batchId: 'other' }) })).status, 409);

  const undone = await api.request('/api/undo-restore', api.sessions.D.token, { method: 'POST', body });
  assert.equal(undone.status, 200);
  assert.equal(undone.body.batchId, 'undo-batch');
  assert(undone.body.version > restored.body.version);
  assert.equal(undone.body.state.closed, false);
  assert.equal(undone.body.state.audit.length, initial.audit.length);
  assert.equal(undone.body.state.competition.standardRestore, undefined);
  for (const role of ['A', 'B', 'C', 'D', 'BOARD']) {
    assert.deepEqual((await api.request('/api/state', api.sessions[role].token)).body, undone.body);
  }
  const saved = JSON.parse(await fs.readFile(api.savePath, 'utf8'));
  assert.deepEqual(saved, undone.body.state);

  const restoredAgain = await api.request('/api/restore-standard', api.sessions.C.token, { method: 'POST', body });
  assert.equal(restoredAgain.status, 200);
  assert(restoredAgain.body.version > undone.body.version);
  const restarted = createServer({ root: api.dir, savePath: api.savePath, initial: JSON.parse(await fs.readFile(api.savePath, 'utf8')) });
  restarted.server.listen(0, '127.0.0.1');
  await once(restarted.server, 'listening');
  t.after(() => new Promise(resolve => restarted.server.close(resolve)));
  const base2 = `http://127.0.0.1:${restarted.server.address().port}`;
  const board2 = await (await fetch(`${base2}/api/session?role=BOARD`)).json();
  const undoneAfterRestart = await fetch(`${base2}/api/undo-restore`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${board2.token}`, Origin: base2 },
    body
  });
  assert.equal(undoneAfterRestart.status, 200);
  const undoneBody = await undoneAfterRestart.json();
  assert(undoneBody.version > restoredAgain.body.version);
  assert.equal(undoneBody.state.closed, false);
});
