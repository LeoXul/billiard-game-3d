# 技术架构与模块实现（ARCHITECTURE.md）

## 1. 整体架构

本项目采用纯前端原生 ES Modules 架构，所有运行依赖均本地内置在 `vendor/` 目录中，无需构建步骤或外网访问：

- **渲染、灯光、材质与手部层（`js/table.js` + `js/textures.js` + `js/hands.js`）**：
  - 使用 Three.js `ACESFilmicToneMapping` + `PCFShadowMap`，由 `createBilliardStudioEnv` 生成包含 3 盏 4200K 顶灯面板、琥珀吧台背光、壁灯及台呢/胡桃木漫反射的 PMREM 环境贴图，配合 3 盏自适应缩放的 `SpotLight`、`2048×2048` 阴影 `keyLight`、`warmRim`、`coolFill` 以及聚光灯决胜专用 `clutchSpot` 形成层次照明。
  - **动态 9 尺 / 12 尺锦标赛球台重建（`setVariant`）**：`rebuildTableForSpec` 依据 `getVariantSpec(variant)` 实时重建台板、6 个精确袋口、K66/L77 库边、12 个斜角或圆角袋角（`knuckleR`）、外框、木裙、桌面标记（WPA 开球线 vs WPBSA 开球线 + D 区 + 6 彩球点位）、桌腿（8 球 4 根胡桃木方柱腿 vs 斯诺克 8 根车旋桃花心木腿）以及按球台比例缩放的 3 罩吊灯，并同步调用 `barScene.setTableBounds` 通知酒吧场景更新净空范围。
  - **绒毛感精纺台呢与巧粉粒子**：`createClothTextures` 程序化生成含 2800（8 球 Simonis 860）/ 3200（斯诺克 Strachan 6811）根无缝缠绕羊毛微纤维场、斜纹、凹凸/法线与粗糙度贴图；台面采用 `MeshPhysicalMaterial` 展现掠射绒面质感。球台对角木框上放置两块 3D 蓝色巧粉块（`createChalkCubeTextures`）及粉末污迹（`createChalkSmudgeTexture`）；`triggerChalkDust` 驱动最多 36 枚 `Sprite` 蓝色巧粉粒子飘散与沉降。
  - **聚光灯决胜模式（`setSpotlightMode`）**：当 `rules.isClutchMoment` 触发时平滑压暗房间环境光与酒吧舞池光（`barScene.setSpotlightDim`），背景过渡至深色，开启顶置暖色聚光灯与体积光锥聚焦决胜目标球。
  - **3D 关节双手（`js/hands.js`）**：`createPlayerHands` 构建带三节指骨、指甲、白色衬衫袖口、黄铜袖扣与深色西装袖管的左手架杆手与右手握杆手。`updateHands` 每帧将架杆手定位于母球后 `0.22–0.28 m` 并随近库距离平滑抬升适配库顶（`railBlend`），第一人称与瞄准视角下微调偏移以确保永不遮挡视线与母球，第一人称自动隐藏右手；`chalkingProgress`（`0→1`）期间驱动左手持巧粉块抬起并旋转擦抹皮头。
  - **清漆高光球体与双球池**：预构建 16 球（57.15 mm）与 22 球（52.5 mm）两个球池，球体使用 `MeshPhysicalMaterial`（`clearcoat: 1.0`、`clearcoatRoughness: 0.045`、`roughness: 0.10`、`ior: 1.54`）。
  - **5 款 3D 球杆与引导线**：`setCueStyle` 动态切换枫木、白蜡木与碳纤维编织纹理及先角材质；`updateAim` 按球杆的 `aimLength`、`deflectionLength`、`tangentLength` 缩放引导线。

- **酒吧厅与动态互动事件层（`js/bar_scene.js` + `js/events.js`）**：
  - `createBarScene` 构建 `13.6 m × 12.4 m`（`ROOM_HALF_X = 6.8, ROOM_HALF_Z = 6.2`）美式台球酒吧厅，所有吧台、高脚凳、卡座、酒桌、东南角发光舞池地板与光束及巡游路径点均严格约束在 12 尺斯诺克安全净空包络（`|x| >= halfW + 3.25` 或 `|z| >= halfH + 2.35`）之外，杜绝穿模与重叠。
  - 场景内共配置 **7 名性格与服饰各异的客人**（4 名着连衣裙/高跟鞋女客、2 名男客及 1 名专属西装红领带 AI 对手 NPC **Victor**），每个角色向事件系统暴露 `mood`、`lookTarget`、`moodTimer`、`actionTag`、`isFemale`、`isOpponent` 等状态。
  - `createBarEvents` 驱动实时互动：击球后 `onShotResult` 根据进球、绝杀、犯规、呲杆或颤袋（`isJawRattle`）让周围客人转向球台欢呼鼓掌或摇头叹息；`triggerDanceEasterEgg` 挑选中近舞池的女客进行 `7.5–9.7 s` 爵士舞表演并脉冲点亮舞池灯光；`triggerOpponentDistraction` 控制 AI 对手走到玩家余光方向做挥手、伸展、看手机等干扰动作并弹出气泡；`triggerEmote` 响应 4 种快捷表情互动。

- **物理层（`js/physics.js`）**：
  - 零 DOM 依赖的 480 Hz（`DT = 1/480`）固定步长解析 CCD 求解器，通过 `buildTable(spec)` 动态支持 WPA 9 尺 8 球与 WPBSA 12 尺斯诺克双规格球台、圆角袋角 `knuckleR`、速度相关 K66/L77 弹性恢复系数及 Strachan 6811 沿 `+X` 方向台呢顺逆毛偏置（`napBias`）。
  - **颤袋事件**：`resolve` 向 `onEvent` 透传 `jaw: Boolean(jaw)`，且袋角碰撞恢复系数为直库边的 `0.88×`。
  - **侧塞偏移与呲杆**：`shootCueBall(angleRad, speed, spinX, spinY, options)` 按 `effectiveAngle = angleRad - spinX * squirt * min(1, speed / 4.5)` 计算侧塞出杆偏移；当 `forceMiscue` 或 `chalkLevel < 0.25 && (hypot(spinX, spinY) > 0.26 || speed > 3.1)` 时触发概率呲杆，速度衰减至 `0.28–0.45×` 并施加 `±(0.14–0.28) rad` 随机偏角与乱序旋转。
  - **自定义局面与滚动遥测**：提供 `resetRack(variant, seed)`、`loadCustomState(variant, ballList)`、`exportState()`、`getTableSpec()` 及 `getRollingSpeedSum()`（返回所有运动球线速度之和与顺逆毛投影 `napDir`）。

- **规则、4 档 AI 与残局挑战层（`js/rules.js` + `js/config.js`）**：
  - `config.js` 定义两套官方规格、`CUES` 的 `squirt` 与 `chalkRetention`、基于 Mulberry32 的 `getInitialRackPositions(variant, seed)`（`seed !== null` 时在摆球对角线施加 `0..0.6 mm` 即 `±0.3 mm` 可复现微扰）、4 个 `CHALLENGE_PRESETS` 及 URL-safe Base64 `encodeChallenge` / `decodeChallenge`。
  - `rules.js` 实现双规则状态机，新增 `challengeOpening` 自动识别残局预设的初始合法目标球，新增 `isClutchMoment(ballStates)` 判定 8 球黑 8 时刻或斯诺克粉/黑球阶段；`computeAIShot` 依据 `physics.getTableSpec()` 适应 9 尺/12 尺尺寸与斯诺克圆角袋口净空。

- **交互、生理呼吸与相机层（`js/controls.js`）**：
  - 统一键鼠与触控输入，支持 `fpv` / `aim` / `top` / `free` 4 种视角，并在 `updateCamera` 中按 `halfW / 1.27` 缩放 9 尺与 12 尺第一人称视点距离。
  - **生理呼吸、心率与缺氧抖动**：`updateBreath` 实现 4.8 秒非对称呼吸周期（1.6 秒吸气、2.6 秒呼气、0.6 秒静息）、5 组多频 `1/f` 漂移、微颤与实时心率（`68–118 BPM`），支持 `setExternalStress` 叠加事件压力。按住 `Shift` 或 `#btn-focus` 在 `0–2.4 s` 内抑制 82% 晃动，超过 `2.4 s` 后触发 `hypoxia01`（`smoothstep(holdTime, 2.4, 3.65)`）导致晃动倍率飙升与心跳加速。
  - **打巧粉与击球反馈**：`C` 键或 `#btn-chalk` 触发 0.95 秒擦粉动画并在 `0.47 s` 发射巧粉尘粒；击球瞬间触发 120 ms FOV 回弹（`+1.8° × power01`），强力开球（`isBreak && power01 >= 0.78 && !miscue`）触发 45 ms `hitStop` 定帧；仅**新手（rookie）**难度下引导线自动补偿侧塞 `squirt`。

- **主循环、社交互动与 PES 回放层（`js/app.js`）**：
  - 维护每位玩家的巧粉余量与单杆耗粉、同步生理与热度 HUD、监听 `?challenge=` 启动参数与残局弹窗、派发舞池彩蛋/AI 对手干扰/快捷表情气泡、在 `hit()` 中触发移动端 `navigator.vibrate`，并在 `window.__game` 暴露完整自动化接口。
  - 保持 60 Hz 快照采样与隔离回放池，支持高光自动触发 `0.35×` 袋口低角度特写慢动作回放与 `Space` / `Esc` 跳过。

- **声景合成层（`js/audio.js`）**：
  - 零外部音频文件，基于 Web Audio `DynamicsCompressorNode` 合成击球、限流撞球、库边闷响、袋口落袋，以及 v4 新增的 **颤袋声（`playJawRattle`）**、**连续台呢滚动底噪（`updateRollingSound`）**、**擦巧粉声（`playChalkRub`）**、**呲杆声（`playMiscue`）**、**人群欢呼/叹息（`playCrowdCheer` / `playCrowdGroan`）**、**心跳脉冲（`playHeartbeat`）** 与 **表情气泡音（`playEmotePop`）**。

---

## 2. 模块接口数据流

```text
index.html (importmap + HUD + 巧粉/BPM/热度/表情/残局弹窗/选杆/回放浮层)
  └── js/app.js (主循环、60 Hz 回放、巧粉/生理/热度/聚光灯/挑战码调度、window.__game)
        ├── js/config.js      (WPA 9尺/WPBSA 12尺规格、4 档 AI、5 杆配置、种子摆球、4 残局与挑战码编解码)
        ├── js/physics.js     (480 Hz 解析 CCD、动态双规格、jaw 颤袋事件、squirt/miscue、滚动速度遥测)
        ├── js/rules.js       (8 球 & 斯诺克双状态机、残局开局识别、isClutchMoment、4 档 computeAIShot)
        ├── js/table.js       (动态 9尺/12尺 3D 重建、巧粉块与粉尘粒子、聚光灯模式、双球池、5 杆与引导线)
        │     ├── js/textures.js  (绒毛台呢、球面、木纹/碳纤维、巧粉块/粉尘/污迹、3 罩顶灯 PMREM 环境)
        │     ├── js/hands.js     (3D 关节左手架杆手与右手握杆手、自适应库边与擦粉动画)
        │     ├── js/bar_scene.js (12 尺净空酒吧厅、舞池灯光、调酒师与 7 名巡游客人含 AI 对手)
        │     └── js/events.js    (人群欢呼/叹息、舞池跳舞彩蛋、AI 对手干扰与 Live Lounge 表情系统)
        ├── js/controls.js    (键鼠/触控、4.8s 呼吸/BPM/缺氧抖动、打巧粉、FOV/定帧反馈、4 视角与手部同步)
        └── js/audio.js       (Web Audio 撞球/碰库/颤袋/持续滚动底噪/擦粉/呲杆/人群/心跳/表情音效)
```

---

## 3. 多 Agent 并行开发与版本演进记录

### 3.1 v1 / v2 三路并行开发与真实性升级

早期通过 `SPEC.md` 划分文件所有权，由 `codex1`（`physics.js`、`rules.js`）、`codex2`（`controls.js`、`audio.js`、`app.js`）与 `agy`（`textures.js`、`table.js`、`index.html`、`styles.css`）并行完成基础架构，并在 v2 以 480 Hz 解析 CCD 物理求解器替换通用刚体碰撞，补齐 12 斜角袋口、12 圆角袋角、K66 绿呢库边与 Web Audio 程序化音效。

### 3.2 v3 沉浸感与玩法扩展

- 新增 `fpv` 第一人称俯身视角、基础呼吸手抖与 3 秒屏息稳杆；
- 扩展完整斯诺克模式与 4 档 AI；
- 新增 5 款差异化球杆与 PES 风格 `0.35×` 袋口慢动作回放；
- 新增 `js/bar_scene.js` 酒吧厅、微纤维台呢 `sheen` 及 `clearcoat: 1.0` 清漆球体。

### 3.3 v4 四路并行开发分工记录（依据 `CONTRACT.md`）

| Track | 负责文件 | 核心交付 |
| --- | --- | --- |
| **Track 1 (codex1)** | `js/config.js`、`js/physics.js`、`js/rules.js`、`verify/physics_test.mjs` | WPA 9 尺 / WPBSA 12 尺官方参数、`squirt` / `chalkRetention`、种子摆球与 `?challenge=` 编解码、4 残局预设、`jaw` 颤袋事件、呲杆物理、`getRollingSpeedSum`、`isClutchMoment` 与双规格 AI |
| **Track 2 (codex2)** | `js/controls.js`、`js/audio.js`、`js/app.js`、`index.html`、`styles.css` | 非对称生理呼吸/心率/缺氧抖动、擦巧粉交互与损耗、FOV 回弹与开球定帧、颤袋/滚动/擦粉/呲杆/人群/心跳/表情音效、聚光灯与热度 HUD、残局弹窗与移动端震动 |
| **Track 3 (agy)** | `js/table.js`、`js/textures.js`、`js/hands.js` | 动态 9 尺/12 尺 3D 球台与 3 罩吊灯重建、3D 关节架杆手与握杆手（`hands.js`）、物理巧粉块与漂浮粉尘粒子、聚光灯决胜灯光系统 |
| **Track 4 (codebuddy)** | `js/bar_scene.js`、`js/events.js` | 12 尺斯诺克净空扩容与防重叠校验、7 名高精度客人含 AI 对手 NPC、舞池光效与 `events.js` 人群反应/跳舞彩蛋/视野干扰/表情系统 |

---

## 4. 自动化验收脚本（`verify/`）

- **`verify/physics_test.mjs`**：Node 端物理与规则纯数值单元测试（覆盖官方球台规格、种子摆球与挑战码编解码、顺逆毛台呢、库边与圆角袋角反弹、定杆/跟杆/拉杆、加塞偏转与呲杆、抬杆弧线球与跳球、酒瓶碰撞/净空跳过/犯规、超级弹库、5 张派对卡与黄金袋、70/30 观众代打、斯诺克彩球复位、4 档 AI 行为及完整 AI 模拟对局）。
- **`verify/test.mjs`**：基于 Playwright + 无头 Chrome（SwiftShader WebGL）的端到端验收脚本，覆盖桌面端（`1280×720`）、移动端（`390×844`）及本地双标签页 WebSocket 联机测试（自动启动静态服务与 `server/local_ws_server.mjs`，校验采样音频解码、9 尺/12 尺球台切换、抬杆仰角、酒瓶花式挑战与派对抽卡、女客 3D 庆祝特写、联机建房/邀请加入/瞄准同步/出杆换手/自由摆球反向同步，并输出 `verify/v5_*.png`）。

---

## 5. Claude Opus 审计核对与后续社交传播路线图

依据 `/tmp/billiard-v4/opus_audit.md` 逐项核对当前代码实现状态（严格区分**已实现**与**未来计划**）：

### 5.1 审计 Part A：手感与操作升级核对

| 编号 | 审计建议 | 实现状态 | 代码依据 |
| --- | --- | --- | --- |
| **A1** | 击球冲击与声景（`jaw` 颤袋声+人群反应、连续滚动音+顺逆毛滤波、`navigator.vibrate`、FOV 回弹+开球定帧） | **已实现** | `physics.js`（`resolve` 透传 `jaw`）、`audio.js`（`playJawRattle`、`updateRollingSound`）、`app.js`（`impact`、`reactToShot`、`hit` 内 `navigator.vibrate`）、`events.js`（`onShotResult` 处理 `isJawRattle`）、`controls.js`（`contact` 设置 `kick = 0.12` 与 `hitStop = 0.045`、`updateFov`）。 |
| **A2** | 开球摆球可复现的微小随机（`±0.3 mm` 间隙 + `seed` 写入 `?challenge=`） | **底层已实现，正常对局默认未传种子** | `config.js`（`getInitialRackPositions` 实现 `rackRandom(seed)` 与 `0.0006 * random()` 微扰；`encodeChallenge`/`decodeChallenge` 携带 `seed`）、`physics.js`（`resetRack(variant, seed)`）；但 `app.js` 中 `reset()` 调用 `physics.resetRack(variant)` 未传随机种子（`seed` 默认 `null`）。 |
| **A3** | 加塞导致的母球偏移（`squirt`）与弧线（swerve），仅新手瞄准线补偿 | **部分实现（偏移已实现，弧线未实现）** | `config.js`（`CUES` 配置 `squirt`）、`physics.js`（`shootCueBall` 计算 `effectiveAngle = angleRad - spinX * squirt * min(1, speed / 4.5)`）、`controls.js`（仅 `rookie` 难度在引导线补偿 `squirt`）；`advanceCloth` 与 `shootCueBall` 未建模抬杆角度引起的横向弧线（swerve）。 |
| **A4** | 推杆手势出力（第一人称按住后拉再前推，横向偏差叠加到 `swayYaw`） | **未实现** | `controls.js`（`move`、`fire`）仍使用力度条拖拽或空格蓄力，无推杆速度与手势横向偏差联动逻辑。 |
| **A5** | 打丢后的“差之毫厘”复盘（反推理想击球点、偏薄/力度偏差提示与回放理想线） | **未实现** | `app.js`（`finishShot`、`frameReplay`）仅做高光判定、人群反应与实际快照回放，无理想击球点反推与偏差提示。 |

### 5.2 审计 Part B：线上多人与病毒式社交传播路线图（均为未来计划）

所有 Part B 项目建立在当前物理引擎 `DT = 1/480`、步进无随机数的确定性基础之上，当前仓库均**尚未实现**：

| 编号 | 规划阶段 | 特性名称 | 核心设计与依赖基础 |
| --- | --- | --- | --- |
| **B1** | **v4.1（零服务器）** | 幽灵杆 H-O-R-S-E 异步挑战 | 复用已实现的 `?challenge=` 编解码与 `app.js` 的 `interpolate` 轨迹插值，将单杆参数（`seed`、局面、角度、力度、加塞、球杆）编码进 URL，以半透明幽灵母球重放对手击球供好友复刻与转发；需先做跨浏览器浮点一致性验证与输入参数量化取整。 |
| **B4** | **v4.1（零服务器）** | 一键高光竖屏短片，片尾即邀请 | 在已实现的 PES 慢动作回放期间利用 `MediaRecorder`（`canvas.captureStream`）录制 9:16 竖屏短片，叠加 `classifyHighlight` 标签、切角、距离及 `controls.getBioState().bpm` 字幕，并在片尾生成二维码或 `?challenge=` 挑战链接。 |
| **B2** | **v5（实时联网）** | 酒吧观战厅：在台边压一枚硬币排队 | 将 `bar_scene.js` 扩展为多台好友实时对局大厅，仅同步击球参数本地重算；支持第一人称走到台边观战、表情驱动角色动作与「压硬币上桌」排队守擂机制。 |
| **B3** | **v5（实时联网）** | 酒水押注副局与派对规则 | 观众使用虚拟酒水券预测单杆结果、输家 NPC 端酒至赢家台边；结合现有 `controls.js` 呼吸晃动与引导线机制扩展「醉拳局」「闭眼局」「左手局」等派对规则。 |
| **B5** | **v5（账号与联赛）** | 我的酒吧：守擂和名人墙 | 玩家可定制个人酒吧装修、音乐与台呢物理参数（品牌、绒毛方向、台速）形成主场优势，好友踢馆获胜后在「本店传说」霓虹墙留下永久 3D 奖杯，并支持每周 8 人串吧淘汰锦标赛。 |

---

## 6. v5 架构演进：派对玩法、3D 互动演出与实时联机

### 6.1 抬杆物理、酒瓶障碍与派对规则层

- **抬杆弧线与跳球（`js/config.js`、`js/physics.js`、`js/controls.js`、`js/table.js`）**：
  - `ELEVATION_LIMITS` 限定仰角 `0° – 75°`（默认 `0°`），`> 5°` 配合侧塞触发 **弧线球（Massé）**（倾斜旋转轴并由台呢滑移摩擦产生横向弯曲），`>= 30°` 且 `spinY <= 0.35` 配合足够速度/力度（`speed >= 2.6 || power01 >= 0.42`）触发 **跳球（Jump Shot）**（`vy = speed * sin(pitch) * 0.36`，按 `g = 9.81 m/s²` 离台飞行与阻尼反弹）。
  - `raycastAim` 连续追踪多段滑动/跳跃轨迹并输出 `curvePoints` 与 `isJump`，`table.js` 据此渲染弧线引导线或金色跳球抛物线，球体阴影随高度衰减。
- **酒瓶花式挑战（`BOTTLE_CHALLENGES`）**：
  - 物理层 `setObstacles` / `bottleTime` / `knockBottle` 建模半径 `0.036 m`、视觉高度 `0.23 m`、默认净空阈值 `0.082 m` 的圆柱障碍；未越过净空发生碰撞时向母球/目标球传递 `35%` 法向冲量并派发 `bottle_hit` 事件，渲染层 `table.js` 驱动玻璃酒瓶倾倒、弹跳、沿台呢翻滚及延长阴影，规则层 `recordBottleHit` 统一判定 **「撞倒酒瓶犯规！」**。
  - `encodeChallenge` / `decodeChallenge` 兼容扩展可选 `obstacles` 字段，保留旧挑战码向后兼容。
- **派对抽卡（`PARTY_CARDS`、`js/rules.js`、`js/app.js`）**：
  - `rules.js` 维护 `partyMode` 与单杆生效的 `activePartyCard`（`blind_shot`、`tipsy_vision`、`golden_pocket`、`super_cushion`、`free_chalk`），`app.js` 在开启派对抽卡后每 `3` 杆调用 `drawPartyCard()`，分别联动 `controls.setBlindMode`、`controls.setTipsyMode`（叠加 `body.tipsy` 与 `#tipsy-vignette`）、`sceneApi.setGoldenPocket`（含 8 球额外热度及斯诺克双倍得分）、`physics.setShotModifiers({ cushionCOR: 0.95 })` 与 `controls.calmBreath()`，结算后自动失效。

### 6.2 观众代打、3D 酒吧演出与音频扩展

- **观众随机代打（`computeSpectatorAssistShot` + `triggerAssistOffer`）**：
  - `app.js` 在启用 `#distractions-enabled` 且满足非进球或聚光灯状态时以 `22%` 概率触发 `3` 秒可取消倒计时提示（`#assist-prompt`）；接受后按 `70%` **隐藏老球痞（`pro` / `Julian`）** 与 `30%` **微醺酒鬼（`drunk` / `Marcus`）** 生成击球方案，`bar_scene.js` 的 `triggerPatronAssistWalk` 调度对应 3D 客人走至母球后演示瞄准或摇晃动作并出杆。
- **3D 酒吧干扰与女客庆祝（`js/bar_scene.js`、`js/events.js`、`js/audio.js`）**：
  - `events.js` 在自动巡游节奏及联机观众互动中调度 `triggerSightlineBlock`（服务员手持 `drinkTray` 横穿瞄准视线）、`triggerSpotlightSweep`（彩色扫台灯锥与地面光斑）、`triggerGlassSlam`（`shake` 相机抖动与心率飙升）及 `triggerChalkGift`（补满 `100%` 巧粉）。
  - 获胜（`hug`）或斯诺克破 50 / 三连进（`kiss`）触发 `triggerWomanCelebration`，使女客行至北侧长库旁，配合 `getCelebrationFocus` 镜头混合与 3D 挤压倒角爱心、星光粒子完成 `4.5 s` 特写庆祝。
  - `audio.js` 在真实 MP3 采样与 3 首爵士 BGM（`BGM_TRACKS`）基础上新增 `playBottleClink`、`playKissChime`、`playPartyCardFlip`、`playGlassSlam` 合成声景。

### 6.3 实时联机双端同协议架构与部署

```text
浏览器客户端 (js/net.js + js/app.js)
  │  resolveWsUrl(): ?ws= 覆盖 > localhost/127.0.0.1 -> ws://127.0.0.1:8767/ws > 生产 wss://<host>/ws
  ├──────────────────────────────┬──────────────────────────────┐
  ▼                              ▼                              │
本地开发/测试                  Cloudflare 生产环境               │
server/local_ws_server.mjs     worker/src/index.js              │
(手写 RFC 6455 Node WS 服务)   (Worker + Room Durable Object)   │
  └──────────────┬───────────────┘                              │
                 ▼                                              │
          worker/src/room.js (共享房间协议核心 Room)             │
          - 座位分配 (player1 / player2 / spectator)             │
          - 100ms 瞄准节流同步 (aim_sync) & 出杆/结算转发         │
          - 掉线/10s 快速匹配超时 -> 电脑补位 (ai_takeover)      │
          - 观众互动 (spectator_nudge) & 压硬币排队 (coin_queue) │
```

- **同协议双传输**：`worker/src/room.js` 不依赖任何特定运行时 API，同时被本地 `server/local_ws_server.mjs`（可通过 `./start_game.sh` 或 `WS_PORT=8767 node server/local_ws_server.mjs` 启动）与线上 `worker/src/index.js`（Durable Object `Room` 实例按 4 位房间码 `idFromName(code)` 路由）直接复用。
- **Cloudflare 部署要点**：
  - **Workers + Durable Objects**：`worker/wrangler.toml` 已声明 `name = "billiard-ws"`、`main = "src/index.js"`、`ROOM` Durable Object 绑定及 `v1` 迁移；在 `worker/` 下执行 `npx wrangler deploy` 即可上线。
  - **Pages 静态前端**：根目录包含 `index.html`、`styles.css`、`js/`、`assets/` 与 `vendor/`，无构建步骤，可直接部署至 Cloudflare Pages；将同域 `/ws*` 与 `/room/*` 路由绑定到 `billiard-ws` Worker 即可开箱支持 `wss://<host>/ws` 联机，跨域名测试时可通过 `?ws=wss://...` 指定服务端。
