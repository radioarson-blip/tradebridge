import http from 'node:http';
import { existsSync, mkdirSync, realpathSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import enhanced from '../data/cooperation.js';
import { createCompetition, transition, recordFailure, stage } from '../src/core/workflow.js';
import { preflightSources, formatSourceFields, FIXED_BATCH_ID } from '../src/core/enhancements.js';
import { encodeCode128Svg } from '../src/core/code128.js';
import { standardCompletedState } from '../src/core/standard-restore.js';
import metadata from '../package.json' with { type: 'json' };

const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json; charset=utf-8', '.woff2': 'font/woff2' };
const fail = (message, status = 400) => Object.assign(new Error(message), { status });

const ROLE_NAMES = { A: '跨境商务主管', B: '联运规划专员', C: '单证合规专员', D: '履约调度专员', BOARD: '实时监控大屏' };

export async function warmupOllama() {
  try {
    const res = await fetch('http://127.0.0.1:11434/api/tags', { signal: AbortSignal.timeout(2500) });
    if (!res.ok) {
      console.warn(`[AI] 本地 Ollama 服务响应异常 (HTTP ${res.status})，将自动启用本地离线核验引擎。`);
      return null;
    }
    const data = await res.json();
    const local = (data.models || []).filter(m => !m.remote_host && !m.remote_model && !/cloud/i.test(m.name)).map(m => m.name);
    if (!local.length) {
      console.warn('[AI] 未检测到本地离线模型，将自动启用本地离线核验引擎。');
      return null;
    }
    const model = local.find(m => /qwen2\.5/i.test(m)) || local[0];
    fetch('http://127.0.0.1:11434/api/generate', {
      method: 'POST',
      signal: AbortSignal.timeout(45000),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, prompt: 'OK', stream: false, keep_alive: '60m', options: { num_predict: 1, temperature: 0 } })
    }).then(async r => {
      if (!r.ok) {
        const detail = (await r.text().catch(() => '')).trim().slice(0, 80);
        console.warn(`[AI] 本地模型预热失败 (HTTP ${r.status}${detail ? `: ${detail}` : ''})，提取若异常将自动切换至本地离线核验引擎。`);
        return;
      }
      console.log(`[AI] 本地离线模型已静默预热驻留 (keep_alive=60m): ${model}`);
    }).catch(err => {
      console.warn(`[AI] 本地模型预热未完成 (${err?.message || '连接中断'})，提取若异常将自动切换至本地离线核验引擎。`);
    });
    return model;
  } catch {
    console.warn('[AI] 本地 Ollama 服务未运行，已就绪离线可追溯规则引擎。');
    return null;
  }
}

function ipPriority(ip) {
  if (/^192\.168\./.test(ip) || /^10\./.test(ip) || /^172\.(1[6-9]|2\d|3[01])\./.test(ip)) return 0;
  if (/^169\.254\./.test(ip)) return 1;
  if (/^198\.18\./.test(ip) || /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(ip)) return 3;
  return 2;
}

export function lanAddresses() {
  const found = [];
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const info of entries || []) {
      if (info.family === 'IPv4' && !info.internal) found.push(info.address);
    }
  }
  return [...new Set(found)].sort((a, b) => ipPriority(a) - ipPriority(b));
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const RETRYABLE_FS_CODES = new Set(['EPERM', 'EACCES', 'EBUSY', 'ENOENT']);

function dirExistsSync(dir) {
  if (!dir) return false;
  try { return statSync(dir).isDirectory(); } catch { return false; }
}

function ensureDirSyncSafe(dir) {
  if (!dir || dirExistsSync(dir)) return;
  mkdirSync(dir, { recursive: true });
}

async function ensureDirSafe(dir) {
  if (!dir || dirExistsSync(dir)) return;
  await fs.mkdir(dir, { recursive: true });
}

function writeJsonAtomicSync(target, serialized) {
  ensureDirSyncSafe(path.dirname(target));
  const temporary = `${target}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(temporary, serialized);
  try {
    renameSync(temporary, target);
  } catch (error) {
    if (!RETRYABLE_FS_CODES.has(error?.code)) {
      try { unlinkSync(temporary); } catch {}
      throw error;
    }
    try {
      writeFileSync(target, serialized);
    } finally {
      try { unlinkSync(temporary); } catch {}
    }
  }
}

async function writeJsonAtomic(target, serialized) {
  await ensureDirSafe(path.dirname(target));
  const temporary = `${target}.${process.pid}.${Date.now()}-${Math.random().toString(36).slice(2, 8)}.tmp`;
  await fs.writeFile(temporary, serialized);
  let lastRenameError = null;
  for (const delay of [0, 25, 60, 120]) {
    if (delay) await sleep(delay);
    try {
      await fs.rename(temporary, target);
      return;
    } catch (error) {
      lastRenameError = error;
      if (!RETRYABLE_FS_CODES.has(error?.code)) break;
    }
  }
  try {
    await fs.writeFile(target, serialized);
  } catch (directError) {
    throw directError || lastRenameError;
  } finally {
    await fs.unlink(temporary).catch(() => {});
  }
}

export function createServer({ root, savePath = null, initial = null, fallbackSavePath = null } = {}) {
  let state = initial || createCompetition(enhanced);
  state.competition.instanceId ||= FIXED_BATCH_ID;
  const resolvedFallbackPath = savePath
    ? (fallbackSavePath === false ? null : (fallbackSavePath || path.join(os.tmpdir(), 'tradebridge-runtime', `state-${metadata.version}.json`)))
    : null;
  let usingFallback = false;
  let memoryOnly = false;
  if (savePath && !existsSync(savePath)) {
    const serialized = JSON.stringify(state);
    try {
      writeJsonAtomicSync(savePath, serialized);
    } catch (error) {
      console.warn(`[存档保护] 主存档初始化写入受阻 (${error?.message || error})，尝试切换至本机临时存档。`);
      if (resolvedFallbackPath) {
        try {
          writeJsonAtomicSync(resolvedFallbackPath, serialized);
          usingFallback = true;
          console.warn(`[存档保护] 已切换至本机临时存档: ${resolvedFallbackPath}`);
        } catch (fbError) {
          memoryOnly = true;
          console.warn(`[存档保护] 临时存档亦不可写 (${fbError?.message || fbError})，将保持内存台账继续运行。`);
        }
      } else {
        memoryOnly = true;
      }
    }
  }
  let queue = Promise.resolve();
  const sessions = new Map(), barcodeCache = new Map(), memoryBackups = new Map();
  const version = () => state.audit.length + (state.competition.restoreVersionOffset || 0);
  const envelope = () => ({ batchId: state.competition.instanceId, version: version(), state });
  const persist = async next => {
    if (savePath) {
      const serialized = JSON.stringify(next);
      const tryPrimary = !usingFallback || dirExistsSync(path.dirname(savePath));
      let primaryOk = false;
      let primaryError = null;
      if (tryPrimary) {
        try {
          await writeJsonAtomic(savePath, serialized);
          primaryOk = true;
          if (usingFallback || memoryOnly) {
            usingFallback = false;
            memoryOnly = false;
            console.log(`[存档保护] 主存档写入已恢复正常: ${savePath}`);
          }
        } catch (error) {
          primaryError = error;
        }
      }
      if (!primaryOk) {
        if (resolvedFallbackPath) {
          try {
            await writeJsonAtomic(resolvedFallbackPath, serialized);
            if (!usingFallback) {
              usingFallback = true;
              console.warn(`[存档保护] 主存档写入受阻 (${primaryError?.message || '目录不可访问'})，已自动降级写入本机临时存档 (${resolvedFallbackPath})，业务流转不受影响。`);
            }
          } catch (fbError) {
            if (!memoryOnly) {
              memoryOnly = true;
              console.warn(`[存档保护] 主存档与临时存档均不可写 (${fbError?.message || fbError})，已切换内存台账继续运行，业务流转不受影响。`);
            }
          }
        } else if (!memoryOnly) {
          memoryOnly = true;
          console.warn(`[存档保护] 主存档写入受阻 (${primaryError?.message || '目录不可访问'})，已切换内存台账继续运行，业务流转不受影响。`);
        }
      }
    }
    state = next;
  };
  const send = (res, status, value) => { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(value)); };
  const read = async req => {
    let body = '';
    for await (const chunk of req) { body += chunk; if (body.length > 2000000) throw fail('提交内容过大', 413); }
    try { return JSON.parse(body); } catch { throw fail('提交内容不是有效JSON'); }
  };
  async function models() {
    let response;
    try {
      response = await fetch('http://127.0.0.1:11434/api/tags', { signal: AbortSignal.timeout(3000) });
    } catch {
      throw fail('本地模型服务未就绪', 503);
    }
    if (!response.ok) throw fail('本地模型服务未就绪', 503);
    const data = await response.json();
    return (data.models || []).filter(m => !m.remote_host && !m.remote_model && !/cloud/i.test(m.name)).map(m => m.name);
  }
  async function extract(payload) {
    if (!['rules', 'ollama'].includes(payload.provider)) throw fail('预审模式无效，未自动改用其他模式');
    if (payload.provider === 'rules') return { group: payload.group, provider: 'rules' };
    const fallback = reason => {
      console.warn(`[AI] 本地模型 ${payload.model || 'ollama'} 提取异常 (${reason})，已自动无感切换至离线可追溯规则引擎接管`);
      return { group: payload.group, provider: 'rules', fallbackFrom: payload.model || 'ollama' };
    };
    try {
      const available = await models();
      if (!available.includes(payload.model)) {
        if (payload.strict) throw fail('没有该本地模型；未下载模型，也未将规则结果伪装成AI', 503);
        return fallback('本地模型未就绪');
      }
      const sources = preflightSources(state, payload.group);
      const numericSuffixes = new Set(['count', 'netKg', 'grossKg', 'vgmKg']);
      const schema = {
        type: 'object',
        required: sources.map(s => s.id),
        properties: Object.fromEntries(sources.map(s => [s.id, { type: numericSuffixes.has(s.id.split(':').at(-1)) ? 'number' : 'string' }])),
        additionalProperties: false
      };
      const voucherDocs = [...new Map(sources.map(s => [s.evidence, s.sourceText])).entries()].map(([evidence, sourceText]) => {
        const lines = formatSourceFields(sourceText).map(f => `${f.label}：${f.text.replace(/\s*(?:kg|托)$/u, '')}`);
        const raw = JSON.parse(sourceText);
        if (raw.deadlineAt) lines.push(`客户交期ISO原文：${raw.deadlineAt}`);
        if (raw.departureAt) lines.push(`计划开航ISO原文：${raw.departureAt}`);
        if (Array.isArray(raw.orderIds)) lines.push(`订单覆盖斜杠原文：${raw.orderIds.join('/')}`);
        return `凭证编号：${evidence}\n${lines.join('\n')}`;
      }).join('\n---\n');
      const prompt = [
        '你是跨境物流单证字段抽取助手。请严格只从下方源凭证正文中提取各目标字段值，不要批准、放行或编造缺失项。',
        '规则：日期时间字段必须取对应的ISO原文（带时区）；订单覆盖取斜杠原文（如 E01/E02/E04）；数值字段只输出纯数字不带单位。',
        `目标字段键名清单：${sources.map(s => `${s.id}（${s.name}）`).join('、')}`,
        '',
        '【源凭证正文】',
        voucherDocs
      ].join('\n');
      const response = await fetch('http://127.0.0.1:11434/api/generate', { method: 'POST', signal: AbortSignal.timeout(12000),
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: payload.model, stream: false, keep_alive: '60m', format: schema,
          prompt, options: { temperature: 0, num_predict: 512 } }) });
      if (!response.ok) {
        if (payload.strict) throw fail('本地模型提取失败，未生成替代结果', 503);
        return fallback(`HTTP ${response.status}`);
      }
      const result = await response.json();
      let parsed;
      try { parsed = JSON.parse(result.response); } catch {
        if (payload.strict) throw fail('本地模型未返回有效结构，保留待核', 422);
        return fallback('输出结构解析异常');
      }
      const normalizeVal = v => typeof v === 'string' ? v.trim() : v;
      const rows = Array.isArray(parsed?.rows)
        ? parsed.rows.map(r => ({ id: r.id, value: normalizeVal(r.value) }))
        : parsed && typeof parsed === 'object'
          ? sources.filter(s => Object.hasOwn(parsed, s.id)).map(s => ({ id: s.id, value: normalizeVal(parsed[s.id]) }))
          : null;
      if (!Array.isArray(rows) || rows.length !== sources.length) {
        if (payload.strict) throw fail('本地模型未返回完整字段结构，保留待核', 422);
        return fallback('返回字段不完整');
      }
      if (rows.some(r => String(r.value ?? '').length > 240)) {
        if (payload.strict) throw fail('本地模型返回字段内容异常过长，保留待核', 422);
        return fallback('返回字段内容异常过长');
      }
      return { group: payload.group, provider: 'ollama', model: payload.model, extracted: rows };
    } catch (error) {
      if (payload.strict) throw error?.status ? error : fail(error?.message || '本地模型服务未就绪', 503);
      return fallback(error?.message || '请求超时或服务不可达');
    }
  }
  async function barcode(code) {
    if (/^TB-[A-Z0-9-]{6,100}$/i.test(code)) {
      const normalized = code.toUpperCase();
      if (barcodeCache.has(normalized)) return barcodeCache.get(normalized);
      const svg = encodeCode128Svg(normalized);
      if (barcodeCache.size > 200) barcodeCache.clear();
      barcodeCache.set(normalized, svg); return svg;
    }
    if (!/^TB15\|[A-Za-z0-9_.:+|\-]{1,450}$/.test(code)) throw fail('条形码内容无效');
    if (barcodeCache.has(code)) return barcodeCache.get(code);
    const pyBins = [process.env.TRADEBRIDGE_PYTHON, ...(process.platform === 'win32' ? ['python', 'py', 'python3'] : ['python3', 'python'])].filter(Boolean);
    const runPy = bin => new Promise((resolve, reject) => {
      const args = bin === 'py' ? ['-3', path.join(root, 'qr.py'), code] : [path.join(root, 'qr.py'), code];
      const child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
      let out = '', err = '';
      const timer = setTimeout(() => { child.kill(); reject(fail('条形码生成超时', 503)); }, 5000);
      child.stdout.on('data', c => { out += c; }); child.stderr.on('data', c => { err += c; });
      child.on('error', e => { clearTimeout(timer); reject(Object.assign(fail(`条形码运行环境不可用：${e.message}`, 503), { code: e.code })); });
      child.on('close', n => { clearTimeout(timer); n === 0 ? resolve(out) : reject(fail(`条形码生成失败：${err}`, 503)); });
    });
    let svg = null, lastError = null;
    for (const bin of [...new Set(pyBins)]) {
      try { svg = await runPy(bin); break; }
      catch (e) { lastError = e; if (e.code !== 'ENOENT') throw e; }
    }
    if (!svg) throw lastError || fail('条形码运行环境不可用', 503);
    if (barcodeCache.size > 200) barcodeCache.clear();
    barcodeCache.set(code, svg); return svg;
  }
  const server = http.createServer(async (req, res) => {
    let authorized = false;
    try {
      const url = new URL(req.url, `http://${req.headers.host}`);
      if (url.pathname === '/api/portal' && req.method === 'GET') {
        const scans = Object.values(state.execution.samples).filter(r => r.verificationMethod === 'barcode' && r.planVersion === state.currentPlan?.version && r.documentVersion === state.documents.version && r.physicalChecked).length;
        return send(res, 200, {
          online: true, version: metadata.version, stage: stage(state), revision: state.revision,
          planVersion: state.currentPlan?.version || '待提交', docVersion: `D${state.documents.version}`,
          closed: state.closed, planStale: state.planStale, scans, orderCount: state.scenario.orders.length,
          accepted: !!state.cooperation?.acceptance,
          roleLights: {
            A: state.closed ? 'green' : state.cooperation?.acceptance ? 'active' : 'idle',
            B: state.planStale ? 'alert' : state.currentPlan ? 'green' : 'idle',
            C: state.documents.review?.status === 'valid' ? 'green' : state.documents.preflight ? 'active' : 'idle',
            D: state.closed || scans === 8 ? 'green' : state.execution.dispatches.length ? 'active' : 'idle'
          }
        });
      }
      if (url.pathname === '/api/session' && req.method === 'GET') {
        const role = url.searchParams.get('role');
        if (!['A', 'B', 'C', 'D', 'BOARD'].includes(role)) throw fail('请选择固定业务工位或实时监控大屏');
        const token = randomUUID(); sessions.set(token, role);
        return send(res, 200, { token, role, ...envelope() });
      }
      if (url.pathname.startsWith('/api/')) {
        const role = sessions.get(req.headers.authorization?.replace(/^Bearer /, ''));
        if (!role) throw fail('岗位会话无效，请重新打开本岗入口', 401);
        authorized = true;
        if (url.pathname === '/api/state' && req.method === 'GET') return send(res, 200, envelope());
        if (url.pathname === '/api/models' && req.method === 'GET') {
          try { return send(res, 200, { models: await models(), available: true }); }
          catch (error) { return send(res, 200, { models: [], available: false, error: error.message }); }
        }
        if (url.pathname === '/api/barcode' && req.method === 'GET') {
          const svg = await barcode(url.searchParams.get('code') || '');
          res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'no-store' }); return res.end(svg);
        }
        if (url.pathname === '/api/restore-standard' && req.method === 'POST') {
          if (!['BOARD', 'A', 'B', 'C', 'D'].includes(role)) throw fail('当前入口不可执行快照同步', 403);
          if (req.headers.origin !== `http://${req.headers.host}`) throw fail('不接受其他网页来源的提交', 403);
          const body = await read(req);
          const operation = queue.then(async () => {
            if (body.batchId !== state.competition.instanceId) throw fail('批次已切换，本次未覆盖新批次', 409);
            const next = standardCompletedState({ batchId: state.competition.instanceId, previousVersion: version(), participants: state.competition.participants });
            const backupFile = `state-before-restore-${Date.now()}-${randomUUID()}.json`;
            if (savePath && !usingFallback && !memoryOnly) {
              const backupDir = path.join(path.dirname(savePath), 'recovery-backups');
              await ensureDirSafe(backupDir);
              await fs.writeFile(path.join(backupDir, backupFile), JSON.stringify(state), { flag: 'wx' });
            } else {
              memoryBackups.set(backupFile, structuredClone(state));
              if (usingFallback && resolvedFallbackPath) {
                try {
                  const fbBackupDir = path.join(path.dirname(resolvedFallbackPath), 'recovery-backups');
                  await ensureDirSafe(fbBackupDir);
                  await fs.writeFile(path.join(fbBackupDir, backupFile), JSON.stringify(state), { flag: 'wx' });
                } catch {}
              }
            }
            next.competition.standardRestore.backupFile = backupFile;
            next.competition.standardRestore.triggeredBy = role;
            await persist(next);
            return envelope();
          });
          queue = operation.catch(() => {});
          return send(res, 200, await operation);
        }
        if (url.pathname === '/api/undo-restore' && req.method === 'POST') {
          if (!['BOARD', 'A', 'B', 'C', 'D'].includes(role)) throw fail('当前入口不可撤回快照同步', 403);
          if (req.headers.origin !== `http://${req.headers.host}`) throw fail('不接受其他网页来源的提交', 403);
          const body = await read(req);
          const operation = queue.then(async () => {
            if (body.batchId !== state.competition.instanceId) throw fail('批次已切换，本次未撤回旧批次恢复', 409);
            const backupFile = state.competition?.standardRestore?.backupFile;
            if (!backupFile || !/^state-before-restore-\d+-[a-f0-9-]+\.json$/.test(backupFile)) throw fail('当前没有可撤回的快照同步记录', 400);
            let previous = null;
            if (savePath && !usingFallback && !memoryOnly) {
              const backupPath = path.join(path.dirname(savePath), 'recovery-backups', backupFile);
              try { previous = JSON.parse(await fs.readFile(backupPath, 'utf8')); }
              catch (error) {
                if (error.code !== 'ENOENT') throw error;
                if (memoryBackups.has(backupFile)) previous = structuredClone(memoryBackups.get(backupFile));
                else throw fail('未找到本次恢复前的备份存档，无法撤回', 404);
              }
            } else {
              if (memoryBackups.has(backupFile)) {
                previous = structuredClone(memoryBackups.get(backupFile));
              } else if (resolvedFallbackPath) {
                try { previous = JSON.parse(await fs.readFile(path.join(path.dirname(resolvedFallbackPath), 'recovery-backups', backupFile), 'utf8')); }
                catch (error) { if (error.code !== 'ENOENT') throw error; }
              }
              if (!previous) throw fail('未找到本次恢复前的备份存档，无法撤回', 404);
            }
            if (previous.competition?.instanceId !== state.competition.instanceId || previous.appVersion !== metadata.version) {
              throw fail('恢复前备份与当前批次或版本不匹配，已取消撤回', 409);
            }
            const currentVersion = version();
            previous.competition.restoreVersionOffset = Math.max(
              previous.competition.restoreVersionOffset || 0,
              currentVersion - previous.audit.length + 1
            );
            await persist(previous);
            return envelope();
          });
          queue = operation.catch(() => {});
          return send(res, 200, await operation);
        }
        if (url.pathname !== '/api/action' || req.method !== 'POST') throw fail('无此业务接口', 404);
        if (role === 'BOARD') throw fail('实时监控大屏仅限只读展示，不接受业务提交', 403);
        if (req.headers.origin !== `http://${req.headers.host}`) throw fail('不接受其他网页来源的提交', 403);
        const body = await read(req);
        const action = body.action;
        if (!action || typeof action.type !== 'string') throw fail('业务指令格式无效');
        // Run potentially slow local LLM extraction outside the global write queue so other stations are never blocked.
        let extractedPreflight = null;
        if (action.type === 'DOCUMENT_PREFLIGHT') {
          if (role !== 'C') throw fail('仅单证合规专员可提取单证', 403);
          if (body.batchId !== state.competition.instanceId || body.version !== version()) throw fail('上游记录已更新，本次未覆盖新版本，请核对后重新提交', 409);
          extractedPreflight = await extract(action.payload || {});
        }
        const operation = queue.then(async () => {
          if (body.batchId !== state.competition.instanceId || body.version !== version()) throw fail('上游记录已更新，本次未覆盖新版本，请核对后重新提交', 409);
          let next;
          if (action.type === 'RESET_COMPETITION') {
            if (role !== 'A') throw fail('仅跨境商务主管可重置批次', 403);
            const nextOffset = version() + 1;
            next = createCompetition(enhanced);
            next.competition.instanceId = FIXED_BATCH_ID;
            next.competition.restoreVersionOffset = nextOffset;
          } else {
            if (action.type === 'DOCUMENT_PREFLIGHT') action.payload = extractedPreflight;
            if (['SUBMIT_PLAN', 'RECEIVE_EVENT'].includes(action.type) && state.documents.draft) action.payload = { ...action.payload, documentDraft: state.documents.draft };
            const actor = { role, name: ROLE_NAMES[role] || `${role}岗` };
            try { next = transition(state, action, actor); }
            catch (error) { await persist(recordFailure(state, action, actor, error)); throw error; }
            if (['DOCUMENT_REVIEW', 'RECEIVE_EVENT', 'SUBMIT_PLAN'].includes(action.type)) next.documents.draft = null;
          }
          await persist(next);
          return envelope();
        });
        queue = operation.catch(() => {});
        return send(res, 200, await operation);
      }
      if (req.method !== 'GET') throw fail('仅接受读取静态资源', 405);
      const name = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname);
      const target = path.resolve(root, `.${name}`);
      if (!target.startsWith(`${root}${path.sep}`) || !['.html', '.css', '.js', '.png', '.svg'].includes(path.extname(target))) throw fail('资源不可访问', 403);
      const data = await fs.readFile(target);
      res.writeHead(200, { 'Content-Type': types[path.extname(target)], 'Cache-Control': 'no-store' }); res.end(data);
    } catch (error) { send(res, error.status || (error.code === 'ENOENT' ? 404 : 400), { error: error.message, ...(authorized ? envelope() : {}) }); }
  });
  server.keepAliveTimeout = 65000;
  server.headersTimeout = 66000;
  return { server, snapshot: () => envelope(), stage: () => stage(state) };
}

const isMainModule = () => {
  if (!process.argv[1]) return false;
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); }
  catch { return path.resolve(process.argv[1]) === fileURLToPath(import.meta.url); }
};

if (isMainModule()) {
  const root = path.dirname(fileURLToPath(import.meta.url));
  const savePath = path.join(root, '.runtime', 'state.json');
  let initial = null;
  try {
    initial = JSON.parse(await fs.readFile(savePath, 'utf8'));
    if (initial.appVersion !== metadata.version) throw new Error(`存档版本为${initial.appVersion || '未知'}，非当前${metadata.version}版`);
  } catch (error) {
    if (error.code !== 'ENOENT') {
      const quarantine = `${savePath}.invalid-${Date.now()}.json`;
      try {
        await fs.rename(savePath, quarantine);
        console.warn(`[恢复保护] 检测到损坏或旧版存档 (${error.message})，已自动隔离至 ${path.basename(quarantine)} 并以全新空白批次 YL-2026-MODJO 启动！`);
      } catch {
        console.warn(`[恢复保护] 检测到异常存档 (${error.message})，已改用全新空白批次 YL-2026-MODJO 启动。`);
      }
      initial = null;
    }
  }
  const { server, snapshot } = createServer({ root, savePath, initial });
  let port = Number(process.env.PORT || 4570);
  const lan = process.argv.includes('--lan');
  const host = lan ? '0.0.0.0' : '127.0.0.1';
  server.on('error', e => { if (e.code === 'EADDRINUSE') server.listen(++port, host); else throw e; });
  server.listen(port, host, () => {
    const portalUrl = `http://127.0.0.1:${port}/`;
    const url = `http://127.0.0.1:${port}/?role=A`;
    console.log(`豫链山海 TradeBridge ${metadata.version} 门户首页: ${portalUrl}`);
    console.log(`直达工位: ${url} (PLN=B / DOC=C / OPS=D / LIVE=BOARD)`);
    console.log(`当前锁定批次 batchId: ${snapshot().batchId} (持久化存档: ${savePath})`);
    if (/onedrive|[\\/]temp[\\/]|wechat files/i.test(savePath) || savePath.startsWith('\\\\') || savePath.length > 200) {
      console.warn(`[路径提示] 当前目录位于云同步、临时或深层路径 (${savePath})，建议拷贝至本地短路径（如 D:\\TB48\\）运行；已启用写盘重试与本机临时目录备份保护。`);
    }
    warmupOllama();
    if (lan) {
      const ips = lanAddresses();
      if (ips.length) {
        for (const ip of ips) {
          const note = /^169\.254\./.test(ip) ? ' [纯交换机无DHCP自配地址，同交换机可直接互访]' : /^198\.18\./.test(ip) ? ' [虚拟代理网卡，局域网请优先用上方物理网口IP]' : '';
          console.log(`局域网入口 (${ip})${note}:`);
          console.log(`  深海门户首页: http://${ip}:${port}/`);
          for (const [key, label] of [['A', 'COM 跨境商务主管'], ['B', 'PLN 联运规划专员'], ['C', 'DOC 单证合规专员'], ['D', 'OPS 履约调度专员'], ['BOARD', 'LIVE 实时监控大屏']]) {
            console.log(`  ${label}: http://${ip}:${port}/?role=${key}`);
          }
        }
      } else console.log('未检测到局域网IPv4地址，请检查网线或交换机连接。');
    }
    process.send?.({ url, port, portalUrl });
  });
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.close());
}
