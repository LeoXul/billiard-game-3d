# 技术架构与三 Agent 并行分工（ARCHITECTURE.md）

## 1. 整体架构

本项目采用纯前端原生 ES Modules 架构，全部依赖内置在 `vendor/` 目录中，无需构建步骤或外网访问：

- **渲染层（Three.js）**：`ACESFilmicToneMapping` + `PCFShadowMap` + PMREM 棚拍软箱环境反射 + 16 球贴地接触阴影。
- **物理层（Ammo.js）**：固定步长 `1/240s` 累加器、6 段带袋口缺口的库边刚体、球体滚动阻尼与高/低/左右塞（Follow / Draw / English）角速度耦合、低速静止阈值与丝滑落袋动画。
- **规则与 AI 层（`js/rules.js`）**：完整美式八球状态机 + 基于几何切角、通视遮挡检测和自由球选位的 AI 击球评估器。
- **交互与运镜层（`js/controls.js` + Tween.js）**：统一处理桌面键鼠与移动端触控，内置「瞄准视角 / 俯视全局 / 自由环绕（OrbitControls）」平滑切换与击球跟拍运镜。
- **音效层（`js/audio.js` + Web Audio API）**：零音频素材文件，按撞击速度实时合成球杆击球、多模态撞球清脆声、库边闷响与袋口滚落声。

---

## 2. 模块接口数据流

```text
index.html (importmap)
  └── js/app.js (主循环 & HUD & window.__game)
        ├── js/config.js    (共享常量与 16 球初始排布)
        ├── js/physics.js   (Ammo.js 物理步进 / 遥测 / raycastAim)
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

## 4. 自动化验收（`verify/test.mjs`）

使用无头 Google Chrome（SwiftShader WebGL）+ Playwright 实测：
- 桌面端（`1280×720`）与移动端（`390×844`）加载：**0 console errors、0 warnings、0 failed requests**。
- 物理开球实测：冲球后 15 颗目标球全部真实散开并在固定步长下稳定静止，成功进袋并触发规则结算。
- AI 回合实测：在 `ai` 模式下自动切入电脑回合、平滑旋转瞄准、完成击球并推进规则状态。
