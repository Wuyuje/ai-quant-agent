// ═══════════════════════════════════════════════
// 城境 · 镇雄 — 3D 主程序 (Three.js ES Module)
// ═══════════════════════════════════════════════
import * as THREE from './vendor/three.module.js';
import { OrbitControls } from './vendor/addons/OrbitControls.js';
import * as BufferGeometryUtils from './vendor/utils/BufferGeometryUtils.js';
import { StreetLife } from './street-life.js';
import { SoundEngine, DialogueSystem, StreetLifeAudio, ShopCaller } from './audio-dialogue.js';
import { createHuman, animateHuman } from './human.js';
import { OrderSystem, Navigator, ORDER_STATUS } from './order-system.js';
import { NavigatorUI } from './nav-ui.js';
import { RealTimeWeather, WMO_CODES } from './realtime-weather.js';
import { Account } from './account.js';
import { PaymentUI } from './payment-ui.js';
import { ChatUI } from './chat-ui.js';
import { TaxiSystem } from './taxi-system.js';
import { TaxiUI } from './taxi-ui.js';
import { resolveAddress, MapPicker, AddressBook } from './address.js';
import { AdBoards } from './ad-boards.js';
import { RealBuildings } from './real-buildings.js';
import { Helicopter } from './helicopter.js';
import { HeliUI } from './heli-ui.js';
import { ProgressSystem } from './progress.js';
import { ProgressUI } from './progress-ui.js';
import CITY from './city-data.js';

const $ = (s) => document.querySelector(s);
const RM = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// ── 全局状态 ──
const STATE = {
  player: null,
  balance: 1000,
  todayIncome: 0,
  orderCount: 0,
  orders: [],
  ownedLands: new Set(),
  nearShop: null,
  camMode: 'third',
  keys: {},
  running: false,
  jobsDone: 0,
  hour: 9,          // 游戏内时钟
  gameDay: 1,
  raining: false,
  useRealTime: true,     // true=跟随真实时间(Asia/Shanghai)，false=游戏加速
};

let streetLife = null;
let sound = null;
let dialogue = null;
let lifeAudio = null;
let shopCaller = null;
let orderSystem = null;
let navigatorSys = null;
let navUI = null;
let routeLine = null;
let rtWeather = null;
let account = null;
let clockUITimer = null;
let paymentUI = null;
let chatUI = null;
let taxiSystem = null;
let taxiUI = null;
let mapPicker = null;
let addressBook = null;
let adBoards = null;
let realBuildings = null;
let helicopter = null;
let heliUI = null;
let progressSys = null;
let progressUI = null;
let API_BASE = '';

// 弹窗状态（必须在任何函数引用前声明，否则主循环里会触发 TDZ 错误）
let modalOpen = false;
// 虚拟摇杆输入（同上）
const stickVec = { x: 0, y: 0 };

// ── 场景基础 ──
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  powerPreference: 'high-performance',
});
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();

// 程序化环境贴图：黄昏天光（给金属/玻璃材质反射）
function buildEnvMap() {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const grad = new THREE.Mesh(
    new THREE.SphereGeometry(50, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      uniforms: {
        top: { value: new THREE.Color(0x5d7d8f) },
        mid: { value: new THREE.Color(0xc3cfc8) },
        bot: { value: new THREE.Color(0xd9b58c) },
      },
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'varying vec3 vP; uniform vec3 top,mid,bot; void main(){ float h = normalize(vP).y; vec3 c = h>0.0 ? mix(mid,top,pow(h,0.8)) : mix(mid,bot,clamp(-h*2.0,0.0,1.0)); gl_FragColor=vec4(c,1.0); }',
    })
  );
  envScene.add(grad);
  const tex = pmrem.fromScene(envScene, 0.04).texture;
  pmrem.dispose();
  return tex;
}
const ENV = buildEnvMap();
scene.environment = ENV;

// 云南山城：黄昏偏冷的雾
const FOG_COLOR = 0xb3c0bb;
scene.fog = new THREE.Fog(FOG_COLOR, 420, 1500);
scene.background = new THREE.Color(FOG_COLOR);
scene.background = scene.background.clone();

// ── 相机 ──
const camera = new THREE.PerspectiveCamera(52, window.innerWidth / window.innerHeight, 0.5, 2400);
camera.position.set(40, 130, 220);

// ── 灯光：黄昏 + 阴雨前的漫射 ──
const hemi = new THREE.HemisphereLight(0xd7e3df, 0x4f5a52, 1.25);
scene.add(hemi);

const sun = new THREE.DirectionalLight(0xffe0bb, 2.0);
sun.position.set(-180, 260, -120);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 700;
const S = 95;
sun.shadow.camera.left = -S;
sun.shadow.camera.right = S;
sun.shadow.camera.top = S;
sun.shadow.camera.bottom = -S;
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.6;
scene.add(sun);
scene.add(sun.target);
// 太阳跟随玩家，保证阴影贴图始终覆盖玩家周围
sun.target.position.set(0, 0, 0);

const fill = new THREE.DirectionalLight(0x9fc2d6, 0.62);
fill.position.set(160, 120, 200);
scene.add(fill);

// ── 调色工具 ──
const C = (hex) => new THREE.Color(hex);
const rnd = (a, b) => a + Math.random() * (b - a);
const rndi = (a, b) => Math.floor(rnd(a, b + 1));
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

// 简单确定性伪随机（保证每次生成的城一致）
let seed = 20261214;
function srnd() {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  return seed / 0x7fffffff;
}
function sr(a, b) { return a + srnd() * (b - a); }
function sri(a, b) { return Math.floor(sr(a, b + 1)); }
function spick(arr) { return arr[Math.floor(srnd() * arr.length)]; }

// ═══════════════════════════════════════════════
// 地形：山间盆地
// ═══════════════════════════════════════════════
const CITY_R = 620;   // 城区半径（米）

// ═══════════════════════════════════════════════
// 真实卫星地面（镇雄县城 ESRI World Imagery zoom18）
//   图幅范围：西104.860382 东104.874115 北27.441259 南27.429071
//   图幅尺寸：1357m x 1347m，县城中心在图内像素 (1383,1525)/2560
// ═══════════════════════════════════════════════
const SATELLITE = {
  url: 'satellite/town_zhenxiong.jpg',
  widthM: 1628,      // 图幅实际宽度（米）
  heightM: 1617,     // 图幅实际高度（米）
  // 县城中心(0,0) 在图幅中的像素位置（3072 基准）
  centerPx: { x: 1639, y: 1781 },
  imageSize: 3072,
};

// 县城中心高精度层（zoom19，407m×404m，覆盖玩家主要活动区）
const HIRES = {
  url: 'satellite/hires/town_hires_stylized.jpg',
  widthM: 477,
  heightM: 477,
  // 从 zoom18 底图中心裁出，因此图心 = 县城中心 = 世界原点
  offsetX: 0,
  offsetZ: 0,
};

let satelliteReady = false;
function buildSatelliteGround() {
  return new Promise((resolve) => {
    const pxToM = SATELLITE.widthM / SATELLITE.imageSize;
    const offX = (SATELLITE.imageSize / 2 - SATELLITE.centerPx.x) * pxToM;
    const offZ = (SATELLITE.centerPx.y - SATELLITE.imageSize / 2) * pxToM;

    // 统一创建一个地面 mesh，纹理可替换
    const geo = new THREE.PlaneGeometry(SATELLITE.widthM, SATELLITE.heightM);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshStandardMaterial({
      emissive: 0xffffff,
      emissiveIntensity: 0.86,
      color: 0x141414,
      roughness: 1,
      metalness: 0,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(offX, 0.02, offZ);
    mesh.receiveShadow = true;
    mesh.userData.keepSeparate = true;
    mesh.name = 'satelliteGround';
    scene.add(mesh);

    const applyTex = (tex) => {
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.generateMipmaps = true;
      tex.needsUpdate = true;
      mat.map = tex;
      mat.emissiveMap = tex;
      mat.needsUpdate = true;
    };

    const loader = new THREE.TextureLoader();
    loader.crossOrigin = 'anonymous';

    // ① 先加载 512 模糊层（83KB，秒出）
    loader.load('satellite/town_512.jpg', (lowTex) => {
      applyTex(lowTex);
      satelliteReady = true;
      console.log('[CityRealm] 卫星地面（快速层）已就位 83KB');
      resolve(true);   // 立即让 main 继续，游戏能玩

      // ② 后台加载高清层，替换掉
      loader.load(SATELLITE.url, (hiTex) => {
        applyTex(hiTex);
        console.log('[CityRealm] 卫星地面（高清层 2.3MB）已升级');

        // ③ 中心高精度层
        loader.load(HIRES.url, (htex) => {
          htex.colorSpace = THREE.SRGBColorSpace;
          htex.anisotropy = renderer.capabilities.getMaxAnisotropy();
          htex.minFilter = THREE.LinearMipmapLinearFilter;
          htex.magFilter = THREE.LinearFilter;
          htex.generateMipmaps = true;
          const hgeo = new THREE.PlaneGeometry(HIRES.widthM, HIRES.heightM);
          hgeo.rotateX(-Math.PI / 2);
          const hmat = new THREE.MeshStandardMaterial({
            map: htex, emissiveMap: htex, emissive: 0xffffff,
            emissiveIntensity: 0.86, color: 0x141414, roughness: 1, metalness: 0,
          });
          const hmesh = new THREE.Mesh(hgeo, hmat);
          hmesh.position.set(HIRES.offsetX, 0.035, HIRES.offsetZ);
          hmesh.receiveShadow = true;
          hmesh.userData.keepSeparate = true;
          hmesh.name = 'satelliteHires';
          scene.add(hmesh);
          console.log('[CityRealm] 高精度中心层已就位');
        }, undefined, () => {});
      }, undefined, () => {
        console.warn('[CityRealm] 高清层加载失败，保留快速层');
      });
    }, undefined, (err) => {
      // 快速层也失败 → 用程序地形兜底
      console.warn('[CityRealm] 卫星图加载失败，使用程序地形');
      resolve(false);
    });
  });
}

function buildTerrain() {
  const seg = 128;
  const size = 2600;
  const geo = new THREE.PlaneGeometry(size, size, seg, seg);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const cLow = C(0x7c8d74), cHigh = C(0x5c6b5e), cRoad = C(0x8b8a7c), cWater = C(0x3a5a64);

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const d = Math.hypot(x, z);
    let h = 0;
    // 盆地：中心平，边缘起山
    if (d > CITY_R) {
      const t = Math.min((d - CITY_R) / 620, 1);
      h = Math.pow(t, 1.9) * 230;
      // 山脊起伏
      h += Math.sin(x * 0.006) * Math.cos(z * 0.0051) * 42 * t;
      h += Math.sin(x * 0.0131 + 1.3) * 16 * t;
      h += Math.sin(z * 0.0093 + 0.7) * 13 * t;
    }
    // 城区微小起伏
    h += Math.sin(x * 0.004) * 1.4 + Math.cos(z * 0.0045) * 1.2;
    pos.setY(i, h);

    const c = new THREE.Color();
    if (h > 6) {
      c.copy(cLow).lerp(cHigh, Math.min(h / 220, 1));
      // 山林深色
      c.lerp(C(0x3f5244), Math.min(h / 200, 0.7));
    } else {
      // 城区平地：卫星图会盖在上面，这里用接近卫星图的深色兜底
      const inSat = Math.abs(x) < SATELLITE.widthM / 2 + 30 && Math.abs(z) < SATELLITE.heightM / 2 + 30;
      c.copy(inSat ? C(0x5d5a52) : cRoad);
    }
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.96, metalness: 0,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  scene.add(mesh);

  // 远处更难看的边缘：加一圈山体剪影
  const ringGeo = new THREE.RingGeometry(1250, 1450, 64, 1);
  ringGeo.rotateX(-Math.PI / 2);
  const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0x83938d }));
  ring.position.y = 60;
  scene.add(ring);
}

// 建筑底部接触阴影（径向渐变，共享一张）
let _aoTex = null;
function getAOTexture() {
  if (_aoTex) return _aoTex;
  const SZ = 128;
  const cv = document.createElement('canvas');
  cv.width = cv.height = SZ;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(SZ, SZ);
  // 计算到边缘的最小距离 → 边缘最暗、中心透明（建筑底座接触暗带）
  const inset = 26;      // 暗带宽度（像素）
  for (let y = 0; y < SZ; y++) {
    for (let x = 0; x < SZ; x++) {
      const dx = Math.min(x, SZ - 1 - x);
      const dy = Math.min(y, SZ - 1 - y);
      const d = Math.min(dx, dy);
      let a = 0;
      if (d < inset) a = 1 - d / inset;      // 0..1，边缘=1
      a = Math.pow(a, 1.6) * 0.92;            // 曲线衰减，边缘更黑
      const i = (y * SZ + x) * 4;
      img.data[i] = 0; img.data[i+1] = 0; img.data[i+2] = 0;
      img.data[i+3] = Math.round(a * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  _aoTex = new THREE.CanvasTexture(cv);
  return _aoTex;
}

// 程序化铺装砖纹理
function makePlazaTexture() {
  const cv = document.createElement('canvas');
  cv.width = 256; cv.height = 256;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#b0aa9c';
  ctx.fillRect(0, 0, 256, 256);
  // 砖块格
  const bw = 64, bh = 32;
  for (let row = 0; row < 8; row++) {
    const offset = (row % 2) * (bw / 2);
    for (let col = -1; col < 5; col++) {
      const x = col * bw + offset, y = row * bh;
      const shade = 172 + Math.floor(Math.random() * 22);
      ctx.fillStyle = `rgb(${shade},${shade - 6},${shade - 18})`;
      ctx.fillRect(x + 1.5, y + 1.5, bw - 3, bh - 3);
    }
  }
  // 缝隙与噪点
  ctx.strokeStyle = 'rgba(90,86,78,.45)';
  ctx.lineWidth = 1.5;
  for (let row = 0; row <= 8; row++) {
    ctx.beginPath(); ctx.moveTo(0, row * bh); ctx.lineTo(256, row * bh); ctx.stroke();
  }
  for (let i = 0; i < 900; i++) {
    ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,.05)' : 'rgba(0,0,0,.06)';
    ctx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 1.2);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// 程序化柏油纹理（无外部图片依赖）
function makeAsphaltTexture() {
  const cv = document.createElement('canvas');
  cv.width = 256; cv.height = 256;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#6e6b64';
  ctx.fillRect(0, 0, 256, 256);
  // 噪点斑驳（提高对比，肉眼可见）
  for (let i = 0; i < 9000; i++) {
    const x = Math.random() * 256, y = Math.random() * 256;
    const v = Math.random();
    ctx.fillStyle = v > 0.5 ? 'rgba(255,255,255,.12)' : 'rgba(0,0,0,.18)';
    ctx.fillRect(x, y, 2.2, 2.2);
  }
  // 碎石块
  for (let i = 0; i < 220; i++) {
    const x = Math.random() * 256, y = Math.random() * 256, r = 1 + Math.random() * 2.2;
    ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,.14)' : 'rgba(0,0,0,.22)';
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
  // 细裂纹
  ctx.strokeStyle = 'rgba(0,0,0,.1)';
  ctx.lineWidth = 0.7;
  for (let i = 0; i < 16; i++) {
    ctx.beginPath();
    let x = Math.random() * 256, y = Math.random() * 256;
    ctx.moveTo(x, y);
    for (let k = 0; k < 5; k++) {
      x += (Math.random() - 0.5) * 34;
      y += (Math.random() - 0.5) * 34;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ═══════════════════════════════════════════════
// 道路网
// ═══════════════════════════════════════════════
const roadMeshes = [];
const roadSegments = [];

function buildRoads() {
  const group = new THREE.Group();
  // 卫星图模式下不铺程序路面（真实道路已在卫星影像里）
  const USE_SATELLITE_ROADS = true;
  const asphalt = new THREE.MeshStandardMaterial({ color: 0x8a8880, roughness: 0.92, map: makeAsphaltTexture() });
  const curb = new THREE.MeshStandardMaterial({ color: 0x8d8b80, roughness: 0.9 });
  const lineMat = new THREE.MeshBasicMaterial({ color: 0xd8d2b8 });

  CITY.roads.forEach((road) => {
    for (let i = 0; i < road.points.length - 1; i++) {
      const [x1, z1] = road.points[i];
      const [x2, z2] = road.points[i + 1];
      const dx = x2 - x1, dz = z2 - z1;
      const len = Math.hypot(dx, dz);
      const ang = Math.atan2(dx, dz);
      const w = road.width;

      // 路面（按长度设置纹理重复，避免拉伸）
      const g = new THREE.PlaneGeometry(w, len + w);
      g.rotateX(-Math.PI / 2);
      const uv = g.attributes.uv;
      for (let k = 0; k < uv.count; k++) {
        uv.setXY(k, uv.getX(k) * (w / 8), uv.getY(k) * (len / 8));
      }
      if (!USE_SATELLITE_ROADS) {
        const m = new THREE.Mesh(g, asphalt);
        m.position.set((x1 + x2) / 2, 0.12, (z1 + z2) / 2);
        m.rotation.y = ang;
        m.receiveShadow = true;
        group.add(m);
        roadMeshes.push(m);
      }

      // 中心虚线（卫星图模式下不画）
      if (w >= 14 && !USE_SATELLITE_ROADS) {
        const dashes = Math.floor(len / 12);
        for (let d = -dashes / 2; d <= dashes / 2; d++) {
          const dg = new THREE.PlaneGeometry(0.5, 5);
          dg.rotateX(-Math.PI / 2);
          const dm = new THREE.Mesh(dg, lineMat);
          const px = (x1 + x2) / 2 + Math.sin(ang) * d * 12;
          const pz = (z1 + z2) / 2 + Math.cos(ang) * d * 12;
          dm.position.set(px, 0.16, pz);
          dm.rotation.y = ang;
          group.add(dm);
        }
      }
      roadSegments.push({ x1, z1, x2, z2, w, name: road.name });
    }
  });
  scene.add(group);
}

// ═══════════════════════════════════════════════
// 镇雄河
// ═══════════════════════════════════════════════
function buildRiver() {
  // 卫星图已有真实河道，不重复绘制
  if (true) return;
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    color: 0x2f6d84, roughness: 0.12, metalness: 0.5,
    transparent: true, opacity: 0.96, emissive: 0x0d2f3c, emissiveIntensity: 0.35,
  });
  CITY.rivers.forEach((rv) => {
    const curve = new THREE.CatmullRomCurve3(
      rv.points.map(([x, z]) => new THREE.Vector3(x, 0, z))
    );
    const tube = new THREE.TubeGeometry(curve, 90, rv.width / 2, 8, false);
    const mesh = new THREE.Mesh(tube, mat);
    mesh.scale.y = 0.09;
    mesh.position.y = 1.15;
    mesh.receiveShadow = true;
    group.add(mesh);

    // 河岸
    const bankMat = new THREE.MeshStandardMaterial({ color: 0x6e7264, roughness: 1 });
    const bank = new THREE.TubeGeometry(curve, 90, rv.width / 2 + 3, 8, false);
    const bm = new THREE.Mesh(bank, bankMat);
    bm.scale.y = 0.035;
    bm.position.y = 1.05;
    group.add(bm);
  });
  scene.add(group);
}

// ═══════════════════════════════════════════════
// 建筑生成
// ═══════════════════════════════════════════════
const buildings = [];
const shops = [];          // {mesh, name, type, pos, goods}
const colliders = [];      // {x,z,hw,hd} 轴对齐盒

// 共享材质引用（供昼夜调节）
const winMat = new THREE.MeshStandardMaterial({
  color: 0x4a6577, roughness: 0.22, metalness: 0.55,
  emissive: 0xffcc68, emissiveIntensity: 0,
});
const lampMat = new THREE.MeshBasicMaterial({ color: 0xffe9b8, transparent: true, opacity: 0.18, toneMapped: false });

const buildingMaterials = {
  wallWhite: new THREE.MeshStandardMaterial({ color: 0xe6e2d6, roughness: 0.9 }),
  wallCream: new THREE.MeshStandardMaterial({ color: 0xe0d6c0, roughness: 0.9 }),
  wallGrey: new THREE.MeshStandardMaterial({ color: 0xc2c2b8, roughness: 0.92 }),
  wallBrick: new THREE.MeshStandardMaterial({ color: 0xc08b7a, roughness: 0.92 }),
  roofDark: new THREE.MeshStandardMaterial({ color: 0x445055, roughness: 0.86 }),
  roofTile: new THREE.MeshStandardMaterial({ color: 0x6a4a42, roughness: 0.9 }),
  glass: winMat,
  concrete: new THREE.MeshStandardMaterial({ color: 0x9d9a90, roughness: 0.98 }),
  // 地标共享材质
  lm_hospital: new THREE.MeshStandardMaterial({ color: 0xe8eaea, roughness: 0.92 }),
  lm_school: new THREE.MeshStandardMaterial({ color: 0xd9d2be, roughness: 0.92 }),
  lm_gov: new THREE.MeshStandardMaterial({ color: 0xd6d0c2, roughness: 0.92 }),
  lm_station: new THREE.MeshStandardMaterial({ color: 0xc4c8c6, roughness: 0.92 }),
  signFrame: new THREE.MeshStandardMaterial({ color: 0x1a2226, roughness: 0.7 }),
  sidewalk: new THREE.MeshStandardMaterial({ color: 0x9a9890, roughness: 0.95 }),
  plaza: new THREE.MeshStandardMaterial({ color: 0xb8b2a4, roughness: 0.9, map: makePlazaTexture() }),
  door: new THREE.MeshStandardMaterial({ color: 0x3a4a50, roughness: 0.3, metalness: 0.5 }),
};

// 判断点是否在道路上（留出安全距离）
function nearRoad(x, z) {
  for (const s of roadSegments) {
    const dx = s.x2 - s.x1, dz = s.z2 - s.z1;
    const len2 = dx * dx + dz * dz;
    let t = ((x - s.x1) * dx + (z - s.z1) * dz) / (len2 || 1);
    t = Math.max(0, Math.min(1, t));
    const px = s.x1 + dx * t, pz = s.z1 + dz * t;
    const dist = Math.hypot(x - px, z - pz);
    if (dist < s.w / 2 + 4) return true;
  }
  return false;
}

function nearRiver(x, z) {
  for (const rv of CITY.rivers) {
    const pts = rv.points;
    for (let i = 0; i < pts.length - 1; i++) {
      const [x1, z1] = pts[i], [x2, z2] = pts[i + 1];
      const dx = x2 - x1, dz = z2 - z1;
      const len2 = dx * dx + dz * dz;
      let t = ((x - x1) * dx + (z - z1) * dz) / (len2 || 1);
      t = Math.max(0, Math.min(1, t));
      const dist = Math.hypot(x - (x1 + dx * t), z - (z1 + dz * t));
      if (dist < rv.width / 2 + 14) return true;
    }
  }
  return false;
}

function addCollider(x, z, hw, hd) { colliders.push({ x, z, hw, hd }); }

// 生成一栋楼
function createBuilding(x, z, w, d, floors, opts = {}) {
  const g = new THREE.Group();
  const fh = 3.3;
  const h = floors * fh;

  // 主体
  // 用共享材质（合批前提：同材质才能合并）
  let wallMat;
  const r = srnd();
  if (opts.wallKey && buildingMaterials[opts.wallKey]) wallMat = buildingMaterials[opts.wallKey];
  else if (r < 0.34) wallMat = buildingMaterials.wallWhite;
  else if (r < 0.62) wallMat = buildingMaterials.wallCream;
  else if (r < 0.85) wallMat = buildingMaterials.wallGrey;
  else wallMat = buildingMaterials.wallBrick;

  const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wallMat);
  body.position.y = h / 2;
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);

  // 一楼门面（深色玻璃幕墙 + 雨棚），让建筑有"街"的人味
  const shopfront = new THREE.Mesh(
    new THREE.BoxGeometry(w * 0.94, 2.65, 0.18),
    new THREE.MeshStandardMaterial({ color: 0x2c3a40, roughness: 0.25, metalness: 0.5,
      emissive: 0x1a2a30, emissiveIntensity: 0.25 })
  );
  shopfront.position.set(0, 1.45, d / 2 + 0.09);
  shopfront.castShadow = false;
  g.add(shopfront);

  // 雨棚
  const awning = new THREE.Mesh(
    new THREE.BoxGeometry(w * 0.9, 0.2, 1.1),
    new THREE.MeshStandardMaterial({ color: 0x6b4b3e, roughness: 0.9 })
  );
  awning.position.set(0, 2.92, d / 2 + 0.6);
  awning.castShadow = true;
  g.add(awning);

  // 楼层分隔线（水泥带）
  for (let f = 1; f < floors; f++) {
    const band = new THREE.Mesh(
      new THREE.BoxGeometry(w + 0.16, 0.22, d + 0.16),
      buildingMaterials.concrete
    );
    band.position.y = f * fh;
    g.add(band);
  }

  // 窗户
  const winGeo = new THREE.PlaneGeometry(1.05, 1.35);
  const cols = Math.max(2, Math.floor(w / 2.4));
  const rows = floors;
  for (let f = 0; f < rows; f++) {
    for (let c = 0; c < cols; c++) {
      if (srnd() < 0.22) continue;
      const wx = -w / 2 + (c + 0.5) * (w / cols);
      const wy = f * fh + fh * 0.62;

      // 正面
      const wm = new THREE.Mesh(winGeo, winMat);
      wm.position.set(wx, wy, d / 2 + 0.03);
      wm.castShadow = false; wm.receiveShadow = false;
      g.add(wm);
      // 背面
      const wm2 = wm.clone();
      wm2.position.z = -d / 2 - 0.03;
      wm2.rotation.y = Math.PI;
      wm2.castShadow = false; wm2.receiveShadow = false;
      g.add(wm2);
    }
  }
  // 侧面窗
  const colsS = Math.max(1, Math.floor(d / 2.6));
  for (let f = 0; f < rows; f++) {
    for (let c = 0; c < colsS; c++) {
      const wz = -d / 2 + (c + 0.5) * (d / colsS);
      const wy = f * fh + fh * 0.62;
      const wm = new THREE.Mesh(winGeo, winMat);
      wm.castShadow = false; wm.receiveShadow = false;
      wm.position.set(w / 2 + 0.03, wy, wz);
      wm.rotation.y = Math.PI / 2;
      g.add(wm);
    }
  }

  // 屋顶
  if (opts.flatRoof || floors >= 5) {
    const parapet = new THREE.Mesh(
      new THREE.BoxGeometry(w + 0.4, 0.6, d + 0.4),
      buildingMaterials.concrete
    );
    parapet.position.y = h + 0.3;
    g.add(parapet);
    const roofTop = new THREE.Mesh(
      new THREE.BoxGeometry(w - 0.3, 0.14, d - 0.3),
      buildingMaterials.roofDark
    );
    roofTop.position.y = h + 0.06;
    g.add(roofTop);
  } else {
    // 坡屋顶（西南民居灰瓦）
    const roofMat = srnd() < 0.6 ? buildingMaterials.roofDark : buildingMaterials.roofTile;
    const rh = 1.5 + srnd();
    const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.max(w, d) * 0.78, rh, 4), roofMat);
    roof.rotation.y = Math.PI / 4;
    roof.scale.set(w / Math.max(w, d), 1, d / Math.max(w, d));
    roof.position.y = h + rh / 2;
    roof.castShadow = true;
    g.add(roof);
  }

  // 接触阴影（建筑底座的暗色接缝，让它"扎根"在卫星地面上）
  const aoTex = getAOTexture();
  const aoW = w * 1.34;
  const aoD = d * 1.34;
  const ao = new THREE.Mesh(
    new THREE.PlaneGeometry(aoW, aoD),
    new THREE.MeshBasicMaterial({
      map: aoTex, transparent: true, opacity: 0.82,
      depthWrite: false, color: 0x000000,
    })
  );
  ao.rotation.x = -Math.PI / 2;
  ao.position.y = 0.055;
  ao.renderOrder = 1;
  ao.userData.keepSeparate = true;
  g.add(ao);

  g.position.set(x, 0, z);
  scene.add(g);
  addCollider(x, z, w / 2, d / 2);
  buildings.push({ x, z, w, d, h });
  return g;
}

// 等待中文字体就绪（Canvas 绘制前必须完成，否则中文渲染成方块）
let FONT_READY = false;
async function ensureFonts() {
  // 字体加载最多等 2.5 秒，超时就继续（用系统字体兜底，不能阻塞游戏启动）
  const timeout = new Promise((res) => setTimeout(res, 2500));
  const loading = (async () => {
    try {
      if (document.fonts && document.fonts.load) {
        // 把招牌可能用到的全部字放进 load() 的 text 参数，强制加载这些字形
        const chars = '惠民超市万家福优选乌峰生活馆百姓老字号酸汤鱼镇雄羊肉米线赤水源家常菜小馆山城火锅康宁大药房同心药放心菜鸟驿站中通快递圆通速递顺丰启明教育培优书院新知农村信用社农业银行建设邮政储蓄医院学校公园政府车站';
        await Promise.all([
          document.fonts.load('700 62px "Noto Sans SC"', chars),
          document.fonts.load('500 62px "Noto Sans SC"', chars),
        ]);
      }
      await document.fonts.ready;
    } catch (e) { /* 兜底到系统字体 */ }
  })();
  await Promise.race([loading, timeout]);
  FONT_READY = true;
}

const SIGN_FONT = '700 62px "Noto Sans SC", "PingFang SC", "Microsoft YaHei", "Hiragino Sans GB", sans-serif';

// 店铺招牌（Canvas 贴图）
function makeSignTexture(text, bg, fg) {
  const cv = document.createElement('canvas');
  cv.width = 512; cv.height = 128;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 128);
  // 边框
  ctx.strokeStyle = 'rgba(255,255,255,.35)';
  ctx.lineWidth = 6;
  ctx.strokeRect(6, 6, 500, 116);
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // 自适应字号：按 measured 宽度缩到 88% 画布内（留边距）
  const MAXW = 512 * 0.88;
  let fontSize = 62;
  ctx.font = '700 ' + fontSize + 'px "Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif';
  let w = ctx.measureText(text).width;
  while (w > MAXW && fontSize > 20) {
    fontSize -= 2;
    ctx.font = '700 ' + fontSize + 'px "Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif';
    w = ctx.measureText(text).width;
  }
  // 极端情况（字号到底仍超宽）用横向压缩兜底
  const sx = w > MAXW ? MAXW / w : 1;
  ctx.save();
  ctx.translate(256, 70);
  ctx.scale(sx, 1);
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(0,0,0,.35)';
  ctx.strokeText(text, 0, 0);
  ctx.fillText(text, 0, 0);
  ctx.restore();
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

const hexToCss = (h) => '#' + h.toString(16).padStart(6, '0');

// 生成一家店（含招牌、门、可交互记录）
function createShop(x, z, w, d, floors, typeDef, name) {
  const g = createBuilding(x, z, w, d, floors, { flatRoof: false });

  // 招牌（放大 + 双面，保证远处可读）
  const signTex = makeSignTexture(name, hexToCss(typeDef.color), '#fffdf7');
  const signMat = new THREE.MeshBasicMaterial({ map: signTex, toneMapped: false, side: THREE.DoubleSide });
  // 招牌宽度限制在建筑面宽内，避免穿出墙体被邻楼遮挡
  const signW = Math.max(3.6, Math.min(w * 0.96, 9));
  const signH = signW / 4;
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(signW, signH), signMat);
  sign.position.set(0, 3.5, d / 2 + 0.30);
  sign.renderOrder = 2;
  g.add(sign);

  // 招牌灯箱外框（有厚度，像真实灯箱）
  const frame = new THREE.Mesh(
    new THREE.BoxGeometry(signW + 0.36, signH + 0.3, 0.22),
    buildingMaterials.signFrame
  );
  frame.position.set(0, 3.5, d / 2 + 0.18);
  frame.castShadow = true;
  g.add(frame);

  // 店门
  const door = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 2.5), buildingMaterials.door);
  door.position.set(0, 1.25, d / 2 + 0.06);
  g.add(door);

  // 门前铺装广场（砖石纹理，避免大片单调灰）
  const plazaW = Math.min(w * 1.6, 16);
  const plazaD = 4.2;
  const plaza = new THREE.Mesh(
    new THREE.PlaneGeometry(plazaW, plazaD),
    buildingMaterials.plaza
  );
  plaza.rotation.x = -Math.PI / 2;
  plaza.position.set(0, 0.19, d / 2 + plazaD / 2 + 0.4);
  plaza.receiveShadow = true;
  g.add(plaza);

  // 门口台阶
  const step = new THREE.Mesh(
    new THREE.BoxGeometry(3.4, 0.24, 1.4),
    buildingMaterials.concrete
  );
  step.position.set(0, 0.12, d / 2 + 0.7);
  step.receiveShadow = true;
  g.add(step);

  // 店门口灯环（视觉标记）
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(1.5, 1.85, 24),
    new THREE.MeshBasicMaterial({ color: typeDef.color, transparent: true, opacity: 0.32, side: THREE.DoubleSide, depthWrite: false })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(0, 0.12, d / 2 + 2.6);
  g.add(ring);

  const goods = cityGoodsFor(typeDef.key, name);

  // 生成真实地址（镇雄县真实街道名 + 门牌）
  const roadName = nearestRoadNameAt(x, z);
  const no = 1 + Math.floor(srnd() * 260);
  const shopObj = {
    id: 'ZX' + String(shops.length + 1).padStart(4, '0'),
    mesh: g,
    name,
    type: typeDef.key,
    typeName: typeDef.name,
    color: typeDef.color,
    pos: new THREE.Vector3(x, 0, z),
    doorPos: new THREE.Vector3(x, 0, z + d / 2 + 1.6),
    goods,
    radius: Math.max(w, d) / 2 + 9,
    // ── 商用属性 ──
    address: `镇雄县乌峰镇${roadName}${no}号`,
    roadName,
    phone: '0870-' + (6000000 + Math.floor(srnd() * 900000)),
    rating: +(4.2 + srnd() * 0.78).toFixed(1),
    monthlySales: 20 + Math.floor(srnd() * 900),
    openHour: typeDef.key === 'restaurant' ? 6 : 8,
    closeHour: typeDef.key === 'restaurant' ? 22 : (typeDef.key === 'pharmacy' ? 22 : 20),
    // 配送配置
    deliveryFee: { supermarket: 3, restaurant: 2, pharmacy: 3, delivery: 0, school: 5, bank: 0 }[typeDef.key] ?? 3,
    minOrder: typeDef.key === 'restaurant' ? 15 : 0,
    deliveryRadius: 3000,   // 米
    prepMinutes: { restaurant: 18, supermarket: 6, pharmacy: 5, delivery: 0, school: 0, bank: 0 }[typeDef.key] ?? 8,
    // P1 预留：真实商家接入
    realMerchant: false,
    realMerchantId: null,
    ownerPlayerId: null,
    stock: {},
  };
  shops.push(shopObj);
  return shopObj;
}

function cityGoodsFor(typeKey, shopName) {
  const base = CITY.goods[typeKey] || [];
  return base.map((it) => ({
    name: it.name,
    price: +(it.price * (0.94 + srnd() * 0.16)).toFixed(1),
  }));
}

// ═══════════════════════════════════════════════
// 街区布置：道路两侧沿街建房 + 街区内填充
// ═══════════════════════════════════════════════
const LANDMARK_ICON = {
  hospital: { color: 0xe8eaea, roof: 0xc94a4a, sign: '医院' },
  school: { color: 0xd9d2be, roof: 0x8a5a4a, sign: '学校' },
  park: { color: 0x5b7458, roof: 0x40563f, sign: '公园' },
  gov: { color: 0xd6d0c2, roof: 0x9e9c92, sign: '政府' },
  station: { color: 0xc4c8c6, roof: 0x5a6a70, sign: '车站' },
};

function placeLandmarks() {
  CITY.landmarks.forEach((lm) => {
    if (lm.type === 'park') return; // 公园单独处理
    const def = LANDMARK_ICON[lm.type] || LANDMARK_ICON.gov;
    const w = lm.type === 'hospital' ? 34 : lm.type === 'school' ? 30 : 22;
    const d = lm.type === 'hospital' ? 22 : 18;
    const floors = lm.type === 'hospital' ? 6 : lm.type === 'school' ? 4 : 3;
    const g = createBuilding(lm.x, lm.z, w, d, floors, {
      wallKey: 'lm_' + lm.type,
      flatRoof: floors >= 4,
    });
    const tex = makeSignTexture(def.sign, '#' + def.roof.toString(16).padStart(6, '0'), '#fdfbf5');
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(Math.min(w * 0.5, 9), Math.min(w * 0.5, 9) / 4),
      new THREE.MeshBasicMaterial({ map: tex, toneMapped: false })
    );
    sign.position.set(0, floors * 3.3 + 1.2, 0);
    g.add(sign);
    // 顶部小旗/塔
    if (lm.type === 'gov') {
      const tower = new THREE.Mesh(
        new THREE.BoxGeometry(3, 8, 3),
        new THREE.MeshStandardMaterial({ color: 0xc9c4b6 })
      );
      tower.position.set(0, floors * 3.3 + 4, 0);
      g.add(tower);
    }
  });

  // 公园
  const park = CITY.landmarks.find((l) => l.type === 'park');
  if (park) {
    const ground = new THREE.Mesh(
      new THREE.CircleGeometry(78, 36),
      new THREE.MeshStandardMaterial({ color: 0x546b4f, roughness: 1 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(park.x, 0.08, park.z);
    ground.receiveShadow = true;
    scene.add(ground);
    for (let i = 0; i < 90; i++) {
      const a = srnd() * Math.PI * 2, r = Math.sqrt(srnd()) * 74;
      makeTree(park.x + Math.cos(a) * r, park.z + Math.sin(a) * r, sr(0.8, 1.5));
    }
    // 亭子
    const pav = new THREE.Group();
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(5, 5.6, 0.5, 8),
      buildingMaterials.concrete
    );
    base.position.y = 0.25;
    pav.add(base);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const col = new THREE.Mesh(
        new THREE.CylinderGeometry(0.28, 0.28, 4, 8),
        new THREE.MeshStandardMaterial({ color: 0x6d5a48, roughness: 0.9 })
      );
      col.position.set(Math.cos(a) * 3.6, 2.2, Math.sin(a) * 3.6);
      col.castShadow = true;
      pav.add(col);
    }
    const roof = new THREE.Mesh(
      new THREE.ConeGeometry(6.4, 3.2, 8),
      new THREE.MeshStandardMaterial({ color: 0x5a4a42, roughness: 0.9 })
    );
    roof.position.y = 5.6;
    roof.castShadow = true;
    pav.add(roof);
    pav.position.set(park.x, 0, park.z);
    scene.add(pav);
    addCollider(park.x, park.z, 6, 6);
  }
}

// 路灯
const lampPoleMat = new THREE.MeshStandardMaterial({ color: 0x565c5e, roughness: 0.8, metalness: 0.4 });
const lampPoleGeo = new THREE.CylinderGeometry(0.09, 0.13, 7, 6);
const lampArmGeo = new THREE.BoxGeometry(1.5, 0.1, 0.1);
const lampHeadGeo = new THREE.BoxGeometry(0.9, 0.18, 0.42);
function makeLamp(x, z) {
  const g = new THREE.Group();
  const pole = new THREE.Mesh(lampPoleGeo, lampPoleMat);
  pole.position.y = 3.5;
  pole.castShadow = true;
  g.add(pole);
  const arm = new THREE.Mesh(lampArmGeo, lampPoleMat);
  arm.position.set(0.7, 6.9, 0);
  g.add(arm);
  const head = new THREE.Mesh(lampHeadGeo, lampMat);
  head.position.set(1.4, 6.82, 0);
  g.add(head);
  // 灯光光晕（低开销：一个半透明球）
  const halo = new THREE.Mesh(new THREE.SphereGeometry(0.5, 8, 6), lampMat);
  halo.position.set(1.4, 6.82, 0);
  g.add(halo);
  g.position.set(x, 0, z);
  g.userData.keepSeparate = true;
  g.traverse((o) => { o.userData.keepSeparate = true; });
  scene.add(g);
  addCollider(x, z, 0.25, 0.25);
}

const treeGeo = new THREE.ConeGeometry(2.4, 7, 6);
const treeMat = new THREE.MeshStandardMaterial({ color: 0x466045, roughness: 1 });
const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4a3f35, roughness: 1 });
const trunkGeo = new THREE.CylinderGeometry(0.42, 0.58, 3, 5);
const treeMatVar = [
  new THREE.MeshStandardMaterial({ color: 0x7aa87c, roughness: 0.95 }),
  new THREE.MeshStandardMaterial({ color: 0x8cbb8a, roughness: 0.95 }),
  new THREE.MeshStandardMaterial({ color: 0x6b9a70, roughness: 0.95 }),
];
function makeTree(x, z, s = 1) {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(trunkGeo, trunkMat);
  trunk.position.y = 1.5;
  trunk.castShadow = true;
  g.add(trunk);
  const m = treeMatVar[Math.floor(srnd() * treeMatVar.length)];
  // 双层树冠
  const c1 = new THREE.Mesh(new THREE.ConeGeometry(3.4, 7.2, 7), m);
  c1.position.y = 5.4;
  c1.castShadow = false;
  g.add(c1);
  const c2 = new THREE.Mesh(new THREE.ConeGeometry(2.4, 5.0, 7), m);
  c2.position.y = 9.0;
  c2.castShadow = false;
  g.add(c2);
  g.scale.setScalar(s);
  g.rotation.y = srnd() * Math.PI * 2;
  g.position.set(x, 0, z);
  g.userData.keepSeparate = true;
  g.traverse((o) => { o.userData.keepSeparate = true; });
  scene.add(g);
  addCollider(x, z, 0.7, 0.7);
}

// 沿街布置：每个路段两侧生成店铺/民居
function populateStreets() {
  const used = [];
  const tooClose = (x, z, r) => used.some((u) => Math.hypot(u.x - x, u.z - z) < r);

  // ── 人行道（卫星图模式下跳过） ──
  const SKIP_SIDEWALK = true;
  if (!SKIP_SIDEWALK) CITY.roads.filter((r) => r.type === 'main').forEach((road) => {
    for (let i = 0; i < road.points.length - 1; i++) {
      const [x1, z1] = road.points[i];
      const [x2, z2] = road.points[i + 1];
      const dx = x2 - x1, dz = z2 - z1;
      const len = Math.hypot(dx, dz);
      if (len < 1) continue;
      const ang = Math.atan2(dx, dz);
      const nx = -dz / len, nz = dx / len;   // 法向
      for (const side of [-1, 1]) {
        const g = new THREE.PlaneGeometry(2.8, len);
        g.rotateX(-Math.PI / 2);
        const m = new THREE.Mesh(g, buildingMaterials.sidewalk);
        m.position.set(
          (x1 + x2) / 2 + nx * (road.width / 2 + 1.4) * side,
          0.17,
          (z1 + z2) / 2 + nz * (road.width / 2 + 1.4) * side
        );
        m.rotation.y = ang;
        m.receiveShadow = true;
        scene.add(m);
      }
    }
  });

  CITY.roads.forEach((road) => {
    for (let i = 0; i < road.points.length - 1; i++) {
      const [x1, z1] = road.points[i];
      const [x2, z2] = road.points[i + 1];
      const dx = x2 - x1, dz = z2 - z1;
      const len = Math.hypot(dx, dz);
      const ux = dx / len, uz = dz / len;      // 沿路方向
      const px = -uz, pz = ux;                  // 垂直于路
      const isMain = road.type === 'main';
      const setBack = road.width / 2 + 2.4;

      // ⚠️ 卫星图模式：真实房屋已在影像中，游戏建筑只在商业节点生成
      const step = isMain ? sr(38, 46) : sr(46, 58);
      let t = 14;
      while (t < len - 6) {
        for (const side of [-1, 1]) {
          const bx = x1 + ux * t + px * setBack * side;
          const bz = z1 + uz * t + pz * setBack * side;
          if (Math.hypot(bx, bz) > CITY_R) continue;
          if (nearRiver(bx, bz)) continue;
          const w = sr(7, 12), d = sr(7, 11);
          const half = Math.max(w, d) / 2 + 2;
          if (tooClose(bx, bz, half + 2)) continue;

          const floors = isMain ? sri(2, 4) : sri(2, 3);
          // ⚠️ 卫星图模式：真实房屋已在影像里，程序建筑只作「商业节点」点缀
          //    降低生成密度，让真实地面可见
          const shopChance = isMain ? 0.55 : 0.05;   // 生成的都是商业节点
          if (srnd() < shopChance) {
            const tdef = spick(CITY.shopTypes);
            const name = spick(tdef.names);
            createShop(bx, bz, w, d, Math.max(floors, 2), tdef, name);
          } else {
            createBuilding(bx, bz, w, d, floors);
          }
          used.push({ x: bx, z: bz });
        }
        t += step;
      }
    }
  });

  // 街区内填充（不在路上的空地）
  let placed = 0, tries = 0;
  const FILL_TARGET = 0;    // 卫星图模式：街区不填充（真实房屋已在影像中）
  while (placed < FILL_TARGET && tries < 1200) {
    tries++;
    const x = sr(-CITY_R * 0.88, CITY_R * 0.88);
    const z = sr(-CITY_R * 0.88, CITY_R * 0.88);
    if (Math.hypot(x, z) > CITY_R * 0.92) continue;
    if (nearRoad(x, z) || nearRiver(x, z)) continue;
    const w = sr(6, 10), d = sr(6, 10);
    const half = Math.max(w, d) / 2 + 1.5;
    if (tooClose(x, z, half + 1.5)) continue;
    if (nearRiver(x, z)) continue;
    createBuilding(x, z, w, d, sri(2, 4));
    used.push({ x, z });
    placed++;
  }

  // 路灯（主干道两侧）
  CITY.roads.filter((r) => r.type === 'main').forEach((road) => {
    for (let i = 0; i < road.points.length - 1; i++) {
      const [x1, z1] = road.points[i];
      const [x2, z2] = road.points[i + 1];
      const len = Math.hypot(x2 - x1, z2 - z1);
      const ux = (x2 - x1) / len, uz = (z2 - z1) / len;
      const px = -uz, pz = ux;
      for (let t = 12; t < len - 12; t += 120) {
        for (const side of [-1, 1]) {
          const bx = x1 + ux * t + px * (road.width / 2 + 1.0) * side;
          const bz = z1 + uz * t + pz * (road.width / 2 + 1.0) * side;
          if (Math.hypot(bx, bz) > CITY_R) continue;
          makeLamp(bx, bz);
        }
      }
    }
  });

  // 行道树
  const treeSpots = [];
  CITY.roads.forEach((road) => {
    for (let i = 0; i < road.points.length - 1; i++) {
      const [x1, z1] = road.points[i];
      const [x2, z2] = road.points[i + 1];
      const len = Math.hypot(x2 - x1, z2 - z1);
      const ux = (x2 - x1) / len, uz = (z2 - z1) / len;
      const px = -uz, pz = ux;
      for (let t = 6; t < len - 6; t += 55) {
        if (srnd() < 0.45) continue;
        for (const side of [-1, 1]) {
          const bx = x1 + ux * t + px * (road.width / 2 + 1.6) * side;
          const bz = z1 + uz * t + pz * (road.width / 2 + 1.6) * side;
          if (Math.hypot(bx, bz) > CITY_R) continue;
          if (treeSpots.some((tp) => Math.hypot(tp.x - bx, tp.z - bz) < 7)) continue;
          treeSpots.push({ x: bx, z: bz });
          makeTree(bx, bz, sr(0.9, 1.25));
        }
      }
    }
  });
}

// ═══════════════════════════════════════════════
// 静态几何合批（48685 draw calls → 数十个）
//   原理：把同材质的静态 Mesh 合并成一个大 Mesh
//   注意：玩家/招牌贴图/地块/树/灯保持独立（需要单独控制或材质不同）
// ═══════════════════════════════════════════════
function batchStaticMeshes() {
  const skip = new Set();
  // 需要保留的对象：玩家整棵树、招牌(texture map)、地块、UI标记
  if (playerRoot) playerRoot.traverse((o) => skip.add(o));
  landMeshes.forEach((L) => {
    skip.add(L.mesh); skip.add(L.edge); skip.add(L.label);
  });

  // 按材质分组
  const byMat = new Map();
  const toRemove = [];

  scene.traverse((obj) => {
    if (!obj.isMesh || obj.isInstancedMesh) return;
    if (skip.has(obj)) return;
    if (obj.userData.keepSeparate) return;
    const mat = obj.material;
    if (!mat) return;
    // 有贴图的（招牌）不合并
    if (mat.map) return;
    // 透明材质单独处理（合并后排序会出问题）
    if (mat.transparent && mat.opacity < 0.99) return;
    if (obj.parent && obj.parent.userData && obj.parent.userData.dynamic) return;

    // 世界矩阵烘焙进几何体
    obj.updateWorldMatrix(true, false);
    const geo = obj.geometry.clone();
    geo.applyMatrix4(obj.matrixWorld);

    // 按 [材质 + 空间分块] 分组，保证合批后仍可做视距裁剪
    const CHUNK = 200;
    const cx = Math.floor(obj.matrixWorld.elements[12] / CHUNK);
    const cz = Math.floor(obj.matrixWorld.elements[14] / CHUNK);
    const key = mat.uuid + '|' + cx + '|' + cz;
    if (!byMat.has(key)) byMat.set(key, { mat, geos: [] });
    byMat.get(key).geos.push(geo);
    toRemove.push(obj);
  });

  let merged = 0, mergeFail = 0;
  byMat.forEach(({ mat, geos }) => {
    if (geos.length < 2) return;
    try {
      // 只合并有相同属性集的几何体（避免属性不匹配导致失败）
      const cleaned = geos.map((g) => {
        const ng = new THREE.BufferGeometry();
        ng.setAttribute('position', g.attributes.position);
        if (g.attributes.normal) ng.setAttribute('normal', g.attributes.normal);
        if (g.attributes.uv) ng.setAttribute('uv', g.attributes.uv);
        if (g.index) ng.setIndex(g.index);
        return ng;
      });
      // 统一属性集（贴图材质需 uv；无 uv 的几何体补 0 值 uv）
      const finals = cleaned.map((g) => {
        if (!g.attributes.uv) {
          const count = g.attributes.position.count;
          g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
        }
        return g;
      });
      const mergedGeo = BufferGeometryUtils.mergeGeometries(finals, false);
      if (!mergedGeo) return;
      mergedGeo.computeBoundingSphere();
      const mesh = new THREE.Mesh(mergedGeo, mat);
      mesh.userData.noCull = true;   // 大合并体交给视锥裁剪
      mergedGeo.computeBoundingSphere();
      const bc = mergedGeo.boundingSphere ? mergedGeo.boundingSphere.center : { x: 0, z: 0 };
      const br = mergedGeo.boundingSphere ? mergedGeo.boundingSphere.radius : 0;
      mesh.castShadow = br < 300;
      mesh.receiveShadow = true;
      scene.add(mesh);
      merged++;
    } catch (e) {
      mergeFail++;
      if (mergeFail <= 3) console.warn('[CityRealm] 合并失败:', e.message);
      return;
    }
  });

  // 移除已合并的原对象
  toRemove.forEach((obj) => { if (obj.parent) obj.parent.remove(obj); });

  console.log('[CityRealm] 合批完成：合并组=' + merged + '，失败=' + mergeFail + '，移除对象=' + toRemove.length);
}

// ═══════════════════════════════════════════════
// 地块（大富翁）
// ═══════════════════════════════════════════════
const landMeshes = [];
function buildLands() {
  CITY.districts.forEach((dis, idx) => {
    const geo = new THREE.PlaneGeometry(dis.w, dis.h);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: 0x00d3a7,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
    });
    const m = new THREE.Mesh(geo, mat);
    m.position.set(dis.x, 0.2, dis.z);
    scene.add(m);

    // 边界线
    const edge = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(dis.w, 0.3, dis.h)),
      new THREE.LineBasicMaterial({ color: 0x00d3a7, transparent: true, opacity: 0.42 })
    );
    edge.position.set(dis.x, 0.2, dis.z);
    scene.add(edge);

    // 名称牌
    const tex = makeSignTexture(dis.name, '#0d3b33', '#7df0d2');
    const label = new THREE.Mesh(
      new THREE.PlaneGeometry(22, 5.5),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.85, toneMapped: false })
    );
    label.position.set(dis.x, 7.5, dis.z);
    label.rotation.y = 0;
    label.userData.billboard = true;
    scene.add(label);

    landMeshes.push({ mesh: m, edge, label, data: dis, idx });
  });
}

// ═══════════════════════════════════════════════
// 玩家角色
// ═══════════════════════════════════════════════
let playerRoot, playerBody, playerLegL, playerLegR, playerArmL, playerArmR;
let walkPhase = 0;

function buildPlayer() {
  // 真人比例玩家角色（橙色外套便于辨识）
  playerRoot = createHuman({ role: 'ped', gender: 'm', age: 'adult' });

  // 覆盖上衣颜色为标志性橙色（玩家辨识）
  const orangeMat = new THREE.MeshStandardMaterial({ color: 0xe8763c, roughness: 0.8 });
  const u = playerRoot.userData;
  if (u.torso) u.torso.material = orangeMat;
  // 手臂：armL/armR 是 Group，内含 [shoulder, upper] 两个 Mesh
  [u.armL, u.armR].forEach((arm) => {
    if (!arm) return;
    arm.children.forEach((c) => {
      if (c.isMesh) c.material = orangeMat;
    });
  });

  // 腿换成深色
  const darkPants = new THREE.MeshStandardMaterial({ color: 0x2b3340, roughness: 0.9 });
  [u.legL, u.legR, u.kneeL, u.kneeR].forEach((g) => {
    if (!g) return;
    g.children.forEach((c) => {
      if (c.isMesh && c.geometry && c.geometry.type !== 'BoxGeometry') {
        c.material = darkPants;   // 脚是 Box，跳过
      }
    });
  });

  // 玩家比普通行人略高一点（辨识度）
  playerRoot.userData.heightScale = 1.03;
  playerRoot.scale.setScalar(1.03);

  // 保留旧引用名（其他代码在用）
  playerBody = playerRoot.userData.torso;
  playerLegL = playerRoot.userData.legL;
  playerLegR = playerRoot.userData.legR;
  playerArmL = playerRoot.userData.armL;
  playerArmR = playerRoot.userData.armR;

  // 起点：中山路与南大街交叉口的路心（四周留出店门距离）
  playerRoot.position.set(0, 0, 120);
  scene.add(playerRoot);

  // 相机立即对齐玩家（避免开局相机从远处飞过来）
  camState.smooth.set(0, 1.65, 120);
  {
    const cy = Math.cos(camState.pitch), sy = Math.sin(camState.pitch);
    camera.position.set(
      Math.sin(camState.yaw) * cy * camState.dist,
      1.65 + sy * camState.dist,
      120 + Math.cos(camState.yaw) * cy * camState.dist
    );
    camera.lookAt(camState.smooth);
  }
  STATE.player = playerRoot;

  // 玩家头顶标记
  const marker = new THREE.Mesh(
    new THREE.ConeGeometry(0.35, 0.8, 4),
    new THREE.MeshBasicMaterial({ color: 0x00d3a7, toneMapped: false })
  );
  marker.rotation.x = Math.PI;
  marker.position.y = 3.3;
  marker.visible = true;
  marker.name = 'playerMarker';
  playerRoot.add(marker);
}

// ═══════════════════════════════════════════════
// 天空穹顶（黄昏 + 渐变）
// ═══════════════════════════════════════════════
function buildSky() {
  const skyGeo = new THREE.SphereGeometry(1600, 32, 20);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      top: { value: new THREE.Color(0x4a6b7a) },
      mid: { value: new THREE.Color(0x9aa9a6) },
      bot: { value: new THREE.Color(0xd8c3a8) },
    },
    vertexShader: `
      varying vec3 vPos;
      void main() {
        vPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 vPos;
      uniform vec3 top; uniform vec3 mid; uniform vec3 bot;
      void main() {
        float h = normalize(vPos).y;
        vec3 c = h > 0.0
          ? mix(mid, top, pow(clamp(h,0.0,1.0), 0.75))
          : mix(mid, bot, clamp(-h*2.2, 0.0, 1.0));
        gl_FragColor = vec4(c, 1.0);
      }
    `,
  });
  skyUniforms = skyMat.uniforms;
  const sky = new THREE.Mesh(skyGeo, skyMat);
  scene.add(sky);
}

// ═══════════════════════════════════════════════
// 相机控制：第三人称 / 俯视大富翁
// ═══════════════════════════════════════════════
const camState = {
  yaw: 0,          // 绕玩家水平角
  pitch: 0.32,     // 俯角
  dist: 21,
  targetDist: 21,
  targetPitch: 0.56,
  smooth: new THREE.Vector3(0, 1.6, 0),
};

let dragging = false;
let lastPointer = { x: 0, y: 0 };

canvas.addEventListener('pointerdown', (e) => {
  dragging = true;
  lastPointer = { x: e.clientX, y: e.clientY };
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointerup', (e) => {
  dragging = false;
  try { canvas.releasePointerCapture(e.pointerId); } catch (_) {}
});
canvas.addEventListener('pointermove', (e) => {
  if (!dragging || STATE.camMode !== 'third') return;
  const dx = e.clientX - lastPointer.x;
  const dy = e.clientY - lastPointer.y;
  lastPointer = { x: e.clientX, y: e.clientY };
  camState.yaw -= dx * 0.005;
  camState.targetPitch = Math.max(0.06, Math.min(1.15, camState.targetPitch + dy * 0.004));
});
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  if (STATE.camMode === 'third') {
    camState.targetDist = Math.max(7, Math.min(44, camState.targetDist + e.deltaY * 0.016));
  } else {
    topState.dist = Math.max(90, Math.min(760, topState.dist + e.deltaY * 0.7));
  }
}, { passive: false });

const topState = { dist: 330, yaw: 0 };

function updateCamera(dt) {
  if (STATE.camMode === 'lock') return;   // 外部锁定相机（截图/过场用）
  if (STATE.camMode === 'third') {
    camState.dist += (camState.targetDist - camState.dist) * Math.min(1, dt * 8);
    camState.pitch += (camState.targetPitch - camState.pitch) * Math.min(1, dt * 8);

    const p = playerRoot.position;
    const target = new THREE.Vector3(p.x, p.y + 1.35, p.z);
    camState.smooth.lerp(target, Math.min(1, dt * 14));

    const cy = Math.cos(camState.pitch);
    const sy = Math.sin(camState.pitch);

    // ── 相机碰撞：从玩家向右后方探测，被建筑挡住就拉近 ──
    const dirX = Math.sin(camState.yaw) * cy;
    const dirZ = Math.cos(camState.yaw) * cy;
    let dist = camState.dist;
    const minDist = 5.5;
    const step = 0.9;
    for (let d = minDist; d <= camState.dist; d += step) {
      const tx = camState.smooth.x + dirX * d;
      const tz = camState.smooth.z + dirZ * d;
      if (pointBlocked(tx, tz)) { dist = Math.max(minDist, d - step); break; }
    }
    camState._realDist = camState._realDist == null ? dist : camState._realDist + (dist - camState._realDist) * Math.min(1, dt * 10);

    const offsetX = dirX * camState._realDist;
    const offsetZ = dirZ * camState._realDist;
    // 距离被压缩时抬高相机，保持俯视（避免贴地看到大片地面）
    const compressRatio = camState._realDist / camState.dist;
    const lift = (1 - compressRatio) * 7.5;
    const offsetY = sy * camState._realDist + lift;

    camera.position.set(
      camState.smooth.x + offsetX,
      Math.max(6.5, camState.smooth.y + offsetY),
      camState.smooth.z + offsetZ
    );
    camera.lookAt(camState.smooth);
    camera.fov = 52;
  } else {
    // 俯视：只看向玩家，高度压低
    topState.yaw += dt * 0.02;
    const p = playerRoot.position;
    const h = topState.dist;
    camera.position.set(
      p.x + Math.sin(topState.yaw) * h * 0.45,
      p.y + h,
      p.z + Math.cos(topState.yaw) * h * 0.45
    );
    camera.lookAt(p.x, 0, p.z);
    camera.fov = 42;
  }
  camera.updateProjectionMatrix();
}

// ═══════════════════════════════════════════════
// 输入
// ═══════════════════════════════════════════════
const KEYMAP = {
  w: 'f', arrowup: 'f', s: 'b', arrowdown: 'b',
  a: 'l', arrowleft: 'l', d: 'r', arrowright: 'r',
};

window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (k in KEYMAP) {
    STATE.keys[KEYMAP[k]] = true;
    e.preventDefault();
  }
  if (k === 'shift') STATE.running = true;
  if (k === 'e') tryInteract();
  if (k === 'escape') closeModal();
  if (k === 'c') toggleCam();
  if (k === 'n') { if (navUI) navUI.toggle(); e.preventDefault(); }
  if (k === 't') { if (taxiUI) taxiUI.open(); e.preventDefault(); }
  if (k === 'h') { if (heliUI) heliUI.open(); e.preventDefault(); }
});
window.addEventListener('keyup', (e) => {
  const k = e.key.toLowerCase();
  if (k in KEYMAP) STATE.keys[KEYMAP[k]] = false;
  if (k === 'shift') STATE.running = false;
});

// ═══════════════════════════════════════════════
// 移动 + 碰撞
// ═══════════════════════════════════════════════
const PLAYER_RADIUS = 0.55;
const SPEED_WALK = 8.4;
const SPEED_RUN = 15.5;

function resolveCollision(nx, nz, ox, oz) {
  // 逐轴解算（轴对齐盒）
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    const dx = nx - c.x, dz = nz - c.z;
    if (Math.abs(dx) < c.hw + PLAYER_RADIUS && Math.abs(dz) < c.hd + PLAYER_RADIUS) {
      // 尝试只移动 x
      if (!(Math.abs(nx - c.x) < c.hw + PLAYER_RADIUS && Math.abs(oz - c.z) < c.hd + PLAYER_RADIUS)) {
        nz = oz;
        continue;
      }
      // 尝试只移动 z
      if (!(Math.abs(ox - c.x) < c.hw + PLAYER_RADIUS && Math.abs(nz - c.z) < c.hd + PLAYER_RADIUS)) {
        nx = ox;
        continue;
      }
      nx = ox; nz = oz;
    }
  }
  // 城市边界
  const d = Math.hypot(nx, nz);
  if (d > CITY_R * 0.97) {
    const s = (CITY_R * 0.97) / d;
    nx *= s; nz *= s;
  }
  return [nx, nz];
}

function updatePlayer(dt) {
  if (!playerRoot || modalOpen) return;
  const k = STATE.keys;
  let mx = 0, mz = 0;
  if (k.f) mz -= 1;
  if (k.b) mz += 1;
  if (k.l) mx -= 1;
  if (k.r) mx += 1;

  // 手机摇杆输入
  if (stickVec.x || stickVec.y) { mx += stickVec.x; mz += stickVec.y; }

  const len = Math.hypot(mx, mz);
  if (len > 0.001) {
    mx /= len; mz /= len;
    const speed = (STATE.running ? SPEED_RUN : SPEED_WALK);
    // 相机相对方向
    const yaw = camState.yaw;
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);
    const wx = (fx * -mz + rx * mx) * speed * dt;
    const wz = (fz * -mz + rz * mx) * speed * dt;

    const p = playerRoot.position;
    const [nx, nz] = resolveCollision(p.x + wx, p.z + wz, p.x, p.z);
    p.x = nx; p.z = nz;

    // 朝向
    const targetRot = Math.atan2(wx, wz);
    playerRoot.rotation.y = lerpAngle(playerRoot.rotation.y, targetRot, Math.min(1, dt * 12));

    // 真人步行动画
    const prevPhase = playerRoot.userData.phase;
    animateHuman(playerRoot, dt, { speed: STATE.running ? 1.85 : 1.0, moving: true });
    // 脚步音（每半个步周期一次）
    if (sound && sound.enabled &&
        Math.floor(prevPhase / Math.PI) !== Math.floor(playerRoot.userData.phase / Math.PI)) {
      sound.footstep();
    }
  } else {
    // 站立呼吸
    animateHuman(playerRoot, dt, { moving: false });
  }

  // 检查附近店铺
  checkNearbyShop();
  // 检查地标（10 米内）
  if (progressSys && progressSys._lmCooldown !== true) {
    const p = playerRoot.position;
    for (const lm of CITY.landmarks) {
      if (Math.hypot(p.x - lm.x, p.z - lm.z) < 15) {
        progressSys.reportVisitLandmark(lm.name);
        progressSys._lmCooldown = true;
        setTimeout(() => { progressSys._lmCooldown = false; }, 5000);
        break;
      }
    }
  }
}

// 查询某坐标最近的街道名
function nearestRoadNameAt(x, z) {
  let best = null, bd = 1e9;
  for (const s of roadSegments) {
    const dx = s.x2 - s.x1, dz = s.z2 - s.z1;
    const len2 = dx * dx + dz * dz;
    let t = ((x - s.x1) * dx + (z - s.z1) * dz) / (len2 || 1);
    t = Math.max(0, Math.min(1, t));
    const d = Math.hypot(x - (s.x1 + dx * t), z - (s.z1 + dz * t));
    if (d < bd) { bd = d; best = s.name; }
  }
  return best || '中山路';
}

// 点是否被建筑阻挡（用于相机碰撞）
function pointBlocked(x, z) {
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (Math.abs(x - c.x) < c.hw + 0.6 && Math.abs(z - c.z) < c.hd + 0.6) return true;
  }
  return Math.hypot(x, z) > CITY_R * 0.98;
}

function lerpAngle(a, b, t) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

// ═══════════════════════════════════════════════
// 交互：靠近店铺提示
// ═══════════════════════════════════════════════
const promptEl = $('#prompt');
const promptText = $('#prompt-text');
const locEl = $('#hud-loc');

let nearestRoadName = '中山路';

let _lastRoadReport = 0;
function checkNearbyShop() {
  const p = playerRoot.position;
  let best = null, bestD = 1e9;
  for (const s of shops) {
    const d = Math.hypot(p.x - s.doorPos.x, p.z - s.doorPos.z);
    if (d < 6 && d < bestD) { best = s; bestD = d; }
  }
  // 地块
  let bestLand = null;
  for (const L of landMeshes) {
    const { data } = L;
    if (Math.abs(p.x - data.x) < data.w / 2 && Math.abs(p.z - data.z) < data.h / 2) {
      bestLand = null; // 暂不进入地块交互
    }
  }

  if (best) {
    STATE.nearShop = best;
    promptText.textContent = '进店 · ' + best.name;
    promptEl.hidden = false;
    locEl.textContent = best.typeName;
  } else {
    STATE.nearShop = null;
    promptEl.hidden = true;
    // 当前位置附近道路名
    let bn = null, bd = 1e9;
    for (const s of roadSegments) {
      const dx = s.x2 - s.x1, dz = s.z2 - s.z1;
      const len2 = dx * dx + dz * dz;
      let t = ((p.x - s.x1) * dx + (p.z - s.z1) * dz) / (len2 || 1);
      t = Math.max(0, Math.min(1, t));
      const dist = Math.hypot(p.x - (s.x1 + dx * t), p.z - (s.z1 + dz * t));
      if (dist < bd) { bd = dist; bn = s.name; }
    }
    if (bn && bd < 40) nearestRoadName = bn;
    locEl.textContent = nearestRoadName;
    // 上报走过的街（限流）
    if (progressSys && Date.now() - _lastRoadReport > 3000) {
      _lastRoadReport = Date.now();
      progressSys.reportVisitRoad(nearestRoadName);
    }
  }
}

function tryInteract() {
  if (modalOpen) { closeModal(); return; }
  if (STATE.nearShop) openShop(STATE.nearShop);
}

// ═══════════════════════════════════════════════
// 弹窗系统
// ═══════════════════════════════════════════════
const modalLayer = $('#modal-layer');
const modalTitle = $('#modal-title');
const modalKicker = $('#modal-kicker');
const modalBody = $('#modal-body');
const modalFoot = $('#modal-foot');

function openModal(kicker, title, bodyHtml, footHtml) {
  modalKicker.textContent = kicker;
  modalTitle.textContent = title;
  modalBody.innerHTML = bodyHtml;
  modalFoot.innerHTML = footHtml || '';
  modalLayer.hidden = false;
  modalOpen = true;
  STATE.keys = {};
}
function closeModal() {
  modalLayer.hidden = true;
  modalOpen = false;
}
$('#modal-close').addEventListener('click', closeModal);
modalLayer.addEventListener('click', (e) => { if (e.target === modalLayer) closeModal(); });

// Toast
let toastTimer = null;
const toastEl = $('#toast');
function toast(msg, kind = '') {
  toastEl.textContent = msg;
  toastEl.className = 'hud-toast ' + kind;
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastEl.hidden = true; }, 2600);
}

// ═══════════════════════════════════════════════
// 钱包 / 订单
// ═══════════════════════════════════════════════
const fmt = (n) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function updateWalletUI(delta) {
  const el = $('#ark-balance');
  el.textContent = fmt(STATE.balance);
  if (delta) {
    el.classList.remove('flash-up', 'flash-down');
    void el.offsetWidth;   // 强制重排以重启动画
    el.classList.add(delta > 0 ? 'flash-up' : 'flash-down');
  }
  $('#today-income').textContent = fmt(STATE.todayIncome);
  $('#order-count').textContent = STATE.orderCount;
}

function spend(amount) {
  if (STATE.balance < amount) return false;
  STATE.balance -= amount;
  updateWalletUI(-amount);
  if (sound && sound.enabled) sound.purchase();
  return true;
}
function earn(amount) {
  STATE.balance += amount;
  STATE.todayIncome += amount;
  updateWalletUI(amount);
}

// 购买
function buyGood(shop, good) {
  const price = good.price;
  if (!spend(price)) { toast('余额不足，还差 ' + fmt(price - STATE.balance) + ' 元', 'warn'); return; }
  STATE.orderCount++;
  STATE.orders.unshift({
    id: 'ZX' + Date.now().toString().slice(-8),
    shop: shop.name,
    good: good.name,
    price,
    time: gameClock(),
    mode: '自取',
  });
  updateWalletUI();
  toast('已购买「' + good.name + '」 -' + fmt(price) + ' 元', 'ok');
  // 商店老板的店铺作为玩家自己的话有分成，这里先提示
  showOrderResult(good);
}

function showOrderResult(good) {
  // 简单反馈动画在 toast 已够
}

function gameClock() {
  const h = Math.floor(STATE.hour) % 24;
  const m = Math.floor((STATE.hour % 1) * 60);
  return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
}

// ═══════════════════════════════════════════════
// 店铺弹窗
// ═══════════════════════════════════════════════
function openShop(shop) {
  if (progressSys) progressSys.reportVisitShop(shop);
  if (sound && sound.enabled) sound.shopBell();
  const rows = shop.goods.map((g, i) => `
    <div class="goods-row">
      <div class="goods-name">${g.name}</div>
      <div class="goods-price">${fmt(g.price)}<i>元</i></div>
      <button class="btn-buy" data-good="${i}">购买</button>
    </div>
  `).join('');

  const body = `
    <p style="font-size:.8rem;color:var(--stone);margin-bottom:6px">
      ${shop.typeName} · 支持到店自取 · 骑手配送 · 快递邮寄
    </p>
    ${rows}
  `;
  openModal(shop.typeName, shop.name, body, `
    <button class="m-btn" data-close>离开店铺</button>
  `);

  modalBody.querySelectorAll('.btn-buy').forEach((btn) => {
    btn.addEventListener('click', () => {
      const g = shop.goods[+btn.dataset.good];
      buyGood(shop, g);
    });
  });
}

// ═══════════════════════════════════════════════
// 侧边面板：地块 / 订单 / 工作 / 地图
// ═══════════════════════════════════════════════
document.querySelectorAll('.hud-actions button').forEach((btn) => {
  btn.addEventListener('click', () => {
    const p = btn.dataset.panel;
    if (p === 'nav') { if (navUI) navUI.toggle(); return; }
    if (p === 'taxi') { if (taxiUI) taxiUI.open(); return; }
    if (p === 'heli') { if (heliUI) heliUI.open(); return; }
    if (p === 'land') openLandPanel();
    else if (p === 'orders') openOrdersPanel();
    else if (p === 'jobs') openJobsPanel();
    else if (p === 'map') openMapPanel();
  });
});

function openLandPanel() {
  const cards = CITY.districts.map((d, i) => {
    const owned = STATE.ownedLands.has(i);
    return `
      <div class="land-card">
        <div class="land-head">
          <h3>${d.name}</h3>
          <span class="land-owner ${owned ? 'mine' : ''}">${owned ? '已持有' : '待售'}</span>
        </div>
        <div class="land-meta">
          <span>地价 <b>${d.price}</b> 元</span>
          <span>过路分成 <b>${d.rent}%</b></span>
        </div>
        <div style="margin-top:12px;display:flex;gap:8px">
          <button class="m-btn ${owned ? '' : 'primary'}" data-buy-land="${i}" ${owned ? 'disabled' : ''}>
            ${owned ? '已购买' : '买下地块'}
          </button>
          ${owned ? `<button class="m-btn" data-buy-land="${i}" disabled>盖楼（P1）</button>` : ''}
        </div>
      </div>
    `;
  }).join('');

  openModal('大富翁', '镇雄地块', cards, `<button class="m-btn" data-close>关闭</button>`);

  modalBody.querySelectorAll('[data-buy-land]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const i = +btn.dataset.buyLand;
      const d = CITY.districts[i];
      if (STATE.ownedLands.has(i)) return;
      if (!spend(d.price)) { toast('余额不足（需 ' + d.price + ' 元）', 'warn'); return; }
      STATE.ownedLands.add(i);
      landMeshes[i].mesh.material.opacity = 0.16;
      toast('已买下「' + d.name + '」，路人消费你抽成 ' + d.rent + '%', 'ok');
      openLandPanel();
    });
  });
}

function openOrdersPanel() {
  if (!STATE.orders.length) {
    openModal('订单', '我的订单', `
      <div class="empty"><b>还没有订单</b>走进街边店铺，按 E 进店买点东西。</div>
    `, `<button class="m-btn" data-close>关闭</button>`);
    return;
  }
  const rows = STATE.orders.map((o) => `
    <div class="goods-row">
      <div class="goods-name">
        ${o.good}
        <div style="font-size:.7rem;color:var(--stone);margin-top:2px">${o.shop} · ${o.id} · ${o.time} · ${o.mode}</div>
      </div>
      <div class="goods-price">-${fmt(o.price)}<i>元</i></div>
    </div>
  `).join('');
  openModal('订单', '我的订单（' + STATE.orders.length + '）', rows,
    `<button class="m-btn" data-close>关闭</button>`);
}

function openJobsPanel() {
  const jobs = [
    { t: '超市理货员', s: '惠民超市 · 中山路', pay: 18, dur: '2 小时' },
    { t: '餐馆传菜员', s: '老字号酸汤鱼 · 南大街', pay: 15, dur: '3 小时' },
    { t: '骑手 · 同城跑腿', s: '镇雄配送站', pay: 32, dur: '每 5 单' },
    { t: '快递站分拣', s: '菜鸟驿站 · 建设街', pay: 22, dur: '4 小时' },
    { t: '药店值班', s: '康宁大药房 · 果珠路', pay: 20, dur: '3 小时' },
  ];
  const rows = jobs.map((j, i) => `
    <div class="job-row">
      <div class="job-info">
        <h4>${j.t}</h4>
        <p>${j.s} · ${j.dur}</p>
      </div>
      <div class="job-pay">+${j.pay} 元</div>
      <button class="btn-buy" data-job="${i}">上班</button>
    </div>
  `).join('');
  openModal('工作', '镇雄今日招工', rows + `
    <p style="font-size:.74rem;color:var(--stone);margin-top:14px">
      已打工 ${STATE.jobsDone} 次 · 熟练度越高时薪越高（P1）
    </p>
  `, `<button class="m-btn" data-close>关闭</button>`);

  modalBody.querySelectorAll('[data-job]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const j = jobs[+btn.dataset.job];
      STATE.jobsDone++;
      earn(j.pay);
      toast('上完一班「' + j.t + '」，到账 +' + j.pay + ' 元', 'ok');
      btn.disabled = true;
      btn.textContent = '已上班';
    });
  });
}

function openMapPanel() {
  const rows = CITY.landmarks.map((l) => `
    <button class="map-item" data-goto="${l.x},${l.z}">
      <span>${l.name}</span>
      <span>${l.type === 'hospital' ? '医疗' : l.type === 'school' ? '教育' : l.type === 'park' ? '休闲' : l.type === 'gov' ? '政务' : '交通'}</span>
    </button>
  `).join('');
  const roadRows = CITY.roads.filter((r) => r.type === 'main').map((r) => `
    <button class="map-item" data-goto="${r.points[0][0]},${r.points[0][1]}">
      <span>${r.name}</span>
      <span>主干道</span>
    </button>
  `).join('');

  openModal('地图', '镇雄县城', `
    <p style="font-size:.72rem;letter-spacing:.14em;color:var(--moss);margin-bottom:10px">地标</p>
    <div class="map-list">${rows}</div>
    <p style="font-size:.72rem;letter-spacing:.14em;color:var(--moss);margin:18px 0 10px">主干道</p>
    <div class="map-list">${roadRows}</div>
  `, `<button class="m-btn" data-close>关闭</button>`);

  modalBody.querySelectorAll('[data-goto]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const [x, z] = btn.dataset.goto.split(',').map(Number);
      teleportTo(x, z);
      closeModal();
      toast('已前往 ' + btn.querySelector('span').textContent);
    });
  });
}

function teleportTo(x, z) {
  // 找最近空地
  const [nx, nz] = resolveCollision(x, z, playerRoot.position.x, playerRoot.position.z);
  playerRoot.position.set(nx, 0, nz);
  camState.smooth.set(nx, 1.65, nz);
}

// 弹窗底部共同关闭
document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-close]');
  if (t) closeModal();
});

// ═══════════════════════════════════════════════
// 相机切换
// ═══════════════════════════════════════════════
const camLabel = $('#cam-label');
function toggleCam() {
  STATE.camMode = STATE.camMode === 'third' ? 'top' : 'third';
  forceCull();
  camLabel.textContent = STATE.camMode === 'third' ? '第三人称' : '俯视';
  toast(STATE.camMode === 'third' ? '视角：第三人称' : '视角：俯视大富翁');
}
$('#btn-cam').addEventListener('click', toggleCam);

// ── 声音开关 ──
const soundBtn = $('#btn-sound');
const soundLabel = $('#sound-label');
const audioHint = $('#audio-hint');

async function enableAudio() {
  if (!sound) return;
  const ok = await sound.init();
  if (!ok) { toast('声音初始化失败', 'warn'); return; }
  sound.startAmbient();
  soundBtn.classList.add('on');
  soundLabel.textContent = '声音开';
  audioHint.classList.add('gone');
  toast('声音已开启 · 街上有车声、叫卖和说话声');
  // 首次进入给个环境音体验
  setTimeout(() => sound && sound.crowdMurmur(2.4), 800);
}

soundBtn.addEventListener('click', () => {
  if (sound && sound.enabled) {
    sound.setVolume(sound.volume > 0 ? 0 : 0.55);
    const on = sound.volume > 0;
    soundBtn.classList.toggle('on', on);
    soundLabel.textContent = on ? '声音开' : '声音关';
  } else {
    enableAudio();
  }
});

$('#audio-hint-btn').addEventListener('click', enableAudio);

// 首次点击画面也可开启
canvas.addEventListener('pointerdown', function once() {
  canvas.removeEventListener('pointerdown', once);
  if (sound && !sound.enabled) enableAudio();
}, { once: true });

// 帮助收起
$('#help-close').addEventListener('click', () => { $('#hud-help').style.display = 'none'; });

// ═══════════════════════════════════════════════
// 移动端摇杆
// ═══════════════════════════════════════════════
const isTouch = window.matchMedia('(pointer: coarse)').matches;
if (isTouch) {
  $('#touch-stick').hidden = false;
  $('#touch-act').hidden = false;

  const base = document.querySelector('.stick-base');
  const knob = $('#stick-knob');
  let stickId = null;
  const R = 46;

  base.addEventListener('pointerdown', (e) => {
    stickId = e.pointerId;
    base.setPointerCapture(e.pointerId);
    moveKnob(e);
  });
  base.addEventListener('pointermove', (e) => {
    if (e.pointerId !== stickId) return;
    moveKnob(e);
  });
  const end = (e) => {
    if (e.pointerId !== stickId) return;
    stickId = null;
    stickVec.x = 0; stickVec.y = 0;
    knob.style.transform = 'translate(0,0)';
  };
  base.addEventListener('pointerup', end);
  base.addEventListener('pointercancel', end);

  function moveKnob(e) {
    const r = base.getBoundingClientRect();
    let dx = e.clientX - (r.left + r.width / 2);
    let dy = e.clientY - (r.top + r.height / 2);
    const d = Math.hypot(dx, dy);
    if (d > R) { dx = dx / d * R; dy = dy / d * R; }
    knob.style.transform = `translate(${dx}px,${dy}px)`;
    stickVec.x = dx / R;
    stickVec.y = dy / R;
  }

  $('#touch-act').addEventListener('click', tryInteract);
}

// ═══════════════════════════════════════════════
// 游戏时钟 / 天气
// ═══════════════════════════════════════════════
const _c1 = new THREE.Color(), _c2 = new THREE.Color();
const _tmpColor = new THREE.Color(), _tmpColor2 = new THREE.Color();
let skyUniforms = null;

let clock = 0;
function updateGameTime(dt) {
  // ═══ 真实时间模式：完全跟随 Asia/Shanghai 真实时钟与天气 ═══
  if (STATE.useRealTime && rtWeather) {
    const h = rtWeather.realHour();
    STATE.hour = h;
    // 光照/雾/天空全部由 RealTimeWeather 接管
    rtWeather.update(dt, playerRoot ? playerRoot.position : null);

    // 窗户与路灯：按真实昼夜
    const night = rtWeather.snapshot().isNight;
    const nightF = night ? 1 : 0;
    if (streetLife) streetLife.setNight(night);
    if (orderSystem) orderSystem.setNight(night);
    if (sound) sound.setNight(night);
    const winEmitTarget = night ? 0.85 : 0;
    if (Math.abs(winMat.emissiveIntensity - winEmitTarget) > 0.01) {
      winMat.emissiveIntensity += (winEmitTarget - winMat.emissiveIntensity) * Math.min(1, dt * 1.2);
    }
    const lampTarget = night ? 1.0 : 0.18;
    if (Math.abs(lampMat.opacity - lampTarget) > 0.02) {
      lampMat.opacity += (lampTarget - lampMat.opacity) * Math.min(1, dt * 1.2);
    }
    // 夜间太阳位置（月光）
    if (playerRoot && sun) {
      const p = playerRoot.position;
      sun.position.set(p.x - 150, night ? 120 : 190, p.z - 105);
      sun.target.position.set(p.x, 0, p.z);
      sun.target.updateMatrixWorld();
    }
    return;
  }

  // ═══ 游戏加速时间模式（保留用于演示）═══
  STATE.hour += dt / 60;
  if (STATE.hour >= 24) { STATE.hour -= 24; STATE.gameDay++; }

  // 天色随游戏时间变化
  const h = STATE.hour;
  let sunInt, hemiInt, fogC, skyTop, skyMid, skyBot;
  if (h < 5 || h > 21) {
    sunInt = 0.08; hemiInt = 0.22; fogC = 0x16222a;
    skyTop = 0x080f15; skyMid = 0x16222a; skyBot = 0x22303a;
  } else if (h < 7.5) {
    const t = (h - 5) / 2.5;
    sunInt = 0.18 + t * 1.0; hemiInt = 0.32 + t * 0.5;
    fogC = lerpColor(0x1e2b33, 0x9aa9a6, t);
    skyTop = lerpColor(0x101a22, 0x4a6b7a, t);
    skyMid = lerpColor(0x1e2b33, 0x9aa9a6, t);
    skyBot = lerpColor(0x2a3a42, 0xd8c3a8, t);
  } else if (h < 16) {
    sunInt = 2.1; hemiInt = 1.35; fogC = 0xb6c6c2;
    skyTop = 0x6a9bb5; skyMid = 0xb6c6c2; skyBot = 0xe6d9c2;
  } else if (h < 19.5) {
    const t = (h - 16) / 3.5;
    sunInt = 1.55 - t * 0.9; hemiInt = 0.95 - t * 0.4;
    fogC = lerpColor(0x9aa9a6, 0xb08060, t);
    skyTop = lerpColor(0x4a6b7a, 0x2e3d4a, t);
    skyMid = lerpColor(0x9aa9a6, 0xa87a58, t);
    skyBot = lerpColor(0xd8c3a8, 0xc07040, t);
  } else {
    const t = (h - 19.5) / 2.5;
    sunInt = 0.55 - t * 0.5; hemiInt = 0.5 - t * 0.3;
    fogC = lerpColor(0xb08060, 0x1e2b33, t);
    skyTop = lerpColor(0x2e3d4a, 0x101a22, t);
    skyMid = lerpColor(0xa87a58, 0x1e2b33, t);
    skyBot = lerpColor(0xc07040, 0x2a3a42, t);
  }

  const k = 1 - Math.exp(-dt / 0.45);   // 收敛系数（约 1.5 秒到位）
  sun.intensity += (sunInt - sun.intensity) * k;
  hemi.intensity += (hemiInt - hemi.intensity) * k;

  // 夜间：路灯与窗户亮起
  const nightF = STATE.hour < 6.5 || STATE.hour > 18.6 ? 1 : 0;
  const lampTarget = nightF ? 1.0 : 0.18;
  if (Math.abs(lampMat.opacity - lampTarget) > 0.02) {
    lampMat.opacity += (lampTarget - lampMat.opacity) * k;
  }
  // 夜间窗户亮灯（emissive 逐渐升起）
  const winEmitTarget = nightF ? 0.85 : 0;
  if (Math.abs(winMat.emissiveIntensity - winEmitTarget) > 0.01) {
    winMat.emissiveIntensity += (winEmitTarget - winMat.emissiveIntensity) * k;
  }
  // 注意：fog.color 与 background 必须是两个独立 Color 对象，不能共享
  const tgt = _tmpColor.setHex(fogC);
  scene.fog.color.lerp(tgt, k);
  scene.background.lerp(tgt, k);
  if (skyUniforms) {
    skyUniforms.top.value.lerp(_tmpColor2.setHex(skyTop), k);
    skyUniforms.mid.value.lerp(_tmpColor2.setHex(skyMid), k);
    skyUniforms.bot.value.lerp(_tmpColor2.setHex(skyBot), k);
  }
}

function lerpColor(a, b, t) {
  _c1.setHex(a); _c2.setHex(b);
  _c1.lerp(_c2, Math.max(0, Math.min(1, t)));
  return _c1.getHex();
}

// ═══════════════════════════════════════════════
// 玩家定位 → 真实地址
//   3D 世界坐标 (x, z) → 最近的街道名 + 门牌估算
// ═══════════════════════════════════════════════
function playerAddressInfo() {
  if (!playerRoot) return { label: '未知位置', detail: '', full: '镇雄县乌峰镇' };
  return resolveAddress(playerRoot.position, { roadSegments, landmarks: CITY.landmarks });
}

function _legacyAddressInfo() {
  const p = playerRoot.position;

  // 找最近的街道
  let bestRoad = null, bestDist = 1e9;
  for (const seg of roadSegments) {
    const dx = seg.x2 - seg.x1, dz = seg.z2 - seg.z1;
    const len2 = dx * dx + dz * dz;
    let t = ((p.x - seg.x1) * dx + (p.z - seg.z1) * dz) / (len2 || 1);
    t = Math.max(0, Math.min(1, t));
    const px = seg.x1 + dx * t, pz = seg.z1 + dz * t;
    const d = Math.hypot(p.x - px, p.z - pz);
    if (d < bestDist) { bestDist = d; bestRoad = seg; }
  }

  const roadName = bestRoad ? bestRoad.name : '中山路';
  // 门牌：沿街位置映射到 1-260 号
  let houseNo = 1;
  if (bestRoad) {
    const segLen = Math.hypot(bestRoad.x2 - bestRoad.x1, bestRoad.z2 - bestRoad.z1) || 1;
    const t = Math.max(0, Math.min(1,
      ((p.x - bestRoad.x1) * (bestRoad.x2 - bestRoad.x1) +
       (p.z - bestRoad.z1) * (bestRoad.z2 - bestRoad.z1)) / (segLen * segLen)));
    houseNo = Math.max(1, Math.round(t * 260));
  }

  // 找附近地标
  let landmark = null, ldist = 1e9;
  for (const lm of CITY.landmarks) {
    const d = Math.hypot(p.x - lm.x, p.z - lm.z);
    if (d < ldist) { ldist = d; landmark = lm; }
  }

  const detail = bestDist < 30
    ? `${roadName} ${houseNo} 号附近`
    : `${roadName}${houseNo}号${landmark && ldist < 300 ? '（近' + landmark.name + '）' : ''}`;

  return {
    label: roadName,
    detail,
    full: `镇雄县乌峰镇${roadName}${houseNo}号`,
    note: '',
    coords: { x: +p.x.toFixed(0), z: +p.z.toFixed(0) },
  };
}

// ═══════════════════════════════════════════════
// 后端 API 调用（带登录 token）
// ═══════════════════════════════════════════════
async function apiFetch(path, opts = {}) {
  const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
  if (account && account.token) headers['X-CR-Token'] = account.token;
  const res = await fetch(API_BASE + path, { ...opts, headers });
  let data = null;
  try { data = await res.json(); } catch (e) { /* ignore */ }
  if (!res.ok || (data && data.ok === false)) {
    throw new Error((data && data.error) || ('请求失败 ' + res.status));
  }
  return data;
}

// ═══════════════════════════════════════════════
// 角色外观匹配档案（性别 / 年龄段）
// ═══════════════════════════════════════════════
function applyAvatarProfile(user) {
  if (!user || !playerRoot) return;
  const opts = account ? account.avatarOptions() : { gender: 'm', age: 'adult' };
  const ud = playerRoot.userData;
  if (!ud || !ud.torso) return;
  // 记录档案（用于角色身形微调）
  ud.archiveGender = opts.gender;
  ud.archiveAge = opts.age;
  // 女性：肩略窄、腰更细
  if (opts.gender === 'f') {
    ud.torso.scale.set(1.10, 1, 0.72);
    ud.waist.scale.set(1.0, 1, 0.70);
  }
  // 身高微调（年龄）
  const baseScale = opts.age === 'child' ? 0.64 : opts.age === 'elder' ? 0.95 : 1.03;
  playerRoot.scale.setScalar(baseScale);
  ud.heightScale = baseScale;
}

// ═══════════════════════════════════════════════
// 时钟 / 天气 UI（每秒刷新真实时间）
// ═══════════════════════════════════════════════
const WEATHER_ICON = {
  sun: 'M12 5a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4',
  'sun-cloud': 'M8 8a4 4 0 1 1 6.5 3.2M6 17h11a3.5 3.5 0 0 0 0-7 5 5 0 0 0-9.5 1.5A3.2 3.2 0 0 0 6 17z',
  cloud: 'M6 18h11a3.6 3.6 0 0 0 0-7.2 5.2 5.2 0 0 0-9.9 1.5A3.3 3.3 0 0 0 6 18z',
  rain: 'M6 15h11a3.6 3.6 0 0 0 0-7.2 5.2 5.2 0 0 0-9.9 1.5A3.3 3.3 0 0 0 6 15zM8 18l-1 3M12 18l-1 3M16 18l-1 3',
  drizzle: 'M7 15h10a3.4 3.4 0 0 0 0-6.8 5 5 0 0 0-9.5 1.4A3.2 3.2 0 0 0 7 15zM9 18v1.5M13 18v1.5M17 18v1.5',
  snow: 'M6 15h11a3.6 3.6 0 0 0 0-7.2 5.2 5.2 0 0 0-9.9 1.5A3.3 3.3 0 0 0 6 15zM9 18v1M14 18v1',
  thunder: 'M6 14h10a3.4 3.4 0 0 0 0-6.8 5 5 0 0 0-9.5 1.4A3.2 3.2 0 0 0 6 14zM11 15l-1 3h2l-1 3',
  fog: 'M4 9h16M4 13h16M4 17h12',
};

function startClockUI() {
  const tEl = $('#clock-time');
  const dEl = $('#clock-date');
  const wEl = $('#clock-weather');
  if (!tEl) return;
  const svgIcon = (k) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${WEATHER_ICON[k] || WEATHER_ICON.sun}"/></svg>`;

  const tick = () => {
    if (!rtWeather) return;
    const snap = rtWeather.snapshot();
    const d = snap.date;
    tEl.textContent = `${d.hour}:${d.minute}`;
    dEl.textContent = `${d.month}月${d.day}日 ${d.weekdayText}`;
    const icon = (WMO_CODES[snap.code] || {}).icon || 'sun';
    wEl.innerHTML = svgIcon(icon) + `<span>${snap.text} ${Math.round(snap.temp)}°</span>`;
  };
  tick();
  clockUITimer = setInterval(tick, 15000);
}

// ═══════════════════════════════════════════════
// 导航路线（3D 地面发光路径）
// ═══════════════════════════════════════════════
let routePulse = null;

function drawRoute(path, shop) {
  clearRoute();
  if (!path || path.length < 2) return;

  const group = new THREE.Group();
  group.name = 'navRoute';

  // 沿路径铺发光条带
  const routeMat = new THREE.MeshBasicMaterial({
    color: 0x00d3a7, transparent: true, opacity: 0.62,
    depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
  });

  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i], b = path[i + 1];
    const dx = b.x - a.x, dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.5) continue;
    const g = new THREE.PlaneGeometry(2.6, len);
    g.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(g, routeMat);
    m.position.set((a.x + b.x) / 2, 0.24, (a.z + b.z) / 2);
    m.rotation.y = Math.atan2(dx, dz);
    m.renderOrder = 5;
    group.add(m);
  }

  // 终点标记（发光柱）
  const endMat = new THREE.MeshBasicMaterial({
    color: 0x00d3a7, transparent: true, opacity: 0.42,
    depthWrite: false, toneMapped: false,
  });
  const pillar = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 14, 12, 1, true), endMat);
  pillar.position.set(shop.doorPos.x, 7, shop.doorPos.z);
  group.add(pillar);

  // 终点圆环
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0x00d3a7, transparent: true, opacity: 0.7,
    depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
  });
  const ringGeo = new THREE.RingGeometry(2.0, 2.6, 28);
  ringGeo.rotateX(-Math.PI / 2);
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.position.set(shop.doorPos.x, 0.26, shop.doorPos.z);
  group.add(ring);

  scene.add(group);
  routeLine = group;
  routePulse = { t: 0, ring, pillar };

  // 5 分钟后自动清除
  setTimeout(() => clearRoute(), 300000);
}

function clearRoute() {
  if (routeLine) {
    scene.remove(routeLine);
    routeLine.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) o.material.dispose();
    });
    routeLine = null;
  }
  routePulse = null;
}

// ═══════════════════════════════════════════════
// 主循环
// ═══════════════════════════════════════════════
const clockObj = new THREE.Clock();
let raf = null;

// ═══ 视距裁剪：只渲染玩家附近的建筑/树木（大幅降低 draw call） ═══
const cullTargets = [];
const CULL_FAR = 400;      // 超过此距离的对象不渲染
const CULL_NEAR = 340;     // 回到此距离内恢复渲染（滞后避免闪烁）
let lastCullPos = new THREE.Vector3(1e9, 0, 1e9);

function registerCullTargets() {
  cullTargets.length = 0;
  scene.traverse((o) => {
    if (!o.isMesh || !o.parent) return;
    if (o.userData.noCull) return;   // 大合并体交给视锥裁剪
    if (!o.userData.keepSeparate && o.userData.keepSeparate !== undefined) return;
    const geo = o.geometry;
    if (!geo) return;
    if (!geo.boundingSphere) geo.computeBoundingSphere();
    if (!geo.boundingSphere) return;
    // ⚠️ 必须用世界坐标（局部包围球中心对子对象都是 0,0,0）
    const wc = new THREE.Vector3();
    o.getWorldPosition(wc);
    const r = geo.boundingSphere.radius * Math.max(o.scale.x, o.scale.z, 1);
    if (r > 260) return;   // 跨度过大的不裁剪
    cullTargets.push({ obj: o, cx: wc.x, cz: wc.z, radius: r, visible: true });
  });
  console.log('[CityRealm] 视距裁剪对象数:', cullTargets.length);
}

function cullByDistance() {
  if (!playerRoot) return;
  // 俯视大富翁视角：显示全城真实卫星图，隐藏 3D 建筑（避免遮挡）
  if (STATE.camMode === 'top') {
    if (!STATE._topApplied) {
      STATE._topApplied = true;
      scene.traverse((o) => {
        if (!o.isMesh) return;
        if (o.name === 'satelliteGround' || o.name === 'satelliteHires') return;
        if (o === playerRoot || (playerRoot && playerRoot.getObjectById && false)) return;
        if (o.userData.noCull) { o.visible = false; }       // 合批建筑隐藏
        else if (o.userData.keepSeparate && o.geometry && o.geometry.type !== 'ConeGeometry') {
          // 树保留（俯视时有绿化感），其余隐藏
        }
      });
      // 精确控制：隐藏所有合批建筑体 + 招牌，保留树/灯/地块
      scene.traverse((o) => {
        if (!o.isMesh) return;
        if (o.name === 'satelliteGround' || o.name === 'satelliteHires') return;
        if (o.geometry && (o.geometry.type === 'ConeGeometry' || o.geometry.type === 'CylinderGeometry')) return;
        if (o.material && o.material.map) return;         // 招牌（贴图）保留
        if (o.parent && o.parent === playerRoot) return;
        o.visible = false;
      });
    }
    for (let i = 0; i < cullTargets.length; i++) {
      if (!cullTargets[i].visible) { cullTargets[i].visible = true; }
    }
    return;
  }
  // 切回第三人称：恢复所有
  if (STATE._topApplied) {
    STATE._topApplied = false;
    scene.traverse((o) => { if (o.isMesh) o.visible = true; });
    lastCullPos.set(1e9, 0, 1e9);
    return;
  }
  const px = playerRoot.position.x, pz = playerRoot.position.z;
  // 玩家移动超过 12 米才重新计算
  if (Math.hypot(px - lastCullPos.x, pz - lastCullPos.z) < 12) return;
  lastCullPos.set(px, 0, pz);
  for (let i = 0; i < cullTargets.length; i++) {
    const t = cullTargets[i];
    const d = Math.hypot(t.cx - px, t.cz - pz);
    const shouldShow = t.visible ? d < CULL_FAR : d < CULL_NEAR;
    if (shouldShow !== t.visible) {
      t.visible = shouldShow;
      t.obj.visible = shouldShow;
    }
  }
}

function forceCull() { lastCullPos.set(1e9, 0, 1e9); cullByDistance(); }

// 太阳跟随玩家（阴影贴图始终覆盖视野附近）
function updateSunFollow() {
  if (!playerRoot) return;
  const p = playerRoot.position;
  sun.position.set(p.x - 150, 190, p.z - 105);
  sun.target.position.set(p.x, 0, p.z);
  sun.target.updateMatrixWorld();
}

let animErrCount = 0;
function animate() {
  raf = requestAnimationFrame(animate);
  try {
    const dt = Math.min(clockObj.getDelta(), 0.05);
    clock += dt;

    updatePlayer(dt);
    updateCamera(dt);
    updateGameTime(dt);
    if (streetLife) streetLife.update(dt);
    if (orderSystem) orderSystem.update(dt);
    if (taxiSystem) taxiSystem.update(dt);
    if (helicopter) helicopter.update(dt);
    if (playerRoot && dialogue) {
      if (lifeAudio) lifeAudio.update(dt, STATE.hour, playerRoot.position);
      if (shopCaller) shopCaller.update(dt, playerRoot.position);
      dialogue.update(dt);
    }
    cullByDistance();
  updateSunFollow();

  // 招牌/billboard 朝向相机
  for (const L of landMeshes) {
    L.label.lookAt(camera.position.x, L.label.position.y, camera.position.z);
  }

  // 导航路径脉冲
  if (routePulse) {
    routePulse.t += dt;
    const s1 = 1 + Math.sin(routePulse.t * 2.2) * 0.12;
    routePulse.ring.scale.setScalar(s1);
    routePulse.ring.material.opacity = 0.5 + Math.sin(routePulse.t * 2.2) * 0.2;
    routePulse.pillar.material.opacity = 0.3 + Math.sin(routePulse.t * 1.5) * 0.12;
  }

  // 玩家头顶标记轻微浮动
  const marker = playerRoot.getObjectByName('playerMarker');
  if (marker) marker.position.y = 2.9 + Math.sin(clock * 2.4) * 0.12;

    renderer.render(scene, camera);
  } catch (e) {
    // 单帧异常不终止循环（否则 rAF 链断掉、画面定格）
    if (animErrCount < 5) {
      animErrCount++;
      console.warn('[CityRealm] frame error:', e && e.message);
    }
  }
}

// ═══════════════════════════════════════════════
// 窗口尺寸
// ═══════════════════════════════════════════════
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
});

// ═══════════════════════════════════════════════
// 启动
// ═══════════════════════════════════════════════
const loadBar = $('#load-bar');
const loadStage = $('#load-stage');

function setProgress(pct, text) {
  loadBar.style.width = pct + '%';
  if (text) loadStage.textContent = text;
}

let bootStarted = false;
function boot() {
  if (bootStarted) return;
  bootStarted = true;

  setProgress(10, '载入镇雄卫星影像');
  buildSky();
  buildTerrain();

  // 加载真实卫星地面（失败则继续用程序地形）
  buildSatelliteGround().then((ok) => {
    if (ok) console.log('[CityRealm] 卫星地面已就位（镇雄县城 ESRI zoom18）');
    else console.log('[CityRealm] 使用程序地形（卫星图不可用）');
    continueBoot();
  });
}

function continueBoot() {
  setProgress(20, '同步镇雄真实天气');
  rtWeather = new RealTimeWeather({
    lat: 27.4340, lon: 104.8678,
    scene, sun, hemi,
    getSkyUniforms: () => skyUniforms,
    sound,
  });
  rtWeather.fetch().then(() => {
    setProgress(30, '铺设街道');
    continueBoot2();
  });
}

function continueBoot2() {
  buildRoads();
  buildRiver();

  setProgress(46, '标注地标');
  placeLandmarks();

  setProgress(60, '生成街区建筑');
  populateStreets();

  setProgress(72, '合并静态几何');
  batchStaticMeshes();

  setProgress(80, '登记地块产权');
  buildLands();

  setProgress(84, '街道上人车流动');
  streetLife = new StreetLife(scene, roadSegments, {
    maxVehicles: 90,
    maxPeds: 130,
  });
  console.log('[CityRealm] 街道生机已启动：车辆', streetLife.vehicles.length, '行人', streetLife.peds.length);

  // ── 声音与对白系统 ──
  sound = new SoundEngine();
  dialogue = new DialogueSystem(scene, camera, { maxBubbles: 7 });
  lifeAudio = new StreetLifeAudio(streetLife, sound, dialogue, { playerPos: null });
  shopCaller = new ShopCaller(shops, dialogue, sound);

  // ── 订单与导航系统 ──
  orderSystem = new OrderSystem({
    scene, shops, street: streetLife, sound, dialogue,
    playerRoot, getPlayerPos: () => playerRoot.position.clone(),
  });
  navigatorSys = new Navigator(roadSegments);
  API_BASE = (() => {
  // API 地址：
  //   1. window.__CR_API__ 显式指定（开发调试用）
  //   2. file:// 或本地静态服务器 → 直连本机后端
  //   3. 其他 → 同源 /api（Nginx 反代到 user-server）
  if (window.__CR_API__) return window.__CR_API__;
  // 同源部署（后端同时提供前端）→ 走相对路径
  return '';
  })();

  paymentUI = new PaymentUI({
    onPay: async ({ proof, channel }) => {
      // 通知后端「顾客已付款」
      if (paymentUI.order && paymentUI.order.id) {
        try {
          await apiFetch('/api/trade/order/' + paymentUI.order.id + '/pay', {
            method: 'POST',
            body: JSON.stringify({ proof }),
          });
        } catch (e) { toast('付款状态提交失败：' + e.message, 'warn'); return; }
      }
      toast('已提交付款凭证，等待商家确认收款');
      // 本地订单推进到「商家接单备货」
      const local = orderSystem.orders[0];
      if (local) {
        orderSystem._setStatus(local, 'accepted', '顾客已付款，商家确认中');
      }
    },
    onCancel: (order) => {
      if (order && order.id) {
        apiFetch('/api/trade/order/' + order.id + '/cancel', { method: 'POST' }).catch(() => {});
      }
      toast('订单已取消');
    },
  });

  chatUI = new ChatUI({
    apiBase: API_BASE,
    getToken: () => (account && account.token) || null,
  });

  taxiSystem = new TaxiSystem({
    scene, playerRoot,
    getPlayerPos: () => playerRoot.position.clone(),
    sound, dialogue,
    onStateChange: (s, ride) => {
      if (taxiUI) taxiUI._lastState = null;
    },
    onBubble: (text, who) => {
      if (dialogue && taxiSystem.driverMesh) {
        dialogue.show(text, taxiSystem.driverMesh.position.clone(), 'shop', 3.2);
      }
    },
  });

  taxiUI = new TaxiUI({
    taxi: taxiSystem,
    getPlayerPos: () => playerRoot.position.clone(),
    getAddress: () => playerAddressInfo(),
    onToast: (msg, kind) => toast(msg, kind),
    onPay: (fare, ride) => {
      toast('已付车费 ¥' + fare + ' 给' + ride.driver.name, 'ok');
      if (sound && sound.enabled) sound.purchase();
      if (progressSys) progressSys.reportRide();
    },
  });

  adBoards = new AdBoards({ scene, apiBase: API_BASE });

  // 延迟 2 秒再拉广告（不阻塞加载）
  setTimeout(() => adBoards.start(), 2000);

  // 真实建筑（OSM）
  realBuildings = new RealBuildings({ scene });
  // 延迟加载真实建筑，不阻塞主流程
  setTimeout(() => realBuildings.load(), 1500);

  // 直升机观光
  helicopter = new Helicopter({
    scene, camera, playerRoot, sound,
    onState: () => {},
    onNote: (t) => {},
    onFinish: () => {},
  });
  progressSys = new ProgressSystem({
    onExp: () => {},
    onLevelUp: () => {},
    onTaskUpdate: () => {},
  });
  progressUI = new ProgressUI({
    progress: progressSys,
    onToast: (m, k) => toast(m, k),
  });

  heliUI = new HeliUI({
    heli: helicopter,
    onToast: (m, k) => toast(m, k),
    onPay: (price, tour) => {
      toast('已付观光费 ¥' + price + ' · ' + tour.name, 'ok');
      if (sound && sound.enabled) sound.purchase();
      if (progressSys) progressSys.reportTour();
    },
  });

  addressBook = new AddressBook();
  mapPicker = new MapPicker({
    scene, camera, canvas,
    roadSegments,
    landmarks: CITY.landmarks,
    cityRadius: CITY_R,
    getPlayerPos: () => playerRoot.position.clone(),
  });

  navUI = new NavigatorUI({
    orderSystem, shops, nav: navigatorSys, playerRoot,
    getPlayerPos: () => playerRoot.position.clone(),
    showRoute: (path, shop) => drawRoute(path, shop),
    clearRoute: () => clearRoute(),
    payment: paymentUI,
    chat: chatUI,
    mapPicker,
    addressBook,
    getAddress: () => playerAddressInfo(),
    onOrderCreated: async ({ localOrder, shop, items, mode, address }) => {
      if (!account || !account.user) {
        toast('请先登录后再下单', 'warn');
        account && account.openAuth();
        return null;
      }
      const p = playerRoot.position;
      const distanceKm = Math.hypot(shop.pos.x - p.x, shop.pos.z - p.z) / 1000;
      const fees = (() => {
        const rate = { supermarket: 0.02, restaurant: 0.05, pharmacy: 0.03, delivery: 0.03, school: 0.06, bank: 0 }[shop.type] ?? 0.03;
        const subtotal = items.reduce((s2, i) => s2 + i.price * i.qty, 0);
        let riderFee = 0;
        if (mode === 'rider') {
          riderFee = 4;
          if (distanceKm > 3) riderFee += (distanceKm - 3) * 1.2;
          riderFee = +riderFee.toFixed(2);
        }
        const express = mode === 'express' ? 8 : 0;
        return {
          subtotal: +subtotal.toFixed(2), riderFee, expressFee: express,
          totalPay: +(subtotal + riderFee + express).toFixed(2),
          platformFee: +(subtotal * rate).toFixed(2),
          merchantReceives: +(subtotal - subtotal * rate).toFixed(2),
          rate: +(rate * 100).toFixed(1),
        };
      })();
      const snap = rtWeather ? rtWeather.snapshot() : { isNight: false };
      const isPeak = (() => {
        const h = rtWeather ? rtWeather.realHour() : 12;
        return (h >= 11.5 && h < 13) || (h >= 17.5 && h < 19.5);
      })();
      try {
        const d = await apiFetch('/api/trade/order', {
          method: 'POST',
          body: JSON.stringify({
            merchantId: shop.id, merchantName: shop.name, shopType: shop.type,
            items: items.map((i) => ({ name: i.name, price: i.price, qty: i.qty })),
            address, distanceKm, deliveryMode: mode,
            payChannel: 'wechat',
            merchantPayInfo: {
              type: 'qr', accountName: shop.name + '（' + shop.roadName + '）',
              channel: 'wechat', qrUrl: null,
            },
            isNight: snap.isNight, isPeak,
          }),
        });
        return d.order;
      } catch (e) {
        toast('创建交易单失败：' + e.message, 'warn');
        return null;
      }
    },
  });
  window.__CRToast = toast;
  orderSystem.on('status', (o) => { if (navUI) navUI.onOrderUpdate(o); });
  orderSystem.on('created', (o) => {
    if (navUI) navUI.onOrderUpdate(o);
    if (progressSys) {
      progressSys.reportOrder(o.items ? o.items.reduce((s2, i) => s2 + i.qty, 0) : 1);
      // 餐馆订单算吃饭
      if (o.shop && o.shop.type === 'restaurant' && o.items && o.items[0]) {
        progressSys.reportEat(o.items[0].name);
      }
    }
  });
  console.log('[CityRealm] 订单与导航系统已就绪');

  // ── 账号 / 档案 / 钱包 ──
  account = new Account({
    onChange: (user) => {
      if (user) {
        soundBtn && soundBtn.classList.add('logged');
        $('#user-label').textContent = user.profile.displayName || user.username;
        $('#btn-user').classList.add('logged');
        // 让玩家角色匹配档案（性别/年龄段）
        applyAvatarProfile(user);
      } else {
        $('#user-label').textContent = '登录';
        $('#btn-user').classList.remove('logged');
      }
    },
    onToast: (msg, kind) => toast(msg, kind),
  });
  account.loadMe();
  startClockUI();

  setProgress(86, '准备视距裁剪');
  registerCullTargets();

  setProgress(90, '迎你进城');
  buildPlayer();
  forceCull();
  updateWalletUI();

  // 首次提示
  setProgress(100, '完成');
  setTimeout(() => {
    $('#loading').classList.add('gone');
    setTimeout(() => { $('#loading').style.display = 'none'; }, 800);
    animate();
  }, 320);

  // 兜底：启动后强制关闭任何弹窗（防止误触发）
  setTimeout(() => { if (typeof closeModal === 'function') closeModal(); }, 2200);
}

// 启动：字体最多等 1.8 秒，然后无论成败都启动（不阻塞）
(function startWhenReady() {
  let started = false;
  const go = () => { if (started) return; started = true; boot(); };
  ensureFonts().then(go).catch(go);
  setTimeout(go, 1800);
})();

// 泄露一点调试接口（开发方便）
window.__CR = { STATE, shops, CITY, scene, camera, updateGameTime, sun, hemi, get skyUniforms(){return skyUniforms;}, get streetLife(){return streetLife;}, get sound(){return sound;}, get dialogue(){return dialogue;}, get orderSystem(){return orderSystem;}, get navUI(){return navUI;}, get chatUI(){return chatUI;}, get taxiSystem(){return taxiSystem;}, get taxiUI(){return taxiUI;}, get mapPicker(){return mapPicker;}, get addressBook(){return addressBook;}, get adBoards(){return adBoards;}, get realBuildings(){return realBuildings;}, get helicopter(){return helicopter;}, get heliUI(){return heliUI;}, get progressSys(){return progressSys;}, get progressUI(){return progressUI;}, get addressInfo(){return playerAddressInfo();}, get account(){return account;}, get rtWeather(){return rtWeather;}, drawRoute, clearRoute };
