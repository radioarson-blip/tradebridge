import test from 'node:test';
import assert from 'node:assert/strict';
import { sharedClient } from '../src/ui/shared-client.js';

function envelope(batchId, version) {
  return { token: 'test-token', batchId, version, state: { competition: { instanceId: batchId }, revision: 1,
    planStale: false, documents: { version: 1, fields: [] }, cooperation: {}, finance: {}, approvals: [], execution: {} } };
}
for (const reset of [false, true]) test(reset ? '新建批次后忽略旧批次在途读取' : '写入完成后忽略更旧的在途读取，不回滚表单', async () => {
  const originalFetch = globalThis.fetch, originalTimer = globalThis.setInterval;
  let poll, resolvePending, stateRequests = 0;
  const updates = [];
  globalThis.setInterval = callback => { poll = callback; return 1; };
  const response = value => ({ ok: true, json: async () => value });
  globalThis.fetch = async (url, options = {}) => {
    if (url.startsWith('/api/session')) return response(envelope('old-batch', 1));
    if (url === '/api/action') return response(envelope(reset ? 'new-batch' : 'old-batch', reset ? 0 : 2));
    if (url === '/api/state') {
      if (++stateRequests === 1) return new Promise(r => { resolvePending = r; });
      return response(envelope('old-batch', 1));
    }
    throw new Error(`Unexpected ${url} ${options.method}`);
  };
  try {
    const client = sharedClient('A', value => updates.push(value), error => { throw error; }, () => false);
    await client.connect();
    const delayed = poll();
    await client.submit({ type: reset ? 'RESET_COMPETITION' : 'RECORD_RESOURCE_USE' });
    resolvePending(response(envelope('old-batch', reset ? 3 : 1)));
    await delayed;
    assert.deepEqual(updates, []);
  } finally { globalThis.fetch = originalFetch; globalThis.setInterval = originalTimer; }
});

test('服务重启返回401时自动重建会话并恢复同步与提交', async () => {
  const originalFetch = globalThis.fetch, originalTimer = globalThis.setInterval;
  let poll, sessionCount = 0, stateExpiredOnce = false, actionExpiredOnce = false, reconnected = 0;
  const updates = [];
  globalThis.setInterval = callback => { poll = callback; return 1; };
  const ok = value => ({ ok: true, status: 200, json: async () => value });
  const unauth = () => ({ ok: false, status: 401, json: async () => ({ error: '岗位会话无效' }) });
  globalThis.fetch = async (url) => {
    if (url.startsWith('/api/session')) {
      sessionCount++;
      return ok({ ...envelope('b1', sessionCount === 1 ? 1 : 2), token: `tok-${sessionCount}` });
    }
    if (url === '/api/state') {
      if (!stateExpiredOnce) { stateExpiredOnce = true; return unauth(); }
      return ok(envelope('b1', 2));
    }
    if (url === '/api/action') {
      if (!actionExpiredOnce) { actionExpiredOnce = true; return unauth(); }
      return ok(envelope('b1', 3));
    }
    throw new Error(`Unexpected ${url}`);
  };
  try {
    const client = sharedClient('A', v => updates.push(v), e => { throw e; }, () => false, () => { reconnected++; });
    await client.connect();
    await poll();
    assert.equal(sessionCount, 2);
    assert.equal(updates.length, 1);
    assert.equal(reconnected, 1);
    const res = await client.submit({ type: 'RECORD_RESOURCE_USE' });
    assert.equal(res.version, 3);
    assert.equal(sessionCount, 3);
    assert.equal(reconnected, 2);
  } finally { globalThis.fetch = originalFetch; globalThis.setInterval = originalTimer; }
});

test('总控恢复不受旧页面业务依据限制，重连同批次后可一次恢复', async () => {
  const originalFetch = globalThis.fetch, originalTimer = globalThis.setInterval;
  let sessionCount = 0, restoreCount = 0;
  globalThis.setInterval = () => 1;
  const ok = value => ({ ok: true, json: async () => value });
  globalThis.fetch = async (url, options = {}) => {
    if (url.startsWith('/api/session')) return ok(envelope('kept-batch', ++sessionCount === 1 ? 1000 : 1200));
    if (url === '/api/restore-standard') {
      assert.deepEqual(JSON.parse(options.body), { batchId: 'kept-batch' });
      if (++restoreCount === 1) return { ok: false, status: 401, json: async () => ({ error: '会话过期' }) };
      return ok(envelope('kept-batch', 1300));
    }
    throw new Error(`Unexpected ${url}`);
  };
  try {
    const client = sharedClient('BOARD', () => {}, e => { throw e; }, () => false);
    await client.connect();
    assert.equal((await client.restoreStandard()).version, 1300);
    assert.equal(restoreCount, 2);
    assert.equal(sessionCount, 2);
  } finally { globalThis.fetch = originalFetch; globalThis.setInterval = originalTimer; }
});

test('总控恢复期间服务切换批次时不覆盖新批次，且更新本地批次号，撤回接口同样支持重连', async () => {
  const originalFetch = globalThis.fetch, originalTimer = globalThis.setInterval;
  let sessionCount = 0, restoreCount = 0, undoCount = 0;
  globalThis.setInterval = () => 1;
  globalThis.fetch = async (url, options = {}) => {
    if (url.startsWith('/api/session')) return { ok: true, json: async () => envelope(++sessionCount === 1 ? 'old' : 'new', sessionCount * 10) };
    if (url === '/api/restore-standard') {
      restoreCount++;
      if (restoreCount === 1) return { ok: false, status: 401, json: async () => ({ error: '会话过期' }) };
      assert.deepEqual(JSON.parse(options.body), { batchId: 'new' });
      return { ok: true, json: async () => envelope('new', 30) };
    }
    if (url === '/api/undo-restore') {
      assert.deepEqual(JSON.parse(options.body), { batchId: 'new' });
      if (++undoCount === 1) return { ok: false, status: 401, json: async () => ({ error: '会话过期' }) };
      return { ok: true, json: async () => envelope('new', 40) };
    }
    throw new Error(`Unexpected ${url}`);
  };
  try {
    const client = sharedClient('BOARD', () => {}, e => { throw e; }, () => false);
    await client.connect();
    await assert.rejects(client.restoreStandard(), /批次已切换/);
    assert.equal(restoreCount, 1);
    assert.equal((await client.restoreStandard()).version, 30);
    assert.equal((await client.undoRestore()).version, 40);
    assert.equal(undoCount, 2);
  } finally { globalThis.fetch = originalFetch; globalThis.setInterval = originalTimer; }
});

test('单次偶发网络抖动静默容错不误报断线，连续失败后恢复才触发重连回调', async () => {
  const originalFetch = globalThis.fetch, originalTimer = globalThis.setInterval;
  let poll, stateCalls = 0, errors = 0, reconnected = 0;
  globalThis.setInterval = callback => { poll = callback; return 1; };
  const ok = value => ({ ok: true, status: 200, json: async () => value });
  globalThis.fetch = async url => {
    if (url.startsWith('/api/session')) return ok(envelope('b1', 5));
    if (url === '/api/state') {
      stateCalls++;
      if (stateCalls === 1) throw new TypeError('Failed to fetch');
      if (stateCalls === 2) return ok(envelope('b1', 5));
      if (stateCalls === 3 || stateCalls === 4) throw new TypeError('Failed to fetch');
      return ok(envelope('b1', 5));
    }
    throw new Error(`Unexpected ${url}`);
  };
  try {
    const client = sharedClient('C', () => {}, () => { errors++; }, () => false, () => { reconnected++; });
    await client.connect();
    await poll(); // 第 1 次偶发丢包：静默容忍
    await poll(); // 立刻恢复：不弹重连
    assert.equal(errors, 0);
    assert.equal(reconnected, 0);
    await poll(); // 连续第 1 次失败
    assert.equal(errors, 0);
    await poll(); // 连续第 2 次失败：判定断线
    assert.equal(errors, 1);
    await poll(); // 真断线恢复：触发一次 onReconnect
    assert.equal(reconnected, 1);
  } finally { globalThis.fetch = originalFetch; globalThis.setInterval = originalTimer; }
});

test('轮询上一拍未返回时不并发叠加，且同版本401重连不重复触发状态覆盖', async () => {
  const originalFetch = globalThis.fetch, originalTimer = globalThis.setInterval;
  let poll, resolveSlow, stateCalls = 0, updates = 0, reconnected = 0;
  globalThis.setInterval = callback => { poll = callback; return 1; };
  const ok = value => ({ ok: true, status: 200, json: async () => value });
  globalThis.fetch = async url => {
    if (url.startsWith('/api/session')) return ok(envelope('b1', 7));
    if (url === '/api/state') {
      stateCalls++;
      if (stateCalls === 1) return new Promise(r => { resolveSlow = r; });
      return { ok: false, status: 401, json: async () => ({ error: '会话失效' }) };
    }
    throw new Error(`Unexpected ${url}`);
  };
  try {
    const client = sharedClient('C', () => { updates++; }, e => { throw e; }, () => false, () => { reconnected++; });
    await client.connect();
    const p1 = poll();
    await poll(); // 仍在途，应跳过
    assert.equal(stateCalls, 1);
    resolveSlow(ok(envelope('b1', 7)));
    await p1;
    await poll(); // 401 重连回同版本 7：只触发 onReconnect，不触发无意义 onUpdate
    assert.equal(reconnected, 1);
    assert.equal(updates, 0);
  } finally { globalThis.fetch = originalFetch; globalThis.setInterval = originalTimer; }
});
