// ═══════════════════════════════════════════════
// 城境 · 订单与配送全链路
//   顾客下单（任意商家）→ 商家接单备货 → 骑手接单
//   → 骑手骑行取货 → 骑行送货 → 送达确认 → 结算
// ═══════════════════════════════════════════════
import * as THREE from './vendor/three.module.js';
import { createHuman, animateHuman } from './human.js';

const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (a) => a[Math.floor(Math.random() * a.length)];

// 订单状态机
export const ORDER_STATUS = {
  PENDING: 'pending',       // 待商家接单
  ACCEPTED: 'accepted',     // 商家已接单，备货中
  READY: 'ready',           // 备货完成，等骑手
  RIDING: 'riding',         // 骑手已接单，正在前往商家
  PICKED: 'picked',         // 骑手已取货，配送中
  DELIVERED: 'delivered',   // 已送达
  DONE: 'done',             // 已完成结算
  CANCELLED: 'cancelled',
};

export const STATUS_LABEL = {
  pending: '等待商家接单',
  accepted: '商家备货中',
  ready: '等待骑手接单',
  riding: '骑手正在赶来',
  picked: '骑手配送中',
  delivered: '已送达',
  done: '已完成',
  cancelled: '已取消',
};

// 配送方式
export const DELIVERY_MODE = {
  PICKUP: 'pickup',   // 到店自取
  RIDER: 'rider',     // 骑手配送
  EXPRESS: 'express', // 快递邮寄
};

let orderSeq = 1;

export class OrderSystem {
  constructor(opts) {
    this.scene = opts.scene;
    this.shops = opts.shops;
    this.street = opts.street;
    this.sound = opts.sound;
    this.dialogue = opts.dialogue;
    this.playerRoot = opts.playerRoot;      // 玩家（顾客）
    this.getPlayerPos = opts.getPlayerPos;

    this.orders = [];          // 玩家所有订单
    this.riders = [];          // 城市里的骑手 NPC
    this.handlers = {};        // 事件回调
    this.gameHour = 9;
    this.timeScale = 60;       // 1 秒现实 = 60 秒游戏

    this._spawnRiders(6);
  }

  on(evt, cb) { this.handlers[evt] = cb; }
  emit(evt, data) { if (this.handlers[evt]) this.handlers[evt](data); }

  // ── 搜索商家 ──
  search(keyword, opts = {}) {
    const kw = (keyword || '').trim();
    let list = this.shops.slice();
    if (kw) {
      list = list.filter((s) =>
        s.name.includes(kw) || s.typeName.includes(kw) ||
        s.roadName.includes(kw) || s.address.includes(kw) ||
        s.goods.some((g) => g.name.includes(kw))
      );
    }
    if (opts.type) list = list.filter((s) => s.type === opts.type);
    if (opts.openOnly && !opts.ignoreHours) {
      const h = this.gameHour;
      list = list.filter((s) => isOpenAt(s, h));
    }
    // 按距离排序
    const p = this.getPlayerPos();
    list.forEach((s) => { s._dist = Math.hypot(s.pos.x - p.x, s.pos.z - p.z); });
    list.sort((a, b) => (opts.sortBy === 'sales'
      ? b.monthlySales - a.monthlySales
      : a._dist - b._dist));
    return list;
  }

  // ── 下单 ──
  createOrder(shop, items, mode = DELIVERY_MODE.RIDER, address = null) {
    const p = this.getPlayerPos();
    const dist = Math.hypot(shop.pos.x - p.x, shop.pos.z - p.z);
    const subtotal = items.reduce((sum, it) => sum + it.price * it.qty, 0);

    if (mode === DELIVERY_MODE.RIDER) {
      if (subtotal < shop.minOrder) {
        return { ok: false, error: `未达起送价（需 ${shop.minOrder} 元）` };
      }
      if (dist > shop.deliveryRadius) {
        return { ok: false, error: `超出配送范围（${(shop.deliveryRadius / 1000).toFixed(1)}km）` };
      }
    }

    const deliveryFee = mode === DELIVERY_MODE.PICKUP ? 0 : shop.deliveryFee;
    const total = subtotal + deliveryFee;

    const order = {
      id: 'ZX' + Date.now().toString().slice(-8) + String(orderSeq++).padStart(2, '0'),
      shop,
      items: items.map((i) => ({ ...i })),
      mode,
      subtotal: +subtotal.toFixed(2),
      deliveryFee,
      total: +total.toFixed(2),
      address: address || this.playerAddress(),
      status: ORDER_STATUS.PENDING,
      createdAt: this.gameHour,
      acceptedAt: null,
      rider: null,
      progress: 0,            // 骑手行程进度 0-1
      etaMin: null,
      timeline: [{ t: this.gameHour, s: ORDER_STATUS.PENDING, label: '订单已提交' }],
    };

    this.orders.unshift(order);
    this.emit('created', order);

    // 商家 2-6 秒后自动接单
    const acceptDelay = rnd(1.8, 5.2);
    setTimeout(() => {
      if (order.status !== ORDER_STATUS.PENDING) return;
      this._setStatus(order, ORDER_STATUS.ACCEPTED, `商家已接单，正在备货（约 ${shop.prepMinutes} 分钟）`);
      // 备货完成
      setTimeout(() => {
        if (order.status !== ORDER_STATUS.ACCEPTED) return;
        this._setStatus(order, ORDER_STATUS.READY, '备货完成，等待骑手接单');
        if (order.mode === DELIVERY_MODE.RIDER) this._assignRider(order);
      }, Math.min(shop.prepMinutes * 220, 9000));
    }, acceptDelay * 1000);

    return { ok: true, order };
  }

  playerAddress() {
    const p = this.getPlayerPos();
    return `镇雄县乌峰镇（当前位置 ${p.x.toFixed(0)},${p.z.toFixed(0)}）`;
  }

  _setStatus(order, status, label) {
    order.status = status;
    order.timeline.push({ t: this.gameHour, s: status, label });
    this.emit('status', order);
    if (this.sound && this.sound.enabled) {
      if (status === ORDER_STATUS.ACCEPTED) this.sound.shopBell();
      if (status === ORDER_STATUS.DELIVERED) this.sound.purchase();
    }
  }

  // ── 骑手系统 ──
  _spawnRiders(n) {
    for (let i = 0; i < n; i++) {
      const human = createHuman({ role: 'rider', gender: Math.random() < 0.8 ? 'm' : 'f' });
      // 骑手骑电动车 → 加一辆车
      const bike = this._createBike();
      human.add(bike.obj);
      bike.obj.position.set(0, 0, 0);
      // 骑手姿势：腿分开、手前伸
      human.userData.legL.rotation.x = -0.5;
      human.userData.legR.rotation.x = -0.5;
      human.userData.kneeL.rotation.x = 0.9;
      human.userData.kneeR.rotation.x = 0.9;
      human.userData.armL.rotation.x = -1.15;
      human.userData.armR.rotation.x = -1.15;
      human.userData.armL.rotation.z = 0.28;
      human.userData.armR.rotation.z = -0.28;
      human.userData.body.position.y = 0.42;   // 坐姿抬高
      human.visible = false;

      const rider = {
        human,
        id: 'R' + String(i + 1).padStart(2, '0'),
        name: pick(['李', '王', '张', '刘', '陈', '杨', '赵', '周']) + pick(['师傅', '哥', '姐']),
        status: 'idle',        // idle / toShop / delivering
        order: null,
        path: null,
        pathIdx: 0,
        speed: rnd(9, 13),
        pos: new THREE.Vector3(rnd(-300, 300), 0, rnd(-300, 300)),
      };
      human.position.copy(rider.pos);
      this.scene.add(human);
      this.riders.push(rider);
    }
    this.scene.add(this._riderGlowGroup());
  }

  _riderGlowGroup() {
    const g = new THREE.Group();
    g.name = 'riderGroup';
    return g;
  }

  _createBike() {
    const g = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0xd8a22a, roughness: 0.6 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.4, 1.5), bodyMat);
    body.position.y = 0.52;
    body.castShadow = true;
    g.add(body);
    // 外卖箱
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(0.44, 0.42, 0.44),
      new THREE.MeshStandardMaterial({ color: 0xe8b93a, roughness: 0.75 })
    );
    box.position.set(0, 0.92, 0.62);
    box.castShadow = true;
    g.add(box);
    // 轮子
    const wg = new THREE.CylinderGeometry(0.27, 0.27, 0.12, 10);
    wg.rotateZ(Math.PI / 2);
    const wm = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.95 });
    [[-0.55], [0.62]].forEach(([z]) => {
      const w = new THREE.Mesh(wg, wm);
      w.position.set(0, 0.27, z);
      g.add(w);
    });
    // 车头灯
    const hl = new THREE.Mesh(
      new THREE.BoxGeometry(0.2, 0.12, 0.06),
      new THREE.MeshBasicMaterial({ color: 0xfff6d8, toneMapped: false })
    );
    hl.position.set(0, 0.62, -0.76);
    g.add(hl);
    return { obj: g };
  }

  _assignRider(order) {
    // 找最近的空闲骑手
    let best = null, bd = 1e9;
    for (const r of this.riders) {
      if (r.status !== 'idle') continue;
      const d = r.pos.distanceTo(order.shop.pos);
      if (d < bd) { bd = d; best = r; }
    }
    if (!best) {
      // 没有空闲骑手，等 3 秒重试
      setTimeout(() => {
        if (order.status === ORDER_STATUS.READY) this._assignRider(order);
      }, 3000);
      return;
    }

    best.status = 'toShop';
    best.order = order;
    best.human.visible = true;
    order.rider = { id: best.id, name: best.name };
    // 路径：骑手当前位置 → 商家门口
    best.path = [best.pos.clone(), order.shop.doorPos.clone()];
    best.pathIdx = 1;
    order.etaMin = Math.max(3, Math.round(bd / 260 + order.shop.prepMinutes * 0.2));

    this._setStatus(order, ORDER_STATUS.RIDING,
      `骑手${best.name}已接单，正在赶来（约 ${Math.round(bd / 260)} 分钟）`);

    if (this.dialogue) {
      this.dialogue.show(`已接单，马上到`, best.human.position.clone(), 'shop', 3.2);
    }
  }

  // ── 每帧更新 ──
  update(dt) {
    // 骑手移动
    for (const r of this.riders) {
      if (r.status === 'idle' || !r.path) {
        continue;
      }
      const target = r.path[r.pathIdx];
      if (!target) continue;
      const dx = target.x - r.pos.x;
      const dz = target.z - r.pos.z;
      const dist = Math.hypot(dx, dz);

      if (dist < 3.5) {
        // 到达路点
        this._onWaypoint(r);
        continue;
      }
      const step = (r.speed * (this.nightBoost || 1) * dt);
      r.pos.x += (dx / dist) * step;
      r.pos.z += (dz / dist) * step;
      r.human.position.set(r.pos.x, 0, r.pos.z);
      r.human.rotation.y = Math.atan2(dx, dz);
      // 车轮转动 / 车身轻微倾斜
      const bike = r.human.children.find((c) => c.type === 'Group');
      if (bike) bike.rotation.z = Math.sin(Date.now() / 220) * 0.02;
    }
  }

  _onWaypoint(r) {
    const order = r.order;
    if (!order) return;

    if (r.status === 'toShop' && r.pathIdx === 1) {
      // 到达商家 → 取货
      this._setStatus(order, ORDER_STATUS.PICKED,
        `骑手${r.name}已取货，正在配送（约 ${Math.max(2, Math.round(
          r.pos.distanceTo(this.getPlayerPos()) / 260))} 分钟）`);
      if (this.dialogue) {
        this.dialogue.show('取到货了，这就送过去', r.human.position.clone(), 'shop', 3);
      }
      // 新路径：商家 → 顾客
      const target = this.getPlayerPos().clone();
      r.path = [r.pos.clone(), target];
      r.pathIdx = 1;
      r.status = 'delivering';
      return;
    }

    if (r.status === 'delivering' && r.pathIdx === 1) {
      // 送达
      this._setStatus(order, ORDER_STATUS.DELIVERED, `骑手${r.name}已送达，请确认收货`);
      if (this.dialogue) {
        this.dialogue.show('到了，您的外卖！', r.human.position.clone(), 'shop', 3.4);
      }
      // 骑手休息 4 秒再回 idle
      const rider = r;
      setTimeout(() => {
        rider.status = 'idle';
        rider.order = null;
        rider.path = null;
        rider.human.visible = false;
      }, 4000);
    }
  }

  confirmReceipt(order) {
    if (order.status !== ORDER_STATUS.DELIVERED) return false;
    this._setStatus(order, ORDER_STATUS.DONE, '已确认收货，交易完成');
    return true;
  }

  getActiveOrders() {
    return this.orders.filter((o) =>
      [ORDER_STATUS.PENDING, ORDER_STATUS.ACCEPTED, ORDER_STATUS.READY,
       ORDER_STATUS.RIDING, ORDER_STATUS.PICKED, ORDER_STATUS.DELIVERED].includes(o.status)
    );
  }

  setNight(v) { this.nightBoost = v ? 1.25 : 1; }
}

export function isOpenAt(shop, hour) {
  const h = hour % 24;
  if (shop.openHour <= shop.closeHour) return h >= shop.openHour && h < shop.closeHour;
  return h >= shop.openHour || h < shop.closeHour;
}

// ── 导航路径规划（沿路网 A*，简化版：就近吸附到路段 + 依次行走）──
export class Navigator {
  constructor(roads) {
    this.roads = roads;
    this.nodes = [];
    this._buildGraph();
  }

  _buildGraph() {
    // 收集所有道路端点 + 交叉点
    const pts = [];
    const key = (x, z) => `${Math.round(x / 5)}_${Math.round(z / 5)}`;
    const map = new Map();
    const addPt = (x, z) => {
      const k = key(x, z);
      if (!map.has(k)) {
        const n = { x, z, id: pts.length, edges: [] };
        pts.push(n);
        map.set(k, n);
      }
      return map.get(k);
    };
    this.roads.forEach((r) => {
      const a = addPt(r.x1, r.z1);
      const b = addPt(r.x2, r.z2);
      a.edges.push({ to: b, len: Math.hypot(b.x - a.x, b.z - a.z) });
      b.edges.push({ to: a, len: Math.hypot(b.x - a.x, b.z - a.z) });
    });
    this.nodes = pts;
    this._map = map;
  }

  _nearestNode(x, z) {
    let best = null, bd = 1e9;
    for (const n of this.nodes) {
      const d = Math.hypot(n.x - x, n.z - z);
      if (d < bd) { bd = d; best = n; }
    }
    return best;
  }

  // A* 寻路
  findPath(from, to) {
    const start = this._nearestNode(from.x, from.z);
    const goal = this._nearestNode(to.x, to.z);
    if (!start || !goal) return [from, to];
    if (start === goal) return [from, { x: goal.x, z: goal.z }, to];

    const open = [start];
    const came = new Map();
    const gScore = new Map([[start.id, 0]]);
    const fScore = new Map([[start.id, Math.hypot(start.x - goal.x, start.z - goal.z)]]);
    const closed = new Set();

    while (open.length) {
      open.sort((a, b) => (fScore.get(a.id) ?? 1e9) - (fScore.get(b.id) ?? 1e9));
      const cur = open.shift();
      if (cur === goal) {
        // 回溯
        const path = [];
        let n = cur;
        while (n) { path.unshift({ x: n.x, z: n.z }); n = came.get(n.id); }
        path.unshift({ x: from.x, z: from.z });
        path.push({ x: to.x, z: to.z });
        return this._dedupe(path);
      }
      closed.add(cur.id);
      for (const e of cur.edges) {
        if (closed.has(e.to.id)) continue;
        const tentative = (gScore.get(cur.id) ?? 1e9) + e.len;
        if (tentative < (gScore.get(e.to.id) ?? 1e9)) {
          came.set(e.to.id, cur);
          gScore.set(e.to.id, tentative);
          fScore.set(e.to.id, tentative + Math.hypot(e.to.x - goal.x, e.to.z - goal.z));
          if (!open.includes(e.to)) open.push(e.to);
        }
      }
    }
    return [from, to];
  }

  _dedupe(path) {
    const out = [];
    for (const p of path) {
      const last = out[out.length - 1];
      if (!last || Math.hypot(p.x - last.x, p.z - last.z) > 1.5) out.push(p);
    }
    return out;
  }
}
