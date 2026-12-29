# 技术架构与模块实现（ARCHITECTURE.md）

## 1. 整体架构

本项目采用纯前端原生 ES Modules 架构，所有运行依赖均本地内置在 `vendor/` 目录中，无需构建步骤或外网访问：

- **渲染、灯光与材质层（`js/table.js` + `js/textures.js`）**：
  - 使用 Three.js `ACESFilmicToneMapping` + `PCFShadowMap`，由 `createBilliardStudioEnv` 生成包含 3 盏 4200K 顶灯面板、琥珀吧台背光、壁灯及台呢/胡桃木漫反射的 PMREM 环境贴图，配合 3 盏 `SpotLight`、`2048×2048` 阴影 `keyLight`、`warmRim` 与 `coolFill` 形成层次照明。
  - **绒毛感精纺台呢**：`createClothTextures` 程序化生成含 2800（8 球 Simonis 860）/ 3200（斯诺克 Strachan）根无缝缠绕羊毛微纤维场、斜纹、凹凸/法线与粗糙度贴图；台面与库边采用 `MeshPhysicalMaterial`（`roughness: 0.92`、`sheen: 0.55`、`sheenRoughness: 0.72`）展现掠射绒面质感，并支持 8 球与斯诺克（含开球线、D 区及 6 点位）材质切换。
  - **清漆高光球体与双球池**：预构建 16 球（57.15 mm）与 22 球（52.5 mm）两个球池，球体使用 `MeshPhysicalMaterial`（`clearcoat: 1.0`、`clearcoatRoughness: 0.045`、`roughness: 0.10`、`ior: 1.54`、`reflectivity: 0.96`、`envMapIntensity: 1.35`）。
  - **5 款 3D 球杆与引导线**：`setCueStyle` 根据 `CUES` 配置动态切换枫木（`createMapleWoodTexture`）、白蜡木（`createAshWoodTexture`）与碳纤维编织（`createCarbonWeaveTexture`）杆身，匹配铜/暗钢/酚醛白先角与后把镶嵌纹理；`updateAim` 按当前球杆的 `aimLength`、`deflectionLength`、`tangentLength` 缩放瞄准线、目标球路径及母球分离角切线。
- **酒吧厅与动态客人层（`js/bar_scene.js`）**：
  - `createBarScene` 构建 `10.4 m × 8.4 m` 美式台球酒吧厅（实木拼接地板、深绿俱乐部地毯、单面内向护墙板与暴露红砖墙、背面剔除天花板以防俯视遮挡、背光琥珀酒柜与 48 个 `InstancedMesh` 酒瓶、调酒师动画、霓虹灯牌、皮质卡座、烛光酒桌、挂壁球杆架与复古海报）。
  - 构建 6 名角色骨骼（4 名着连衣裙/高跟鞋的女性客人与 2 名男士），通过 `enforceTableClearance` 约束巡游路径点严格位于球台安全区外，在 `update(dt)` 中驱动行走步态、臀肩摆动、驻足朝向球台/吧台与举杯轻啜等动作。
- **物理层（`js/physics.js`）**：
  - 零 DOM 依赖的 480 Hz 固定子步解析 CCD 求解器，支持 `buildTable(spec)` 动态切换 `8ball` 与 `snooker` 双规格球台与袋口捕捉半径、滑动→纯滚动台呢摩擦、球-球/K66 库边摩擦冲量与圆角袋角碰撞。
  - `shootCueBall` 支持传入球杆 `maxSpeed` 与 `spinScale`；`canPlaceCueBall` 支持 8 球开球线限制与斯诺克 `dZoneOnly` 校验；`respotBall` 实现斯诺克彩球本点/高分空点/沿置球线防重叠顺延复位；`getShotTelemetry` 输出 `cutAngleDeg`、`travelDist`、`bankHit`、`comboHit` 与 `firstContactDistance` 供回放分级使用。
- **规则与 4 档 AI 层（`js/rules.js` + `js/config.js`）**：
  - 完整支持美式 8 球与斯诺克双规则状态机（红彩交替、彩球复位列表 `respotIds`、清彩顺序、犯规罚分、单杆/最高分统计及平分重置黑球加赛）。
  - `computeAIShot` 按 `AI_DIFFICULTY_PROFILES`（`rookie` / `amateur` / `pro` / `master`）控制三角分布瞄准/力度噪声、最大切角 `maxCutAngleDeg`、加塞抛偏补偿 `spinSkill`、`chooseLeave` 走位权重 `positionWeight`、防守倾向 `safetyProb` 与解斯诺克单库解球。
- **交互、呼吸手抖与相机层（`js/controls.js`）**：
  - 统一键鼠与触控输入，支持 `fpv`（第一人称，母球后方 `0.68 m`、高度 `r + 0.145 m`）、`aim`（瞄准）、`top`（俯视）与 `free`（`OrbitControls` 自由环绕）4 种视角及 Tween.js 平滑过渡与击球跟拍。
  - `updateBreath` 合成受 `swayFactor`、蓄力与加塞影响的多频正弦呼吸手抖（`swayYaw` / `swayPitch` / `bob`）；按住 `Shift` 或 `#btn-focus` 消耗 3 秒体力（松开 4 秒恢复）触发 `holdingBreath`，平滑降低 82% 晃动并联动 HUD 体力条与角度指示。
- **主循环与 PES 慢动作回放层（`js/app.js`）**：
  - 协调物理步进、HUD 状态同步、AI 思考延时调度与 `window.__game` 自动化接口。
  - 击球过程中以 60 Hz 采样帧快照至 `lastShotFrames` 并记录 `pocketEvents`；击球结束后 `classifyHighlight` 对绝杀、高分彩球、连进多球、翻袋/传球、薄切（≥ 48°）与远台长进（≥ 1.15 m）自动触发 `startReplay`。`updateReplay` 与 `frameReplay` 通过四元数球面插值与阻尼袋口低角特写跟踪播放 `0.35×` 慢动作（手动回放以 `1.0×` 衔接 `0.35×` 特写），并与实时物理池隔离以免影响斯诺克复位球状态。
- **音效层（`js/audio.js`）**：
  - 零外部音频文件，基于 Web Audio `DynamicsCompressorNode` 实时合成击球、分声部限流撞球、库边闷响、袋口滚落以及屏息稳杆启动时的低频心跳/呼吸脉冲（`playFocus`）。

---

## 2. 模块接口数据流

```text
index.html (importmap + HUD + 选杆/帮助/结算/回放浮层)
  └── js/app.js (主循环、60 Hz 回放采样与分类、HUD 同步、AI 调度、window.__game)
        ├── js/config.js      (8 球/斯诺克常量、4 档 AI 参数、CUES 5 杆配置、CAMERA_MODES)
        ├── js/physics.js     (480 Hz 解析 CCD、双规格球台、respotBall、raycastAim、遥测)
        ├── js/rules.js       (8 球 & 斯诺克双状态机、4 档 computeAIShot)
        ├── js/table.js       (Three.js 球台、双球池、5 杆样式/引导线、灯光、setVariant)
        │     ├── js/textures.js  (绒毛台呢、球面、木纹/碳纤维、3 罩顶灯 PMREM 环境)
        │     └── js/bar_scene.js (酒吧厅建筑、酒柜/卡座、调酒师与 6 名巡游动画客人)
        ├── js/controls.js    (键鼠/触控、呼吸手抖与屏息稳杆、4 视角相机、Tween.js 运镜)
        └── js/audio.js       (Web Audio 程序化击球/撞球/碰库/进袋/屏息音效)
```

---

## 3. 三 Agent 并行开发分工记录（v1 / v2）

通过 `SPEC.md` 划分文件所有权，早期版本由三路 Agent 并行实现：

| Agent | 使用模型 | 推理档位 | 负责文件 | 核心职责 |
| --- | --- | --- | --- | --- |
| **codex1** | `gpt-6.3-astra` | `xhigh` / `high` | `js/physics.js`、`js/rules.js` | 480 Hz 解析 CCD 物理、加塞、落袋、瞄准射线；8 球规则引擎与 AI 对手 |
| **codex2** | `gpt-6.3-astra` | `xhigh` | `js/controls.js`、`js/audio.js`、`js/app.js` | 键鼠/触控操控、蓄力/加塞/自由球交互、Tween.js 相机、Web Audio 音效与主循环 |
| **agy** | `gemini-4-neon-high` | 默认 | `js/textures.js`、`js/table.js`、`index.html`、`styles.css` | 台球厅灯光与背景、胡桃木库边、台呢/16 球贴图、球杆/瞄准线与响应式 HUD |

### 3.1 真实性大升级记录（v2）

- **物理引擎**：以纯 JS 480 Hz 解析 CCD 台球求解器取代通用刚体碰撞，补齐滑动→纯滚动摩擦、定杆/跟杆/拉杆、左右塞吃库偏转、12 斜角袋口与 12 圆角袋角碰撞及重力落袋，并新增 `verify/physics_test.mjs` 数值单测。
- **球房视觉**：对齐物理袋口几何，升级 K66 绿呢库边、哑光古铜角/中袋铸件与皮革护盾、三罩台球顶灯高光条反射、Simonis 860 精纺台呢与 Aramith 酚醛树脂球。
- **手感与音效**：按力度 2–32 cm 拉杆与 7 cm 穿透式出杆、防削波 Web Audio 撞击/库边/落袋音效与跟拍运镜。

### 3.2 沉浸感与玩法扩展（v3）

- **视角与瞄准拟真**：新增 `fpv` 第一人称俯身视角（`js/controls.js`），并加入受球杆稳定性/力度/加塞影响的呼吸手抖与 3 秒体力「屏息稳杆」机制。
- **双项目与 4 档 AI**：扩展完整斯诺克模式（22 球、D 区摆球、彩球复位、清彩顺位、犯规罚分与平分黑球加赛），并在 `js/config.js` / `js/rules.js` 实现新手/业余/职业/大师 4 档 AI。
- **装备与回放系统**：新增 5 款视觉与物理属性各异的球杆（影响最高速度、瞄准/预测线长度、加塞倍率与晃动系数），并在 `js/app.js` 实现 PES 风格 `0.35×` 袋口低角特写慢动作回放与高光自动触发。
- **酒吧环境与高级材质**：新增 `js/bar_scene.js` 打造美式台球酒吧厅与 6 位自主行走小酌的客人；升级程序化羊毛微纤维台呢 `sheen` 质感及 `clearcoat: 1.0` 球体清漆光照。

---

## 4. 自动化验收脚本（`verify/`）

- **`verify/physics_test.mjs`**：Node 端物理引擎纯数值单元测试（定杆/跟杆/拉杆、球-球抛偏、左右塞吃库偏转、双规格落袋及瞄准射线等校验）。
- **`verify/test.mjs`**：基于 Playwright + 无头 Chrome（SwiftShader WebGL）的端到端验收脚本，覆盖桌面端（`1280×720`）与移动端（`390×844`）加载、开球物理与 AI 回合推进、4 种相机视角、4 档 AI 难度、5 款球杆切换、酒吧客人数量检查、呼吸手抖与 `Shift` / `#btn-focus` 屏息稳杆、斯诺克 22 球及 HUD 更新，以及 PES 慢动作回放触发与跳过。
