import test from 'node:test';
import assert from 'node:assert/strict';
import { scenario, act, planned, dispatched, delivered, replanned } from './fixtures.mjs';
import { optimize } from '../src/core/optimizer.js';
import { applyEvent } from '../src/core/events.js';
import { expectedFinance } from '../src/core/finance.js';
import { hydrateTraining, validApproval, dispatchProblems, sampleTasks } from '../src/core/workflow.js';
import { exhaustiveCost } from './oracle.mjs';

test('B不能修改客户售价、最低贡献与上级审批限额', () => {
  const s = planned(), next = structuredClone(s.scenario); next.commercial.additionalAuthorityCents = 99999999;
  assert.throws(() => act(s, 'B', 'UPDATE_SCENARIO', { scenario: next }), /授权/);
});

test('派运门禁重新计算样箱与VGM条件，不信手填已解决布尔值', () => {
  const s = dispatched(), task = sampleTasks(s)[0];
  s.execution.samples[task.id].resolution = '隔离待处理'; s.execution.samples[task.id].resolved = true;
  assert(dispatchProblems(s).some(r => r.includes(task.order)));
  s.execution.loading.C01.vgmG = 1;
  assert(dispatchProblems(s).some(r => r.includes('C01理货')));
});

test('全部返空证据未齐时，实际箱费和实际直接成本为未知而不是零', () => {
  const s = dispatched(), f = expectedFinance(s);
  assert.equal(f.actualBoxCents, null); assert.equal(f.actualCostCents, null);
  const done = delivered(); assert.equal(expectedFinance(done).actualBoxCents, 0); assert.equal(expectedFinance(done).actualCostCents, 1730000);
});

test('未签收不能返空，缺失费用凭证不能核销', () => {
  let s = replanned(); s = act(s, 'teacher', 'CLOCK', { at: s.scenario.materials.batchCloseAt });
  assert.throws(() => act(s, 'D', 'RETURN', { containerId: 'C01', returnAt: '2026-11-15T09:00:00+03:00', freeUntilAt: '2026-11-16T09:00:00+03:00', dailyFeeCents: 12000, reference: 'RET-C01' }), /未全部签收/);
  assert.throws(() => act(s, 'D', 'LEDGER', { originalPaidCents: 1700000, replacementPaidCents: 280000, refundReceivedCents: 250000, cancellationCents: null, otherCents: 0, boxFeeCents: 0 }), /整数/);
});

test('未确认退款的导出存档可导入，但不能恢复旧授权', () => {
  let s = replanned(); const next = structuredClone(s.scenario); next.replan.confirmedRefundCents = null;
  s = act(s, 'teacher', 'UPDATE_SCENARIO', { scenario: next });
  const imported = hydrateTraining(s); assert.equal(imported.scenario.replan.confirmedRefundCents, null); assert.equal(validApproval(imported), false);
});

test('联合运力与运价变化仍与独立穷举一致，可改变合柜及承运服务', () => {
  let s = scenario('enhanced'); const initial = optimize(s).plans[0];
  s = applyEvent(s, { type: 'capacity_change', serviceId: 'S2', containerType: '20GP', value: 0 }, initial);
  const middle = optimize(s).plans[0]; assert.equal(middle.costCents, exhaustiveCost(s));
  s = applyEvent(s, { type: 'price_change', serviceId: 'S2', containerType: '40GP', value: 1350000 }, middle);
  const final = optimize(s).plans[0]; assert.equal(final.costCents, exhaustiveCost(s));
  assert(final.containers.some(c => c.serviceId === 'S5')); assert(final.costCents > initial.costCents);
});
