export const ROLE_META = {
  A: {
    role: 'A', code: 'COM', title: '跨境商务主管', short: '商务主管',
    seat: '商务工位', seatLabel: '商务岗', seatShort: '商务',
    themeLabel: '琥珀金', badgeTag: '项目总控',
    mantra: '定红线 · 控预算 · 对客户',
    standard: 'Incoterms® 2020 FOB / GB/T 30349',
    color: '#F59E0B', desc: '预算红线管控 · 审付分离 · 中英双语交付简报'
  },
  B: {
    role: 'B', code: 'PLN', title: '联运规划专员', short: '联运规划',
    seat: '规划工位', seatLabel: '规划岗', seatShort: '规划',
    themeLabel: '科技蓝', badgeTag: '航线运筹',
    mantra: '选船司 · 算配柜 · 控运价',
    standard: 'GB/T 1413-2023 / GB/T 2934-2007',
    color: '#0A84FF', desc: '0/1 整数规划 · 整柜配载优化 · 采购底账核对'
  },
  C: {
    role: 'C', code: 'DOC', title: '单证合规专员', short: '单证合规',
    seat: '单证工位', seatLabel: '单证岗', seatShort: '单证',
    themeLabel: '星曜紫', badgeTag: '单据审计',
    mantra: '守条款 · AI审单 · 核单账',
    standard: 'UNCTAD/ICC 多式联运规则 / SOLAS VI/2',
    color: '#A855F7', desc: '制审分离 · 本地 AI 源凭证核验 · 同码查重'
  },
  D: {
    role: 'D', code: 'OPS', title: '履约调度专员', short: '履约调度',
    seat: '调度工位', seatLabel: '调度岗', seatShort: '调度',
    themeLabel: '钛钢银', badgeTag: '现场交付',
    mantra: '保安全 · 抢工时 · 管交付',
    standard: 'SOLAS VI/2 · CSC · GB/T 18347',
    color: '#E2E8F0', desc: 'SOLAS VGM · 截港并行排程 · 7S 扫码闭单'
  }
};

export const ROLE_NAMES = {
  A: ROLE_META.A.title,
  B: ROLE_META.B.title,
  C: ROLE_META.C.title,
  D: ROLE_META.D.title
};

export const ROLE_CODES = { A: 'COM', B: 'PLN', C: 'DOC', D: 'OPS', BOARD: 'LIVE' };
export const ROLE_SEATS = { A: '商务工位', B: '规划工位', C: '单证工位', D: '调度工位' };

// 星曜石墨 · 冰晶双帆棱镜纯矢量标识
export function brandIconSvg(variant = 'dark', uid = 'lf', size = 28) {
  const isIce = variant === 'dark' || variant === 'ice';
  const sailMain = isIce ? '#FFFFFF' : '#1E4C85';
  const sailSoft = isIce ? 'rgba(232,244,255,0.88)' : '#4B82C0';
  const sailMid = isIce ? 'rgba(196,222,248,0.78)' : '#7BA8D8';
  const wave = isIce ? 'rgba(255,255,255,0.82)' : '#2D62A0';
  const keel = isIce ? 'rgba(216,236,255,0.65)' : '#6489B2';
  return `<svg width="${size}" height="${size}" viewBox="0 0 120 120" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <path d="M 58.1 10.0 L 24.5 62.6 L 44.8 54.4 L 58.1 41.1 Z" fill="${sailMain}"/>
  <path d="M 26.8 66.5 L 58.1 83.2 L 58.1 46.5 L 46.4 58.2 Z" fill="${sailSoft}"/>
  <path d="M 61.9 10.0 L 95.5 62.6 L 75.2 54.4 L 61.9 41.1 Z" fill="${sailMid}"/>
  <path d="M 93.2 66.5 L 61.9 83.2 L 61.9 46.5 L 73.6 58.2 Z" fill="${sailMain}" opacity="0.92"/>
  <path d="M 10.0 72.2 L 58.1 97.6 L 58.1 88.2 L 22.4 69.8 Z" fill="${wave}"/>
  <path d="M 110.0 72.2 L 61.9 97.6 L 61.9 88.2 L 97.6 69.8 Z" fill="${wave}"/>
  <path d="M 32.8 95.0 L 60.0 109.5 L 87.2 95.0 L 79.4 91.2 L 60.0 101.4 L 40.6 91.2 Z" fill="${keel}"/>
</svg>`;
}
