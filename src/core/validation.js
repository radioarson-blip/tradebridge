import { integer, requireValue, text, time, uniqueIds } from './values.js';
import { validateMaterialDeclarations } from './materials.js';

export function validateScenario(s, { allowIncomplete = false } = {}) {
  text(s.id, '情境编号');
  requireValue(s.schemaVersion === 1, '不支持的情境版本');
  requireValue(s.currency === 'USD', '第一版仅接受USD金额；不自动换算未知币种');
  requireValue(Array.isArray(s.orders) && s.orders.length >= 1 && s.orders.length <= 8, '第一版支持1至8张不可拆分订单');
  requireValue(Array.isArray(s.containers) && s.containers.length > 0, '缺少箱型');
  requireValue(Array.isArray(s.services) && s.services.length > 0, '缺少承运服务');
  uniqueIds(s.orders, '订单'); uniqueIds(s.containers, '箱型'); uniqueIds(s.services, '承运服务');
  requireValue(s.materials && Array.isArray(s.materials.samples) && Array.isArray(s.materials.pod) && Array.isArray(s.materials.returns), '训练回执材料结构缺失');
  uniqueIds(s.materials.samples, '样箱');
  validateMaterialDeclarations(s);
  for (const sample of s.materials.samples) requireValue(s.orders.some(o => o.id === sample.order) && /^C\d+$/.test(sample.label_container) && ['完好', '包装破损'].includes(sample.appearance), '样箱的订单、原标签或观察记录无效');
  integer(s.originOperationHours, '进港作业小时');
  if (s.minimumMarginHours !== undefined) integer(s.minimumMarginHours, '最小交期余量小时');
  if (s.requireVerifiedLoading !== undefined) requireValue(typeof s.requireVerifiedLoading === 'boolean', '装载复核约束无效');
  integer(s.commercial.salesCents, '客户服务价', 1);
  integer(s.commercial.minimumContributionCents, '最低作业贡献');
  integer(s.commercial.additionalAuthorityCents, '追加审批权限');
  text(s.commercial.evidenceId, '客户与上级授权依据');
  requireValue(s.historical && typeof s.historical === 'object', '缺少独立的历史原型资料');
  for (const key of ['seller', 'buyer', 'shipper', 'loading_port', 'discharge_port', 'delivery_place', 'container_number']) text(s.historical[key], `原型${key}`);
  for (const key of ['goods_value', 'packaging_deposit', 'contract_total']) integer(s.historical[key], `原型${key}`);
  requireValue(s.historical.goods_value + s.historical.packaging_deposit === s.historical.contract_total, '原型货值、押金与合同总额不一致');
  for (const key of ['loaded_date', 'shipped_on_board_date']) requireValue(/^\d{4}-\d{2}-\d{2}$/.test(s.historical[key]) && Number.isFinite(Date.parse(`${s.historical[key]}T00:00:00Z`)) && new Date(`${s.historical[key]}T00:00:00Z`).toISOString().slice(0, 10) === s.historical[key], `原型${key}日期无效`);
  requireValue(s.services.length <= 12 && s.containers.length <= 4, '第一版最多12种承运服务、4种箱型');
  const types = new Set(s.containers.map(c => c.id));
  for (const c of s.containers) {
    integer(c.payloadG, `${c.id}载荷`, 1); integer(c.volumeL, `${c.id}容积`, 1);
    integer(c.tareG, `${c.id}自重`, 1); integer(c.maxGrossG, `${c.id}总重上限`, 1);
    requireValue(c.payloadG + c.tareG <= c.maxGrossG, `${c.id}门牌参数矛盾`);
    for (const key of ['lengthMm', 'widthMm', 'heightMm']) if (c[key] !== null) integer(c[key], `${c.id}${key}`, 1);
  }
  for (const o of s.orders) {
    text(o.customerId, `${o.id}客户`); text(o.goods, `${o.id}货物`);
    integer(o.count, `${o.id}件数`, 1); integer(o.netG, `${o.id}净重`, 1);
    integer(o.grossG, `${o.id}毛重`, 1); integer(o.volumeL, `${o.id}体积`, 1);
    requireValue(o.netG <= o.grossG, `${o.id}净重大于毛重`);
    requireValue(time(o.readyAt, `${o.id}货好`) <= time(o.deadlineAt, `${o.id}交期`), `${o.id}货好晚于交期`);
    text(o.origin, `${o.id}起运地`); text(o.destination, `${o.id}目的地`); text(o.compatibility, `${o.id}兼容类别`);
    requireValue(typeof o.allowMix === 'boolean', `${o.id}合装授权未明确`);
    requireValue(['historical', 'simulated', 'student_input'].includes(o.source), `${o.id}来源未明确`);
    if (o.allowedTypes) requireValue(o.allowedTypes.length > 0 && o.allowedTypes.every(t => types.has(t)), `${o.id}允许箱型无效`);
    if (o.packaging) {
      if (o.packaging.profile === 'pallet1200x1000') requireValue(o.packaging.lengthMm === 1200 && o.packaging.widthMm === 1000 && o.packaging.maxLayers === 1, `${o.id}必须符合声明的单层1200x1000托盘布置`);
      for (const key of ['lengthMm', 'widthMm', 'heightMm', 'unitGrossG', 'maxLayers']) integer(o.packaging[key], `${o.id}包装${key}`, 1);
      integer(o.packaging.topLoadG, `${o.id}承压`);
      requireValue(o.packaging.unitGrossG * o.count === o.grossG, `${o.id}包装件数与总毛重不一致`);
      const volume = o.packaging.lengthMm * o.packaging.widthMm * o.packaging.heightMm * o.count / 1000000;
      requireValue(Math.abs(volume - o.volumeL) < 0.01, `${o.id}包装尺寸与总体积不一致`);
    }
  }
  for (const v of s.services) {
    text(v.name, '承运服务名称');
    const timestamps = ['cutoffAt', 'departureAt', 'arrivalAt', 'releaseAt', 'deliveryAt'].map(key => time(v[key], `${v.id}${key}`));
    requireValue(timestamps.every((t, index) => index === 0 || t >= timestamps[index - 1]), `${v.id}运输时间顺序矛盾`);
    text(v.origin, `${v.id}起运地`); text(v.destination, `${v.id}目的地`);
    requireValue(typeof v.active === 'boolean', `${v.id}服务状态未明确`);
    for (const c of s.containers) {
      integer(v.capacity[c.id], `${v.id}/${c.id}箱位`);
      const price = v.prices[c.id];
      if (price !== null) integer(price, `${v.id}/${c.id}报价`, 1);
    }
  }
  for (const l of s.layouts || []) {
    requireValue(types.has(l.containerType), `${l.id}箱型不存在`);
    integer(l.lengthPositions, `${l.id}沿长底位`, 1); integer(l.widthPositions, `${l.id}沿宽底位`, 1);
    requireValue(l.layers.length > 0 && l.layers.every(x => s.orders.some(o => o.id === x.orderId)), `${l.id}货物配置无效`);
  }
  if (s.replan) validateReplan(s.replan, allowIncomplete);
  return s;
}

export function validateReplan(r, allowIncomplete = false) {
  requireValue(r.lockedPlan && r.lockedPlan.containers.length > 0, '接驳重规划缺少已执行运输计划');
  uniqueIds(r.lockedPlan.containers, '锁定集装箱');
  requireValue(r.lockedPlan.containers.some(c => c.id === r.affectedContainerId), '受影响柜不存在');
  const affected = r.lockedPlan.containers.find(c => c.id === r.affectedContainerId);
  for (const key of ['oldBudgetCents', 'oldPaidCents', 'confirmedRefundCents', 'cancellationCents', 'otherChangeCents', 'dailyFeeCents']) if (!(allowIncomplete && r[key] === null)) integer(r[key], `接驳${key}`);
  if (r.confirmedRefundCents !== null && r.oldPaidCents !== null) requireValue(r.confirmedRefundCents <= r.oldPaidCents, '可退款大于原已付款');
  if (r.oldBudgetCents !== null) requireValue(r.oldBudgetCents <= affected.costCents, '原内陆预算超过原整柜成本');
  if (!(allowIncomplete && r.releaseAt === null)) time(r.releaseAt, '放行时间');
  if (!(allowIncomplete && r.freeUntilAt === null)) time(r.freeUntilAt, '免费期截止');
  requireValue(Array.isArray(r.options) && r.options.length > 0, '缺少替代运输报价');
  uniqueIds(r.options, '替代运输');
  for (const v of r.options) {
    text(v.name, '替代运输名称');
    integer(v.priceCents, `${v.id}替代报价`, 1); integer(v.capacity, `${v.id}可用运力`);
    if (r.releaseAt !== null) requireValue(time(v.deliveryAt) >= time(r.releaseAt), `${v.id}交付早于放行`);
    requireValue(time(v.returnAt) >= time(v.deliveryAt), `${v.id}返空早于签收`);
  }
}
