import { clone, requireValue, text } from './values.js';
import { currentMaterials } from './materials.js';
import { isCooperation } from './cooperation.js';

export function documentExpectations(state) {
  const h = state.scenario.historical;
  const main = state.scenario.orders.find(o => o.id === 'L01');
  const current = state.currentPlan?.containers.find(c => c.orderIds.includes('L01'));
  const rules = [
    { id: 'goods', name: '历史原型货物', expected: 'MONOSODIUM GLUTAMATE', evidence: 'M04', source: 'historical' },
    { id: 'count', name: '历史原型件数', expected: 1710, evidence: 'M04', source: 'historical' },
    { id: 'netKg', name: '历史原型净重kg', expected: 15526.8, evidence: 'M04', source: 'historical' },
    { id: 'grossKg', name: '历史原型毛重kg', expected: 16552.8, evidence: 'M04', source: 'historical' },
    { id: 'historicalContainer', name: '首单原型箱号', expected: h.container_number, evidence: 'M04', source: 'historical' },
    { id: 'origin', name: '起运港', expected: h.loading_port, evidence: 'M04', source: 'historical' },
    { id: 'discharge', name: '卸货港', expected: h.discharge_port, evidence: 'M04', source: 'historical' },
    { id: 'destination', name: '最终交付地', expected: h.delivery_place, evidence: 'M04', source: 'historical' },
    { id: 'goodsValue', name: '货物价值USD（不含包装押金）', expected: h.goods_value, evidence: 'M04', source: 'historical' },
    { id: 'shipper', name: '提单托运人（不必等于卖方）', expected: h.shipper, evidence: 'M04', source: 'historical' },
    { id: 'trainingDeparture', name: main ? '本批次 L01 计划开航' : '本批次首柜计划开航', expected: current?.departureAt || state.currentPlan?.containers[0]?.departureAt || state.scenario.services.find(v => v.id === 'S2')?.departureAt || state.scenario.services[0].departureAt, evidence: state.scenario.id === 'enhanced' ? 'E-M03' : 'M03', source: 'computed', date: true }
  ];
  for (const r of rules) r.group = 'historical';
  rules.find(r => r.id === 'trainingDeparture').group = 'context';
  for (const m of currentMaterials(state, 'order')) {
    const f = m.fields, group = `order:${f.orderId}`;
    for (const [key, name, expected, date] of [
      ['goods', '货物', f.goods], ['count', '件数', f.count], ['netKg', '净重kg', f.netG / 1000],
      ['grossKg', '毛重kg', f.grossG / 1000], ['container', '柜号', f.containerId],
      ['service', '承运服务', f.serviceId], ['destination', '交付地', f.destination], ['deadline', '交期', f.deadlineAt, true]
    ]) rules.push({ id: `${group}:${key}`, group, name: `${f.orderId} ${name}`, expected, date: !!date, evidence: m.reference, source: 'simulated' });
  }
  for (const m of currentMaterials(state, 'shipping')) {
    const f = m.fields, group = `container:${f.containerId}`;
    for (const [key, name, expected, date] of [
      ['type', '箱型', f.type], ['orders', '订单覆盖', f.orderIds.join('/')], ['service', '承运服务', f.serviceId],
      ['departure', '开航', f.departureAt, true], ['grossKg', '毛重kg', f.grossG / 1000], ['vgmKg', 'VGM kg', f.vgmG / 1000]
    ]) rules.push({ id: `${group}:${key}`, group, name: `${f.containerId} ${name}`, expected, date: !!date, evidence: m.reference, source: 'simulated' });
  }
  return isCooperation(state) ? rules.filter(r => r.group !== 'historical') : rules;
}

export function createDocuments(scenario, { plan = null, packet = null, previous = null } = {}) {
  const temp = { scenario, currentPlan: plan, packet };
  const rows = documentExpectations(temp);
  const errors = isCooperation(scenario) ? {} : { grossKg: 15526.8, historicalContainer: 'DEMO1509480', discharge: 'MODJO DRY PORT', goodsValue: 27660 };
  if (!isCooperation(scenario) && scenario.id === 'enhanced' && !previous?.planVersion) {
    const count = rows.find(r => r.id === 'order:E03:count');
    if (count) errors[count.id] = count.expected + 1;
    errors['container:C01:service'] = 'S3';
  }
  const fields = rows.map(r => {
    const old = previous?.fields.find(f => f.id === r.id);
    const initial = errors[r.id] ?? r.expected;
    return { id: r.id, original: old?.original ?? initial, value: old?.value ?? initial, evidence: '', reason: '', checked: false };
  });
  const history = previous ? [...clone(previous.history), clone({ version: previous.version, fields: previous.fields, review: previous.review })] : [];
  return { version: previous ? previous.version + (previous.planVersion ? 1 : 0) : 1, planVersion: plan?.version || null, fields, review: null, history };
}

export function inspectDocuments(state) {
  const expected = documentExpectations(state);
  return expected.map(rule => {
    const field = state.documents.fields.find(f => f.id === rule.id);
    const matches = equalField(rule, field?.value);
    return { ...rule, original: field?.original, value: field?.value, matches, issue: matches ? null : `${rule.name}与${rule.evidence}依据不一致` };
  });
}

function equalField(rule, value) {
  if (typeof rule.expected === 'number') return String(value).trim() !== '' && Number.isFinite(Number(value)) && Number(value) === rule.expected;
  if (rule.date) return Number.isFinite(Date.parse(value)) && Date.parse(value) === Date.parse(rule.expected) && /(?:Z|[+-]\d{2}:\d{2})$/.test(value);
  return String(value).trim() === String(rule.expected);
}

export function reviewDocuments(state, input, actor) {
  const rules = documentExpectations(state);
  requireValue(Array.isArray(input.fields) && input.fields.length === rules.length, '必须逐项核对全部单证字段');
  const fields = rules.map(rule => {
    const f = input.fields.find(row => row.id === rule.id);
    requireValue(f && f.checked === true, `${rule.name}尚未核对`);
    requireValue(equalField(rule, f.value), `${rule.name}未正确修订`);
    requireValue(f.evidence === rule.evidence, `${rule.name}证据来源不适用`);
    text(f.reason, `${rule.name}核验说明`);
    const original = state.documents.fields.find(row => row.id === rule.id).original;
    return { ...clone(f), original };
  });
  state.documents.history.push(clone({ version: state.documents.version, fields: state.documents.fields, review: state.documents.review }));
  const changed = fields.some(f => String(f.value) !== String(state.documents.fields.find(old => old.id === f.id).value));
  if (changed) state.documents.version++;
  state.documents.fields = fields;
  state.documents.review = { status: 'valid', planVersion: state.currentPlan.version, documentVersion: `D${state.documents.version}`, revision: state.revision, actor: actor.role, evidence: fields.map(f => f.evidence) };
}
