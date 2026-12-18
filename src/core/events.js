import { clone, requireValue, shiftTime, integer } from './values.js';

export function applyEvent(scenario, event, currentPlan) {
  const s = clone(scenario);
  if (event.type === 'truck_cancel') {
    requireValue(currentPlan && s.inlandTemplate, '需要已提交的基础情境方案才能注入卡车取消');
    const affected = currentPlan.containers.find(c => c.orderIds.includes('L01'));
    requireValue(affected, '未找到主票集装箱');
    s.replan = { ...clone(s.inlandTemplate), lockedPlan: clone(currentPlan), affectedContainerId: affected.id };
    return s;
  }
  if (['refund_change', 'replacement_price', 'inland_unavailable'].includes(event.type)) {
    requireValue(s.replan, '先注入卡车取消事件');
    if (event.type === 'refund_change') s.replan.confirmedRefundCents = event.value;
    else {
      const option = s.replan.options.find(v => v.id === event.optionId);
      requireValue(option, '替代运输产品不存在');
      if (event.type === 'replacement_price') option.priceCents = event.value;
      else option.capacity = 0;
    }
    return s;
  }
  requireValue(!s.replan, '已开航后的接驳重规划不能改写原海运历史');
  const service = s.services.find(v => v.id === event.serviceId);
  requireValue(service, '承运服务不存在');
  if (event.type === 'price_change') service.prices[event.containerType] = event.value;
  else if (event.type === 'capacity_change') service.capacity[event.containerType] = event.value;
  else if (event.type === 'service_unavailable') service.active = false;
  else if (event.type === 'vessel_delay') {
    integer(event.hours, '延误小时数', 1);
    for (const key of ['departureAt', 'arrivalAt', 'releaseAt', 'deliveryAt']) service[key] = shiftTime(service[key], event.hours);
  } else throw new Error('不支持的事件类型');
  return s;
}
