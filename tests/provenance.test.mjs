import test from 'node:test';
import assert from 'node:assert/strict';
import { act, planned, delivered, scenario } from './fixtures.mjs';
import { optimize, arithmeticReference } from '../src/core/optimizer.js';
import { expectedFinance, ledgerProblems } from '../src/core/finance.js';
import { time } from '../src/core/values.js';

test('备选方案明确不是原模型的全局最优，不把选择备选标成最优', () => {
  const r = optimize(scenario('base'));
  assert.equal(r.plans[0].optimality, 'global_optimum'); assert.equal(r.plans[1].optimality, 'alternative');
  let s = planned(); s = act(s, 'B', 'SOLVE'); s = act(s, 'B', 'SUBMIT_PLAN', { index: 1 }); assert.equal(s.currentPlan.optimality, 'alternative');
});

test('不把越界日历日期自动滚入下月，也不接受无时区日期', () => {
  assert.throws(() => time('2026-02-30T09:00:00+03:00'), /日历/);
  assert.throws(() => time('2026-11-14 09:00:00'), /时区/);
  assert.equal(time('2026-11-14T09:00:00+03:00'), time('2026-11-14T14:00:00+08:00'));
});

test('三小柜参考从当前报价计算，但不伪称物理装载已可行', () => {
  const s = scenario('base'), r = optimize(s), ref = arithmeticReference(s, r.plans[0]);
  assert.equal(ref.costCents, 2000000); assert.equal(ref.percentage, 15); assert.equal(ref.feasibleLoadingProven, false);
});

test('现金退款与已确认退款分开：未到账增加应收，不直接包装成已核清', () => {
  let s = delivered(); s = act(s, 'D', 'LEDGER', { originalPaidCents: 1700000, replacementPaidCents: 280000, refundReceivedCents: 0, cancellationCents: 0, otherCents: 0, boxFeeCents: 0, originalReference: 'M11-PAY01', replacementReference: 'M11-PAY02', refundReference: '退款尚未到账确认', chargesReference: 'M08' });
  const f = expectedFinance(s); assert.equal(f.cashNetCents, 1980000); assert.equal(f.refundReceivableCents, 250000); assert(ledgerProblems(s).some(r => r.includes('退款')));
});
