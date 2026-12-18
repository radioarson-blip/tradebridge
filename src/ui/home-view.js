import { brandIconSvg, ROLE_META } from './brand.js';
import { borderlessCorridorMapHtml, maritimeBackdropHtml } from './liquid-glass-visuals.js';
import { esc, icon } from './views.js';
import { currentBarcodeSamples } from '../core/workflow.js';

const ROLE_ICON_NAME = {
  COM: 'briefcase-business',
  PLN: 'boxes',
  DOC: 'file-check-2',
  OPS: 'truck'
};

export function homeShell(state, ui) {
  const portal = ui.portalSummary || {};
  const isOverlay = !!ui.homeOverlay && !ui.showHome;
  const currentStage = portal.stage || (state ? (state.closed ? '已闭单' : state.planStale ? '异常待重规划' : state.cooperation?.acceptance ? '协同执行中' : '待商务受理') : '待商务受理');
  const planVer = portal.planVersion || state?.currentPlan?.version || '待提交';
  const docVer = portal.docVersion || `D${state?.documents?.version || 1}`;
  const rev = portal.revision || state?.revision || 1;
  const scans = portal.scans ?? (state ? currentBarcodeSamples(state).length : 0);
  const online = ui.shared ? (portal.online !== false) : true;
  const totalTons = state ? (state.scenario.orders.reduce((n, o) => n + o.grossG, 0) / 1000000).toFixed(1) : '42.8';
  const totalCbm = state ? (state.scenario.orders.reduce((n, o) => n + o.volumeL, 0) / 1000).toFixed(1) : '63.0';
  const totalPallets = state ? state.scenario.orders.reduce((n, o) => n + o.count, 0) : 31;

  const lights = portal.roleLights || {
    A: state?.closed ? 'green' : state?.cooperation?.acceptance ? 'active' : 'idle',
    B: state?.planStale ? 'alert' : state?.currentPlan ? 'green' : 'idle',
    C: state?.documents?.review?.status === 'valid' ? 'green' : state?.documents?.preflight ? 'active' : 'idle',
    D: state?.closed ? 'green' : state?.execution?.dispatches?.length ? 'active' : 'idle'
  };
  const lightLabel = { green: '当前就绪 / 已核', active: '协同处理中', alert: '异常待重规划', idle: '待命就绪' };
  const roles = ['A', 'B', 'C', 'D'].map(r => ROLE_META[r]);

  return `<div class="portal-shell lg-portal-shell">
    ${maritimeBackdropHtml('portal')}
    <div class="lg-portal-wrap">
      <header class="portal-topbar lg-pill-bar-portal">
        <div class="portal-top-left">
          <span class="portal-mini-mark">${brandIconSvg('ice', 'ptop', 22)}</span>
          <span class="portal-top-title">豫链山海 · TradeBridge</span>
          <span class="portal-top-sep">|</span>
          <span class="portal-top-sub">中埃跨境海陆联运四岗协同平台</span>
        </div>
        <div class="portal-top-right">
          <span class="portal-chip">东非内陆批次 · 8 票 4 柜</span>
          <span class="portal-chip mono">R${rev} · ${esc(planVer)} · ${esc(docVer)}</span>
          <span class="portal-live ${online ? 'online' : 'offline'}"><i></i>${ui.shared ? (online ? '四岗局域网实时同步' : '正在重连共享台账') : (ui.staticDemo ? '浏览器在线交互演示' : '局域网本地就绪')}</span>
          ${isOverlay ? `<button type="button" class="portal-back-btn" data-action="close-home">${icon('arrow-left')}返回 ${esc(ROLE_META[ui.role]?.code || '')} · ${esc(ROLE_META[ui.role]?.title || '')}</button>` : ''}
        </div>
      </header>

      <main class="portal-main">
        <section class="portal-hero">
          <div class="portal-brand-col">
            <h1 class="portal-hero-h1">豫链山海</h1>
            <div class="portal-hero-h2">中埃海陆联运四岗数智协同平台</div>
            <div class="portal-cta-row">
              <button type="button" class="portal-board-cta" data-action="${isOverlay ? 'open-board-from-home' : 'enter-role'}" data-role="BOARD">
                ${icon('monitor')}<span>进入实时监控大屏</span>
              </button>
              <span class="portal-stage-pill"><i></i>当前态势：${esc(currentStage)}</span>
            </div>
          </div>

          <div class="portal-corridor-col">
            ${borderlessCorridorMapHtml('portal')}
          </div>
        </section>

        <section class="portal-kpi-strip lg-portal-glass">
          <div class="portal-kpi-item">
            <span class="portal-kpi-ico">${icon('clipboard-check')}</span>
            <div><span>当前批次规模</span><strong>8 票 · 4 柜</strong></div>
          </div>
          <div class="portal-kpi-item">
            <span class="portal-kpi-ico">${icon('package')}</span>
            <div><span>在运货量</span><strong>${totalTons} 吨</strong></div>
          </div>
          <div class="portal-kpi-item">
            <span class="portal-kpi-ico">${icon('layers')}</span>
            <div><span>总方量与托盘</span><strong>${totalCbm} m³ · ${totalPallets} 托</strong></div>
          </div>
          <div class="portal-kpi-item">
            <span class="portal-kpi-ico">${icon('file-check-2')}</span>
            <div><span>业务与单证版本</span><strong>R${rev} · ${esc(docVer)}</strong></div>
          </div>
          <div class="portal-kpi-item ok">
            <span class="portal-kpi-ico ok">${icon('shield-check')}</span>
            <div><span>7S 实物扫码核验</span><strong>${scans} / 8 件</strong></div>
          </div>
        </section>

        <section class="portal-stations">
          ${roles.map(r => {
            const isCurrentSeat = isOverlay && ui.role === r.role;
            const tone = lights[r.role] || 'idle';
            const lockedOut = isOverlay && ui.fixedRole && ui.fixedRole !== r.role;
            const act = isCurrentSeat ? 'close-home' : 'enter-role';
            return `<button type="button" class="portal-card lg-portal-glass ${isCurrentSeat ? 'current-seat' : ''} ${lockedOut ? 'other-seat' : ''}" data-action="${act}" data-role="${r.role}">
              <div class="portal-card-top">
                <div class="portal-card-head-left">
                  <span class="portal-role-ico">${icon(ROLE_ICON_NAME[r.code] || 'briefcase-business')}</span>
                  <span class="portal-code">${esc(r.seatLabel)}</span>
                </div>
                <span class="portal-seat">${isCurrentSeat ? '本机当前工位 · 返回' : esc(r.badgeTag)}</span>
              </div>
              <div class="portal-card-title">${esc(r.title)}</div>
              <div class="portal-card-mantra">${esc(r.mantra)}</div>
              <p class="portal-card-desc">${esc(r.desc)}</p>
              <div class="portal-card-foot">
                <span class="portal-light ${tone}"><i></i>${esc(lightLabel[tone])}</span>
                <span class="portal-go">${isCurrentSeat ? '返回工作台' : `进入 ${esc(r.seatShort)}工位`} ${icon('arrow-up-right')}</span>
              </div>
            </button>`;
          }).join('')}
        </section>
      </main>

      <footer class="portal-footer">
        <span>豫链山海 · TradeBridge · 跨境海陆联运四岗数智协同平台</span>
        <span>局域网私有部署</span>
      </footer>
    </div>
  </div>`;
}
