import { esc, icon } from './views.js';

export function simpleEditor(title, fields, form) {
  return `<form data-form="${form}"><div class="dialog-head"><h2>${esc(title)}</h2><button type="button" class="button icon" data-action="close-dialog" title="关闭" aria-label="关闭">${icon('x')}</button></div><div class="dialog-body"><div class="form-grid">${fields.map(([label, name, value]) => `<label>${esc(label)}<input name="${name}" value="${esc(value)}" required></label>`).join('')}<div class="dialog-error" id="dialog-error" role="alert"></div></div></div><div class="dialog-foot"><button type="button" class="button" data-action="close-dialog">取消</button><button type="submit" class="button primary">${icon('send')}提交</button></div></form>`;
}
