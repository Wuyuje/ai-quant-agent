// ═══════════════════════════════════════════════
// 城境 · 打车系统
//   叫车 → 司机接单 → 接驾 → 上车 → 行程 → 到达 → 计价
//   计价按镇雄真实行情
//   P1：把 NPC 司机换成真实司机接口即可
// ═══════════════════════════════════════════════
import * as THREE from './vendor/three.module.js';
import { createHuman, animateHuman } from './human.js';

const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (a) => a[Math.floor(Math.random() * a.length)];

// ── 车型与计价（镇雄真实行情）──
export const TAXI_TYPES = {
  taxi: {
    key: 'taxi',
    name: '出租车',
    desc: '正规出租车 · 可坐 4 人',
    baseFare: 6,          // 起步价
    baseKm: 2,            // 起步含 2 公里
    perKm: 1.8,           // 超出单价
    perMinWait: 0.4,      // 等候费
    speedKmh: 32,
    color: 0x2c6b8a,
    icon: 'car',
  },
  tricycle: {
    key: 'tricycle',
    name: '三轮车',
    desc: '短途更便宜 · 可坐 2 人',
    baseFare: 5,
    baseKm: 2,
    perKm: 1.2,
    perMinWait: 0.2,
    speedKmh: 22,
    color: 0x8a5a2c,
    icon: 'trike',
  },
  moto: {
    key: 'moto',
    name: '摩的',
    desc: '最快送达 · 单人',
    baseFare: 4,
    baseKm: 2,
    perKm: 1.0,
    perMinWait: 0,
    speedKmh: 38,
    color: 0xc8a030,
    icon: 'moto',
  },
};

// ── 计费 ──
export function calcFare(typeKey, distanceKm, waitMin = 0, isNight = false, isRain = false) {
  const t = TAXI_TYPES[typeKey];
  if (!t) return 0;
  let fare = t.baseFare;
  if (distanceKm > t.baseKm) {
    fare += (distanceKm - t.baseKm) * t.perKm;
  }
  if (waitMin > 0) fare += waitMin * t.perMinWait;
  // 夜间加价 20%
  if (isNight) fare *= 1.2;
  // 雨天加价 15%
  if (isRain) fare *= 1.15;
  // 取整到 0.5 元
  return Math.round(fare * 2) / 2;
}

// ── 叫车状态机 ──
export const RIDE_STATE = {
  IDLE: 'idle',
  CALLING: 'calling',         // 已呼叫，等待司机接单
  ASSIGNED: 'assigned',       // 司机已接单，正在赶来
  ARRIVED: 'arrived',         // 司机已到上车点
  BOARDING: 'boarding',       // 上车中
  IN_TRIP: 'in_trip',         // 行程中
  ARRIVED_DEST: 'arrived_dest', // 到达目的地
  PAID: 'paid',               // 已付款
  CANCELLED: 'cancelled',
};

export const RIDE_STATE_LABEL = {
  idle: '空闲',
  calling: '正在寻找司机',
  assigned: '司机正在赶来',
  arrived: '司机已到达',
  boarding: '上车中',
  in_trip: '行程中',
  arrived_dest: '已到达目的地',
  paid: '已完成',
  cancelled: '已取消',
};

// ── 司机名字池 ──
const DRIVER_NAMES = ['李', '王', '张', '刘', '陈', '杨', '赵', '周', '吴', '徐', '孙', '马'];
const DRIVER_TITLES = ['师傅', '大哥', '大哥', '师傅'];
const PLATE_PREFIX = ['云C', '云C', '云C'];   // 昭通车牌

export class TaxiSystem {
  constructor(opts) {
    this.scene = opts.scene;
    this.playerRoot = opts.playerRoot;
    this.getPlayerPos = opts.getPlayerPos;
    this.sound = opts.sound;
    this.dialogue = opts.dialogue;
    this.onStateChange = opts.onStateChange || (() => {});
    this.onBubble = opts.onBubble || (() => {});

    this.state = RIDE_STATE.IDLE;
    this.ride = null;          // 当前行程
    this.drivers = [];         // 空闲司机池
    this.driverMesh = null;    // 已接单司机的 3D 对象
    this.plateMesh = null;

    this._spawnDrivers(8);
  }

  // ── 生成空闲司机（在城区随机位置）──
  _spawnDrivers(n) {
    for (let i = 0; i < n; i++) {
      this.drivers.push({
        id: 'D' + String(i + 1).padStart(2, '0'),
        name: pick(DRIVER_NAMES) + pick(DRIVER_TITLES),
        plate: pick(PLATE_PREFIX) + '·' + String(Math.floor(Math.random() * 90000) + 10000),
        type: pick(['taxi', 'taxi', 'tricycle', 'moto']),
        rating: +(4.6 + Math.random() * 0.4).toFixed(1),
        pos: new THREE.Vector3(rnd(-400, 400), 0, rnd(-400, 400)),
        busy: false,
      });
    }
  }

  // ── 呼叫车辆 ──
  call(typeKey, fromPos, toPos, opts = {}) {
    if (this.state !== RIDE_STATE.IDLE) {
      return { ok: false, error: '当前有行程进行中' };
    }
    const distanceKm = fromPos.distanceTo(toPos) / 1000;
    if (distanceKm < 0.15) {
      return { ok: false, error: '距离太近，步行即可' };
    }

    // 找最近的空闲司机
    let best = null, bd = 1e9;
    for (const d of this.drivers) {
      if (d.busy || d.type !== typeKey) continue;
      const dist = Math.hypot(d.pos.x - fromPos.x, d.pos.z - fromPos.z);
      if (dist < bd) { bd = dist; best = d; }
    }
    if (!best) {
      // 没有同车型的空闲司机，放宽到任意车型
      for (const d of this.drivers) {
        if (d.busy) continue;
        const dist = Math.hypot(d.pos.x - fromPos.x, d.pos.z - fromPos.z);
        if (dist < bd) { bd = dist; best = d; }
      }
    }
    if (!best) return { ok: false, error: '附近暂无可用车辆' };

    const type = TAXI_TYPES[typeKey];
    const etaMin = Math.max(1, Math.round(bd / (type.speedKmh * 1000 / 60)));
    const fare = calcFare(typeKey, distanceKm, 0, opts.isNight, opts.isRain);

    best.busy = true;
    this.ride = {
      id: 'R' + Date.now().toString(36).slice(-6),
      driver: best,
      typeKey,
      typeName: type.name,
      from: fromPos.clone(),
      to: toPos.clone(),
      distanceKm: +distanceKm.toFixed(2),
      etaMin,
      fare,
      state: RIDE_STATE.CALLING,
      createdAt: Date.now(),
      waitStart: null,
      tripStart: null,
      tripElapsed: 0,
      isNight: !!opts.isNight,
      isRain: !!opts.isRain,
    };
    this._setState(RIDE_STATE.CALLING);

    // 2-4 秒后司机接单
    setTimeout(() => {
      if (!this.ride || this.ride.id !== this.ride?.id) return;
      if (this.ride.state !== RIDE_STATE.CALLING) return;
      this._accept();
    }, rnd(1800, 3500));

    return { ok: true, ride: this.ride };
  }

  _accept() {
    if (!this.ride) return;
    this.ride.state = RIDE_STATE.ASSIGNED;
    this._setState(RIDE_STATE.ASSIGNED);
    this._createDriverMesh();
    if (this.dialogue) {
      this.onBubble(`我这就过去，${this.ride.etaMin} 分钟到`, this.ride.driver.name);
    }
  }

  // ── 创建司机 3D 模型（车 + 人）──
  _createDriverMesh() {
    if (this.driverMesh) this._removeDriverMesh();
    const d = this.ride.driver;
    const type = TAXI_TYPES[this.ride.typeKey];
    const g = new THREE.Group();

    // 车
    const car = this._createCar(this.ride.typeKey, type.color);
    g.add(car);

    // 司机（坐在驾驶位）
    const driver = createHuman({ role: 'ped', gender: 'm', age: 'adult' });
    driver.scale.setScalar(0.88);
    driver.position.set(-0.35, 0.45, 0.2);
    driver.rotation.y = Math.PI;
    // 坐姿
    const u = driver.userData;
    if (u.legL) { u.legL.rotation.x = -1.1; u.legR.rotation.x = -1.1; }
    if (u.kneeL) { u.kneeL.rotation.x = 1.0; u.kneeR.rotation.x = 1.0; }
    if (u.armL) { u.armL.rotation.x = -1.2; u.armR.rotation.x = -1.2; }
    g.add(driver);

    // 车牌
    const plate = this._createPlate(d.plate, type.color);
    plate.position.set(0, 0.55, -2.0);
    g.add(plate);

    // 起始位置
    g.position.copy(d.pos);
    this.scene.add(g);
    this.driverMesh = g;

    // 平滑移动：从当前位置 → 玩家位置
    this._moveTarget = this.ride.from.clone();
    this._moveSpeed = type.speedKmh / 3.6;   // m/s
  }

  _createCar(typeKey, color) {
    const g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: 0.3 });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x2a3a44, roughness: 0.15, metalness: 0.7,
    });

    if (typeKey === 'moto') {
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 1.7), mat);
      body.position.y = 0.72;
      body.castShadow = true;
      g.add(body);
      const wg = new THREE.CylinderGeometry(0.31, 0.31, 0.14, 12);
      wg.rotateZ(Math.PI / 2);
      const wm = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.95 });
      [-0.66, 0.66].forEach((z) => {
        const w = new THREE.Mesh(wg, wm);
        w.position.set(0, 0.31, z);
        g.add(w);
      });
      return g;
    }

    if (typeKey === 'tricycle') {
      const body = new THREE.Mesh(new THREE.BoxGeometry(1.25, 1.15, 2.4), mat);
      body.position.y = 1.0;
      body.castShadow = true;
      g.add(body);
      // 车厢
      const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.7, 1.4), glassMat);
      cabin.position.set(0, 1.75, 0.3);
      g.add(cabin);
      const wg = new THREE.CylinderGeometry(0.32, 0.32, 0.16, 12);
      wg.rotateZ(Math.PI / 2);
      const wm = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.95 });
      [[-0.6, -0.85], [0.6, -0.85], [0, 0.95]].forEach(([x, z]) => {
        const w = new THREE.Mesh(wg, wm);
        w.position.set(x, 0.32, z);
        g.add(w);
      });
      return g;
    }

    // 出租车（轿车）
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.78, 4.3), mat);
    body.position.y = 0.85;
    body.castShadow = true;
    g.add(body);

    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.7, 2.2), glassMat);
    cabin.position.set(0, 1.55, -0.1);
    cabin.castShadow = true;
    g.add(cabin);

    // 顶灯（出租车标志）
    const topLight = new THREE.Mesh(
      new THREE.BoxGeometry(0.7, 0.22, 0.34),
      new THREE.MeshBasicMaterial({ color: 0xffd24a, toneMapped: false })
    );
    topLight.position.set(0, 2.0, -0.1);
    g.add(topLight);

    // 车轮
    const wg = new THREE.CylinderGeometry(0.35, 0.35, 0.24, 12);
    wg.rotateZ(Math.PI / 2);
    const wm = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.95 });
    [[-0.92, -1.38], [0.92, -1.38], [-0.92, 1.4], [0.92, 1.4]].forEach(([x, z]) => {
      const w = new THREE.Mesh(wg, wm);
      w.position.set(x, 0.35, z);
      g.add(w);
    });

    // 车灯
    const hlMat = new THREE.MeshBasicMaterial({ color: 0xfff6d8, toneMapped: false });
    [-0.62, 0.62].forEach((x) => {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.16, 0.08), hlMat);
      hl.position.set(x, 0.9, -2.15);
      g.add(hl);
    });

    return g;
  }

  _createPlate(text, color) {
    const cv = document.createElement('canvas');
    cv.width = 256; cv.height = 80;
    const c = cv.getContext('2d');
    c.fillStyle = '#1a6ab8';
    c.fillRect(0, 0, 256, 80);
    c.strokeStyle = '#fff';
    c.lineWidth = 4;
    c.strokeRect(4, 4, 248, 72);
    c.fillStyle = '#fff';
    c.font = 'bold 42px "Noto Sans SC", sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(text, 128, 42);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.34), mat);
    mesh.userData.billboard = true;
    return mesh;
  }

  _removeDriverMesh() {
    if (this.driverMesh) {
      this.scene.remove(this.driverMesh);
      this.driverMesh.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) {
          if (o.material.map) o.material.map.dispose();
          o.material.dispose();
        }
      });
      this.driverMesh = null;
    }
  }

  _setState(s) {
    this.state = s;
    if (this.ride) this.ride.state = s;
    this.onStateChange(s, this.ride);
  }

  // ── 上车 ──
  board() {
    if (this.state !== RIDE_STATE.ARRIVED) {
      return { ok: false, error: '司机还没到' };
    }
    this._setState(RIDE_STATE.BOARDING);
    setTimeout(() => {
      if (!this.ride) return;
      this.ride.tripStart = Date.now();
      this._moveTarget = this.ride.to.clone();
      this._setState(RIDE_STATE.IN_TRIP);
      if (this.dialogue) {
        this.onBubble('坐好了，出发', this.ride.driver.name);
      }
    }, 1200);
    return { ok: true };
  }

  // ── 到达后付款 ──
  pay() {
    if (this.state !== RIDE_STATE.ARRIVED_DEST) {
      return { ok: false, error: '行程还没结束' };
    }
    this._setState(RIDE_STATE.PAID);
    const fare = this.ride.fare;
    if (this.dialogue) {
      this.onBubble(`谢谢，${fare} 元`, this.ride.driver.name);
    }
    // 3 秒后清理
    setTimeout(() => {
      this._removeDriverMesh();
      if (this.ride) this.ride.driver.busy = false;
      this.ride = null;
      this._setState(RIDE_STATE.IDLE);
    }, 3000);
    return { ok: true, fare };
  }

  cancel() {
    if (!this.ride) return { ok: false, error: '没有进行中的行程' };
    if (this.state === RIDE_STATE.IN_TRIP) {
      return { ok: false, error: '行程中无法取消' };
    }
    this._removeDriverMesh();
    this.ride.driver.busy = false;
    this.ride = null;
    this._setState(RIDE_STATE.CANCELLED);
    setTimeout(() => this._setState(RIDE_STATE.IDLE), 500);
    return { ok: true };
  }

  // ── 每帧更新 ──
  update(dt) {
    if (!this.ride || !this.driverMesh) return;
    const g = this.driverMesh;

    // 车辆移动（朝目标点）
    if (this._moveTarget) {
      const dx = this._moveTarget.x - g.position.x;
      const dz = this._moveTarget.z - g.position.z;
      const dist = Math.hypot(dx, dz);

      if (dist > 2) {
        const step = Math.min(dist, this._moveSpeed * dt);
        g.position.x += (dx / dist) * step;
        g.position.z += (dz / dist) * step;
        // 朝向
        g.rotation.y = Math.atan2(dx, dz);
      } else {
        // 到达目标
        if (this.state === RIDE_STATE.ASSIGNED) {
          this._setState(RIDE_STATE.ARRIVED);
          if (this.dialogue) {
            this.onBubble('到了，上车吧', this.ride.driver.name);
          }
          if (this.sound && this.sound.enabled) this.sound.horn(8);
        } else if (this.state === RIDE_STATE.IN_TRIP) {
          // 到达目的地
          if (this.ride.tripElapsed === 0) {
            this.ride.tripElapsed = (Date.now() - this.ride.tripStart) / 1000;
          }
          this._setState(RIDE_STATE.ARRIVED_DEST);
          if (this.dialogue) {
            this.onBubble('到了，一共 ' + this.ride.fare + ' 元', this.ride.driver.name);
          }
        }
        this._moveTarget = null;
      }
    }

    // 车牌朝向相机
    g.traverse((o) => {
      if (o.userData.billboard) {
        o.lookAt(this.playerRoot.position.x, o.position.y, this.playerRoot.position.z);
      }
    });
  }

  // 预估费用（叫车前显示）
  estimate(typeKey, fromPos, toPos, isNight, isRain) {
    const distanceKm = fromPos.distanceTo(toPos) / 1000;
    return {
      distanceKm: +distanceKm.toFixed(2),
      fare: calcFare(typeKey, distanceKm, 0, isNight, isRain),
      etaMin: Math.max(1, Math.round(distanceKm * 60 / TAXI_TYPES[typeKey].speedKmh)),
    };
  }
}
