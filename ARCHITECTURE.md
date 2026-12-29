# 3D 台球俱乐部 v6 技术架构

浏览器负责物理模拟、判罚、渲染和回放。联机服务通过 WebSocket 同步房间，通过 HTTP API 管理账号、积分和排行榜。本地 Node.js 服务与 Cloudflare Worker 复用同一套房间和账号逻辑。启动和部署步骤见 [README](README.md)。

## 模块与数据流

```text
index.html + styles.css
└── js/app.js                 主循环、HUD、回放与结算
    ├── config.js             球台、球杆、难度、挑战、段位与成就
    ├── controls.js           键鼠、触控、陀螺仪、呼吸与相机
    ├── physics.js → rules.js 碰撞与击球记录 → 判罚、换手、AI 决策
    ├── table.js              球台、球杆、引导线与灯光
    │   └── textures.js / hands.js / bar_scene.js / events.js
    ├── audio.js              Web Audio 采样、合成音效与背景音乐
    ├── profile.js            个人档案、本机奖励与对局上报
    └── net.js                WebSocket 房间与账号 REST 客户端
```

`index.html` 用 import map 加载 `vendor/` 中的依赖。另有一项跨目录依赖，`js/profile.js` 从 `worker/src/accounts.js` 导入 `computeMatchAward`，供离线结算使用。部署静态站点时须保留该模块的相对路径。

## 一杆球的生命周期

1. **瞄准与出杆**。变更项目时，`getVariantSpec` 为物理、渲染和 AI 提供一致的 9 尺或 12 尺球台参数。`controls.js` 综合方向、力度、加塞、仰角、球杆和呼吸晃动，调用 `raycastAim` 预测路线。仅新手难度的引导线补偿侧塞偏移。出杆前 `app.js` 保存球位和合法目标球。
2. **物理模拟**。`physics.js` 以 480 Hz 固定步长执行解析连续碰撞检测（CCD）。`shootCueBall` 处理侧塞偏移和呲杆风险。仰角超过 5° 配合侧塞可形成弧线，达到 30° 且击球点和力度满足条件时可起跳。酒瓶碰撞会派发 `bottle_hit`，跳过障碍则按离台高度判定净空。
3. **判罚与变体**。球停后，`finishShot` 将首碰、落袋、碰库、母球落袋等记录传给 `rules.evaluateShot`，处理分组、得分、犯规、换手和彩球复位。派对模式每 3 杆抽一张单杆效果卡。`computeAIShot` 和 `computeSpectatorAssistShot` 分别生成电脑与观众代打方案。
4. **回放与演出**。`app.js` 以 60 Hz 记录最近一杆，回放时向独立球池插值，保留实时球位。单机高光触发 0.35× 袋口特写。若同时触发庆祝，先播放回放，待庆祝结束再显示局末战绩卡。

残局通过 `encodeChallenge` / `decodeChallenge` 将项目、球位、可选摆球种子和酒瓶障碍编码到 `?challenge=`。加载后由 `challengeOpening` 根据剩余球识别初始目标。

## 角色、镜头与音效

- **酒吧角色**。`js/bar_scene.js` 用 `THREE.LatheGeometry` 旋转截面生成沙漏形躯干和不同裙型，再调整顶点塑造衣褶与轮廓。渐细的曲线发束配合发丝纹理形成发型。`js/textures.js` 的 `createPatronFaceTexture` 在 1024 × 512 Canvas 上绘制五官、肤色与阴影。
- **庆祝特写**。`triggerWomanCelebration` 调度角色走位、暖色补光和背景客人避让。`getCelebrationFocus` 提供机位与注视点，`app.js` 在 4.5 秒内平滑切入并返回当前游戏视角，期间隐藏球杆和手部，避免遮脸。
- **玩家手臂**。`js/hands.js` 以腕部为支点，将手腕、衬衫袖口、锥形前臂袖管、圆润肘关节和上臂袖管连续衔接。手臂跟随架杆高度和握杆角度变化，在自由环绕（`free`）下保持完整，第一人称下收起可能挡住视线的部分。
- **场景反馈**。`js/events.js` 调度客人反应、舞池、干扰与快捷表情。`js/audio.js` 混合 `assets/audio/` 的 13 份本地 MP3（含 3 首爵士 BGM）与程序化音效，并在决胜和回放时降低背景音量。

## 账号、积分与存储

`js/net.js` 解析服务地址。本地默认使用 8767 端口，线上默认同源。`?ws=` 可覆盖 WebSocket 地址，HTTP API 优先使用 `?api=`，其次从指定的 WebSocket 地址推导服务源。

| 接口 | 行为 |
| --- | --- |
| `POST /api/auth/guest` | 创建游客，返回令牌与公开档案。 |
| `POST /api/auth/register` | 注册账号。携带有效游客 Bearer 令牌时原地升级，保留 ID、令牌、积分和战绩。 |
| `POST /api/auth/login` | 按用户名查找账号，以该账号的随机盐和 SHA-256 摘要校验密码，签发新令牌。 |
| `GET /api/auth/me` | 凭 Bearer 令牌恢复档案。 |
| `POST /api/match/report` | 凭 Bearer 令牌上报赛果，更新积分、胜负场次、最高单杆及成就记录。 |
| `GET /api/leaderboard` | 返回注册账号 Top 20，按积分、胜场降序排列，再按创建时间和用户名升序打破平局。 |

`worker/src/accounts.js` 中的 `AccountsCore` 串行处理数据变更。保存方式由运行环境注入。

| 环境 | 房间与账号存储 |
| --- | --- |
| Cloudflare | `worker/src/index.js` 将房间按 4 位房间码路由到 `ROOM`。所有 `/api/*` 请求进入 `ACCOUNTS` 绑定的全局 `Accounts` Durable Object，数据写入 `state.storage` 的 `data` 键。`worker/wrangler.toml` 的迁移 `v2` 新增该类。 |
| 本地 Node.js | `server/local_ws_server.mjs` 在内存中管理房间，账号先写临时文件再重命名为 `server/data/accounts.json`。可用 `ACCOUNTS_DATA_FILE` 指向静态目录之外的私有路径。 |

### 生涯与积分口径

- `js/profile.js` 将会话、档案快照和本机进度保存到 `localStorage` 的 `billiard.profile.v6`。初始化时按本地日期自动签到，同一浏览器存档每天奖励一次 **+50 分**。网络中断时保留缓存，令牌校验返回 401 时重置为游客。
- `js/config.js` 定义 **12 项成就**。`evaluateShotAchievements` 检查 11 项击球成就并去重，`recordMatchResult` 单独处理联机首胜，将该奖励计入赛果。结算上报失败时用相同的 `computeMatchAward` 公式在本机计分。
- 常规对局按胜、平、负分别取 30、12、5 分基础分，再应用模式与难度系数、连进、最高单杆及花式奖励。个人面板合并服务端积分和本机增量，排行榜仅读取服务端积分。
- 前端 `RANK_TIERS` 与服务端 `TIERS` 使用相同的六档积分下限，从青铜 0 → 白银 300 → 黄金 700 → 铂金 1300 → 钻石 2100 → 147宗师 3200。

## 房间同步与实时聊天

两种服务端均复用 `worker/src/room.js`。客户端通过 `/ws?room=new` 建房，通过 `/ws?room=XXXX` 或 `/room/XXXX` 加入。发送 `join` 后，`room_state` 返回球手或观众身份、席位、排队信息与聊天记录。新加入者可凭最近的 `lastShotResult` 恢复球局。

- **对局同步**。`js/net.js` 将 `aim_sync` 节流到每 100 毫秒最多一次。`shot_commit` 让其他客户端模拟出杆，击球端完成判罚后发送 `shot_result`，用球位、规则快照和下一回合校准各端。掉线或快速匹配超时可触发 `ai_takeover`。
- **聊天**。球手与观众均可发送 `chat`。客户端与房间端过滤控制字符和尖括号、去除首尾空白、截至 160 字符并拒绝空消息。房间端按连接限制为每 400 毫秒最多一条，广播消息并在内存中保留最近 30 条。客户端按消息 ID 去重，以 `textContent` 显示文本。`QUICK_CHAT_PHRASES` 提供 5 条快捷短语。
- **输入保护**。`controls.js` 和 `app.js` 共用 `editingField` 检查表单焦点、可编辑区域和输入法组合状态，避免聊天或填写账号时误触蓄力、出杆、瞄准及全屏快捷键。

## 偏差分析与局末战绩

本地玩家未合法进球时，`trackShot` 跳过完整开球，用出杆前的球位调用 `js/rules.js` 的 `analyzeShotDeviation`。它沿目标球至袋口的反方向退一个球径，得到碰撞时理想的母球中心（假想球）。在可正向碰撞的合法候选中，选择与出杆方向夹角最小且偏差不超过 35° 的路线。该几何估算未检查路径遮挡或旋转影响。

没有候选时不提示。否则 `reviewMiss` 显示偏向与角度，点击 `#btn-ideal-line` 可查看 2.4 秒的虚线和假想球。`finishMatch` 每局只结算一次，观众和恢复的终局跳过上报。`renderScorecard` 展示命中率（合法进球杆数占出杆数的比例）、最高连进、最高单杆、积分与段位进度，并支持复制战绩。

## 移动瞄准与全屏

- `#btn-gyro` 在点击时检测 `DeviceOrientationEvent`，iOS 按需调用 `requestPermission()`。授权后，`controls.js` 依据屏幕方向换算相对姿态，应用 0.45° 死区、±5° 偏移上限与 `THREE.MathUtils.damp` 低通滤波。`#btn-gyro-recenter` 以当前姿势重新校准。拒绝授权或 3.5 秒内未收到采样时保留拖动瞄准。
- `#btn-fullscreen` 与 `F` 共用 `setupFullscreen` 中的切换逻辑。优先调用标准或 WebKit 全屏 API。iOS 等环境不支持、拒绝或未响应请求时，根元素启用 `.pseudo-fullscreen`，用 `100dvh` 适配可视高度。切换后同步按钮状态并重新计算取景。

## v6 发布验收

| 脚本 | 覆盖范围 | 结果 |
| --- | --- | --- |
| `verify/physics_test.mjs` | 物理、双规则、AI、偏差分析、个人档案与奖励 | 42/42 通过 |
| `verify/net_test.mjs` | WebSocket 协议、房间、账号升级、积分榜与聊天 | 41/41 通过 |
| `verify/test.mjs` | Playwright 驱动无头 Chrome，覆盖桌面、移动视口和双端联机 | 0 错误 / 0 警告 |
