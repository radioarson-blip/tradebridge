import { PORTAL_LAND_D, BOARD_LAND_D } from './world-paths.js';

const SEA_LONLAT = [
  [120.38, 36.07], [122.4, 30.2], [119.5, 23.0], [113.8, 13.8],
  [108.5, 6.4], [103.8, 1.3], [97.2, 4.6], [88.6, 5.4],
  [79.5, 5.6], [69.0, 8.8], [58.5, 11.8], [49.5, 12.6], [43.15, 11.59]
];

const LAND_LONLAT = [
  [43.15, 11.59], [41.2, 10.1], [39.12, 8.59]
];

function smoothCurve(pts) {
  let d = `M ${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const cp1x = p1[0] + (p2[0] - p0[0]) / 6;
    const cp1y = p1[1] + (p2[1] - p0[1]) / 6;
    const cp2x = p2[0] - (p3[0] - p1[0]) / 6;
    const cp2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += ` C ${cp1x.toFixed(1)},${cp1y.toFixed(1)} ${cp2x.toFixed(1)},${cp2y.toFixed(1)} ${p2[0]},${p2[1]}`;
  }
  return d;
}

/**
 * Unified Apple Space Graphite × Glacial Sky-Cyan Atmospheric Backdrop (Zero Green, 100% Offline)
 */
export function maritimeBackdropHtml(variant = 'workbench') {
  if (variant === 'board') {
    return `<div class="lg-backdrop lg-backdrop-board" aria-hidden="true">
      <div class="lg-b-sky"></div>
      <div class="lg-b-glow"></div>
    </div>`;
  }

  if (variant === 'portal') {
    return `<div class="lg-backdrop lg-backdrop-portal" aria-hidden="true">
      <div class="lg-p-sky"></div>
      <div class="lg-p-glow"></div>
      <svg class="lg-p-scene" viewBox="0 0 1920 1080" preserveAspectRatio="xMidYMid slice">
        <defs>
          <linearGradient id="lgPortalSeaDark" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stop-color="#1E2B40" stop-opacity="0.18"/>
            <stop offset="45%" stop-color="#121824" stop-opacity="0.46"/>
            <stop offset="100%" stop-color="#090B10" stop-opacity="0.72"/>
          </linearGradient>
          <linearGradient id="lgPortalMtnDark" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stop-color="#2D3E58" stop-opacity="0.22"/>
            <stop offset="100%" stop-color="#121620" stop-opacity="0.02"/>
          </linearGradient>
        </defs>
        <path d="M0 648 Q260 572 560 612 T1140 590 T1680 610 L1920 594 L1920 676 L0 676 Z" fill="url(#lgPortalMtnDark)"/>
        <rect x="0" y="648" width="1920" height="432" fill="url(#lgPortalSeaDark)"/>
        <ellipse cx="960" cy="702" rx="680" ry="20" fill="rgba(100,210,255,0.06)"/>
      </svg>
    </div>`;
  }

  return `<div class="lg-backdrop lg-backdrop-workbench" aria-hidden="true">
    <div class="lg-w-sky"></div>
    <div class="lg-w-glow"></div>
  </div>`;
}

/**
 * Borderless Seamless Continental Corridor Map (ZERO national boundary lines, ZERO green!)
 * Apple Space Graphite × Glacial Blue (#409CFF sea) & Sky-Cyan (#64D2FF inland corridor).
 */
export function borderlessCorridorMapHtml(variant = 'board') {
  const isPortal = variant === 'portal';
  if (isPortal) {
    return `<div class="lg-portal-hero-card">
      <img class="lg-portal-hero-img" src="assets/portal-hero-map.png" alt="青岛港经吉布提港至莫焦干港海陆联运走廊态势图" draggable="false">
    </div>`;
  }
  const cfg = { w: 760, h: 196, lonMin: 14, lonMax: 152, latMin: -12, latMax: 48, landD: BOARD_LAND_D, uid: 'lgmp_b' };

  const proj = ([lon, lat]) => [
    Number((((lon - cfg.lonMin) / (cfg.lonMax - cfg.lonMin)) * cfg.w).toFixed(1)),
    Number((((cfg.latMax - lat) / (cfg.latMax - cfg.latMin)) * cfg.h).toFixed(1))
  ];

  const seaD = smoothCurve(SEA_LONLAT.map(proj));
  const landRouteD = smoothCurve(LAND_LONLAT.map(proj));
  const shipPt = proj([80.5, 5.5]);
  const ports = [
    { id: 'qingdao', name: '中国·青岛', sub: 'CNTAO · 36.07°N', pt: proj([120.38, 36.07]) },
    { id: 'djibouti', name: '吉布提港', sub: 'DJ · 红海转关', pt: proj([43.15, 11.59]) },
    { id: 'modjo', name: '莫焦干港', sub: 'Modjo ET · UTC+03', pt: proj([39.12, 8.59]) }
  ];

  const labelBox = p => {
    const [x, y] = p.pt;
    if (isPortal) {
      if (p.id === 'qingdao') return { bx: x - 128, by: y - 16, bw: 112, bh: 32, lx: x - 16, ly: y };
      if (p.id === 'djibouti') return { bx: x - 18, by: y - 50, bw: 108, bh: 32, lx: x + 6, ly: y - 18 };
      return { bx: x - 62, by: y + 18, bw: 124, bh: 32, lx: x, ly: y + 18 };
    }
    if (p.id === 'qingdao') return { bx: x - 122, by: y + 2, bw: 108, bh: 31, lx: x - 14, ly: y + 12 };
    if (p.id === 'djibouti') return { bx: x - 70, by: y - 38, bw: 102, bh: 31, lx: x - 4, ly: y - 7 };
    return { bx: x + 16, by: y - 6, bw: 102, bh: 31, lx: x + 16, ly: y + 7 };
  };

  const landSolid = isPortal ? '#2D3748' : '#2A3342';
  const landOpacity = isPortal ? '0.88' : '0.92';
  const seaGlow = 'rgba(10,132,255,0.68)';
  const seaCore = '#409CFF';
  const railColor = '#64D2FF';

  const portsSvg = ports.map(p => {
    const [x, y] = p.pt;
    const b = labelBox(p);
    const isDest = p.id === 'modjo';
    const dotAccent = isDest ? railColor : seaCore;
    if (isPortal) {
      return `<g>
        <circle cx="${x}" cy="${y}" r="14" fill="none" stroke="${dotAccent}" stroke-width="1" opacity="0.40"/>
        <circle cx="${x}" cy="${y}" r="8" fill="${dotAccent}" opacity="0.28"/>
        <circle cx="${x}" cy="${y}" r="4" fill="#F5F5F7" stroke="${dotAccent}" stroke-width="1.8"/>
        <line x1="${x}" y1="${y}" x2="${b.lx}" y2="${b.ly}" stroke="rgba(255,255,255,0.34)" stroke-width="1"/>
        <g transform="translate(${b.bx}, ${b.by})">
          <rect x="0" y="0" width="${b.bw}" height="${b.bh}" rx="9" fill="rgba(18,22,31,0.90)" stroke="rgba(255,255,255,0.18)" stroke-width="1"/>
          <text x="10" y="13.5" fill="#F5F5F7" font-family="-apple-system, BlinkMacSystemFont, PingFang SC, SF Pro Display, sans-serif" font-size="11.5" font-weight="700">${p.name}</text>
          <text x="10" y="25.5" fill="#98A2B3" font-family="SF Mono, Menlo, monospace" font-size="8.8" font-weight="600">${p.sub}</text>
        </g>
      </g>`;
    }
    return `<g>
      <circle cx="${x}" cy="${y}" r="11" fill="none" stroke="${dotAccent}" stroke-width="1" opacity="0.35"/>
      <circle cx="${x}" cy="${y}" r="6" fill="${dotAccent}" opacity="0.28"/>
      <circle cx="${x}" cy="${y}" r="3.4" fill="#F5F5F7" stroke="${dotAccent}" stroke-width="1.8"/>
      <line x1="${x}" y1="${y}" x2="${b.lx}" y2="${b.ly}" stroke="rgba(255,255,255,0.32)" stroke-width="1"/>
      <g transform="translate(${b.bx}, ${b.by})">
        <rect x="0" y="0" width="${b.bw}" height="${b.bh}" rx="9" fill="rgba(18,22,31,0.92)" stroke="rgba(255,255,255,0.22)" stroke-width="1"/>
        <circle cx="13" cy="${b.bh / 2}" r="3.4" fill="${dotAccent}"/>
        <text x="23" y="20.6" fill="#F5F5F7" font-family="-apple-system, BlinkMacSystemFont, SF Pro Text, PingFang SC, sans-serif" font-size="15" font-weight="700">${p.name}</text>
      </g>
    </g>`;
  }).join('');

  return `<div class="${isPortal ? 'lg-portal-globe-wrap' : 'lg-board-map-wrap'}">
    ${isPortal ? '<div class="lg-portal-globe-sphere" aria-hidden="true"></div>' : `
      <div class="lg-board-map-legend" aria-hidden="true">
        <span><i class="leg-sea"></i>海运段 · 4 柜 35 托</span>
        <em>|</em>
        <span><i class="leg-land"></i>转关清关 + 高原陆运</span>
      </div>
    `}
    <svg class="${isPortal ? 'lg-portal-map-svg' : 'lg-board-map-svg'}" viewBox="0 0 ${cfg.w} ${cfg.h}" preserveAspectRatio="xMidYMid slice" aria-label="青岛港经吉布提港至莫焦干港海陆走廊态势图">
      <defs>
        <filter id="${cfg.uid}_glow" x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="3.2" result="b"/>
          <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
        </filter>
        <radialGradient id="${cfg.uid}_halo" cx="55%" cy="50%" r="58%">
          <stop offset="0%" stop-color="rgba(10,132,255,0.12)"/>
          <stop offset="100%" stop-color="rgba(0,0,0,0)"/>
        </radialGradient>
      </defs>
      <rect x="0" y="0" width="${cfg.w}" height="${cfg.h}" fill="url(#${cfg.uid}_halo)"/>
      <g stroke="rgba(255,255,255,0.05)" stroke-width="0.75" stroke-dasharray="3 5">
        <line x1="0" y1="${cfg.h * 0.25}" x2="${cfg.w}" y2="${cfg.h * 0.25}"/>
        <line x1="0" y1="${cfg.h * 0.5}" x2="${cfg.w}" y2="${cfg.h * 0.5}"/>
        <line x1="0" y1="${cfg.h * 0.75}" x2="${cfg.w}" y2="${cfg.h * 0.75}"/>
        <line x1="${cfg.w * 0.2}" y1="0" x2="${cfg.w * 0.2}" y2="${cfg.h}"/>
        <line x1="${cfg.w * 0.4}" y1="0" x2="${cfg.w * 0.4}" y2="${cfg.h}"/>
        <line x1="${cfg.w * 0.6}" y1="0" x2="${cfg.w * 0.6}" y2="${cfg.h}"/>
        <line x1="${cfg.w * 0.8}" y1="0" x2="${cfg.w * 0.8}" y2="${cfg.h}"/>
      </g>
      <g opacity="${landOpacity}">
        <path d="${cfg.landD}" fill="${landSolid}" stroke="${landSolid}" stroke-width="1.8" stroke-linejoin="round"/>
      </g>
      <path d="${seaD}" fill="none" stroke="${seaGlow}" stroke-width="${isPortal ? 7 : 5.5}" stroke-linecap="round" filter="url(#${cfg.uid}_glow)" opacity="0.48"/>
      <path d="${seaD}" fill="none" stroke="${isPortal ? '#7AC6FF' : seaCore}" stroke-width="${isPortal ? 2.6 : 2.3}" ${isPortal ? 'stroke-dasharray="6 5"' : ''} stroke-linecap="round"/>
      <path d="${landRouteD}" fill="none" stroke="${railColor}" stroke-width="${isPortal ? 5 : 4.5}" stroke-linecap="round" opacity="0.40" filter="url(#${cfg.uid}_glow)"/>
      <path d="${landRouteD}" fill="none" stroke="${railColor}" stroke-width="${isPortal ? 2.8 : 2.4}" stroke-linecap="round"/>
      <g transform="translate(${shipPt[0]}, ${shipPt[1]})">
        <circle r="7.5" fill="${seaGlow}" opacity="0.30"/>
        <circle r="4.2" fill="none" stroke="${railColor}" stroke-width="1.2" stroke-dasharray="2 2"/>
        <circle r="2.2" fill="#F5F5F7"/>
      </g>
      ${portsSvg}
    </svg>
  </div>`;
}
