// ═══════════════════════════════════════════════
// 城境 · 地址系统
//   ① 地址解析：3D 坐标 → 真实街道门牌 + 地标描述
//   ② 地图选点：在城市地图上点选收货点
//   ③ 地址簿：保存常用地址（家 / 公司 / 学校）
// ═══════════════════════════════════════════════
import * as THREE from './vendor/three.module.js';

const STORAGE_KEY = 'cr_addressbook_v1';

// ─────────────────────────────────────────────
// ① 地址解析
// ─────────────────────────────────────────────
export function resolveAddress(pos, ctx) {
  const { roadSegments, landmarks } = ctx;

  // 最近街道
  let bestRoad = null, bestDist = 1e9;
  for (const seg of roadSegments) {
    const dx = seg.x2 - seg.x1, dz = seg.z2 - seg.z1;
    const len2 = dx * dx + dz * dz;
    let t = ((pos.x - seg.x1) * dx + (pos.z - seg.z1) * dz) / (len2 || 1);
    t = Math.max(0, Math.min(1, t));
    const px = seg.x1 + dx * t, pz = seg.z1 + dz * t;
    const d = Math.hypot(pos.x - px, pos.z - pz);
    if (d < bestDist) { bestDist = d; bestRoad = seg; }
  }

  const roadName = bestRoad ? bestRoad.name : '中山路';
  let houseNo = 1;
  if (bestRoad) {
    const segLen = Math.hypot(bestRoad.x2 - bestRoad.x1, bestRoad.z2 - bestRoad.z1) || 1;
    const t = Math.max(0, Math.min(1,
      ((pos.x - bestRoad.x1) * (bestRoad.x2 - bestRoad.x1) +
       (pos.z - bestRoad.z1) * (bestRoad.z2 - bestRoad.z1)) / (segLen * segLen)));
    houseNo = Math.max(1, Math.round(t * 260));
  }

  // 最近地标（用于描述方位）
  let landmark = null, ldist = 1e9;
  for (const lm of landmarks) {
    const d = Math.hypot(pos.x - lm.x, pos.z - lm.z);
    if (d < ldist) { ldist = d; landmark = lm; }
  }

  // 方位词
  let bearing = '';
  if (landmark && ldist < 400) {
    const dx = pos.x - landmark.x;
    const dz = pos.z - landmark.z;
    const dirs = ['北', '东北', '东', '东南', '南', '西南', '西', '西北'];
    const ang = Math.atan2(dx, -dz);          // 以正北为 0
    const idx = Math.round(((ang * 180 / Math.PI) + 360) % 360 / 45) % 8;
    bearing = dirs[idx];
  }

  const detail = bestDist < 25
    ? `${roadName} ${houseNo} 号`
    : landmark && ldist < 200
      ? `${landmark.name}${bearing ? bearing + '侧' : ''} ${Math.round(ldist)}米`
      : bestDist < 120
        ? `${roadName} ${houseNo} 号附近 ${Math.round(bestDist)}米`
        : `${roadName} ${houseNo} 号一带`;

  return {
    label: roadName,
    detail,
    full: `镇雄县乌峰镇${roadName}${houseNo}号`,
    landmark: landmark ? landmark.name : null,
    landmarkDist: landmark ? Math.round(ldist) : null,
    roadDist: Math.round(bestDist),
    coords: { x: +pos.x.toFixed(0), z: +pos.z.toFixed(0) },
  };
}

// ─────────────────────────────────────────────
// ② 地图选点
// ─────────────────────────────────────────────
export class MapPicker {
  constructor(opts) {
    this.ctx = opts;              // { scene, camera, canvas, renderer, getPlayerPos }
    this.active = false;
    this.pin = null;              // 3D 标记
    this.onPick = null;
    this._raycaster = new THREE.Raycaster();
    this._mouse = new THREE.Vector2();
    this._bind();
  }

  _bind() {
    // 用 pointerdown + pointerup 组合，避免与相机拖动冲突
    this._downPos = null;
    this._onDown = (e) => {
      if (!this.active) return;
      this._downPos = { x: e.clientX, y: e.clientY };
    };
    this._onUp = (e) => {
      if (!this.active || !this._downPos) return;
      const dx = e.clientX - this._downPos.x;
      const dy = e.clientY - this._downPos.y;
      this._downPos = null;
      // 拖动超过 8px 视为旋转视角，不选点
      if (Math.hypot(dx, dy) > 8) return;
      this._pick(e);
    };
    this._onMove = (e) => {
      if (!this.active || !this.pin) return;
      this._hover(e);
    };
  }

  start(onPick) {
    this.active = true;
    this.onPick = onPick;
    const c = this.ctx.canvas;
    // 捕获阶段监听，先于相机控制器
    c.addEventListener('pointerdown', this._onDown, true);
    c.addEventListener('pointerup', this._onUp, true);
    c.addEventListener('pointermove', this._onMove, true);
    c.style.cursor = 'crosshair';
    this._showHint(true);
  }

  stop() {
    this.active = false;
    const c = this.ctx.canvas;
    c.removeEventListener('pointerdown', this._onDown, true);
    c.removeEventListener('pointerup', this._onUp, true);
    c.removeEventListener('pointermove', this._onMove, true);
    c.style.cursor = '';
    this._downPos = null;
    this._clearPin();
    this._showHint(false);
  }

  _pick(e) {
    const hit = this._raycast(e);
    if (!hit) return;
    this._placePin(hit);
    if (this.onPick) {
      this.onPick(hit, resolveAddress(hit, {
        roadSegments: this.ctx.roadSegments,
        landmarks: this.ctx.landmarks,
      }));
    }
  }

  _hover(e) {
    const hit = this._raycast(e);
    if (hit && this.pin) {
      this.pin.position.set(hit.x, 0.5, hit.z);
    }
  }

  _raycast(e) {
    const c = this.ctx.canvas;
    const rect = c.getBoundingClientRect();
    this._mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this._mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

    this._raycaster.setFromCamera(this._mouse, this.ctx.camera);

    // 与地面平面 y=0 求交
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const point = new THREE.Vector3();
    const hit = this._raycaster.ray.intersectPlane(plane, point);
    if (!hit) return null;

    // 限制在城区范围内
    const R = this.ctx.cityRadius || 620;
    const d = Math.hypot(hit.x, hit.z);
    if (d > R) {
      const s = R / d;
      hit.x *= s;
      hit.z *= s;
    }
    return hit.clone();
  }

  _placePin(pos) {
    this._clearPin();
    const g = new THREE.Group();

    // 光柱
    const pillar = new THREE.Mesh(
      new THREE.CylinderGeometry(1.2, 1.2, 12, 12, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0xd9563a, transparent: true, opacity: 0.32,
        depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
      })
    );
    pillar.position.y = 6;
    g.add(pillar);

    // 圆环
    const ringGeo = new THREE.RingGeometry(1.6, 2.2, 24);
    ringGeo.rotateX(-Math.PI / 2);
    const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({
      color: 0xd9563a, transparent: true, opacity: 0.75,
      depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    }));
    ring.position.y = 0.2;
    g.add(ring);

    // 顶部标记
    const cone = new THREE.Mesh(
      new THREE.ConeGeometry(0.8, 1.6, 6),
      new THREE.MeshBasicMaterial({ color: 0xd9563a, toneMapped: false })
    );
    cone.rotation.x = Math.PI;
    cone.position.y = 12;
    g.add(cone);

    g.position.set(pos.x, 0, pos.z);
    this.ctx.scene.add(g);
    this.pin = g;
  }

  _clearPin() {
    if (this.pin) {
      this.ctx.scene.remove(this.pin);
      this.pin.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) o.material.dispose();
      });
      this.pin = null;
    }
  }

  _showHint(show) {
    let el = document.getElementById('map-pick-hint');
    if (!show) { if (el) el.remove(); return; }
    if (el) return;
    el = document.createElement('div');
    el.id = 'map-pick-hint';
    el.className = 'map-pick-hint';
    el.innerHTML = `
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7">
        <path d="M12 2a7 7 0 0 0-7 7c0 5 7 13 7 13s7-8 7-13a7 7 0 0 0-7-7zm0 9.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5z"/>
      </svg>
      <span>点击地面选择收货位置</span>
      <button id="map-pick-cancel">取消</button>
    `;
    document.body.appendChild(el);
    document.getElementById('map-pick-cancel').addEventListener('click', () => {
      this.stop();
      if (this.onCancel) this.onCancel();
    });
  }
}

// ─────────────────────────────────────────────
// ③ 地址簿
// ─────────────────────────────────────────────
export class AddressBook {
  constructor() {
    this.items = this._load();
  }

  _load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch (e) { return []; }
  }

  _save() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(this.items)); } catch (e) {}
  }

  list() { return this.items.slice(); }

  add(entry) {
    // entry: { tag, label, detail, full, x, z }
    if (this.items.length >= 8) throw new Error('最多保存 8 个地址');
    const id = 'a_' + Date.now().toString(36);
    const item = { id, ...entry, createdAt: Date.now() };
    this.items.unshift(item);
    this._save();
    return item;
  }

  remove(id) {
    this.items = this.items.filter((i) => i.id !== id);
    this._save();
  }

  rename(id, tag) {
    const it = this.items.find((i) => i.id === id);
    if (it) { it.tag = tag; this._save(); }
  }

  has(x, z) {
    return this.items.some((i) => Math.abs(i.x - x) < 20 && Math.abs(i.z - z) < 20);
  }
}
