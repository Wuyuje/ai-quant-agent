/**
 * 城境 · 真实交易网关（模式 A：游戏不碰钱）
 *
 * 设计原则（合规核心）：
 *   1. 订单金额由顾客直接付给商家（微信/支付宝收款码、或商家自有支付链接）
 *   2. 平台只记录订单与结算服务费，不代收、不代付、不沉淀资金
 *   3. 骑手跑腿费由顾客直接付给骑手（或商家代收后转给骑手，平台只记账）
 *   4. 平台服务费按月向商家开票结算（线下/对公），不进入资金池
 *
 * 因此本模块只做三件事：订单编排、状态机、费用计算与账本。
 * 不做：充值、余额池、代收代付、提现。
 */
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

// ── 费用规则（可配置）──
const FEE_RULES = {
  // 平台服务费：按商家类型不同费率
  commission: {
    supermarket: 0.02,   // 超市 2%
    restaurant: 0.05,    // 餐饮 5%
    pharmacy: 0.03,      // 药房 3%
    delivery: 0.03,      // 快递 3%
    school: 0.06,        // 培训 6%
    bank: 0.0,           // 银行 0
    default: 0.03,
  },
  // 骑手跑腿费：基础费 + 距离费
  rider: {
    base: 4,             // 起步 4 元（3km 内）
    perKm: 1.2,          // 每超 1km 加 1.2 元
    freeKm: 3,           // 3km 内不加价
    rainSurcharge: 1.5,  // 雨天加价
    nightSurcharge: 2.0, // 夜间加价（22:00-06:00）
    peakSurcharge: 1.0,  // 高峰加价（11:30-13:00, 17:30-19:30）
  },
  // 退款规则
  refund: {
    beforeAccept: 1.0,   // 商家接单前可全退
    afterAccept: 0.0,    // 接单后需商家同意
  },
};

// ── 订单状态机 ──
const ST = {
  CREATED: 'created',           // 已创建，待支付
  PAID_PENDING: 'paid_pending', // 顾客已付款（待商家确认到账）
  CONFIRMED: 'confirmed',       // 商家确认收款，开始备货
  PREPARING: 'preparing',       // 备货中
  READY: 'ready',               // 备货完成，待取
  RIDER_ASSIGNED: 'rider_assigned',
  RIDER_PICKED: 'rider_picked', // 骑手已取货
  DELIVERING: 'delivering',     // 配送中
  ARRIVED: 'arrived',           // 骑手已到达
  COMPLETED: 'completed',       // 顾客确认收货
  SETTLED: 'settled',           // 结算完成（含平台服务费）
  CANCELLED: 'cancelled',
  REFUNDING: 'refunding',
  REFUNDED: 'refunded',
};

const ST_LABEL = {
  created: '待付款',
  paid_pending: '待商家确认收款',
  confirmed: '商家已收款 · 备货中',
  preparing: '备货中',
  ready: '备货完成 · 待取货',
  rider_assigned: '骑手已接单',
  rider_picked: '骑手已取货',
  delivering: '配送中',
  arrived: '骑手已到达',
  completed: '已送达',
  settled: '已完成',
  cancelled: '已取消',
  refunding: '退款处理中',
  refunded: '已退款',
};

// ── 允许的状态迁移（防止非法跳转）──
const TRANSITIONS = {
  created: ['paid_pending', 'cancelled'],
  paid_pending: ['confirmed', 'cancelled'],           // 商家确认或拒单
  confirmed: ['preparing', 'refunding'],
  preparing: ['ready', 'refunding'],
  ready: ['rider_assigned', 'refunding'],
  rider_assigned: ['rider_picked', 'ready'],          // 骑手可放弃
  rider_picked: ['delivering'],
  delivering: ['arrived'],
  arrived: ['completed'],
  completed: ['settled'],
  refunding: ['refunded', 'confirmed'],
  refunded: [],
  cancelled: [],
  settled: [],
};

class Ledger {
  constructor(dir) {
    this.dir = dir;
    this.file = path.join(dir, 'ledger.json');
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    this.data = this._load();
    this._saveTimer = null;
  }
  _load() {
    try {
      return JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch (e) {
      return {
        orders: {},        // orderId → order
        merchants: {},     // merchantId → { pendingFee, settledFee }
        riders: {},        // riderId → { pendingPay, settledPay }
        platform: { totalFee: 0, settledFee: 0, orderCount: 0 },
      };
    }
  }
  _save() {
    if (this._saveTimer) return;
    this._saveTimer = setTimeout(() => {
      this._saveTimer = null;
      const tmp = this.file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
      fs.renameSync(tmp, this.file);
    }, 100);
  }
  saveNow() {
    if (this._saveTimer) { clearTimeout(this._saveTimer); this._saveTimer = null; }
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    fs.renameSync(tmp, this.file);
  }
}

class TradeGateway {
  constructor(opts = {}) {
    this.ledger = new Ledger(opts.dataDir || path.join(__dirname, 'data'));
    this.onStatus = opts.onStatus || (() => {});
    this.merchantPays = opts.merchantPays || {};  // merchantId → 收款码配置
  }

  // ── 费用计算 ──
  calcFees(input) {
    const {
      shopType = 'default', subtotal = 0,
      distanceKm = 0, isRain = false, isNight = false, isPeak = false,
      deliveryMode = 'pickup',      // pickup | rider | express
      expressFee = 8,
    } = input;

    const rate = FEE_RULES.commission[shopType] ?? FEE_RULES.commission.default;
    const platformFee = +(subtotal * rate).toFixed(2);

    // 骑手跑腿费
    let riderFee = 0;
    if (deliveryMode === 'rider') {
      const r = FEE_RULES.rider;
      riderFee = r.base;
      if (distanceKm > r.freeKm) {
        riderFee += (distanceKm - r.freeKm) * r.perKm;
      }
      if (isRain) riderFee += r.rainSurcharge;
      if (isNight) riderFee += r.nightSurcharge;
      if (isPeak) riderFee += r.peakSurcharge;
      riderFee = +riderFee.toFixed(2);
    } else if (deliveryMode === 'express') {
      riderFee = 0;   // 快递不走骑手
    }

    const express = deliveryMode === 'express' ? expressFee : 0;
    const totalPay = +(subtotal + riderFee + express).toFixed(2);

    return {
      subtotal: +subtotal.toFixed(2),
      riderFee,
      expressFee: express,
      totalPay,                       // 顾客实付
      platformFee,                    // 平台服务费（从商家货款扣）
      merchantReceives: +(subtotal - platformFee).toFixed(2),  // 商家实收
      rate: +(rate * 100).toFixed(1),
    };
  }

  // ── 创建订单 ──
  createOrder(input) {
    const {
      orderId, customerId, customerName, customerPhone,
      merchantId, merchantName, shopType,
      items = [], address, distanceKm,
      deliveryMode, payChannel,   // payChannel: wechat | alipay | wallet_qr
      merchantPayInfo,            // { type:'qr', qrUrl, accountName } | { type:'link', url }
      isRain, isNight, isPeak,
    } = input;

    const id = orderId || ('CR' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex'));
    const fees = this.calcFees({
      shopType, subtotal: items.reduce((s, i) => s + i.price * i.qty, 0),
      distanceKm, isRain, isNight, isPeak, deliveryMode,
    });

    const order = {
      id,
      createdAt: Date.now(),
      status: ST.CREATED,
      statusLabel: ST_LABEL[ST.CREATED],
      // 三方角色
      customer: { userId: customerId, name: customerName, phone: customerPhone },
      merchant: { id: merchantId, name: merchantName, payInfo: merchantPayInfo || null },
      rider: null,
      // 商品
      items: items.map((i) => ({ name: i.name, price: i.price, qty: i.qty })),
      address,
      distanceKm: +(+distanceKm).toFixed(2),
      deliveryMode,
      // 钱（只记录，不代收）
      fees,
      payChannel,
      paidAt: null,
      paidProof: null,     // 顾客上传的支付凭证（截图/交易号），存文件路径
      merchantConfirmedAt: null,
      // 时间线
      timeline: [{ t: Date.now(), status: ST.CREATED, label: '订单已创建，等待顾客付款' }],
    };

    this.ledger.data.orders[id] = order;
    this.ledger.data.platform.orderCount++;
    this.ledger._save();
    this.onStatus(order);
    return order;
  }

  // ── 状态迁移 ──
  transition(orderId, to, meta = {}) {
    const o = this.ledger.data.orders[orderId];
    if (!o) throw new Error('订单不存在');
    const allowed = TRANSITIONS[o.status] || [];
    if (!allowed.includes(to)) {
      throw new Error(`不允许从「${ST_LABEL[o.status]}」变更为「${ST_LABEL[to] || to}」`);
    }
    o.status = to;
    o.statusLabel = ST_LABEL[to] || to;

    if (to === ST.PAID_PENDING) { o.paidAt = Date.now(); o.paidProof = meta.proof || null; }
    if (to === ST.CONFIRMED) { o.merchantConfirmedAt = Date.now(); }
    if (to === ST.RIDER_ASSIGNED) {
      o.rider = {
        id: meta.riderId, name: meta.riderName, phone: meta.riderPhone,
        fee: o.fees.riderFee,
        assignedAt: Date.now(),
      };
    }
    if (to === ST.RIDER_PICKED) { o.rider.pickedAt = Date.now(); }
    if (to === ST.COMPLETED) { o.completedAt = Date.now(); }
    if (to === ST.SETTLED) this._settle(o);

    o.timeline.push({ t: Date.now(), status: to, label: ST_LABEL[to] || to });
    this.ledger._save();
    this.onStatus(o);
    return o;
  }

  // ── 结算（只记账，不划钱）──
  _settle(o) {
    const L = this.ledger.data;
    // 平台服务费记为「待收」
    if (!L.merchants[o.merchant.id]) {
      L.merchants[o.merchant.id] = { name: o.merchant.name, pendingFee: 0, settledFee: 0, orderCount: 0 };
    }
    const m = L.merchants[o.merchant.id];
    m.pendingFee = +(m.pendingFee + o.fees.platformFee).toFixed(2);
    m.orderCount++;

    // 骑手跑腿费记为「已直接收取」
    if (o.rider) {
      if (!L.riders[o.rider.id]) {
        L.riders[o.rider.id] = { name: o.rider.name, earned: 0, orderCount: 0 };
      }
      const r = L.riders[o.rider.id];
      r.earned = +(r.earned + o.fees.riderFee).toFixed(2);
      r.orderCount++;
    }

    L.platform.totalFee = +(L.platform.totalFee + o.fees.platformFee).toFixed(2);
    o.settledAt = Date.now();
    this.ledger.saveNow();
  }

  // 商家线下/对公结算服务费后调用
  markFeeSettled(merchantId, amount) {
    const L = this.ledger.data;
    const m = L.merchants[merchantId];
    if (!m) throw new Error('商家不存在');
    const amt = Math.min(amount, m.pendingFee);
    m.pendingFee = +(m.pendingFee - amt).toFixed(2);
    m.settledFee = +(m.settledFee + amt).toFixed(2);
    L.platform.settledFee = +(L.platform.settledFee + amt).toFixed(2);
    this.ledger.saveNow();
    return m;
  }

  getOrder(id) { return this.ledger.data.orders[id] || null; }
  listOrders(filter = {}) {
    return Object.values(this.ledger.data.orders)
      .filter((o) => !filter.customerId || o.customer.userId === filter.customerId)
      .filter((o) => !filter.merchantId || o.merchant.id === filter.merchantId)
      .filter((o) => !filter.riderId || (o.rider && o.rider.id === filter.riderId))
      .filter((o) => !filter.status || o.status === filter.status)
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  // ── 商家结算报表 ──
  merchantReport(merchantId) {
    const m = this.ledger.data.merchants[merchantId] || null;
    const orders = this.listOrders({ merchantId }).filter((o) => o.status === ST.SETTLED);
    return {
      merchantId,
      pendingFee: m ? m.pendingFee : 0,
      settledFee: m ? m.settledFee : 0,
      orderCount: m ? m.orderCount : 0,
      grossSales: +orders.reduce((s, o) => s + o.fees.subtotal, 0).toFixed(2),
      netReceived: +orders.reduce((s, o) => s + o.fees.merchantReceives, 0).toFixed(2),
    };
  }

  // ── 骑手收入报表 ──
  riderReport(riderId) {
    const r = this.ledger.data.riders[riderId] || null;
    return {
      riderId,
      earned: r ? r.earned : 0,
      orderCount: r ? r.orderCount : 0,
    };
  }

  // ── 平台报表 ──
  platformReport() {
    return { ...this.ledger.data.platform };
  }
}

module.exports = { TradeGateway, FEE_RULES, ST, ST_LABEL, TRANSITIONS };
