export class BusinessError extends Error {
  constructor(message, code = 'INVALID_INPUT') {
    super(message);
    this.name = 'BusinessError';
    this.code = code;
  }
}

export function requireValue(condition, message, code) {
  if (!condition) throw new BusinessError(message, code);
}

export function integer(value, name, minimum = 0) {
  requireValue(Number.isSafeInteger(value) && value >= minimum, `${name}必须是有效整数且不小于${minimum}`);
  return value;
}

export function decimalToInteger(value, places, name = '数值') {
  const text = String(value).trim();
  requireValue(new RegExp(`^\\d+(?:\\.\\d{1,${places}})?$`).test(text), `${name}格式无效，最多${places}位小数`);
  const [whole, fraction = ''] = text.split('.');
  return integer(Number(whole) * 10 ** places + Number(fraction.padEnd(places, '0')), name);
}

export const cents = value => decimalToInteger(value, 2, '金额');
export const grams = value => decimalToInteger(value, 3, '重量kg');
export const litres = value => decimalToInteger(value, 3, '体积m3');
export const millimetres = value => decimalToInteger(value, 1, '尺寸cm');
export const clone = value => structuredClone(value);

export function time(value, name = '时间') {
  const match = typeof value === 'string' && value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/);
  requireValue(match, `${name}必须是带明确时区的ISO时间`);
  const [year, month, day, hour, minute, second] = match.slice(1, 7).map(v => Number(v || 0));
  const calendar = new Date(Date.UTC(year, month - 1, day));
  requireValue(calendar.getUTCFullYear() === year && calendar.getUTCMonth() === month - 1 && calendar.getUTCDate() === day && hour <= 23 && minute <= 59 && second <= 59, `${name}日历日期或时分无效`);
  const parsed = Date.parse(value);
  requireValue(Number.isFinite(parsed), `${name}无效`);
  return parsed;
}

export function shiftTime(value, hours) {
  requireValue(Number.isFinite(hours), '延误小时数无效');
  return new Date(time(value) + hours * 3600000).toISOString();
}

export function detentionCents(returnAt, freeUntilAt, dailyFeeCents) {
  integer(dailyFeeCents, '箱费日费率');
  return Math.ceil(Math.max(0, time(returnAt) - time(freeUntilAt)) / 86400000) * dailyFeeCents;
}

export function text(value, name) {
  requireValue(typeof value === 'string' && value.trim().length > 0, `${name}不能为空`);
  return value.trim();
}

export function uniqueIds(items, name) {
  const ids = items.map(item => text(item.id, `${name}编号`));
  requireValue(ids.every(id => /^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/.test(id) && !['constructor', 'prototype'].includes(id)), `${name}编号含不允许的字符`);
  requireValue(new Set(ids).size === ids.length, `${name}编号重复`);
}

export function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
  return JSON.stringify(value);
}

export function scenarioBinding(scenario) {
  return canonical(scenario);
}

export function money(value) {
  if (value === null || value === undefined) return '未确认';
  const abs = Math.abs(value) / 100;
  const formatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: abs % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2
  }).format(abs);
  return `${value < 0 ? '−' : ''}USD ${formatted}`;
}

export function displayTime(value, zone = 'Africa/Addis_Ababa') {
  return new Intl.DateTimeFormat('zh-CN', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(time(value)));
}
