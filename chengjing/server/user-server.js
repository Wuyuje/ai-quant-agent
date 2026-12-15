/**
 * 城境 · 用户系统后端
 *   注册/登录（bcrypt + 会话 token）
 *   角色档案（性别/年龄段，匿名化处理）
 *   钱包绑定（地址归属验证，不接触私钥）
 *
 * 隐私原则（硬约束）：
 *   1. 密码只存 bcrypt hash，永不存明文
 *   2. 不存生日原文；年龄只存"年龄段"枚举，不可反推个人生日
 *   3. 永不接收、永不存储私钥/助记词/Keystore
 *   4. 钱包绑定只做"地址归属签名验证"，签名不落库
 */
'use strict';

const express = require('express');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { ethers } = require('ethers');
const { TradeGateway, ST, ST_LABEL, FEE_RULES } = require('./trade-gateway');
const multer = require('multer');
const { mountChat } = require('./chat-service');
const { mountMerchant } = require('./merchant-service');
const { mountAds } = require('./ad-service');

const app = express();
const PORT = process.env.PORT || 10002;
const DATA_DIR = path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'users.json');

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

app.use(express.json({ limit: '256kb' }));
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', req.headers.origin || '*');
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

// ── 图片上传（实物照片）──
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });
const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, UPLOAD_DIR),
    filename: (req, file, cb) => {
      const ext = (path.extname(file.originalname) || '.jpg').toLowerCase();
      cb(null, Date.now().toString(36) + '-' + crypto.randomBytes(4).toString('hex') + ext);
    },
  }),
  limits: { fileSize: 5 * 1024 * 1024 },   // 5MB
  fileFilter: (req, file, cb) => {
    if (!/^image\/(jpeg|png|webp|gif)$/.test(file.mimetype)) {
      return cb(new Error('只支持 JPG/PNG/WebP/GIF 图片'));
    }
    cb(null, true);
  },
});

// ── 视频上传（实物视频）──
const videoUpload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, UPLOAD_DIR),
    filename: (req, file, cb) => {
      const ext = (path.extname(file.originalname) || '.mp4').toLowerCase();
      cb(null, 'v_' + Date.now().toString(36) + '-' + crypto.randomBytes(4).toString('hex') + ext);
    },
  }),
  limits: { fileSize: 60 * 1024 * 1024 },   // 60MB
  fileFilter: (req, file, cb) => {
    if (!/^video\/(mp4|webm|quicktime|x-matroska)$/.test(file.mimetype)) {
      return cb(new Error('只支持 MP4/WebM/MOV 视频'));
    }
    cb(null, true);
  },
});

// ── 极简 JSON 存储（P0；P1 换 Postgres）──
function loadDB() {
  try {
    return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  } catch (e) {
    return { users: {}, sessions: {}, nonces: {} };
  }
}
let DB = loadDB();
let gateway = null;
let saveTimer = null;
function saveDB() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    const tmp = DB_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(DB, null, 2));
    fs.renameSync(tmp, DB_FILE);
  }, 120);
}

// ── 校验 ──
const USERNAME_RE = /^[a-zA-Z0-9_\u4e00-\u9fa5]{2,20}$/;
const AGE_BANDS = new Set(['under18', '18-24', '25-34', '35-44', '45-54', '55-64', '65plus']);
const GENDERS = new Set(['male', 'female', 'unspecified']);

function ok(res, data) { res.json({ ok: true, ...data }); }
function fail(res, code, msg) { res.status(code).json({ ok: false, error: msg }); }

// ── 会话 ──
function newToken() { return crypto.randomBytes(32).toString('hex'); }

// users 以小写用户名为键，按 id 反查
function findUserById(id) {
  for (const k of Object.keys(DB.users)) {
    if (DB.users[k].id === id) return DB.users[k];
  }
  return null;
}

function authRequired(req, res, next) {
  // token 来源优先级：
  //   1. X-CR-Token 头（发布网关会拦截 Authorization 头，因此作为主要方式）
  //   2. Authorization: Bearer（本地开发用）
  //   3. 请求体 _token 字段（兜底）
  let token = req.headers['x-cr-token'] || '';
  if (!token) {
    const h = req.headers.authorization || '';
    token = h.replace(/^Bearer\s+/i, '');
  }
  if (!token && req.body && req.body._token) token = req.body._token;
  token = String(token).trim();
  const sess = DB.sessions[token];
  if (!sess || sess.expires < Date.now()) return fail(res, 401, '登录已过期，请重新登录');
  const user = findUserById(sess.userId);
  if (!user) return fail(res, 401, '账号不存在');
  req.user = user;
  req.userId = sess.userId;
  req.token = token;
  next();
}

// ── 注册 ──
app.post('/api/register', async (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !USERNAME_RE.test(username)) {
    return fail(res, 400, '用户名需 2-20 位中文/字母/数字/下划线');
  }
  if (!password || password.length < 8) {
    return fail(res, 400, '密码至少 8 位');
  }
  const lower = username.toLowerCase();
  if (DB.users[lower]) return fail(res, 409, '该用户名已被注册');

  const hash = await bcrypt.hash(password, 10);
  const userId = 'u_' + crypto.randomBytes(8).toString('hex');
  DB.users[lower] = {
    id: userId,
    username,
    passwordHash: hash,
    createdAt: Date.now(),
    // 档案：全部可选，均不含生日原文
    profile: {
      gender: 'unspecified',
      ageBand: null,        // 只存年龄段枚举
      displayName: null,    // 虚拟昵称
      avatarSeed: crypto.randomBytes(4).toString('hex'),
      city: '镇雄',
    },
    // 钱包：只存地址 + 绑定时间，不存签名、永不存私钥
    wallets: [],
    // 经济账户（P1 接链上后用到）
    economy: {
      arkBalance: 0,
      pendingEarnings: 0,
      totalEarned: 0,
      totalSpent: 0,
      withdrawable: false,   // P1 前统一 false
    },
    stats: { loginCount: 0, lastLoginAt: null, ordersPlaced: 0, ordersDelivered: 0 },
  };
  saveDB();

  const token = newToken();
  DB.sessions[token] = { userId, expires: Date.now() + 30 * 24 * 3600e3 };
  saveDB();
  ok(res, { token, user: publicUser(DB.users[lower]) });
});

// ── 登录 ──
app.post('/api/login', async (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) return fail(res, 400, '请输入用户名和密码');
  const user = DB.users[String(username).toLowerCase()];
  if (!user) return fail(res, 401, '用户名或密码错误');
  const yes = await bcrypt.compare(password, user.passwordHash);
  if (!yes) return fail(res, 401, '用户名或密码错误');

  user.stats.loginCount++;
  user.stats.lastLoginAt = Date.now();
  const token = newToken();
  DB.sessions[token] = { userId: user.id, expires: Date.now() + 30 * 24 * 3600e3 };
  saveDB();
  ok(res, { token, user: publicUser(user) });
});

// ── 当前用户 ──
app.get('/api/me', authRequired, (req, res) => {
  ok(res, { user: publicUser(req.user) });
});

// ── 登出 ──
app.post('/api/logout', authRequired, (req, res) => {
  delete DB.sessions[req.token];
  saveDB();
  ok(res, {});
});

// ── 更新档案（性别 / 年龄段 / 昵称）──
const profileHandler = (req, res) => {
  const { gender, ageBand, displayName } = req.body || {};
  const p = req.user.profile;
  if (gender !== undefined) {
    if (!GENDERS.has(gender)) return fail(res, 400, '性别取值无效');
    p.gender = gender;
  }
  if (ageBand !== undefined) {
    if (ageBand !== null && !AGE_BANDS.has(ageBand)) return fail(res, 400, '年龄段取值无效');
    p.ageBand = ageBand;
  }
  if (displayName !== undefined) {
    if (displayName && String(displayName).length > 16) return fail(res, 400, '昵称最多 16 字');
    p.displayName = displayName ? String(displayName) : null;
  }
  saveDB();
  ok(res, { user: publicUser(req.user) });
};
app.put('/api/profile', authRequired, profileHandler);
app.post('/api/profile', authRequired, profileHandler);

// ── 钱包绑定：两步签名验证（不接触私钥）──
// 步骤1：请求 nonce
app.post('/api/wallet/nonce', authRequired, (req, res) => {
  const { address } = req.body || {};
  if (!ethers.isAddress(address)) return fail(res, 400, '钱包地址格式无效');
  const nonce = crypto.randomBytes(16).toString('hex');
  DB.nonces[req.userId + ':' + address.toLowerCase()] = {
    nonce, expires: Date.now() + 10 * 60e3,
  };
  saveDB();
  const message = buildBindMessage(address, nonce);
  ok(res, { nonce, message });
});

// 步骤2：提交签名，验证地址归属
app.post('/api/wallet/bind', authRequired, (req, res) => {
  const { address, signature } = req.body || {};
  if (!ethers.isAddress(address)) return fail(res, 400, '钱包地址格式无效');
  if (!signature) return fail(res, 400, '缺少签名');

  const key = req.userId + ':' + address.toLowerCase();
  const rec = DB.nonces[key];
  if (!rec || rec.expires < Date.now()) return fail(res, 400, '签名已过期，请重新获取');

  let recovered;
  try {
    recovered = ethers.verifyMessage(buildBindMessage(address, rec.nonce), signature);
  } catch (e) {
    return fail(res, 400, '签名验证失败');
  }
  if (recovered.toLowerCase() !== address.toLowerCase()) {
    return fail(res, 400, '签名与地址不匹配');
  }

  // 检查地址是否已被其他账号绑定
  for (const u of Object.values(DB.users)) {
    if (u.id === req.userId) continue;
    if (u.wallets.some((w) => w.address.toLowerCase() === address.toLowerCase())) {
      return fail(res, 409, '该钱包已绑定其他账号');
    }
  }

  // 同一用户最多绑 3 个地址
  const wallets = req.user.wallets;
  if (wallets.some((w) => w.address.toLowerCase() === address.toLowerCase())) {
    return fail(res, 409, '该钱包已绑定');
  }
  if (wallets.length >= 3) return fail(res, 400, '最多绑定 3 个钱包地址');

  wallets.push({
    address,
    chain: 'bsc',
    boundAt: Date.now(),
    primary: wallets.length === 0,
  });
  delete DB.nonces[key];
  saveDB();
  ok(res, { user: publicUser(req.user) });
});

// ── 解绑钱包 ──
const unbindWalletHandler = (req, res) => {
  const addr = String(req.params.address || '').toLowerCase();
  const before = req.user.wallets.length;
  req.user.wallets = req.user.wallets.filter((w) => w.address.toLowerCase() !== addr);
  if (req.user.wallets.length === before) return fail(res, 404, '该地址未绑定');
  if (req.user.wallets.length && !req.user.wallets.some((w) => w.primary)) {
    req.user.wallets[0].primary = true;
  }
  saveDB();
  ok(res, { user: publicUser(req.user) });
};
app.delete('/api/wallet/:address', authRequired, unbindWalletHandler);
app.post('/api/wallet/:address/unbind', authRequired, unbindWalletHandler);

// ── 订单同步（前端游戏订单 → 用户账户）──
app.post('/api/orders/sync', authRequired, (req, res) => {
  const { orderId, shopName, total, mode, status } = req.body || {};
  if (!orderId) return fail(res, 400, '缺少订单号');
  req.user.stats.ordersPlaced++;
  req.user.economy.totalSpent = +(req.user.economy.totalSpent + (Number(total) || 0)).toFixed(2);
  saveDB();
  ok(res, { synced: true });
});

// ── 预置媒体（演示视频等）──
app.use('/media', express.static(path.join(__dirname, '..', 'web', 'media'), {
  maxAge: '1d',
  setHeaders: (r) => {
    r.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    r.setHeader('Accept-Ranges', 'bytes');
  },
}));

// ── 健康检查 ──
app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    service: 'cityrealm-user',
    users: Object.keys(DB.users).length,
    uptime: Math.round(process.uptime()),
  });
});

// ── 输出用户对外安全字段 ──
function publicUser(u) {
  return {
    id: u.id,
    username: u.username,
    createdAt: u.createdAt,
    profile: {
      gender: u.profile.gender,
      ageBand: u.profile.ageBand,
      displayName: u.profile.displayName,
      avatarSeed: u.profile.avatarSeed,
      city: u.profile.city,
    },
    wallets: u.wallets.map((w) => ({
      address: w.address, chain: w.chain, primary: w.primary, boundAt: w.boundAt,
    })),
    economy: { ...u.economy },
    stats: { ...u.stats },
  };
}

// ── 绑定签名消息模板 ──
function buildBindMessage(address, nonce) {
  return [
    '城境 · 镇雄 钱包绑定',
    '',
    `地址：${address}`,
    `随机码：${nonce}`,
    '',
    '签名即表示你确认拥有此钱包。',
    '本游戏不会索取你的私钥或助记词。',
    '此签名仅用于验证地址归属，不会产生任何链上交易。',
  ].join('\n');
}

// ── 兜底 ──
app.use((err, req, res, next) => {
  console.error('[error]', err.message);
  fail(res, 500, '服务器内部错误');
});

// ═══════════════════════════════════════════════
// 真实交易网关（模式 A：游戏不碰钱）
// ═══════════════════════════════════════════════
gateway = new TradeGateway({
  dataDir: DATA_DIR,
  onStatus: (order) => {
    // 可在此推送通知（WebSocket / 微信模板消息）
  },
});

// 计算费用（顾客下单前预览）
app.post('/api/trade/quote', (req, res) => {
  const { shopType, subtotal, distanceKm, deliveryMode, isRain, isNight, isPeak } = req.body || {};
  if (typeof subtotal !== 'number' || subtotal < 0) return fail(res, 400, '金额无效');
  const fees = gateway.calcFees({
    shopType, subtotal, distanceKm, deliveryMode, isRain, isNight, isPeak,
  });
  ok(res, { fees, rules: { commission: FEE_RULES.commission, rider: FEE_RULES.rider } });
});

// 创建订单（顾客）
app.post('/api/trade/order', authRequired, (req, res) => {
  const b = req.body || {};
  if (!b.merchantId || !b.items || !b.items.length) {
    return fail(res, 400, '缺少商家或商品');
  }
  try {
    const order = gateway.createOrder({
      customerId: req.user.id,
      customerName: req.user.profile.displayName || req.user.username,
      customerPhone: b.customerPhone,
      merchantId: b.merchantId,
      merchantName: b.merchantName,
      shopType: b.shopType,
      items: b.items,
      address: b.address,
      distanceKm: b.distanceKm || 0,
      deliveryMode: b.deliveryMode || 'pickup',
      payChannel: b.payChannel || 'wechat',
      merchantPayInfo: b.merchantPayInfo || null,
      isRain: b.isRain, isNight: b.isNight, isPeak: b.isPeak,
    });
    req.user.stats.ordersPlaced++;
    saveDB();
    ok(res, { order, payTo: order.merchant.payInfo });
  } catch (e) {
    fail(res, 400, e.message);
  }
});

// 顾客标记已付款（附支付凭证号）
app.post('/api/trade/order/:id/pay', authRequired, (req, res) => {
  const { proof } = req.body || {};
  try {
    const order = gateway.getOrder(req.params.id);
    if (!order) return fail(res, 404, '订单不存在');
    if (order.customer.userId !== req.user.id) return fail(res, 403, '无权操作此订单');
    const o = gateway.transition(req.params.id, ST.PAID_PENDING, { proof });
    ok(res, { order: o });
  } catch (e) {
    fail(res, 400, e.message);
  }
});

// 商家确认收款
app.post('/api/trade/order/:id/confirm', (req, res) => {
  try {
    const o = gateway.transition(req.params.id, ST.CONFIRMED);
    ok(res, { order: o });
  } catch (e) { fail(res, 400, e.message); }
});

// 商家备货 / 备货完成
app.post('/api/trade/order/:id/preparing', (req, res) => {
  try { ok(res, { order: gateway.transition(req.params.id, ST.PREPARING) }); }
  catch (e) { fail(res, 400, e.message); }
});
app.post('/api/trade/order/:id/ready', (req, res) => {
  try { ok(res, { order: gateway.transition(req.params.id, ST.READY) }); }
  catch (e) { fail(res, 400, e.message); }
});

// 骑手接单
app.post('/api/trade/order/:id/assign-rider', (req, res) => {
  const { riderId, riderName, riderPhone } = req.body || {};
  try {
    const o = gateway.transition(req.params.id, ST.RIDER_ASSIGNED, { riderId, riderName, riderPhone });
    ok(res, { order: o });
  } catch (e) { fail(res, 400, e.message); }
});

// 骑手取货
app.post('/api/trade/order/:id/pickup', (req, res) => {
  try { ok(res, { order: gateway.transition(req.params.id, ST.RIDER_PICKED) }); }
  catch (e) { fail(res, 400, e.message); }
});
// 配送中
app.post('/api/trade/order/:id/delivering', (req, res) => {
  try { ok(res, { order: gateway.transition(req.params.id, ST.DELIVERING) }); }
  catch (e) { fail(res, 400, e.message); }
});
// 已到达
app.post('/api/trade/order/:id/arrived', (req, res) => {
  try { ok(res, { order: gateway.transition(req.params.id, ST.ARRIVED) }); }
  catch (e) { fail(res, 400, e.message); }
});

// 顾客确认收货 → 结算
app.post('/api/trade/order/:id/complete', authRequired, (req, res) => {
  try {
    const order = gateway.getOrder(req.params.id);
    if (!order) return fail(res, 404, '订单不存在');
    if (order.customer.userId !== req.user.id) return fail(res, 403, '无权操作此订单');
    gateway.transition(req.params.id, ST.COMPLETED);
    const settled = gateway.transition(req.params.id, ST.SETTLED);
    ok(res, { order: settled });
  } catch (e) { fail(res, 400, e.message); }
});

// 取消订单
app.post('/api/trade/order/:id/cancel', authRequired, (req, res) => {
  try {
    const order = gateway.getOrder(req.params.id);
    if (!order) return fail(res, 404, '订单不存在');
    if (order.customer.userId !== req.user.id) return fail(res, 403, '无权操作此订单');
    ok(res, { order: gateway.transition(req.params.id, ST.CANCELLED) });
  } catch (e) { fail(res, 400, e.message); }
});

// 查询订单
app.get('/api/trade/order/:id', authRequired, (req, res) => {
  const o = gateway.getOrder(req.params.id);
  if (!o) return fail(res, 404, '订单不存在');
  ok(res, { order: o });
});

// 我的订单列表
app.get('/api/trade/orders', authRequired, (req, res) => {
  const role = req.query.role || 'customer';
  const filter = {};
  if (role === 'customer') filter.customerId = req.user.id;
  if (role === 'merchant') filter.merchantId = req.query.merchantId;
  if (role === 'rider') filter.riderId = req.query.riderId;
  ok(res, { orders: gateway.listOrders(filter) });
});

// 商家报表（待结算服务费 / 净收入）
app.get('/api/trade/merchant/:id/report', (req, res) => {
  ok(res, { report: gateway.merchantReport(req.params.id) });
});

// 骑手收入
app.get('/api/trade/rider/:id/report', (req, res) => {
  ok(res, { report: gateway.riderReport(req.params.id) });
});

// 平台服务费总览（仅管理员，P0 简化：需 ADMIN_KEY）
app.get('/api/trade/platform/report', (req, res) => {
  const key = req.headers['x-admin-key'];
  if (!process.env.ADMIN_KEY || key !== process.env.ADMIN_KEY) {
    return fail(res, 403, '需要管理员权限');
  }
  ok(res, { report: gateway.platformReport(), merchants: gateway.ledger.data.merchants });
});

// 商家服务费结算确认（线下打到对公账户后记账）
app.post('/api/trade/merchant/:id/settle-fee', (req, res) => {
  const key = req.headers['x-admin-key'];
  if (!process.env.ADMIN_KEY || key !== process.env.ADMIN_KEY) {
    return fail(res, 403, '需要管理员权限');
  }
  const { amount } = req.body || {};
  if (typeof amount !== 'number' || amount <= 0) return fail(res, 400, '金额无效');
  try {
    ok(res, { merchant: gateway.markFeeSettled(req.params.id, amount) });
  } catch (e) { fail(res, 400, e.message); }
});

// ═══════════════════════════════════════════════
// 聊天（顾客 ⇄ 商家）
// ═══════════════════════════════════════════════
const chatExports = mountChat(app, {
  authRequired, fail, ok, DATA_DIR, express, upload, videoUpload,
});
console.log('[CityRealm] 聊天服务已挂载');

// ═══════════════════════════════════════════════
// 商家入驻 + 广告位
// ═══════════════════════════════════════════════
const merchantSvc = mountMerchant(app, { authRequired, fail, ok, DATA_DIR });
const adSvc = mountAds(app, { authRequired, fail, ok, DATA_DIR });
console.log('[CityRealm] 商家服务已挂载');
console.log('[CityRealm] 广告位服务已挂载');

// 对外暴露给交易网关用
app.use((req, res, next) => { req._merchantStore = merchantSvc.store; next(); });

// ═══════════════════════════════════════════════
// 同端口提供前端静态文件（SERVE_WEB=1 时启用）
// ═══════════════════════════════════════════════
if (process.env.SERVE_WEB === '1') {
  const WEB_DIR = path.join(__dirname, '..', 'web');
  app.use(express.static(WEB_DIR, {
    maxAge: 0,
    etag: true,
    lastModified: true,
    setHeaders: (res, filePath) => {
      // HTML/JS/CSS 不缓存，避免发版后用户拿到旧文件
      if (/\.(html|js|css)$/.test(filePath)) {
        res.setHeader('Cache-Control', 'no-cache, must-revalidate');
      }
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    },
  }));
  app.get(/^(?!\/api|\/uploads|\/media).*/, (req, res) => {
    res.sendFile(path.join(WEB_DIR, 'index.html'));
  });
  console.log('[CityRealm] 前端静态目录: ' + WEB_DIR);
}

// ═══════════════════════════════════════════════
// 媒体与上传
// ═══════════════════════════════════════════════
app.use('/media', express.static(path.join(__dirname, '..', 'web', 'media'), {
  maxAge: '1d',
  setHeaders: (r) => {
    r.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    r.setHeader('Accept-Ranges', 'bytes');
  },
}));

app.listen(PORT, '0.0.0.0', () => {
  console.log(`[CityRealm] 用户服务已启动 :${PORT}`);
  console.log(`[CityRealm] 数据文件: ${DB_FILE}`);
});
