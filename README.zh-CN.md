<div align="center">

# 豫链山海 · TradeBridge

**离线优先的多角色跨境多式联运与集拼重组协同工作台**

*精确 0/1 整数规划（MILP）集拼优化 · 强门禁四岗内控状态机 · Code 128 扫码防错 · 本地 Ollama 受控单证提取*

[English](./README.md) | **简体中文**

[![CI](https://github.com/radioarson-blip/tradebridge/actions/workflows/ci.yml/badge.svg)](https://github.com/radioarson-blip/tradebridge/actions/workflows/ci.yml)
[![在线演示](https://img.shields.io/badge/在线演示-GitHub%20Pages-0A84FF.svg)](https://radioarson-blip.github.io/tradebridge/)
[![License: MIT](https://img.shields.io/badge/License-MIT-0A84FF.svg)](./LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D20-339933.svg)](https://nodejs.org/)
[![Dependencies](https://img.shields.io/badge/运行时依赖-仅%201%20个%20MILP%20求解器-64D2FF.svg)](#系统架构)
[![Tests](https://img.shields.io/badge/自动化测试-203%20项单测%20%2B%2014%20项接口校验-0A84FF.svg)](#运行测试)

**[打开在线交互演示站](https://radioarson-blip.github.io/tradebridge/)** · **[直达 9 阶段闭单监控大屏](https://radioarson-blip.github.io/tradebridge/?role=BOARD&demo=completed)**

![豫链山海门户首页](./docs/screenshots/portal-home.png)

</div>

---

## 项目简介

在面向内陆干港的跨境海陆多式联运（如“青岛港 → 吉布提港 → 莫焦干港”走廊）中，业务风险往往集中在跨岗位交接处：一旦开航前遭遇船司突发断舱，传统的单柜应急换船极易击穿预算红线、牵连近百项单证字段漏改、引发码头旧唛头错装，甚至在结算环节被夹带重复代理费。

**豫链山海（TradeBridge）** 用一套**零数据库、零重型框架、单进程即启的 Node.js + 原生前端工程**（同时支持编译为 GitHub Pages 纯静态浏览器演示版），完整建模并跑通了 9 阶段跨境履约闭环：

- **精确 0/1 整数规划引擎（`src/core/optimizer.js`）**：穷举合法子集并记录每条剔除原因，在浏览器 Web Worker 中运行零容差 MILP 求解（服务端二次复算全覆盖与运力守恒），并在同一约束下量化对比“全局跨柜重组”与“局部单柜换船”的成本差额。
- **跨岗强门禁与权责分立状态机（`src/core/workflow.js`）**：围绕 **跨境商务主管（A）**、**联运规划专员（B）**、**单证合规专员（C）**、**履约调度专员（D）** 与只读 **实时监控大屏（BOARD）** 落实“制审分离”与“审付分离”。上游条件与数据指纹一变，下游审批、单证复核与账单自动失效重审。
- **本地私有 AI 审单 + 确定性规则兜底（`scripts/four-host-server.mjs`）**：可选对接本机 **Ollama**（`127.0.0.1:11434`），通过严格 JSON Schema 约束仅从当轮源凭证提取字段，确保商业单证不出内网；模型离线或超 12 秒时自动无感切换为确定性规则引擎，绝不阻断业务，也不越权自动放行。
- **7S 现场 Code 128 扫码防错（`src/core/code128.js`、`src/core/enhancements.js`）**：纯 JavaScript 实现 ISO/IEC 15417 Code 128 矢量条码生成与核验门禁，精细区分“旧签错柜拦截”“重复扫码”“格式错误”与“中文全角输入法防呆”。
- **同码查重与审付闭环（`src/core/finance.js`）**：全系统金额/重量/容积采用整数底层计量（分/克/升）杜绝浮点误差，支持重复收费查证异议、合法超权上报特批与零差额收付水单核销。
- **三级写盘容灾与乐观锁并发保护**：服务端采用串行写队列 + 原子写盘重命名（`dist/.runtime/state.json`），主目录异常时自动降级至临时目录或内存台账继续运行，过期版本提交自动拦截返回 `HTTP 409`。

---

## 界面预览

### 四岗协同工作台与集拼方案分析（联运规划专员）
![联运规划工作台](./docs/screenshots/workbench-planner.png)

### 实时监控大屏（只读执行态总览）
![实时监控大屏](./docs/screenshots/control-wall.png)

---

## 快速开始

### 环境要求
- **Node.js >= 20**
- 可选：**Python 3**（仅用于通过 `scripts/qr.py` 生成二维码 SVG；Code 128 一维码为纯 JS 零依赖生成）
- 可选：**Ollama**（如 `ollama pull qwen2.5:3b`）用于体验本地私有大模型单证提取；未安装时系统自动启用内置离线规则引擎

### 1. 本地启动（单人体验 / 多机局域网协同）

```bash
git clone https://github.com/radioarson-blip/tradebridge.git
cd tradebridge
npm install
npm run build
npm start
```

浏览器打开 **`http://127.0.0.1:4570/`**：
- 门户首页：`http://127.0.0.1:4570/`
- 各岗位直达：`/?role=A`（商务）、`/?role=B`（规划）、`/?role=C`（单证）、`/?role=D`（调度）、`/?role=BOARD`（实时监控大屏）
- 单人体验模式：进入任一工位后，可直接点击左侧栏随时切换四个岗位。
- 局域网多机锁定工位模式：使用 `npm run start:lan` 启动，在各工位 URL 后追加 `&lock=1`（如 `http://<局域网IP>:4570/?role=A&lock=1`）。

### 2. 构建纯静态浏览器演示版（适配 GitHub Pages）

```bash
npm run build:pages
```

会在 `pages/` 目录生成完全无后端依赖的静态应用（基于 `localStorage` + Web Worker 求解）：
- 仓库已内置 `.github/workflows/pages.yml`，在 GitHub 仓库设置中将 Pages 来源选为 **GitHub Actions** 即可自动上线在线演示。
- 在链接后追加 `?role=BOARD&demo=completed` 可直接预览 9 阶段全部闭单的监控大屏态势。

---

## 系统架构

完整架构拆解见 [`docs/architecture.md`](./docs/architecture.md)，暗夜液态毛玻璃视觉规范见 [`docs/DESIGN.md`](./docs/DESIGN.md)。

---

## 运行测试

项目基于 Node 原生 `node:test` 内置 **203 项单元测试** 与 **14 项服务端接口集成校验**（覆盖四岗权限拦截、乐观锁 409 冲突保护、Ollama 降级与严格模式、条码/二维码生成、三级写盘容灾、监控大屏只读防写等）：

```bash
npm run build
npm test
npm run test:api
```

---

## 数据与免责声明

本仓库 `data/` 目录中的全部企业名称、买卖双方、集装箱号、订单货量、船期运价与结算单据均为**脱敏虚构的示范仿真数据**，仅用于软件演示、运筹算法验证与供应链教学研究，不代表任何真实企业的商业合同、结算账单或实际经营数据。

---

## 开源协议

本项目基于 [MIT License](./LICENSE) 开源；第三方组件许可声明见 [`THIRD_PARTY_LICENSES.md`](./THIRD_PARTY_LICENSES.md)。
