import test from 'node:test';
import assert from 'node:assert/strict';
import { act, documents } from './fixtures.mjs';
import { finalPlan } from './cooperation-fixtures.mjs';
import { currentBarcodeSamples, recordFailure } from '../src/core/workflow.js';
import { scanRejectStats } from '../src/core/enhancements.js';
import { scannerPanel, scannerEmergencyMarkup } from '../src/ui/enhancement-views.js';
import { shell } from '../src/ui/views.js';
import { boardShell } from '../src/ui/board-view.js';
import { sharedClient } from '../src/ui/shared-client.js';

test('4.5.0 扫码应急内置 10 码通道默认折叠、含 8 原码+2 更正码、不出现在大屏，且走真实门禁拦截与放行', () => {
  const beforeReview = finalPlan();
  const htmlBefore = scannerPanel(beforeReview, { scanPhysicalChecked: false, scannerEmergencyOpen: false });
  assert(htmlBefore.includes('<details class="scanner-emergency" data-panel="scanner-emergency">'), '应急通道默认必须折叠');
  assert(!htmlBefore.includes('data-panel="scanner-emergency" open'), '默认不应展开');
  assert(htmlBefore.includes('TB-YL26-O-E01-C01'), '应内置 E01 原码');
  assert(htmlBefore.includes('TB-YL26-O-E02-C02'), '应内置 E02 原码');
  assert(htmlBefore.includes('单证合规专员提交复核并签发更正箱唛后'), '单证未复核前不提前放出更正码按钮');

  let s = documents(finalPlan());
  const htmlAfter = scannerEmergencyMarkup(s, { scannerEmergencyOpen: true });
  assert(htmlAfter.includes('data-panel="scanner-emergency" open'), '展开态应保持 open');
  for (const code of [
    'TB-YL26-O-E01-C01', 'TB-YL26-O-E02-C02', 'TB-YL26-O-E03-C02', 'TB-YL26-O-E04-C02',
    'TB-YL26-O-E05-C03', 'TB-YL26-O-E06-C03', 'TB-YL26-O-E07-C04', 'TB-YL26-O-E08-C02',
    'TB-YL26-P2-E02-C01', 'TB-YL26-P2-E04-C01'
  ]) {
    assert(htmlAfter.includes(`data-code="${code}"`), `应包含内置应急码按钮: ${code}`);
  }

  // 实时监控大屏绝不渲染应急通道
  const boardHtml = boardShell(s, { role: 'BOARD', shared: true, saved: true, models: [] });
  assert(!boardHtml.includes('scanner-emergency'), '实时监控大屏不应渲染扫码应急通道');
  assert(!boardHtml.includes('emergency-scan'), '实时监控大屏不应包含应急核录按钮');

  // 模拟全部通过内置 10 码走 SCAN_SAMPLE：E02/E04 原码触发真实错柜拦截，更正码与其余 6 件全放行
  for (const wrongCode of ['TB-YL26-O-E02-C02', 'TB-YL26-O-E04-C02']) {
    try {
      act(s, 'D', 'SCAN_SAMPLE', { code: wrongCode, physicalChecked: true });
      assert.fail(`原码 ${wrongCode} 必须被门禁拦截`);
    } catch (err) {
      s = recordFailure(s, { type: 'SCAN_SAMPLE', payload: { code: wrongCode, physicalChecked: true }, reason: '应急通道测试旧码拦截' }, { role: 'D', name: '履约调度专员' }, err);
    }
  }
  for (const okCode of [
    'TB-YL26-O-E01-C01', 'TB-YL26-P2-E02-C01', 'TB-YL26-O-E03-C02', 'TB-YL26-P2-E04-C01',
    'TB-YL26-O-E05-C03', 'TB-YL26-O-E06-C03', 'TB-YL26-O-E07-C04', 'TB-YL26-O-E08-C02'
  ]) {
    s = act(s, 'D', 'SCAN_SAMPLE', { code: okCode, physicalChecked: true });
  }
  assert.equal(currentBarcodeSamples(s).length, 8, '应急通道走真实门禁后应达到 8/8 扫码放行');
  assert.equal(scanRejectStats(s).wrongDistinctCount, 2, '应保留 2 件真实错柜拦截记录');
});

test('4.5.0 人工复核备用通道自动预填回执号与目标柜号，免背长编码', () => {
  const s = documents(finalPlan());
  const html = shell(s, { role: 'D', view: 'fulfillment', subViews: { 'D:fulfillment': 'scan' }, saved: true, shared: true, models: [] });
  assert(html.includes('value="YL-CARGO-E01"'), '正常货件应预填 YL-CARGO-E01');
  assert(html.includes('value="YL-LABEL-P2-D3-E02"'), '换柜件 E02 应预填更正凭证号');
  assert(html.includes('value="YL-LABEL-P2-D3-E04"'), '换柜件 E04 应预填更正凭证号');
});

test('4.5.0 sharedClient 首次连接失败后仍自动轮询重连，从机先开不等手动刷新', async () => {
  const realFetch = globalThis.fetch;
  let calls = 0;
  let updated = null;
  let reconnected = 0;
  const fakeState = finalPlan();
  globalThis.fetch = async url => {
    calls++;
    if (calls === 1) throw new Error('ECONNREFUSED');
    if (String(url).startsWith('/api/session')) {
      return { ok: true, status: 200, json: async () => ({ token: 'tok-recovered', role: 'A', batchId: fakeState.competition.instanceId, version: 5, state: fakeState }) };
    }
    return { ok: true, status: 200, json: async () => ({ batchId: fakeState.competition.instanceId, version: 5, state: fakeState }) };
  };
  const client = sharedClient('A', v => { updated = v; }, () => {}, () => false, () => { reconnected++; });
  try {
    await assert.rejects(() => client.connect(), /ECONNREFUSED/);
    await new Promise(r => setTimeout(r, 950));
    assert(updated, '首次失败后 750ms 轮询应自动连上主机并推送状态');
    assert.equal(updated.version, 5);
    assert(reconnected >= 1, '应触发 onReconnect 回调');
  } finally {
    client.stop();
    globalThis.fetch = realFetch;
  }
});
