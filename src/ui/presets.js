const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const DESTINATION_OPTIONS = [
  ['DJIBOUTI', 'DJIBOUTI · 吉布提港'],
  ['MODJO', 'MODJO · 莫焦干港'],
  ['ADDIS_ABABA', 'ADDIS_ABABA · 亚的斯亚贝巴'],
  ['QINGDAO', 'QINGDAO · 青岛港']
];

export function deadlineOptions(scenario) {
  const urgent = scenario.orders.find(o => o.id === 'E01') || scenario.orders[0];
  const e02 = scenario.orders.find(o => o.id === 'E02');
  const e05 = scenario.orders.find(o => o.id === 'E05');
  const opts = [];
  if (urgent) {
    opts.push([urgent.deadlineAt, `${urgent.deadlineAt}（UTC+03 · 莫焦）`]);
    if (urgent.deadlineAt.includes('+03:00')) {
      const bj = urgent.deadlineAt.replace('+03:00', '+08:00');
      opts.push([bj, `${bj}（UTC+08 · 北京）`]);
    }
  }
  if (e02) opts.push([e02.deadlineAt, `${e02.deadlineAt}（UTC+03 · 莫焦）`]);
  if (e05) opts.push([e05.deadlineAt, `${e05.deadlineAt}（UTC+03 · 莫焦）`]);
  return opts;
}

export function authEvidenceOptions(scenario) {
  const primary = scenario.commercial.evidenceId;
  const enhanced = scenario.id === 'enhanced' || String(primary).startsWith('E-');
  const pool = enhanced
    ? [
        ['E-M01', 'E-M01 · 客户委托与商务授权书'],
        ['E-M02', 'E-M02 · 货件包装与托盘参数依据'],
        ['E-M03', 'E-M03 · 承运船期与截港时刻表'],
        ['M04', 'M04 · 历史参考提单']
      ]
    : [
        ['M01', 'M01 · 客户委托与商务授权书'],
        ['M02', 'M02 · 货件包装与托盘参数依据'],
        ['M03', 'M03 · 承运船期与截港时刻表'],
        ['M04', 'M04 · 历史参考提单']
      ];
  if (primary && !pool.some(([v]) => v === primary)) {
    pool.unshift([primary, `${primary} · 客户与上级授权依据`]);
  }
  return pool;
}

export function authEvidenceSelect(label, name, scenario, selected = '', required = false) {
  const options = authEvidenceOptions(scenario);
  return `<label>${label}<select name="${name}"${required ? ' required' : ''}><option value="">选择依据</option>${options.map(([v, text]) => `<option value="${esc(v)}"${v === selected ? ' selected' : ''}>${esc(text)}</option>`).join('')}</select></label>`;
}

export function carrierEvidenceSelect(booking, selected = '') {
  const target = booking?.evidenceId || '';
  const enhanced = target.startsWith('E-') || !target;
  const pool = enhanced
    ? [
        ['E-M06', 'E-M06 · 原订初版承运订舱依据'],
        ['E-M09', 'E-M09 · 变更重规划承运订舱依据'],
        ['E-M07', 'E-M07 · 整柜理货与 SOLAS VGM 依据'],
        ['E-M01', 'E-M01 · 客户委托与商务授权依据']
      ]
    : [
        ['M06', 'M06 · 原订初版承运订舱依据'],
        ['M09', 'M09 · 变更重规划承运订舱依据'],
        ['M07', 'M07 · 整柜理货与 SOLAS VGM 依据'],
        ['M01', 'M01 · 客户委托与商务授权依据']
      ];
  if (target && !pool.some(([v]) => v === target)) {
    pool.unshift([target, `${target} · 承运订舱确认依据`]);
  }
  return `<label>业务依据<select name="evidence" required><option value="">选择业务依据</option>${pool.map(([v, text]) => `<option value="${esc(v)}"${v === selected ? ' selected' : ''}>${esc(text)}</option>`).join('')}</select></label>`;
}

export function groupEvidencePool(state, group, rules, materialsList) {
  const expected = [...new Set(rules.filter(r => r.group === group).map(r => r.evidence))];
  let candidates = [];
  if (group.startsWith('order:')) {
    const orderRefs = materialsList.filter(m => m.kind === 'order').map(m => m.reference);
    const siRefs = materialsList.filter(m => m.kind === 'shipping').slice(0, 2).map(m => m.reference);
    candidates = [...orderRefs, ...siRefs];
  } else if (group.startsWith('container:')) {
    const siRefs = materialsList.filter(m => m.kind === 'shipping').map(m => m.reference);
    const bookRefs = materialsList.filter(m => m.kind === 'booking').map(m => m.reference);
    const orderRefs = materialsList.filter(m => m.kind === 'order').slice(0, 2).map(m => m.reference);
    candidates = [...siRefs, ...bookRefs, ...orderRefs];
  } else if (group === 'context') {
    candidates = [...expected, 'E-M01', 'E-M02', 'E-M03', 'M04'];
  } else {
    candidates = [...expected, 'M04', 'M03', 'M01', 'E-M01'];
  }
  return [...new Set([...candidates, ...expected])].filter(Boolean);
}

export function reasonTextarea(label, name, value, _presetKey = '', { extraClass = 'wide', disabledAttr = '', placeholder = '请填写核验结论与交接要点' } = {}) {
  return `<label class="${extraClass}">${label}<textarea name="${esc(name)}" placeholder="${esc(placeholder)}" required${disabledAttr ? ` ${disabledAttr}` : ''}>${esc(value || '')}</textarea></label>`;
}

export function reasonInput(label, name, value, _presetKey = '', { extraClass = '', disabledAttr = '', required = true, placeholder = '请填写核验说明' } = {}) {
  return `<label${extraClass ? ` class="${extraClass}"` : ''}>${label}<input name="${esc(name)}" value="${esc(value || '')}" placeholder="${esc(placeholder)}"${required ? ' required' : ''}${disabledAttr ? ` ${disabledAttr}` : ''}></label>`;
}
