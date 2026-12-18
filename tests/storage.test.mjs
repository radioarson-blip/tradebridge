import test from 'node:test';
import assert from 'node:assert/strict';
import { createLocalStore, StorageConflictError, StorageDataError } from '../src/ui/storage.js';
import { createTraining, validApproval, validDocumentReview } from '../src/core/workflow.js';
import { validateScenario } from '../src/core/validation.js';
import { scenario, planned, act, documents } from './fixtures.mjs';

const KEY = 'tradebridge.training.v1.2';
function memoryStorage(initial = null) {
  const data = new Map(initial === null ? [] : [[KEY, initial]]);
  return { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
}
function client(storage, prefix = 'write') {
  let sequence = 0;
  return createLocalStore(storage, KEY, { newToken: () => `${prefix}-${++sequence}`,
    validateState: state => validateScenario(state.scenario, { allowIncomplete: true }) });
}
function initial() { return createTraining(scenario('base')); }
function draftFor(state) {
  return state.documents.fields.map(field => ({ ...structuredClone(field), reason: '核对草稿',
    evidence: 'M04', checked: true }));
}

test('读取legacy业务存档不重写原值，也不撤销原浏览器有效批准与复核', () => {
  const state = documents(act(planned(), 'A', 'APPROVE', { evidence: 'M01' }));
  const raw = JSON.stringify(state, null, 2), storage = memoryStorage(raw), store = client(storage);
  const loaded = store.load();
  assert.deepEqual(loaded.state, state);
  assert.equal(validApproval(loaded.state), true);
  assert.equal(validDocumentReview(loaded.state), true);
  assert.equal(storage.getItem(KEY), raw);
  assert.equal(loaded.token, `legacy:${raw}`);
  assert.equal(loaded.draft, null);
  const saved = store.save({ state: loaded.state });
  assert.equal(validApproval(saved.state), true);
  assert.equal(validDocumentReview(saved.state), true);
  assert.equal(JSON.parse(storage.getItem(KEY)).storageVersion, 1);
});

test('保存空存储与C草稿后可刷新恢复，但草稿不成为业务单证复核', () => {
  const state = planned(), storage = memoryStorage(), store = client(storage);
  assert.equal(store.load().state, null);
  const draft = draftFor(state);
  draft[0].value = '草稿测试值';
  const saved = store.save({ state, draft });
  assert.equal(saved.draftDiscarded, false);
  const envelope = JSON.parse(storage.getItem(KEY));
  assert.equal(envelope.draft.binding.token, saved.token);
  assert.equal(envelope.draft.binding.instanceId, saved.instanceId);
  assert.deepEqual(envelope.draft.binding.fieldIds, state.documents.fields.map(field => field.id));
  const restored = client(storage, 'second').load();
  assert.deepEqual(restored.draft, draft);
  assert.deepEqual(restored.state.documents, state.documents);
  assert.equal(restored.state.documents.review, null);
  assert.equal(validDocumentReview(restored.state), false);
});

test('同一P/D/revision的业务写入也生成不同token，旧页面不能覆盖', () => {
  const storage = memoryStorage(), first = client(storage, 'first'), second = client(storage, 'second');
  first.load(); first.save({ state: initial() });
  const a = first.load(), b = second.load();
  const next = structuredClone(a.state); next.audit.push({ action: 'NOTICE' });
  const updated = first.save({ state: next });
  assert.notEqual(updated.token, a.token);
  assert.equal(updated.state.revision, b.state.revision);
  const raw = storage.getItem(KEY);
  assert.equal(second.isCurrent(), false);
  assert.throws(() => second.save({ state: b.state }), StorageConflictError);
  assert.equal(storage.getItem(KEY), raw);
  const reloaded = second.load();
  assert.equal(second.isCurrent(), true);
  assert.deepEqual(reloaded.state.audit, next.audit);
});

test('两个页面同时读取空槽时，首个保存后拒绝另一页旧写入', () => {
  const storage = memoryStorage(), first = client(storage, 'a'), second = client(storage, 'b');
  first.load(); second.load(); first.save({ state: initial() });
  assert.throws(() => second.save({ state: initial() }), StorageConflictError);
});

test('P/D/revision或审核对象变化不把旧草稿绑定到新业务对象', () => {
  for (const change of [
    state => { state.revision++; },
    state => { state.currentPlan.version = 'P2'; },
    state => { state.documents.version++; },
    state => { state.documents.fields[0].id = 'new:field'; }
  ]) {
    const state = planned(), storage = memoryStorage(), store = client(storage);
    store.load(); const saved = store.save({ state, draft: draftFor(state) });
    const next = structuredClone(saved.state); change(next);
    const result = store.save({ state: next, draft: saved.draft });
    assert.equal(result.draft, null);
    assert.equal(result.draftDiscarded, true);
    assert.equal(client(storage).load().draft, null);
  }
});

test('业务变化不改审核scope时保留C草稿，并绑定本次新写入token', () => {
  const state = planned(), storage = memoryStorage(), store = client(storage);
  store.load(); const first = store.save({ state, draft: draftFor(state) });
  const next = structuredClone(first.state); next.audit.push({ action: 'LOADING' });
  const second = store.save({ state: next, draft: first.draft });
  assert.deepEqual(second.draft, first.draft);
  assert.notEqual(second.token, first.token);
  assert.equal(second.instanceId, first.instanceId);
  assert.equal(JSON.parse(storage.getItem(KEY)).draft.binding.token, second.token);
});

test('新任务或导入即使P/D/revision相同，也使用新instance并清除旧草稿', () => {
  const state = planned(), storage = memoryStorage(), store = client(storage);
  store.load(); const first = store.save({ state, draft: draftFor(state) });
  const second = store.save({ state: structuredClone(state), draft: first.draft, newInstance: true });
  assert.notEqual(second.instanceId, first.instanceId);
  assert.equal(second.draft, null);
  assert.equal(second.draftDiscarded, true);
});

test('存储封套里错token/业务实例/P/D/revision/对象的草稿不恢复', () => {
  const storage = memoryStorage(), store = client(storage), state = planned();
  store.load(); store.save({ state, draft: draftFor(state) });
  const original = JSON.parse(storage.getItem(KEY));
  for (const patch of [
    { token: 'another-write' }, { instanceId: 'another-instance' }, { planVersion: 'P99' },
    { documentVersion: 'D99' }, { revision: 99 }, { fieldIds: ['another-field'] }
  ]) {
    const envelope = structuredClone(original); Object.assign(envelope.draft.binding, patch);
    const raw = JSON.stringify(envelope); storage.setItem(KEY, raw);
    const loaded = client(storage).load();
    assert.equal(loaded.draft, null);
    assert.equal(loaded.draftDiscarded, true);
    assert.deepEqual(loaded.state, state);
    assert.equal(storage.getItem(KEY), raw);
  }
});

test('草稿原稿不可反写，伪造的review字段不会注入业务state', () => {
  const state = planned(), storage = memoryStorage(), store = client(storage);
  store.load(); const draft = draftFor(state);
  draft[0].original = '伪造原稿'; draft[0].review = { status: 'valid' };
  const saved = store.save({ state, draft });
  assert.equal(saved.draft[0].original, state.documents.fields[0].original);
  assert.equal('review' in saved.draft[0], false);
  assert.deepEqual(saved.state.documents, state.documents);
});

test('配额失败保留原值与客户端写入基准，内存可导出或重试', () => {
  const storage = memoryStorage(), store = client(storage), state = initial();
  store.load(); const first = store.save({ state }), raw = storage.getItem(KEY);
  const nativeSet = storage.setItem, quota = Object.assign(new Error('storage full'), { name: 'QuotaExceededError' });
  storage.setItem = () => { throw quota; };
  const next = structuredClone(state); next.audit.push({ action: 'UNSAVED' });
  assert.throws(() => store.save({ state: next }), error => error === quota);
  assert.equal(storage.getItem(KEY), raw);
  assert.equal(store.isCurrent(), true);
  assert.equal(next.audit.length, 1);
  storage.setItem = nativeSet;
  const saved = store.save({ state: next });
  assert.notEqual(saved.token, first.token);
  assert.deepEqual(saved.state.audit, next.audit);
});

test('坏JSON、坏存档结构和坏scenario均保持原值且禁止临时任务覆盖', () => {
  const invalidScenario = initial(); invalidScenario.scenario.orders = [];
  for (const raw of ['{broken', 'null', JSON.stringify({ schemaVersion: 2 }), JSON.stringify(invalidScenario)]) {
    const storage = memoryStorage(raw), store = client(storage);
    assert.throws(() => store.load());
    assert.equal(store.isCurrent(), false);
    assert.throws(() => store.save({ state: initial() }), StorageDataError);
    assert.equal(storage.getItem(KEY), raw);
  }
});

test('无法读取存档和循环对象序列化错误明确上抛，不写伪成功', () => {
  const denial = new Error('storage denied');
  const denied = createLocalStore({ getItem() { throw denial; }, setItem() { assert.fail(); } }, KEY);
  assert.throws(() => denied.load(), error => error === denial);
  const storage = memoryStorage(), store = client(storage), state = initial();
  store.load(); state.circular = state;
  assert.throws(() => store.save({ state }), TypeError);
  assert.equal(storage.getItem(KEY), null);
});

test('准备保存期间检测到外部写入时拒绝提交，不覆盖新值', () => {
  const storage = memoryStorage(), original = JSON.stringify(initial()), replacement = JSON.stringify({ ...initial(), audit: [{ action: 'EXTERNAL' }] });
  storage.setItem(KEY, original);
  let mutate = false, token = 0;
  const store = createLocalStore(storage, KEY, { newToken: () => {
    if (mutate) storage.setItem(KEY, replacement);
    return `token-${++token}`;
  } });
  store.load(); mutate = true;
  assert.throws(() => store.save({ state: initial() }), StorageConflictError);
  assert.equal(storage.getItem(KEY), replacement);
});

test('写入后被另一页面覆盖时报告冲突，不回滚覆盖对方存档', () => {
  const storage = memoryStorage(), store = client(storage);
  store.load(); store.save({ state: initial() });
  const nativeSet = storage.setItem;
  const replacement = JSON.stringify({ ...initial(), audit: [{ action: 'EXTERNAL' }] });
  storage.setItem = (key, value) => { nativeSet(key, value); nativeSet(key, replacement); };
  assert.throws(() => store.save({ state: initial() }), StorageConflictError);
  assert.equal(storage.getItem(KEY), replacement);
  assert.equal(store.isCurrent(), false);
});

test('已经载入后读到坏存档也撤销客户端覆盖权限', () => {
  const storage = memoryStorage(), store = client(storage);
  store.load(); store.save({ state: initial() });
  storage.setItem(KEY, '{broken');
  assert.throws(() => store.load(), StorageDataError);
  assert.equal(store.isCurrent(), false);
  assert.throws(() => store.save({ state: initial() }), StorageDataError);
  assert.equal(storage.getItem(KEY), '{broken');
});
