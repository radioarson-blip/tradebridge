import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import metadata from '../package.json' with { type: 'json' };
import { act, dispatched, reconcile, reconciled, scenario } from './fixtures.mjs';
import { createCompetition, createTraining, validApproval, validDocumentReview } from '../src/core/workflow.js';
import { optimize } from '../src/core/optimizer.js';
import { currentMaterials } from '../src/core/materials.js';
import { canView, pages, shell } from '../src/ui/views.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const KEY = `tradebridge.workspace.v${metadata.version}`;
const LEGACY_KEYS = ['tradebridge.training.v1.2.1', 'tradebridge.training.v1.2', 'tradebridge.training.v1.1', 'tradebridge.training.v1'];
const browserInputs = { name: 'vm-browser-inputs', setup(builder) {
  builder.onResolve({ filter: /data\/cooperation\.js$/ }, () => ({ path: 'legacy-scenario', namespace: 'vm-legacy-case' }));
  builder.onLoad({ filter: /.*/, namespace: 'vm-legacy-case' }, () => ({ contents: `export default ${JSON.stringify(scenario('enhanced'))};`, loader: 'js' }));
  builder.onResolve({ filter: /^(fs|child_process)$/ }, args => ({ path: args.path, namespace: 'unused-node' }));
  builder.onLoad({ filter: /.*/, namespace: 'unused-node' }, () => ({ contents: 'module.exports = {};', loader: 'js' }));
  builder.onResolve({ filter: /worker-source\.js$/ }, () => ({ path: 'worker-source', namespace: 'vm-worker' }));
  builder.onLoad({ filter: /.*/, namespace: 'vm-worker' }, () => ({ contents: 'export default "";', loader: 'js' }));
} };
const bundled = await build({ absWorkingDir: root, entryPoints: ['src/ui/app.js'],
  bundle: true, write: false, platform: 'browser', format: 'iife', logLevel: 'silent', plugins: [browserInputs] });
const source = bundled.outputFiles[0].text;

function planned() {
  let state = createCompetition(scenario('enhanced'));
  state = act(state, 'B', 'SOLVE');
  return act(state, 'B', 'SUBMIT_PLAN');
}

function closed() {
  let state = act(planned(), 'A', 'APPROVE', { evidence: 'E-M01' });
  state = act(state, 'B', 'RECEIVE_EVENT', { id: 'E-EVT-01' });
  state = act(state, 'B', 'SOLVE');
  state = act(state, 'B', 'SUBMIT_PLAN');
  state = dispatched('enhanced', state);
  state = act(state, 'D', 'ADVANCE_CLOCK', { evidence: `YL-CLOCK-${state.currentPlan.version}` });
  for (const pod of currentMaterials(state, 'pod')) {
    for (const row of pod.fields.orders) state = act(state, 'D', 'POD', { ...row, reference: pod.reference });
  }
  for (const receipt of currentMaterials(state, 'return')) {
    state = act(state, 'D', 'RETURN', { ...receipt.fields, reference: receipt.reference });
  }
  return act(reconcile(state), 'D', 'CLOSE');
}

function application(initial = createCompetition(scenario('enhanced')), { currentRaw = JSON.stringify(initial), legacyEntries = [] } = {}) {
  const values = new Map(legacyEntries);
  if (currentRaw !== null) values.set(KEY, currentRaw);
  const listeners = new Map(), nodes = new Map(), timers = new Set(), blobs = new Map(), exports = [];
  const workers = [], formValues = new Map();
  let failWrites = false, failReads = false, blobSequence = 0, confirmation = true;
  for (const field of initial.documents.fields) {
    for (const key of ['value', 'evidence', 'reason']) formValues.set(`${field.id}:${key}`, String(field[key] ?? ''));
    if (field.checked) formValues.set(`${field.id}:checked`, 'on');
  }

  function node(id) {
    if (!nodes.has(id)) nodes.set(id, { id, textContent: '', innerHTML: '', hidden: false, value: '',
      classList: { toggle() {} }, querySelectorAll: () => [], close() {},
      addEventListener(type, callback) { listeners.set(`${id}:${type}`, callback); } });
    return nodes.get(id);
  }
  const document = {
    getElementById: node,
    querySelector(selector) {
      if (selector === '.save-state' || selector === '.draft-state') return node(selector);
      if (selector === '[data-form="documents"]' && node('app').innerHTML.includes('data-form="documents"')) return node('documents');
      return null;
    },
    addEventListener(type, callback) {
      const callbacks = listeners.get(type) || []; callbacks.push(callback); listeners.set(type, callbacks);
    },
    createElement() { return { href: '', click() { exports.push(blobs.get(this.href)); } }; }
  };
  class Worker {
    constructor() { workers.push(this); this.terminated = false; }
    postMessage(message) { this.message = structuredClone(message); }
    terminate() { this.terminated = true; }
    deliver() { this.onmessage?.({ data: { id: this.message.id,
      result: optimize(this.message.scenario, { comparisonPlan: this.message.comparisonPlan }) } }); }
    fail() { this.onerror?.({ message: 'queued old worker failure' }); }
  }
  let lockTail = Promise.resolve(), pendingWrites = 0, nativeLockError;
  const storage = {
    getItem(key) {
      if (failReads) { const error = new Error('storage access denied'); error.name = 'SecurityError'; throw error; }
      return values.get(key) ?? null;
    },
    setItem(key, value) {
      if (failWrites) { const error = new Error('quota exhausted'); error.name = 'QuotaExceededError'; throw error; }
      values.set(key, value);
    }
  };
  const sandbox = {
    document, localStorage: storage, Worker, Blob, structuredClone, performance,
    FormData: class {
      constructor(form) { this.values = new Map(form?.values || formValues); }
      get(name) { return this.values.get(name) ?? null; }
      has(name) { return this.values.has(name); }
    },
    crypto: { randomUUID: crypto.randomUUID }, console,
    navigator: { locks: { request(key, options, callback) {
      if (nativeLockError) { const error = new Error('native locks unsupported in this origin'); error.name = nativeLockError; return Promise.reject(error); }
      pendingWrites++;
      const result = lockTail.then(() => { pendingWrites--; return callback(); });
      lockTail = result.catch(() => {}); return result;
    } } },
    URL: { createObjectURL(blob) { const url = `blob:vm-${++blobSequence}`; blobs.set(url, blob); return url; },
      revokeObjectURL(url) { blobs.delete(url); } },
    setTimeout(callback, delay) {
      const timer = setTimeout(() => { timers.delete(timer); callback(); }, delay); timers.add(timer); return timer;
    },
    clearTimeout(timer) { timers.delete(timer); clearTimeout(timer); },
    confirm: () => confirmation, location: { reload() {} }, lucide: { createIcons() {} },
    addEventListener(type, callback) { listeners.set(`window:${type}`, callback); }
  };
  sandbox.window = sandbox;
  vm.runInContext(source, vm.createContext(sandbox), { timeout: 10000 });

  return {
    initialRaw: currentRaw, workers, exports,
    snapshot: () => sandbox.TradeBridge.snapshot(), api: () => sandbox.TradeBridge,
    raw: () => storage.getItem(KEY), legacyRaw: key => storage.getItem(key),
    label: selector => node(selector).textContent, html: id => node(id).innerHTML,
    failWrites(value) { failWrites = value; }, failReads(value) { failReads = value; },
    confirm(value) { confirmation = value; },
    rejectNativeLocks(name) { nativeLockError = name; },
    holdWrites() {
      let release;
      const barrier = new Promise(resolve => { release = resolve; });
      lockTail = lockTail.then(() => barrier); return release;
    },
    waitingWrites: () => pendingWrites,
    editField(id, value) {
      const name = `${id}:value`; formValues.set(name, String(value));
      for (const callback of listeners.get('input') || []) callback({ target: { name, closest: () => node('documents') } });
    },
    replaceStorage(value) { values.set(KEY, value); listeners.get('window:storage')?.({ key: KEY }); },
    replaceLegacyStorage(key, value) { values.set(key, value); listeners.get('window:storage')?.({ key }); },
    click(action, data = {}) {
      const element = { disabled: false, dataset: { action, ...data } };
      return Promise.all((listeners.get('click') || []).map(callback => callback({ target: { closest: () => element } })));
    },
    submit(type, fields = {}, dataset = {}) {
      const form = { dataset: { form: type, ...dataset },
        values: new Map(Object.entries(fields).map(([name, value]) => [name, String(value)])), closest: () => null };
      return Promise.all((listeners.get('submit') || []).map(callback => callback({
        target: { closest: () => form }, preventDefault() {} })));
    },
    cleanup() { for (const timer of timers) clearTimeout(timer); for (const worker of workers) worker.terminate(); }
  };
}

async function settled(promise) {
  let timer;
  try { await Promise.race([promise, new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(new Error('cancelled worker did not settle promptly')), 500);
  })]); }
  finally { clearTimeout(timer); }
}

async function startSolve(app) {
  await app.click('role', { role: 'B' });
  return { pending: app.click('solve') };
}

async function showNewBatch(app) {
  await app.click('role', { role: 'A' });
  await app.click('navigate', { view: 'report' });
}

test('空存储直接进入A八单总览，只读调试API没有业务修改入口', () => {
  const app = application(undefined, { currentRaw: null });
  try {
    assert.equal(app.snapshot().scenario.id, 'enhanced');
    assert.equal(app.snapshot().scenario.orders.length, 8);
    assert.equal(app.snapshot().competition.active, true);
    assert.equal(app.snapshot().competition.profile, 'competition');
    assert.match(app.html('app'), /履约总览/);
    assert.match(app.html('app'), /data-role="A" aria-expanded="true"/);
    assert.equal(app.raw(), null);
    assert.deepEqual(Object.keys(app.api()).sort(), ['report', 'snapshot', 'version']);
    assert.equal(Object.isFrozen(app.api()), true);
    const copy = app.snapshot(); copy.scenario.orders = [];
    assert.equal(app.snapshot().scenario.orders.length, 8);
  } finally { app.cleanup(); }
});

test('正常B worker结果通过锁保存，首案29100来自当前八单', async () => {
  const app = application();
  try {
    const { pending } = await startSolve(app); app.workers[0].deliver(); await settled(pending);
    assert.equal(app.snapshot().solveResult.status, 'optimal');
    assert.equal(app.snapshot().solveResult.plans[0].costCents, 2910000);
    assert.equal(app.snapshot().audit.filter(row => row.action === 'SOLVE').length, 1);
    assert.equal(JSON.parse(app.raw()).state.solveResult.status, 'optimal');
    assert.equal(app.label('.save-state'), '业务已保存');
  } finally { app.cleanup(); }
});

test('A不能求解，已删除角色与教学action不能通过点击恢复', async () => {
  const app = application();
  try {
    await app.click('solve'); assert.equal(app.workers.length, 0);
    assert.match(app.label('toast'), /联运规划专员执行/);
    await app.click('role', { role: 'teacher' });
    assert.match(app.label('toast'), /已配置的业务岗位/);
    for (const action of ['mode', 'import', 'reset-base', 'reference-solve', 'advance-clock', 'copy-order']) {
      await app.click(action, { mode: 'teacher', id: 'E01' });
      assert.match(app.label('toast'), /不支持的界面操作/);
    }
    assert.equal(app.raw(), app.initialRaw);
    assert.equal(app.snapshot().scenario.orders.length, 8);
    assert.equal(app.snapshot().competition.active, true);
  } finally { app.cleanup(); }
});

test('A新批次取消旧worker，旧结果和错误不进入相同情境的新实例', async () => {
  const app = application();
  try {
    const { pending } = await startSolve(app); await showNewBatch(app); await app.click('new-competition');
    await settled(pending);
    assert.equal(app.workers[0].terminated, true);
    app.workers[0].deliver(); app.workers[0].fail();
    assert.equal(app.snapshot().solveResult, null);
    assert.deepEqual(app.snapshot().audit.map(row => row.action), ['RESET_COMPETITION']);
    assert.equal(JSON.parse(app.raw()).state.solveResult, null);
    assert.equal(app.snapshot().competition.active, true);
  } finally { app.cleanup(); }
});

test('新批次取消确认后保留原计划，旧worker仍可完成当前任务', async () => {
  const app = application(planned());
  try {
    const { pending } = await startSolve(app); await showNewBatch(app); app.confirm(false);
    await app.click('new-competition');
    assert.equal(app.workers[0].terminated, false);
    app.workers[0].deliver(); await settled(pending);
    assert.equal(app.snapshot().currentPlan.version, 'P1');
    assert.equal(app.snapshot().audit.some(row => row.action === 'RESET_COMPETITION'), false);
    assert.equal(app.snapshot().audit.filter(row => row.action === 'SOLVE').length, 2);
  } finally { app.cleanup(); }
});

test('已发布箱位通知取消当前worker，不把取消记成新条件失败', async () => {
  const initial = act(planned(), 'A', 'APPROVE', { evidence: 'E-M01' }), app = application(initial);
  try {
    const { pending } = await startSolve(app);
    await app.submit('competition-event', { id: 'E-EVT-01', reason: '核对本轮箱位取消通知' });
    await settled(pending); app.workers[0].deliver(); app.workers[0].fail();
    assert.equal(app.snapshot().revision, 2);
    assert.equal(app.snapshot().solveResult, null);
    assert.equal(validApproval(app.snapshot()), false);
    assert.deepEqual(app.snapshot().audit.slice(initial.audit.length).map(row => row.action), ['RECEIVE_EVENT']);
  } finally { app.cleanup(); }
});

test('quota失败保留旧存档并标记内存未保存，重试成功才显示已保存', async () => {
  const app = application();
  try {
    const { pending } = await startSolve(app); app.failWrites(true);
    app.workers[0].deliver(); await settled(pending);
    assert.equal(app.raw(), app.initialRaw);
    assert.equal(app.snapshot().solveResult.status, 'optimal');
    assert.equal(app.label('.save-state'), '业务未保存');
    assert.match(app.label('toast'), /quota/);
    app.failWrites(false); await app.click('retry-save');
    assert.equal(JSON.parse(app.raw()).state.solveResult.status, 'optimal');
    assert.equal(app.label('.save-state'), '业务已保存');
  } finally { app.cleanup(); }
});

test('新批次保存失败后仍取消旧worker，不把旧错误写进临时新任务', async () => {
  const app = application();
  try {
    const { pending } = await startSolve(app); await showNewBatch(app); app.failWrites(true);
    await app.click('new-competition'); await settled(pending); app.workers[0].fail();
    assert.equal(app.raw(), app.initialRaw);
    assert.deepEqual(app.snapshot().audit.map(row => row.action), ['RESET_COMPETITION']);
    assert.equal(app.snapshot().solveResult, null);
    assert.equal(app.label('.save-state'), '业务未保存');
  } finally { app.cleanup(); }
});

test('新批次保存失败且没有worker时，页面仍反映当前未保存内存状态', async () => {
  const app = application(planned());
  try {
    await showNewBatch(app); app.failWrites(true);
    await app.click('new-competition');
    assert.equal(app.raw(), app.initialRaw);
    assert.equal(app.snapshot().currentPlan, null);
    assert.equal(app.label('.save-state'), '业务未保存');
    assert.match(app.html('app'), /待规划/);
    assert.doesNotMatch(app.html('app'), /P1/);
  } finally { app.cleanup(); }
});

test('外页更新取消旧worker，旧失败不覆盖新存档或污染审计', async () => {
  const app = application();
  try {
    const { pending } = await startSolve(app), newer = act(planned(), 'A', 'APPROVE', { evidence: 'E-M01' });
    const raw = JSON.stringify(newer); app.replaceStorage(raw); app.workers[0].fail();
    await settled(pending);
    assert.equal(app.raw(), raw);
    assert.equal(validApproval(JSON.parse(app.raw())), true);
    assert.equal(app.snapshot().audit.length, 0);
    assert.equal(app.label('.save-state'), '存档已更新');
    await app.click('retry-save');
    assert.equal(app.raw(), raw);
  } finally { app.cleanup(); }
});

test('旧worker结果排在新批次保存之后，锁内再次拒绝旧实例结果', async () => {
  const app = application();
  try {
    const { pending } = await startSolve(app); await showNewBatch(app);
    const release = app.holdWrites(), reset = app.click('new-competition');
    app.workers[0].deliver(); await new Promise(resolve => setImmediate(resolve));
    assert.equal(app.waitingWrites(), 2);
    release(); await settled(Promise.all([pending, reset]));
    assert.equal(app.snapshot().solveResult, null);
    assert.deepEqual(app.snapshot().audit.map(row => row.action), ['RESET_COMPETITION']);
    assert.equal(JSON.parse(app.raw()).state.solveResult, null);
  } finally { app.cleanup(); }
});

test('旧worker结果排在箱位通知之后，锁内拒绝旧条件结果', async () => {
  const initial = act(planned(), 'A', 'APPROVE', { evidence: 'E-M01' }), app = application(initial);
  try {
    const { pending } = await startSolve(app), release = app.holdWrites();
    const changed = app.submit('competition-event', { id: 'E-EVT-01', reason: '接收本轮箱位通知' });
    app.workers[0].deliver(); await new Promise(resolve => setImmediate(resolve));
    assert.equal(app.waitingWrites(), 2);
    release(); await settled(Promise.all([pending, changed]));
    assert.equal(app.snapshot().revision, 2);
    assert.equal(app.snapshot().solveResult, null);
    assert.deepEqual(app.snapshot().audit.slice(initial.audit.length).map(row => row.action), ['RECEIVE_EVENT']);
    assert.equal(JSON.parse(app.raw()).state.solveResult, null);
  } finally { app.cleanup(); }
});

test('旧worker失败审计排在新批次之后，锁内丢弃旧任务错误', async () => {
  const app = application();
  try {
    const { pending } = await startSolve(app); await showNewBatch(app);
    const release = app.holdWrites(), reset = app.click('new-competition');
    app.workers[0].fail(); await new Promise(resolve => setImmediate(resolve));
    assert.equal(app.waitingWrites(), 2);
    release(); await settled(Promise.all([pending, reset]));
    assert.deepEqual(app.snapshot().audit.map(row => row.action), ['RESET_COMPETITION']);
    assert.deepEqual(JSON.parse(app.raw()).state.audit.map(row => row.action), ['RESET_COMPETITION']);
  } finally { app.cleanup(); }
});

test('C草稿保存失败仍可导出最新修订，不污染业务原值或授予复核', async () => {
  const app = application(planned());
  try {
    await app.click('role', { role: 'C' });
    app.failWrites(true); app.editField('order:E03:count', '4'); await app.click('scan-documents');
    assert.equal(app.raw(), app.initialRaw);
    assert.equal(app.label('.save-state'), '业务已保存');
    assert.equal(app.label('.draft-state'), '草稿待保存，未提交');
    await app.click('export-draft');
    const exported = JSON.parse(await app.exports[0].text());
    assert.equal(exported.type, 'tradebridge.document-draft');
    assert.equal(exported.reviewStatus, 'unsubmitted');
    assert.equal(exported.fields.find(field => field.id === 'order:E03:count').value, '4');
    assert.equal(app.snapshot().documents.fields.find(field => field.id === 'order:E03:count').value, 5);
    assert.equal(validDocumentReview(app.snapshot()), false);
    assert.equal(app.raw(), app.initialRaw);
  } finally { app.cleanup(); }
});

test('C换岗时保存草稿，刷新恢复草稿但不恢复已提交复核权限', async () => {
  const initial = planned(), app = application(initial);
  let restored;
  try {
    await app.click('role', { role: 'C' });
    app.editField('order:E03:count', '4'); await app.click('role', { role: 'D' });
    const raw = app.raw(), envelope = JSON.parse(raw);
    assert.equal(envelope.draft.fields.find(field => field.id === 'order:E03:count').value, '4');
    assert.equal(envelope.state.documents.fields.find(field => field.id === 'order:E03:count').value, 5);
    assert.equal(envelope.state.documents.review, null);
    restored = application(initial, { currentRaw: raw });
    await restored.click('role', { role: 'C' });
    assert.match(restored.html('app'), /name="order:E03:count:value" value="4"/);
    assert.match(restored.html('app'), /草稿已保存，未提交/);
    assert.equal(validDocumentReview(restored.snapshot()), false);
    assert.equal(restored.raw(), raw);
  } finally { app.cleanup(); restored?.cleanup(); }
});

test('A确认新批次清除C旧草稿和已批准计划，并生成独立业务实例', async () => {
  const initial = act(planned(), 'A', 'APPROVE', { evidence: 'E-M01' }), app = application(initial);
  try {
    await app.click('role', { role: 'C' });
    app.editField('order:E03:count', '4'); await app.click('role', { role: 'D' });
    const before = JSON.parse(app.raw());
    assert.notEqual(before.draft, null);
    assert.equal(validApproval(before.state), true);
    await showNewBatch(app); await app.click('new-competition');
    const after = JSON.parse(app.raw());
    assert.notEqual(after.instanceId, before.instanceId);
    assert.equal(after.draft, null);
    assert.equal(after.state.currentPlan, null);
    assert.deepEqual(after.state.approvals, []);
    assert.equal(after.state.documents.review, null);
    assert.deepEqual(after.state.audit.map(row => row.action), ['RESET_COMPETITION']);
    assert.equal(after.state.competition.active, true);
  } finally { app.cleanup(); }
});

test('原生锁不可用时明确单页降级，quota失败不是原生锁降级', async () => {
  const app = application();
  try {
    app.rejectNativeLocks('NotSupportedError');
    const { pending } = await startSolve(app); app.workers[0].deliver(); await settled(pending);
    assert.equal(JSON.parse(app.raw()).state.solveResult.status, 'optimal');
    assert.match(app.html('storage-notice'), /单页.*NotSupportedError/);
    app.failWrites(true); await app.click('retry-save');
    assert.equal(app.label('.save-state'), '业务未保存');
    assert.match(app.html('storage-notice'), /quota exhausted/);
  } finally { app.cleanup(); }
});

test('存储读取失败不伪报已保存，不把权限错误当成写入锁降级', async () => {
  const app = application();
  try {
    app.failReads(true); await app.click('retry-save');
    assert.equal(app.label('.save-state'), '业务未保存');
    assert.match(app.html('storage-notice'), /storage access denied/);
    assert.doesNotMatch(app.html('storage-notice'), /单页/);
    app.failReads(false); assert.equal(app.raw(), app.initialRaw);
    await app.click('retry-save');
    assert.equal(app.html('storage-notice'), '');
    assert.equal(app.label('.save-state'), '业务已保存');
  } finally { app.cleanup(); }
});

test('单证草稿备份放入比赛键不会被当作业务存档或赋予权限', async () => {
  const raw = JSON.stringify({ type: 'tradebridge.document-draft', schemaVersion: 1,
    reviewStatus: 'unsubmitted', fields: [] }), app = application(undefined, { currentRaw: raw });
  try {
    await app.click('retry-save');
    assert.equal(app.raw(), raw);
    assert.equal(app.snapshot().currentPlan, null);
    assert.equal(app.snapshot().documents.review, null);
    assert.match(app.label('toast'), /原存档未成功载入/);
  } finally { app.cleanup(); }
});

test('旧练习键不继承阶段或姓名，首次比赛保存不改任何旧值', async () => {
  const old = act(reconciled(), 'D', 'CLOSE'); old.appVersion = '1.2.1';
  const legacy = JSON.stringify(old), entries = LEGACY_KEYS.map(key => [key, legacy]);
  const app = application(undefined, { currentRaw: null, legacyEntries: entries });
  try {
    assert.equal(app.snapshot().scenario.id, 'enhanced');
    assert.equal(app.snapshot().currentPlan, null);
    assert.equal(app.snapshot().closed, false);
    assert.deepEqual(app.snapshot().competition.participants, { A: '', B: '', C: '', D: '' });
    assert.equal(app.raw(), null);
    await app.click('retry-save');
    assert.equal(JSON.parse(app.raw()).state.scenario.id, 'enhanced');
    for (const key of LEGACY_KEYS) assert.equal(app.legacyRaw(key), legacy);
  } finally { app.cleanup(); }
});

test('旧客户端写旧练习键不覆盖比赛键，刷新仍保留当前批准', async () => {
  const initial = act(planned(), 'A', 'APPROVE', { evidence: 'E-M01' }), app = application(initial);
  let restored;
  try {
    await app.click('retry-save'); const saved = app.raw(), legacy = JSON.stringify(createTraining(scenario('base')));
    for (const key of LEGACY_KEYS) app.replaceLegacyStorage(key, legacy);
    assert.equal(app.raw(), saved);
    assert.equal(validApproval(app.snapshot()), true);
    assert.equal(app.label('.save-state'), '业务已保存');
    restored = application(initial, { currentRaw: saved, legacyEntries: LEGACY_KEYS.map(key => [key, legacy]) });
    assert.equal(restored.snapshot().scenario.id, 'enhanced');
    assert.equal(validApproval(restored.snapshot()), true);
    for (const key of LEGACY_KEYS) assert.equal(restored.legacyRaw(key), legacy);
  } finally { app.cleanup(); restored?.cleanup(); }
});

test('比赛键损坏时不回退旧练习数据，也不能用新批次或重试覆盖坏原值', async () => {
  const legacy = JSON.stringify(act(reconciled(), 'D', 'CLOSE'));
  const app = application(undefined, { currentRaw: '{invalid', legacyEntries: LEGACY_KEYS.map(key => [key, legacy]) });
  try {
    await showNewBatch(app); await app.click('new-competition'); await app.click('retry-save');
    assert.equal(app.raw(), '{invalid');
    for (const key of LEGACY_KEYS) assert.equal(app.legacyRaw(key), legacy);
    assert.equal(app.snapshot().currentPlan, null);
    assert.equal(app.label('.save-state'), '业务未保存');
    assert.match(app.label('toast'), /原存档未成功载入/);
  } finally { app.cleanup(); }
});

test('比赛键拒绝旧教学结构、关闭比赛、错版本或错八单数据', async () => {
  const invalidStates = [createTraining(scenario('base')), createTraining(scenario('enhanced')),
    { ...createCompetition(scenario('enhanced')), appVersion: '1.2.1' },
    { ...createCompetition(scenario('enhanced')), competition: { profile: 'competition', active: false } }];
  for (const state of invalidStates) {
    const raw = JSON.stringify(state), app = application(undefined, { currentRaw: raw });
    try {
      await app.click('retry-save');
      assert.equal(app.raw(), raw);
      assert.equal(app.snapshot().currentPlan, null);
      assert.equal(app.snapshot().competition.profile, 'competition');
      assert.match(app.label('toast'), /原存档未成功载入/);
    } finally { app.cleanup(); }
  }
});

test('全部岗位和页面不再渲染教师、练习、导入、任改、时钟或参考求解控件', () => {
  const states = [createCompetition(scenario('enhanced')), planned(), closed()];
  const viewCases = pages.flatMap(([view]) => (view === 'fulfillment' ? ['loading', 'receipts'] : ['loading'])
    .map(tab => [view, tab]));
  const removedActions = ['teacher-mode', 'mode-toggle', 'mode', 'import', 'reset-base', 'reset-enhanced',
    'edit-order', 'new-order', 'copy-order', 'delete-order', 'edit-service', 'edit-container',
    'reference-solve', 'export-scenario', 'clock-dialog', 'advance-clock', 'end-competition'];
  for (const state of states) {
    for (const role of ['A', 'B', 'C', 'D']) {
      for (const [view, fulfillmentTab] of viewCases) {
        if (!canView(role, view)) continue;
        const html = shell(state, { view, role, dataTab: 'orders', materialKind: 'order',
          documentGroup: 'historical', fulfillmentTab, selectedPlan: 0, saved: true });
        for (const action of removedActions) assert(!html.includes(`data-action="${action}"`), `${role}/${view}: ${action}`);
        assert(!html.includes('data-role="teacher"'));
        assert(!html.includes('data-view="teacher"'));
        assert(!html.includes('data-form="event"'));
        assert(!html.includes('data-form="receipt-revision"'));
        assert(!html.includes('data-form="competition-start"'));
      }
    }
  }
});

test('点击岗位进入自己的主页，只展开自己的菜单和批次共用入口', async () => {
  const app = application(planned());
  const menus = {
    A: ['coordination', 'finance', 'late'],
    B: ['optimization', 'orders', 'exceptions'],
    C: ['documents', 'finance'],
    D: ['fulfillment', 'finance']
  };
  try {
    for (const [role, views] of Object.entries(menus)) {
      await app.click('role', { role });
      const html = app.html('app');
      assert.equal([...html.matchAll(/aria-expanded="true"/g)].length, 1);
      assert.match(html, new RegExp(`data-role="${role}" aria-expanded="true"`));
      const nav = html.split('<nav ')[1].split('</nav>')[0];
      assert.deepEqual([...nav.matchAll(/data-action="navigate" data-view="([^"]+)"/g)].map(m => m[1]),
        [...views, 'overview', 'materials', 'report']);
      assert.match(html, new RegExp(`data-view="${views[0]}" aria-current="page"`));
      assert.doesNotMatch(html.split('<header')[1].split('</header>')[0], /data-action="role"/);
    }
    const dPage = app.html('app');
    await app.click('navigate', { view: 'documents' });
    assert.equal(app.html('app'), dPage);
    assert.match(app.label('toast'), /当前岗位不可打开/);
    await app.click('navigate', { view: 'report' });
    assert.doesNotMatch(app.html('app'), /data-action="new-competition"/);
  } finally { app.cleanup(); }
});

test('共享费用链按岗位渲染表单，不出现其他岗位的禁用表单', () => {
  const state = closed();
  const expected = {
    A: ['initial-invoice-check', 'actual-approval'],
    C: ['dispute', 'payable-review'],
    D: ['invoice', 'ledger']
  };
  for (const [role, forms] of Object.entries(expected)) {
    const html = shell(state, { view: 'finance', role, saved: true });
    assert.deepEqual([...html.matchAll(/data-form="([^"]+)"/g)].map(m => m[1]), forms);
    assert.equal(html.includes('data-action="fee-review"'), role === 'C');
    assert.equal(html.includes('data-action="close"'), role === 'D');
    assert.match(html, /费用交接/);
  }
});

test('迟到签收留在D作为交接状态，客户回函核验只在A操作', () => {
  let state = reconciled();
  const old = state.execution.pods.L01;
  const at = '2026-11-14T10:00:00+03:00', reference = 'POD-L01-LATE';
  state = act(state, 'teacher', 'ISSUE_RECEIPT', { kind: 'pod', orderId: 'L01', originalReference: old.reference, reference, at });
  state = act(state, 'D', 'POD', { ...old, reference, deliveredAt: at });
  const delivery = shell(state, { view: 'fulfillment', role: 'D', fulfillmentTab: 'receipts', saved: true });
  assert.match(delivery, /L01 · 待跨境商务主管核验客户迟到回函/);
  assert.doesNotMatch(delivery, /data-form="accept-late"/);
  const commercial = shell(state, { view: 'late', role: 'A', saved: true });
  assert.match(commercial, /data-form="accept-late" data-id="L01"/);
});

test('订单、承运资源与箱型页面只读，不残留输入编辑或提交表单', () => {
  for (const dataTab of ['orders', 'resources', 'containers']) {
    const html = shell(planned(), { view: 'orders', role: 'B', dataTab, saved: true });
    assert.doesNotMatch(html, /<(?:input|textarea|select)\b/);
    assert.doesNotMatch(html, /data-form=/);
    assert.match(html, /<table/);
  }
});

test('四岗操作台可一键切入只读监控大屏并返回原岗页面', () => {
  const s = closed();
  const normal = shell(s, { view: 'coordination', role: 'A', saved: true, shared: true });
  assert.match(normal, /data-action="open-board"/);
  const overlay = shell(s, { view: 'coordination', role: 'A', boardOverlay: true, saved: true, shared: true });
  assert.match(overlay, /board-shell/);
  assert.match(overlay, /data-action="close-board"/);
  assert.match(overlay, /返回 COM · 商务主管/);
  assert.doesNotMatch(overlay, /<form\b/);
  const dedicated = shell(s, { view: 'board', role: 'BOARD', saved: true, shared: true });
  assert.match(dedicated, /LIVE MONITOR · 实时态势/);
  assert.doesNotMatch(dedicated, /data-action="close-board"/);
});
