import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createServer } from '../dist/server.mjs';
import { finalPlan } from './cooperation-fixtures.mjs';
import { sampleBarcode, sampleCode } from '../src/core/enhancements.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const version = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8')).version;
assert.ok(typeof version === 'string' && version.length > 0);
const report = { passed: false, checkedAt: new Date().toISOString(), version,
  serverSha256: crypto.createHash('sha256').update(await fs.readFile(path.join(root, 'dist/server.mjs'))).digest('hex') };
const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'tradebridge-api-'));
const savePath = path.join(temporary, 'state.json');
const runtime = createServer({ root: path.join(root, 'dist'), initial: finalPlan(), savePath });
await new Promise(r => runtime.server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${runtime.server.address().port}`, sessions = {}, checks = [];
const get = async (role, url = '/api/state') => (await fetch(origin + url, { headers: { Authorization: `Bearer ${sessions[role].token}` } })).json();
async function post(role, action, old = null) {
  const snapshot = old || await get(role);
  const response = await fetch(origin + '/api/action', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin, Authorization: `Bearer ${sessions[role].token}` }, body: JSON.stringify({ version: snapshot.version, batchId: snapshot.batchId, action, actor: { role: 'A' } }) });
  return { status: response.status, body: await response.json() };
}
try {
  for (const role of ['A', 'B', 'C', 'D']) sessions[role] = await (await fetch(`${origin}/api/session?role=${role}`)).json();
  assert.equal(new Set(Object.values(sessions).map(s => s.batchId)).size, 1); checks.push('four-role-same-batch');
  const denied = await fetch(origin + '/api/state'); const deniedBody = await denied.json();
  assert.equal(denied.status, 401); assert.equal(deniedBody.state, undefined); checks.push('unauthenticated-state-not-disclosed');
  let result = await post('B', { type: 'APPROVE', payload: { evidence: 'E-M01' }, reason: '越权反例' });
  assert.equal(result.status, 400); assert.ok(result.body.error.includes('岗位不能')); assert.equal(result.body.state.audit.at(-1).actor, 'B'); checks.push('server-role-enforcement');
  const old = await get('C');
  result = await post('C', { type: 'DOCUMENT_PREFLIGHT', payload: { group: 'order:E03', provider: 'rules', extracted: [{ value: 'FAKE' }] }, reason: 'C读取本组原始凭证' });
  assert.equal(result.status, 200); assert.equal(result.body.state.documents.preflight.rows.find(r => r.id.endsWith(':count')).value, '4'); checks.push('server-recomputes-rules');
  const stale = await post('A', { type: 'RECORD_RESOURCE_USE', payload: { baselinePages: 8, actualPages: 3, reference: 'TEST' }, reason: '旧版本反例' }, old);
  assert.equal(stale.status, 409); assert.equal(stale.body.state.resourceUse, undefined); checks.push('stale-write-rejected');
  const initialSaved = JSON.parse(await fs.readFile(savePath, 'utf8'));
  assert.equal(initialSaved.competition.instanceId, sessions.A.batchId); checks.push('startup-blank-state-persisted');
  const before = await get('C');
  result = await post('C', { type: 'DOCUMENT_PREFLIGHT', payload: { group: 'order:E03', provider: 'ollama', model: 'not-installed' }, reason: '本地模型异常自动兜底测试' });
  assert.equal(result.status, 200); assert.equal(result.body.state.documents.preflight.provider, 'rules'); assert.equal(result.body.state.documents.preflight.fallbackFrom, 'not-installed'); checks.push('unavailable-ai-auto-rules-fallback');
  const strictFail = await post('C', { type: 'DOCUMENT_PREFLIGHT', payload: { group: 'order:E03', provider: 'ollama', model: 'not-installed', strict: true }, reason: '严格模式拒伪装测试' });
  assert.equal(strictFail.status, 503); assert.equal((await get('C')).state.documents.preflight.provider, 'rules'); checks.push('strict-mode-no-fake-ai');
  const s = (await get('D')).state, code = sampleCode(s, s.cooperation.originalSamples[0]);
  const svgResponse = await fetch(origin + `/api/barcode?code=${encodeURIComponent(code)}`, { headers: { Authorization: `Bearer ${sessions.D.token}` } });
  const svg = await svgResponse.text(); assert.equal(svgResponse.status, 200); assert.ok(svg.includes('<svg') && svg.includes('shape-rendering="crispEdges"')); checks.push('qr-encoder');
  const code128 = sampleBarcode(s, s.cooperation.originalSamples[0]);
  const bc128Response = await fetch(origin + `/api/barcode?code=${encodeURIComponent(code128)}`, { headers: { Authorization: `Bearer ${sessions.D.token}` } });
  const bc128Svg = await bc128Response.text(); assert.equal(bc128Response.status, 200); assert.ok(bc128Svg.includes('<svg') && bc128Svg.includes('data-symbology="code128"') && bc128Svg.includes('shape-rendering="crispEdges"')); checks.push('code128-encoder');
  const saved = JSON.parse(await fs.readFile(savePath, 'utf8')); assert.equal(saved.documents.preflight.rows.length, 8); assert.equal(saved.competition.instanceId, s.competition.instanceId); checks.push('atomic-persistence');
  const privateFile = await fetch(origin + '/.runtime/state.json'); assert.notEqual(privateFile.status, 200); checks.push('private-files-blocked');
  sessions.BOARD = await (await fetch(`${origin}/api/session?role=BOARD`)).json();
  assert.equal(sessions.BOARD.batchId, sessions.A.batchId);
  const boardWrite = await post('BOARD', { type: 'RECORD_RESOURCE_USE', payload: { baselinePages: 8, actualPages: 3, reference: 'X' }, reason: '看板越权写反例' });
  assert.equal(boardWrite.status, 403); checks.push('board-readonly-enforced');
  const modelsInfo = await get('C', '/api/models');
  if (modelsInfo.available && modelsInfo.models.length) {
    const modelName = modelsInfo.models[0];
    const aiRes = await post('C', { type: 'DOCUMENT_PREFLIGHT', payload: { group: 'order:E02', provider: 'ollama', model: modelName }, reason: '实测本地离线Ollama模型字段提取' });
    assert.equal(aiRes.status, 200, aiRes.body?.error);
    assert.equal(aiRes.body.state.documents.preflight.provider, 'ollama');
    assert.equal(aiRes.body.state.documents.preflight.model, modelName);
    assert.equal(aiRes.body.state.documents.preflight.rows.find(r => r.id === 'order:E02:container').value, 'C01');
    assert.equal(aiRes.body.state.documents.preflight.rows.find(r => r.id === 'order:E02:service').value, 'S2');
    assert.equal(aiRes.body.state.documents.preflight.rows.find(r => r.id === 'order:E02:count').value, '5');
    checks.push(`real-local-ollama:${modelName}`);
    report.localModelVerified = { model: modelName, group: 'order:E02', rows: aiRes.body.state.documents.preflight.rows.length };
  }
  report.passed = true;
  console.log(JSON.stringify({ passed: true, checks }));
} catch (error) {
  report.failure = error.stack;
  throw error;
} finally {
  runtime.server.closeAllConnections();
  await new Promise(r => runtime.server.close(r));
  await fs.rm(temporary, { recursive: true, force: true });
  report.checks = checks;
  if (process.env.WRITE_VALIDATION_REPORT === '1') {
    const outDir = path.join(root, `validation/${version}`);
    await fs.mkdir(outDir, { recursive: true });
    await fs.writeFile(path.join(outDir, 'four-host-api.json'), JSON.stringify(report, null, 2));
  }
}
