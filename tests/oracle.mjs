// Independent exhaustive oracle: no production optimizer, model or candidate-generator imports.
export function exhaustiveCost(s) {
  const choices = [];
  for (let mask = 1; mask < 2 ** s.orders.length; mask++) {
    const orders = s.orders.filter((_, i) => mask & (1 << i));
    if (orders.length > 1 && orders.some(o => !o.allowMix)) continue;
    if (new Set(orders.map(o => o.compatibility)).size > 1) continue;
    for (const b of s.containers) {
      if (orders.reduce((n, o) => n + o.grossG, 0) > Math.min(b.payloadG, b.maxGrossG - b.tareG)) continue;
      if (orders.reduce((n, o) => n + o.volumeL, 0) > b.volumeL) continue;
      if (!geometryFits(s, orders, b)) continue;
      for (const v of s.services) {
        if (!v.active || v.prices[b.id] === null || v.capacity[b.id] < 1) continue;
        if (orders.some(o => o.origin !== v.origin || o.destination !== v.destination || (o.allowedTypes && !o.allowedTypes.includes(b.id)))) continue;
        if (Math.max(...orders.map(o => Date.parse(o.readyAt))) + s.originOperationHours * 3600000 > Date.parse(v.cutoffAt)) continue;
        if (orders.some(o => Date.parse(v.deliveryAt) > Date.parse(o.deadlineAt))) continue;
        choices.push({ mask, cost: v.prices[b.id], resource: `${v.id}-${b.id}`, limit: v.capacity[b.id] });
      }
    }
  }
  let best = Infinity;
  const all = (1 << s.orders.length) - 1;
  const used = {};
  function search(covered, cost) {
    if (cost >= best) return;
    if (covered === all) { best = cost; return; }
    const first = s.orders.findIndex((_, i) => !(covered & (1 << i)));
    for (const c of choices) {
      if (!(c.mask & (1 << first)) || (covered & c.mask) || (used[c.resource] || 0) >= c.limit) continue;
      used[c.resource] = (used[c.resource] || 0) + 1;
      search(covered | c.mask, cost + c.cost);
      used[c.resource]--;
    }
  }
  search(0, 0);
  return best;
}

function geometryFits(s, orders, b) {
  if (orders.every(o => o.packaging?.profile === 'pallet1200x1000')) return orders.reduce((n, o) => n + o.count, 0) <= Math.floor(b.lengthMm / 1200) * Math.floor(b.widthMm / 1000) && orders.every(o => o.packaging.heightMm <= b.heightMm);
  const layout = (s.layouts || []).find(l => l.containerType === b.id && l.layers.map(x => x.orderId).sort().join(',') === orders.map(o => o.id).sort().join(','));
  if (layout) {
    const rows = layout.layers.map(x => ({ ...x, order: orders.find(o => o.id === x.orderId) }));
    if (rows.some(x => !x.order.packaging)) return true;
    if (Math.max(...rows.map(x => x.order.packaging.lengthMm)) * layout.lengthPositions > b.lengthMm) return false;
    if (Math.max(...rows.map(x => x.order.packaging.widthMm)) * layout.widthPositions > b.widthMm) return false;
    if (rows.reduce((n, x) => n + x.layers * x.order.packaging.heightMm, 0) > b.heightMm) return false;
    for (let i = 0; i < rows.length; i++) {
      const x = rows[i];
      if (layout.lengthPositions * layout.widthPositions * x.layers !== x.order.count || x.layers > x.order.packaging.maxLayers) return false;
      const top = (x.layers - 1) * x.order.packaging.unitGrossG + rows.slice(i + 1).reduce((n, y) => n + y.layers * y.order.packaging.unitGrossG, 0);
      if (top > x.order.packaging.topLoadG) return false;
    }
    return true;
  }
  if (orders.length === 1 && orders[0].packaging) {
    const o = orders[0], p = o.packaging;
    const slots = Math.max(Math.floor(b.lengthMm / p.lengthMm) * Math.floor(b.widthMm / p.widthMm), Math.floor(b.lengthMm / p.widthMm) * Math.floor(b.widthMm / p.lengthMm));
    const allowed = Math.min(p.maxLayers, Math.floor(b.heightMm / p.heightMm), 1 + Math.floor(p.topLoadG / p.unitGrossG));
    return slots * allowed >= o.count;
  }
  return true;
}
