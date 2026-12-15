/**
 * 城境 · 广告位系统
 *
 * 城市里预置广告位（路边、楼顶、公交站）
 * 商家付费购买 → 上传广告图 → 在 3D 场景显示
 *
 * 这是平台的 B2B 收入来源之一（合法：商家付广告费）
 */
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const AD_STATUS = {
  AVAILABLE: 'available',   // 可购买
  BOOKED: 'booked',         // 已售出
  EXPIRED: 'expired',       // 已过期
};

// 广告位套餐（价格按镇雄行情，可调）
const AD_PACKAGES = {
  week: { key: 'week', name: '周套餐', days: 7, price: 50 },
  month: { key: 'month', name: '月套餐', days: 30, price: 150 },
  quarter: { key: 'quarter', name: '季套餐', days: 90, price: 380 },
};

class AdStore {
  constructor(dir) {
    this.dir = dir;
    this.file = path.join(dir, 'ads.json');
    this.uploadDir = path.join(dir, 'ads');
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    if (!fs.existsSync(this.uploadDir)) fs.mkdirSync(this.uploadDir, { recursive: true });
    this.data = this._load();
    this._timer = null;
    this._seed();
    this._expireCheck();
  }

  _load() {
    try {
      return JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch (e) {
      return { slots: {}, bookings: {} };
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

  // ── 预置广告位（按城市道路分布）──
  _seed() {
    if (Object.keys(this.data.slots).length > 0) return;

    // 沿主要街道布置广告位
    const layouts = [
      // [名称, x, z, 类型, 朝向]
      { name: '中山路·路口大屏', x: 0, z: 40, kind: 'screen', size: 'large' },
      { name: '中山路·中段灯箱', x: 12, z: 150, kind: 'lightbox', size: 'medium' },
      { name: '中山路·南段', x: -12, z: 260, kind: 'lightbox', size: 'medium' },
      { name: '南大街·东口', x: 200, z: 48, kind: 'screen', size: 'large' },
      { name: '南大街·西口', x: -200, z: 48, kind: 'lightbox', size: 'medium' },
      { name: '西正街·入口', x: -300, z: -180, kind: 'lightbox', size: 'medium' },
      { name: '果珠路·北段', x: 192, z: -260, kind: 'screen', size: 'large' },
      { name: '果珠路·南段', x: 192, z: 200, kind: 'lightbox', size: 'medium' },
      { name: '以勒大道·东', x: 300, z: 320, kind: 'lightbox', size: 'medium' },
      { name: '以勒大道·西', x: -300, z: 320, kind: 'lightbox', size: 'medium' },
      { name: '建设街·北', x: -380, z: -100, kind: 'lightbox', size: 'small' },
      { name: '建设街·南', x: -380, z: 150, kind: 'lightbox', size: 'small' },
      { name: '医院路口', x: 250, z: -280, kind: 'screen', size: 'large' },
      { name: '一中路口', x: -300, z: -400, kind: 'lightbox', size: 'medium' },
      { name: '客运站广场', x: 420, z: 400, kind: 'screen', size: 'large' },
      { name: '乌峰山脚', x: -460, z: -520, kind: 'lightbox', size: 'medium' },
      { name: '环城北路口', x: -100, z: -420, kind: 'lightbox', size: 'small' },
      { name: '环城南路口', x: 100, z: 520, kind: 'lightbox', size: 'small' },
      { name: '朝阳路中段', x: 340, z: 100, kind: 'lightbox', size: 'medium' },
      { name: '龙井街口', x: -160, z: 60, kind: 'lightbox', size: 'small' },
    ];

    layouts.forEach((l, i) => {
      const id = 'AD' + String(i + 1).padStart(3, '0');
      this.data.slots[id] = {
        id,
        name: l.name,
        x: l.x,
        z: l.z,
        kind: l.kind,
        size: l.size,
        status: AD_STATUS.AVAILABLE,
        basePrice: { large: 300, medium: 150, small: 80 }[l.size] || 100,
        createdAt: Date.now(),
      };
    });
    this.saveNow();
  }

  _expireCheck() {
    const now = Date.now();
    let changed = false;
    for (const b of Object.values(this.data.bookings)) {
      if (b.status === 'active' && b.expiresAt < now) {
        b.status = 'expired';
        const slot = this.data.slots[b.slotId];
        if (slot) slot.status = AD_STATUS.AVAILABLE;
        changed = true;
      }
    }
    if (changed) this.saveNow();
  }

  listSlots() {
    this._expireCheck();
    return Object.values(this.data.slots).sort((a, b) => a.id.localeCompare(b.id));
  }

  getSlot(slotId) {
    return this.data.slots[slotId] || null;
  }

  // ── 购买广告位 ──
  book(merchantId, merchantName, slotId, packageKey, adContent) {
    const slot = this.data.slots[slotId];
    if (!slot) throw new Error('广告位不存在');
    if (slot.status !== AD_STATUS.AVAILABLE) throw new Error('该广告位已被占用');

    const pkg = AD_PACKAGES[packageKey];
    if (!pkg) throw new Error('套餐无效');

    const bookingId = 'b' + crypto.randomBytes(6).toString('hex');
    const startAt = Date.now();
    const expiresAt = startAt + pkg.days * 24 * 3600e3;

    const booking = {
      id: bookingId,
      slotId,
      slotName: slot.name,
      merchantId,
      merchantName,
      packageKey,
      packageName: pkg.name,
      days: pkg.days,
      price: pkg.price,
      status: 'active',
      startAt,
      expiresAt,
      adContent: {
        title: String(adContent?.title || '').slice(0, 20),
        subtitle: String(adContent?.subtitle || '').slice(0, 30),
        image: adContent?.image || null,
        phone: String(adContent?.phone || '').slice(0, 20),
        bgColor: adContent?.bgColor || '#2c6b8a',
      },
      createdAt: startAt,
    };

    this.data.bookings[bookingId] = booking;
    slot.status = AD_STATUS.BOOKED;
    slot.currentBooking = bookingId;
    this.saveNow();
    return booking;
  }

  cancelBooking(bookingId, merchantId) {
    const b = this.data.bookings[bookingId];
    if (!b) throw new Error('订单不存在');
    if (merchantId && b.merchantId !== merchantId) throw new Error('无权操作');
    b.status = 'cancelled';
    const slot = this.data.slots[b.slotId];
    if (slot) {
      slot.status = AD_STATUS.AVAILABLE;
      delete slot.currentBooking;
    }
    this.saveNow();
    return b;
  }

  // 当前展示中的广告（3D 场景用）
  activeAds() {
    this._expireCheck();
    const now = Date.now();
    return Object.values(this.data.bookings)
      .filter((b) => b.status === 'active' && b.expiresAt > now)
      .map((b) => {
        const slot = this.data.slots[b.slotId];
        return {
          bookingId: b.id,
          slotId: b.slotId,
          name: slot?.name,
          x: slot?.x, z: slot?.z,
          kind: slot?.kind, size: slot?.size,
          merchantName: b.merchantName,
          ad: b.adContent,
          expiresAt: b.expiresAt,
        };
      });
  }

  listMyBookings(merchantId) {
    this._expireCheck();
    return Object.values(this.data.bookings)
      .filter((b) => !merchantId || b.merchantId === merchantId)
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  // 平台广告收入
  revenue() {
    const active = Object.values(this.data.bookings).filter((b) => b.status === 'active');
    const total = Object.values(this.data.bookings)
      .filter((b) => ['active', 'expired'].includes(b.status))
      .reduce((s, b) => s + b.price, 0);
    return {
      totalRevenue: +total.toFixed(2),
      activeCount: active.length,
      bookingCount: Object.keys(this.data.bookings).length,
      availableSlots: this.listSlots().filter((s) => s.status === AD_STATUS.AVAILABLE).length,
    };
  }
}

function mountAds(app, opts) {
  const { authRequired, fail, ok, DATA_DIR } = opts;
  const store = new AdStore(DATA_DIR);

  const requireAdmin = (req, res, next) => {
    const key = req.headers['x-admin-key'];
    if (!process.env.ADMIN_KEY || key !== process.env.ADMIN_KEY) {
      return fail(res, 403, '需要管理员权限');
    }
    next();
  };

  // 套餐列表
  app.get('/api/ads/packages', (req, res) => {
    ok(res, { packages: Object.values(AD_PACKAGES) });
  });

  // 广告位列表（公开）
  app.get('/api/ads/slots', (req, res) => {
    ok(res, { slots: store.listSlots() });
  });

  // 当前展示中的广告（3D 场景拉取）
  app.get('/api/ads/active', (req, res) => {
    ok(res, { ads: store.activeAds() });
  });

  // 我的广告订单
  app.get('/api/ads/my', authRequired, (req, res) => {
    ok(res, { bookings: store.listMyBookings(req.query.merchantId) });
  });

  // 购买广告位
  app.post('/api/ads/book', authRequired, (req, res) => {
    const { merchantId, merchantName, slotId, packageKey, adContent } = req.body || {};
    if (!merchantId || !slotId || !packageKey) return fail(res, 400, '缺少参数');
    try {
      const b = store.book(merchantId, merchantName || '', slotId, packageKey, adContent);
      ok(res, { booking: b });
    } catch (e) { fail(res, 400, e.message); }
  });

  // 取消广告
  app.post('/api/ads/:id/cancel', authRequired, (req, res) => {
    try {
      const b = store.cancelBooking(req.params.id, req.body?.merchantId);
      ok(res, { booking: b });
    } catch (e) { fail(res, 400, e.message); }
  });

  // 管理端：收入报表
  app.get('/api/admin/ads/revenue', requireAdmin, (req, res) => {
    ok(res, { revenue: store.revenue(), bookings: store.listMyBookings(null) });
  });

  return { store };
}

module.exports = { AdStore, mountAds, AD_PACKAGES, AD_STATUS };
