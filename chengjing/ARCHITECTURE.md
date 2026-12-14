# 架构说明

## 整体结构

```
┌─────────────────────────────────────────────────────────┐
│  浏览器（web/）                                          │
│  ┌───────────────────────────────────────────────────┐  │
│  │ Three.js 场景层                                    │  │
│  │  · 卫星地面 → 街道 → 建筑 → 店铺 → 角色 → 车辆行人  │  │
│  ├───────────────────────────────────────────────────┤  │
│  │ 系统层（ES Module）                                │  │
│  │  · realtime-weather  真实时间与天气                │  │
│  │  · street-life       车辆行人调度                  │  │
│  │  · audio-dialogue    音效与对白                    │  │
│  │  · order-system      订单+骑手+A*寻路              │  │
│  │  · nav-ui            搜索下单追踪                  │  │
│  │  · chat-ui           聊天看货                      │  │
│  │  · account           账号档案钱包                  │  │
│  │  · payment-ui        付款                          │  │
│  ├───────────────────────────────────────────────────┤  │
│  │ HUD / 弹层（DOM）                                  │  │
│  └───────────────────────────────────────────────────┘  │
└─────────────────────────┬───────────────────────────────┘
                          │ HTTP (JSON / multipart)
┌─────────────────────────▼───────────────────────────────┐
│  服务端（server/）:10004                                 │
│  ┌───────────────────────────────────────────────────┐  │
│  │ user-server.js  Express                            │  │
│  │  · /api/register  /api/login  /api/me  /api/profile│  │
│  │  · /api/wallet/*        钱包签名绑定               │  │
│  │  · /api/trade/*         交易全流程                 │  │
│  │  · /api/chat/*          聊天与视频看货             │  │
│  │  · /media/*             演示媒资                   │  │
│  │  · /uploads/*           用户上传                   │  │
│  ├───────────────────────────────────────────────────┤  │
│  │ trade-gateway.js   订单状态机 + 三方账本           │  │
│  │ chat-service.js    会话 + 消息 + 视频请求          │  │
│  └───────────────────────────────────────────────────┘  │
│                          │                              │
│                    data/*.json                          │
│              users / ledger / chat                      │
└─────────────────────────────────────────────────────────┘
                          │
                    Open-Meteo（天气）
```

---

## 关键数据流

### 1. 玩家定位 → 收货地址

```
playerRoot.position (x, z)
  ↓ 投影到最近路段
街道名 + 门牌号（沿街位置映射 1-260）
  ↓
"镇雄县乌峰镇中山路181号"
```

实现在 `web/game.js` 的 `playerAddressInfo()`。

### 2. 下单 → 付款 → 结算

```
顾客点「提交订单」
  ↓
① 本地建单（order-system.js，驱动游戏内配送动画）
  ↓
② 调后端 /api/trade/order（trade-gateway.js，真实账本）
  ↓ 返回应付金额 + 商家收款信息
③ 弹出付款（payment-ui.js）
  ↓ 顾客扫码付给商家（钱不经过平台）
④ 顾客点「我已付款」→ /api/trade/order/:id/pay
  ↓
⑤ 商家确认 → preparing → ready
  ↓
⑥ 骑手接单 → pickup → delivering → arrived
  ↓
⑦ 顾客确认收货 → completed → settled
  ↓
三方账本各自记一笔：
  商家 待收服务费 +¥1.06
  骑手 跑腿收入   +¥4.00
  平台 服务费累计 +¥1.06
```

**平台在任何环节都不经手资金。**

### 3. 视频看货

```
顾客点「看实物」
  ↓ POST /api/chat/:convId/video/request
商家收到（真实场景：商家后台/手机推送）
  ↓ POST /api/chat/:convId/video/respond { action:'accept' }
顾客看到「商家正在拍摄」
  ↓ 商家拍完上传
     POST /api/chat/upload-video (multipart)
     POST /api/chat/:convId/video/respond { action:'upload', url }
  ↓
聊天流里出现一条带视频附件的消息
  ↓
顾客点播放
```

实时视频（WebRTC）接口已预留：
- `POST /api/chat/:convId/rtc/signal` 发送信令
- `GET /api/chat/:convId/rtc/signal?since=` 拉取信令

需额外部署 TURN/媒体服务器才能实际通话。

---

## 订单状态机

```
created ──────────► paid_pending ──────► confirmed ──► preparing ──► ready
   │                      │                  │             │          │
   │                      │                  └──► refunding           │
   └──► cancelled         └──► cancelled                               │
                                                                      ▼
   settled ◄── completed ◄── arrived ◄── delivering ◄── rider_picked ◄── rider_assigned
                                                              │
                                                              └──► ready（骑手放弃）
```

状态迁移有白名单（`TRANSITIONS`），非法跳转直接抛错。

---

## 性能设计

### 静态几何合批

初始版本 48,685 个 Mesh / draw call，帧率不可用。

三步优化：

| 步骤 | 效果 |
|---|---|
| 窗户材质改不透明（原 38,714 个透明材质阻断合批）| 39,262 → 1,886 |
| 按「材质 + 200m 空间分块」合批 | 46,814 个对象 → 347 组 |
| 视距裁剪（400m，世界坐标判断）| 远处不参与渲染 |

最终约 1,900 个 Mesh。

### 阴影

- 太阳跟随玩家，阴影相机范围 ±95m
- 阴影贴图 2048²，每像素约 0.09m
- 建筑底部另加 AO 暗带贴图（不依赖实时阴影）

---

## 关键实现细节

### 时空一致性

游戏时钟**不加速**，直接等于真实时钟：

```js
realHour() {
  const fmt = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hour12: false,
  });
  ...
}
```

光照、雾、天空色、窗户亮灯全部由 `RealTimeWeather.computeLighting()` 按
真实日出日落 + 实时天气推导。

### 卫星地面

- 底图：1628m × 1617m，3072px
- 中心层：477m × 477m，2700px（叠加在上，近景更清晰）
- 材质用 `MeshStandardMaterial` + `emissiveMap`，这样**能接收建筑阴影**
  （`MeshBasicMaterial` 不参与光照，阴影会消失）

坐标换算：

```js
const pxToM = SATELLITE.widthM / SATELLITE.imageSize;
const offX = (imageSize/2 - centerPx.x) * pxToM;
const offZ = (centerPx.y - imageSize/2) * pxToM;
```

---

## 踩过的坑（维护参考）

| # | 现象 | 原因 | 修复 |
|---|---|---|---|
| 1 | 弹窗一直显示 | CSS `display:grid` 覆盖 `[hidden]` | `[hidden]{display:none!important}` |
| 2 | 主循环停止 | `let modalOpen` 声明在使用之后（TDZ） | 声明提到文件顶部 |
| 3 | 雾色和背景互相干扰 | `fog.color` 与 `background` 共享 Color 对象 | 用独立实例 |
| 4 | 树全部消失 | 裁剪用局部坐标 | 改用 `getWorldPosition` |
| 5 | 路上没有树 | 行道树 `tooClose` 避让建筑 | 只避让其他树 |
| 6 | 招牌文字被裁切 | Canvas 字号固定 | 按 `measureText` 自适应 |
| 7 | 相机穿进店铺 | 无碰撞 | 射线检测 + 拉近时抬高 |
| 8 | 俯视看不到地面 | 视距裁剪 | 俯视模式强制显示全城 |
| 9 | 河流俯视不可见 | `scale.y=0.05` 贴地 | 抬到 1.15、加宽到 38m |
| 10 | 消息重复渲染 | 轮询未去重 | 用消息 ID Set 去重 |
| 11 | 旧会话 500 | 新字段 `videoRequests` 不存在 | 读取时补默认值 |
| 12 | 视频录制卡死 | 软件渲染下 `captureStream` 卡住 | 改用预生成 webm |

---

## 扩展点

### 接入官方微信支付

`trade-gateway.js` 的 `createOrder` 只记录，不收款。
接入官方支付时：

1. 新增 `payment-provider.js`，实现 `Native 支付`（生成 code_url）
2. `createOrder` 时调用统一下单，把 `code_url` 存进 `merchant.payInfo`
3. 增加支付回调 `POST /api/pay/notify`，验签后自动 `transition(PAID_PENDING → CONFIRMED)`
4. 商家结算走「分账」或「企业付款到零钱」，钱仍不进平台账户

### 接真实商家

新增 `merchant-server.js`：

- 商家登录（独立角色）
- 接单 `/api/trade/order/:id/confirm`
- 上架商品（`shop.goods` 改为数据库驱动）
- 视频看货响应

`chat-service.js` 的 `respondVideo` 已支持商家侧调用。

### 骑手端

`order-system.js` 的 `StreetLife` 里骑手是 NPC。
真骑手接入时：

- 骑手 App 调 `/api/trade/order/:id/assign-rider`
- 位置上报 → 顾客端轮询显示
- 送达 `/api/trade/order/:id/arrived`
