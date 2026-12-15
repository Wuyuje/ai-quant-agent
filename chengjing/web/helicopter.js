// ═══════════════════════════════════════════════
// 城境 · 直升机观光
//   上机 → 起飞 → 沿航线巡航 → 降落
//   高空俯瞰真实卫星图上的镇雄县城
// ═══════════════════════════════════════════════
import * as THREE from './vendor/three.module.js';

// ── 观光航线（世界坐标，y 为高度）──
export const TOURS = {
  city: {
    key: 'city',
    name: '全城巡游',
    desc: '飞一圈，看整个镇雄县城',
    duration: 75,
    price: 88,
    icon: 'city',
    // [x, y, z, 速度倍率]
    waypoints: [
      { x: 0, y: 8, z: 120, note: '登机，准备起飞' },
      { x: 0, y: 60, z: 120, note: '起飞，爬升中' },
      { x: 0, y: 180, z: 60, note: '这是中山路，县城最热闹的街' },
      { x: 120, y: 220, z: -180, note: '左侧是镇雄县人民医院' },
      { x: -60, y: 260, z: -420, note: '远处是乌峰山，县城就坐落在山脚下' },
      { x: -320, y: 240, z: -260, note: '西北方向是镇雄一中' },
      { x: -180, y: 200, z: 180, note: '下方是以勒大道' },
      { x: 180, y: 210, z: 320, note: '南边是客运站，通往昭通和昆明' },
      { x: 60, y: 150, z: 160, note: '准备降落' },
      { x: 0, y: 8, z: 120, note: '已降落' },
    ],
  },
  mountain: {
    key: 'mountain',
    name: '乌峰山专线',
    desc: '飞向山里，看云海和梯田',
    duration: 90,
    price: 128,
    icon: 'mountain',
    waypoints: [
      { x: 0, y: 8, z: 120, note: '登机' },
      { x: -100, y: 120, z: 0, note: '起飞，朝西北方向' },
      { x: -300, y: 320, z: -300, note: '远处就是乌峰山' },
      { x: -480, y: 520, z: -550, note: '这是乌峰山主峰，海拔 2000 多米' },
      { x: -620, y: 600, z: -720, note: '山下是梯田，一层一层的' },
      { x: -400, y: 480, z: -420, note: '回程，看县城的全貌' },
      { x: -120, y: 220, z: -100, note: '县城就在下面' },
      { x: 0, y: 8, z: 120, note: '已降落' },
    ],
  },
  river: {
    key: 'river',
    name: '赤水河航线',
    desc: '沿着河谷飞，看水从哪里来',
    duration: 80,
    price: 108,
    icon: 'river',
    waypoints: [
      { x: 0, y: 8, z: 120, note: '登机' },
      { x: -200, y: 100, z: -100, note: '起飞' },
      { x: -420, y: 180, z: -260, note: '下面是镇雄河' },
      { x: -620, y: 200, z: -300, note: '这条河往下流就是赤水河' },
      { x: -500, y: 240, z: -140, note: '赤水河发源于镇雄' },
      { x: -200, y: 200, z: 60, note: '河谷两岸都是城镇' },
      { x: 100, y: 150, z: 180, note: '准备降落' },
      { x: 0, y: 8, z: 120, note: '已降落' },
    ],
  },
  night: {
    key: 'night',
    name: '夜景航线',
    desc: '晚上飞，看万家灯火',
    duration: 70,
    price: 118,
    icon: 'night',
    onlyNight: true,
    waypoints: [
      { x: 0, y: 8, z: 120, note: '登机' },
      { x: 40, y: 140, z: 80, note: '起飞，下面是中山路的灯' },
      { x: 160, y: 200, z: -60, note: '整条街都亮着' },
      { x: 100, y: 240, z: -280, note: '县医院方向灯火通明' },
      { x: -180, y: 240, z: -320, note: '远山只有零星几盏灯' },
      { x: -260, y: 180, z: -60, note: '回望县城，一片灯火' },
      { x: 0, y: 8, z: 120, note: '已降落' },
    ],
  },
};

// ── 观光状态 ──
export const TOUR_STATE = {
  IDLE: 'idle',
  BOARDING: 'boarding',
  FLYING: 'flying',
  DONE: 'done',
};

export class Helicopter {
  constructor(opts) {
    this.scene = opts.scene;
    this.camera = opts.camera;
    this.playerRoot = opts.playerRoot;
    this.sound = opts.sound;
    this.onState = opts.onState || (() => {});
    this.onNote = opts.onNote || (() => {});
    this.onFinish = opts.onFinish || (() => {});

    this.state = TOUR_STATE.IDLE;
    this.tour = null;
    this.heli = null;
    this.progress = 0;
    this.savedCam = null;
  }

  // 直升机模型
  _createHeli() {
    const g = new THREE.Group();

    // 机身
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x2a3a4a, roughness: 0.45, metalness: 0.45,
    });
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(1.5, 4.2, 6, 12), bodyMat);
    body.rotation.z = Math.PI / 2;
    body.position.y = 2.2;
    body.castShadow = true;
    g.add(body);

    // 驾驶舱玻璃
    const glass = new THREE.Mesh(
      new THREE.SphereGeometry(1.46, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.62),
      new THREE.MeshStandardMaterial({
        color: 0x8ab0c8, roughness: 0.1, metalness: 0.6, transparent: true, opacity: 0.62,
      })
    );
    glass.position.set(1.5, 2.4, 0);
    glass.rotation.z = -0.3;
    g.add(glass);

    // 尾梁
    const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.42, 4.4, 8), bodyMat);
    tail.rotation.z = Math.PI / 2;
    tail.position.set(-4.2, 2.3, 0);
    tail.castShadow = true;
    g.add(tail);

    // 尾桨
    const tailRotor = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, 0.06, 2.2),
      new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.8 })
    );
    tailRotor.position.set(-6.3, 2.5, 0);
    tailRotor.name = 'tailRotor';
    g.add(tailRotor);

    // 主旋翼
    const rotorGroup = new THREE.Group();
    rotorGroup.position.y = 4.1;
    rotorGroup.name = 'rotor';
    for (let i = 0; i < 4; i++) {
      const blade = new THREE.Mesh(
        new THREE.BoxGeometry(0.24, 0.05, 7.2),
        new THREE.MeshStandardMaterial({ color: 0x22262b, roughness: 0.75 })
      );
      blade.rotation.y = (i / 4) * Math.PI * 2;
      blade.position.z = 3.6;
      rotorGroup.add(blade);
    }
    g.add(rotorGroup);

    // 旋翼轴
    const mast = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.16, 1.1, 8),
      new THREE.MeshStandardMaterial({ color: 0x3a3f44, roughness: 0.6, metalness: 0.5 })
    );
    mast.position.y = 3.55;
    g.add(mast);

    // 起落架
    const gearMat = new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: 0.9 });
    [-1.1, 1.1].forEach((x) => {
      const skid = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 3.6, 6), gearMat);
      skid.rotation.x = Math.PI / 2;
      skid.position.set(x, 0.5, 0);
      g.add(skid);
    });
    [[-1.1, 0], [1.1, 0]].forEach(([x]) => {
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.4, 6), gearMat);
      strut.position.set(x, 1.2, 0);
      g.add(strut);
    });

    return g;
  }

  // 开始观光
  start(tourKey) {
    const tour = TOURS[tourKey];
    if (!tour) return { ok: false, error: '航线不存在' };

    // 夜间航线检查
    if (tour.onlyNight) {
      const h = new Date().getHours();
      if (h < 18 && h > 6) {
        return { ok: false, error: '夜景航线需在晚上 18:00 后起飞' };
      }
    }

    // 保存原相机状态
    this.savedCam = {
      pos: this.camera.position.clone(),
      fov: this.camera.fov,
      wasMode: window.__CR?.STATE?.camMode,
    };

    this.tour = tour;
    this.progress = 0;
    this.state = TOUR_STATE.BOARDING;

    // 创建直升机
    this.heli = this._createHeli();
    const start = tour.waypoints[0];
    this.heli.position.set(start.x, start.y, start.z);
    this.scene.add(this.heli);

    // 播放旋翼声
    if (this.sound && this.sound.enabled) this._startRotorSound();

    this.onState(this.state, tour);
    this.onNote('登机中…');

    // 1.5 秒后起飞
    setTimeout(() => {
      this.state = TOUR_STATE.FLYING;
      this.onState(this.state, tour);
      this._segIndex = 0;
      this._segT = 0;
    }, 1500);

    return { ok: true, tour };
  }

  _startRotorSound() {
    if (!this.sound || !this.sound.ctx) return;
    const ctx = this.sound.ctx;
    // 低频旋翼声
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = 34;
    const filt = ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.value = 180;
    const g = ctx.createGain();
    g.gain.value = 0.001;
    g.gain.linearRampToValueAtTime(0.05, ctx.currentTime + 2);
    osc.connect(filt).connect(g).connect(this.sound.master);
    osc.start();
    this._rotorOsc = osc;
    this._rotorGain = g;
  }

  _stopRotorSound() {
    if (this._rotorOsc) {
      try {
        this._rotorGain.gain.exponentialRampToValueAtTime(0.001, this.sound.ctx.currentTime + 0.5);
        this._rotorOsc.stop(this.sound.ctx.currentTime + 0.6);
      } catch (e) {}
      this._rotorOsc = null;
    }
  }

  update(dt) {
    if (this.state !== TOUR_STATE.FLYING || !this.heli || !this.tour) return;

    const wps = this.tour.waypoints;
    const i = this._segIndex;
    if (i >= wps.length - 1) {
      this._finish();
      return;
    }

    const a = wps[i];
    const b = wps[i + 1];
    const dist = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    // 速度：按每段距离算，保证总时长接近设定值
    const totalDist = this._totalDistance(wps);
    const speed = (totalDist / this.tour.duration) * 2.2;   // m/s（含加速系数）

    this._segT += (speed * dt) / Math.max(1, dist);

    if (this._segT >= 1) {
      this._segT = 0;
      this._segIndex++;
      if (b.note) this.onNote(b.note);
      this.progress = this._segIndex / (wps.length - 1);
      this.onState(this.state, this.tour, this.progress);
      if (this._segIndex >= wps.length - 1) {
        this._finish();
        return;
      }
      return;
    }

    // 平滑插值（smoothstep）
    const t = this._segT;
    const st = t * t * (3 - 2 * t);
    const px = a.x + (b.x - a.x) * st;
    const py = a.y + (b.y - a.y) * st;
    const pz = a.z + (b.z - a.z) * st;

    this.heli.position.set(px, py, pz);

    // 朝向飞行方向
    const dx = b.x - a.x, dz = b.z - a.z;
    if (Math.hypot(dx, dz) > 1) {
      const targetRot = Math.atan2(dx, dz);
      this.heli.rotation.y += (targetRot - this.heli.rotation.y) * Math.min(1, dt * 3);
    }
    // 机身倾斜（转弯感）
    this.heli.rotation.z = Math.sin(Date.now() / 3000) * 0.04;

    // 旋翼旋转
    const rotor = this.heli.getObjectByName('rotor');
    if (rotor) rotor.rotation.y += dt * 28;
    const tailRotor = this.heli.getObjectByName('tailRotor');
    if (tailRotor) tailRotor.rotation.x += dt * 42;

    // 相机跟随（外侧视角）
    const camOffset = new THREE.Vector3(-28, 14, -34);
    camOffset.applyAxisAngle(new THREE.Vector3(0, 1, 0), this.heli.rotation.y);
    const camTarget = this.heli.position.clone().add(camOffset);
    this.camera.position.lerp(camTarget, Math.min(1, dt * 3.2));
    this.camera.lookAt(this.heli.position.x, this.heli.position.y + 1, this.heli.position.z);
    this.camera.fov += (68 - this.camera.fov) * Math.min(1, dt * 2);
    this.camera.updateProjectionMatrix();

    this.progress = (i + st) / (wps.length - 1);
    this.onState(this.state, this.tour, this.progress);
  }

  _totalDistance(wps) {
    let d = 0;
    for (let i = 0; i < wps.length - 1; i++) {
      d += Math.hypot(wps[i + 1].x - wps[i].x, wps[i + 1].y - wps[i].y, wps[i + 1].z - wps[i].z);
    }
    return d;
  }

  _finish() {
    this.state = TOUR_STATE.DONE;
    this.onState(this.state, this.tour, 1);
    this.onNote('已完成观光，正在降落');
    if (this.sound && this.sound.enabled) this._stopRotorSound();

    setTimeout(() => {
      if (this.heli) {
        this.scene.remove(this.heli);
        this.heli.traverse((o) => {
          if (o.geometry) o.geometry.dispose();
          if (o.material) o.material.dispose();
        });
        this.heli = null;
      }
      // 恢复相机
      if (this.savedCam) {
        this.camera.fov = this.savedCam.fov;
        this.camera.updateProjectionMatrix();
        if (window.__CR?.STATE) {
          window.__CR.STATE.camMode = this.savedCam.wasMode || 'third';
        }
      }
      this.onFinish(this.tour);
      this.state = TOUR_STATE.IDLE;
      this.tour = null;
    }, 2500);
  }

  cancel() {
    if (this.state === TOUR_STATE.IDLE) return;
    this._stopRotorSound();
    if (this.heli) {
      this.scene.remove(this.heli);
      this.heli = null;
    }
    if (this.savedCam) {
      this.camera.fov = this.savedCam.fov;
      this.camera.updateProjectionMatrix();
      if (window.__CR?.STATE) {
        window.__CR.STATE.camMode = this.savedCam.wasMode || 'third';
      }
    }
    this.state = TOUR_STATE.IDLE;
    this.tour = null;
    this.onState(this.state, null);
  }
}
