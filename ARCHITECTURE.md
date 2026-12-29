# 技术架构与三 Agent 并行分工（ARCHITECTURE.md）

## 1. 整体架构

本项目采用纯前端原生 ES Modules 架构，全部依赖内置在 `vendor/` 目录中，无需构建步骤或外网访问：

- **渲染层（Three.js）**：`ACESFilmicToneMapping` + `PCFShadowMap` + 三罩台球顶灯 PMREM 环境反射、Aramith 酚醛树脂清漆球（含母球 6 红点）、Simonis 860 精纺台呢与 12 斜角袋口/圆角袋角。
- **物理层（自研 480 Hz CCD 解析求解器）**：零 DOM 依赖纯 ES Module；480 Hz 固定子步 + 连续碰撞检测（TOI），完整实现 Han/Alciatore 滑动→纯滚动台呢摩擦（真定杆/跟杆/拉杆）、球-球碰撞弹性与摩擦抛偏（throw）、速度相关 K66 库边回弹与左右塞吃库偏转、12 斜角袋口 + 12 圆角袋角弹袋及重力落袋。
- **规则与 AI 层（`js/rules.js`）**：完整美式八球状态机 + 基于几何切角、通视遮挡检测和自由球选位的 AI 击球评估器。
- **交互与运镜层（`js/controls.js` + Tween.js）**：统一处理桌面键鼠与移动端触控，内置「瞄准视角 / 俯视全局 / 自由环绕（OrbitControls）」平滑切换与击球跟拍运镜。
- **音效层（`js/audio.js` + Web Audio API）**：零音频素材文件，按撞击速度实时合成球杆击球、多模态撞球清脆声、库边闷响与袋口滚落声。

---

## 2. 模块接口数据流

```text
index.html (importmap)
  └── js/app.js (主循环 & HUD & window.__game)
        ├── js/config.js    (共享常量与 16 球初始排布)
        ├── js/physics.js   (480 Hz CCD 台球物理 / 遥测 / raycastAim)
        ├── js/rules.js     (美式八球规则结算 / computeAIShot)
        ├── js/table.js     (Three.js 3D 球台、16 球、球杆、3D 瞄准组)
        │     └── js/textures.js (程序化台呢、胡桃木、球体与 PMREM 贴图)
        ├── js/controls.js  (瞄准、蓄力、加塞、自由球、Tween.js 相机)
        └── js/audio.js     (Web Audio 实时程序化音效)
```

---

## 3. 三 Agent 并行开发分工记录

通过 `SPEC.md` 严格划分文件所有权，三路 Agent 并行实现零冲突合流：

| Agent | 使用模型 | 推理档位 | 负责文件 | 核心职责 |
| --- | --- | --- | --- | --- |
| **codex1** | `gpt-6.3-astra` | `xhigh`（初版）/ `high`（镜头精修） | `js/physics.js`、`js/rules.js`（及桌面镜头安全区精修） | Ammo.js 16 球刚体物理、加塞、落袋、瞄准射线；美式八球规则引擎与 AI 对手 |
| **codex2** | `gpt-6.3-astra` | `xhigh` | `js/controls.js`、`js/audio.js`、`js/app.js` | 键鼠/触控操控、蓄力条/加塞盘/自由球交互、Tween.js 相机、Web Audio 音效与主循环 |
| **agy** | `gemini-4-neon-high` | 默认 | `js/textures.js`、`js/table.js`、`index.html`、`styles.css` | 暗调台球厅灯光与无缝背景、胡桃木库边、祖母绿台呢、16 球贴图、球杆/瞄准线与响应式 HUD |

---

## 3.1 真实性大升级记录（v2）

- **物理引擎（`codex1` / `gpt-6.3-astra` / `xhigh`）**：以纯 JS 480 Hz 解析 CCD 台球求解器取代通用 Ammo.js 刚体碰撞，补齐滑动→纯滚动摩擦、定杆/跟杆/拉杆、左右塞吃库偏转、12 斜角袋口与 12 圆角袋角碰撞及重力落袋，并新增 `verify/physics_test.mjs` 六项数值单测。
- **球房视觉（`agy` / `gemini-4-neon-high`）**：对齐物理袋口几何，升级 K66 绿呢库边、哑光古铜角/中袋铸件与皮革护盾、三罩台球顶灯高光条反射、Simonis 860 精纺台呢与 Aramith 酚醛树脂球。
- **手感与音效（`codex1` / `gpt-6.3-astra` / `high`，因 `codex2` 5 小时额度已满自动切主账号）**：按力度 2–32 cm 拉杆与 7 cm 穿透式出杆、防削波 Web Audio 树脂清脆撞击/K66 橡胶闷响/皮革木框落袋音效与平滑跟拍运镜。

## 4. 自动化验收（`verify/physics_test.mjs` & `verify/test.mjs`）

使用无头 Google Chrome（SwiftShader WebGL）+ Playwright 实测：
- 桌面端（`1280×720`）与移动端（`390×844`）加载：**0 console errors、0 warnings、0 failed requests**。
- 物理开球实测：冲球后 15 颗目标球全部真实散开并在固定步长下稳定静止，成功进袋并触发规则结算。
- AI 回合实测：在 `ai` 模式下自动切入电脑回合、平滑旋转瞄准、完成击球并推进规则状态。
