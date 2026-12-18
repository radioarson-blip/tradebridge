import metadata from '../../package.json' with { type: 'json' };
import enhanced from '../../data/cooperation.js';
import workerSource from '../worker-source.js';
import { createCompetition, transition, recordFailure, sampleTasks, stage } from '../core/workflow.js';
import { validateScenario } from '../core/validation.js';
import { clone, cents, grams, integer, money, displayTime, requireValue } from '../core/values.js';
import { trainingReport } from '../core/report.js';
import { financeReferences } from '../core/finance.js';
import { documentExpectations, inspectDocuments } from '../core/documents.js';
import { shell, canView, roleHome, storageNotice } from './views.js';
import { simpleEditor } from './forms.js';
import { createLocalStore, StorageConflictError } from './storage.js';
import { isCooperation } from '../core/cooperation.js';
import { currentMaterials } from '../core/materials.js';
import { defaultProposalGroups, initialBaselineGroups, proposalBoard } from './cooperation-views.js';
import { clientDocument, labelsDocument } from './delivery.js';
import { sharedClient } from './shared-client.js';
import { labelRows, operationDiagram } from './enhancement-views.js';
import { encodeCode128Svg } from '../core/code128.js';
import { ROLE_NAMES } from './brand.js';
import { standardCompletedState } from '../core/standard-restore.js';
const staticDemo = typeof window !== 'undefined' && !!window.__TB_STATIC_DEMO__;
const shared = /^https?:$/.test(location.protocol) && !staticDemo;
const urlParams = typeof URLSearchParams === 'function' ? new URLSearchParams(location.search || '') : { get: () => null };
const lockSeat = urlParams.get('lock') === '1';

const KEY = `tradebridge.workspace.v${metadata.version}`;
const ui = { wallMode: 'focus', view: 'overview', role: 'A', staticDemo, subViews: {}, showHome: false, homeOverlay: false, portalSummary: null, boardOverlay: false, dataTab: 'orders', materialKind: 'order', documentGroup: 'historical', documentGroupInputs: {}, preflightProvider: '', fulfillmentTab: 'loading', menuOpen: false, solving: false, selectedPlan: 0, showExcluded: false, documentScan: false, scanPhysicalChecked: false, scannerEmergencyOpen: false, saved: false, documentDraft: null, draftSaved: false, storageConflict: false, storageInvalid: false, saveError: '', saveScope: '', lockWarning: '' };
let state = createCompetition(enhanced);
const rawRoleParam = (shared || staticDemo) ? urlParams.get('role') : null;
if (shared) {
  if (rawRoleParam && ['A', 'B', 'C', 'D', 'BOARD'].includes(rawRoleParam)) {
    ui.fixedRole = lockSeat ? rawRoleParam : null;
    ui.role = rawRoleParam;
  } else {
    ui.showHome = true; ui.fixedRole = null; ui.role = 'A';
  }
} else if (staticDemo) {
  ui.fixedRole = null;
  if (rawRoleParam === 'BOARD') {
    ui.showHome = false; ui.role = 'A'; ui.boardOverlay = true;
  } else if (rawRoleParam && ['A', 'B', 'C', 'D'].includes(rawRoleParam)) {
    ui.showHome = false; ui.role = rawRoleParam;
  } else {
    ui.showHome = true; ui.role = 'A';
  }
}
if (isCooperation(enhanced)) { ui.view = 'coordination'; ui.documentGroup = 'context'; }
if ((shared || staticDemo) && !ui.showHome) ui.view = ui.role === 'BOARD' ? 'board' : (roleHome(ui.role) || 'overview');
let remote, remoteBusy = false, sharedWriteQueue = Promise.resolve(), lastRestoreClickAt = 0;
let localStore, draftTimer, cancelWorker;
let solveGeneration = 0;
let nativeLocksDisabled = false;
let startupWarning = '';
if (!shared) try {
  const options = { validateState: saved => {
    requireValue(saved.appVersion === metadata.version && saved.scenario.id === enhanced.id && saved.scenario.orders.length === 8 &&
      saved.competition?.active && saved.competition.profile === 'competition' &&
      (!isCooperation(enhanced) || saved.scenario.cooperation?.id === enhanced.cooperation.id && saved.cooperation), '不是当前版本的业务批次存档');
    validateScenario(saved.scenario, { allowIncomplete: true });
    stage(saved);
  } };
  localStore = createLocalStore(localStorage, KEY, options);
  const stored = localStore.load();
  if (staticDemo && urlParams.get('demo') === 'completed') {
    state = standardCompletedState();
    ui.saved = true;
  } else if (stored.state) {
    state = stored.state;
    if (state.closed && stage(state) !== '已闭单') state.closed = false;
    ui.saved = true; ui.documentDraft = stored.draft; ui.draftSaved = !!stored.draft;
    if (stored.draftDiscarded) startupWarning = '草稿版本不符，未作为当前复核恢复。';
  }
} catch (error) {
  ui.storageInvalid = true; ui.saveError = error.message;
  startupWarning = `本地存档无法载入：${error.message}。原值未覆盖，当前八单任务仅在内存中。`;
}

function updateStorageStatus() {
  const label = document.querySelector('.save-state');
  if (label) { label.textContent = ui.storageConflict ? '存档已更新' : ui.saved ? '业务已保存' : '业务未保存'; label.classList.toggle('danger-text', !ui.saved || ui.storageConflict); }
  const draft = document.querySelector('.draft-state');
  if (draft) { draft.textContent = ui.documentDraft ? ui.draftSaved ? '草稿已保存，未提交' : '草稿待保存，未提交' : ''; draft.classList.toggle('danger-text', !!ui.documentDraft && !ui.draftSaved); }
  const notice = document.getElementById('storage-notice');
  if (notice) { notice.innerHTML = storageNotice(ui); window.lucide.createIcons(); }
}

function storageFailure(error, draftOnly = false) {
  if (!draftOnly || error instanceof StorageConflictError) ui.saved = false;
  ui.draftSaved = false; ui.saveError = error.message; ui.saveScope = draftOnly ? 'draft' : 'business';
  if (error instanceof StorageConflictError) ui.storageConflict = true;
  updateStorageStatus();
}

function persist({ newInstance = false, draftOnly = false } = {}) {
  try {
    const stored = localStore.save({ state, draft: ui.documentDraft, newInstance });
    ui.saved = true; ui.saveError = ''; ui.saveScope = ''; ui.documentDraft = stored.draft; ui.draftSaved = !!stored.draft;
    updateStorageStatus();
  } catch (error) { storageFailure(error, draftOnly); throw error; }
}

async function withWriteLock(write) {
  let entered = false;
  const commit = () => {
    entered = true;
    try {
      requireValue(localStore && !ui.storageInvalid, '原存档未成功载入，不能覆盖；请保留原文件并导出本页记录');
      if (ui.storageConflict || !localStore.isCurrent()) throw new StorageConflictError();
    } catch (error) { storageFailure(error); throw error; }
    return write();
  };
  try {
    // The native lock serializes the token check and write across business tabs.
    if (!nativeLocksDisabled && navigator.locks?.request) {
      try { return await navigator.locks.request(KEY, { mode: 'exclusive' }, commit); }
      catch (error) {
        if (entered || !['SecurityError', 'NotSupportedError'].includes(error.name)) throw error;
        nativeLocksDisabled = true;
        ui.lockWarning = `保存模式：单页；原生写入锁不可用（${error.name}）。`;
      }
    } else if (!ui.lockWarning) ui.lockWarning = '保存模式：单页；原生写入锁不可用。';
    updateStorageStatus();
    return commit();
  } catch (error) {
    if (!entered || error instanceof StorageConflictError) storageFailure(error);
    throw error;
  }
}

async function saveDocumentDraft() {
  clearTimeout(draftTimer);
  if (!ui.documentDraft || ui.draftSaved) return;
  if (shared) await business('SAVE_DOCUMENT_DRAFT', { fields: clone(ui.documentDraft) }, '单证合规专员保留未正式核验的当前草稿');
  else await withWriteLock(() => persist({ draftOnly: true }));
  updateStorageStatus();
}

function captureDocumentDraft() {
  if (ui.role !== 'C' || ui.view !== 'documents') return;
  const fields = readDocumentDraft();
  if (JSON.stringify(fields) === JSON.stringify(ui.documentDraft || state.documents.fields)) return;
  ui.documentDraft = fields; ui.draftSaved = false;
  updateStorageStatus();
}

function actor() { return { role: ui.role, name: ROLE_NAMES[ui.role] || `${ui.role}岗` }; }
function whole(value, name, min = 0) {
  requireValue(/^\d+$/.test(value), `${name}必须明确填写整数`);
  return integer(Number(value), name, min);
}
function signedCents(value) {
  const raw = String(value).trim();
  return raw.startsWith('-') ? -cents(raw.slice(1)) : cents(raw);
}
async function business(type, payload = {}, reason = '核对本轮业务依据', author = actor()) {
  clearTimeout(draftTimer);
  if (isCooperation(state) && ['SUBMIT_PLAN', 'RECEIVE_EVENT'].includes(type) && ui.documentDraft) payload = { ...payload, documentDraft: clone(ui.documentDraft) };
  const action = type === 'SOLVE' ? { type, result: payload.result, reason } : { type, payload, reason };
  if (shared) {
    const execute = async () => {
    requireValue(!ui.storageConflict, '先核对当前共享台账，再重新填写并提交');
    remoteBusy = true;
    try {
      const next = await remote.submit(action);
      if (businessBasis(state) !== businessBasis(next.state)) ui.documentGroupInputs = {};
      state = next.state;
      // A save response acknowledges its snapshot, not edits made while it was in flight.
      if (type === 'SAVE_DOCUMENT_DRAFT' && JSON.stringify(ui.documentDraft) !== JSON.stringify(payload.fields)) ui.draftSaved = false;
      else { ui.documentDraft = state.documents.draft || null; ui.draftSaved = !!ui.documentDraft; }
      ui.saved = true; ui.saveError = '';
      if (['SUBMIT_PLAN', 'RECEIVE_EVENT', 'PROPOSE_PLAN'].includes(type)) cancelSolve();
      if (['SUBMIT_PLAN', 'RECEIVE_EVENT'].includes(type)) { ui.documentScan = false; ui.selectedPlan = 0; }
      return state;
    } catch (error) {
      if (error.envelope?.state) state = error.envelope.state;
      if (error.status === 409) {
        ui.pendingInput = [...document.querySelectorAll('form[data-form]')].map(f => ({ form: f.dataset.form, values: Object.fromEntries(new FormData(f)) }));
        ui.storageConflict = true; render();
      }
      throw error;
    } finally { remoteBusy = false; }
    };
    const operation = sharedWriteQueue.then(execute);
    sharedWriteQueue = operation.catch(() => {});
    return operation;
  }
  return withWriteLock(() => {
    if (type === 'SOLVE' && payload.generation !== solveGeneration) return state;
    try { state = transition(state, action, author); }
    catch (error) {
      state = recordFailure(state, action, author, error);
      persist();
      throw error;
    }
    if (['RECEIVE_EVENT', 'RECEIVE_AUTHORIZATION', 'PROPOSE_PLAN'].includes(type)) cancelSolve();
    if (['SUBMIT_PLAN', 'RECEIVE_EVENT', 'RECEIVE_AUTHORIZATION'].includes(type)) { ui.documentScan = false; ui.documentDraft = null; ui.selectedPlan = 0; }
    if (type === 'DOCUMENT_REVIEW') ui.documentDraft = null;
    if (type === 'APPLY_DOCUMENT_SUGGESTION') { ui.documentDraft = state.documents.draft || null; ui.draftSaved = !!ui.documentDraft; }
    persist();
    return state;
  });
}

let lastCmdStage = '', lastCmdVersion = '';
function render() {
  const curStage = stage(state), curVersion = `R${state.revision}/${state.currentPlan?.version || ''}`;
  const stageChanged = !!lastCmdStage && lastCmdStage !== curStage;
  const versionChanged = !!lastCmdVersion && lastCmdVersion !== curVersion;
  lastCmdStage = curStage; lastCmdVersion = curVersion;
  document.getElementById('app').innerHTML = shell(state, { ...ui, flashStage: stageChanged, flashVersion: versionChanged });
  const sideMode = document.querySelector('.side-mode-label');
  if (shared && sideMode) sideMode.innerHTML = '四岗局域网共享台账<br>商业单证数据不出内网';
  window.lucide.createIcons({ attrs: { 'stroke-width': 1.7 } });
}

let toastTimer;
function toast(message, error = false) {
  const element = document.getElementById('toast'); element.textContent = message; element.className = `toast${error ? ' error' : ''}`; element.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { element.hidden = true; }, error ? 9000 : 2500);
}

function openDialog(content) {
  const dialog = document.getElementById('editor'); dialog.innerHTML = content;
  if (!dialog.open) dialog.showModal(); window.lucide.createIcons();
}
function closeDialog() { document.getElementById('editor').close(); }

function download(value, name, mime = 'application/json') {
  const content = mime === 'application/json' ? JSON.stringify(value, null, 2) : value;
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const anchor = document.createElement('a'); anchor.href = url; anchor.download = name; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function switchRole(role) {
  requireValue(!ui.fixedRole || role === ui.fixedRole, '本台主机岗位固定');
  if (shared && role !== ui.role) {
    location.assign(`/?role=${encodeURIComponent(role)}`);
    return;
  }
  const view = roleHome(role);
  requireValue(view, '当前仅支持已配置的业务岗位');
  const proposal = ui.role === 'B' && document.querySelector('[data-form="cooperation-proposal"]');
  if (proposal && !proposal.closest?.('[hidden]')) await saveProposalDraft(proposal);
  if (ui.view === 'documents' && ui.role === 'C') {
    const docForm = document.querySelector('[data-form="documents"]');
    if (!docForm || !docForm.closest?.('[hidden]')) { captureDocumentDraft(); await saveDocumentDraft(); }
  }
  ui.role = role;
  ui.view = view;
  ui.subViews = {};
  if (role === 'D') ui.fulfillmentTab = 'loading';
  ui.menuOpen = false; render();
}

async function newCompetition() {
  requireValue(ui.role === 'A', '仅跨境商务主管可重置业务批次');
  if (state.audit.length) {
    if (typeof window !== 'undefined' && typeof window.prompt === 'function') {
      const token = window.prompt('高危操作：重置业务批次将清空当前局域网共享台账并使已印热敏箱唛标签失效。\n如确需重置，请输入 RESET 后点击确定：');
      if (token !== 'RESET') { if (token !== null) toast('口令不符，已取消重置批次', true); return; }
    } else if (!confirm('重置业务批次将清空本批次业务和未提交草稿。确认已导出需要留存的记录？')) {
      return;
    }
  }
  clearTimeout(draftTimer);
  clearTimeout(proposalTimer);
  if (shared) { state = (await remote.submit({ type: 'RESET_COMPETITION', reason: '跨境商务主管确认重置业务批次' })).state; ui.subViews = {}; ui.documentDraft = null; ui.documentGroupInputs = {}; ui.documentScan = false; render(); return; }
  try {
    await withWriteLock(() => {
      cancelSolve();
      state = createCompetition(enhanced);
      state.audit.push({ sequence: 1, actor: 'A', operator: ROLE_NAMES.A, timestamp: new Date().toISOString(), businessClock: state.clock, action: 'RESET_COMPETITION', reason: '跨境商务主管确认重置八票集拼业务批次', source: 'student_input' });
      ui.selectedPlan = 0; ui.subViews = {}; ui.documentScan = false; ui.documentDraft = null; ui.documentGroupInputs = {}; ui.documentGroup = isCooperation(enhanced) ? 'context' : 'historical'; ui.materialKind = 'order'; ui.fulfillmentTab = 'loading'; ui.view = isCooperation(enhanced) ? 'coordination' : 'overview';
      persist({ newInstance: true });
    });
  } finally { render(); }
}

let worker;
function cancelSolve() {
  solveGeneration++;
  cancelWorker?.();
}

async function solve() {
  requireValue(ui.role === 'B', '联运求解由联运规划专员执行');
  requireValue(state.execution.dispatches.length === 0, '本批已出运，运输规划已冻结');
  if (ui.solving) return;
  requireValue(!ui.storageConflict && !ui.storageInvalid, '请先重新载入有效的最新存档');
  const solver = actor();
  const generation = solveGeneration;
  ui.solving = true; render();
  if (isCooperation(state)) {
    try {
      await business('SOLVE', { generation }, '联运规划核候选分柜、单证条款依据、调度排程及商务预算判断', solver);
      const result = state.solveResult;
      toast(result.status === 'optimal' ? `正式核算完成：${money(result.plans[0].costCents)}` : result.reasons.join('；'), result.status !== 'optimal');
    } catch (error) { toast(error.message, true); }
    finally { ui.solving = false; render(); }
    return;
  }
  const snapshot = clone(state.scenario);
  const url = URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' }));
  const workerId = Date.now();
  try {
    const result = await new Promise((resolve, reject) => {
      worker = new Worker(url);
      const timeout = setTimeout(() => { worker.terminate(); reject(new Error('求解超过30秒，未取得最优性证明')); }, 30000);
      cancelWorker = () => { clearTimeout(timeout); worker.terminate(); reject(new Error('当前任务或运输条件已变化，原求解已取消')); };
      worker.onmessage = event => {
        if (event.data.id !== workerId) return;
        clearTimeout(timeout); event.data.error ? reject(new Error(event.data.error)) : resolve(event.data.result);
      };
      worker.onerror = event => { clearTimeout(timeout); reject(new Error(event.message || '优化工作线程失败')); };
      worker.postMessage({ id: workerId, scenario: snapshot, comparisonPlan: clone(state.comparisonReference) });
    });
    if (generation !== solveGeneration) return;
    await business('SOLVE', { result, generation }, '以当前订单、箱型、时间窗与运力执行精确整数规划', solver);
    if (generation !== solveGeneration) return;
    ui.selectedPlan = 0;
    toast(result.status === 'optimal' ? `求解完成：${money(result.plans[0].costCents)}，${result.plans[0].containers.length}柜` : result.reasons.join('；'), result.status !== 'optimal');
  } catch (error) {
    if (generation !== solveGeneration) return;
    if (!ui.storageConflict && !ui.saveError) {
      try { await withWriteLock(() => { if (generation !== solveGeneration) return; state = recordFailure(state, { type: 'SOLVE', payload: {}, reason: '精确求解未完成' }, solver, error); persist(); }); }
      catch (saveError) { toast(saveError.message, true); }
    }
    toast(error.message, true);
  } finally { cancelWorker = null; worker?.terminate(); URL.revokeObjectURL(url); ui.solving = false; render(); }
}

function readDocumentDraft() {
  if (ui.role !== 'C') return ui.documentDraft || state.documents.fields;
  const form = document.querySelector('[data-form="documents"]');
  if (!form) return ui.documentDraft || state.documents.fields;
  const data = new FormData(form);
  return state.documents.fields.map(f => ({ ...f, value: String(data.get(`${f.id}:value`) ?? f.value), evidence: String(data.get(`${f.id}:evidence`) ?? ''), reason: String(data.get(`${f.id}:reason`) ?? ''), checked: data.has(`${f.id}:checked`) }));
}

async function labelSvg(code) {
  if (/^TB-[A-Z0-9-]{6,100}$/i.test(code)) {
    if (remote) {
      try { return await remote.svg(code); } catch {}
    }
    return encodeCode128Svg(code.toUpperCase());
  }
  if (!remote) return '<p class="muted">单机本地模式未生成条形码图形，可直接复制下方编码粘贴核验。</p>';
  try { return await remote.svg(code); }
  catch { return '<p class="muted">未检测到本地条形码生成环境，可直接复制下方编码粘贴核验。</p>'; }
}

document.addEventListener('click', async event => {
  const element = event.target.closest('[data-action]'); if (!element || element.disabled) return;
  const action = element.dataset.action;
  if (action === 'navigate' && element.dataset.view === ui.view && !ui.menuOpen) return;
  if (action === 'subnav' && element.classList.contains('active') && !ui.menuOpen) return;
  try {
    if (['navigate', 'subnav', 'role', 'menu', 'close-menu', 'open-board'].includes(action) && ui.role === 'B') {
      const proposal = document.querySelector('[data-form="cooperation-proposal"]');
      if (proposal && !proposal.closest?.('[hidden]')) await saveProposalDraft(proposal);
    }
    if (['navigate', 'subnav', 'menu', 'close-menu', 'scan-documents', 'open-board'].includes(action) && ui.role === 'C' && ui.view === 'documents') {
      const docForm = document.querySelector('[data-form="documents"]');
      if (!docForm || !docForm.closest?.('[hidden]')) { captureDocumentDraft(); await saveDocumentDraft(); }
    }
    if (action === 'navigate') {
      requireValue(canView(ui.role, element.dataset.view), '当前岗位不可打开此页面');
      ui.boardOverlay = false; ui.view = element.dataset.view; ui.menuOpen = false;
      delete ui.subViews[`${ui.role}:${ui.view}`];
      if (ui.view === 'fulfillment') ui.fulfillmentTab = 'loading';
      render();
    }
    else if (action === 'subnav') {
      const targetView = element.dataset.parent || element.dataset.view || ui.view;
      const targetSub = element.dataset.sub;
      requireValue(canView(ui.role, targetView), '当前岗位不可打开此页面');
      ui.boardOverlay = false; ui.view = targetView; ui.menuOpen = false;
      ui.subViews[`${ui.role}:${targetView}`] = targetSub;
      if (targetView === 'orders' && targetSub) ui.dataTab = targetSub;
      if (targetView === 'fulfillment' && targetSub) ui.fulfillmentTab = targetSub === 'receipts' ? 'receipts' : 'loading';
      render();
      window.scrollTo?.({ top: 0, behavior: 'auto' });
    }
    else if (action === 'restore-standard') {
      requireValue((shared || staticDemo) && (ui.role === 'BOARD' || ui.boardOverlay), '仅实时监控大屏可执行状态切换');
      const now = Date.now();
      if (now - lastRestoreClickAt > 800) {
        lastRestoreClickAt = now;
        return;
      }
      lastRestoreClickAt = 0;
      if (staticDemo) {
        state = state.closed ? createCompetition(enhanced) : standardCompletedState();
        ui.saved = true; ui.saveError = ''; ui.documentDraft = null; ui.documentGroupInputs = {};
        try { persist({ newInstance: true }); } catch {}
        render();
        return;
      }
      if (remoteBusy) return;
      remoteBusy = true;
      element.disabled = true;
      try {
        const shouldUndo = !!(state.closed && state.competition?.standardRestore?.backupFile);
        const next = shouldUndo ? await remote.undoRestore() : await remote.restoreStandard();
        state = next.state;
        ui.saved = true; ui.saveError = ''; ui.storageConflict = false; ui.pendingInput = null;
        ui.documentDraft = state.documents.draft || null; ui.draftSaved = !!ui.documentDraft; ui.documentGroupInputs = {};
        render();
      } catch (error) {
        if (error.envelope?.state) { state = error.envelope.state; render(); }
        throw error;
      } finally { remoteBusy = false; element.disabled = false; }
    }
    else if (action === 'undo-restore') {
      requireValue(shared && ['BOARD', 'A', 'B', 'C', 'D'].includes(ui.role), '当前入口不可撤回快照同步');
      if (ui.role === 'A' && !ui.boardOverlay && typeof confirm === 'function' && !confirm('确认撤回本次快照同步，将共享台账还原为此前记录？')) return;
      if (remoteBusy) return;
      remoteBusy = true;
      element.disabled = true;
      try {
        const next = await remote.undoRestore();
        state = next.state; ui.saved = true; ui.saveError = ''; ui.storageConflict = false; ui.pendingInput = null; ui.documentDraft = state.documents.draft || null; ui.draftSaved = !!ui.documentDraft; ui.documentGroupInputs = {}; render();
        toast('已完成');
      } catch (error) {
        if (error.envelope?.state) { state = error.envelope.state; render(); }
        throw error;
      } finally { remoteBusy = false; element.disabled = false; }
    }
    else if (action === 'wall-detail' || action === 'wall-focus') { ui.wallMode = action === 'wall-focus' ? 'focus' : 'detail'; render(); }
    else if (action === 'open-board') { ui.wallMode = 'focus'; ui.boardOverlay = true; ui.homeOverlay = false; ui.menuOpen = false; render(); }
    else if (action === 'close-board') { ui.boardOverlay = false; render(); }
    else if (action === 'open-home') { ui.homeOverlay = true; ui.boardOverlay = false; ui.menuOpen = false; render(); }
    else if (action === 'close-home') { ui.homeOverlay = false; render(); }
    else if (action === 'open-board-from-home') { ui.homeOverlay = false; ui.boardOverlay = true; render(); }
    else if (action === 'enter-role') {
      const target = element.dataset.role;
      if (shared) {
        if (ui.homeOverlay && target === ui.role) { ui.homeOverlay = false; render(); }
        else location.assign(`/?role=${encodeURIComponent(target)}`);
      } else {
        ui.showHome = false; ui.homeOverlay = false;
        if (target === 'BOARD') { ui.boardOverlay = true; render(); }
        else await switchRole(target);
      }
    }
    else if (action === 'menu' || action === 'close-menu') {
      ui.menuOpen = action === 'menu' && !ui.menuOpen;
      render();
      document.querySelector(ui.menuOpen ? '.sidebar-close' : '.mobile-menu')?.focus();
    }
    else if (action === 'role') await switchRole(element.dataset.role);
    else if (action === 'data-tab') { ui.dataTab = element.dataset.tab; render(); }
    else if (action === 'fulfillment-tab') {
      requireValue(ui.role === 'D' && ui.view === 'fulfillment' && ['loading', 'receipts'].includes(element.dataset.tab), '无此调度页面');
      ui.fulfillmentTab = element.dataset.tab; render();
    }
    else if (action === 'solve') await solve();
    else if (action === 'submit-plan') {
      const reason = document.querySelector('[name="decisionReason"]')?.value?.trim();
      if (!reason) { openDialog(simpleEditor('提交运输方案', [['联运规划方案选择与约束判断', 'reason', '']], 'submit-plan-dialog')); return; }
      await business('SUBMIT_PLAN', { index: ui.selectedPlan }, reason); render(); toast(`${state.currentPlan.version}已提交，等待跨境商务主管批准与单证合规复核`);
    }
    else if (action === 'toggle-excluded') { ui.showExcluded = !ui.showExcluded; render(); }
    else if (action === 'export-state') download(state, `TradeBridge_${state.scenario.id}_${state.currentPlan?.version || 'draft'}_存档.json`);
    else if (action === 'export-draft') {
      captureDocumentDraft();
      requireValue(ui.documentDraft, '当前没有未提交单证草稿');
      download({ type: 'tradebridge.document-draft', schemaVersion: 1, scenarioId: state.scenario.id,
        planVersion: state.currentPlan?.version || null, documentVersion: `D${state.documents.version}`,
        revision: state.revision, fields: clone(ui.documentDraft), source: 'student_input', reviewStatus: 'unsubmitted' },
      `TradeBridge_${state.scenario.id}_${state.currentPlan?.version || 'draft'}_未提交单证草稿.json`);
    }
    else if (action === 'export-report') download(trainingReport(state), `TradeBridge_${state.currentPlan?.version || 'draft'}_成果报告.json`);
    else if (action === 'export-audit') download(state.audit, 'TradeBridge_操作与错误审计.json');
    else if (action === 'export-materials') download({ planVersion: state.currentPlan.version, records: currentMaterials(state) }, `TradeBridge_${state.currentPlan.version}_已签发业务凭证.json`);
    else if (action === 'export-previous-draft') {
      const draft = state.documents.history.filter(h => h.status === 'unsubmitted').at(-1);
      requireValue(draft, '没有留存的旧版未提交草稿');
      download(draft, `TradeBridge_${draft.planVersion}_留存未提交草稿.json`);
    }
    else if (action === 'export-labels') {
      const labels = currentMaterials(state, 'sample_correction');
      requireValue(ui.role === 'C' && labels.length, '当前更正箱唛标签尚未由单证合规专员签发');
      const markup = {};
      for (const row of labelRows(state)) markup[row.sample.id] = await labelSvg(row.code);
      download(labelsDocument(state, markup), `豫链山海_${state.currentPlan.version}_更正箱唛与移柜单.html`, 'text/html');
    }
    else if (action === 'export-original-labels') {
      const rows = labelRows(state, true), markup = {};
      for (const row of rows) markup[row.sample.id] = await labelSvg(row.code);
      download(labelsDocument(state, markup, true), '豫链山海_本批次原箱唛标签.html', 'text/html');
    }
    else if (action === 'apply-suggestion') {
      captureDocumentDraft(); await saveDocumentDraft();
      await business('APPLY_DOCUMENT_SUGGESTION', { id: element.dataset.id }, '单证合规专员核源后采用单项建议，未作为正式核验');
      render();
      toast('已采用建议并填入草稿，请核对后登记本组核验');
    }
    else if (action === 'apply-group-suggestions') {
      requireValue(ui.role === 'C', '仅单证合规专员采纳单证建议');
      const preview = state.documents.preflight;
      requireValue(preview?.rows?.length, '请先提取本组凭证');
      captureDocumentDraft(); await saveDocumentDraft();
      const draftFields = ui.documentDraft || state.documents.draft || state.documents.fields;
      const targets = preview.rows.filter(r => {
        const field = draftFields.find(f => f.id === r.id);
        return String(field ? field.value : r.current).trim() !== String(r.value).trim();
      });
      requireValue(targets.length > 0, '本组已无待采纳差异项');
      for (const r of targets) {
        await business('APPLY_DOCUMENT_SUGGESTION', { id: r.id }, '单证合规专员核源后批量采纳本组差异建议，未作为正式核验');
      }
      render();
      toast(`已采纳本组 ${targets.length} 项差异建议并填入草稿，请核对后登记本组核验`);
    }
    else if (action === 'export-pending') download(ui.pendingInput, 'TradeBridge_未提交输入留存.json');
    else if (action === 'ack-current') { ui.storageConflict = false; ui.pendingInput = null; ui.documentDraft = state.documents.draft || null; ui.documentGroupInputs = {}; render(); }
    else if (action === 'export-evidence-page') {
      const { evidenceDocument } = await import('./delivery.js');
      download(evidenceDocument(state), '豫链山海_批次复盘与防错审计报告.html', 'text/html');
    }
    else if (action === 'export-client-brief') {
      requireValue(ui.role === 'A' && state.closed && stage(state) === '已闭单', '跨境商务主管须核对同批闭单后方可导出客户交付简报');
      download(clientDocument(state), `豫链山海_${state.currentPlan.version}_莫焦双语交付简报.html`, 'text/html');
    }
    else if (action === 'reload-saved') {
      if ((!ui.saved || (ui.documentDraft && !ui.draftSaved)) && !confirm('重新载入会放弃本页未保存内容。确认已分别导出需要留存的业务存档和草稿？')) return;
      clearTimeout(draftTimer); location.reload();
    }
    else if (action === 'retry-save') { await withWriteLock(() => persist()); toast('业务及当前草稿已保存'); }
    else if (action === 'print') window.print();
    else if (action === 'close-dialog') closeDialog();
    else if (action === 'scan-documents') {
      ui.documentScan = true; render();
    }
    else if (action === 'check-document-group') {
      requireValue(ui.role === 'C', '仅单证合规专员登记单证核验');
      const form = document.querySelector('[data-form="documents"]');
      const group = document.getElementById('document-group').value;
      const evidence = form.elements['group-evidence'].value, reason = form.elements['group-reason'].value.trim();
      requireValue(evidence && reason, '须选择本组凭证并填写核验意见');
      const ids = documentExpectations(state).filter(r => r.group === group).map(r => r.id);
      ui.documentDraft = readDocumentDraft().map(f => ids.includes(f.id) ? { ...f, evidence, reason, checked: true } : f);
      ui.draftSaved = false; await saveDocumentDraft();
      render();
    }
    else if (action === 'check-clean-groups') {
      requireValue(ui.role === 'C', '仅单证合规专员登记单证核验');
      const currentFields = readDocumentDraft();
      const rules = documentExpectations(state);
      const scan = inspectDocuments({ ...state, documents: { ...state.documents, fields: currentFields } });
      const groups = [...new Set(rules.map(r => r.group))];
      const cleanRuleMap = new Map();
      let groupCount = 0;
      for (const g of groups) {
        const gRules = rules.filter(r => r.group === g);
        const allMatch = gRules.every(r => scan.find(x => x.id === r.id)?.matches);
        const hasUnchecked = gRules.some(r => !currentFields.find(f => f.id === r.id)?.checked);
        if (allMatch && hasUnchecked) {
          groupCount++;
          for (const r of gRules) cleanRuleMap.set(r.id, r);
        }
      }
      requireValue(groupCount > 0, '当前没有待核验的无差异组');
      ui.documentDraft = currentFields.map(f => {
        const r = cleanRuleMap.get(f.id);
        return r ? { ...f, evidence: r.evidence, reason: `核本组字段与${r.evidence}源凭证一致，无变更`, checked: true } : f;
      });
      ui.draftSaved = false; await saveDocumentDraft();
      render();
      toast(`已完成 ${groupCount} 个无差异组（共 ${cleanRuleMap.size} 项）核验，请继续核修有差异的组`);
    }
    else if (action === 'withdraw-documents') { await business('WITHDRAW_DOCUMENT', {}, '单证合规专员撤回当前关键单证复核，重新核验资料'); render(); toast('单证复核已撤回，下游执行与闭单被阻断'); }
    else if (action === 'draft-notice') {
      requireValue(state.currentPlan && ui.role === 'A', '需要跨境商务主管与当前方案');
      document.getElementById('notice-text').value = `客户履约与排期通知\n方案 ${state.currentPlan.version}：${state.currentPlan.containers.map(c => `${c.id}（${c.type}，${c.orderIds.join('/')}）走 ${c.serviceId}${c.departureAt ? `，预计 ${displayTime(c.departureAt, 'Asia/Shanghai').slice(0, 10)} 开航` : ''}${c.inlandName ? `，接驳为 ${c.inlandName}` : ''}，预计当地 ${displayTime(c.deliveryAt)} 交付`).join('；')}。\n本批次物流服务报价 ${money(state.scenario.commercial.salesCents)}，已按授权完成复核；最紧交付余量 ${state.currentPlan.minMarginHours} 小时。`;
    } else if (action === 'dispatch') openDialog(simpleEditor(isCooperation(state) ? '签发全批门禁预核与分船期派运授权' : '下达海陆联运派运指令', [['授权指令编号', 'reference', `YL-DISPATCH-${state.currentPlan.version}`], ['操作依据', 'reason', isCooperation(state) ? '核当前批准、单证、承运、理货预核与换柜班组费依据；C01按10-12截港先行实放，其余各柜备齐后按各自船期截港分波次实放' : '核当前批准、单证、承运与作业回执']], 'dispatch-dialog'));
    else if (action === 'advance-batch') { await business('ADVANCE_CLOCK', { evidence: `YL-CLOCK-${state.currentPlan.version}` }, '履约调度专员同步本批次在途签收与返空节点'); ui.subViews['D:fulfillment'] = 'receipts'; ui.fulfillmentTab = 'receipts'; render(); }
    else if (action === 'withdraw-pod') { await business('WITHDRAW_POD', { orderId: element.dataset.id }, '撤回不适用的签收凭证，待重新核验'); render(); }
    else if (action === 'withdraw-return') { await business('WITHDRAW_RETURN', { containerId: element.dataset.id }, '撤回返空回执，暂停闭单并重新核验'); render(); }
    else if (action === 'withdraw-late') { await business('WITHDRAW_LATE', { orderId: element.dataset.id }, '跨境商务主管撤回客户异常结案确认'); render(); }
    else if (action === 'fee-review') { await business('FEE_REVIEW', { evidence: financeReferences(state).review }, '单证合规逐项核对收付、到账、实际箱费、赔付与修订账单'); render(); toast('本轮费用已由单证合规复核'); }
    else if (action === 'close') { await business('CLOSE', {}, '履约调度核验全部订单、柜、批准、单证与账费后提交闭单'); render(); toast('本轮批次已闭单'); }
    else if (action === 'reset-proposal-baseline') {
      requireValue(ui.role === 'B', '仅联运规划专员可调整分柜草案');
      requireValue(!state.execution.dispatches.length, '本批已出运，运输规划已冻结');
      clearTimeout(proposalTimer);
      const groups = initialBaselineGroups(state);
      await business('SAVE_PROPOSAL_DRAFT', { groups, note: '' }, '联运规划专员恢复原订 P1 分柜底稿', { role: 'B', name: ROLE_NAMES.B });
      render();
      toast('已恢复原订 P1 分柜底稿，请调整受影响柜位');
    }
    else if (action === 'emergency-scan') {
      const code = String(element.dataset.code || '').trim();
      requireValue(code, '应急箱唛码为空');
      ui.scannerEmergencyOpen = true;
      ui.scanPhysicalChecked = true;
      try {
        await business('SCAN_SAMPLE', { code, physicalChecked: true }, '履约调度专员经凭证箱唛应急核录通道逐件核对外观、箱唛及更正凭证');
        render();
        toast('本轮核验记录已更新');
      } catch (error) {
        render();
        throw error;
      }
    }
    else if (action === 'new-competition') await newCompetition();
    else requireValue(false, '不支持的界面操作');
  } catch (error) { toast(error.message, true); }
});

document.addEventListener('change', async event => {
  try {
  if (event.target.closest('[data-form="cooperation-operations"]') && event.target.name === 'method') {
    document.getElementById('operation-diagram').innerHTML = operationDiagram(state, event.target.value, { hideBeforeSubmit: true });
  }
  if (event.target.closest('[data-form="scan-sample"]') && event.target.name === 'physicalChecked') {
    ui.scanPhysicalChecked = !!event.target.checked;
  }
  if (event.target.closest('[data-form="document-preflight"]') && event.target.name === 'provider') {
    ui.preflightProvider = event.target.value;
  }
  const proposalForm = event.target.closest('[data-form="cooperation-proposal"]');
  if (proposalForm && isCooperation(state) && ui.role === 'B') scheduleProposalSave(proposalForm, 250);
  if (event.target.id === 'plan-choice') { ui.selectedPlan = Number(event.target.value); render(); }
  if (event.target.id === 'material-kind') { ui.materialKind = event.target.value; render(); }
  if (event.target.id === 'document-group') { captureDocumentDraft(); ui.documentGroup = event.target.value; render(); await saveDocumentDraft(); }
  } catch (error) { toast(error.message, true); }
});

document.addEventListener('submit', async event => {
  const form = event.target.closest('[data-form]'); if (!form) return;
  event.preventDefault();
  const data = new FormData(form), get = name => String(data.get(name) ?? '').trim();
  const type = form.dataset.form;
  try {
    if (['document-preflight', 'scan-sample', 'resource-use'].includes(type)) {
      const scanChecked = type === 'scan-sample' ? !!form.elements.physicalChecked?.checked : false;
      if (type === 'scan-sample') ui.scanPhysicalChecked = scanChecked;
      if (type === 'document-preflight') { captureDocumentDraft(); await saveDocumentDraft(); await business('DOCUMENT_PREFLIGHT', { group: ui.documentGroup, provider: get('provider') === 'rules' ? 'rules' : 'ollama', model: get('provider') === 'rules' ? '' : get('provider') }, '单证合规专员读取本组凭证并定位来源，不自动批准'); }
      if (type === 'scan-sample') await business('SCAN_SAMPLE', { code: get('code'), physicalChecked: data.has('physicalChecked') }, '履约调度专员逐件扫描并人工核对外观、箱唛及更正凭证');
      if (type === 'resource-use') await business('RECORD_RESOURCE_USE', { baselinePages: whole(get('baseline'), '对照页数'), actualPages: whole(get('actual'), '本批次页数'), reference: get('reference') }, '跨境商务主管登记电子化无纸流转节约台账');
      render();
      if (type === 'scan-sample') {
        const nextForm = document.querySelector('[data-form="scan-sample"]');
        if (nextForm?.elements.physicalChecked && scanChecked) nextForm.elements.physicalChecked.checked = true;
        nextForm?.querySelector('input[name="code"]')?.focus();
      }
      toast('本轮核验记录已更新'); return;
    }
    if (type === 'cooperation-intake') await business('ACCEPT_ORDER', { evidence: get('evidence'), orderCount: whole(get('orderCount'), '附件票数', 1), destination: get('destination'), salesCents: cents(get('sales')), costCeilingCents: cents(get('ceiling')), authorityCents: cents(get('authority')), deadlineAt: get('deadline') }, get('reason'));
    else if (type === 'cooperation-proposal') {
      clearTimeout(proposalTimer);
      await business('PROPOSE_PLAN', { groups: readProposalGroups(form) }, get('reason'));
    }
    else if (type === 'cooperation-initial-loading') await business('CHECK_INITIAL_LOADING', { containerId: get('containerId'), planVersion: get('planVersion'), evidence: get('evidence'), count: whole(get('count'), '托盘数', 1), grossG: grams(get('gross')), vgmG: grams(get('vgm')) }, get('reason'));
    else if (type === 'cooperation-basis') await business('CHECK_CHANGE_BASIS', { proposalReference: get('proposalReference'), evidence: get('evidence'), wholePalletOnly: data.has('whole'), noSplit: data.has('noSplit'), preparationOnly: data.has('preparation') }, get('reason'));
    else if (type === 'cooperation-operations') await business('ASSESS_OPERATIONS', { proposalReference: get('proposalReference'), evidence: get('evidence'), method: get('method'), durationHours: whole(get('hours'), '作业耗时'), chargeCents: cents(get('charge')) }, get('reason'));
    else if (type === 'cooperation-commercial') await business('REVIEW_PROPOSAL', { proposalReference: get('proposalReference'), evidence: get('evidence'), amountCents: cents(get('amount')), additionalCents: signedCents(get('additional')), contributionCents: signedCents(get('contribution')), decision: get('decision') }, get('reason'));
    else if (type === 'cooperation-complete') await business('COMPLETE_OPERATIONS', { reference: get('reference'), durationHours: whole(get('hours'), '作业完成耗时'), chargeCents: cents(get('charge')) }, get('reason'));
    else if (type === 'documents') {
      const fields = state.documents.fields.map(f => ({ id: f.id, value: get(`${f.id}:value`), evidence: get(`${f.id}:evidence`), reason: get(`${f.id}:reason`), checked: data.has(`${f.id}:checked`) }));
      await business('DOCUMENT_REVIEW', { fields }, '单证合规逐项比对源凭证与本轮运输依据后提交复核');
    } else if (type === 'approval') await business('APPROVE', { evidence: get('evidence') }, get('reason'));
    else if (type === 'notice') await business('NOTICE', { reference: get('reference'), content: get('content') }, '跨境商务主管核对联运条件后发送客户履约通知');
    else if (type === 'carrier') await business('CARRIER', { reference: get('reference'), evidence: get('evidence') }, '履约调度专员核验承运订舱回执与当前运输分配');
    else if (type === 'loading') await business('LOADING', { containerId: form.dataset.id, count: whole(get('count'), '件数', 1), grossG: grams(get('grossKg')), vgmG: grams(get('vgmKg')), seal: get('seal'), reference: get('reference'), evidence: get('evidence') }, '履约调度专员核验整柜理货、CSC 门牌、VGM 与封志号');
    else if (type === 'sample') {
      const task = sampleTasks(state).find(t => t.id === form.dataset.id);
      await business('SAMPLE', { id: task.id, observedContainer: task.label_container, appearance: task.appearance, resolution: get('resolution'), correctedContainer: get('correctedContainer'), reference: get('reference') }, '履约调度专员人工核验货件外观、箱唛与处置回执');
    } else if (type === 'dispatch-dialog') { await business('DISPATCH', { reference: get('reference') }, get('reason')); closeDialog(); }
    else if (type === 'submit-plan-dialog') { await business('SUBMIT_PLAN', { index: ui.selectedPlan }, get('reason')); closeDialog(); }
    else if (type === 'pod') {
      const c = state.currentPlan.containers.find(c => c.orderIds.includes(form.dataset.id));
      await business('POD', { orderId: form.dataset.id, containerId: c.id, reference: get('reference'), count: whole(get('count'), '签收件数', 1), deliveredAt: get('deliveredAt') }, '履约调度专员逐票核验莫焦干港 POD 件数、柜号与签收时刻');
    } else if (type === 'return') await business('RETURN', { containerId: form.dataset.id, reference: get('reference'), returnAt: get('returnAt'), freeUntilAt: get('freeUntilAt'), dailyFeeCents: cents(get('dailyFee')) }, '履约调度核验返空回执、免费期、费率与实际箱费');
    else if (type === 'ledger') await business('LEDGER', { originalPaidCents: cents(get('originalPaid')), replacementPaidCents: cents(get('replacementPaid')), refundReceivedCents: cents(get('refundReceived')), cancellationCents: cents(get('cancellation')), otherCents: cents(get('other')), boxFeeCents: cents(get('boxFee')), compensationCents: cents(get('compensation')), originalReference: get('originalReference'), replacementReference: get('replacementReference'), refundReference: get('refundReference'), chargesReference: get('chargesReference'), paymentReference: get('paymentReference') }, '履约调度依据本轮收付回执核销费用');
    else if (type === 'accept-late') await business('ACCEPT_LATE', { orderId: form.dataset.id, reference: get('reference') }, get('reason'));
    else if (type === 'competition-event') await business('RECEIVE_EVENT', { id: get('id') }, get('reason'));
    else if (type === 'authorization') await business('RECEIVE_AUTHORIZATION', { id: get('id') }, get('reason'));
    else if (type === 'initial-invoice-check') await business('INITIAL_INVOICE_CHECK', { reference: get('reference'), evidence: get('evidence'), amountCents: cents(get('amount')), additionalCents: signedCents(get('additional')), contributionCents: signedCents(get('contribution')), decision: get('decision') }, get('reason'));
    else if (type === 'actual-approval') await business('APPROVE_ACTUAL', { reference: get('reference'), evidence: get('evidence'), amountCents: cents(get('amount')), additionalCents: signedCents(get('additional')), contributionCents: signedCents(get('contribution')) }, get('reason'));
    else if (type === 'escalate-overbudget') await business('ESCALATE_OVERBUDGET', { reference: get('reference'), escalationReference: get('escalationReference'), amountCents: cents(get('amount')) }, get('reason'));
    else if (type === 'payable-review') await business('PAYABLE_REVIEW', { reference: get('reference'), amountCents: cents(get('amount')) }, get('reason'));
    else if (type === 'dispute') await business('DISPUTE', { duplicateCents: cents(get('duplicate')), evidence: get('evidence'), reason: get('reason'), reference: get('reference'), chargeId: get('chargeId') }, get('reason'));
    else if (type === 'invoice') await business('INVOICE', { amountCents: cents(get('amount')), reference: get('reference'), evidence: financeReferences(state).correction }, '履约调度核验更正账单与结算方确认');
    else requireValue(false, '不支持的业务表单');
    render(); toast('本轮业务记录已更新');
  } catch (error) {
    if (form.closest('dialog')) document.getElementById('dialog-error').textContent = error.message;
    if (type === 'scan-sample') {
      const checked = form.elements.physicalChecked?.checked;
      render();
      const nextForm = document.querySelector('[data-form="scan-sample"]');
      if (nextForm?.elements.physicalChecked && checked) nextForm.elements.physicalChecked.checked = true;
      const input = nextForm?.querySelector('input[name="code"]');
      if (input) { input.focus(); input.select(); }
    }
    toast(error.message, true);
  }
});

let proposalTimer;
function readProposalGroups(form) {
  const data = new FormData(form), groups = Array.from({ length: 4 }, (_, i) => ({ type: String(data.get(`box:${i}:type`) || ''), serviceId: String(data.get(`box:${i}:service`) || ''), orderIds: [] }));
  for (const order of state.scenario.orders) {
    const value = String(data.get(`assign:${order.id}`) || '');
    if (value === '') continue;
    requireValue(/^[0-3]$/.test(value), '草稿柜位无效');
    groups[Number(value)].orderIds.push(order.id);
  }
  return groups;
}
function refreshProposalBoard(form) {
  const board = document.getElementById('proposal-board');
  if (!board) return;
  try {
    board.innerHTML = proposalBoard(state, readProposalGroups(form));
    window.lucide?.createIcons?.();
  } catch {}
}
function scheduleProposalSave(form, delayMs = 250) {
  refreshProposalBoard(form);
  ui.saved = false; updateStorageStatus();
  clearTimeout(proposalTimer);
  proposalTimer = setTimeout(() => saveProposalDraft(form).catch(error => toast(error.message, true)), delayMs);
}
async function saveProposalDraft(form) {
  clearTimeout(proposalTimer);
  if (state.execution.dispatches.length) return;
  const groups = readProposalGroups(form), note = String(new FormData(form).get('reason') || '');
  const currentSaved = state.cooperation.proposalDraft
    ? { groups: state.cooperation.proposalDraft.groups, note: state.cooperation.proposalDraft.note || '' }
    : { groups: defaultProposalGroups(state), note: '' };
  if (JSON.stringify({ groups, note }) === JSON.stringify(currentSaved)) {
    if (!ui.storageConflict && !ui.saveError) { ui.saved = true; updateStorageStatus(); }
    return;
  }
  await business('SAVE_PROPOSAL_DRAFT', { groups, note }, '联运规划专员保存未发布分柜草稿', { role: 'B', name: ROLE_NAMES.B });
  refreshProposalBoard(form);
}
document.addEventListener('input', event => {
  if (!isCooperation(state) || ui.role !== 'B') return;
  const form = event.target.closest('[data-form="cooperation-proposal"]');
  if (!form) return;
  scheduleProposalSave(form, 250);
});

function scheduleDocumentSave(event) {
  const form = event.target.closest('[data-form="documents"]');
  if (!form) return;
  if (['group-evidence', 'group-reason'].includes(event.target.name)) {
    ui.documentGroupInputs[ui.documentGroup] = { evidence: form.elements['group-evidence'].value, reason: form.elements['group-reason'].value };
    return;
  }
  if (!/:(value|evidence|reason|checked)$/.test(event.target.name || '')) return;
  captureDocumentDraft(); clearTimeout(draftTimer);
  draftTimer = setTimeout(() => { saveDocumentDraft().catch(error => toast(error.message, true)); }, 300);
}
document.addEventListener('input', scheduleDocumentSave);
document.addEventListener('change', scheduleDocumentSave);
window.addEventListener('storage', event => {
  if (event.key !== KEY && event.key !== null) return;
  try {
    if (localStore && !localStore.isCurrent()) { clearTimeout(draftTimer); cancelSolve(); storageFailure(new StorageConflictError()); }
  } catch (error) { storageFailure(error); toast(error.message, true); }
});
document.addEventListener('toggle', event => {
  if (event.target?.matches?.('details[data-panel="scanner-emergency"]')) {
    ui.scannerEmergencyOpen = !!event.target.open;
  }
}, true);
window.addEventListener('keydown', async event => {
  if (event.key === 'Escape' && (ui.boardOverlay || ui.homeOverlay)) { ui.boardOverlay = false; ui.homeOverlay = false; render(); return; }
  if (ui.role === 'D' && ui.view === 'fulfillment' && !ui.boardOverlay && !ui.homeOverlay && !document.querySelector('dialog[open]')
    && !event.ctrlKey && !event.metaKey && !event.altKey && event.key.length === 1 && /^[A-Za-z0-9\-_|－]$/.test(event.key)) {
    const active = document.activeElement;
    const inEditable = active && (['INPUT', 'TEXTAREA', 'SELECT'].includes(active.tagName) || active.isContentEditable);
    if (!inEditable) {
      const scanInput = document.querySelector('[data-form="scan-sample"] input[name="code"]');
      if (scanInput && scanInput.offsetParent !== null && !scanInput.disabled) {
        event.preventDefault();
        scanInput.focus({ preventScroll: true });
        if (/^TB/i.test(scanInput.value.trim()) && scanInput.value.trim().length >= 8) scanInput.value = event.key;
        else scanInput.value += event.key;
        return;
      }
    }
  }
  if (shared && (ui.role === 'BOARD' || ui.boardOverlay) && event.altKey && event.shiftKey && event.code === 'KeyZ' && state.competition?.standardRestore) {
    event.preventDefault();
    if (remoteBusy) return;
    remoteBusy = true;
    try {
      const next = await remote.undoRestore();
      state = next.state; ui.saved = true; ui.saveError = ''; ui.storageConflict = false; ui.pendingInput = null;
      ui.documentDraft = state.documents.draft || null; ui.draftSaved = !!ui.documentDraft; ui.documentGroupInputs = {};
      render();
      toast('已完成');
    } catch (error) {
      if (error.envelope?.state) { state = error.envelope.state; render(); }
      toast(error.message, true);
    } finally { remoteBusy = false; }
  }
});
window.addEventListener('beforeunload', event => {
  if ((!ui.saved && state.audit.length > 0) || (ui.documentDraft && !ui.draftSaved)) { event.preventDefault(); event.returnValue = ''; }
});

window.TradeBridge = Object.freeze({ snapshot: () => clone(state), report: () => trainingReport(state), version: metadata.version });
function editableInputs() {
  const fromForms = [...document.querySelectorAll('form[data-form] input, form[data-form] select, form[data-form] textarea')].filter(e => {
    if (e.readOnly || e.disabled || e.type === 'hidden') return false;
    if (e.type === 'checkbox') return e.checked !== e.defaultChecked;
    const original = e.tagName === 'SELECT' ? [...e.options].find(o => o.defaultSelected)?.value || e.options[0]?.value : e.defaultValue;
    return e.value !== original;
  }).map(e => ({ form: e.form.dataset.form, id: e.form.dataset.id, name: e.name, value: e.value, checked: e.checked }));
  // 必改 03 改动 B：同时捕获不在 <form data-form> 内的独立决策文本框（如联运规划 decisionReason）
  for (const el of document.querySelectorAll('textarea[name="decisionReason"]')) {
    if (!el.closest('form[data-form]') && el.value !== el.defaultValue) {
      fromForms.push({ form: null, id: null, name: el.name, value: el.value, checked: false });
    }
  }
  return fromForms;
}
function captureFocusState() {
  const el = document.activeElement;
  if (!el || !['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)) return null;
  const form = el.closest?.('form[data-form]');
  return {
    form: form?.dataset.form || null,
    id: form?.dataset.id || null,
    name: el.name || null,
    start: typeof el.selectionStart === 'number' ? el.selectionStart : null,
    end: typeof el.selectionEnd === 'number' ? el.selectionEnd : null
  };
}
function restoreFocusState(focus) {
  if (!focus || !focus.name) return;
  let el = null;
  if (focus.form) {
    const form = [...document.querySelectorAll('form[data-form]')].find(f => f.dataset.form === focus.form && (f.dataset.id || null) === focus.id);
    el = form?.elements.namedItem(focus.name);
  } else {
    el = document.querySelector(`[name="${CSS.escape(focus.name)}"]`);
  }
  if (!el || el.disabled) return;
  try {
    el.focus({ preventScroll: true });
    if (focus.start !== null && typeof el.setSelectionRange === 'function') el.setSelectionRange(focus.start, focus.end ?? focus.start);
  } catch {}
}
function restoreInputs(pending) {
  for (const input of pending) {
    let element = null;
    if (input.form) {
      const form = [...document.querySelectorAll('form[data-form]')].find(f => f.dataset.form === input.form && (f.dataset.id || null) === (input.id || null));
      element = form?.elements.namedItem(input.name);
    } else if (input.name) {
      element = document.querySelector(`[name="${CSS.escape(input.name)}"]`);
    }
    if (element) { element.value = input.value; if (element.type === 'checkbox') element.checked = input.checked; }
  }
}
function syncModels(nextModels) {
  const list = Array.isArray(nextModels) ? nextModels : [];
  if (JSON.stringify(ui.models || []) === JSON.stringify(list)) return;
  ui.models = list;
  if (ui.role === 'BOARD' || ui.boardOverlay || ui.homeOverlay) { render(); return; }
  const pending = editableInputs();
  const focusState = captureFocusState();
  const scrollY = window.scrollY;
  const sidebarScroll = document.querySelector('.sidebar')?.scrollTop || 0;
  render();
  restoreInputs(pending);
  restoreFocusState(focusState);
  window.scrollTo?.(0, scrollY);
  const sidebar = document.querySelector('.sidebar');
  if (sidebar) sidebar.scrollTop = sidebarScroll;
}
const businessBasis = s => JSON.stringify([s.competition.instanceId, s.revision, s.currentPlan?.version, s.documents.version, s.cooperation.proposal?.reference, s.cooperation.operations?.reference, s.finance.invoice?.reference]);
if (shared && ui.showHome) {
  ui.shared = true;
  const loadPortal = async () => {
    try {
      const res = await fetch('/api/portal', { cache: 'no-store' });
      if (res.ok) { ui.portalSummary = await res.json(); ui.saved = true; ui.saveError = ''; render(); }
    } catch {
      ui.portalSummary = { ...(ui.portalSummary || {}), online: false }; render();
    }
  };
  loadPortal();
  setInterval(loadPortal, 2500);
} else if (shared) {
  ui.shared = true;
  remote = sharedClient(ui.role, next => {
    if (ui.role === 'BOARD' || ui.boardOverlay || ui.homeOverlay) {
      state = next.state; ui.saved = true; ui.saveError = ''; render(); return;
    }
    const pending = editableInputs(), changed = businessBasis(state) !== businessBasis(next.state);
    const focusState = captureFocusState();
    const scrollY = window.scrollY;
    const sidebarScroll = document.querySelector('.sidebar')?.scrollTop || 0;
    const localDraft = !ui.draftSaved && ui.documentDraft;
    if (changed) ui.documentGroupInputs = {};
    state = next.state;
    ui.documentDraft = !changed && localDraft || state.documents.draft || null;
    ui.draftSaved = !!ui.documentDraft && JSON.stringify(ui.documentDraft) === JSON.stringify(state.documents.draft);
    ui.saved = true; ui.saveError = '';
    if (changed && pending.length) { ui.pendingInput = pending; ui.storageConflict = true; }
    render();
    if (!changed) {
      restoreInputs(pending);
      restoreFocusState(focusState);
      window.scrollTo?.(0, scrollY);
      const sidebar = document.querySelector('.sidebar');
      if (sidebar) sidebar.scrollTop = sidebarScroll;
    }
  }, error => { ui.saved = false; ui.saveError = error.message; if (ui.role === 'BOARD' || ui.boardOverlay) render(); else updateStorageStatus(); }, () => remoteBusy || ui.solving, () => {
    ui.saved = true; ui.saveError = '';
    remote.get('/api/models').then(r => syncModels(r?.models)).catch(() => {});
    if (ui.role !== 'BOARD') { updateStorageStatus(); toast('共享台账已自动恢复连接'); }
  });
  remote.connect().then(next => {
    state = next.state; ui.documentDraft = state.documents.draft || null; ui.saved = true;
    render();
    remote.get('/api/models').then(r => syncModels(r?.models)).catch(() => {});
  }).catch(error => { ui.saved = false; ui.saveError = error.message; render(); });
}
render();
if (startupWarning) toast(startupWarning, true);
