// ISO/IEC 15417 Code 128 (Code Set B) encoder & SVG renderer.
// Pure zero-dependency implementation shared by server API and browser exports.

export const CODE128_PATTERNS = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112'
];

const START_B = 104;
const STOP_CODE = 106;

export function encodeCode128Values(text) {
  if (typeof text !== 'string' || text.length === 0 || text.length > 120) {
    throw new Error('Code 128 内容长度无效');
  }
  const values = [START_B];
  let checksum = START_B;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 32 || code > 126) {
      throw new Error(`Code 128 仅支持标准 ASCII 可打印字符：位置 ${i}`);
    }
    const val = code - 32;
    values.push(val);
    checksum += val * (i + 1);
  }
  values.push(checksum % 103);
  values.push(STOP_CODE);
  return values;
}

export function encodeCode128Bars(text) {
  const values = encodeCode128Values(text);
  const bars = [];
  let x = 0;
  for (const val of values) {
    const pattern = CODE128_PATTERNS[val];
    for (let i = 0; i < pattern.length; i++) {
      const w = Number(pattern[i]);
      if (i % 2 === 0) bars.push({ x, w });
      x += w;
    }
  }
  return { values, bars, modules: x };
}

export function encodeCode128Svg(text, { quiet = 12, barHeight = 56, padY = 6, width = 340, height = 84 } = {}) {
  const { bars, modules } = encodeCode128Bars(text);
  const totalW = modules + quiet * 2;
  const totalH = barHeight + padY * 2;
  const d = bars.map(b => `M${b.x + quiet} ${padY}h${b.w}v${barHeight}h-${b.w}z`).join(' ');
  const safeLabel = text.replace(/[&<>"']/g, '');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalW} ${totalH}" width="${width}" height="${height}" preserveAspectRatio="none" role="img" data-symbology="code128" aria-label="Code 128 barcode ${safeLabel}"><rect width="${totalW}" height="${totalH}" fill="#ffffff"/><path d="${d}" fill="#000000" shape-rendering="crispEdges"/></svg>`;
}
