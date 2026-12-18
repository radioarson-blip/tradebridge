import { integer } from './values.js';

export function checkLoading(scenario, orders, container) {
  const group = orders.map(o => o.id).sort().join('|');
  const layout = (scenario.layouts || []).find(l => l.layers.map(x => x.orderId).sort().join('|') === group && l.containerType === container.id);
  if (layout) return fixedLayout(orders, container, layout);
  if (orders.every(o => o.packaging?.profile === 'pallet1200x1000')) return palletLayout(orders, container);
  if (orders.length === 1 && orders[0].packaging) return homogeneousLayout(orders[0], container);
  return { status: 'pending', reasons: ['缺少适用的完整包装、装载布置或作业依据；仅作规划预筛'], positions: [] };
}

function fixedLayout(orders, c, layout) {
  const reasons = [];
  const positions = layout.lengthPositions * layout.widthPositions;
  const layers = layout.layers.map(row => ({ ...row, order: orders.find(o => o.id === row.orderId) }));
  if (layers.some(row => !row.order?.packaging)) return { status: 'pending', reasons: ['给定布置的包装参数缺失'], positions: [] };
  const length = Math.max(...layers.map(row => row.order.packaging.lengthMm)) * layout.lengthPositions;
  const width = Math.max(...layers.map(row => row.order.packaging.widthMm)) * layout.widthPositions;
  const height = layers.reduce((n, row) => n + row.order.packaging.heightMm * row.layers, 0);
  if ([c.lengthMm, c.widthMm, c.heightMm].some(v => v === null)) return { status: 'pending', reasons: ['缺少箱内有效尺寸'], positions: [] };
  if (length > c.lengthMm) reasons.push(`占长${length / 10}cm > ${c.lengthMm / 10}cm`);
  if (width > c.widthMm) reasons.push(`占宽${width / 10}cm > ${c.widthMm / 10}cm`);
  if (height > c.heightMm) reasons.push(`堆高${height / 10}cm > ${c.heightMm / 10}cm`);
  for (let i = 0; i < layers.length; i++) {
    const row = layers[i];
    integer(row.layers, '给定层数', 1);
    if (positions * row.layers !== row.order.count) reasons.push(`${row.order.id}给定布置件数不守恒`);
    if (row.layers > row.order.packaging.maxLayers) reasons.push(`${row.order.id}层数超限`);
    const top = (row.layers - 1) * row.order.packaging.unitGrossG + layers.slice(i + 1).reduce((n, x) => n + x.layers * x.order.packaging.unitGrossG, 0);
    if (top > row.order.packaging.topLoadG) reasons.push(`${row.order.id}底箱上载${top / 1000}kg超承压`);
    if (i > 0 && (row.order.packaging.lengthMm > layers[i - 1].order.packaging.lengthMm || row.order.packaging.widthMm > layers[i - 1].order.packaging.widthMm)) reasons.push(`${row.order.id}箱底支撑不足`);
  }
  return { status: reasons.length ? 'invalid' : 'verified', reasons: reasons.length ? reasons : ['给定布置的长宽高、件数与承压通过；不等于真实装柜认证'], lengthMm: length, widthMm: width, heightMm: height, positions: [] };
}

function homogeneousLayout(o, c) {
  const p = o.packaging;
  if ([c.lengthMm, c.widthMm, c.heightMm].some(v => v === null)) return { status: 'pending', reasons: ['箱内尺寸不完整'], positions: [] };
  const layers = Math.min(p.maxLayers, Math.floor(c.heightMm / p.heightMm), Math.floor(p.topLoadG / p.unitGrossG) + 1);
  const floor = Math.max(Math.floor(c.lengthMm / p.lengthMm) * Math.floor(c.widthMm / p.widthMm), Math.floor(c.lengthMm / p.widthMm) * Math.floor(c.widthMm / p.lengthMm));
  const fits = floor * layers >= o.count;
  return { status: fits ? 'verified' : 'invalid', reasons: [fits ? '给定整齐网格与层数/承压约束通过' : `允许的整齐网格仅容纳${floor * layers}件，少于${o.count}件`], positions: [] };
}

function palletLayout(orders, c) {
  if ([c.lengthMm, c.widthMm, c.heightMm].some(v => v === null)) return { status: 'pending', reasons: ['托盘布置缺少箱内尺寸'], positions: [] };
  const cols = Math.floor(c.lengthMm / 1200);
  const rows = Math.floor(c.widthMm / 1000);
  const count = orders.reduce((n, o) => n + o.count, 0);
  const reasons = [];
  if (count > cols * rows) reasons.push(`单层规则托盘位${cols * rows}不足，需求${count}`);
  if (orders.some(o => o.packaging.heightMm > c.heightMm)) reasons.push('托盘货高超限');
  const positions = [];
  let index = 0;
  for (const o of orders) for (let i = 0; i < o.count; i++) {
    positions.push({ orderId: o.id, x: (index % cols) * 1200, y: Math.floor(index / cols) * 1000, width: 1200, depth: 1000 });
    index++;
  }
  return { status: reasons.length ? 'invalid' : 'verified', reasons: reasons.length ? reasons : ['已验证给定单层规则托盘布置；不枚举交错或三维堆码'], positions };
}
