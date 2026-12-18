import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { createServer } from '../scripts/four-host-server.mjs';
import { documents } from './fixtures.mjs';
import { finalPlan } from './cooperation-fixtures.mjs';
import { currentBarcodeSamples } from '../src/core/workflow.js';
import { scanRejectStats } from '../src/core/enhancements.js';

async function startTestServer(t, { initial, savePath, fallbackSavePath }) {
  const root = path.dirname(savePath);
  const service = createServer({ root, savePath, initial, fallbackSavePath });
  service.server.listen(0, '127.0.0.1');
  await once(service.server, 'listening');
  t.after(async () => {
    service.server.closeAllConnections();
    await new Promise(resolve => service.server.close(resolve));
  });
  const base = `http://127.0.0.1:${service.server.address().port}`;
  const session = await (await fetch(`${base}/api/session?role=D`)).json();
  const postScan = async (code) => {
    const snap = await (await fetch(`${base}/api/state`, {
      headers: { Authorization: `Bearer ${session.token}` }
    })).json();
    const res = await fetch(`${base}/api/action`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: base,
        Authorization: `Bearer ${session.token}`
      },
      body: JSON.stringify({
        batchId: snap.batchId,
        version: snap.version,
        action: {
          type: 'SCAN_SAMPLE',
          payload: { code, physicalChecked: true },
          reason: '写盘容错回归测试扫码核验'
        }
      })
    });
    return { status: res.status, body: await res.json() };
  };
  return { service, base, session, postScan };
}

test('4.8.0 写盘防爆：中途主存档目录失效/不可写时自动降级临时存档，扫码放行与错柜拦截绝不报 mkdir/ENOENT', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'tb48-persist-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const runtimeDir = path.join(dir, '.runtime');
  const savePath = path.join(runtimeDir, 'state.json');
  const fallbackSavePath = path.join(dir, 'fallback', 'state-4.8.0.json');

  const api = await startTestServer(t, { initial: documents(finalPlan()), savePath, fallbackSavePath });

  // 1. 正常状态扫 E01 放行，主存档正常写入且无残留 .tmp 文件
  const first = await api.postScan('TB-YL26-O-E01-C01');
  assert.equal(first.status, 200);
  assert.equal(currentBarcodeSamples(first.body.state).length, 1);
  const runtimeEntries = await fs.readdir(runtimeDir);
  assert.deepEqual(runtimeEntries, ['state.json']);

  // 2. 模拟运行中途主存档目录突然失效/被阻断（把 .runtime 删除并换成同名只读文件阻断 mkdir）
  await fs.rm(runtimeDir, { recursive: true, force: true });
  await fs.writeFile(runtimeDir, 'blocked-by-os');

  // 3. 此时扫 E04 旧原码：应返回真实业务错柜拦截提示并记入审计，绝不返回 mkdir/ENOENT
  const wrongScan = await api.postScan('TB-YL26-O-E04-C02');
  assert.equal(wrongScan.status, 400);
  assert.match(wrongScan.body.error, /原箱唛标签与当前柜位不符/);
  assert.doesNotMatch(wrongScan.body.error, /ENOENT|mkdir/);
  assert.equal(scanRejectStats(wrongScan.body.state).wrongDistinctCount, 1);

  // 4. 接着扫 E04 更正码与 E03 原码：应正常放行并写入降级临时存档
  const fixedScan = await api.postScan('TB-YL26-P2-E04-C01');
  assert.equal(fixedScan.status, 200);
  assert.equal(currentBarcodeSamples(fixedScan.body.state).length, 2);
  const thirdScan = await api.postScan('TB-YL26-O-E03-C02');
  assert.equal(thirdScan.status, 200);
  assert.equal(currentBarcodeSamples(thirdScan.body.state).length, 3);

  const fallbackSaved = JSON.parse(await fs.readFile(fallbackSavePath, 'utf8'));
  assert.equal(currentBarcodeSamples(fallbackSaved).length, 3);
  assert.equal(scanRejectStats(fallbackSaved).wrongDistinctCount, 1);

  // 4b. 降级模式下，隐藏快照同步与撤回也应无缝可用
  const boardSession = await (await fetch(`${api.base}/api/session?role=BOARD`)).json();
  const restoreRes = await fetch(`${api.base}/api/restore-standard`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: api.base, Authorization: `Bearer ${boardSession.token}` },
    body: JSON.stringify({ batchId: boardSession.batchId })
  });
  assert.equal(restoreRes.status, 200);
  const restoreBody = await restoreRes.json();
  assert.equal(restoreBody.state.closed, true);
  const undoRes = await fetch(`${api.base}/api/undo-restore`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: api.base, Authorization: `Bearer ${boardSession.token}` },
    body: JSON.stringify({ batchId: boardSession.batchId })
  });
  assert.equal(undoRes.status, 200);
  const undoBody = await undoRes.json();
  assert.equal(currentBarcodeSamples(undoBody.state).length, 3);

  // 5. 主存档目录恢复可用后，下次提交自动恢复写回主存档
  await fs.rm(runtimeDir, { force: true });
  await fs.mkdir(runtimeDir, { recursive: true });
  const recoveredScan = await api.postScan('TB-YL26-O-E05-C03');
  assert.equal(recoveredScan.status, 200);
  assert.equal(currentBarcodeSamples(recoveredScan.body.state).length, 4);
  const primarySaved = JSON.parse(await fs.readFile(savePath, 'utf8'));
  assert.equal(currentBarcodeSamples(primarySaved).length, 4);
});

test('4.8.0 写盘防爆：启动与运行期主存档和临时存档全部不可写时仍保持内存台账连续运行', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'tb48-memonly-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const blockedPrimary = path.join(dir, 'blocked-primary');
  const blockedFallback = path.join(dir, 'blocked-fallback');
  await fs.writeFile(blockedPrimary, 'block');
  await fs.writeFile(blockedFallback, 'block');

  const api = await startTestServer(t, {
    initial: documents(finalPlan()),
    savePath: path.join(blockedPrimary, 'state.json'),
    fallbackSavePath: path.join(blockedFallback, 'state.json')
  });

  const ok = await api.postScan('TB-YL26-O-E01-C01');
  assert.equal(ok.status, 200);
  assert.equal(currentBarcodeSamples(ok.body.state).length, 1);

  const wrong = await api.postScan('TB-YL26-O-E02-C02');
  assert.equal(wrong.status, 400);
  assert.match(wrong.body.error, /原箱唛标签与当前柜位不符/);
  assert.equal(scanRejectStats(wrong.body.state).wrongDistinctCount, 1);
});
