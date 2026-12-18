export class StorageConflictError extends Error {
  constructor(message = '本地存档已被另一页面更新；请先导出内存记录，再重新载入最新存档') {
    super(message);
    this.name = 'StorageConflictError';
  }
}

export class StorageDataError extends Error {
  constructor(message, cause) {
    super(message);
    this.name = 'StorageDataError';
    if (cause) this.cause = cause;
  }
}

let tokenSequence = 0;
function defaultToken() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${++tokenSequence}`;
}

function record(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }
function requireData(condition, message) { if (!condition) throw new StorageDataError(message); }

function validateShape(state) {
  requireData(record(state) && state.schemaVersion === 2 && record(state.scenario) &&
    typeof state.scenario.id === 'string' && Array.isArray(state.audit) && record(state.execution) &&
    record(state.finance) && record(state.documents) && Array.isArray(state.documents.fields) &&
    Array.isArray(state.packetHistory), '业务存档结构无效，原值未覆盖');
  requireData(Number.isSafeInteger(state.revision) && state.revision >= 1 &&
    Number.isSafeInteger(state.documents.version) && state.documents.version >= 1,
  '业务存档版本无效，原值未覆盖');
  const ids = state.documents.fields.map(field => field?.id);
  requireData(ids.every(id => typeof id === 'string' && id.length > 0) && new Set(ids).size === ids.length,
    '业务单证对象无效，原值未覆盖');
}

function documentScope(state) {
  return { scenarioId: state.scenario.id, planVersion: state.currentPlan?.version ?? null,
    documentVersion: `D${state.documents.version}`, revision: state.revision,
    fieldIds: state.documents.fields.map(field => field.id) };
}

function sameScope(left, right) {
  return left.scenarioId === right.scenarioId && left.planVersion === right.planVersion &&
    left.documentVersion === right.documentVersion && left.revision === right.revision &&
    Array.isArray(left.fieldIds) && left.fieldIds.length === right.fieldIds.length &&
    left.fieldIds.every((id, index) => id === right.fieldIds[index]);
}

function draftFields(fields, state) {
  requireData(Array.isArray(fields) && fields.length === state.documents.fields.length,
    '单证草稿未覆盖当前审核对象');
  const byId = new Map(fields.map(field => [field?.id, field]));
  requireData(byId.size === fields.length, '单证草稿对象重复');
  return state.documents.fields.map(original => {
    const field = byId.get(original.id);
    requireData(record(field) && (typeof field.value === 'string' ||
      (typeof field.value === 'number' && Number.isFinite(field.value))) &&
      typeof field.evidence === 'string' && typeof field.reason === 'string' &&
      typeof field.checked === 'boolean', '单证草稿字段结构无效');
    return { id: original.id, original: original.original, value: field.value,
      evidence: field.evidence, reason: field.reason, checked: field.checked };
  });
}

// localStorage has no cross-window transaction: these checks detect observed conflicts,
// but the supported workflow remains one business tab, with explicit reload on conflict.
export function createLocalStore(storage, key, { newToken = defaultToken, validateState = () => {} } = {}) {
  let loaded = false, lastRaw, lastSnapshot, lastScope;

  function validate(state) { validateShape(state); validateState(state); }

  function decode(raw) {
    if (raw === null) return { state: null, draft: null, token: null, instanceId: null, draftDiscarded: false };
    let value;
    try { value = JSON.parse(raw); }
    catch (error) { throw new StorageDataError(`本地存档JSON无法解析：${error.message}；原值未覆盖`, error); }
    if (value?.schemaVersion === 2) {
      validate(value);
      return { state: value, draft: null, token: `legacy:${raw}`, instanceId: null, draftDiscarded: false };
    }
    requireData(record(value) && value.storageVersion === 1 && typeof value.token === 'string' &&
      value.token.length > 0 && typeof value.instanceId === 'string' && value.instanceId.length > 0,
    '本地存档封套无效，原值未覆盖');
    validate(value.state);
    let draft = null, draftDiscarded = false;
    if (value.draft !== null && value.draft !== undefined) {
      requireData(record(value.draft) && record(value.draft.binding) && Array.isArray(value.draft.fields),
        '本地单证草稿封套无效，原值未覆盖');
      const binding = value.draft.binding;
      if (binding.token !== value.token || binding.instanceId !== value.instanceId ||
        !sameScope(binding, documentScope(value.state))) draftDiscarded = true;
      else draft = draftFields(value.draft.fields, value.state);
    }
    return { state: value.state, draft, token: value.token, instanceId: value.instanceId, draftDiscarded };
  }

  function load() {
    loaded = false;
    const raw = storage.getItem(key), snapshot = decode(raw);
    lastRaw = raw; lastSnapshot = snapshot;
    lastScope = snapshot.state ? documentScope(snapshot.state) : null;
    loaded = true;
    return snapshot;
  }

  function isCurrent() { return loaded && storage.getItem(key) === lastRaw; }

  function requireCurrent() {
    if (!loaded) throw new StorageDataError('未成功载入本地存档，不能覆盖原值；请先导出内存记录');
    if (!isCurrent()) throw new StorageConflictError();
  }

  function freshToken(previous) {
    const value = newToken();
    requireData(typeof value === 'string' && value.length > 0 && value !== previous,
      '无法生成独立存档写入标识');
    return value;
  }

  function save({ state, draft = null, newInstance = false }) {
    requireCurrent();
    validate(state);
    const token = freshToken(lastSnapshot.token);
    const instanceId = newInstance || !lastSnapshot.instanceId ? freshToken(token) : lastSnapshot.instanceId;
    requireData(!newInstance || instanceId !== lastSnapshot.instanceId, '新任务不能沿用旧业务实例标识');
    const scope = documentScope(state);
    const draftDiscarded = draft !== null && Boolean(newInstance || (lastScope && !sameScope(lastScope, scope)));
    const storedDraft = draft === null || draftDiscarded ? null : {
      binding: { instanceId, token, ...scope }, fields: draftFields(draft, state)
    };
    const raw = JSON.stringify({ storageVersion: 1, token, instanceId, state, draft: storedDraft });
    const snapshot = decode(raw);
    requireCurrent();
    storage.setItem(key, raw);
    if (storage.getItem(key) !== raw) throw new StorageConflictError('保存时检测到并发更新；请先导出内存记录，再重新载入最新存档');
    lastRaw = raw; lastSnapshot = snapshot; lastScope = scope;
    snapshot.draftDiscarded = draftDiscarded;
    return snapshot;
  }

  return { load, save, isCurrent };
}
