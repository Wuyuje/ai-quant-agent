// ═══════════════════════════════════════════════
// 城境 · 街道生机系统
//   车辆（沿路网行驶，带车灯/尾灯）
//   行人（沿人行道走，有男女老少）
//   街边设施（斑马线、路灯、电线杆、垃圾桶、公交站、井盖、护栏）
// ═══════════════════════════════════════════════
import * as THREE from './vendor/three.module.js';
import { createHuman, animateHuman } from './human.js';

const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

// ── 共享几何（避免每个对象都新建）──
const GEO = {};
const MAT = {};

function initSharedAssets() {
  // 车轮
  GEO.wheel = new THREE.CylinderGeometry(0.34, 0.34, 0.24, 10);
  GEO.wheel.rotateZ(Math.PI / 2);
  MAT.wheel = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.95 });

  // 车身（轿车）
  GEO.sedanBody = new THREE.BoxGeometry(1.85, 0.72, 4.25);
  GEO.sedanCabin = new THREE.BoxGeometry(1.7, 0.62, 2.15);
  // 车顶/货车
  GEO.vanBody = new THREE.BoxGeometry(2.0, 1.35, 4.9);
  GEO.truckBox = new THREE.BoxGeometry(2.15, 2.1, 4.2);
  GEO.truckCab = new THREE.BoxGeometry(2.05, 1.5, 1.9);
  // 摩托车
  GEO.motoBody = new THREE.BoxGeometry(0.46, 0.48, 1.6);
  GEO.motoWheel = new THREE.CylinderGeometry(0.3, 0.3, 0.16, 10);
  GEO.motoWheel.rotateZ(Math.PI / 2);
  // 三轮车
  GEO.triBody = new THREE.BoxGeometry(1.2, 1.0, 2.0);

  // 车灯
  GEO.headlight = new THREE.BoxGeometry(0.34, 0.16, 0.08);
  GEO.taillight = new THREE.BoxGeometry(0.3, 0.14, 0.08);
  MAT.headlight = new THREE.MeshBasicMaterial({ color: 0xfff6d8, toneMapped: false });
  MAT.taillight = new THREE.MeshBasicMaterial({ color: 0xff3a2a, toneMapped: false });
  MAT.glassDark = new THREE.MeshStandardMaterial({
    color: 0x2a3a44, roughness: 0.12, metalness: 0.72,
  });

  // 车身色（真实县城常见的颜色）
  MAT.carColors = [
    0xe8e8e8, 0xd8d8d8, 0x2c3a4a, 0x8a2a2a, 0x1a1a1a,
    0x3a5a7a, 0xc8c0a8, 0x4a6a4a, 0xb8a878, 0x6a6a6a,
  ].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.42, metalness: 0.32 }));

  // ── 行人部件 ──
  GEO.pTorso = new THREE.CapsuleGeometry(0.19, 0.44, 5, 10);
  GEO.pHead = new THREE.SphereGeometry(0.145, 12, 10);
  GEO.pLeg = new THREE.CapsuleGeometry(0.075, 0.34, 4, 7);
  GEO.pArm = new THREE.CapsuleGeometry(0.055, 0.3, 4, 7);
  GEO.pHair = new THREE.SphereGeometry(0.152, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.55);

  MAT.skin = [
    new THREE.MeshStandardMaterial({ color: 0xe0b090, roughness: 0.85 }),
    new THREE.MeshStandardMaterial({ color: 0xd0a078, roughness: 0.85 }),
    new THREE.MeshStandardMaterial({ color: 0xe8c0a0, roughness: 0.85 }),
  ];
  MAT.hairColor = [
    new THREE.MeshStandardMaterial({ color: 0x181818, roughness: 0.9 }),
    new THREE.MeshStandardMaterial({ color: 0x2a2020, roughness: 0.9 }),
    new THREE.MeshStandardMaterial({ color: 0x554840, roughness: 0.9 }),
  ];
  MAT.clothes = [
    0x3a6a8a, 0x8a3a3a, 0x4a6a4a, 0x6a5a3a, 0x2a3a4a,
    0xa85a3a, 0x5a4a6a, 0x8a8a7a, 0x2a2a2a, 0xc0c0b8,
  ].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.9 }));
  MAT.pants = [
    0x2a3038, 0x1a1a1a, 0x3a3a4a, 0x4a4038,
  ].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.92 }));

  // 街边设施
  GEO.bollard = new THREE.CylinderGeometry(0.09, 0.11, 1.0, 8);
  GEO.binBody = new THREE.CylinderGeometry(0.3, 0.26, 0.85, 10);
  GEO.binLid = new THREE.CylinderGeometry(0.32, 0.32, 0.08, 10);
  GEO.manhole = new THREE.CylinderGeometry(0.42, 0.42, 0.04, 14);
  GEO.pole = new THREE.CylinderGeometry(0.13, 0.17, 9, 7);
  GEO.busShelter = new THREE.BoxGeometry(4.2, 0.14, 1.6);
  GEO.busPost = new THREE.BoxGeometry(0.12, 2.5, 0.12);
  GEO.guardrail = new THREE.BoxGeometry(0.08, 0.55, 2.4);

  MAT.bollard = new THREE.MeshStandardMaterial({ color: 0xd8d0b8, roughness: 0.85 });
  MAT.metalPole = new THREE.MeshStandardMaterial({ color: 0x4a5258, roughness: 0.72, metalness: 0.55 });
  MAT.binGreen = new THREE.MeshStandardMaterial({ color: 0x3a6a4a, roughness: 0.9 });
  MAT.manhole = new THREE.MeshStandardMaterial({ color: 0x3a3a38, roughness: 0.9, metalness: 0.35 });
  MAT.guardrail = new THREE.MeshStandardMaterial({ color: 0xb8b8b0, roughness: 0.6, metalness: 0.5 });

  // 人影（行人脚下的柔和椭圆）
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const ctx = cv.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0, 'rgba(0,0,0,0.55)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const shadowTex = new THREE.CanvasTexture(cv);
  MAT.blobShadow = new THREE.MeshBasicMaterial({
    map: shadowTex, transparent: true, depthWrite: false, opacity: 0.75,
  });
  GEO.blobShadow = new THREE.PlaneGeometry(1, 1);
  GEO.blobShadow.rotateX(-Math.PI / 2);
}

// ═══════════════════════════════════════════════
// 车辆
// ═══════════════════════════════════════════════
const VEHICLE_TYPES = {
  sedan: { body: 'sedanBody', cabin: 'sedanCabin', speed: [7, 13], len: 4.3 },
  van:   { body: 'vanBody', cabin: null,        speed: [6, 11], len: 4.9 },
  truck: { body: 'truckBox', cabin: 'truckCab', speed: [5, 9],  len: 5.5 },
  moto:  { body: 'motoBody', cabin: null,       speed: [9, 16], len: 1.7 },
  trike: { body: 'triBody', cabin: null,        speed: [5, 9],  len: 2.1 },
};

function createVehicle(typeKey) {
  const t = VEHICLE_TYPES[typeKey];
  const g = new THREE.Group();
  const bodyMat = pick(MAT.carColors);

  const body = new THREE.Mesh(GEO[t.body], typeKey === 'moto' ? bodyMat : bodyMat);
  const bodyH = typeKey === 'moto' ? 0.7 : typeKey === 'truck' ? 1.85
    : typeKey === 'van' ? 1.05 : 0.82;
  body.position.y = bodyH;
  body.castShadow = true;
  g.add(body);

  // 车舱（轿车/卡车）
  if (t.cabin) {
    const cab = new THREE.Mesh(GEO[t.cabin], MAT.glassDark);
    cab.position.y = typeKey === 'truck' ? 2.55 : 1.55;
    cab.position.z = typeKey === 'truck' ? 1.6 : -0.1;
    cab.castShadow = true;
    g.add(cab);
  }

  // 车轮
  if (typeKey === 'moto') {
    const w1 = new THREE.Mesh(GEO.motoWheel, MAT.wheel);
    w1.position.set(0, 0.3, -0.62);
    g.add(w1);
    const w2 = new THREE.Mesh(GEO.motoWheel, MAT.wheel);
    w2.position.set(0, 0.3, 0.62);
    g.add(w2);
    // 骑手
    const rider = new THREE.Mesh(GEO.pTorso, pick(MAT.clothes));
    rider.position.set(0, 1.08, -0.06);
    rider.scale.setScalar(0.95);
    g.add(rider);
    const rhead = new THREE.Mesh(GEO.pHead, pick(MAT.skin));
    rhead.position.set(0, 1.52, -0.06);
    g.add(rhead);
  } else {
    const wy = 0.34, wx = typeKey === 'trike' ? 0.55 : (GEO[t.body] ? 0.92 : 0.9);
    const wz = t.len * 0.32;
    [[-wx, -wz], [wx, -wz], [-wx, wz], [wx, wz]].forEach(([x, z]) => {
      const w = new THREE.Mesh(GEO.wheel, MAT.wheel);
      w.position.set(x, wy, z);
      g.add(w);
    });
  }

  // 车灯
  const hlY = typeKey === 'moto' ? 0.95 : (typeKey === 'truck' ? 1.4 : 0.75);
  const hz = t.len * 0.5 - 0.05;
  const hw = typeKey === 'moto' ? 0 : 0.58;
  if (typeKey !== 'moto') {
    [[-hw, 1], [hw, 1]].forEach(([x]) => {
      const hl = new THREE.Mesh(GEO.headlight, MAT.headlight);
      hl.position.set(x, hlY, -hz);
      g.add(hl);
      const tl = new THREE.Mesh(GEO.taillight, MAT.taillight);
      tl.position.set(x, hlY, hz);
      g.add(tl);
    });
  } else {
    const hl = new THREE.Mesh(GEO.headlight, MAT.headlight);
    hl.position.set(0, 0.95, -hz);
    g.add(hl);
  }

  // 地面阴影
  const sh = new THREE.Mesh(GEO.blobShadow, MAT.blobShadow);
  sh.scale.set(typeKey === 'moto' ? 1.1 : 2.4, 1, t.len * 1.15);
  sh.position.y = 0.05;
  g.add(sh);

  g.userData.len = t.len;
  g.userData.speedRange = t.speed;
  return g;
}

// ═══════════════════════════════════════════════
// 行人（真人比例模型）
// ═══════════════════════════════════════════════
function createPedestrian() {
  const g = createHuman({ role: 'ped' });
  g.userData.speed = rnd(1.05, 1.7);
  return g;
}

// ═══════════════════════════════════════════════
// 交通系统
// ═══════════════════════════════════════════════
export class StreetLife {
  constructor(scene, roads, options = {}) {
    initSharedAssets();
    this.scene = scene;
    this.roads = roads;           // [{x1,z1,x2,z2,w,name}]
    this.vehicles = [];
    this.peds = [];
    this.props = [];
    this.clock = 0;

    // 流量参数（可调）
    this.maxVehicles = options.maxVehicles ?? 60;
    this.maxPeds = options.maxPeds ?? 90;
    this.nightFactor = 1;

    this._buildLanes();
    this._spawnVehicles();
    this._spawnPeds();
    this._buildProps();
  }

  // 把每条路拆成若干条「车道」（沿路方向 + 左右各偏移）
  _buildLanes() {
    this.lanes = [];
    this.roads.forEach((r) => {
      const dx = r.x2 - r.x1, dz = r.z2 - r.z1;
      const len = Math.hypot(dx, dz);
      if (len < 40) return;
      const ux = dx / len, uz = dz / len;
      const px = -uz, pz = ux;
      const isMain = (r.w || 12) >= 14;
      // 主干道双向各一条车道；次要道路单车道
      const offsets = isMain ? [-r.w * 0.22, r.w * 0.22] : [0];
      offsets.forEach((off) => {
        // 长路切成 200m 一段，让车辆分布更均匀
        const SEG = 220;
        const nSeg = Math.max(1, Math.round(len / SEG));
        for (let si = 0; si < nSeg; si++) {
          const a = len * (si / nSeg);
          const b = len * ((si + 1) / nSeg);
          this.lanes.push({
            x1: r.x1 + ux * a + px * off, z1: r.z1 + uz * a + pz * off,
            x2: r.x1 + ux * b + px * off, z2: r.z1 + uz * b + pz * off,
            len: b - a, ux, uz, w: r.w || 10, name: r.name,
            ox: r.x1 + px * off, oz: r.z1 + pz * off, oux: ux, ouz: uz,
          });
        }
      });
    });
    // 人行道（比车道更靠边）
    this.sidewalks = [];
    this.roads.forEach((r) => {
      const dx = r.x2 - r.x1, dz = r.z2 - r.z1;
      const len = Math.hypot(dx, dz);
      if (len < 40) return;
      const ux = dx / len, uz = dz / len;
      const px = -uz, pz = ux;
      const side = (r.w || 12) / 2 + 2.0;
      [-1, 1].forEach((sg) => {
        const SEG = 160;
        const nSeg = Math.max(1, Math.round(len / SEG));
        for (let si = 0; si < nSeg; si++) {
          const a = len * (si / nSeg);
          const b = len * ((si + 1) / nSeg);
          this.sidewalks.push({
            x1: r.x1 + ux * a + px * side * sg, z1: r.z1 + uz * a + pz * side * sg,
            x2: r.x1 + ux * b + px * side * sg, z2: r.z1 + uz * b + pz * side * sg,
            len: b - a, ux, uz,
          });
        }
      });
    });
  }

  _spawnVehicles() {
    const types = ['sedan', 'sedan', 'sedan', 'van', 'truck', 'moto', 'trike'];
    const n = Math.min(this.maxVehicles, Math.max(20, this.lanes.length * 2));
    // 三分之一的车辆优先分配到玩家附近（提升"街上有人气"的观感）
    const nearLanes = this.lanes.filter((L) => {
      const mx = (L.x1 + L.x2) / 2, mz = (L.z1 + L.z2) / 2;
      return Math.hypot(mx, mz) < 200;
    });
    for (let i = 0; i < n; i++) {
      const useNear = nearLanes.length && i < Math.floor(n * 0.75);
      const lane = useNear ? pick(nearLanes) : pick(this.lanes);
      const key = pick(types);
      const v = createVehicle(key);
      const [smin, smax] = v.userData.speedRange;
      const data = {
        obj: v,
        lane,
        t: (i * 0.37) % 1,                      // 错开分布，避免堆叠
        dir: Math.random() < 0.5 ? 1 : -1,      // 正向/反向
        speed: rnd(smin, smax),
        stopped: 0,
      };
      this._placeVehicle(data, 0);
      this.scene.add(v);
      this.vehicles.push(data);
    }
  }

  // 找同一条路的下一段（按起点坐标匹配）
  _nextLane(d) {
    const L = d.lane;
    const tol = 2.5;
    // 当前段终点 = 下一段起点
    const ex = L.x2, ez = L.z2;
    const cands = this.lanes.filter((o) =>
      o !== L &&
      Math.abs(o.x1 - ex) < tol && Math.abs(o.z1 - ez) < tol &&
      Math.abs(o.ux - L.ux) < 0.05 && Math.abs(o.uz - L.uz) < 0.05
    );
    return cands.length ? cands[0] : null;
  }

  _placeVehicle(d, dt) {
    const L = d.lane;
    const dist = d.t * L.len;
    const x = L.x1 + L.ux * dist;
    const z = L.z1 + L.uz * dist;
    const o = d.obj;
    o.position.set(x, 0, z);
    // 朝向（沿车道方向）
    const ang = Math.atan2(L.ux * d.dir, L.uz * d.dir);
    o.rotation.y = ang;
  }

  _spawnPeds() {
    const nearSides = this.sidewalks.filter((sw) => {
      const mx = (sw.x1 + sw.x2) / 2, mz = (sw.z1 + sw.z2) / 2;
      return Math.hypot(mx, mz) < 180;
    });
    for (let i = 0; i < this.maxPeds; i++) {
      const ped = createPedestrian();
      // 六成行人在玩家附近
      const useNear = nearSides.length && i < Math.floor(this.maxPeds * 0.82);
      const side = useNear ? pick(nearSides) : pick(this.sidewalks);
      const d = {
        obj: ped,
        side,
        t: Math.random(),
        dir: Math.random() < 0.5 ? 1 : -1,
        speed: ped.userData.speed,
        pauseTimer: 0,
      };
      this._placePed(d);
      this.scene.add(ped);
      this.peds.push(d);
    }
  }

  _placePed(d) {
    const s = d.side;
    const dist = d.t * s.len;
    const x = s.x1 + ((s.x2 - s.x1) / s.len) * dist;
    const z = s.z1 + ((s.z2 - s.z1) / s.len) * dist;
    d.obj.position.set(x, 0, z);
    const ux = (s.x2 - s.x1) / s.len, uz = (s.z2 - s.z1) / s.len;
    d.obj.rotation.y = Math.atan2(ux * d.dir, uz * d.dir);
  }

  // ── 街边设施（只建一次，静态）──
  _buildProps() {
    const group = new THREE.Group();
    group.name = 'streetProps';

    // 1) 斑马线（每个路口附近）
    const zebraMat = new THREE.MeshBasicMaterial({ color: 0xe8e4d8, transparent: true, opacity: 0.82 });
    this.roads.forEach((r) => {
      if ((r.w || 10) < 14) return;
      const dx = r.x2 - r.x1, dz = r.z2 - r.z1;
      const len = Math.hypot(dx, dz);
      const ux = dx / len, uz = dz / len;
      const px = -uz, pz = ux;
      [0.18, 0.5, 0.82].forEach((frac) => {
        const cx = r.x1 + dx * frac;
        const cz = r.z1 + dz * frac;
        for (let i = -3; i <= 3; i++) {
          const g = new THREE.PlaneGeometry(0.55, r.w * 0.82);
          g.rotateX(-Math.PI / 2);
          const m = new THREE.Mesh(g, zebraMat);
          m.position.set(cx + ux * i * 1.05, 0.15, cz + uz * i * 1.05);
          m.rotation.y = Math.atan2(ux, uz);
          group.add(m);
        }
      });
    });

    // 2) 垃圾桶 / 隔离桩 / 井盖
    this.roads.forEach((r) => {
      const dx = r.x2 - r.x1, dz = r.z2 - r.z1;
      const len = Math.hypot(dx, dz);
      if (len < 40) return;
      const ux = dx / len, uz = dz / len;
      const px = -uz, pz = ux;
      for (let t = 20; t < len - 20; t += rnd(45, 90)) {
        const s = Math.random() < 0.5 ? -1 : 1;
        const off = (r.w || 12) / 2 + 1.5;

        // 垃圾桶
        if (Math.random() < 0.3) {
          const b = new THREE.Group();
          const body = new THREE.Mesh(GEO.binBody, MAT.binGreen);
          body.position.y = 0.42;
          body.castShadow = true;
          b.add(body);
          const lid = new THREE.Mesh(GEO.binLid, MAT.metalPole);
          lid.position.y = 0.88;
          b.add(lid);
          b.position.set(r.x1 + ux * t + px * off * s, 0, r.z1 + uz * t + pz * off * s);
          group.add(b);
        }
        // 隔离桩
        if (Math.random() < 0.35) {
          const bol = new THREE.Mesh(GEO.bollard, MAT.bollard);
          bol.position.set(r.x1 + ux * t + px * (off - 0.3) * s, 0.5, r.z1 + uz * t + pz * (off - 0.3) * s);
          bol.castShadow = true;
          group.add(bol);
        }
        // 井盖
        if (Math.random() < 0.12) {
          const mh = new THREE.Mesh(GEO.manhole, MAT.manhole);
          mh.position.set(r.x1 + ux * t, 0.14, r.z1 + uz * t);
          group.add(mh);
        }
      }
    });

    // 3) 电线杆（沿主干道，带横向电线）
    this.roads.forEach((r) => {
      if ((r.w || 10) < 14) return;
      const dx = r.x2 - r.x1, dz = r.z2 - r.z1;
      const len = Math.hypot(dx, dz);
      if (len < 60) return;
      const ux = dx / len, uz = dz / len;
      const px = -uz, pz = ux;
      const off = (r.w || 12) / 2 + 2.6;
      const polePts = [];
      for (let t = 15; t < len - 15; t += 38) {
        const x = r.x1 + ux * t + px * off;
        const z = r.z1 + uz * t + pz * off;
        const pole = new THREE.Mesh(GEO.pole, MAT.metalPole);
        pole.position.set(x, 4.5, z);
        pole.castShadow = true;
        group.add(pole);
        polePts.push({ x, z });
      }
      // 电线（细线连接相邻杆）
      const lineMat = new THREE.LineBasicMaterial({ color: 0x2a2a2a, transparent: true, opacity: 0.55 });
      for (let i = 0; i < polePts.length - 1; i++) {
        for (const hy of [8.2, 8.68]) {
          const pts = [
            new THREE.Vector3(polePts[i].x, hy, polePts[i].z),
            new THREE.Vector3(
              (polePts[i].x + polePts[i + 1].x) / 2, hy - 0.7,
              (polePts[i].z + polePts[i + 1].z) / 2
            ),
            new THREE.Vector3(polePts[i + 1].x, hy, polePts[i + 1].z),
          ];
          const curve = new THREE.CatmullRomCurve3(pts);
          const geo = new THREE.BufferGeometry().setFromPoints(curve.getPoints(8));
          group.add(new THREE.Line(geo, lineMat));
        }
      }
    });

    // 4) 公交站牌（少量）
    for (let i = 0; i < 6 && this.sidewalks.length; i++) {
      const s = pick(this.sidewalks);
      const ux = (s.x2 - s.x1) / s.len, uz = (s.z2 - s.z1) / s.len;
      const t = rnd(0.2, 0.8);
      const x = s.x1 + ux * s.len * t;
      const z = s.z1 + uz * s.len * t;
      const grp = new THREE.Group();
      const roof = new THREE.Mesh(GEO.busShelter, MAT.metalPole);
      roof.position.y = 2.5;
      grp.add(roof);
      [[-1.9, 0], [1.9, 0]].forEach(([ox]) => {
        const post = new THREE.Mesh(GEO.busPost, MAT.metalPole);
        post.position.set(ox, 1.25, 0);
        grp.add(post);
      });
      // 站牌
      const signCv = document.createElement('canvas');
      signCv.width = 128; signCv.height = 192;
      const sc = signCv.getContext('2d');
      sc.fillStyle = '#1f4a68'; sc.fillRect(0, 0, 128, 192);
      sc.fillStyle = '#fff'; sc.font = 'bold 34px sans-serif';
      sc.textAlign = 'center';
      sc.fillText('镇雄', 64, 60);
      sc.font = 'bold 26px sans-serif';
      sc.fillText('BUS', 64, 100);
      sc.font = '20px sans-serif';
      sc.fillText('公交站', 64, 140);
      const signTex = new THREE.CanvasTexture(signCv);
      signTex.colorSpace = THREE.SRGBColorSpace;
      const sign = new THREE.Mesh(
        new THREE.PlaneGeometry(0.7, 1.05),
        new THREE.MeshBasicMaterial({ map: signTex, toneMapped: false })
      );
      sign.position.set(0, 1.7, 0.9);
      grp.add(sign);
      grp.position.set(x, 0, z);
      grp.rotation.y = Math.atan2(ux, uz);
      group.add(grp);
    }

    this.propsGroup = group;
    this.scene.add(group);
  }

  // ── 每帧更新 ──
  update(dt) {
    this.clock += dt;

    // 车辆：沿路段行驶，跑完一段接到同路的下一段（真正连续行驶）
    for (const d of this.vehicles) {
      const L = d.lane;
      const v = Math.max(0.8, d.speed);
      const move = (v * dt) / L.len;
      d.t += move;

      if (d.t > 1.0) {
        // 找同一条路的下一段
        const next = this._nextLane(d);
        if (next) { d.lane = next; d.t = 0; }
        else { d.t = 0; d.dir = -d.dir; }   // 没下一段就掉头
      }
      this._placeVehicle(d, dt);
    }

    // 行人（真人比例，带步行动画）
    for (const d of this.peds) {
      const s = d.side;
      // 偶尔停下（等人/看手机/打招呼）
      if (d.pauseTimer > 0) {
        d.pauseTimer -= dt;
        animateHuman(d.obj, dt, { moving: false });
        continue;
      }
      if (Math.random() < dt * 0.035) {
        d.pauseTimer = rnd(1.2, 3.6);
        continue;
      }
      animateHuman(d.obj, dt, { speed: d.speed * 0.62, moving: true });

      const move = (d.speed * dt) / s.len;
      d.t += move * d.dir;
      if (d.t > 1.02) { d.t = -0.02; d.dir = -d.dir; }
      if (d.t < -0.02) { d.t = 1.02; d.dir = -d.dir; }
      this._placePed(d);
    }
  }

  // 夜晚：车灯更亮（由外部调用）
  setNight(isNight) {
    MAT.headlight.color.setHex(isNight ? 0xfffbe8 : 0xfff6d8);
    MAT.taillight.color.setHex(isNight ? 0xff2a1a : 0xcc2a1a);
  }
}
