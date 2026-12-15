/**
 * 城境 · 商家入驻与店铺管理
 *
 * 三类账户：
 *   customer  消费者
 *   merchant  商家（可开店、上架商品、接单）
 *   rider     骑手（P1）
 *
 * 商家能力：
 *   入驻申请 → 审核 → 开店 → 商品上下架 → 接单 → 看报表
 *
 * 合规：
 *   顾客的钱直接进商家账户，平台只记账和抽成
 */
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const SHOP_TYPES = {
  supermarket: { name: '超市', rate: 0.02 },
  restaurant: { name: '餐馆', rate: 0.05 },
  pharmacy: { name: '药房', rate: 0.03 },
  delivery: { name: '快递', rate: 0.03 },
  school: { name: '培训', rate: 0.06 },
  bank: { name: '银行', rate: 0 },
};

const MERCHANT_STATUS = {
  PENDING: 'pending',     // 待审核
  ACTIVE: 'active',       // 已开通
  SUSPENDED: 'suspended', // 已暂停
};

class MerchantStore {
  constructor(dir) {
    this.dir = dir;
    this.file = path.join(dir, 'merchants.json');
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    this.data = this._load();
    this._timer = null;
  }

  _load() {
    try {
      return JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch (e) {
      return { merchants: {}, shops: {}, goods: {} };
    }
  }

  _save() {
    if (this._timer) return;
    this._timer = setTimeout(() => {
      this._timer = null;
      const tmp = this.file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
      fs.renameSync(tmp, this.file);
    }, 100);
  }

  saveNow() {
    if (this._timer) { clearTimeout(this._timer); this._timer = null; }
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    fs.renameSync(tmp, this.file);
  }

  // ── 入驻申请 ──
  apply(userId, info) {
    const {
      shopName, shopType, address, phone,
      businessLicense, ownerName, lat, lng,
    } = info;

    if (!shopName || !shopType || !address) {
      throw new Error('请填写店铺名称、类型和地址');
    }
    if (!SHOP_TYPES[shopType]) throw new Error('店铺类型无效');

    // 一个用户只能开一家店（P0）
    const exist = Object.values(this.data.merchants).find((m) => m.userId === userId);
    if (exist) throw new Error('你已提交过入驻申请');

    const id = 'M' + crypto.randomBytes(5).toString('hex');
    const merchant = {
      id,
      userId,
      shopName,
      shopType,
      shopTypeName: SHOP_TYPES[shopType].name,
      address,
      phone: phone || '',
      ownerName: ownerName || '',
      businessLicense: businessLicense || null,   // 只存文件名，不存图片内容
      status: MERCHANT_STATUS.PENDING,
      appliedAt: Date.now(),
      approvedAt: null,
      commissionRate: SHOP_TYPES[shopType].rate,
      payInfo: null,          // 收款信息（微信/支付宝）
      stats: {
        orderCount: 0,
        totalSales: 0,
        pendingFee: 0,
        settledFee: 0,
      },
      location: { lat: lat || null, lng: lng || null },
    };
    this.data.merchants[id] = merchant;
    this.data.shops[id] = {
      id,
      merchantId: id,
      name: shopName,
      type: shopType,
      address,
      openHour: 8,
      closeHour: 21,
      isOpen: false,
      announcement: '',
      createdAt: Date.now(),
    };
    this.data.goods[id] = [];
    this._save();
    return merchant;
  }

  // ── 审核 ──
  approve(merchantId, adminNote) {
    const m = this.data.merchants[merchantId];
    if (!m) throw new Error('商家不存在');
    m.status = MERCHANT_STATUS.ACTIVE;
    m.approvedAt = Date.now();
    m.adminNote = adminNote || '';
    const shop = this.data.shops[merchantId];
    if (shop) shop.isOpen = true;
    this._save();
    return m;
  }

  suspend(merchantId, reason) {
    const m = this.data.merchants[merchantId];
    if (!m) throw new Error('商家不存在');
    m.status = MERCHANT_STATUS.SUSPENDED;
    m.suspendReason = reason || '';
    const shop = this.data.shops[merchantId];
    if (shop) shop.isOpen = false;
    this._save();
    return m;
  }

  byUser(userId) {
    return Object.values(this.data.merchants).find((m) => m.userId === userId) || null;
  }

  byId(merchantId) {
    return this.data.merchants[merchantId] || null;
  }

  // ── 商品管理 ──
  addGoods(merchantId, goods) {
    const m = this.data.merchants[merchantId];
    if (!m) throw new Error('商家不存在');
    if (m.status !== MERCHANT_STATUS.ACTIVE) throw new Error('店铺尚未开通');

    const list = this.data.goods[merchantId] || (this.data.goods[merchantId] = []);
    if (list.length >= 200) throw new Error('商品数量已达上限（200）');

    const item = {
      id: 'G' + crypto.randomBytes(4).toString('hex'),
      name: String(goods.name || '').slice(0, 40),
      price: +(+goods.price).toFixed(2),
      unit: String(goods.unit || '份').slice(0, 8),
      stock: Math.max(0, parseInt(goods.stock, 10) || 0),
      desc: String(goods.desc || '').slice(0, 200),
      image: goods.image || null,
      onSale: true,
      createdAt: Date.now(),
    };
    if (!item.name || !(item.price > 0)) throw new Error('请填写商品名称和价格');

    list.push(item);
    this._save();
    return item;
  }

  updateGoods(merchantId, goodsId, patch) {
    const list = this.data.goods[merchantId] || [];
    const g = list.find((x) => x.id === goodsId);
    if (!g) throw new Error('商品不存在');
    if (patch.name !== undefined) g.name = String(patch.name).slice(0, 40);
    if (patch.price !== undefined) g.price = +(+patch.price).toFixed(2);
    if (patch.stock !== undefined) g.stock = Math.max(0, parseInt(patch.stock, 10) || 0);
    if (patch.desc !== undefined) g.desc = String(patch.desc).slice(0, 200);
    if (patch.onSale !== undefined) g.onSale = !!patch.onSale;
    if (patch.image !== undefined) g.image = patch.image;
    this._save();
    return g;
  }

  removeGoods(merchantId, goodsId) {
    const list = this.data.goods[merchantId] || [];
    const i = list.findIndex((x) => x.id === goodsId);
    if (i < 0) throw new Error('商品不存在');
    list.splice(i, 1);
    this._save();
    return true;
  }

  listGoods(merchantId) {
    return (this.data.goods[merchantId] || []).slice();
  }

  // 供 C 端使用：所有在售商品
  allOnSale() {
    const out = {};
    for (const [mid, list] of Object.entries(this.data.goods)) {
      const m = this.data.merchants[mid];
      if (!m || m.status !== MERCHANT_STATUS.ACTIVE) continue;
      const shop = this.data.shops[mid];
      if (!shop || !shop.isOpen) continue;
      out[mid] = list.filter((g) => g.onSale && g.stock > 0);
    }
    return out;
  }

  // ── 店铺设置 ──
  updateShop(merchantId, patch) {
    const shop = this.data.shops[merchantId];
    if (!shop) throw new Error('店铺不存在');
    if (patch.openHour !== undefined) shop.openHour = Math.max(0, Math.min(23, parseInt(patch.openHour, 10)));
    if (patch.closeHour !== undefined) shop.closeHour = Math.max(0, Math.min(24, parseInt(patch.closeHour, 10)));
    if (patch.isOpen !== undefined) shop.isOpen = !!patch.isOpen;
    if (patch.announcement !== undefined) shop.announcement = String(patch.announcement).slice(0, 100);
    if (patch.payInfo !== undefined) {
      const m = this.data.merchants[merchantId];
      if (m) m.payInfo = patch.payInfo;
    }
    this._save();
    return shop;
  }

  // ── 订单计入 ──
  recordOrder(merchantId, amount) {
    const m = this.data.merchants[merchantId];
    if (!m) return;
    const fee = +(amount * m.commissionRate).toFixed(2);
    m.stats.orderCount++;
    m.stats.totalSales = +(m.stats.totalSales + amount).toFixed(2);
    m.stats.pendingFee = +(m.stats.pendingFee + fee).toFixed(2);
    this._save();
  }

  settleFee(merchantId, amount) {
    const m = this.data.merchants[merchantId];
    if (!m) throw new Error('商家不存在');
    const amt = Math.min(amount, m.stats.pendingFee);
    m.stats.pendingFee = +(m.stats.pendingFee - amt).toFixed(2);
    m.stats.settledFee = +(m.stats.settledFee + amt).toFixed(2);
    this._save();
    return m;
  }

  listByStatus(status) {
    return Object.values(this.data.merchants).filter((m) => !status || m.status === status);
  }

  // 对外公开信息（不含敏感字段）
  publicInfo(m) {
    const shop = this.data.shops[m.id] || {};
    return {
      id: m.id,
      shopName: m.shopName,
      shopType: m.shopType,
      shopTypeName: m.shopTypeName,
      address: m.address,
      phone: m.phone,
      status: m.status,
      isOpen: shop.isOpen,
      openHour: shop.openHour,
      closeHour: shop.closeHour,
      announcement: shop.announcement,
      rating: 5.0,
      goodsCount: (this.data.goods[m.id] || []).length,
    };
  }
}

// ═══════════════════════════════════════════════
// 挂载 API
// ═══════════════════════════════════════════════
function mountMerchant(app, opts) {
  const { authRequired, fail, ok, DATA_DIR } = opts;
  const store = new MerchantStore(DATA_DIR);

  // 上传营业执照等文件（只存文件名）
  const requireAdmin = (req, res, next) => {
    const key = req.headers['x-admin-key'];
    if (!process.env.ADMIN_KEY || key !== process.env.ADMIN_KEY) {
      return fail(res, 403, '需要管理员权限');
    }
    next();
  };

  // ── 入驻申请 ──
  app.post('/api/merchant/apply', authRequired, (req, res) => {
    try {
      const m = store.apply(req.user.id, req.body || {});
      ok(res, { merchant: store.publicInfo(m), message: '申请已提交，等待审核' });
    } catch (e) { fail(res, 400, e.message); }
  });

  // ── 我的商家信息 ──
  app.get('/api/merchant/me', authRequired, (req, res) => {
    const m = store.byUser(req.user.id);
    if (!m) return ok(res, { merchant: null });
    ok(res, {
      merchant: {
        ...store.publicInfo(m),
        commissionRate: m.commissionRate,
        stats: m.stats,
        payInfo: m.payInfo,
      },
    });
  });

  // ── 店铺设置 ──
  app.post('/api/merchant/shop', authRequired, (req, res) => {
    const m = store.byUser(req.user.id);
    if (!m || m.status !== MERCHANT_STATUS.ACTIVE) return fail(res, 403, '店铺未开通');
    try {
      const shop = store.updateShop(m.id, req.body || {});
      ok(res, { shop });
    } catch (e) { fail(res, 400, e.message); }
  });

  // ── 商品：列表 ──
  app.get('/api/merchant/goods', authRequired, (req, res) => {
    const m = store.byUser(req.user.id);
    if (!m) return fail(res, 404, '未入驻');
    ok(res, { goods: store.listGoods(m.id) });
  });

  // ── 商品：新增 ──
  app.post('/api/merchant/goods', authRequired, (req, res) => {
    const m = store.byUser(req.user.id);
    if (!m) return fail(res, 404, '未入驻');
    try {
      const g = store.addGoods(m.id, req.body || {});
      ok(res, { goods: g });
    } catch (e) { fail(res, 400, e.message); }
  });

  // ── 商品：修改 ──
  app.post('/api/merchant/goods/:id', authRequired, (req, res) => {
    const m = store.byUser(req.user.id);
    if (!m) return fail(res, 404, '未入驻');
    try {
      const g = store.updateGoods(m.id, req.params.id, req.body || {});
      ok(res, { goods: g });
    } catch (e) { fail(res, 400, e.message); }
  });

  // ── 商品：删除 ──
  app.post('/api/merchant/goods/:id/delete', authRequired, (req, res) => {
    const m = store.byUser(req.user.id);
    if (!m) return fail(res, 404, '未入驻');
    try {
      store.removeGoods(m.id, req.params.id);
      ok(res, {});
    } catch (e) { fail(res, 400, e.message); }
  });

  // ── 公开：所有营业中的店铺与商品（C 端用）──
  app.get('/api/shops', (req, res) => {
    const list = store.listByStatus(MERCHANT_STATUS.ACTIVE).map((m) => store.publicInfo(m));
    ok(res, { shops: list });
  });

  app.get('/api/shops/:id/goods', (req, res) => {
    const m = store.byId(req.params.id);
    if (!m || m.status !== MERCHANT_STATUS.ACTIVE) return fail(res, 404, '店铺不存在');
    ok(res, { shop: store.publicInfo(m), goods: store.listGoods(m.id).filter((g) => g.onSale) });
  });

  // ── 管理端：待审核列表 ──
  app.get('/api/admin/merchants', requireAdmin, (req, res) => {
    const status = req.query.status;
    ok(res, { merchants: store.listByStatus(status).map((m) => ({
      ...store.publicInfo(m),
      userId: m.userId,
      ownerName: m.ownerName,
      businessLicense: m.businessLicense,
      appliedAt: m.appliedAt,
      stats: m.stats,
      commissionRate: m.commissionRate,
    })) });
  });

  // ── 管理端：审核通过 ──
  app.post('/api/admin/merchants/:id/approve', requireAdmin, (req, res) => {
    try {
      const m = store.approve(req.params.id, req.body?.note);
      ok(res, { merchant: store.publicInfo(m) });
    } catch (e) { fail(res, 400, e.message); }
  });

  // ── 管理端：暂停 ──
  app.post('/api/admin/merchants/:id/suspend', requireAdmin, (req, res) => {
    try {
      const m = store.suspend(req.params.id, req.body?.reason);
      ok(res, { merchant: store.publicInfo(m) });
    } catch (e) { fail(res, 400, e.message); }
  });

  // ── 管理端：服务费结算 ──
  app.post('/api/admin/merchants/:id/settle', requireAdmin, (req, res) => {
    try {
      const amt = Number(req.body?.amount);
      if (!(amt > 0)) return fail(res, 400, '金额无效');
      const m = store.settleFee(req.params.id, amt);
      ok(res, { stats: m.stats });
    } catch (e) { fail(res, 400, e.message); }
  });

  return { store };
}

module.exports = { MerchantStore, mountMerchant, SHOP_TYPES, MERCHANT_STATUS };
